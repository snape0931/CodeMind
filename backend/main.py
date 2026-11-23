
import os
import json
import re
import ast
import threading

from collections import deque
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, HttpUrl

from ollama_client import generate_response, generate_stream, get_model_info, warm_up
from repo_manager import clone_repository, get_repository_files, delete_repository
from code_analyzer import analyze_repository

from vector_store import (
    add_chunks,
    search_chunks,
    delete_collection,
)

# ============================================================
# ENVIRONMENT CONFIGURATION
# ============================================================

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BACKEND_DIR.parent
FRONTEND_DIR = PROJECT_DIR / "frontend"

load_dotenv(PROJECT_DIR / ".env")

DATA_DIR = BACKEND_DIR / "repository_data"
REPOSITORIES_DIR = BACKEND_DIR / "repositories"

DATA_DIR.mkdir(exist_ok=True)
REPOSITORIES_DIR.mkdir(exist_ok=True)


# ============================================================
# REPOSITORY CACHE + PERSISTENT STORAGE
# ============================================================

repository_cache = {}


def save_repository_metadata(repo_id: str, metadata: dict):
    """Save repository metadata to disk."""

    with open(DATA_DIR / f"{repo_id}.json", "w", encoding="utf-8") as file:
        json.dump(metadata, file, indent=2)


def metadata_for(repo_id: str, repo: dict) -> dict:
    return {
        "repo_id": repo_id,
        "repo_url": repo["repo_url"],
        "repo_path": repo["repo_path"],
        "name": repo.get("name", repo_id),
        "files": len(repo.get("files", [])),
        "analysis": repo["analysis"],
    }


def load_repository(repo_id: str):
    """Load repository from memory cache or persistent storage."""

    if not repo_id.isalnum():
        return None

    if repo_id in repository_cache:
        return repository_cache[repo_id]

    metadata_path = DATA_DIR / f"{repo_id}.json"

    if not metadata_path.exists():
        return None

    try:
        with open(metadata_path, "r", encoding="utf-8") as file:
            repo = json.load(file)

        repo_path = Path(repo["repo_path"]).resolve()

        if not repo_path.is_relative_to(REPOSITORIES_DIR.resolve()):
            return None

        if not repo_path.is_dir():
            return None

        repo["files"] = get_repository_files(str(repo_path))

        analysis = repo.get("analysis")

        if not isinstance(analysis, dict) or "graph" not in analysis:
            repo["analysis"] = analyze_repository(repo["files"])
            save_repository_metadata(repo_id, metadata_for(repo_id, repo))

        repo.setdefault("name", repo_id)
        repository_cache[repo_id] = repo

        return repo

    except (OSError, ValueError, KeyError, TypeError):
        return None


def get_repo_or_404(repo_id: str) -> dict:
    repo = load_repository(repo_id)

    if not repo:
        raise HTTPException(status_code=404, detail="Repository not found")

    return repo


# ============================================================
# KEYWORD EXTRACTION + RETRIEVAL
# ============================================================

STOP_WORDS = {
    "the", "is", "are", "a", "an", "and", "or", "to",
    "of", "in", "on", "for", "with", "what", "how",
    "does", "do", "this", "that", "explain", "describe",
    "show", "me", "about", "from", "which", "where",
    "can", "could", "would", "should", "please", "tell",
    "work", "works", "code", "file", "files",
}


def extract_keywords(text: str):
    words = re.findall(r"[a-zA-Z_][a-zA-Z0-9_]*", text.lower())

    return {w for w in words if len(w) > 2 and w not in STOP_WORDS}


# ============================================================
# FUNCTION-LEVEL RETRIEVAL + CONTEXT WITH SOURCE CITATIONS
# ============================================================

MAX_TOTAL_CHARS = int(os.getenv("CONTEXT_CHARS", "4500"))
MAX_CHUNK_CHARS = 1800
MAX_CHUNKS = 8
FALLBACK_BLOCK_LINES = 40


