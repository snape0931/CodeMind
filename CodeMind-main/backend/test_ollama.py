"""Manual check that Ollama is reachable. Run from backend/: python test_ollama.py"""

from ollama_client import generate_response, get_model_info


def main():
    print("Checking Ollama model...")
    print(get_model_info())

    print("\nGenerating response...\n")
    print(generate_response(prompt="Explain what a Python function is in two sentences."))


if __name__ == "__main__":
    main()
