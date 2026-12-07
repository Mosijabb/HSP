"""Load the legacy desktop (v2.1) solver functions *verbatim* from legacy/desktop-python/hsp_app_v2.py.

Only the module-level functions are extracted (via ast) so that tkinter/matplotlib are not needed.
Requires: numpy, scipy, openpyxl.
"""
import ast
import math
import sys
from itertools import combinations
from pathlib import Path

import numpy as np
import openpyxl
from scipy.optimize import differential_evolution, minimize

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "legacy" / "desktop-python" / "hsp_app_v2.py"
DB = ROOT / "legacy" / "desktop-python" / "hsp_database.xlsx"
WANT = {"load_database", "_ra_sq", "_opt", "_blend_hsp", "_visc", "_green",
        "find_solvents", "fit_hsp_sphere"}

_text = SRC.read_text(encoding="utf-8")
_tree = ast.parse(_text)
_code = "\n\n".join(ast.get_source_segment(_text, n)
                    for n in _tree.body if isinstance(n, ast.FunctionDef) and n.name in WANT)
NS = dict(math=math, np=np, minimize=minimize, differential_evolution=differential_evolution,
          openpyxl=openpyxl, combinations=combinations, Path=Path, sys=sys, APP_DIR=SRC.parent)
exec(compile(_code, str(SRC), "exec"), NS)

_orig_visc = NS["_visc"]


def patch_visc_zero_weight():
    """Minimal patch for golden generation only: legacy _visc divides by the summed
    weight of components that have a viscosity; if those all have phi == 0 it raises
    ZeroDivisionError and aborts the whole run (e.g. Benzoic acid + Bromoform, phi=(1,0)).
    Return None in that case instead. Every other number is unchanged."""
    def _visc(combo, phi):
        pairs = [(s["visc"], phi[i]) for i, s in enumerate(combo) if s["visc"]]
        if pairs and sum(p for _, p in pairs) == 0:
            return None
        return _orig_visc(combo, phi)
    NS["_visc"] = _visc