def build_chunks(repo: dict) -> list:
    """
    Split every file into retrievable chunks.

    Python functions, methods and class headers are extracted
    using the AST analyzer. Other files use fixed-size blocks.
    """

    if "_chunks" in repo:
        return repo["_chunks"]

    analysed = {
        r["file"]: r
        for r in repo.get("analysis", {}).get("results", [])
        if r.get("error") is None
    }

    chunks = []

    def add(path, lines, name, start, end):
        end = min(end, len(lines))
        text = ""
        last = start - 1

        for number in range(start, end + 1):
            line = f"{number}: {lines[number - 1]}\n"

            if len(text) + len(line) > MAX_CHUNK_CHARS:
                break

            text += line
            last = number

        if text:
            chunks.append({
                "file": path,
                "name": name,
                "start": start,
                "end": last,
                "text": text,
                "lower": (name + " " + path + " " + text).lower(),
                "name_lower": name.lower(),
            })

    for file in repo["files"]:
        path = file["path"]
        lines = file["content"].splitlines()
        result = analysed.get(path)

        spans = []

        if result:
            for fn in result["functions"]:
                spans.append((fn["name"], fn["line"], fn["end_line"]))

            for cls in result["classes"]:
                first_method = min(
                    (m["line"] for m in cls["methods"]),
                    default=cls["end_line"] + 1,
                )

                spans.append((
                    cls["name"],
                    cls["line"],
                    min(first_method - 1, cls["line"] + 14),
                ))

                for method in cls["methods"]:
                    spans.append((
                        f"{cls['name']}.{method['name']}",
                        method["line"],
                        method["end_line"],
                    ))

        if spans:
            for name, start, end in spans:
                add(path, lines, name, start, end)
        else:
            for start in range(1, len(lines) + 1, FALLBACK_BLOCK_LINES):
                add(path, lines, "", start, start + FALLBACK_BLOCK_LINES - 1)

    repo["_chunks"] = chunks

    return chunks


def retrieve_chunks(repo: dict, query: str) -> list:
    """Return chunks using the existing keyword retrieval."""

    keywords = extract_keywords(query)
    chunks = build_chunks(repo)
    scored = []

    for chunk in chunks:
        score = 0

        for keyword in keywords:
            if keyword in chunk["name_lower"]:
                score += 8

            if keyword in chunk["file"].lower():
                score += 2

            score += min(chunk["lower"].count(keyword), 3)

        if score > 0:
            scored.append((score, chunk))

    scored.sort(key=lambda item: item[0], reverse=True)

    if not scored:
        return chunks[:2]

    cutoff = max(2, scored[0][0] * 0.35)

    return [
        chunk
        for score, chunk in scored[:MAX_CHUNKS]
        if score >= cutoff
    ]


def build_context(repo, query: str):
    """Build relevant source context with line-numbered citations."""

    context_parts = []
    citations = []
    total_chars = 0

    for chunk in retrieve_chunks(repo, query):
        if citations and total_chars + len(chunk["text"]) > MAX_TOTAL_CHARS:
            continue

        source_id = f"S{len(citations) + 1}"
        symbol = f"SYMBOL: {chunk['name']}\n" if chunk["name"] else ""

        part = (
            f"\n[SOURCE {source_id}]\n"
            f"FILE: {chunk['file']}\n"
            f"{symbol}"
            f"CODE:\n{chunk['text']}"
        )

        context_parts.append(part)

        citations.append({
            "id": source_id,
            "file": chunk["file"],
            "symbol": chunk["name"],
            "start_line": chunk["start"],
            "end_line": chunk["end"],
        })

        total_chars += len(chunk["text"])

    return "\n".join(context_parts), citations


# ============================================================
# GRAPH HELPERS
# ============================================================

def subgraph_for_files(graph: dict, files: set, limit: int = 80):
    """Nodes and edges belonging to the selected files."""

    nodes = [n for n in graph.get("nodes", []) if n.get("file") in files]
    nodes = nodes[:limit]
    ids = {n["id"] for n in nodes}

    edges = [
        e for e in graph.get("edges", [])
        if e["source"] in ids and e["target"] in ids
    ]

    return nodes, edges


def is_test_path(path: str) -> bool:
    name = Path(path).name.lower()
    parts = {p.lower() for p in Path(path).parts}

    return (
        name.startswith("test_")
        or name.endswith("_test.py")
        or "tests" in parts
        or "test" in parts
    )


def display_name(node: dict) -> str:
    if node["type"] == "method" and node.get("class"):
        return f"{node['class']}.{node['label']}()"

    if node["type"] == "class":
        return node["label"]

    return f"{node['label']}()"


def find_symbol_nodes(graph: dict, symbol: str):
    """Match name, name() or Class.name against graph nodes."""

    symbol = symbol.strip().removesuffix("()")
    wanted_class, _, wanted_name = symbol.rpartition(".")

    matches = []

    for node in graph.get("nodes", []):
        if node["type"] not in ("function", "method", "class"):
            continue

        if node["label"] != wanted_name:
            continue

        if wanted_class and node.get("class") != wanted_class.split(".")[-1]:
            continue

        matches.append(node)

    return matches


