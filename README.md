# 🧠 CodeMind — AI-Powered Codebase Intelligence Platform

**Understand. Analyze. Debug. Improve.**

CodeMind is an AI-powered codebase intelligence platform designed to help developers understand, analyze, and interact with entire code repositories using Large Language Models (LLMs).

By combining **Generative AI, Python AST-based code analysis, and locally hosted LLMs through Ollama**, CodeMind aims to make code exploration and repository understanding faster, smarter, and more accessible.

Instead of manually navigating hundreds of files, developers can use CodeMind to gain insights into their codebase through an intelligent interface.

---

## ✨ Key Features

- **Repository Analysis:** Clone and analyze GitHub repositories to understand their structure and contents.
- **Code Understanding:** Analyze Python source files using Abstract Syntax Trees (AST).
- **AI-Powered Code Assistance:** Interact with your codebase using a locally hosted LLM.
- **Code Explanation:** Get AI-generated explanations to understand code and its functionality.
- **Debugging Assistance:** Identify potential issues and get suggestions for improving code.
- **Codebase Intelligence:** Extract information about functions, classes, and function calls.
- **Modern Web Interface:** Interactive frontend built using HTML, CSS, and JavaScript.
- **Local AI Inference:** Use Ollama to run LLMs locally instead of relying entirely on external AI APIs.

## 🛠️ Tech Stack

| Component | Technologies |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Python, FastAPI |
| AI / LLM | Ollama, Llama 3.2 |
| Code Analysis | Python AST |
| Repository Management | GitPython |
| API Communication | REST API |
| Environment Management | Python Virtual Environment, dotenv |

## 🏗️ Project Architecture

```text
CodeMind/
│
├── frontend/
│   ├── index.html          # Landing page
│   ├── app.html            # Main application interface
│   ├── style.css           # Frontend styling
│   └── app.js              # Frontend logic and API integration
│
├── backend/
│   ├── main.py             # FastAPI application
│   ├── ollama_client.py    # Ollama integration
│   ├── repo_manager.py     # Repository cloning and file handling
│   ├── code_analyzer.py    # Repository analysis
│   ├── requirements.txt    # Python dependencies
│   └── venv/               # Virtual environment (local only)
│
├── .env                    # Environment configuration
├── .gitignore
└── README.md
```

## ⚙️ How It Works

CodeMind follows a modular architecture that combines repository processing, static code analysis, and AI-powered assistance.

1. **Repository Input:** The user provides a GitHub repository URL.
2. **Repository Processing:** The backend clones the repository and retrieves its files.
3. **Code Analysis:** Python AST is used to extract structural information, including classes, functions, and function calls.
4. **AI Integration:** Relevant code context is processed and sent to a locally running LLM through Ollama.
5. **Response Generation:** The AI generates contextual responses to help users understand and work with their codebase.
6. **Frontend Integration:** FastAPI communicates with the frontend to display the results.

## 🚀 Getting Started

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR_USERNAME/CodeMind.git
cd CodeMind
```

### 2. Set Up the Backend

Navigate to the backend directory:

```bash
cd backend
```

Create a virtual environment:

```bash
python -m venv venv
```

Activate it on Windows:

```powershell
venv\Scripts\activate
```

Install the dependencies:

```bash
pip install -r requirements.txt
```

### 3. Install and Configure Ollama

Download Ollama from:

https://ollama.com/

Pull the required model:

```bash
ollama pull llama3.2:3b
```

Ensure that Ollama is running locally.

### 4. Configure Environment Variables

Create a `.env` file in the project root directory:

```env
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2:3b

HOST=127.0.0.1
PORT=8000

MAX_REPO_SIZE_MB=100
```

Adjust the configuration according to your environment.

### 5. Start the Backend

From the backend directory, run:

```bash
uvicorn main:app --reload
```

The FastAPI backend will be available at:

```text
http://127.0.0.1:8000
```

API documentation:

```text
http://127.0.0.1:8000/docs
```

### 6. Launch the Frontend

Open the `frontend` directory in VS Code.

Launch `index.html` using the Live Server extension.

The frontend communicates with the FastAPI backend running on port `8000`.

---

## 🧩 Core Components

### 1. Repository Manager
Responsible for cloning GitHub repositories and retrieving source files for further processing.

### 2. Code Analyzer
Uses Python's built-in AST module to extract:
- Class definitions
- Function definitions
- Function calls
- Structural information
- Syntax errors

### 3. Ollama Client
Handles communication with the locally hosted LLM, allowing CodeMind to generate AI-powered responses.

### 4. FastAPI Backend
Acts as the central integration layer connecting repository processing, code analysis, and AI inference.

### 5. Interactive Frontend
Provides a web-based interface through which users interact with CodeMind and access repository insights.

## 🔮 Future Enhancements

- Support for multiple programming languages.
- Advanced Retrieval-Augmented Generation (RAG) for repository-level context retrieval.
- Dependency and function-call graph visualization.
- Intelligent bug detection and debugging recommendations.
- Automated unit test generation.
- Code quality analysis and optimization suggestions.
- Multi-file contextual reasoning.
- Developer productivity analytics.

## 🎯 Project Objective

The goal of CodeMind is to bridge the gap between traditional static code analysis and modern AI-powered development tools.

By integrating repository-level understanding with locally hosted LLMs, CodeMind aims to provide developers with an intelligent assistant capable of understanding not just individual code snippets, but the broader structure and functionality of an entire codebase.

---

## 👩‍💻 Author

**Saumya Srivastava**

Electronics and Communication Engineering | BITS Pilani, K. K. Birla Goa Campus

---

*CodeMind — Making Codebases Easier to Understand.*
