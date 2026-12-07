"""
HSP Solvent Optimizer Pro  v2.1
================================
Run:  python hsp_app_v2.py
Req:  pip install scipy numpy openpyxl matplotlib

Tabs:
  1  Optimizer         – SLSQP blend search, ranked results table
  2  Hansen Sphere 3D  – all solvents + sphere + highlighted blend
  3  2D Projections    – three orthogonal planes with ellipses
  4  RED Ranking       – horizontal bar chart coloured by green score
  5  Evaporation Path  – HSP drift + RA vs time during solvent evaporation
  6  HSP Fitter        – back-calculate polymer HSP from Yes/No tests
"""

# ── matplotlib MUST be configured before any other matplotlib import ──────────
import matplotlib
matplotlib.use("TkAgg")          # embed in Tkinter

import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
import matplotlib.cm as cm
from matplotlib.lines import Line2D
from matplotlib.figure import Figure
from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg, NavigationToolbar2Tk
from mpl_toolkits.mplot3d import Axes3D   # noqa – registers 3d projection

# ── stdlib & third-party ──────────────────────────────────────────────────────
import os, sys, math, threading, warnings
from pathlib import Path
from itertools import combinations

import numpy as np
from scipy.optimize import minimize, differential_evolution
import openpyxl

import tkinter as tk
from tkinter import ttk, messagebox, filedialog

warnings.filterwarnings("ignore", category=UserWarning)

# ── paths & palette ───────────────────────────────────────────────────────────
APP_DIR = Path(__file__).parent
DB_PATH = APP_DIR / "hsp_database.xlsx"

BG       = "#1e1e2e"
PANEL    = "#181825"
ACCENT   = "#cba6f7"
FG       = "#cdd6f4"
MUTED    = "#6c7086"
GREEN_C  = "#a6e3a1"
YELLOW_C = "#f9e2af"
RED_C    = "#f38ba8"
BLUE_C   = "#89b4fa"
ORANGE_C = "#fab387"

MPL = {
    "axes.facecolor":   PANEL,
    "figure.facecolor": BG,
    "axes.edgecolor":   "#45475a",
    "axes.labelcolor":  FG,
    "xtick.color":      MUTED,
    "ytick.color":      MUTED,
    "text.color":       FG,
    "grid.color":       "#313244",
    "grid.alpha":       0.55,
    "axes.titlecolor":  ACCENT,
    "legend.facecolor": PANEL,
    "legend.edgecolor": "#45475a",
}
plt.rcParams.update(MPL)


# ═══════════════════════════════════════════════════════════════════════════════
# Database helpers
# ═══════════════════════════════════════════════════════════════════════════════

def load_database(path: Path):
    if not path.exists():
        bd = APP_DIR / "build_database.py"
        if bd.exists():
            import subprocess
            subprocess.run([sys.executable, str(bd)], check=False)
        if not path.exists():
            raise FileNotFoundError(
                f"hsp_database.xlsx not found at:\n{path}\n"
                "Run build_database.py first.")

    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    solvents, polymers, immiscible = [], {}, set()

    for row in wb["Solvents"].iter_rows(min_row=2, values_only=True):
        if not row[0]:
            continue
        try:
            solvents.append({
                "name":  str(row[0]).strip(),
                "cas":   str(row[1] or ""),
                "dD":    float(row[2] or 0),
                "dP":    float(row[3] or 0),
                "dH":    float(row[4] or 0),
                "nfpa":  int(row[5] or 0),
                "bp":    float(row[6]) if row[6] is not None else None,
                "visc":  float(row[7]) if row[7] is not None else None,
                "evap":  float(row[8]) if row[8] is not None else 1.0,
                "ghs":   int(row[9] or 0),
                "mw":    float(row[10]) if row[10] is not None else None,
                "mv":    float(row[11]) if row[11] is not None else None,
                "notes": str(row[12] or ""),
            })
        except Exception:
            pass

    for row in wb["Polymers"].iter_rows(min_row=2, values_only=True):
        if not row[0]:
            continue
        try:
            polymers[str(row[0]).strip()] = {
                "dD":    float(row[1] or 0),
                "dP":    float(row[2] or 0),
                "dH":    float(row[3] or 0),
                "R0":    float(row[4] or 5),
                "notes": str(row[5] or ""),
            }
        except Exception:
            pass

    try:
        for row in wb["Immiscible_Pairs"].iter_rows(min_row=2, values_only=True):
            if row[0] and row[1]:
                immiscible.add(frozenset([
                    str(row[0]).strip(), str(row[1]).strip()]))
    except Exception:
        pass

    wb.close()
    return solvents, polymers, immiscible


# ═══════════════════════════════════════════════════════════════════════════════
# Solver core
# ═══════════════════════════════════════════════════════════════════════════════

def _ra_sq(phi, combo, tgt):
    dD = sum(phi[i] * combo[i]["dD"] for i in range(len(phi)))
    dP = sum(phi[i] * combo[i]["dP"] for i in range(len(phi)))
    dH = sum(phi[i] * combo[i]["dH"] for i in range(len(phi)))
    return 4*(dD-tgt["dD"])**2 + (dP-tgt["dP"])**2 + (dH-tgt["dH"])**2


def _opt(combo, tgt):
    n, best = len(combo), None
    for seed in range(5):
        rng = np.random.default_rng(seed)
        x0  = rng.dirichlet(np.ones(n))
        r   = minimize(_ra_sq, x0, args=(combo, tgt), method="SLSQP",
                       bounds=[(0, 1)]*n,
                       constraints={"type": "eq", "fun": lambda x: np.sum(x)-1},
                       options={"ftol": 1e-13, "maxiter": 1000})
        if r.success and (best is None or r.fun < best[1]):
            best = (r.x.tolist(), float(r.fun))
    return best


def _blend_hsp(combo, phi):
    return (sum(phi[i]*combo[i]["dD"] for i in range(len(combo))),
            sum(phi[i]*combo[i]["dP"] for i in range(len(combo))),
            sum(phi[i]*combo[i]["dH"] for i in range(len(combo))))


def _visc(combo, phi):
    pairs = [(s["visc"], phi[i]) for i, s in enumerate(combo) if s["visc"]]
    if not pairs:
        return None
    lv = sum(p * math.log(v) for v, p in pairs) / sum(p for _, p in pairs)
    return round(math.exp(lv), 2)


def _green(combo, phi):
    return round(sum(
        phi[i] * (combo[i]["nfpa"] + combo[i]["ghs"] +
                  max(0, (combo[i]["bp"] or 25) - 200) / 100)
        for i in range(len(combo))), 3)


def find_solvents(params, solvents, immiscible,
                  progress_cb=None, cancel_flag=None):
    tgt   = {k: params[k] for k in ("dD", "dP", "dH", "R0")}
    excl  = set(params.get("excluded_solvents", []))
    T     = params.get("temperature", 25.0)
    pool  = [s for s in solvents
             if s["nfpa"] <= params["max_nfpa"]
             and s["ghs"]  <= params["max_ghs"]
             and s["name"] not in excl]

    if T != 25.0:
        a = 1e-3; dT = T - 25.0
        pool = [dict(s, dD=s["dD"]*math.exp(-1.25*a*dT),
                        dP=s["dP"]*math.exp(-0.50*a*dT),
                        dH=s["dH"]*math.exp(-(0.00122+0.5*a)*dT))
                for s in pool]

    total   = math.comb(len(pool), params["n_components"])
    checked = 0
    results = []

    for combo in combinations(pool, params["n_components"]):
        if cancel_flag and cancel_flag[0]:
            break
        combo    = list(combo)
        checked += 1
        dp = max(s["dP"] for s in combo) - min(s["dP"] for s in combo)
        if dp > params["max_delta_p"]:
            continue
        names = [s["name"] for s in combo]
        if any(frozenset([a, b]) in immiscible
               for a, b in combinations(names, 2)):
            continue
        res = _opt(combo, tgt)
        if res is None:
            continue
        phi, ra2 = res
        ra = math.sqrt(ra2)
        if ra > tgt["R0"]:
            continue
        bD, bP, bH = _blend_hsp(combo, phi)
        results.append({
            "components": [
                {"name":    combo[i]["name"],
                 "phi":     phi[i],
                 "vol_pct": round(phi[i]*100, 1),
                 "nfpa":    combo[i]["nfpa"],
                 "ghs":     combo[i]["ghs"],
                 "bp":      combo[i]["bp"],
                 "cas":     combo[i]["cas"],
                 "evap":    combo[i].get("evap", 1.0),
                 "dD":      combo[i]["dD"],
                 "dP":      combo[i]["dP"],
                 "dH":      combo[i]["dH"]}
                for i in range(len(combo))
            ],
            "RA":          round(ra, 4),
            "RED":         round(ra / tgt["R0"], 4) if tgt["R0"] else None,
            "delta_P":     round(dp, 3),
            "green_score": _green(combo, phi),
            "viscosity":   _visc(combo, phi),
            "blend_dD":    round(bD, 3),
            "blend_dP":    round(bP, 3),
            "blend_dH":    round(bH, 3),
        })
        if progress_cb:
            progress_cb(checked, total, len(results))

    results.sort(key=lambda r: (r["delta_P"], r["RA"], r["green_score"]))
    return results[:params["max_results"]]


