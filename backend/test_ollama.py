
from ollama_client import generate_response, get_model_info

print("Checking Ollama model...")

print(get_model_info())

print("\nGenerating response...\n")

answer = generate_response(
    prompt="Explain what a Python function is in two sentences."
)

print(answer)
