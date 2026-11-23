# CodeMind

Index a GitHub repo, ask questions about it (answers cite files and lines), see its call graph, trace the impact of changing a function, and get AI debugging/test suggestions. Runs fully local with Ollama.

## Folder layout (this matters)

```
codemind/
├── .env                 <- must be named exactly ".env", in the project root
├── requirements.txt
├── backend/             <- main.py, ollama_client.py, repo_manager.py, code_analyzer.py
└── frontend/            <- index.html, app.html, app.js, style.css
```

## One-time setup

1. Install **Git** (`git --version` must work) and **Python 3.9+**.
2. Install **Ollama** from https://ollama.com, then: `ollama pull llama3.2:3b`
3. From the project root:
   ```
   python -m venv venv
   venv\Scripts\activate          # Windows   (macOS/Linux: source venv/bin/activate)
   pip install -r requirements.txt
   ```

## Run

```
cd backend
python main.py
```

Open **http://127.0.0.1:8000/ui/** (landing page; click "Open CodeMind").
Check http://127.0.0.1:8000/health: `ollama.available` should be `true`.

> Don't start it with `uvicorn --reload`: cloning writes files inside `backend/`, and the reloader restarts the server mid-clone.

## Tests

```
cd backend
pip install pytest
pytest test_analyzer.py
python test_ollama.py      # manual Ollama check
```

## Speed tips

- Answers now **stream** word by word, and the model is pre-loaded when the server starts.
- Only the functions/methods that match your question are sent to the model, and answers are kept short by default. Ask "explain in detail" for longer ones.
- Check `ollama ps`: if it says `100% CPU`, there is no GPU acceleration. A smaller model is the biggest win:
  `ollama pull qwen2.5-coder:1.5b` then set `OLLAMA_MODEL=qwen2.5-coder:1.5b` in `.env` and restart.
- Tune `OLLAMA_NUM_CTX`, `OLLAMA_NUM_PREDICT` and `CONTEXT_CHARS` in `.env`. Lower = faster, less detail.

## Deleting a repository

Hover a repository card and click the **✕** (always visible on touch screens). This removes the cloned files and saved analysis.

## Notes

- Only **Python** files are analysed for the graph and impact analysis; other languages can still be retrieved for Q&A.
- Debug and test generation are AI suggestions. They are **not executed**; debug only checks Python syntax.
- First answer is slow while the model loads; a 3B model on CPU can take a minute or more.