def fit_hsp_sphere(data):
    """Back-calculate HSP from Yes/No solubility tests."""
    pts  = np.array([[d["dD"], d["dP"], d["dH"]] for d in data])
    labs = np.array([1 if d["soluble"] else 0 for d in data])

    def obj(x):
        cD, cP, cH, R0 = x
        ra   = np.sqrt(4*(pts[:,0]-cD)**2 + (pts[:,1]-cP)**2 + (pts[:,2]-cH)**2)
        pred = (ra <= R0).astype(int)
        return float(np.sum(pred != labs)) + R0 * 0.01

    res = differential_evolution(obj, [(10,30),(0,20),(0,25),(1,15)],
                                  seed=42, maxiter=400, tol=1e-7, polish=True)
    cD, cP, cH, R0 = res.x
    ra   = np.sqrt(4*(pts[:,0]-cD)**2 + (pts[:,1]-cP)**2 + (pts[:,2]-cH)**2)
    pred = (ra <= R0).astype(int)
    acc  = float(np.mean(pred == labs) * 100)
    return round(cD,2), round(cP,2), round(cH,2), round(R0,2), round(acc,1)


# ═══════════════════════════════════════════════════════════════════════════════
# Plot helpers (standalone functions, called from GUI)
# ═══════════════════════════════════════════════════════════════════════════════

def _sphere_wireframe(ax, cD, cP, cH, R0, color=ACCENT, alpha=0.14):
    u = np.linspace(0, 2*np.pi, 32)
    v = np.linspace(0, np.pi,   22)
    ax.plot_wireframe(
        cD + (R0/2)*np.outer(np.cos(u), np.sin(v)),
        cP +  R0   *np.outer(np.sin(u), np.sin(v)),
        cH +  R0   *np.outer(np.ones(len(u)), np.cos(v)),
        color=color, alpha=alpha, linewidth=0.45)


def make_3d_figure(solvents, cD, cP, cH, R0, blend=None, show_all=True):
    fig = Figure(figsize=(8, 6))
    fig.patch.set_facecolor(BG)
    ax  = fig.add_subplot(111, projection="3d")
    ax.set_facecolor(PANEL)

    inside  = [s for s in solvents if math.sqrt(4*(s["dD"]-cD)**2+(s["dP"]-cP)**2+(s["dH"]-cH)**2) <= R0]
    outside = [s for s in solvents if s not in inside]

    if show_all:
        ax.scatter([s["dD"] for s in outside],
                   [s["dP"] for s in outside],
                   [s["dH"] for s in outside],
                   c="#45475a", s=10, alpha=0.45, edgecolors="none")

    ax.scatter([s["dD"] for s in inside],
               [s["dP"] for s in inside],
               [s["dH"] for s in inside],
               c=GREEN_C, s=55, alpha=0.9, edgecolors="white", linewidth=0.3,
               label=f"Inside sphere ({len(inside)})")
    for s in inside:
        ax.text(s["dD"], s["dP"], s["dH"],
                f" {s['name'][:11]}", fontsize=6, color=GREEN_C, alpha=0.85)

    ax.scatter([cD], [cP], [cH],
               c=ACCENT, s=280, marker="*", zorder=10, label="Polymer centre")

    _sphere_wireframe(ax, cD, cP, cH, R0)

    if blend:
        bD, bP, bH = blend["blend_dD"], blend["blend_dP"], blend["blend_dH"]
        ax.scatter([bD], [bP], [bH],
                   c=ORANGE_C, s=180, marker="D", zorder=11, label="Blend point")
        ax.plot([cD, bD], [cP, bP], [cH, bH],
                color=ORANGE_C, lw=1.5, linestyle="--", alpha=0.7)
        for c in blend["components"]:
            ax.scatter([c["dD"]], [c["dP"]], [c["dH"]],
                       c=BLUE_C, s=65, zorder=10)
            ax.text(c["dD"], c["dP"], c["dH"],
                    f" {c['name'][:10]}({c['vol_pct']}%)",
                    fontsize=6.5, color=BLUE_C)

    ax.set_xlabel("δD (MPa½)", labelpad=8, color=FG)
    ax.set_ylabel("δP (MPa½)", labelpad=8, color=FG)
    ax.set_zlabel("δH (MPa½)", labelpad=8, color=FG)
    ax.set_title("Hansen Space — 3D Solubility Sphere", pad=14)
    ax.tick_params(colors=MUTED)

    legend_els = [
        Line2D([0],[0], marker="o", color="w", markerfacecolor=GREEN_C,  ms=9,
               label=f"Inside sphere ({len(inside)})"),
        Line2D([0],[0], marker="o", color="w", markerfacecolor="#45475a", ms=6,
               label=f"Outside ({len(outside)})"),
        Line2D([0],[0], marker="*", color="w", markerfacecolor=ACCENT,   ms=12,
               label="Polymer centre"),
    ]
    if blend:
        legend_els.append(
            Line2D([0],[0], marker="D", color="w", markerfacecolor=ORANGE_C, ms=9,
                   label="Blend point"))
    ax.legend(handles=legend_els, fontsize=8, loc="upper left",
              facecolor=PANEL, edgecolor="#45475a", labelcolor=FG)
    fig.tight_layout()
    return fig


def make_2d_figure(solvents, cD, cP, cH, R0, blend=None):
    fig, axes = plt.subplots(1, 3, figsize=(15, 5.2))
    # plt.subplots returns a Figure/Axes pair; convert to embedded Figure later
    fig.patch.set_facecolor(BG)

    planes = [
        ("δD", "δP", "dD", "dP", cD, cP, R0/2, R0),
        ("δD", "δH", "dD", "dH", cD, cH, R0/2, R0),
        ("δP", "δH", "dP", "dH", cP, cH, R0,   R0),
    ]

    for ax2, (xl, yl, fx, fy, cx, cy, rx, ry) in zip(axes, planes):
        ax2.set_facecolor(PANEL)
        inside  = [s for s in solvents
                   if math.sqrt(4*(s["dD"]-cD)**2+(s["dP"]-cP)**2+(s["dH"]-cH)**2) <= R0]
        outside = [s for s in solvents if s not in inside]

        ax2.scatter([s[fx] for s in outside], [s[fy] for s in outside],
                    c="#45475a", s=10, alpha=0.5, edgecolors="none")
        ax2.scatter([s[fx] for s in inside],  [s[fy] for s in inside],
                    c=GREEN_C,  s=45, alpha=0.88, edgecolors="white", linewidth=0.3)
        for s in inside:
            ax2.annotate(s["name"][:10], (s[fx], s[fy]),
                         fontsize=5.5, color=GREEN_C,
                         xytext=(3, 3), textcoords="offset points")

        ax2.scatter([cx], [cy], c=ACCENT, s=160, marker="*", zorder=5)
        ell = mpatches.Ellipse((cx, cy), 2*rx, 2*ry,
                                lw=1.8, edgecolor=ACCENT,
                                facecolor="none", linestyle="--", alpha=0.85)
        ax2.add_patch(ell)

        if blend:
            bx = blend.get(f"blend_{fx}", blend.get("blend_dD"))
            by = blend.get(f"blend_{fy}", blend.get("blend_dP"))
            ax2.scatter([bx], [by], c=ORANGE_C, s=110, marker="D", zorder=6)
            for c in blend["components"]:
                ax2.scatter([c[fx] if fx in c else c["dD"]],
                            [c[fy] if fy in c else c["dP"]],
                            c=BLUE_C, s=40, zorder=6)

        ax2.set_xlabel(xl); ax2.set_ylabel(yl)
        ax2.set_title(f"{xl} vs {yl}", pad=6)
        ax2.grid(True, alpha=0.3)
        ax2.autoscale()

    fig.suptitle("2D Projections — Hansen Space", color=ACCENT, fontsize=12)
    fig.tight_layout()
    return fig