def symbol_source(repo: dict, node: dict, max_chars=5000) -> str:
    """Return the source text of a function, method or class."""

    file = next(
        (f for f in repo["files"] if f["path"] == node["file"]),
        None,
    )

    if not file:
        return ""

    result = next(
        (r for r in repo["analysis"]["results"] if r["file"] == node["file"]),
        None,
    )

    start = node["line"]
    end = None

    if result:
        if node["type"] == "function":
            for fn in result["functions"]:
                if fn["name"] == node["label"] and fn["line"] == start:
                    end = fn["end_line"]

        elif node["type"] == "method":
            for cls in result["classes"]:
                for method in cls["methods"]:
                    if method["name"] == node["label"] and method["line"] == start:
                        end = method["end_line"]

        else:
            for cls in result["classes"]:
                if cls["name"] == node["label"] and cls["line"] == start:
                    end = cls["end_line"]

    lines = file["content"].splitlines()
    end = end or min(len(lines), start + 60)

    return "\n".join(lines[start - 1:end])[:max_chars]


def extract_code_block(text: str):
    """Return the first fenced code block in a model reply."""

    match = re.search(r"```[\w+-]*\n(.*?)```", text, re.DOTALL)

    return match.group(1).rstrip() if match else None


# ============================================================
# FASTAPI APPLICATION
# ============================================================

