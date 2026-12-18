import os
import json
import requests

from pathlib import Path
from dotenv import load_dotenv

# Load environment variables from <project root>/.env
BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.2:3b")

# Reuse HTTP connections
session = requests.Session()

# Prompt (system + code + question) AND answer must fit in num_ctx.
# Smaller values = much faster on CPU. Override in .env if needed.
GENERATION_OPTIONS = {
    "temperature": 0.2,
    "num_predict": int(os.getenv("OLLAMA_NUM_PREDICT", "600")),
    "num_ctx": int(os.getenv("OLLAMA_NUM_CTX", "4096")),
}

KEEP_ALIVE = "30m"


def _payload(prompt: str, system_prompt, stream: bool, num_predict: int = None) -> dict:
    messages = []

    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})

    messages.append({"role": "user", "content": prompt})

    return {
        "model": OLLAMA_MODEL,
        "messages": messages,
        "stream": stream,
        "keep_alive": KEEP_ALIVE,
        "options": {
            **GENERATION_OPTIONS,
            **({"num_predict": num_predict} if num_predict else {}),
        },
    }


def _check_status(response):
    if response.status_code == 404:
        raise RuntimeError(
            f"Model '{OLLAMA_MODEL}' is not installed. "
            f"Run: ollama pull {OLLAMA_MODEL}"
        )

    response.raise_for_status()


def generate_response(prompt: str, system_prompt: str = None, num_predict: int = None) -> str:
    """Generate a full response using the configured local Ollama model."""

    try:
        response = session.post(
            f"{OLLAMA_BASE_URL}/api/chat",
            json=_payload(prompt, system_prompt, stream=False, num_predict=num_predict),
            timeout=300,
        )

        _check_status(response)

        return response.json()["message"]["content"]

    except requests.exceptions.ConnectionError:
        raise RuntimeError("Could not connect to Ollama. Make sure Ollama is running.")

    except requests.exceptions.Timeout:
        raise RuntimeError("Ollama request timed out. Try again.")

    except requests.exceptions.RequestException as error:
        raise RuntimeError(f"Ollama API error: {error}")

    except (KeyError, ValueError):
        raise RuntimeError("Invalid response received from Ollama.")


def generate_stream(prompt: str, system_prompt: str = None):
    """Yield the response in small text chunks as the model produces them."""

    try:
        with session.post(
            f"{OLLAMA_BASE_URL}/api/chat",
            json=_payload(prompt, system_prompt, stream=True),
            timeout=(10, 300),
            stream=True,
        ) as response:

            _check_status(response)

            for line in response.iter_lines():
                if not line:
                    continue

                data = json.loads(line)

                if data.get("error"):
                    raise RuntimeError(f"Ollama error: {data['error']}")

                chunk = data.get("message", {}).get("content", "")

                if chunk:
                    yield chunk

                if data.get("done"):
                    break

    except requests.exceptions.ConnectionError:
        raise RuntimeError("Could not connect to Ollama. Make sure Ollama is running.")

    except requests.exceptions.Timeout:
        raise RuntimeError("Ollama request timed out. Try again.")

    except requests.exceptions.RequestException as error:
        raise RuntimeError(f"Ollama API error: {error}")

    except ValueError:
        raise RuntimeError("Invalid response received from Ollama.")


def warm_up():
    """Load the model into memory so the first question isn't slow."""

    try:
        session.post(
            f"{OLLAMA_BASE_URL}/api/generate",
            json={"model": OLLAMA_MODEL, "keep_alive": KEEP_ALIVE},
            timeout=180,
        )
    except requests.exceptions.RequestException:
        pass


def get_model_info() -> dict:
    """Return information about the configured Ollama model."""

    try:
        response = session.get(f"{OLLAMA_BASE_URL}/api/tags", timeout=10)
        response.raise_for_status()

        models = response.json().get("models", [])

        wanted = {OLLAMA_MODEL}
        if ":" not in OLLAMA_MODEL:
            wanted.add(f"{OLLAMA_MODEL}:latest")

        for model in models:
            if model.get("name") in wanted:
                return {
                    "name": model.get("name"),
                    "size": model.get("size"),
                    "available": True,
                }

        return {
            "name": OLLAMA_MODEL,
            "available": False,
            "error": f"Model not installed. Run: ollama pull {OLLAMA_MODEL}",
        }

    except requests.exceptions.RequestException:
        return {
            "name": OLLAMA_MODEL,
            "available": False,
            "error": "Ollama is not reachable.",
        }
