from backend.code_analyzer import analyze_python_file, analyze_repository

SAMPLE = """
class Calculator:

    def add(self, a, b):
        return a + b

    def double(self, a):
        return self.add(a, a)


def main():
    calc = Calculator()
    result = calc.add(10, 20)
    print(result)
"""


def test_extracts_symbols():
    result = analyze_python_file("sample.py", SAMPLE)

    assert result["error"] is None
    assert [c["name"] for c in result["classes"]] == ["Calculator"]
    assert [m["name"] for m in result["classes"][0]["methods"]] == ["add", "double"]
    assert [f["name"] for f in result["functions"]] == ["main"]


def test_syntax_error_is_reported():
    assert analyze_python_file("bad.py", "def (:")["error"]


def test_graph_edges():
    graph = analyze_repository([{"path": "sample.py", "content": SAMPLE}])["graph"]
    calls = {(e["source"], e["target"]) for e in graph["edges"] if e["type"] == "calls"}

    # self.add() inside double() resolves to the same class
    assert (
        "method:sample.py:Calculator.double",
        "method:sample.py:Calculator.add",
    ) in calls
    # Calculator() constructor call from main()
    assert ("function:sample.py:main", "class:sample.py:Calculator") in calls


def test_common_method_names_are_not_linked():
    code = "class A:\n    def get(self): pass\n\ndef f(d):\n    return d.get('x')\n"
    graph = analyze_repository([{"path": "a.py", "content": code}])["graph"]

    assert not [e for e in graph["edges"] if e["type"] == "calls"]


if __name__ == "__main__":
    import pytest, sys
    sys.exit(pytest.main([__file__, "-q"]))