app = FastAPI(
    title="CodeMind API",
    description="AI-powered Codebase Intelligence Platform",
    version="1.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class RepositoryRequest(BaseModel):
    url: HttpUrl


class ExplainRequest(BaseModel):
    repo_id: str
    query: str


class SymbolRequest(BaseModel):
    repo_id: str
    symbol: str


class DebugRequest(BaseModel):
    code: str
    error: str


# ============================================================
# BASIC ENDPOINTS
# ============================================================

@app.get("/")
def home():
    return {
        "message": "Welcome to CodeMind API",
        "status": "running",
        "ui": "/ui/",
    }


@app.get("/health")
def health_check():
    return {"backend": "running", "ollama": get_model_info()}


# ============================================================
# REPOSITORIES
# ============================================================

@app.get("/repos")
def list_repositories():
    """List previously indexed repositories."""

    repos = []

    for path in sorted(DATA_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime):
        try:
            with open(path, "r", encoding="utf-8") as file:
                meta = json.load(file)

            analysis = meta.get("analysis", {})
            graph = analysis.get("graph", {})

            if not Path(meta["repo_path"]).is_dir():
                continue

            repos.append({
                "repo_id": meta["repo_id"],
                "name": meta.get("name", meta["repo_id"]),
                "files": meta.get("files", analysis.get("files_analyzed", 0)),
                "symbols": (
                    analysis.get("total_functions", 0)
                    + analysis.get("total_classes", 0)
                ),
                "edges": graph.get("total_edges", 0),
            })

        except (OSError, ValueError, KeyError):
            continue

    return {"repos": repos}


@app.post("/repos")
def add_repository(request: RepositoryRequest):
    """Clone, analyze and semantically index a Git repository."""

    repo = None

    try:
        repo = clone_repository(str(request.url))

        files = get_repository_files(repo["repo_path"])
        analysis = analyze_repository(files)

        repo["name"] = (
            repo["repo_url"].rstrip("/").split("/")[-1].removesuffix(".git")
        )
        repo["files"] = files
        repo["analysis"] = analysis

        # Build AST-aware chunks.
        chunks = build_chunks(repo)

        # Generate embeddings and store chunks in ChromaDB.
        try:
            indexed_chunks = add_chunks(repo["repo_id"], chunks)

        except Exception as error:
            # Do not leave an incomplete repository behind.
            try:
                delete_collection(repo["repo_id"])
                delete_repository(repo["repo_id"])
            except Exception:
                pass

            raise HTTPException(
                status_code=503,
                detail=f"Repository cloned, but vector indexing failed: {error}",
            )

        # Save metadata only after successful vector indexing.
        save_repository_metadata(
            repo["repo_id"],
            metadata_for(repo["repo_id"], repo),
        )

        repository_cache[repo["repo_id"]] = repo

        graph = analysis["graph"]

        return {
            "message": "Repository processed successfully",
            "repo_id": repo["repo_id"],
            "name": repo["name"],
            "files": len(files),
            "symbols": analysis["total_functions"] + analysis["total_classes"],
            "edges": graph["total_edges"],
            "indexed_chunks": indexed_chunks,
            "graph": {
                "total_nodes": graph["total_nodes"],
                "total_edges": graph["total_edges"],
            },
        }

    except HTTPException:
        raise

    except (ValueError, RuntimeError) as error:
        raise HTTPException(status_code=400, detail=str(error))


@app.get("/repos/{repo_id}")
def repository_details(repo_id: str):
    repo = get_repo_or_404(repo_id)

    return {
        "repo_id": repo_id,
        "name": repo["name"],
        "analysis": repo["analysis"],
    }


@app.get("/repos/{repo_id}/graph")
def repository_graph(repo_id: str):
    repo = get_repo_or_404(repo_id)
    graph = repo["analysis"].get("graph", {})

    return {
        "repo_id": repo_id,
        "name": repo["name"],
        "nodes": graph.get("nodes", []),
        "edges": graph.get("edges", []),
        "total_nodes": graph.get("total_nodes", 0),
        "total_edges": graph.get("total_edges", 0),
    }


@app.delete("/repos/{repo_id}")
def remove_repository(repo_id: str):
    """Delete a repository, its metadata and its vector collection."""

    if not repo_id.isalnum():
        raise HTTPException(status_code=400, detail="Invalid repository ID")

    metadata_path = DATA_DIR / f"{repo_id}.json"
    had_metadata = metadata_path.exists()

    try:
        removed_files = delete_repository(repo_id)

    except (ValueError, OSError) as error:
        raise HTTPException(
            status_code=500,
            detail=f"Could not delete repository files: {error}",
        )

    metadata_path.unlink(missing_ok=True)
    repository_cache.pop(repo_id, None)

    # Remove the repository's ChromaDB collection.
    vector_deleted = delete_collection(repo_id)

    if not removed_files and not had_metadata and not vector_deleted:
        raise HTTPException(status_code=404, detail="Repository not found")

    return {
        "deleted": repo_id,
        "vector_collection_deleted": vector_deleted,
    }


# ============================================================
# AI CODE EXPLANATION WITH CITATIONS
# ============================================================

EXPLAIN_SYSTEM_PROMPT = """You are CodeMind, an expert software engineer and codebase intelligence assistant.

Answer questions using only the supplied source code.

CITATION RULES:
1. Every important technical claim must have a source citation.
2. Use citation IDs exactly as provided, such as [S1] or [S2].
3. Never invent citation IDs.
4. Cite the source that actually supports the claim.
5. If the supplied code is insufficient, clearly say so.
6. Explain relevant classes, functions and relationships.
7. Keep the answer clear and technically accurate.
8. Be concise: at most about 150 words unless the user asks for detail."""


def prepare_explain(request: ExplainRequest):
    """Validate the request and build the prompt."""

    repo = get_repo_or_404(request.repo_id)

    if not request.query.strip():
        raise HTTPException(status_code=400, detail="Query cannot be empty")

    context, citations = build_context(repo, request.query)

    if not context:
        raise HTTPException(status_code=404, detail="No relevant source code found")

    prompt = (
        f"REPOSITORY: {repo['name']}\n\n"
        f"RELEVANT SOURCE CODE:\n{context}\n\n"
        f"USER QUESTION:\n{request.query}\n\n"
        "Explain your answer clearly.\n"
        "Include relevant file names, functions and classes.\n"
        "Cite your supporting source using the provided citation IDs."
    )

    return repo, prompt, citations


def finalize_explain(repo: dict, answer: str, citations: list) -> dict:
    used_ids = set(re.findall(r"\[(S\d+)\]", answer))
    valid_ids = {c["id"] for c in citations}

    used = [c for c in citations if c["id"] in used_ids]

    cited_by_model = bool(used)

    if not used:
        used = citations

    nodes, edges = subgraph_for_files(
        repo["analysis"].get("graph", {}),
        {c["file"] for c in used},
    )

    return {
        "answer": answer,
        "citations": used,
        "cited_by_model": cited_by_model,
        "invalid_citations": sorted(used_ids - valid_ids),
        "nodes": nodes,
        "edges": edges,
    }


@app.post("/explain")
def explain_repository(request: ExplainRequest):

    repo, prompt, citations = prepare_explain(request)

    try:
        answer = generate_response(
            prompt=prompt,
            system_prompt=EXPLAIN_SYSTEM_PROMPT,
        )

    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error))

    return finalize_explain(repo, answer, citations)


