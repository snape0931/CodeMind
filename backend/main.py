
import os
import json
import re

from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, HttpUrl

from ollama_client import generate_response, get_model_info
from repo_manager import clone_repository, get_repository_files
from code_analyzer import analyze_repository


# ============================================================
# ENVIRONMENT CONFIGURATION
# ============================================================

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

BACKEND_DIR = Path(__file__).resolve().parent
DATA_DIR = BACKEND_DIR / "repository_data"
REPOSITORIES_DIR = BACKEND_DIR / "repositories"

DATA_DIR.mkdir(exist_ok=True)
REPOSITORIES_DIR.mkdir(exist_ok=True)


# ============================================================
# REPOSITORY CACHE
# ============================================================

repository_cache = {}


# ============================================================
# PERSISTENT STORAGE
# ============================================================

def save_repository_metadata(repo_id: str, metadata: dict):
    """Save repository metadata to disk."""

    metadata_path = DATA_DIR / f"{repo_id}.json"

    with open(metadata_path, "w", encoding="utf-8") as file:
        json.dump(metadata, file, indent=4)


def load_repository(repo_id: str):
    """Load repository from memory cache or persistent storage."""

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

        # Load source files
        repo["files"] = get_repository_files(str(repo_path))

        # Rebuild analysis if an older saved repository
        # does not contain the new graph structure.
        analysis = repo.get("analysis")

        if not isinstance(analysis, dict) or "graph" not in analysis:

            analysis = analyze_repository(repo["files"])
            repo["analysis"] = analysis

            save_repository_metadata(
                repo_id,
                {
                    "repo_id": repo_id,
                    "repo_url": repo["repo_url"],
                    "repo_path": repo["repo_path"],
                    "name": repo.get("name", repo_id),
                    "analysis": analysis
                }
            )

        repo.setdefault("name", repo_id)

        repository_cache[repo_id] = repo

        return repo

    except (OSError, ValueError, KeyError, TypeError):
        return None


# ============================================================
# KEYWORD EXTRACTION
# ============================================================

STOP_WORDS = {
    "the", "is", "are", "a", "an", "and", "or", "to",
    "of", "in", "on", "for", "with", "what", "how",
    "does", "do", "this", "that", "explain", "describe",
    "show", "me", "about", "from", "which", "where",
    "can", "could", "would", "should", "please", "tell"
}


def extract_keywords(text: str):
    """Extract meaningful keywords from a question."""

    words = re.findall(
        r"[a-zA-Z_][a-zA-Z0-9_]*",
        text.lower()
    )

    return {
        word for word in words
        if len(word) > 2 and word not in STOP_WORDS
    }


# ============================================================
# RELEVANT FILE RETRIEVAL
# ============================================================

def retrieve_relevant_files(repo, query: str, max_files=4):
    """Find source files relevant to the user's question."""

    keywords = extract_keywords(query)
    scored_files = []

    for file in repo["files"]:

        if not file["path"].endswith(".py"):
            continue

        path = file["path"].lower()
        content = file["content"].lower()

        score = 0

        for keyword in keywords:

            if keyword in path:
                score += 5

            score += min(content.count(keyword), 5)

        if score > 0:
            scored_files.append((score, file))

    scored_files.sort(
        key=lambda item: item[0],
        reverse=True
    )

    selected_files = [
        file for _, file in scored_files[:max_files]
    ]

    # Fallback if no relevant files are found
    if not selected_files:

        selected_files = [
            file for file in repo["files"]
            if file["path"].endswith(".py")
        ][:2]

    return selected_files


# ============================================================
# CONTEXT BUILDING WITH SOURCE CITATIONS
# ============================================================

def build_context(repo, query: str):
    """Build relevant source context with line-numbered citations."""

    selected_files = retrieve_relevant_files(repo, query)

    context_parts = []
    citations = []

    MAX_TOTAL_CHARS = 14000
    MAX_FILE_CHARS = 4500

    total_chars = 0

    for file in selected_files:

        path = file["path"]
        lines = file["content"].splitlines()

        remaining = MAX_TOTAL_CHARS - total_chars

        if remaining <= 0:
            break

        allowed_chars = min(
            MAX_FILE_CHARS,
            remaining
        )

        formatted_lines = []
        used_chars = 0
        last_line = 0

        for line_number, line in enumerate(lines, start=1):

            formatted_line = f"{line_number}: {line}\n"

            if used_chars + len(formatted_line) > allowed_chars:
                break

            formatted_lines.append(formatted_line)
            used_chars += len(formatted_line)
            last_line = line_number

        if not formatted_lines:
            continue

        source_id = f"S{len(citations) + 1}"

        source = "".join(formatted_lines)

        context_part = (
            f"\n[SOURCE {source_id}]\n"
            f"FILE: {path}\n"
            f"CODE:\n{source}\n"
        )

        context_parts.append(context_part)

        citations.append({
            "id": source_id,
            "file": path,
            "start_line": 1,
            "end_line": last_line
        })

        total_chars += len(context_part)

    return "\n".join(context_parts), citations


# ============================================================
# FASTAPI APPLICATION
# ============================================================

app = FastAPI(
    title="CodeMind API",
    description="AI-powered Codebase Intelligence Platform",
    version="1.1.0"
)


