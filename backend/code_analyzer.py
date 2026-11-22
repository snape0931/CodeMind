
import ast
from pathlib import Path


def analyze_python_file(file_path: str, content: str) -> dict:
    """
    Analyze a Python file and extract:
    - Classes
    - Functions
    - Class methods
    - Function and method calls
    - Inheritance information
    """

    try:
        tree = ast.parse(content)
    except SyntaxError as error:
        return {
            "file": file_path,
            "classes": [],
            "functions": [],
            "calls": [],
            "error": str(error)
        }

    classes = []
    functions = []
    calls = []

    def get_arguments(node):
        return [
            argument.arg
            for argument in (
                node.args.posonlyargs
                + node.args.args
                + node.args.kwonlyargs
            )
        ]

    def extract_calls(node, caller_name, caller_class=None):
        """
        Extract calls made inside a function or method.
        """

        for child in ast.walk(node):

            if not isinstance(child, ast.Call):
                continue

            if isinstance(child.func, ast.Name):
                call_name = child.func.id

            elif isinstance(child.func, ast.Attribute):
                call_name = child.func.attr

            else:
                continue

            calls.append({
                "name": call_name,
                "line": child.lineno,
                "caller": caller_name,
                "caller_class": caller_class,
                "file": file_path
            })

    # Analyze top-level definitions
    for node in tree.body:

        # -------------------------
        # Top-level functions
        # -------------------------

        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):

            functions.append({
                "name": node.name,
                "file": file_path,
                "line": node.lineno,
                "end_line": node.end_lineno,
                "arguments": get_arguments(node),
                "async": isinstance(node, ast.AsyncFunctionDef)
            })

            extract_calls(
                node,
                caller_name=node.name
            )

        # -------------------------
        # Classes
        # -------------------------

        elif isinstance(node, ast.ClassDef):

            methods = []

            # Extract parent class names
            bases = []

            for base in node.bases:

                if isinstance(base, ast.Name):
                    bases.append(base.id)

                elif isinstance(base, ast.Attribute):
                    bases.append(base.attr)

            for child in node.body:

                if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)):

                    methods.append({
                        "name": child.name,
                        "line": child.lineno,
                        "end_line": child.end_lineno,
                        "arguments": get_arguments(child),
                        "async": isinstance(child, ast.AsyncFunctionDef)
                    })

                    extract_calls(
                        child,
                        caller_name=child.name,
                        caller_class=node.name
                    )

            classes.append({
                "name": node.name,
                "file": file_path,
                "line": node.lineno,
                "end_line": node.end_lineno,
                "bases": bases,
                "methods": methods
            })

    return {
        "file": file_path,
        "classes": classes,
        "functions": functions,
        "calls": calls,
        "error": None
    }