def make_red_figure(results, n=15):
    subset = sorted(results, key=lambda r: r["RED"] or 999)[:n]
    labels = []
    for r in subset:
        names = " + ".join(c["name"][:9] for c in r["components"])
        labels.append(names)
    reds   = [r["RED"]         for r in subset]
    greens = [r["green_score"] for r in subset]

    fig, ax = plt.subplots(figsize=(13, max(5, len(subset)*0.55 + 1.5)))
    fig.patch.set_facecolor(BG)
    ax.set_facecolor(PANEL)

    norm       = plt.Normalize(min(greens)-0.1, max(greens)+0.1)
    cmap       = cm.RdYlGn_r
    bar_colors = [cmap(norm(g)) for g in greens]

    bars = ax.barh(range(len(subset)), reds,
                   color=bar_colors, alpha=0.9, height=0.65,
                   edgecolor="#45475a", linewidth=0.5)

    ax.set_yticks(range(len(subset)))
    ax.set_yticklabels(labels, fontsize=9)
    ax.axvline(0.5, color=GREEN_C,  lw=1.5, linestyle="--",
               alpha=0.8, label="0.5 — excellent")
    ax.axvline(1.0, color=RED_C,    lw=1.5, linestyle="--",
               alpha=0.8, label="1.0 — limit")
    ax.axvspan(0,   0.5, alpha=0.05, color=GREEN_C)
    ax.axvspan(0.5, 1.0, alpha=0.04, color=YELLOW_C)
    ax.axvspan(1.0, max(reds)+0.1, alpha=0.05, color=RED_C)

    for bar, red in zip(bars, reds):
        ax.text(bar.get_width()+0.01, bar.get_y()+bar.get_height()/2,
                f"{red:.3f}", va="center", fontsize=8.5, color=FG)

    ax.set_xlabel("RED  (RA / R₀)", fontsize=10)
    ax.set_title("Blend Ranking by RED  ·  colour = Green Score (sustainability)",
                 color=ACCENT, pad=10, fontsize=11)
    ax.legend(fontsize=9, facecolor=PANEL, edgecolor="#45475a", labelcolor=FG)

    sm = plt.cm.ScalarMappable(cmap=cmap, norm=norm)
    sm.set_array([])
    cb = fig.colorbar(sm, ax=ax, fraction=0.025, pad=0.01)
    cb.set_label("Green Score ▲ worse", color=FG, fontsize=9)
    cb.ax.yaxis.set_tick_params(color=MUTED)

    fig.tight_layout()
    return fig


def make_evap_figure(solvents_db, blend, cD, cP, cH, R0, steps=60):
    comps = []
    for c in blend["components"]:
        sv = next((s for s in solvents_db if s["name"] == c["name"]), None)
        if sv:
            comps.append({**sv, "phi": c["phi"]})
    if not comps:
        return None

    phi0  = np.array([c["phi"]  for c in comps])
    evaps = np.array([c["evap"] for c in comps])
    path_D, path_P, path_H, path_RA = [], [], [], []

    for t in np.linspace(0, 1, steps):
        rem = phi0 * np.exp(-evaps * t * 12)
        s   = rem.sum()
        if s < 1e-9:
            break
        phi_t = rem / s
        dD = float(np.dot(phi_t, [c["dD"] for c in comps]))
        dP = float(np.dot(phi_t, [c["dP"] for c in comps]))
        dH = float(np.dot(phi_t, [c["dH"] for c in comps]))
        ra = math.sqrt(4*(dD-cD)**2 + (dP-cP)**2 + (dH-cH)**2)
        path_D.append(dD); path_P.append(dP)
        path_H.append(dH); path_RA.append(ra)

    t_ax = np.linspace(0, 1, len(path_RA))
    N    = len(path_D)

    fig, (ax_l, ax_r) = plt.subplots(1, 2, figsize=(14, 5.5))
    fig.patch.set_facecolor(BG)
    ax_l.set_facecolor(PANEL); ax_r.set_facecolor(PANEL)

    # Left — path on dD–dP
    for i in range(N - 1):
        ax_l.plot(path_D[i:i+2], path_P[i:i+2],
                  c=plt.cm.plasma(i / max(N-1, 1)), lw=2.5)
    sc = ax_l.scatter(path_D, path_P, c=range(N), cmap="plasma", s=22, zorder=5)
    ax_l.scatter([cD], [cP], c=ACCENT,   s=200, marker="*", zorder=10, label="Target")
    ax_l.scatter([path_D[0]],  [path_P[0]],  c=GREEN_C, s=120, marker="o",
                 zorder=10, label="t=0 (initial)")
    ax_l.scatter([path_D[-1]], [path_P[-1]], c=RED_C,   s=120, marker="X",
                 zorder=10, label="t=end")
    ell = mpatches.Ellipse((cD, cP), R0, 2*R0,
                            lw=1.8, edgecolor=ACCENT, facecolor="none",
                            linestyle="--", alpha=0.8)
    ax_l.add_patch(ell)
    ax_l.set_xlabel("δD (MPa½)"); ax_l.set_ylabel("δP (MPa½)")
    ax_l.set_title("HSP Drift during Evaporation  (δD–δP plane)", pad=8)
    ax_l.legend(fontsize=8, facecolor=PANEL, edgecolor="#45475a", labelcolor=FG)
    ax_l.grid(True, alpha=0.3)
    ax_l.autoscale()
    fig.colorbar(sc, ax=ax_l, fraction=0.04, label="Evaporation progress →")

    # Right — RA vs time
    ax_r.fill_between(t_ax, path_RA, R0,
                       where=[r > R0 for r in path_RA],
                       alpha=0.22, color=RED_C, label="Outside sphere ⚠")
    ax_r.fill_between(t_ax, path_RA, 0,
                       where=[r <= R0 for r in path_RA],
                       alpha=0.18, color=GREEN_C, label="Inside sphere ✓")
    ax_r.plot(t_ax, path_RA, color=BLUE_C, lw=2.5, label="RA(t)")
    ax_r.axhline(R0, color=RED_C, lw=1.5, linestyle="--", alpha=0.8,
                 label=f"R₀ = {R0}")
    ax_r.set_xlabel("Evaporation progress  (0 = wet  →  1 = dry)")
    ax_r.set_ylabel("RA  (MPa½)")
    ax_r.set_title("RA Distance vs Evaporation", pad=8)
    ax_r.legend(fontsize=8, facecolor=PANEL, edgecolor="#45475a", labelcolor=FG)
    ax_r.grid(True, alpha=0.3)

    blend_name = " + ".join(c["name"][:10] for c in blend["components"])
    fig.suptitle(f"Evaporation Path — {blend_name}", color=ACCENT, fontsize=10)
    fig.tight_layout()
    return fig


def make_fitter_figure(fit_data, cD, cP, cH, R0):
    fig = Figure(figsize=(8, 6))
    fig.patch.set_facecolor(BG)
    ax  = fig.add_subplot(111, projection="3d")
    ax.set_facecolor(PANEL)

    for d in fit_data:
        c = GREEN_C if d["soluble"] else RED_C
        m = "o"     if d["soluble"] else "X"
        ax.scatter([d["dD"]], [d["dP"]], [d["dH"]],
                   c=c, s=100, marker=m, alpha=0.9,
                   edgecolors="white", linewidth=0.4)
        ax.text(d["dD"], d["dP"], d["dH"],
                f" {d['name'][:12]}", fontsize=6, color=c, alpha=0.9)

    ax.scatter([cD], [cP], [cH], c=ACCENT, s=300, marker="*", zorder=10)
    _sphere_wireframe(ax, cD, cP, cH, R0, alpha=0.18)

    legend_els = [
        Line2D([0],[0], marker="o", color="w", markerfacecolor=GREEN_C, ms=9, label="Soluble ✓"),
        Line2D([0],[0], marker="X", color="w", markerfacecolor=RED_C,   ms=9, label="Insoluble ✗"),
        Line2D([0],[0], marker="*", color="w", markerfacecolor=ACCENT,  ms=12,
               label=f"Fitted: δD={cD} δP={cP} δH={cH}  R₀={R0}"),
    ]
    ax.legend(handles=legend_els, fontsize=8, loc="upper left",
              facecolor=PANEL, edgecolor="#45475a", labelcolor=FG)
    ax.set_xlabel("δD", labelpad=6); ax.set_ylabel("δP", labelpad=6)
    ax.set_zlabel("δH", labelpad=6)
    ax.set_title("HSP Fitter — Fitted Solubility Sphere", pad=12)
    ax.tick_params(colors=MUTED)
    fig.tight_layout()
    return fig


