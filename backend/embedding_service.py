
import requests

from backend.ollama_client import OLLAMA_BASE_URL

EMBEDDING_MODEL = "nomic-embed-text"

SESSION = requests.Session()

def generate_embedding(text: str) -> list[float]:
    """
    Generate an embedding vector for a given text using Ollama.
    """

    if not text or not text.strip():
        raise ValueError("Cannot generate an embedding for empty text.")

    try:
        response = SESSION.post(
            f"{OLLAMA_BASE_URL}/api/embed",
            json={
                "model": EMBEDDING_MODEL,
                "input": text
            },
            timeout=120
        )

        response.raise_for_status()

        data = response.json()
        embeddings = data.get("embeddings", [])

        if not embeddings:
            raise RuntimeError("Ollama returned no embedding.")

        return embeddings[0]

    except requests.RequestException as error:
        raise RuntimeError(
            f"Embedding generation failed: {error}"
        ) from error


def generate_embeddings(texts: list[str]) -> list[list[float]]:
    """
    Generate embeddings for multiple texts.
    """

    if not texts:
        return []

    try:
        response = SESSION.post(
            f"{OLLAMA_BASE_URL}/api/embed",
            json={
                "model": EMBEDDING_MODEL,
                "input": texts
            },
            timeout=300
        )

        response.raise_for_status()

        data = response.json()
        embeddings = data.get("embeddings", [])

        if len(embeddings) != len(texts):
            raise RuntimeError("Embedding count does not match input count.")

        return embeddings

    except requests.RequestException as error:
        raise RuntimeError(
            f"Batch embedding generation failed: {error}"
        ) from error
