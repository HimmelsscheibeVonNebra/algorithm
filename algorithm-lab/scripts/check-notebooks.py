#!/usr/bin/env python3
"""check-notebooks.py — 장 메타데이터(data/chapters/*.json)와 노트북이 서로 맞는지 보고,
노트북의 코드 셀을 차례로 실행해 본다. 브라우저 시험(check-headless.mjs)보다 빠르고 가볍다.

    python3 scripts/check-notebooks.py             # 전체 장
    python3 scripts/check-notebooks.py ch03 ch13   # 골라서

로컬 파이썬에 numpy, matplotlib, networkx 가 있어야 한다. 그림은 그리지 않는다(Agg).
끝나고 0이 아니면 하나라도 틀린 것이다.
"""
import ast
import contextlib
import io
import json
import re
import sys
import time
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "chapters"
FILES = ROOT / "jupyter-lite" / "files"

# 노트북이 쓸 수 있는 패키지. Pyodide 기본 패키지 목록에 있는 것만 적는.
ALLOWED_THIRD_PARTY = {"numpy", "matplotlib", "networkx"}


def imported_modules(code):
    for node in ast.walk(ast.parse(code)):
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield alias.name.split(".")[0]
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            yield node.module.split(".")[0]


def is_stdlib(name):
    if name in sys.stdlib_module_names:
        return True
    try:
        spec = __import__("importlib.util", fromlist=["find_spec"]).find_spec(name)
    except (ImportError, ValueError):
        return False
    return spec is not None and spec.origin in ("built-in", "frozen")


def run_notebook(path):
    """코드 셀을 한 이름 공간에서 차례로 실행하고 (그림 수, 셀당 시간, 경고)를 돌려준다."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.text
    import matplotlib.pyplot as plt

    # 음수 부호를 ASCII 로 그린다(matplotlib 의 기본값은 U+2212). 아래 그림 글자 검사가 걸리지 않도록.
    plt.rcParams["axes.unicode_minus"] = False

    nb = json.loads(path.read_text(encoding="utf-8"))
    namespace = {}
    cell_times = []
    warnings = []
    figures = 0
    error = None
    for index, cell in enumerate(nb["cells"]):
        if cell["cell_type"] != "code":
            continue
        source = "".join(cell["source"])
        err = io.StringIO()
        try:
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
                started = time.perf_counter()
                exec(compile(source, f"{path.name}[{index}]", "exec"), namespace)
                cell_times.append(time.perf_counter() - started)
        except Exception:
            # 뒤의 셀은 앞 셀의 결과에 기대므로, 하나가 틀리면 더 실행하지 않는다.
            error = f"cell {index} failed:\n" + traceback.format_exc(limit=3).strip()[-700:]
            break
        text = err.getvalue()
        # 파이썬 경고는 노트북 화면에도 그대로 보이므로 그냥 넘기지 않는다.
        # (Agg 백엔드에서 plt.show() 가 내는 경고는 로컬 검사의 부수물이라 제외한다.)
        for line in text.splitlines():
            if line.strip() and "FigureCanvasAgg is non-interactive" not in line:
                warnings.append(line[:160])
        for num in plt.get_fignums():
            figures += 1
            for artist in plt.figure(num).findobj(matplotlib.text.Text):
                label = artist.get_text()
                if label and not label.isascii():
                    warnings.append(f"non-ASCII figure text: {label!r}")
        plt.close("all")
    return {"figures": figures, "cell_times": cell_times, "warnings": warnings, "error": error}


def check_chapter(meta_path):
    problems = []
    meta = json.loads(meta_path.read_text(encoding="utf-8"))

    def need(key):
        if not meta.get(key):
            problems.append(f"metadata: '{key}' missing or empty")
            return None
        return meta[key]

    chapter = need("id")
    for key in ("num", "part", "clrs", "title", "short", "notebook", "totalCells", "steps", "summary", "qa"):
        need(key)
    if problems:
        return problems, None
    if chapter != meta_path.stem:
        problems.append(f"id {chapter!r} does not match file name {meta_path.name}")
    if not re.fullmatch(r"ch\d{2}", chapter):
        problems.append(f"id {chapter!r} is not chNN")

    notebook = FILES / meta["notebook"]
    if not notebook.is_file():
        problems.append(f"notebook not found: {notebook.relative_to(ROOT)}")
        return problems, None
    nb = json.loads(notebook.read_text(encoding="utf-8"))
    if nb.get("nbformat") != 4:
        problems.append(f"nbformat is {nb.get('nbformat')!r}, expected 4")
    cells = nb["cells"]
    if not cells or cells[-1]["cell_type"] != "markdown":
        problems.append("last cell must be markdown (▶ on the last cell would insert a new one)")
    if len(cells) != meta["totalCells"]:
        problems.append(f"totalCells is {meta['totalCells']}, notebook has {len(cells)}")

    code_count = sum(1 for c in cells if c["cell_type"] == "code")
    order = [int(n) for step in meta["steps"] for n in str(step["run"]).split(",")]
    if order != list(range(code_count)):
        problems.append(f"steps run code cells {order}, notebook has code cells 0..{code_count - 1}")

    third_party = set()
    for cell in cells:
        if cell["cell_type"] != "code":
            continue
        for name in imported_modules("".join(cell["source"])):
            if not is_stdlib(name):
                third_party.add(name)
    outside = sorted(third_party - ALLOWED_THIRD_PARTY)
    if outside:
        problems.append(f"packages outside {sorted(ALLOWED_THIRD_PARTY)}: {outside}")

    try:
        result = run_notebook(notebook)
    except ImportError:
        problems.append("a package the notebook needs is missing from this python:\n" + traceback.format_exc(limit=1).strip()[-300:])
        result = {"figures": 0, "cell_times": [], "warnings": [], "error": None}
    if result["error"]:
        problems.append("execution failed: " + result["error"])
    return problems, {"code_count": code_count, "third_party": sorted(third_party), **result}


def main(argv):
    names = argv[1:] or sorted(p.stem for p in DATA.glob("ch*.json"))
    failures = 0
    print(f"{'장':6} {'셀 코드/전체':13} {'단계':4} {'그림':4} {'가장 느린 셀':8} 결과")
    for name in names:
        meta_path = DATA / f"{name}.json"
        if not meta_path.is_file():
            print(f"{name:6} metadata not found: {meta_path.name}")
            failures += 1
            continue
        problems, info = check_chapter(meta_path)
        if info is not None:
            total = json.loads(meta_path.read_text(encoding="utf-8"))["totalCells"]
            steps = len(json.loads(meta_path.read_text(encoding="utf-8"))["steps"])
            slowest = max(info["cell_times"], default=0)
            print(f"{name:6} {info['code_count']}/{total:<11} {steps:<4} {info['figures']:<4} {slowest:7.2f}s", end="")
        else:
            print(f"{name:6} {'-':13}", end="")
        print(" OK" if not problems else " FAIL")
        for problem in problems:
            failures += 1
            print(f"       FAIL {problem}")
        for warning in (info["warnings"] if info else [])[:5]:
            print(f"       note  {warning}")
    print("\nALL OK" if not failures else f"\n{failures} problem(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