@app.post("/explain/stream")
def explain_stream(request: ExplainRequest):
    """Stream newline-delimited JSON events."""

    repo, prompt, citations = prepare_explain(request)

    def event(payload: dict) -> str:
        return json.dumps(payload) + "\n"

    def events():
        parts = []

        try:
            for chunk in generate_stream(prompt, EXPLAIN_SYSTEM_PROMPT):
                parts.append(chunk)
                yield event({"type": "token", "text": chunk})

        except RuntimeError as error:
            yield event({"type": "error", "detail": str(error)})
            return

        yield event({
            "type": "done",
            **finalize_explain(repo, "".join(parts), citations),
        })

    return StreamingResponse(
        events(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ============================================================
# IMPACT ANALYSIS (PURE GRAPH TRAVERSAL)
# ============================================================

@app.post("/impact")
def impact_analysis(request: SymbolRequest):

    repo = get_repo_or_404(request.repo_id)
    graph = repo["analysis"].get("graph", {})

    if not request.symbol.strip():
        raise HTTPException(status_code=400, detail="Symbol cannot be empty")

    starts = find_symbol_nodes(graph, request.symbol)

    if not starts:
        raise HTTPException(
            status_code=404,
            detail=(
                f"No function, method or class named "
                f"'{request.symbol}' in the analysed Python files."
            ),
        )

    nodes = {n["id"]: n for n in graph["nodes"]}

    reverse = {}

    for edge in graph["edges"]:
        if edge["type"] in ("calls", "inherits"):
            reverse.setdefault(edge["target"], []).append(edge["source"])

    distance = {node["id"]: 0 for node in starts}
    queue = deque(distance)

    while queue:
        current = queue.popleft()

        for caller in reverse.get(current, []):
            if caller not in distance:
                distance[caller] = distance[current] + 1
                queue.append(caller)

    start_ids = {node["id"] for node in starts}

    affected = [
        {
            "n": display_name(nodes[node_id]),
            "d": dist,
            "file": nodes[node_id]["file"],
            "line": nodes[node_id]["line"],
        }
        for node_id, dist in distance.items()
        if node_id not in start_ids and node_id in nodes
    ]

    affected.sort(key=lambda item: (item["d"], item["n"]))

    base_name = request.symbol.strip().removesuffix("()").rpartition(".")[2]

    resolved = {
        (edge["source"], edge.get("line"))
        for edge in graph["edges"]
        if edge["type"] == "calls" and edge["target"] in start_ids
    }

    possible = []
    seen_calls = set()

    for result in repo["analysis"]["results"]:
        if result.get("error") is not None:
            continue

        for call in result["calls"]:
            if call["name"] != base_name:
                continue

            if call["caller_class"]:
                caller_id = f"method:{call['file']}:{call['caller_class']}.{call['caller']}"
            else:
                caller_id = f"function:{call['file']}:{call['caller']}"

            key = (call["file"], call["line"])

            if (
                (caller_id, call["line"]) in resolved
                or caller_id in start_ids
                or key in seen_calls
            ):
                continue

            seen_calls.add(key)

            possible.append({
                "n": display_name(nodes[caller_id]) if caller_id in nodes else call["caller"],
                "file": call["file"],
                "line": call["line"],
            })

    forward = {}

    for edge in graph["edges"]:
        if edge["type"] == "calls":
            forward.setdefault(edge["source"], []).append(edge["target"])

    depth = {node["id"]: 0 for node in starts}
    queue = deque(depth)

    while queue:
        current = queue.popleft()

        if depth[current] >= 3:
            continue

        for callee in forward.get(current, []):
            if callee not in depth:
                depth[callee] = depth[current] + 1
                queue.append(callee)

    depends_on = sorted(
        (
            {
                "n": display_name(nodes[node_id]),
                "d": dist,
                "file": nodes[node_id]["file"],
                "line": nodes[node_id]["line"],
            }
            for node_id, dist in depth.items()
            if node_id not in start_ids and node_id in nodes
        ),
        key=lambda item: (item["d"], item["n"]),
    )

    tests = sorted({
        f"{item['file']}::{item['n'].removesuffix('()')}"
        for item in affected
        if is_test_path(item["file"])
    })

    tests_by_name = sorted({
        f"{item['file']}::{item['n'].removesuffix('()')}"
        for item in possible
        if is_test_path(item["file"])
    } - set(tests))

    files_touched = len({item["file"] for item in affected})

    if affected:
        risk = "Low" if len(affected) <= 3 else "Medium" if len(affected) <= 10 else "High"

        summary = (
            f"{risk} blast radius: {len(affected)} function(s)/class(es) in "
            f"{files_touched} file(s) depend on {request.symbol}, directly or indirectly."
        )

    elif possible:
        summary = (
            f"No confirmed callers, but {len(possible)} call(s) named "
            f"'{base_name}' exist that could not be matched to a single "
            "definition (listed below). Check them by hand."
        )

    else:
        summary = (
            f"No callers of {request.symbol} were found in the analysed Python "
            "files. If it is part of a public API or called dynamically, code "
            "outside this analysis may still depend on it."
        )

    return {
        "symbol": request.symbol,
        "defined_in": [f"{n['file']}:{n['line']}" for n in starts],
        "total_affected": len(affected),
        "affected": affected[:50],
        "possible_callers": possible[:30],
        "total_possible": len(possible),
        "depends_on": depends_on[:30],
        "tests": tests,
        "tests_by_name": tests_by_name[:20],
        "summary": summary,
    }


# ============================================================
# DEBUGGING (LLM SUGGESTION + SYNTAX CHECK)
# ============================================================

DEBUG_SYSTEM_PROMPT = """You are an expert debugging assistant.
You are given code and an error message. Reply in EXACTLY this format:

ROOT CAUSE: <one or two sentences>

FIXED CODE:
```
<the complete corrected code, same language, nothing omitted>
```"""


@app.post("/debug")
def debug_code(request: DebugRequest):

    code = request.code[:6000]
    error = request.error[:2000]

    prompt = f"CODE:\n{code}\n\nERROR:\n{error}\n\nFind the root cause and fix it."

    try:
        reply = generate_response(
            prompt=prompt,
            system_prompt=DEBUG_SYSTEM_PROMPT,
            num_predict=1000,
        )

    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    match = re.search(
        r"ROOT CAUSE:\s*(.*?)(?:\n\s*FIXED CODE:|```|$)",
        reply,
        re.DOTALL | re.IGNORECASE,
    )

    root_cause = (
        match.group(1).strip() if match else reply.strip()
    ) or reply.strip()

    patched = extract_code_block(reply) or code

    syntax_ok = None

    looks_python = bool(
        re.search(r"^\s*(def |class |import |from )", code, re.M)
    )

    if looks_python:
        try:
            ast.parse(patched)
            syntax_ok = True
        except SyntaxError:
            syntax_ok = False

    return {
        "root_cause": root_cause,
        "original": code.split("\n"),
        "patched": patched.split("\n"),
        "syntax_ok": syntax_ok,
        "changed": patched.strip() != code.strip(),
    }


# ============================================================
# TEST GENERATION (LLM, NOT EXECUTED)
# ============================================================

TESTS_SYSTEM_PROMPT = """You write pytest unit tests.
Return ONLY one fenced python code block containing the test file.
Cover normal input, edge cases, invalid input and boundary values.
Only assert behaviour you can see in the supplied source. Do not invent other functions."""


@app.post("/tests")
def generate_tests(request: SymbolRequest):

    repo = get_repo_or_404(request.repo_id)
    graph = repo["analysis"].get("graph", {})

    matches = [
        n for n in find_symbol_nodes(graph, request.symbol)
        if n["type"] in ("function", "method")
    ]

    if not matches:
        raise HTTPException(
            status_code=404,
            detail=f"No function or method named '{request.symbol}' found.",
        )

    node = matches[0]
    source = symbol_source(repo, node)
    module = node["file"].removesuffix(".py").replace("/", ".")

    prompt = (
        f"Write pytest tests for `{display_name(node)}` "
        f"from module `{module}`.\n\nSOURCE ({node['file']}:{node['line']}):\n{source}"
    )

    try:
        reply = generate_response(
            prompt=prompt,
            system_prompt=TESTS_SYSTEM_PROMPT,
            num_predict=1000,
        )

    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    return {
        "symbol": display_name(node),
        "file": node["file"],
        "line": node["line"],
        "code": extract_code_block(reply) or reply.strip(),
        "ambiguous": len(matches) > 1,
    }


# ============================================================
# STARTUP
# ============================================================

@app.on_event("startup")
def preload_model():
    """Load the model in the background."""

    threading.Thread(target=warm_up, daemon=True).start()


# ============================================================
# FRONTEND
# ============================================================

if FRONTEND_DIR.is_dir():
    app.mount(
        "/ui",
        StaticFiles(directory=FRONTEND_DIR, html=True),
        name="ui",
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        app,
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", "8000")),
    )
