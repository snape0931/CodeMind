
from code_analyzer import analyze_python_file

sample_code = """
class Calculator:

    def add(self, a, b):
        return a + b

    def multiply(self, a, b):
        return a * b


def main():
    calc = Calculator()
    result = calc.add(10, 20)
    print(result)
"""

result = analyze_python_file(
    file_path="sample.py",
    content=sample_code
)

print(result)
