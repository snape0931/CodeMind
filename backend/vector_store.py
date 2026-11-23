
import chromadb
import hashlib
import re

from pathlib import Path


# ============================================================
# DATABASE CONFIGURATION
# ============================================================

BACKEND_DIR = Path(__file__).resolve().parent
VECTOR_DB_DIR = BACKEND_DIR / "vector_db"

VECTOR_DB_DIR.mkdir(parents=True, exist_ok=True)

client = chromadb.PersistentClient(
    path=str(VECTOR_DB_DIR)
)


# ============================================================
# COLLECTION MANAGEMENT
# ============================================================

def get_collection_name(repo_id: str) -> str:
    """Generate a valid, repository-specific collection name."""

    safe_id = re.sub(r"[^a-zA-Z0-9_-]", "_", repo_id)

    if len(safe_id) < 3:
        safe_id = f"repo_{safe_id}"

    return f"codemind_{safe_id}"[:63]


def get_collection(repo_id: str):
    """Get or create a persistent collection for a repository."""

    return client.get_or_create_collection(
        name=get_collection_name(repo_id),
        metadata={"hnsw:space": "cosine"}
    )


# ============================================================
# CHUNK NORMALIZATION
# ============================================================

def normalize_chunk(chunk: dict) -> dict:
    """
    Convert existing CodeMind chunks into a consistent format.

    Supports:
    - text, start, end
    - content, start_line, end_line
    """

    content = chunk.get("content") or chunk.get("text", "")

    return {
        "file": str(chunk.get("file", "unknown")),
        "start_line": int(
            chunk.get("start_line", chunk.get("start", 0))
        ),
        "end_line": int(
            chunk.get("end_line", chunk.get("end", 0))
        ),
        "name": str(chunk.get("name", "")),
        "type": str(chunk.get("type", "code")),
        "content": content
    }


def generate_chunk_id(chunk: dict) -> str:
    """Generate a stable ID based on location and content."""

    identity = (
        f"{chunk['file']}:"
        f"{chunk['start_line']}:"
        f"{chunk['end_line']}:"
        f"{chunk['content']}"
    )

    return hashlib.sha256(identity.encode("utf-8")).hexdigest()


# ============================================================
# VECTOR STORAGE
# ============================================================

def add_chunks(repo_id: str, chunks: list[dict]) -> int:
    """
    Replace a repository's existing indexed chunks with new chunks.

    This prevents stale chunks from surviving reindexing.
    """

    from embedding_service import generate_embeddings

    collection = get_collection(repo_id)

    normalized = [
        normalize_chunk(chunk)
        for chunk in chunks
    ]

    normalized = [
        chunk for chunk in normalized
        if chunk["content"].strip()
    ]

    # Remove previous indexed data.
    collection.delete(where={"file": {"$ne": ""}})

    if not normalized:
        return 0

    ids = [
        generate_chunk_id(chunk)
        for chunk in normalized
    ]

    documents = [
        chunk["content"]
        for chunk in normalized
    ]

    metadatas = [
        {
            "file": chunk["file"],
            "start_line": chunk["start_line"],
            "end_line": chunk["end_line"],
            "name": chunk["name"],
            "type": chunk["type"]
        }
        for chunk in normalized
    ]

    embeddings = generate_embeddings(documents)

    collection.upsert(
        ids=ids,
        documents=documents,
        embeddings=embeddings,
        metadatas=metadatas
    )

    return len(ids)


# ============================================================
# SEMANTIC SEARCH
# ============================================================

def search_chunks(
    repo_id: str,
    query: str,
    top_k: int = 5
) -> list[dict]:
    """Retrieve semantically similar code chunks."""

    from embedding_service import generate_embedding

    if not query.strip() or top_k <= 0:
        return []

    collection = get_collection(repo_id)

    count = collection.count()

    if count == 0:
        return []

    query_embedding = generate_embedding(query)

    results = collection.query(
        query_embeddings=[query_embedding],
        n_results=min(top_k, count),
        include=[
            "documents",
            "metadatas",
            "distances"
        ]
    )

    retrieved = []

    for i, chunk_id in enumerate(results["ids"][0]):
        retrieved.append({
            "id": chunk_id,
            "content": results["documents"][0][i],
            "metadata": results["metadatas"][0][i],
            "distance": results["distances"][0][i]
        })

    return retrieved


# ============================================================
# COLLECTION DELETION
# ============================================================

def delete_collection(repo_id: str) -> bool:
    """Delete a repository's vector collection."""

    try:
        client.delete_collection(
            name=get_collection_name(repo_id)
        )
        return True

    except Exception:
        return False
