"""Generate golden reference outputs from the legacy desktop app (v2.1).

Usage:  python scripts/legacy/generate_golden.py
Output: src/core/__fixtures__/legacy-desktop-golden.json

The TypeScript port (src/core/legacy.ts, src/core/fit.ts) is tested against this file.
"""
import json
import math
import platform
import time
from pathlib import Path

import numpy as np
import scipy

import legacy_core as L

OUT = L.ROOT / "src" / "core" / "__fixtures__" / "legacy-desktop-golden.json"
solvents, polymers, immiscible = L.NS["load_database"](L.DB)

crash = None
try:
    pa66 = polymers["Polyamide 66 (PA66)"]
    L.NS["find_solvents"](dict(dD=pa66["dD"], dP=pa66["dP"], dH=pa66["dH"], R0=pa66["R0"],
                               n_components=2, temperature=25.0, max_delta_p=5.0, max_nfpa=2,
                               max_ghs=2, max_results=30, excluded_solvents=[]),
                          solvents, immiscible)
except ZeroDivisionError as e:
    crash = f"ZeroDivisionError: {e}"
L.patch_visc_zero_weight()

def params(poly, **kw):
    p = polymers[poly]
    base = dict(dD=p["dD"], dP=p["dP"], dH=p["dH"], R0=p["R0"], n_components=2,
                temperature=25.0, max_delta_p=5.0, max_nfpa=2, max_ghs=2, max_results=30,
                excluded_solvents=[])
    base.update(kw)
    return base

SEARCH_CASES = [
    ("PA66 binary, GUI defaults (crashes unpatched)", params("Polyamide 66 (PA66)")),
    ("PA11 binary", params("Polyamide 11 (PA11)")),
    ("PS binary at 60 C (temperature correction)", params("Polystyrene (PS)", temperature=60.0)),
    ("PMMA ternary, NFPA<=1, GHS<=1, dP<=3", params("PMMA", n_components=3, max_nfpa=1, max_ghs=1,
                                                       max_delta_p=3.0, max_results=40)),
    ("PA11 ternary, NFPA<=1, GHS<=1, dP<=2, exclusions",
     params("Polyamide 11 (PA11)", n_components=3, max_nfpa=1, max_ghs=1, max_delta_p=2.0,
            excluded_solvents=["Ethanol", "Methanol"], max_results=40)),
    ("PVC binary with exclusions, dP<=8", params("PVC (unplasticized)", max_delta_p=8.0,
                                                  excluded_solvents=["THF", "Cyclohexanone"])),
]

searches = []
for name, p in SEARCH_CASES:
    t = time.time()
    res = L.NS["find_solvents"](p, solvents, immiscible)
    searches.append({"name": name, "params": p, "seconds": round(time.time() - t, 2),
                     "results": res})
    print(f"{name}: {len(res)} results in {time.time()-t:.1f}s")

# --- sphere fitting -----------------------------------------------------------
by_name = {s["name"]: s for s in solvents}

def labelled(center, r0, names, flip=()):
    data = []
    for n in names:
        s = by_name[n]
        ra = math.sqrt(4 * (s["dD"] - center[0]) ** 2 + (s["dP"] - center[1]) ** 2 + (s["dH"] - center[2]) ** 2)
        sol = ra <= r0
        if n in flip:
            sol = not sol
        data.append({"name": n, "dD": s["dD"], "dP": s["dP"], "dH": s["dH"], "soluble": bool(sol)})
    return data

FIT_NAMES = [s["name"] for s in solvents][::3][:30]
FIT_CASES = [
    ("PMMA-like sphere, 30 solvents, noiseless", labelled((18.6, 10.5, 7.5), 8.0, FIT_NAMES)),
    ("PA66-like sphere, 30 solvents, noiseless", labelled((18.5, 5.1, 12.2), 6.5, FIT_NAMES)),
    ("PS-like sphere, 30 solvents, 2 flipped labels",
     labelled((21.3, 5.8, 4.3), 8.0, FIT_NAMES, flip=(FIT_NAMES[1], FIT_NAMES[7]))),
]
fits = []
for name, data in FIT_CASES:
    t = time.time()
    cD, cP, cH, R0, acc = L.NS["fit_hsp_sphere"](data)
    # verbatim legacy objective at the returned (rounded) solution
    pts = np.array([[d["dD"], d["dP"], d["dH"]] for d in data])
    labs = np.array([1 if d["soluble"] else 0 for d in data])
    ra = np.sqrt(4 * (pts[:, 0] - cD) ** 2 + (pts[:, 1] - cP) ** 2 + (pts[:, 2] - cH) ** 2)
    obj = float(np.sum((ra <= R0).astype(int) != labs)) + R0 * 0.01
    fits.append({"name": name, "data": data, "center": [cD, cP, cH], "r0": R0, "accuracy": acc,
                 "objective": obj, "seconds": round(time.time() - t, 2)})
    print(f"{name}: {cD},{cP},{cH} R0={R0} acc={acc} obj={obj:.4f}")

# --- evaporation path (math copied verbatim from make_evap_figure) --------------
def evap_path(comps, cD, cP, cH, steps=60):
    phi0 = np.array([c["phi"] for c in comps])
    evaps = np.array([c["evap"] for c in comps])
    out = []
    for t in np.linspace(0, 1, steps):
        rem = phi0 * np.exp(-evaps * t * 12)
        s = rem.sum()
        if s < 1e-9:
            break
        phi_t = rem / s
        dD = float(np.dot(phi_t, [c["dD"] for c in comps]))
        dP = float(np.dot(phi_t, [c["dP"] for c in comps]))
        dH = float(np.dot(phi_t, [c["dH"] for c in comps]))
        ra = math.sqrt(4 * (dD - cD) ** 2 + (dP - cP) ** 2 + (dH - cH) ** 2)
        out.append({"t": float(t), "dD": dD, "dP": dP, "dH": dH, "ra": ra})
    return out

evap_blend = [dict(by_name["Acetone"], phi=0.3), dict(by_name["n-Butyl acetate"], phi=0.5),
              dict(by_name["Cyclohexanone"], phi=0.2)]
evaporation = {"components": [{k: c[k] for k in ("name", "dD", "dP", "dH", "evap", "phi")} for c in evap_blend],
               "target": [18.6, 10.5, 7.5], "path": evap_path(evap_blend, 18.6, 10.5, 7.5)}

golden = {
    "source": "legacy/desktop-python/hsp_app_v2.py (v2.1), functions executed verbatim",
    "generator": "scripts/legacy/generate_golden.py",
    "environment": {"python": platform.python_version(), "numpy": np.__version__, "scipy": scipy.__version__},
    "patch": "_visc returns None when all viscosity-bearing components have phi == 0 (legacy raises ZeroDivisionError)",
    "unpatchedCrash": crash,
    "solvents": solvents,
    "immiscible": sorted(sorted(p) for p in immiscible),
    "searches": searches,
    "fits": fits,
    "evaporation": evaporation,
}
OUT.write_text(json.dumps(golden, indent=1, ensure_ascii=False), encoding="utf-8")
print("wrote", OUT)