# ═══════════════════════════════════════════════════════════════════════════════
# Chart panel widget  (reusable embedded chart with toolbar)
# ═══════════════════════════════════════════════════════════════════════════════

class ChartPanel(tk.Frame):
    """Embeds a matplotlib Figure inside a Tkinter Frame."""
    def __init__(self, parent, **kw):
        super().__init__(parent, bg=BG, **kw)
        self._canvas  = None
        self._toolbar = None

    def show(self, fig):
        """Replace the current chart with a new Figure."""
        if self._canvas:
            self._canvas.get_tk_widget().destroy()
        if self._toolbar:
            self._toolbar.destroy()

        self._canvas = FigureCanvasTkAgg(fig, master=self)
        self._canvas.draw()
        self._canvas.get_tk_widget().pack(fill=tk.BOTH, expand=True)

        self._toolbar = NavigationToolbar2Tk(self._canvas, self)
        self._toolbar.update()
        self._toolbar.pack(fill=tk.X)
        plt.close(fig)   # free memory after embedding


# ═══════════════════════════════════════════════════════════════════════════════
# GUI application
# ═══════════════════════════════════════════════════════════════════════════════

class HSPApp:
    def __init__(self, root):
        self.root = root
        self.root.title("HSP Solvent Optimizer Pro  v2.1")
        self.root.minsize(1200, 760)
        self.root.configure(bg=BG)

        self.solvents   = []
        self.polymers   = {}
        self.immiscible = set()
        self.results    = []
        self._cancel    = [False]
        self._fit_data  = []
        self._fit_result = None

        self._apply_style()
        self._build_ui()
        self._load_db()

    # ── style ─────────────────────────────────────────────────────────────────
    def _apply_style(self):
        st = ttk.Style()
        st.theme_use("clam")
        st.configure("TNotebook",            background=BG,    borderwidth=0)
        st.configure("TNotebook.Tab",        background=PANEL,  foreground=MUTED,
                     padding=[12,5], font=("Courier",9))
        st.map("TNotebook.Tab",
               background=[("selected", BG)],
               foreground=[("selected", ACCENT)])
        st.configure("Treeview",             background=PANEL,  foreground=FG,
                     fieldbackground=PANEL,  rowheight=22,
                     font=("Courier",9))
        st.configure("Treeview.Heading",     background="#313244", foreground=ACCENT,
                     font=("Courier",9,"bold"))
        st.map("Treeview", background=[("selected","#45475a")])
        st.configure("TProgressbar", troughcolor=PANEL, background=ACCENT)
        st.configure("TCombobox",    fieldbackground="#313244", background="#313244",
                     foreground=FG, arrowcolor=FG, font=("Courier",9))

    # ── top-level layout ──────────────────────────────────────────────────────
    def _build_ui(self):
        bar = tk.Frame(self.root, bg="#11111b", pady=7)
        bar.pack(fill=tk.X)
        tk.Label(bar, text="⬡  HSP Solvent Optimizer Pro",
                 font=("Courier",13,"bold"), fg=ACCENT, bg="#11111b").pack(side=tk.LEFT, padx=14)
        tk.Label(bar, text="v2.1 — Jabbari et al. 2018/2019",
                 font=("Courier",8), fg=MUTED, bg="#11111b").pack(side=tk.LEFT)
        tk.Button(bar, text="📂 Load DB", command=self._browse_db,
                  bg="#313244", fg=FG, relief=tk.FLAT, padx=8).pack(side=tk.RIGHT, padx=8)

        self.nb = ttk.Notebook(self.root)
        self.nb.pack(fill=tk.BOTH, expand=True, padx=6, pady=4)

        self.tab_opt  = tk.Frame(self.nb, bg=BG)
        self.tab_3d   = tk.Frame(self.nb, bg=BG)
        self.tab_2d   = tk.Frame(self.nb, bg=BG)
        self.tab_red  = tk.Frame(self.nb, bg=BG)
        self.tab_evap = tk.Frame(self.nb, bg=BG)
        self.tab_fit  = tk.Frame(self.nb, bg=BG)

        self.nb.add(self.tab_opt,  text="  ⚗  Optimizer  ")
        self.nb.add(self.tab_3d,   text="  ◉  Hansen Sphere 3D  ")
        self.nb.add(self.tab_2d,   text="  ▣  2D Projections  ")
        self.nb.add(self.tab_red,  text="  ▦  RED Ranking  ")
        self.nb.add(self.tab_evap, text="  ↗  Evaporation Path  ")
        self.nb.add(self.tab_fit,  text="  ✦  HSP Fitter  ")

        self._build_optimizer_tab()
        self._build_chart_tab(self.tab_3d, "chart_3d",
                               "3D Hansen Sphere", self._refresh_3d,
                               "Shows all solvents in Hansen 3D space.\n"
                               "★  = polymer centre\n"
                               "●  = inside sphere (soluble)\n"
                               "●  = outside sphere (grey)\n"
                               "◆  = selected blend point\n\n"
                               "Drag to rotate, scroll to zoom.",
                               extras=self._build_3d_extras)
        self._build_chart_tab(self.tab_2d, "chart_2d",
                               "2D Projections", self._refresh_2d,
                               "Three orthogonal planes.\n"
                               "Dashed ellipse = sphere projection.\n"
                               "★  = polymer  ◆  = blend.",
                               extras=self._build_2d_extras)
        self._build_chart_tab(self.tab_red, "chart_red",
                               "RED Ranking", self._refresh_red,
                               "Horizontal bar chart ranked by RED.\n"
                               "RED < 0.5  excellent\n"
                               "RED < 1.0  acceptable\n"
                               "Colour = green/sustainability score.",
                               extras=self._build_red_extras)
        self._build_chart_tab(self.tab_evap, "chart_evap",
                               "Evaporation Path", self._refresh_evap,
                               "Tracks blend HSP as solvents evaporate.\n"
                               "Left: path on δD–δP plane.\n"
                               "Right: RA distance over time.\n"
                               "Green fill = inside sphere.",
                               extras=self._build_evap_extras)
        self._build_fitter_tab()

        self.status_var = tk.StringVar(value="Loading…")
        tk.Label(self.root, textvariable=self.status_var,
                 font=("Courier",8), fg=MUTED, bg="#11111b",
                 anchor=tk.W, padx=10).pack(fill=tk.X, side=tk.BOTTOM)

    # ── reusable chart-tab builder ────────────────────────────────────────────
    def _build_chart_tab(self, parent, attr, title, refresh_fn, desc,
                          extras=None):
        pw = tk.PanedWindow(parent, orient=tk.HORIZONTAL, bg=BG, sashwidth=5)
        pw.pack(fill=tk.BOTH, expand=True)

        ctrl = tk.Frame(pw, bg=PANEL, width=210)
        pw.add(ctrl, minsize=180)

        tk.Label(ctrl, text=title.upper(), font=("Courier",9,"bold"),
                 fg=ACCENT, bg=PANEL).pack(pady=(12,4), padx=10)
        tk.Label(ctrl, text=desc, font=("Courier",8), fg=MUTED, bg=PANEL,
                 justify=tk.LEFT, wraplength=185).pack(padx=10, pady=4)

        if extras:
            extras(ctrl)

        tk.Button(ctrl, text=f"↻  Refresh {title}", command=refresh_fn,
                  bg=ACCENT, fg="#1e1e2e", font=("Courier",9,"bold"),
                  relief=tk.FLAT, padx=8, pady=5).pack(padx=10, pady=10,
                                                         fill=tk.X)

        panel = ChartPanel(pw)
        pw.add(panel, minsize=600)
        setattr(self, attr, panel)

    def _build_3d_extras(self, ctrl):
        tk.Label(ctrl, text="Highlight blend #:", fg=FG, bg=PANEL,
                 font=("Courier",9)).pack(anchor=tk.W, padx=10, pady=(10,2))
        self.v_3d_blend = tk.StringVar(value="1")
        tk.Entry(ctrl, textvariable=self.v_3d_blend, width=5,
                 bg="#313244", fg=ACCENT, insertbackground=ACCENT,
                 relief=tk.FLAT, font=("Courier",9)).pack(anchor=tk.W, padx=10)
        self.v_3d_all = tk.BooleanVar(value=True)
        tk.Checkbutton(ctrl, text="Show all solvents",
                       variable=self.v_3d_all, bg=PANEL, fg=FG,
                       selectcolor="#313244", activebackground=PANEL,
                       font=("Courier",8)).pack(anchor=tk.W, padx=10, pady=4)

    def _build_2d_extras(self, ctrl):
        tk.Label(ctrl, text="Highlight blend #:", fg=FG, bg=PANEL,
                 font=("Courier",9)).pack(anchor=tk.W, padx=10, pady=(10,2))
        self.v_2d_blend = tk.StringVar(value="1")
        tk.Entry(ctrl, textvariable=self.v_2d_blend, width=5,
                 bg="#313244", fg=ACCENT, insertbackground=ACCENT,
                 relief=tk.FLAT, font=("Courier",9)).pack(anchor=tk.W, padx=10)

    def _build_red_extras(self, ctrl):
        tk.Label(ctrl, text="Top N blends:", fg=FG, bg=PANEL,
                 font=("Courier",9)).pack(anchor=tk.W, padx=10, pady=(10,2))
        self.v_red_n = tk.StringVar(value="15")
        tk.Entry(ctrl, textvariable=self.v_red_n, width=5,
                 bg="#313244", fg=ACCENT, insertbackground=ACCENT,
                 relief=tk.FLAT, font=("Courier",9)).pack(anchor=tk.W, padx=10)

    def _build_evap_extras(self, ctrl):
        tk.Label(ctrl, text="Blend # to analyse:", fg=FG, bg=PANEL,
                 font=("Courier",9)).pack(anchor=tk.W, padx=10, pady=(10,2))
        self.v_evap_blend = tk.StringVar(value="1")
        tk.Entry(ctrl, textvariable=self.v_evap_blend, width=5,
                 bg="#313244", fg=ACCENT, insertbackground=ACCENT,
                 relief=tk.FLAT, font=("Courier",9)).pack(anchor=tk.W, padx=10)

    # ── Optimizer tab ─────────────────────────────────────────────────────────
    def _build_optimizer_tab(self):
        pw = tk.PanedWindow(self.tab_opt, orient=tk.HORIZONTAL,
                             bg=BG, sashwidth=5)
        pw.pack(fill=tk.BOTH, expand=True)
        left  = tk.Frame(pw, bg=PANEL, width=300)
        right = tk.Frame(pw, bg=BG)
        pw.add(left,  minsize=280)
        pw.add(right, minsize=600)
        self._build_ctrl(left)
        self._build_results(right)

    def _build_ctrl(self, parent):
        canvas = tk.Canvas(parent, bg=PANEL, highlightthickness=0)
        sb = tk.Scrollbar(parent, orient=tk.VERTICAL, command=canvas.yview)
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side=tk.RIGHT, fill=tk.Y)
        canvas.pack(fill=tk.BOTH, expand=True)
        inner = tk.Frame(canvas, bg=PANEL)
        cid   = canvas.create_window((0,0), window=inner, anchor="nw")
        inner.bind("<Configure>",
                   lambda e: canvas.configure(scrollregion=canvas.bbox("all")))
        canvas.bind("<Configure>",
                    lambda e: canvas.itemconfig(cid, width=e.width))
        canvas.bind("<Enter>",
                    lambda e: canvas.bind_all("<MouseWheel>",
                        lambda ev: canvas.yview_scroll(-1*(ev.delta//120), "units")))
        canvas.bind("<Leave>", lambda e: canvas.unbind_all("<MouseWheel>"))

        def sec(txt):
            tk.Label(inner, text=txt.upper(), font=("Courier",8,"bold"),
                     fg=MUTED, bg=PANEL).pack(anchor=tk.W, padx=12, pady=(14,2))
            tk.Frame(inner, bg="#313244", height=1).pack(fill=tk.X, padx=10)

        def row_e(lbl, var, w=9):
            f = tk.Frame(inner, bg=PANEL); f.pack(fill=tk.X, padx=12, pady=2)
            tk.Label(f, text=lbl, fg=FG, bg=PANEL, font=("Courier",9),
                     width=24, anchor=tk.W).pack(side=tk.LEFT)
            e = tk.Entry(f, textvariable=var, width=w, bg="#313244", fg=ACCENT,
                         insertbackground=ACCENT, relief=tk.FLAT, font=("Courier",9))
            e.pack(side=tk.LEFT, padx=3)
            return e

        sec("Polymer / Target")
        mf = tk.Frame(inner, bg=PANEL); mf.pack(fill=tk.X, padx=12, pady=4)
        self.v_mode = tk.StringVar(value="polymer")
        for val, txt in [("polymer","Database"),("custom","Custom HSP")]:
            tk.Radiobutton(mf, text=txt, variable=self.v_mode, value=val,
                           command=self._on_mode, bg=PANEL, fg=FG,
                           selectcolor="#313244", activebackground=PANEL,
                           font=("Courier",9)).pack(side=tk.LEFT, padx=5)

        pf = tk.Frame(inner, bg=PANEL); pf.pack(fill=tk.X, padx=12, pady=3)
        tk.Label(pf, text="Polymer", fg=FG, bg=PANEL, font=("Courier",9),
                 width=24, anchor=tk.W).pack(side=tk.LEFT)
        self.cb_poly = ttk.Combobox(pf, width=20, state="readonly",
                                     font=("Courier",9))
        self.cb_poly.pack(side=tk.LEFT)
        self.cb_poly.bind("<<ComboboxSelected>>",
                           lambda e: self._on_poly_select())

        self.v_dD = tk.StringVar(value="18.5")
        self.v_dP = tk.StringVar(value="5.1")
        self.v_dH = tk.StringVar(value="12.2")
        self.v_R0 = tk.StringVar(value="6.5")
        self.e_dD = row_e("δD  (MPa½)", self.v_dD)
        self.e_dP = row_e("δP  (MPa½)", self.v_dP)
        self.e_dH = row_e("δH  (MPa½)", self.v_dH)
        self.e_R0 = row_e("R₀  (MPa½)", self.v_R0)
        self.lbl_src = tk.Label(inner, text="", fg=MUTED, bg=PANEL,
                                 font=("Courier",7), wraplength=270,
                                 justify=tk.LEFT)
        self.lbl_src.pack(anchor=tk.W, padx=13, pady=1)

        sec("Search Parameters")
        nf = tk.Frame(inner, bg=PANEL); nf.pack(fill=tk.X, padx=12, pady=3)
        tk.Label(nf, text="Components in blend", fg=FG, bg=PANEL,
                 font=("Courier",9), width=24, anchor=tk.W).pack(side=tk.LEFT)
        self.v_nc = tk.IntVar(value=3)
        for n in [2, 3, 4]:
            tk.Radiobutton(nf, text=str(n), variable=self.v_nc, value=n,
                           bg=PANEL, fg=FG, selectcolor="#313244",
                           activebackground=PANEL,
                           font=("Courier",9)).pack(side=tk.LEFT, padx=4)

        self.v_T    = tk.StringVar(value="25.0")
        self.v_dp   = tk.StringVar(value="5.0")
        self.v_nfpa = tk.StringVar(value="2")
        self.v_ghs  = tk.StringVar(value="2")
        self.v_mxr  = tk.StringVar(value="30")
        row_e("Temperature  (°C)",    self.v_T)
        row_e("Max ΔP (miscibility)", self.v_dp)
        row_e("Max NFPA health 0-3",  self.v_nfpa)
        row_e("Max GHS hazard  0-3",  self.v_ghs)
        row_e("Max results",          self.v_mxr)
        tk.Label(inner,
                 text="NFPA: 0=min  1=slight  2=mod  3=serious\n"
                      "GHS:  0=safe 1=irritant 2=harmful 3=toxic",
                 fg="#585b70", bg=PANEL, font=("Courier",7),
                 justify=tk.LEFT).pack(anchor=tk.W, padx=13, pady=(0,4))

        sec("Sort By")
        sf = tk.Frame(inner, bg=PANEL); sf.pack(fill=tk.X, padx=12, pady=3)
        self.v_sort = tk.StringVar(value="delta_P")
        for val, txt in [("delta_P","ΔP"),("RA","RA"),("RED","RED"),
                          ("green_score","Green")]:
            tk.Radiobutton(sf, text=txt, variable=self.v_sort, value=val,
                           command=self._resort, bg=PANEL, fg=FG,
                           selectcolor="#313244", activebackground=PANEL,
                           font=("Courier",9)).pack(side=tk.LEFT, padx=4)

        sec("Exclude Solvents  (Ctrl+click)")
        fe = tk.Frame(inner, bg=PANEL); fe.pack(fill=tk.X, padx=12, pady=2)
        self.v_ef = tk.StringVar()
        self.v_ef.trace_add("write", self._filter_excl)
        tk.Label(fe, text="Filter:", fg=MUTED, bg=PANEL,
                 font=("Courier",8)).pack(side=tk.LEFT)
        tk.Entry(fe, textvariable=self.v_ef, width=18, bg="#313244",
                 fg=FG, insertbackground=FG, relief=tk.FLAT,
                 font=("Courier",8)).pack(side=tk.LEFT, padx=4)

        lf = tk.Frame(inner, bg=PANEL); lf.pack(fill=tk.X, padx=12, pady=2)
        sb2 = tk.Scrollbar(lf); sb2.pack(side=tk.RIGHT, fill=tk.Y)
        self.lb_excl = tk.Listbox(lf, selectmode=tk.MULTIPLE,
                                   yscrollcommand=sb2.set, height=6,
                                   bg="#313244", fg=FG,
                                   selectbackground="#7f849c",
                                   font=("Courier",8), relief=tk.FLAT,
                                   exportselection=False)
        self.lb_excl.pack(side=tk.LEFT, fill=tk.X, expand=True)
        sb2.config(command=self.lb_excl.yview)

        bf = tk.Frame(inner, bg=PANEL); bf.pack(fill=tk.X, padx=12, pady=10)
        self.btn_run = tk.Button(bf, text="▶  Run Optimizer",
                                  command=self._start_run,
                                  bg=ACCENT, fg="#1e1e2e",
                                  font=("Courier",10,"bold"),
                                  relief=tk.FLAT, padx=10, pady=6,
                                  cursor="hand2")
        self.btn_run.pack(side=tk.LEFT, fill=tk.X, expand=True)
        self.btn_stop = tk.Button(bf, text="■", command=self._cancel_run,
                                   bg=RED_C, fg="#1e1e2e",
                                   font=("Courier",10,"bold"),
                                   relief=tk.FLAT, padx=8, pady=6,
                                   state=tk.DISABLED)
        self.btn_stop.pack(side=tk.LEFT, padx=(5,0))

        self.v_prog = tk.DoubleVar()
        self.pbar   = ttk.Progressbar(inner, variable=self.v_prog,
                                       maximum=100, length=275)
        self.pbar.pack(padx=12, pady=3)
        self.lbl_prog = tk.Label(inner, text="", fg=MUTED, bg=PANEL,
                                  font=("Courier",8))
        self.lbl_prog.pack(anchor=tk.W, padx=12)

        tk.Button(inner, text="📊 Update All Charts",
                  command=self._update_all_charts,
                  bg="#313244", fg=FG, font=("Courier",9),
                  relief=tk.FLAT, padx=8, pady=4).pack(padx=12, pady=4,
                                                         fill=tk.X)

    def _build_results(self, parent):
        hf = tk.Frame(parent, bg=BG); hf.pack(fill=tk.X, padx=8, pady=(8,2))
        self.lbl_res = tk.Label(hf, text="Configure parameters and run.",
                                 fg=MUTED, bg=BG, font=("Courier",10))
        self.lbl_res.pack(side=tk.LEFT)
        tk.Button(hf, text="💾 Export Excel",
                  command=self._export,
                  bg="#313244", fg=FG, font=("Courier",9),
                  relief=tk.FLAT, padx=7).pack(side=tk.RIGHT, padx=4)

        cols = ("rank","blend","RA","RED","dP","green","visc","quality")
        self.tree = ttk.Treeview(parent, columns=cols,
                                  show="headings", selectmode="browse")
        hdrs = [("#",40),("Blend Composition",430),("RA",75),("RED",60),
                ("ΔP",55),("Green",60),("Visc",80),("Quality",90)]
        for (h, w), c in zip(hdrs, cols):
            self.tree.heading(c, text=h)
            self.tree.column(c, width=w, anchor=tk.CENTER)
        self.tree.column("blend", anchor=tk.W)

        sbr = tk.Scrollbar(parent, orient=tk.VERTICAL,
                            command=self.tree.yview)
        sbh = tk.Scrollbar(parent, orient=tk.HORIZONTAL,
                            command=self.tree.xview)
        self.tree.configure(yscrollcommand=sbr.set,
                             xscrollcommand=sbh.set)
        sbr.pack(side=tk.RIGHT,  fill=tk.Y)
        sbh.pack(side=tk.BOTTOM, fill=tk.X)
        self.tree.pack(fill=tk.BOTH, expand=True, padx=4)

        self.tree.tag_configure("best",   background="#1a3a2a", foreground=GREEN_C)
        self.tree.tag_configure("good",   background="#1e3a2e", foreground=BLUE_C)
        self.tree.tag_configure("ok",     background="#2d2a1a", foreground=YELLOW_C)
        self.tree.tag_configure("border", background="#3a1e1e", foreground=RED_C)
        self.tree.bind("<<TreeviewSelect>>", self._on_select)

        df = tk.Frame(parent, bg="#11111b")
        df.pack(fill=tk.X, padx=4, pady=(2,4))
        self.detail = tk.Text(df, height=8, wrap=tk.WORD, bg="#11111b",
                              fg=FG, font=("Courier",9), relief=tk.FLAT,
                              padx=10, pady=6, state=tk.DISABLED)
        self.detail.pack(fill=tk.BOTH, expand=True)

    # ── HSP Fitter tab ────────────────────────────────────────────────────────
    def _build_fitter_tab(self):
        tk.Label(self.tab_fit,
                 text="HSP BACK-CALCULATOR  —  Determine polymer HSP from solubility experiments",
                 font=("Courier",10,"bold"), fg=ACCENT, bg=BG
                 ).pack(pady=(10,2), padx=14, anchor=tk.W)
        tk.Label(self.tab_fit,
                 text="Enter which solvents dissolve your polymer (Yes/No), then click Fit Sphere.",
                 font=("Courier",9), fg=MUTED, bg=BG
                 ).pack(anchor=tk.W, padx=14, pady=(0,8))

        main = tk.Frame(self.tab_fit, bg=BG)
        main.pack(fill=tk.BOTH, expand=True, padx=8)

        inp = tk.Frame(main, bg=PANEL, width=320)
        inp.pack(side=tk.LEFT, fill=tk.Y, padx=(0,6))
        inp.pack_propagate(False)

        tk.Label(inp, text="Add solvent test:", font=("Courier",9,"bold"),
                 fg=ACCENT, bg=PANEL).pack(anchor=tk.W, padx=10, pady=(10,4))

        sf = tk.Frame(inp, bg=PANEL); sf.pack(fill=tk.X, padx=10, pady=2)
        tk.Label(sf, text="Solvent:", fg=FG, bg=PANEL,
                 font=("Courier",9), width=9).pack(side=tk.LEFT)
        self.cb_fit_s = ttk.Combobox(sf, width=22, font=("Courier",9))
        self.cb_fit_s.pack(side=tk.LEFT)

        rf = tk.Frame(inp, bg=PANEL); rf.pack(fill=tk.X, padx=10, pady=4)
        tk.Label(rf, text="Soluble?", fg=FG, bg=PANEL,
                 font=("Courier",9), width=9).pack(side=tk.LEFT)
        self.v_fit_sol = tk.StringVar(value="Yes")
        for v in ["Yes","No"]:
            tk.Radiobutton(rf, text=v, variable=self.v_fit_sol, value=v,
                           bg=PANEL, fg=FG, selectcolor="#313244",
                           activebackground=PANEL,
                           font=("Courier",9)).pack(side=tk.LEFT, padx=5)

        tk.Button(inp, text="➕ Add", command=self._fit_add,
                  bg="#313244", fg=FG, font=("Courier",9),
                  relief=tk.FLAT, padx=8, pady=4).pack(padx=10, pady=4,
                                                         anchor=tk.W)

        lf2 = tk.Frame(inp, bg=PANEL)
        lf2.pack(fill=tk.BOTH, expand=True, padx=10, pady=4)
        tk.Label(lf2, text="Tests added:", fg=MUTED, bg=PANEL,
                 font=("Courier",8)).pack(anchor=tk.W)
        sb3 = tk.Scrollbar(lf2); sb3.pack(side=tk.RIGHT, fill=tk.Y)
        self.lb_fit = tk.Listbox(lf2, yscrollcommand=sb3.set, height=14,
                                  bg="#313244", fg=FG, font=("Courier",9),
                                  relief=tk.FLAT)
        self.lb_fit.pack(fill=tk.BOTH, expand=True)
        sb3.config(command=self.lb_fit.yview)

        bf2 = tk.Frame(inp, bg=PANEL); bf2.pack(fill=tk.X, padx=10, pady=4)
        tk.Button(bf2, text="✕ Remove", command=self._fit_remove,
                  bg="#45475a", fg=FG, font=("Courier",8),
                  relief=tk.FLAT, padx=5).pack(side=tk.LEFT)
        tk.Button(bf2, text="🗑 Clear all", command=self._fit_clear,
                  bg="#45475a", fg=FG, font=("Courier",8),
                  relief=tk.FLAT, padx=5).pack(side=tk.LEFT, padx=5)

        tk.Button(inp, text="⚗  Fit Sphere",
                  command=self._fit_run,
                  bg=ACCENT, fg="#1e1e2e", font=("Courier",10,"bold"),
                  relief=tk.FLAT, padx=10, pady=6).pack(padx=10, pady=8,
                                                          fill=tk.X)
        self.lbl_fit_res = tk.Label(inp, text="",
                                     fg=GREEN_C, bg=PANEL,
                                     font=("Courier",9),
                                     wraplength=280, justify=tk.LEFT)
        self.lbl_fit_res.pack(padx=10, pady=4)
        tk.Button(inp, text="→ Send to Optimizer",
                  command=self._fit_send,
                  bg="#313244", fg=FG, font=("Courier",9),
                  relief=tk.FLAT, padx=8).pack(padx=10, pady=2, anchor=tk.W)

        self.chart_fit = ChartPanel(main)
        self.chart_fit.pack(fill=tk.BOTH, expand=True)

    # ══════════════════════════════════════════════════════════════════════════
    # Data loading helpers
    # ══════════════════════════════════════════════════════════════════════════
    def _load_db(self, path=None):
        p = Path(path) if path else DB_PATH
        try:
            self.solvents, self.polymers, self.immiscible = load_database(p)
            self.cb_poly["values"] = sorted(self.polymers)
            if self.polymers:
                self.cb_poly.current(0)
                self._on_poly_select()
            self._refresh_excl()
            self.cb_fit_s["values"] = sorted(s["name"] for s in self.solvents)
            self._status(
                f"✔  {len(self.solvents)} solvents · "
                f"{len(self.polymers)} polymers  [{p.name}]")
        except Exception as e:
            messagebox.showerror("Load error", str(e))

    def _refresh_excl(self):
        self.lb_excl.delete(0, tk.END)
        for n in sorted(s["name"] for s in self.solvents):
            self.lb_excl.insert(tk.END, n)

    def _filter_excl(self, *_):
        q = self.v_ef.get().lower()
        self.lb_excl.delete(0, tk.END)
        for n in sorted(s["name"] for s in self.solvents):
            if q in n.lower():
                self.lb_excl.insert(tk.END, n)

    def _browse_db(self):
        p = filedialog.askopenfilename(
            title="Select hsp_database.xlsx",
            filetypes=[("Excel","*.xlsx")])
        if p:
            self._load_db(p)

    def _on_mode(self):
        poly = (self.v_mode.get() == "polymer")
        for e in [self.e_dD, self.e_dP, self.e_dH, self.e_R0]:
            e.config(state=tk.DISABLED if poly else tk.NORMAL)
        self.cb_poly.config(state="readonly" if poly else tk.DISABLED)
        if poly:
            self._on_poly_select()

    def _on_poly_select(self, *_):
        n = self.cb_poly.get()
        if n in self.polymers:
            p = self.polymers[n]
            self.v_dD.set(str(p["dD"])); self.v_dP.set(str(p["dP"]))
            self.v_dH.set(str(p["dH"])); self.v_R0.set(str(p["R0"]))
            self.lbl_src.config(text=p.get("notes",""))

    # ══════════════════════════════════════════════════════════════════════════
    # Optimizer run
    # ══════════════════════════════════════════════════════════════════════════
    def _get_params(self):
        excl = [self.lb_excl.get(i) for i in self.lb_excl.curselection()]
        return dict(
            dD=float(self.v_dD.get()), dP=float(self.v_dP.get()),
            dH=float(self.v_dH.get()), R0=float(self.v_R0.get()),
            n_components=self.v_nc.get(),
            temperature=float(self.v_T.get()),
            max_delta_p=float(self.v_dp.get()),
            max_nfpa=int(self.v_nfpa.get()),
            max_ghs=int(self.v_ghs.get()),
            max_results=int(self.v_mxr.get()),
            excluded_solvents=excl)

    def _start_run(self):
        if not self.solvents:
            messagebox.showwarning("No data","Load database first."); return
        try:
            params = self._get_params()
        except ValueError as e:
            messagebox.showerror("Bad input", str(e)); return

        self._cancel[0] = False
        self.btn_run.config(state=tk.DISABLED)
        self.btn_stop.config(state=tk.NORMAL)
        self.v_prog.set(0); self.results = []
        for item in self.tree.get_children():
            self.tree.delete(item)
        self.lbl_res.config(text="⏳  Optimizing…")

        def worker():
            try:
                r = find_solvents(params, self.solvents, self.immiscible,
                                   progress_cb=self._on_prog,
                                   cancel_flag=self._cancel)
                self.root.after(0, self._on_done, r)
            except Exception as e:
                self.root.after(0,
                    lambda: messagebox.showerror("Error", str(e)))
                self.root.after(0, self._reset_btns)

        threading.Thread(target=worker, daemon=True).start()

    def _cancel_run(self):
        self._cancel[0] = True

    def _reset_btns(self):
        self.btn_run.config(state=tk.NORMAL)
        self.btn_stop.config(state=tk.DISABLED)

    def _on_prog(self, checked, total, found):
        pct = min(100, checked / max(1,total) * 100)
        self.root.after(0, lambda: self.v_prog.set(pct))
        self.root.after(0, lambda: self.lbl_prog.config(
            text=f"{checked:,}/{total:,} screened · {found} found"))

    def _on_done(self, res):
        self.results = res; self._reset_btns(); self.v_prog.set(100)
        self.lbl_res.config(text=f"✔  {len(res)} blends found")
        self._populate_tree()
        self._status(f"Done — {len(res)} blends found.")

    def _sorted(self):
        k = self.v_sort.get()
        return sorted(self.results, key=lambda r: (r.get(k, 999), r["RA"]))

    def _populate_tree(self):
        for item in self.tree.get_children():
            self.tree.delete(item)
        for i, r in enumerate(self._sorted(), 1):
            blend = "  +  ".join(
                f"{c['name']} ({c['vol_pct']}%)" for c in r["components"])
            red   = r["RED"] or 0
            tag   = ("best"   if red < 0.4 else
                     "good"   if red < 0.6 else
                     "ok"     if red < 0.85 else "border")
            qual  = ("⭐ Excellent" if red < 0.4 else
                     "✓ Good"      if red < 0.6 else
                     "~ OK"        if red < 0.85 else "⚠ Borderline")
            self.tree.insert("", tk.END, iid=str(i-1), tags=(tag,),
                             values=(i, blend, r["RA"],
                                     r["RED"] or "—", r["delta_P"],
                                     r["green_score"],
                                     r["viscosity"] or "—", qual))

    def _resort(self):
        if self.results:
            self._populate_tree()

    def _on_select(self, _=None):
        sel = self.tree.selection()
        if not sel:
            return
        idx = int(sel[0])
        r   = self._sorted()[idx]
        lines = [
            "━"*68,
            f"  BLEND #{idx+1}   RA={r['RA']}   RED={r['RED']}   "
            f"ΔP={r['delta_P']}   Green={r['green_score']}",
        ]
        if r["viscosity"]:
            lines.append(f"  Viscosity: {r['viscosity']} mPa·s")
        lines += ["", "  COMPOSITION:"]
        for c in r["components"]:
            ghs_l = ["Safe","Irritant","Harmful","Toxic"][c["ghs"]]
            bp_s  = f"bp {c['bp']}°C" if c["bp"] else "bp n/a"
            lines.append(f"    {c['name']:<32}  {c['vol_pct']:>6}%   "
                         f"NFPA:{c['nfpa']}  {ghs_l:<8}  {bp_s}")
        lines += ["", "  BLEND HSP:"]
        lines.append(f"    δD={r['blend_dD']}  δP={r['blend_dP']}  "
                     f"δH={r['blend_dH']}")
        red = r["RED"]
        if red:
            interp = ("⭐ Excellent — very high dissolution probability" if red<0.4 else
                      "✓ Good — likely to dissolve" if red<0.6 else
                      "~ Acceptable — verify experimentally" if red<0.85 else
                      "⚠ Borderline — low confidence")
            lines += ["", f"  Match quality: {interp}"]
        lines.append("━"*68)
        self.detail.config(state=tk.NORMAL)
        self.detail.delete("1.0", tk.END)
        self.detail.insert(tk.END, "\n".join(lines))
        self.detail.config(state=tk.DISABLED)

    # ══════════════════════════════════════════════════════════════════════════
    # Chart refresh methods
    # ══════════════════════════════════════════════════════════════════════════
    def _tgt(self):
        return (float(self.v_dD.get()), float(self.v_dP.get()),
                float(self.v_dH.get()), float(self.v_R0.get()))

    def _get_blend_for_chart(self, var):
        try:
            idx = int(var.get()) - 1
            sr  = self._sorted()
            return sr[idx] if 0 <= idx < len(sr) else None
        except Exception:
            return None

    def _refresh_3d(self):
        if not self.solvents:
            messagebox.showinfo("No data","Run optimizer first."); return
        cD, cP, cH, R0 = self._tgt()
        blend = self._get_blend_for_chart(self.v_3d_blend)
        fig   = make_3d_figure(self.solvents, cD, cP, cH, R0,
                                blend=blend,
                                show_all=self.v_3d_all.get())
        self.chart_3d.show(fig)

    def _refresh_2d(self):
        if not self.solvents:
            messagebox.showinfo("No data","Run optimizer first."); return
        cD, cP, cH, R0 = self._tgt()
        blend = self._get_blend_for_chart(self.v_2d_blend)
        fig   = make_2d_figure(self.solvents, cD, cP, cH, R0, blend=blend)
        self.chart_2d.show(fig)

    def _refresh_red(self):
        if not self.results:
            messagebox.showinfo("No data","Run optimizer first."); return
        try:
            n = int(self.v_red_n.get())
        except Exception:
            n = 15
        fig = make_red_figure(self.results, n)
        self.chart_red.show(fig)

    def _refresh_evap(self):
        if not self.results:
            messagebox.showinfo("No data","Run optimizer first."); return
        cD, cP, cH, R0 = self._tgt()
        blend = self._get_blend_for_chart(self.v_evap_blend)
        if not blend:
            messagebox.showwarning("No blend",
                "Enter a valid blend number."); return
        fig = make_evap_figure(self.solvents, blend, cD, cP, cH, R0)
        if fig:
            self.chart_evap.show(fig)

    def _update_all_charts(self):
        if not self.results:
            messagebox.showinfo("No results","Run optimizer first."); return
        self._refresh_3d()
        self._refresh_2d()
        self._refresh_red()
        self._refresh_evap()

    # ══════════════════════════════════════════════════════════════════════════
    # HSP Fitter
    # ══════════════════════════════════════════════════════════════════════════
    def _fit_add(self):
        name    = self.cb_fit_s.get()
        if not name:
            return
        sv = next((s for s in self.solvents if s["name"]==name), None)
        if not sv:
            messagebox.showwarning("Not found",
                f"'{name}' not in database."); return
        soluble = (self.v_fit_sol.get() == "Yes")
        self._fit_data = [d for d in self._fit_data if d["name"] != name]
        self._fit_data.append({
            "name":    name,
            "dD":      sv["dD"],
            "dP":      sv["dP"],
            "dH":      sv["dH"],
            "soluble": soluble,
        })
        self.lb_fit.delete(0, tk.END)
        for d in self._fit_data:
            sym = "✓" if d["soluble"] else "✗"
            self.lb_fit.insert(tk.END, f"{sym} {d['name']}")

    def _fit_remove(self):
        sel = self.lb_fit.curselection()
        if not sel:
            return
        idx = sel[0]
        self._fit_data.pop(idx)
        self.lb_fit.delete(idx)

    def _fit_clear(self):
        self._fit_data = []; self._fit_result = None
        self.lb_fit.delete(0, tk.END)
        self.lbl_fit_res.config(text="")

    def _fit_run(self):
        if len(self._fit_data) < 4:
            messagebox.showwarning("Too few data",
                "Add at least 4 solvent tests."); return
        self.lbl_fit_res.config(text="⏳ Fitting…"); self.root.update()
        try:
            cD, cP, cH, R0, acc = fit_hsp_sphere(self._fit_data)
            self._fit_result = (cD, cP, cH, R0)
            self.lbl_fit_res.config(
                text=f"Fitted HSP:\n"
                     f"  δD = {cD}\n  δP = {cP}\n  δH = {cH}\n  R₀ = {R0}\n"
                     f"  Accuracy = {acc}%")
            fig = make_fitter_figure(self._fit_data, cD, cP, cH, R0)
            self.chart_fit.show(fig)
        except Exception as e:
            messagebox.showerror("Fit error", str(e))
            self.lbl_fit_res.config(text="")

    def _fit_send(self):
        if not self._fit_result:
            messagebox.showinfo("No result","Fit sphere first."); return
        cD, cP, cH, R0 = self._fit_result
        self.v_mode.set("custom"); self._on_mode()
        self.v_dD.set(str(cD)); self.v_dP.set(str(cP))
        self.v_dH.set(str(cH)); self.v_R0.set(str(R0))
        self.nb.select(0)
        self._status("Fitted HSP sent to Optimizer.")

    # ══════════════════════════════════════════════════════════════════════════
    # Export
    # ══════════════════════════════════════════════════════════════════════════
    def _export(self):
        if not self.results:
            messagebox.showinfo("Empty","No results."); return
        p = filedialog.asksaveasfilename(
            defaultextension=".xlsx",
            filetypes=[("Excel","*.xlsx")],
            initialfile="hsp_results.xlsx")
        if not p:
            return
        wb = openpyxl.Workbook()
        ws = wb.active; ws.title = "HSP Results"
        hf = openpyxl.styles.Font(bold=True, color="FFFFFF")
        hb = openpyxl.styles.PatternFill("solid", start_color="1F3864")
        hdrs = ["#","RA","RED","ΔP","Green","Visc",
                "blend_dD","blend_dP","blend_dH",
                "Comp1","Vol%1","Comp2","Vol%2",
                "Comp3","Vol%3","Comp4","Vol%4"]
        ws.append(hdrs)
        for c in ws[1]:
            c.font = hf; c.fill = hb
        for i, r in enumerate(self._sorted(), 1):
            row = [i, r["RA"], r["RED"], r["delta_P"],
                   r["green_score"], r["viscosity"] or "",
                   r["blend_dD"], r["blend_dP"], r["blend_dH"]]
            for c in r["components"]:
                row += [c["name"], c["vol_pct"]]
            ws.append(row)
        for col in ws.columns:
            ws.column_dimensions[col[0].column_letter].width = max(
                len(str(cell.value or "")) for cell in col) + 3
        wb.save(p)
        self._status(f"Exported → {p}")
        messagebox.showinfo("Saved", f"Saved:\n{p}")

    def _status(self, msg):
        self.status_var.set(msg)


# ═══════════════════════════════════════════════════════════════════════════════
# Entry point
# ═══════════════════════════════════════════════════════════════════════════════
def main():
    root = tk.Tk()
    root.configure(bg=BG)
    app  = HSPApp(root)
    root.mainloop()


if __name__ == "__main__":
    main()
