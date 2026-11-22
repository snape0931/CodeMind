
import os
import requests

from pathlib import Path
from dotenv import load_dotenv

# Load environment variables
BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

OLLAMA_BASE_URL = os.getenv(
    "OLLAMA_BASE_URL",
    "http://localhost:11434"
)

OLLAMA_MODEL = os.getenv(
    "OLLAMA_MODEL",
    "llama3.2:3b"
)

# Reuse HTTP connections
session = requests.Session()

# Model generation settings
GENERATION_OPTIONS = {
    "temperature": 0.2,
    "num_predict": 500,
    "num_ctx": 4096
}


def generate_response(prompt: str, system_prompt: str = None) -> str:
    """
    Generate a response using the configured local Ollama model.
    """

    messages = []

    if system_prompt:
        messages.append({
            "role": "system",
            "content": system_prompt
        })

    messages.append({
        "role": "user",
        "content": prompt
    })

    payload = {
        "model": OLLAMA_MODEL,
        "messages": messages,
        "stream": False,
        "keep_alive": "10m",
        "options": GENERATION_OPTIONS
    }

    try:
        response = session.post(
            f"{OLLAMA_BASE_URL}/api/chat",
            json=payload,
            timeout=300
        )

        response.raise_for_status()

        result = response.json()

        return result["message"]["content"]

    except requests.exceptions.ConnectionError:
        raise RuntimeError(
            "Could not connect to Ollama. Make sure Ollama is running."
        )

    except requests.exceptions.Timeout:
        raise RuntimeError(
            "Ollama request timed out. Try again."
        )

    except requests.exceptions.RequestException as error:
        raise RuntimeError(f"Ollama API error: {error}")

    except (KeyError, ValueError):
        raise RuntimeError("Invalid response received from Ollama.")


def get_model_info() -> dict:
    """
    Return information about the configured Ollama model.
    """

    try:
        response = session.get(
            f"{OLLAMA_BASE_URL}/api/tags",
            timeout=10
        )

        response.raise_for_status()

        models = response.json().get("models", [])

        for model in models:
            if model.get("name") == OLLAMA_MODEL:
                return {
                    "name": model.get("name"),
                    "size": model.get("size"),
                    "available": True
                }

        return {
            "name": OLLAMA_MODEL,
            "available": False
        }

    except requests.exceptions.RequestException:
        return {
            "name": OLLAMA_MODEL,
            "available": False,
            "error": "Ollama is not reachable."
        }
