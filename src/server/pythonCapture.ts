export const PYTHON_CAPTURE_SCRIPT = String.raw`# Agent Analyzer runtime capture
import ast
import json
import os
import pathlib
import re
import sys
import traceback

os.environ.setdefault("MPLBACKEND", "Agg")
output_dir = pathlib.Path(os.environ["PI_ANALYSIS_OUTPUT_DIR"])
source_file = pathlib.Path(sys.argv[1])
output_dir.mkdir(parents=True, exist_ok=True)

def safe_name(value):
    value = re.sub(r"[^A-Za-z0-9._-]+", "_", str(value)).strip("._")
    return value[:80] or "result"

def available_path(stem, suffix):
    stem = safe_name(stem)
    candidate = output_dir / f"{stem}{suffix}"
    index = 2
    while candidate.exists():
        candidate = output_dir / f"{stem}_{index}{suffix}"
        index += 1
    return candidate

source = source_file.read_text(encoding="utf-8")
tree = ast.parse(source, filename=str(source_file))
if tree.body and isinstance(tree.body[-1], ast.Expr):
    final = tree.body[-1]
    replacement = ast.Assign(
        targets=[ast.Name(id="_pi_last_value", ctx=ast.Store())],
        value=final.value,
    )
    ast.copy_location(replacement, final)
    tree.body[-1] = replacement
    ast.fix_missing_locations(tree)

namespace = {
    "__name__": "__main__",
    "__file__": str(source_file),
    "PI_ANALYSIS_OUTPUT_DIR": str(output_dir),
}

try:
    exec(compile(tree, str(source_file), "exec"), namespace, namespace)
except Exception:
    traceback.print_exc()
    sys.exit(1)

saved_ids = set()

def remember(value):
    identity = id(value)
    if identity in saved_ids:
        return False
    saved_ids.add(identity)
    return True

def capture_value(name, value):
    if name.startswith("__") or name.startswith("_pi_") or value is None:
        return
    type_module = type(value).__module__
    type_name = type(value).__name__
    try:
        if type_module.startswith("pandas") and type_name in {"DataFrame", "Series"} and remember(value):
            value.to_csv(available_path(name, ".csv"), index=type_name == "Series")
            return
        if type_module.startswith("polars") and type_name in {"DataFrame", "LazyFrame"} and remember(value):
            if type_name == "LazyFrame":
                value = value.collect()
            value.write_csv(available_path(name, ".csv"))
            return
        if type_module.startswith("plotly") and hasattr(value, "write_html") and remember(value):
            value.write_html(str(available_path(name, ".html")), include_plotlyjs=True, full_html=True)
            return
        if type_module.startswith("altair") and hasattr(value, "save") and remember(value):
            value.save(str(available_path(name, ".html")))
            return
        if type_module.startswith("PIL") and hasattr(value, "save") and remember(value):
            value.save(available_path(name, ".png"))
            return
    except Exception as error:
        print(f"[pi-capture] impossibile salvare {name}: {error}", file=sys.stderr)

for variable_name, variable_value in list(namespace.items()):
    capture_value(variable_name, variable_value)

try:
    import matplotlib.pyplot as plt
    for position, figure_number in enumerate(plt.get_fignums(), start=1):
        figure = plt.figure(figure_number)
        figure.savefig(available_path(f"figure_{position}", ".png"), dpi=150, bbox_inches="tight")
except Exception as error:
    if "matplotlib" in sys.modules:
        print(f"[pi-capture] impossibile salvare Matplotlib: {error}", file=sys.stderr)

last_value = namespace.get("_pi_last_value")
capture_value("result", last_value)
if last_value is not None:
    try:
        if isinstance(last_value, (dict, list, tuple, str, int, float, bool)):
            available_path("result", ".json").write_text(
                json.dumps(last_value, ensure_ascii=False, indent=2, default=str),
                encoding="utf-8",
            )
        elif not any(id(last_value) == identity for identity in saved_ids):
            print(repr(last_value))
    except Exception:
        print(repr(last_value))
`;