def analyze_repository(files: list) -> dict:
    """
    Analyze all Python files and construct a code relationship graph.

    Graph node types:
    - file
    - class
    - function
    - method

    Graph edge types:
    - contains
    - calls
    - inherits
    """

    results = []

    # -------------------------
    # Analyze Python files
    # -------------------------

    for file in files:

        if Path(file["path"]).suffix.lower() != ".py":
            continue

        analysis = analyze_python_file(
            file_path=file["path"],
            content=file["content"]
        )

        results.append(analysis)

    # -------------------------
    # Initialize graph
    # -------------------------

    nodes = []
    edges = []

    # Symbol lookup tables
    function_lookup = {}
    method_lookup = {}
    class_lookup = {}

    # -------------------------
    # Create file nodes
    # -------------------------

    for result in results:

        if result["error"] is not None:
            continue

        file_path = result["file"]
        file_id = f"file:{file_path}"

        nodes.append({
            "id": file_id,
            "label": Path(file_path).name,
            "type": "file",
            "file": file_path,
            "line": 1
        })

        # -------------------------
        # Create class nodes
        # -------------------------

        for cls in result["classes"]:

            class_id = f"class:{file_path}:{cls['name']}"

            nodes.append({
                "id": class_id,
                "label": cls["name"],
                "type": "class",
                "file": file_path,
                "line": cls["line"]
            })

            class_lookup.setdefault(cls["name"], []).append({
                "id": class_id,
                "file": file_path,
                "bases": cls["bases"]
            })

            # File contains class
            edges.append({
                "source": file_id,
                "target": class_id,
                "type": "contains"
            })

            # -------------------------
            # Create method nodes
            # -------------------------

            for method in cls["methods"]:

                method_id = (
                    f"method:{file_path}:"
                    f"{cls['name']}.{method['name']}"
                )

                nodes.append({
                    "id": method_id,
                    "label": method["name"],
                    "type": "method",
                    "class": cls["name"],
                    "file": file_path,
                    "line": method["line"]
                })

                method_lookup.setdefault(
                    method["name"], []
                ).append({
                    "id": method_id,
                    "file": file_path,
                    "class": cls["name"]
                })

                # Class contains method
                edges.append({
                    "source": class_id,
                    "target": method_id,
                    "type": "contains"
                })

        # -------------------------
        # Create function nodes
        # -------------------------

        for function in result["functions"]:

            function_id = (
                f"function:{file_path}:{function['name']}"
            )

            nodes.append({
                "id": function_id,
                "label": function["name"],
                "type": "function",
                "file": file_path,
                "line": function["line"]
            })

            function_lookup.setdefault(
                function["name"], []
            ).append({
                "id": function_id,
                "file": file_path
            })

            # File contains function
            edges.append({
                "source": file_id,
                "target": function_id,
                "type": "contains"
            })

    # -------------------------
    # Resolve inheritance
    # -------------------------

    for class_name, class_entries in class_lookup.items():

        for class_entry in class_entries:

            for result in results:

                if result["file"] != class_entry["file"]:
                    continue

                for cls in result["classes"]:

                    if cls["name"] != class_name:
                        continue

                    for base_name in cls["bases"]:

                        parent_classes = class_lookup.get(
                            base_name, []
                        )

                        # Resolve only unambiguous parent classes
                        if len(parent_classes) == 1:

                            edges.append({
                                "source": class_entry["id"],
                                "target": parent_classes[0]["id"],
                                "type": "inherits"
                            })

    # -------------------------
    # Resolve function and method calls
    # -------------------------

    for result in results:

        if result["error"] is not None:
            continue

        file_path = result["file"]

        for call in result["calls"]:

            caller_name = call["caller"]
            caller_class = call["caller_class"]
            callee_name = call["name"]

            caller_id = None

            # Find the calling function or method
            if caller_class:

                candidates = method_lookup.get(
                    caller_name, []
                )

                for candidate in candidates:

                    if (
                        candidate["file"] == file_path
                        and candidate["class"] == caller_class
                    ):
                        caller_id = candidate["id"]
                        break

            else:

                candidates = function_lookup.get(
                    caller_name, []
                )

                for candidate in candidates:

                    if candidate["file"] == file_path:
                        caller_id = candidate["id"]
                        break

            if caller_id is None:
                continue

            target_id = None

            # First, try resolving a method call in the same class
            if caller_class:

                candidates = method_lookup.get(
                    callee_name, []
                )

                for candidate in candidates:

                    if (
                        candidate["file"] == file_path
                        and candidate["class"] == caller_class
                    ):
                        target_id = candidate["id"]
                        break

            # Then try a function in the same file
            if target_id is None:

                candidates = function_lookup.get(
                    callee_name, []
                )

                for candidate in candidates:

                    if candidate["file"] == file_path:
                        target_id = candidate["id"]
                        break

            # Resolve a method only when its name is unambiguous
            if target_id is None:

                candidates = method_lookup.get(
                    callee_name, []
                )

                if len(candidates) == 1:
                    target_id = candidates[0]["id"]

            # Resolve a function across files only when unambiguous
            if target_id is None:

                candidates = function_lookup.get(
                    callee_name, []
                )

                if len(candidates) == 1:
                    target_id = candidates[0]["id"]

            # Resolve class constructor calls
            if target_id is None:

                candidates = class_lookup.get(
                    callee_name, []
                )

                if len(candidates) == 1:
                    target_id = candidates[0]["id"]

            # Add only calls that point to known repository symbols
            if target_id is not None:

                edges.append({
                    "source": caller_id,
                    "target": target_id,
                    "type": "calls",
                    "line": call["line"]
                })

    # -------------------------
    # Remove duplicate edges
    # -------------------------

    unique_edges = []
    seen_edges = set()

    for edge in edges:

        edge_key = (
            edge["source"],
            edge["target"],
            edge["type"],
            edge.get("line")
        )

        if edge_key not in seen_edges:
            seen_edges.add(edge_key)
            unique_edges.append(edge)

    # -------------------------
    # Calculate statistics
    # -------------------------

    total_functions = sum(
        len(result["functions"])
        + sum(len(cls["methods"]) for cls in result["classes"])
        for result in results
    )

    total_classes = sum(
        len(result["classes"])
        for result in results
    )

    total_calls = sum(
        len(result["calls"])
        for result in results
    )

    return {
        "files_analyzed": len(results),
        "total_functions": total_functions,
        "total_classes": total_classes,
        "total_calls": total_calls,
        "results": results,
        "graph": {
            "nodes": nodes,
            "edges": unique_edges,
            "total_nodes": len(nodes),
            "total_edges": len(unique_edges)
        }
    }
