
import os
import stat
import sys
import shutil
import uuid

from pathlib import Path
from git import Repo, GitCommandError


BASE_DIR = Path(__file__).resolve().parent
REPOS_DIR = BASE_DIR / "repositories"

REPOS_DIR.mkdir(exist_ok=True)

# Source-code extensions supported by CodeMind
SUPPORTED_EXTENSIONS = {
    ".py", ".js", ".jsx", ".ts", ".tsx",
    ".java", ".cpp", ".c", ".h", ".hpp",
    ".cs", ".go", ".rs", ".php",
    ".html", ".css", ".sql"
}

MAX_FILE_SIZE = 500 * 1024  # 500 KB


def max_repo_bytes() -> int:
    """Size limit from MAX_REPO_SIZE_MB (read lazily so .env is already loaded)."""

    try:
        return int(float(os.getenv("MAX_REPO_SIZE_MB", "100")) * 1024 * 1024)
    except ValueError:
        return 100 * 1024 * 1024


def working_tree_size(root: Path) -> int:
    """Total size in bytes of the checked-out files, ignoring .git."""

    total = 0

    for current_root, directories, filenames in os.walk(root):
        directories[:] = [d for d in directories if d != ".git"]

        for filename in filenames:
            try:
                total += (Path(current_root) / filename).stat().st_size
            except OSError:
                continue

    return total


def clone_repository(repo_url: str) -> dict:
    """
    Clone a public GitHub repository into the local repositories folder.
    """

    if not repo_url.startswith(("https://github.com/", "https://gitlab.com/")):
        raise ValueError("Only HTTPS GitHub or GitLab repository URLs are supported.")

    repo_id = str(uuid.uuid4())[:8]
    repo_path = REPOS_DIR / repo_id

    try:
        Repo.clone_from(
            repo_url,
            repo_path,
            depth=1
        )

        size = working_tree_size(repo_path)

        if size > max_repo_bytes():
            shutil.rmtree(repo_path, ignore_errors=True)

            raise ValueError(
                f"Repository is {size // (1024 * 1024)} MB, which is over the "
                f"{max_repo_bytes() // (1024 * 1024)} MB limit "
                "(MAX_REPO_SIZE_MB in .env)."
            )

        return {
            "repo_id": repo_id,
            "repo_url": repo_url,
            "repo_path": str(repo_path),
            "name": repo_path.name
        }

    except GitCommandError as error:
        if repo_path.exists():
            shutil.rmtree(repo_path, ignore_errors=True)

        raise RuntimeError(f"Repository cloning failed: {error}")


def get_repository_files(repo_path: str) -> list:
    """
    Collect supported source-code files from a cloned repository.
    """

    root = Path(repo_path).resolve()

    if not root.exists() or not root.is_dir():
        raise ValueError("Repository directory does not exist.")

    files = []

    for current_root, directories, filenames in os.walk(root):

        # Ignore unnecessary directories
        directories[:] = [
            directory for directory in directories
            if directory not in {
                ".git", "venv", ".venv",
                "__pycache__", "node_modules",
                "dist", "build"
            }
        ]

        for filename in filenames:

            file_path = Path(current_root) / filename

            if file_path.suffix.lower() not in SUPPORTED_EXTENSIONS:
                continue

            try:
                if file_path.stat().st_size > MAX_FILE_SIZE:
                    continue

                relative_path = file_path.relative_to(root)

                content = file_path.read_text(
                    encoding="utf-8",
                    errors="ignore"
                )

                files.append({
                    "path": str(relative_path).replace("\\", "/"),
                    "content": content,
                    "size": len(content)
                })

            except (OSError, ValueError):
                continue

    return files


def delete_repository(repo_id: str) -> bool:
    """
    Delete a cloned repository using its generated ID.
    """

    if not repo_id.isalnum():
        raise ValueError("Invalid repository ID.")

    repo_path = (REPOS_DIR / repo_id).resolve()

    if repo_path.parent != REPOS_DIR.resolve():
        raise ValueError("Invalid repository path.")

    if not repo_path.exists():
        return False

    # Git marks pack files read-only; on Windows rmtree then fails with
    # PermissionError unless we clear the flag and retry.
    def force_remove(func, path, *_):
        os.chmod(path, stat.S_IWRITE)
        func(path)

    if sys.version_info >= (3, 12):
        shutil.rmtree(repo_path, onexc=force_remove)
    else:
        shutil.rmtree(repo_path, onerror=force_remove)

    return True