# ============================================================
# CORS CONFIGURATION
# ============================================================

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)


# ============================================================
# REQUEST MODELS
# ============================================================

class RepositoryRequest(BaseModel):
    url: HttpUrl


class ExplainRequest(BaseModel):
    repo_id: str
    query: str


# ============================================================
# HOME ENDPOINT
# ============================================================

@app.get("/")
def home():

    return {
        "message": "Welcome to CodeMind API",
        "status": "running"
    }


# ============================================================
# HEALTH ENDPOINT
# ============================================================

@app.get("/health")
def health_check():

    return {
        "backend": "running",
        "ollama": get_model_info()
    }


# ============================================================
# CLONE AND ANALYZE REPOSITORY
# ============================================================

@app.post("/repos")
def add_repository(request: RepositoryRequest):

    try:

        repo = clone_repository(str(request.url))

        files = get_repository_files(repo["repo_path"])

        analysis = analyze_repository(files)

        repo["files"] = files
        repo["analysis"] = analysis

        metadata = {
            "repo_id": repo["repo_id"],
            "repo_url": repo["repo_url"],
            "repo_path": repo["repo_path"],
            "name": (
                repo["repo_url"]
                .rstrip("/")
                .split("/")[-1]
                .removesuffix(".git")
            ),
            "analysis": analysis
        }

        repo["name"] = metadata["name"]

        save_repository_metadata(
            repo["repo_id"],
            metadata
        )

        # Store in memory for faster subsequent requests
        repository_cache[repo["repo_id"]] = repo

        graph = analysis.get("graph", {})

        return {
            "message": "Repository processed successfully",
            "repo_id": repo["repo_id"],
            "name": repo["name"],
            "files": len(files),
            "symbols": (
                analysis["total_functions"]
                + analysis["total_classes"]
            ),
            "edges": graph.get(
                "total_edges",
                analysis["total_calls"]
            ),
            "graph": {
                "total_nodes": graph.get("total_nodes", 0),
                "total_edges": graph.get("total_edges", 0)
            }
        }

    except (ValueError, RuntimeError) as error:

        raise HTTPException(
            status_code=400,
            detail=str(error)
        )


# ============================================================
# REPOSITORY DETAILS
# ============================================================

@app.get("/repos/{repo_id}")
def repository_details(repo_id: str):

    repo = load_repository(repo_id)

    if not repo:

        raise HTTPException(
            status_code=404,
            detail="Repository not found"
        )

    return {
        "repo_id": repo_id,
        "name": repo["name"],
        "analysis": repo["analysis"]
    }


# ============================================================
# CODE RELATIONSHIP GRAPH
# ============================================================

@app.get("/repos/{repo_id}/graph")
def repository_graph(repo_id: str):

    repo = load_repository(repo_id)

    if not repo:

        raise HTTPException(
            status_code=404,
            detail="Repository not found"
        )

    graph = repo["analysis"].get("graph", {})

    return {
        "repo_id": repo_id,
        "name": repo["name"],
        "nodes": graph.get("nodes", []),
        "edges": graph.get("edges", []),
        "total_nodes": graph.get("total_nodes", 0),
        "total_edges": graph.get("total_edges", 0)
    }


# ============================================================
# AI CODE EXPLANATION WITH CITATIONS
# ============================================================

@app.post("/explain")
def explain_repository(request: ExplainRequest):

    repo = load_repository(request.repo_id)

    if not repo:

        raise HTTPException(
            status_code=404,
            detail="Repository not found"
        )

    if not request.query.strip():

        raise HTTPException(
            status_code=400,
            detail="Query cannot be empty"
        )

    # Retrieve relevant source files
    context, citations = build_context(
        repo,
        request.query
    )

    if not context:

        raise HTTPException(
            status_code=404,
            detail="No relevant source code found"
        )

    system_prompt = """
    You are CodeMind, an expert software engineer
    and codebase intelligence assistant.

    Answer questions using only the supplied source code.

    CITATION RULES:

    1. Every important technical claim must have a source citation.
    2. Use citation IDs exactly as provided, such as [S1] or [S2].
    3. Never invent citation IDs.
    4. Cite the source that actually supports the claim.
    5. If the supplied code is insufficient, clearly say so.
    6. Explain relevant classes, functions and relationships.
    7. Keep the answer clear and technically accurate.
    """

    prompt = f"""
    REPOSITORY: {repo["name"]}

    RELEVANT SOURCE CODE:
    {context}

    USER QUESTION:
    {request.query}

    Explain your answer clearly.
    Include relevant file names, functions and classes.
    Cite your supporting source using the provided citation IDs.
    """

    try:

        answer = generate_response(
            prompt=prompt,
            system_prompt=system_prompt
        )

        # Keep only citation references used in the answer
        used_ids = set(
            re.findall(r"\[(S\d+)\]", answer)
        )

        used_citations = [
            citation
            for citation in citations
            if citation["id"] in used_ids
        ]

        graph = repo["analysis"].get("graph", {})

        return {
            "answer": answer,
            "citations": used_citations,
            "nodes": graph.get("nodes", []),
            "edges": graph.get("edges", [])
        }

    except RuntimeError as error:

        raise HTTPException(
            status_code=503,
            detail=str(error)
        )
