"""
HSP Solvent Optimizer Pro  v2.0
================================
Features:
  Tab 1 – Optimizer         : SLSQP blend optimizer, results table, export
  Tab 2 – Hansen Sphere 3D  : Interactive 3D scatter, solubility sphere, blend point
  Tab 3 – 2D Projections    : dD-dP / dD-dH / dP-dH planes with ellipses
  Tab 4 – RED Ranking       : Bar chart of top blends by RED, colour-coded
  Tab 5 – Evaporation Path  : How blend HSP drifts as solvent evaporates
  Tab 6 – HSP Fitter        : Back-calculate polymer HSP from Yes/No solubility tests

Requirements:
  pip install scipy numpy openpyxl matplotlib ttkbootstrap
  (ttkbootstrap optional – falls back to plain tkinter)

Run:
  python hsp_app.py
"""

import os, sys, math, json, threading, warnings
from pathlib import Path
from itertools import combinations

import numpy as np
from scipy.optimize import minimize, differential_evolution
import openpyxl

import matplotlib
matplotlib.use("TkAgg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg, NavigationToolbar2Tk
from matplotlib.figure import Figure
from mpl_toolkits.mplot3d import Axes3D                     # noqa: F401
from mpl_toolkits.mplot3d.art3d import Poly3DCollection
import matplotlib.cm as cm

try:
    import ttkbootstrap as ttk
    from ttkbootstrap.constants import *
    USE_BOOT = True
except ImportError:
    import tkinter.ttk as ttk
    USE_BOOT = False

import tkinter as tk
from tkinter import messagebox, filedialog, simpledialog

warnings.filterwarnings("ignore", category=UserWarning)

# ═══════════════════════════════════════════════════════════════════════════════
# Paths & constants
# ═══════════════════════════════════════════════════════════════════════════════
APP_DIR  = Path(__file__).parent
DB_PATH  = APP_DIR / "hsp_database.xlsx"
DARK_BG  = "#1e1e2e"
PANEL_BG = "#181825"
ACCENT   = "#cba6f7"
TEXT_FG  = "#cdd6f4"
MUTED    = "#6c7086"
GOOD_C   = "#a6e3a1"
WARN_C   = "#f9e2af"
BAD_C    = "#f38ba8"

PLT_STYLE = {
    "axes.facecolor":    "#181825",
    "figure.facecolor":  "#1e1e2e",
    "axes.edgecolor":    "#45475a",
    "axes.labelcolor":   "#cdd6f4",
    "xtick.color":       "#6c7086",
    "ytick.color":       "#6c7086",
    "text.color":        "#cdd6f4",
    "grid.color":        "#313244",
    "grid.alpha":        0.6,
    "axes.titlecolor":   "#cba6f7",
}
plt.rcParams.update(PLT_STYLE)

# ═══════════════════════════════════════════════════════════════════════════════
# Database I/O
# ═══════════════════════════════════════════════════════════════════════════════
def load_database(path: Path):
    if not path.exists():
        bd = APP_DIR / "build_database.py"
        if bd.exists():
            import subprocess
            subprocess.run([sys.executable, str(bd)], check=False)
        else:
            raise FileNotFoundError(f"Database not found: {path}\nRun build_database.py first.")

    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    solvents, polymers, immiscible = [], {}, set()

    for row in wb["Solvents"].iter_rows(min_row=2, values_only=True):
        if not row[0]: continue
        try:
            solvents.append({
                "name":  str(row[0]).strip(),
                "cas":   str(row[1] or ""),
                "dD":    float(row[2] or 0), "dP": float(row[3] or 0), "dH": float(row[4] or 0),
                "nfpa":  int(row[5] or 0),
                "bp":    float(row[6]) if row[6] is not None else None,
                "visc":  float(row[7]) if row[7] is not None else None,
                "evap":  float(row[8]) if row[8] is not None else None,
                "ghs":   int(row[9] or 0),
                "mw":    float(row[10]) if row[10] is not None else None,
                "mv":    float(row[11]) if row[11] is not None else None,
                "notes": str(row[12] or ""),
            })
        except: pass

    for row in wb["Polymers"].iter_rows(min_row=2, values_only=True):
        if not row[0]: continue
        try:
            polymers[str(row[0]).strip()] = {
                "dD": float(row[1] or 0), "dP": float(row[2] or 0),
                "dH": float(row[3] or 0), "R0": float(row[4] or 5),
                "notes": str(row[5] or ""),
            }
        except: pass

    try:
        for row in wb["Immiscible_Pairs"].iter_rows(min_row=2, values_only=True):
            if row[0] and row[1]:
                immiscible.add(frozenset([str(row[0]).strip(), str(row[1]).strip()]))
    except: pass

    wb.close()
    return solvents, polymers, immiscible


# ═══════════════════════════════════════════════════════════════════════════════
# Core solver functions
# ═══════════════════════════════════════════════════════════════════════════════
def temp_correct(s, T):
    a, dT = 1e-3, T - 25.0
    s = dict(s)
    s["dD"] *= math.exp(-1.25 * a * dT)
    s["dP"] *= math.exp(-0.50 * a * dT)
    s["dH"] *= math.exp(-(0.00122 + 0.5*a) * dT)
    return s

def ra_sq(phi, combo, target):
    dD = sum(phi[i]*combo[i]["dD"] for i in range(len(phi)))
    dP = sum(phi[i]*combo[i]["dP"] for i in range(len(phi)))
    dH = sum(phi[i]*combo[i]["dH"] for i in range(len(phi)))
    return 4*(dD-target["dD"])**2 + (dP-target["dP"])**2 + (dH-target["dH"])**2

def optimize_blend(combo, target):
    n, best = len(combo), None
    for seed in range(6):
        rng = np.random.default_rng(seed)
        x0 = rng.dirichlet(np.ones(n))
        r = minimize(ra_sq, x0, args=(combo, target), method="SLSQP",
                     bounds=[(0,1)]*n,
                     constraints={"type":"eq","fun":lambda x: np.sum(x)-1},
                     options={"ftol":1e-13,"maxiter":1000})
        if r.success and (best is None or r.fun < best["ra2"]):
            best = {"phi": r.x.tolist(), "ra2": float(r.fun)}
    return best

def blend_hsp(combo, phi):
    dD = sum(phi[i]*combo[i]["dD"] for i in range(len(combo)))
    dP = sum(phi[i]*combo[i]["dP"] for i in range(len(combo)))
    dH = sum(phi[i]*combo[i]["dH"] for i in range(len(combo)))
    return dD, dP, dH

def blend_visc(combo, phi):
    pairs = [(s["visc"], phi[i]) for i,s in enumerate(combo) if s["visc"]]
    if not pairs: return None
    lv = sum(p*math.log(v) for v,p in pairs) / sum(p for _,p in pairs)
    return round(math.exp(lv), 2)

def green_score(combo, phi):
    return round(sum(phi[i]*(combo[i]["nfpa"]+combo[i]["ghs"]+
                  max(0,(combo[i]["bp"] or 25)-200)/100) for i in range(len(combo))), 3)

def find_solvents(params, solvents, immiscible, progress_cb=None, cancel_flag=None):
    target = {k: params[k] for k in ("dD","dP","dH","R0")}
    excl   = set(params.get("excluded_solvents", []))
    pool   = [s for s in solvents
              if s["nfpa"] <= params["max_nfpa"]
              and s["ghs"]  <= params["max_ghs"]
              and s["name"] not in excl]
    if params["temperature"] != 25.0:
        pool = [temp_correct(s, params["temperature"]) for s in pool]

    total  = math.comb(len(pool), params["n_components"])
    checked, results = 0, []

    for combo in combinations(pool, params["n_components"]):
        if cancel_flag and cancel_flag[0]: break
        combo = list(combo)
        checked += 1

        dp = max(s["dP"] for s in combo) - min(s["dP"] for s in combo)
        if dp > params["max_delta_p"]: continue

        names = [s["name"] for s in combo]
        if any(frozenset([a,b]) in immiscible for a,b in combinations(names,2)): continue

        opt = optimize_blend(combo, target)
        if not opt: continue
        ra = math.sqrt(opt["ra2"])
        if ra > target["R0"]: continue

        phi = opt["phi"]
        bD, bP, bH = blend_hsp(combo, phi)
        results.append({
            "components": [{"name":combo[i]["name"],"phi":phi[i],"vol_pct":round(phi[i]*100,1),
                             "nfpa":combo[i]["nfpa"],"ghs":combo[i]["ghs"],
                             "bp":combo[i]["bp"],"cas":combo[i]["cas"],
                             "evap":combo[i]["evap"]} for i in range(len(combo))],
            "RA": round(ra,4), "RED": round(ra/target["R0"],4) if target["R0"] else None,
            "delta_P": round(dp,3), "green_score": green_score(combo,phi),
            "viscosity": blend_visc(combo,phi),
            "blend_dD": round(bD,3), "blend_dP": round(bP,3), "blend_dH": round(bH,3),
            "n_checked": checked, "total_combos": total,
        })
        if progress_cb:
            progress_cb(checked, total, len(results))

    results.sort(key=lambda r: (r["delta_P"], r["RA"], r["green_score"]))
    return results[:params["max_results"]]


# ═══════════════════════════════════════════════════════════════════════════════
# HSP Fitter  (back-calculate polymer HSP from solubility data)
# ═══════════════════════════════════════════════════════════════════════════════
def fit_hsp_sphere(solvent_data):
    """
    solvent_data: list of {"dD","dP","dH","soluble": True/False}
    Returns: best (dD, dP, dH, R0, accuracy)
    Uses differential evolution for global optimum.
    """
    pts  = np.array([[d["dD"],d["dP"],d["dH"]] for d in solvent_data])
    labs = np.array([1 if d["soluble"] else 0 for d in solvent_data])

    def objective(x):
        cD, cP, cH, R0 = x
        ra = np.sqrt(4*(pts[:,0]-cD)**2 + (pts[:,1]-cP)**2 + (pts[:,2]-cH)**2)
        pred = (ra <= R0).astype(int)
        # Penalise misclassifications; extra penalty for wrong-side errors
        wrong = np.sum(pred != labs)
        # also penalise large R0 (prefer tighter sphere)
        return wrong + R0 * 0.01

    bounds = [(10,30),(0,20),(0,25),(1,15)]
    result = differential_evolution(objective, bounds, seed=42,
                                    maxiter=300, tol=1e-6, polish=True)
    cD, cP, cH, R0 = result.x
    ra = np.sqrt(4*(pts[:,0]-cD)**2 + (pts[:,1]-cP)**2 + (pts[:,2]-cH)**2)
    pred = (ra <= R0).astype(int)
    acc  = np.mean(pred == labs) * 100
    return round(cD,2), round(cP,2), round(cH,2), round(R0,2), round(acc,1)


# ═══════════════════════════════════════════════════════════════════════════════
# Main Application
# ═══════════════════════════════════════════════════════════════════════════════
class HSPApp:
    def __init__(self, root):
        self.root = root
        self.root.title("HSP Solvent Optimizer Pro  v2.0")
        self.root.minsize(1200, 750)
        self.root.configure(bg=DARK_BG)

        self.solvents, self.polymers, self.immiscible = [], {}, set()
        self.results  = []
        self._cancel  = [False]
        self._fit_data = []   # for HSP fitter

        self._build_ui()
        self._load_db()

    # ── Database ──────────────────────────────────────────────────────────────
    def _load_db(self, path=None):
        p = Path(path) if path else DB_PATH
        try:
            self.solvents, self.polymers, self.immiscible = load_database(p)
            self._populate_polymer_combo()
            self._populate_excl_list()
            self._populate_fitter_solvents()
            self._status(f"✔  {len(self.solvents)} solvents · {len(self.polymers)} polymers  [{p.name}]")
        except Exception as e:
            messagebox.showerror("Load error", str(e))

    def _populate_polymer_combo(self):
        names = sorted(self.polymers)
        self.cb_poly["values"] = names
        if names:
            self.cb_poly.current(0)
            self._on_poly_select()

    def _populate_excl_list(self):
        self.lb_excl.delete(0, tk.END)
        for n in sorted(s["name"] for s in self.solvents):
            self.lb_excl.insert(tk.END, n)

    def _populate_fitter_solvents(self):
        self.cb_fitter_solv["values"] = sorted(s["name"] for s in self.solvents)

    # ── Top-level layout ──────────────────────────────────────────────────────
    def _build_ui(self):
        # Title bar
        bar = tk.Frame(self.root, bg="#11111b", pady=7)
        bar.pack(fill=tk.X)
        tk.Label(bar, text="⬡  HSP Solvent Optimizer Pro",
                 font=("Courier",14,"bold"), fg=ACCENT, bg="#11111b").pack(side=tk.LEFT, padx=14)
        tk.Label(bar, text="v2.0 — Based on Jabbari et al. 2018/2019",
                 font=("Courier",8), fg=MUTED, bg="#11111b").pack(side=tk.LEFT)
        tk.Button(bar, text="📂 Database", command=self._browse_db,
                  bg="#313244", fg=TEXT_FG, relief=tk.FLAT, padx=7).pack(side=tk.RIGHT, padx=8)

        # Notebook (tabs)
        self.nb = ttk.Notebook(self.root)
        self.nb.pack(fill=tk.BOTH, expand=True, padx=6, pady=4)

        self.tab_opt  = tk.Frame(self.nb, bg=DARK_BG)
        self.tab_3d   = tk.Frame(self.nb, bg=DARK_BG)
        self.tab_2d   = tk.Frame(self.nb, bg=DARK_BG)
        self.tab_red  = tk.Frame(self.nb, bg=DARK_BG)
        self.tab_evap = tk.Frame(self.nb, bg=DARK_BG)
        self.tab_fit  = tk.Frame(self.nb, bg=DARK_BG)

        self.nb.add(self.tab_opt,  text="  ⚗  Optimizer  ")
        self.nb.add(self.tab_3d,   text="  ◉  Hansen Sphere 3D  ")
        self.nb.add(self.tab_2d,   text="  ▣  2D Projections  ")
        self.nb.add(self.tab_red,  text="  ▦  RED Ranking  ")
        self.nb.add(self.tab_evap, text="  ↗  Evaporation Path  ")
        self.nb.add(self.tab_fit,  text="  ✦  HSP Fitter  ")

        self._build_tab_optimizer()
        self._build_tab_3d()
        self._build_tab_2d()
        self._build_tab_red()
        self._build_tab_evap()
        self._build_tab_fitter()

        # Status bar
        self.status_var = tk.StringVar(value="Loading…")
        tk.Label(self.root, textvariable=self.status_var,
                 font=("Courier",8), fg=MUTED, bg="#11111b",
                 anchor=tk.W, padx=10).pack(fill=tk.X, side=tk.BOTTOM)

    # ══════════════════════════════════════════════════════════════════════════
    # TAB 1 – Optimizer
    # ══════════════════════════════════════════════════════════════════════════
    def _build_tab_optimizer(self):
        pw = tk.PanedWindow(self.tab_opt, orient=tk.HORIZONTAL,
                             bg=DARK_BG, sashwidth=5)
        pw.pack(fill=tk.BOTH, expand=True)

        left = tk.Frame(pw, bg=PANEL_BG, width=300)
        right = tk.Frame(pw, bg=DARK_BG)
        pw.add(left,  minsize=280)
        pw.add(right, minsize=600)

        self._build_control_panel(left)
        self._build_results_panel(right)

    def _build_control_panel(self, parent):
        canvas = tk.Canvas(parent, bg=PANEL_BG, highlightthickness=0)
        sb = tk.Scrollbar(parent, orient=tk.VERTICAL, command=canvas.yview)
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side=tk.RIGHT, fill=tk.Y)
        canvas.pack(fill=tk.BOTH, expand=True)
        inner = tk.Frame(canvas, bg=PANEL_BG)
        cid = canvas.create_window((0,0), window=inner, anchor="nw")
        inner.bind("<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))
        canvas.bind("<Configure>", lambda e: canvas.itemconfig(cid, width=e.width))
        # Mousewheel scroll
        canvas.bind("<Enter>", lambda e: canvas.bind_all("<MouseWheel>",
            lambda ev: canvas.yview_scroll(-1*(ev.delta//120), "units")))
        canvas.bind("<Leave>", lambda e: canvas.unbind_all("<MouseWheel>"))

        def sec(txt):
            tk.Label(inner, text=txt.upper(), font=("Courier",8,"bold"),
                     fg=MUTED, bg=PANEL_BG).pack(anchor=tk.W, padx=12, pady=(14,2))
            tk.Frame(inner, bg="#313244", height=1).pack(fill=tk.X, padx=10, pady=1)

        def row_entry(lbl, var, w=9):
            f = tk.Frame(inner, bg=PANEL_BG); f.pack(fill=tk.X, padx=12, pady=2)
            tk.Label(f, text=lbl, fg=TEXT_FG, bg=PANEL_BG,
                     font=("Courier",9), width=23, anchor=tk.W).pack(side=tk.LEFT)
            e = tk.Entry(f, textvariable=var, width=w, bg="#313244", fg=ACCENT,
                         insertbackground=ACCENT, relief=tk.FLAT, font=("Courier",9))
            e.pack(side=tk.LEFT, padx=3)
            return e

        # ── Polymer / target
        sec("Polymer / Target")
        mf = tk.Frame(inner, bg=PANEL_BG); mf.pack(fill=tk.X, padx=12, pady=4)
        self.v_mode = tk.StringVar(value="polymer")
        for val, txt in [("polymer","Database"),("custom","Custom HSP")]:
            tk.Radiobutton(mf, text=txt, variable=self.v_mode, value=val,
                           command=self._on_mode, bg=PANEL_BG, fg=TEXT_FG,
                           selectcolor="#313244", activebackground=PANEL_BG,
                           font=("Courier",9)).pack(side=tk.LEFT, padx=5)

        pf = tk.Frame(inner, bg=PANEL_BG); pf.pack(fill=tk.X, padx=12, pady=3)
        tk.Label(pf, text="Polymer", fg=TEXT_FG, bg=PANEL_BG,
                 font=("Courier",9), width=23, anchor=tk.W).pack(side=tk.LEFT)
        self.cb_poly = ttk.Combobox(pf, width=21, state="readonly", font=("Courier",9))
        self.cb_poly.pack(side=tk.LEFT)
        self.cb_poly.bind("<<ComboboxSelected>>", lambda e: self._on_poly_select())

        self.v_dD = tk.StringVar(value="18.5"); self.v_dP = tk.StringVar(value="5.1")
        self.v_dH = tk.StringVar(value="12.2"); self.v_R0 = tk.StringVar(value="6.5")
        self.e_dD = row_entry("δD  (MPa½)", self.v_dD)
        self.e_dP = row_entry("δP  (MPa½)", self.v_dP)
        self.e_dH = row_entry("δH  (MPa½)", self.v_dH)
        self.e_R0 = row_entry("R₀  (MPa½)", self.v_R0)
        self.lbl_src = tk.Label(inner, text="", fg=MUTED, bg=PANEL_BG,
                                 font=("Courier",7), wraplength=270, justify=tk.LEFT)
        self.lbl_src.pack(anchor=tk.W, padx=13, pady=1)

        # ── Search params
        sec("Search Parameters")
        nf = tk.Frame(inner, bg=PANEL_BG); nf.pack(fill=tk.X, padx=12, pady=3)
        tk.Label(nf, text="Components in blend", fg=TEXT_FG, bg=PANEL_BG,
                 font=("Courier",9), width=23, anchor=tk.W).pack(side=tk.LEFT)
        self.v_nc = tk.IntVar(value=3)
        for n in [2,3,4]:
            tk.Radiobutton(nf, text=str(n), variable=self.v_nc, value=n,
                           bg=PANEL_BG, fg=TEXT_FG, selectcolor="#313244",
                           activebackground=PANEL_BG, font=("Courier",9)).pack(side=tk.LEFT, padx=4)

        self.v_T    = tk.StringVar(value="25.0")
        self.v_dp   = tk.StringVar(value="5.0")
        self.v_nfpa = tk.StringVar(value="2")
        self.v_ghs  = tk.StringVar(value="2")
        self.v_mxr  = tk.StringVar(value="30")
        row_entry("Temperature (°C)",    self.v_T)
        row_entry("Max ΔP  (miscib.)",   self.v_dp)
        row_entry("Max NFPA health 0-3", self.v_nfpa)
        row_entry("Max GHS hazard  0-3", self.v_ghs)
        row_entry("Max results",         self.v_mxr)

        tk.Label(inner,
                 text="NFPA: 0=minimal 1=slight 2=moderate 3=serious\n"
                      "GHS:  0=safe 1=irritant 2=harmful 3=toxic",
                 fg="#585b70", bg=PANEL_BG, font=("Courier",7),
                 justify=tk.LEFT).pack(anchor=tk.W, padx=13, pady=(0,4))

        # ── Sort
        sec("Sort By")
        sf = tk.Frame(inner, bg=PANEL_BG); sf.pack(fill=tk.X, padx=12, pady=3)
        self.v_sort = tk.StringVar(value="delta_P")
        for val, txt in [("delta_P","ΔP"),("RA","RA"),("RED","RED"),("green_score","Green")]:
            tk.Radiobutton(sf, text=txt, variable=self.v_sort, value=val,
                           command=self._resort, bg=PANEL_BG, fg=TEXT_FG,
                           selectcolor="#313244", activebackground=PANEL_BG,
                           font=("Courier",9)).pack(side=tk.LEFT, padx=4)

        # ── Exclude solvents
        sec("Exclude Solvents  (Ctrl+click)")
        fe = tk.Frame(inner, bg=PANEL_BG); fe.pack(fill=tk.X, padx=12, pady=2)
        self.v_excl_filt = tk.StringVar()
        self.v_excl_filt.trace_add("write", self._filter_excl)
        tk.Label(fe, text="Filter:", fg=MUTED, bg=PANEL_BG,
                 font=("Courier",8)).pack(side=tk.LEFT)
        tk.Entry(fe, textvariable=self.v_excl_filt, width=18, bg="#313244",
                 fg=TEXT_FG, insertbackground=TEXT_FG, relief=tk.FLAT,
                 font=("Courier",8)).pack(side=tk.LEFT, padx=4)

        lf = tk.Frame(inner, bg=PANEL_BG); lf.pack(fill=tk.X, padx=12, pady=2)
        sb2 = tk.Scrollbar(lf); sb2.pack(side=tk.RIGHT, fill=tk.Y)
        self.lb_excl = tk.Listbox(lf, selectmode=tk.MULTIPLE, yscrollcommand=sb2.set,
                                   height=6, bg="#313244", fg=TEXT_FG,
                                   selectbackground="#7f849c", font=("Courier",8),
                                   relief=tk.FLAT, exportselection=False)
        self.lb_excl.pack(side=tk.LEFT, fill=tk.X, expand=True)
        sb2.config(command=self.lb_excl.yview)

        # ── Buttons
        bf = tk.Frame(inner, bg=PANEL_BG); bf.pack(fill=tk.X, padx=12, pady=10)
        self.btn_run = tk.Button(bf, text="▶  Run Optimizer", command=self._start_run,
                                  bg=ACCENT, fg="#1e1e2e", font=("Courier",10,"bold"),
                                  relief=tk.FLAT, padx=10, pady=6, cursor="hand2")
        self.btn_run.pack(side=tk.LEFT, fill=tk.X, expand=True)
        self.btn_stop = tk.Button(bf, text="■", command=self._cancel_run,
                                   bg=BAD_C, fg="#1e1e2e", font=("Courier",10,"bold"),
                                   relief=tk.FLAT, padx=8, pady=6, state=tk.DISABLED)
        self.btn_stop.pack(side=tk.LEFT, padx=(5,0))

        self.v_prog = tk.DoubleVar()
        self.pbar = ttk.Progressbar(inner, variable=self.v_prog, maximum=100, length=275)
        self.pbar.pack(padx=12, pady=3)
        self.lbl_prog = tk.Label(inner, text="", fg=MUTED, bg=PANEL_BG, font=("Courier",8))
        self.lbl_prog.pack(anchor=tk.W, padx=12)

    def _build_results_panel(self, parent):
        hf = tk.Frame(parent, bg=DARK_BG); hf.pack(fill=tk.X, padx=8, pady=(8,2))
        self.lbl_res = tk.Label(hf, text="Configure parameters and run.",
                                 fg=MUTED, bg=DARK_BG, font=("Courier",10))
        self.lbl_res.pack(side=tk.LEFT)
        tk.Button(hf, text="💾 Export Excel", command=self._export_results,
                  bg="#313244", fg=TEXT_FG, font=("Courier",9),
                  relief=tk.FLAT, padx=7).pack(side=tk.RIGHT, padx=4)
        tk.Button(hf, text="📊 Update Charts", command=self._update_all_charts,
                  bg="#313244", fg=TEXT_FG, font=("Courier",9),
                  relief=tk.FLAT, padx=7).pack(side=tk.RIGHT, padx=4)

        cols = ("rank","blend","RA","RED","dP","green","visc","quality")
        self.tree = ttk.Treeview(parent, columns=cols, show="headings", selectmode="browse")
        hdrs = [("#",40),("Blend Composition",430),("RA",75),("RED",60),
                ("ΔP",55),("Green",60),("Visc.",80),("Quality",90)]
        for (h,w),(c) in zip(hdrs, cols):
            self.tree.heading(c, text=h, command=lambda col=c: self._col_sort(col))
            self.tree.column(c, width=w, anchor=tk.CENTER)
        self.tree.column("blend", anchor=tk.W)

        sbr = tk.Scrollbar(parent, orient=tk.VERTICAL,   command=self.tree.yview)
        sbh = tk.Scrollbar(parent, orient=tk.HORIZONTAL, command=self.tree.xview)
        self.tree.configure(yscrollcommand=sbr.set, xscrollcommand=sbh.set)
        sbr.pack(side=tk.RIGHT,  fill=tk.Y)
        sbh.pack(side=tk.BOTTOM, fill=tk.X)
        self.tree.pack(fill=tk.BOTH, expand=True, padx=4)

        self.tree.tag_configure("best",   background="#1a3a2a", foreground=GOOD_C)
        self.tree.tag_configure("good",   background="#1e3a2e", foreground="#89dceb")
        self.tree.tag_configure("ok",     background="#2d2a1a", foreground=WARN_C)
        self.tree.tag_configure("border", background="#3a1e1e", foreground=BAD_C)

        self.tree.bind("<<TreeviewSelect>>", self._on_tree_select)

        # Detail
        df = tk.Frame(parent, bg="#11111b"); df.pack(fill=tk.X, padx=4, pady=(2,4))
        self.detail = tk.Text(df, height=8, wrap=tk.WORD, bg="#11111b", fg=TEXT_FG,
                              font=("Courier",9), relief=tk.FLAT, padx=10, pady=6,
                              state=tk.DISABLED)
        self.detail.pack(fill=tk.BOTH, expand=True)

    # ══════════════════════════════════════════════════════════════════════════
    # TAB 2 – Hansen Sphere 3D
    # ══════════════════════════════════════════════════════════════════════════
    def _build_tab_3d(self):
        ctrl = tk.Frame(self.tab_3d, bg=PANEL_BG, width=220)
        ctrl.pack(side=tk.LEFT, fill=tk.Y)
        ctrl.pack_propagate(False)

        tk.Label(ctrl, text="3D HANSEN SPHERE", font=("Courier",9,"bold"),
                 fg=ACCENT, bg=PANEL_BG).pack(pady=(12,4), padx=10)
        tk.Label(ctrl, text="Shows all solvents in Hansen\nspace with solubility sphere.\n"
                             "Green = inside sphere (soluble)\nRed = outside sphere",
                 font=("Courier",8), fg=MUTED, bg=PANEL_BG,
                 justify=tk.LEFT).pack(padx=10, pady=4)

        tk.Label(ctrl, text="Highlight blend #:", font=("Courier",9),
                 fg=TEXT_FG, bg=PANEL_BG).pack(anchor=tk.W, padx=10, pady=(10,2))
        self.v_3d_blend = tk.StringVar(value="1")
        tk.Entry(ctrl, textvariable=self.v_3d_blend, width=6, bg="#313244",
                 fg=ACCENT, insertbackground=ACCENT, relief=tk.FLAT,
                 font=("Courier",9)).pack(anchor=tk.W, padx=10)

        self.v_3d_show_all = tk.BooleanVar(value=True)
        tk.Checkbutton(ctrl, text="Show all solvents", variable=self.v_3d_show_all,
                       bg=PANEL_BG, fg=TEXT_FG, selectcolor="#313244",
                       activebackground=PANEL_BG, font=("Courier",8)
                       ).pack(anchor=tk.W, padx=10, pady=3)

        self.v_3d_sphere = tk.BooleanVar(value=True)
        tk.Checkbutton(ctrl, text="Show sphere wireframe", variable=self.v_3d_sphere,
                       bg=PANEL_BG, fg=TEXT_FG, selectcolor="#313244",
                       activebackground=PANEL_BG, font=("Courier",8)
                       ).pack(anchor=tk.W, padx=10, pady=3)

        tk.Button(ctrl, text="↻  Refresh 3D", command=self._plot_3d,
                  bg=ACCENT, fg="#1e1e2e", font=("Courier",9,"bold"),
                  relief=tk.FLAT, padx=8, pady=5).pack(padx=10, pady=10, fill=tk.X)

        tk.Label(ctrl, text="Drag to rotate\nScroll to zoom", font=("Courier",8),
                 fg=MUTED, bg=PANEL_BG).pack(pady=4, padx=10)

        self.fig_3d = Figure(figsize=(8,6), dpi=90)
        self.fig_3d.patch.set_facecolor(DARK_BG)
        self.ax_3d  = self.fig_3d.add_subplot(111, projection="3d")
        self.canvas_3d = FigureCanvasTkAgg(self.fig_3d, master=self.tab_3d)
        self.canvas_3d.get_tk_widget().pack(fill=tk.BOTH, expand=True)
        nav = NavigationToolbar2Tk(self.canvas_3d, self.tab_3d)
        nav.pack(fill=tk.X)

    # ══════════════════════════════════════════════════════════════════════════
    # TAB 3 – 2D Projections
    # ══════════════════════════════════════════════════════════════════════════
    def _build_tab_2d(self):
        ctrl = tk.Frame(self.tab_2d, bg=PANEL_BG, width=200)
        ctrl.pack(side=tk.LEFT, fill=tk.Y)
        ctrl.pack_propagate(False)

        tk.Label(ctrl, text="2D PROJECTIONS", font=("Courier",9,"bold"),
                 fg=ACCENT, bg=PANEL_BG).pack(pady=(12,4), padx=10)
        tk.Label(ctrl, text="Three orthogonal projections\nof the Hansen space.\nEllipses show the sphere\nprojected onto each plane.",
                 font=("Courier",8), fg=MUTED, bg=PANEL_BG,
                 justify=tk.LEFT).pack(padx=10, pady=4)

        tk.Label(ctrl, text="Highlight blend #:", font=("Courier",9),
                 fg=TEXT_FG, bg=PANEL_BG).pack(anchor=tk.W, padx=10, pady=(10,2))
        self.v_2d_blend = tk.StringVar(value="1")
        tk.Entry(ctrl, textvariable=self.v_2d_blend, width=6, bg="#313244",
                 fg=ACCENT, insertbackground=ACCENT, relief=tk.FLAT,
                 font=("Courier",9)).pack(anchor=tk.W, padx=10)

        tk.Button(ctrl, text="↻  Refresh 2D", command=self._plot_2d,
                  bg=ACCENT, fg="#1e1e2e", font=("Courier",9,"bold"),
                  relief=tk.FLAT, padx=8, pady=5).pack(padx=10, pady=10, fill=tk.X)

        self.fig_2d = Figure(figsize=(9,5.5), dpi=90)
        self.fig_2d.patch.set_facecolor(DARK_BG)
        self.canvas_2d = FigureCanvasTkAgg(self.fig_2d, master=self.tab_2d)
        self.canvas_2d.get_tk_widget().pack(fill=tk.BOTH, expand=True)
        NavigationToolbar2Tk(self.canvas_2d, self.tab_2d).pack(fill=tk.X)

    # ══════════════════════════════════════════════════════════════════════════
    # TAB 4 – RED Ranking
    # ══════════════════════════════════════════════════════════════════════════
    def _build_tab_red(self):
        ctrl = tk.Frame(self.tab_red, bg=PANEL_BG, width=200)
        ctrl.pack(side=tk.LEFT, fill=tk.Y)
        ctrl.pack_propagate(False)

        tk.Label(ctrl, text="RED RANKING CHART", font=("Courier",9,"bold"),
                 fg=ACCENT, bg=PANEL_BG).pack(pady=(12,4), padx=10)
        tk.Label(ctrl, text="RED = RA / R₀\n< 0.5  excellent\n0.5-1  good\n> 1    poor\n\n"
                             "Bar colour encodes\ngreen score (sustainability).",
                 font=("Courier",8), fg=MUTED, bg=PANEL_BG,
                 justify=tk.LEFT).pack(padx=10, pady=4)

        tk.Label(ctrl, text="Top N blends:", font=("Courier",9),
                 fg=TEXT_FG, bg=PANEL_BG).pack(anchor=tk.W, padx=10, pady=(10,2))
        self.v_red_n = tk.StringVar(value="15")
        tk.Entry(ctrl, textvariable=self.v_red_n, width=6, bg="#313244",
                 fg=ACCENT, insertbackground=ACCENT, relief=tk.FLAT,
                 font=("Courier",9)).pack(anchor=tk.W, padx=10)

        tk.Button(ctrl, text="↻  Refresh", command=self._plot_red,
                  bg=ACCENT, fg="#1e1e2e", font=("Courier",9,"bold"),
                  relief=tk.FLAT, padx=8, pady=5).pack(padx=10, pady=10, fill=tk.X)

        self.fig_red = Figure(figsize=(9,5.5), dpi=90)
        self.fig_red.patch.set_facecolor(DARK_BG)
        self.canvas_red = FigureCanvasTkAgg(self.fig_red, master=self.tab_red)
        self.canvas_red.get_tk_widget().pack(fill=tk.BOTH, expand=True)
        NavigationToolbar2Tk(self.canvas_red, self.tab_red).pack(fill=tk.X)

    # ══════════════════════════════════════════════════════════════════════════
    # TAB 5 – Evaporation Path
    # ══════════════════════════════════════════════════════════════════════════
    def _build_tab_evap(self):
        ctrl = tk.Frame(self.tab_evap, bg=PANEL_BG, width=220)
        ctrl.pack(side=tk.LEFT, fill=tk.Y)
        ctrl.pack_propagate(False)

        tk.Label(ctrl, text="EVAPORATION PATH", font=("Courier",9,"bold"),
                 fg=ACCENT, bg=PANEL_BG).pack(pady=(12,4), padx=10)
        tk.Label(ctrl, text="Tracks how the blend HSP\ndrifts as the fastest-\nevaporating solvent leaves.\nHelps choose blends that\nstay inside the sphere.",
                 font=("Courier",8), fg=MUTED, bg=PANEL_BG,
                 justify=tk.LEFT).pack(padx=10, pady=4)

        tk.Label(ctrl, text="Blend # to analyse:", font=("Courier",9),
                 fg=TEXT_FG, bg=PANEL_BG).pack(anchor=tk.W, padx=10, pady=(10,2))
        self.v_evap_blend = tk.StringVar(value="1")
        tk.Entry(ctrl, textvariable=self.v_evap_blend, width=6, bg="#313244",
                 fg=ACCENT, insertbackground=ACCENT, relief=tk.FLAT,
                 font=("Courier",9)).pack(anchor=tk.W, padx=10)

        tk.Label(ctrl, text="Steps:", font=("Courier",9),
                 fg=TEXT_FG, bg=PANEL_BG).pack(anchor=tk.W, padx=10, pady=(6,2))
        self.v_evap_steps = tk.StringVar(value="50")
        tk.Entry(ctrl, textvariable=self.v_evap_steps, width=6, bg="#313244",
                 fg=ACCENT, insertbackground=ACCENT, relief=tk.FLAT,
                 font=("Courier",9)).pack(anchor=tk.W, padx=10)

        tk.Button(ctrl, text="↻  Refresh", command=self._plot_evap,
                  bg=ACCENT, fg="#1e1e2e", font=("Courier",9,"bold"),
                  relief=tk.FLAT, padx=8, pady=5).pack(padx=10, pady=10, fill=tk.X)

        self.fig_evap = Figure(figsize=(9,5.5), dpi=90)
        self.fig_evap.patch.set_facecolor(DARK_BG)
        self.canvas_evap = FigureCanvasTkAgg(self.fig_evap, master=self.tab_evap)
        self.canvas_evap.get_tk_widget().pack(fill=tk.BOTH, expand=True)
        NavigationToolbar2Tk(self.canvas_evap, self.tab_evap).pack(fill=tk.X)

    # ══════════════════════════════════════════════════════════════════════════
    # TAB 6 – HSP Fitter
    # ══════════════════════════════════════════════════════════════════════════
    def _build_tab_fitter(self):
        tk.Label(self.tab_fit,
                 text="HSP BACK-CALCULATOR  —  Determine polymer HSP from solubility experiments",
                 font=("Courier",10,"bold"), fg=ACCENT, bg=DARK_BG).pack(pady=(10,2), padx=14, anchor=tk.W)
        tk.Label(self.tab_fit,
                 text="Enter which solvents dissolve your polymer (Yes/No), then click Fit Sphere.",
                 font=("Courier",9), fg=MUTED, bg=DARK_BG).pack(anchor=tk.W, padx=14, pady=(0,8))

        main = tk.Frame(self.tab_fit, bg=DARK_BG)
        main.pack(fill=tk.BOTH, expand=True, padx=8)

        # Left: input panel
        inp = tk.Frame(main, bg=PANEL_BG, width=330)
        inp.pack(side=tk.LEFT, fill=tk.Y, padx=(0,6))
        inp.pack_propagate(False)

        tk.Label(inp, text="Add solvent test:", font=("Courier",9,"bold"),
                 fg=ACCENT, bg=PANEL_BG).pack(anchor=tk.W, padx=10, pady=(10,4))

        sf = tk.Frame(inp, bg=PANEL_BG); sf.pack(fill=tk.X, padx=10, pady=2)
        tk.Label(sf, text="Solvent:", fg=TEXT_FG, bg=PANEL_BG,
                 font=("Courier",9), width=10, anchor=tk.W).pack(side=tk.LEFT)
        self.cb_fitter_solv = ttk.Combobox(sf, width=20, font=("Courier",9))
        self.cb_fitter_solv.pack(side=tk.LEFT)

        rf = tk.Frame(inp, bg=PANEL_BG); rf.pack(fill=tk.X, padx=10, pady=4)
        tk.Label(rf, text="Soluble?", fg=TEXT_FG, bg=PANEL_BG,
                 font=("Courier",9), width=10, anchor=tk.W).pack(side=tk.LEFT)
        self.v_fitter_sol = tk.StringVar(value="Yes")
        for val in ["Yes","No"]:
            tk.Radiobutton(rf, text=val, variable=self.v_fitter_sol, value=val,
                           bg=PANEL_BG, fg=TEXT_FG, selectcolor="#313244",
                           activebackground=PANEL_BG, font=("Courier",9)).pack(side=tk.LEFT, padx=5)

        tk.Button(inp, text="➕  Add", command=self._fitter_add,
                  bg="#313244", fg=TEXT_FG, font=("Courier",9),
                  relief=tk.FLAT, padx=8, pady=4).pack(padx=10, pady=4, anchor=tk.W)

        # Listbox of added tests
        lf2 = tk.Frame(inp, bg=PANEL_BG); lf2.pack(fill=tk.BOTH, expand=True, padx=10, pady=4)
        tk.Label(lf2, text="Added tests:", fg=MUTED, bg=PANEL_BG,
                 font=("Courier",8)).pack(anchor=tk.W)
        sb3 = tk.Scrollbar(lf2); sb3.pack(side=tk.RIGHT, fill=tk.Y)
        self.lb_fitter = tk.Listbox(lf2, yscrollcommand=sb3.set, height=14,
                                     bg="#313244", fg=TEXT_FG, font=("Courier",9),
                                     relief=tk.FLAT)
        self.lb_fitter.pack(fill=tk.BOTH, expand=True)
        sb3.config(command=self.lb_fitter.yview)

        bf2 = tk.Frame(inp, bg=PANEL_BG); bf2.pack(fill=tk.X, padx=10, pady=6)
        tk.Button(bf2, text="✕ Remove selected", command=self._fitter_remove,
                  bg="#45475a", fg=TEXT_FG, font=("Courier",8),
                  relief=tk.FLAT, padx=5).pack(side=tk.LEFT)
        tk.Button(bf2, text="🗑 Clear all", command=self._fitter_clear,
                  bg="#45475a", fg=TEXT_FG, font=("Courier",8),
                  relief=tk.FLAT, padx=5).pack(side=tk.LEFT, padx=5)

        tk.Button(inp, text="⚗  Fit Sphere", command=self._fitter_run,
                  bg=ACCENT, fg="#1e1e2e", font=("Courier",10,"bold"),
                  relief=tk.FLAT, padx=10, pady=6).pack(padx=10, pady=8, fill=tk.X)

        self.lbl_fit_res = tk.Label(inp, text="", fg=GOOD_C, bg=PANEL_BG,
                                     font=("Courier",9), wraplength=280, justify=tk.LEFT)
        self.lbl_fit_res.pack(padx=10, pady=4)

        tk.Button(inp, text="→ Send to Optimizer", command=self._fitter_send,
                  bg="#313244", fg=TEXT_FG, font=("Courier",9),
                  relief=tk.FLAT, padx=8).pack(padx=10, pady=2, anchor=tk.W)

        # Right: plot
        self.fig_fit = Figure(figsize=(8,6), dpi=90)
        self.fig_fit.patch.set_facecolor(DARK_BG)
        self.canvas_fit = FigureCanvasTkAgg(self.fig_fit, master=main)
        self.canvas_fit.get_tk_widget().pack(fill=tk.BOTH, expand=True)
        NavigationToolbar2Tk(self.canvas_fit, main).pack(fill=tk.X)

        self._fit_result = None

    # ══════════════════════════════════════════════════════════════════════════
    # Event handlers / helpers
    # ══════════════════════════════════════════════════════════════════════════
    def _on_mode(self):
        poly = self.v_mode.get() == "polymer"
        st   = tk.DISABLED if poly else tk.NORMAL
        for e in [self.e_dD, self.e_dP, self.e_dH, self.e_R0]: e.config(state=st)
        self.cb_poly.config(state="readonly" if poly else tk.DISABLED)
        if poly: self._on_poly_select()

    def _on_poly_select(self, *_):
        n = self.cb_poly.get()
        if n in self.polymers:
            p = self.polymers[n]
            self.v_dD.set(str(p["dD"])); self.v_dP.set(str(p["dP"]))
            self.v_dH.set(str(p["dH"])); self.v_R0.set(str(p["R0"]))
            self.lbl_src.config(text=p.get("notes",""))

    def _filter_excl(self, *_):
        q = self.v_excl_filt.get().lower()
        self.lb_excl.delete(0, tk.END)
        for n in sorted(s["name"] for s in self.solvents):
            if q in n.lower():
                self.lb_excl.insert(tk.END, n)

    def _browse_db(self):
        p = filedialog.askopenfilename(title="Select hsp_database.xlsx",
                                        filetypes=[("Excel","*.xlsx")])
        if p: self._load_db(p)

    def _get_params(self):
        excl = [self.lb_excl.get(i) for i in self.lb_excl.curselection()]
        return dict(
            dD=float(self.v_dD.get()), dP=float(self.v_dP.get()),
            dH=float(self.v_dH.get()), R0=float(self.v_R0.get()),
            n_components=self.v_nc.get(), temperature=float(self.v_T.get()),
            max_delta_p=float(self.v_dp.get()), max_nfpa=int(self.v_nfpa.get()),
            max_ghs=int(self.v_ghs.get()),       max_results=int(self.v_mxr.get()),
            excluded_solvents=excl,
        )

    # ── Run ──────────────────────────────────────────────────────────────────
    def _start_run(self):
        if not self.solvents:
            messagebox.showwarning("No data", "Load the database first."); return
        try:
            params = self._get_params()
        except ValueError as e:
            messagebox.showerror("Bad input", str(e)); return

        self._cancel[0] = False
        self.btn_run.config(state=tk.DISABLED)
        self.btn_stop.config(state=tk.NORMAL)
        self.v_prog.set(0); self.results = []; self._clear_tree()
        self.lbl_res.config(text="⏳  Optimizing…")

        def worker():
            try:
                r = find_solvents(params, self.solvents, self.immiscible,
                                   progress_cb=self._on_prog, cancel_flag=self._cancel)
                self.root.after(0, self._on_done, r)
            except Exception as e:
                self.root.after(0, lambda: messagebox.showerror("Error", str(e)))
                self.root.after(0, self._reset_btns)

        threading.Thread(target=worker, daemon=True).start()

    def _cancel_run(self):
        self._cancel[0] = True

    def _reset_btns(self):
        self.btn_run.config(state=tk.NORMAL)
        self.btn_stop.config(state=tk.DISABLED)

    def _on_prog(self, checked, total, found):
        pct = min(100, checked/max(1,total)*100)
        self.root.after(0, lambda: self.v_prog.set(pct))
        self.root.after(0, lambda: self.lbl_prog.config(
            text=f"{checked:,}/{total:,} screened · {found} found"))

    def _on_done(self, res):
        self.results = res; self._reset_btns(); self.v_prog.set(100)
        self.lbl_res.config(text=f"✔  {len(res)} blends found")
        self._populate_tree()
        self._status(f"Done — {len(res)} blends found.")

    def _clear_tree(self):
        for item in self.tree.get_children(): self.tree.delete(item)

    def _sorted_results(self):
        k = self.v_sort.get()
        return sorted(self.results, key=lambda r: (r.get(k,999), r["RA"]))

    def _populate_tree(self):
        self._clear_tree()
        for i, r in enumerate(self._sorted_results(), 1):
            blend = "  +  ".join(f"{c['name']} ({c['vol_pct']}%)" for c in r["components"])
            red   = r["RED"] or 0
            tag   = "best" if red<0.4 else ("good" if red<0.6 else ("ok" if red<0.85 else "border"))
            qual  = ("⭐ Excellent" if red<0.4 else ("✓ Good" if red<0.6 else
                     ("~ OK" if red<0.85 else "⚠ Borderline")))
            self.tree.insert("", tk.END, iid=str(i-1), tags=(tag,), values=(
                i, blend, r["RA"], r["RED"] or "—",
                r["delta_P"], r["green_score"],
                r["viscosity"] or "—", qual))

    def _resort(self):
        if self.results: self._populate_tree()

    def _col_sort(self, col):
        if col in ("RA","RED","delta_P","green_score"): self.v_sort.set(col)
        self._resort()

    def _on_tree_select(self, _=None):
        sel = self.tree.selection()
        if not sel: return
        idx = int(sel[0])
        r   = self._sorted_results()[idx]
        lines = [
            "━"*68,
            f"  BLEND #{idx+1}   RA={r['RA']}   RED={r['RED']}   ΔP={r['delta_P']}   Green={r['green_score']}",
        ]
        if r["viscosity"]: lines.append(f"  Estimated viscosity: {r['viscosity']} mPa·s")
        lines += ["", "  COMPOSITION:"]
        for c in r["components"]:
            ghs_lbl = ["Safe","Irritant","Harmful","Toxic"][c["ghs"]]
            bp_s    = f"bp {c['bp']}°C" if c["bp"] else "bp n/a"
            lines.append(f"    {c['name']:<32}  {c['vol_pct']:>6}%   "
                         f"NFPA:{c['nfpa']}  {ghs_lbl:<8}  {bp_s}   CAS {c['cas']}")
        lines += ["", "  BLEND HSP:"]
        lines.append(f"    δD={r['blend_dD']}  δP={r['blend_dP']}  δH={r['blend_dH']}  "
                     f"(target: δD={self.v_dD.get()} δP={self.v_dP.get()} δH={self.v_dH.get()})")
        red = r["RED"]
        if red:
            interp = ("⭐ Excellent — very high dissolution probability" if red<0.4 else
                      "✓ Good — likely to dissolve" if red<0.6 else
                      "~ Acceptable — verify experimentally" if red<0.85 else
                      "⚠ Borderline — low confidence")
            lines += ["", f"  Interpretation: {interp}"]
        dp = r["delta_P"]
        misc = ("✓ Low ΔP — good miscibility" if dp<2 else
                "~ Moderate ΔP — check miscibility" if dp<5 else
                "⚠ High ΔP — immiscibility risk")
        lines.append(f"  Miscibility:     {misc}")
        lines.append("━"*68)
        self.detail.config(state=tk.NORMAL)
        self.detail.delete("1.0", tk.END)
        self.detail.insert(tk.END, "\n".join(lines))
        self.detail.config(state=tk.DISABLED)

    def _update_all_charts(self):
        self._plot_3d(); self._plot_2d(); self._plot_red(); self._plot_evap()

    # ══════════════════════════════════════════════════════════════════════════
    # Plotting helpers
    # ══════════════════════════════════════════════════════════════════════════
    def _target_params(self):
        return (float(self.v_dD.get()), float(self.v_dP.get()),
                float(self.v_dH.get()), float(self.v_R0.get()))

    def _get_blend(self, var):
        try:
            idx = int(var.get()) - 1
            sr  = self._sorted_results()
            return sr[idx] if 0 <= idx < len(sr) else None
        except: return None

    # ── 3D Plot ───────────────────────────────────────────────────────────────
    def _plot_3d(self):
        if not self.solvents: return
        ax = self.ax_3d; ax.clear()
        cD, cP, cH, R0 = self._target_params()

        all_s = self.solvents
        xs = [s["dD"] for s in all_s]; ys = [s["dP"] for s in all_s]; zs = [s["dH"] for s in all_s]

        # Colour by inside/outside sphere
        ra = [math.sqrt(4*(x-cD)**2+(y-cP)**2+(z-cH)**2) for x,y,z in zip(xs,ys,zs)]
        colors = [GOOD_C if r<=R0 else "#45475a" for r in ra]
        sizes  = [40 if r<=R0 else 10 for r in ra]

        if self.v_3d_show_all.get():
            ax.scatter(xs, ys, zs, c=colors, s=sizes, alpha=0.7, edgecolors="none")
            # Label inside-sphere solvents
            for s, r in zip(all_s, ra):
                if r <= R0:
                    ax.text(s["dD"], s["dP"], s["dH"], s["name"][:12],
                            fontsize=5, color=GOOD_C, alpha=0.8)

        # Polymer centre
        ax.scatter([cD],[cP],[cH], c=ACCENT, s=150, marker="*", zorder=10,
                   label=f"Target ({cD},{cP},{cH})")

        # Sphere wireframe
        if self.v_3d_sphere.get():
            u = np.linspace(0, 2*np.pi, 30); v = np.linspace(0, np.pi, 20)
            # Note: Hansen sphere is scaled (factor 2 in dD direction)
            sx = cD + R0/2 * np.outer(np.cos(u), np.sin(v))
            sy = cP + R0   * np.outer(np.sin(u), np.sin(v))
            sz = cH + R0   * np.outer(np.ones(np.size(u)), np.cos(v))
            ax.plot_wireframe(sx, sy, sz, color=ACCENT, alpha=0.12, linewidth=0.4)

        # Highlighted blend
        blend = self._get_blend(self.v_3d_blend)
        if blend:
            bD, bP, bH = blend["blend_dD"], blend["blend_dP"], blend["blend_dH"]
            ax.scatter([bD],[bP],[bH], c="#fab387", s=200, marker="D", zorder=11,
                       label=f"Blend #{self.v_3d_blend.get()} ({bD},{bP},{bH})")
            ax.plot([cD,bD],[cP,bP],[cH,bH], color="#fab387", linewidth=1.2,
                    linestyle="--", alpha=0.7)
            # Component solvents
            for c in blend["components"]:
                sv = next((s for s in self.solvents if s["name"]==c["name"]), None)
                if sv:
                    ax.scatter([sv["dD"]],[sv["dP"]],[sv["dH"]], c="#89b4fa",
                               s=80, marker="o", zorder=10)
                    ax.text(sv["dD"], sv["dP"], sv["dH"],
                            f" {c['name'][:10]}({c['vol_pct']}%)",
                            fontsize=7, color="#89b4fa")

        ax.set_xlabel("δD (MPa½)", labelpad=6)
        ax.set_ylabel("δP (MPa½)", labelpad=6)
        ax.set_zlabel("δH (MPa½)", labelpad=6)
        ax.set_title("Hansen Space — 3D Solubility Sphere", pad=12)
        ax.legend(fontsize=7, loc="upper left")
        ax.set_facecolor("#181825")
        self.fig_3d.tight_layout()
        self.canvas_3d.draw()

    # ── 2D Projections ────────────────────────────────────────────────────────
    def _plot_2d(self):
        if not self.solvents: return
        self.fig_2d.clear()
        cD, cP, cH, R0 = self._target_params()
        blend = self._get_blend(self.v_2d_blend)

        planes = [("δD","δP",cD,cP,"dD","dP", (R0/2, R0)),
                  ("δD","δH",cD,cH,"dD","dH", (R0/2, R0)),
                  ("δP","δH",cP,cH,"dP","dH", (R0,   R0))]

        for idx, (xl, yl, cx, cy, fD, fH, (rx,ry)) in enumerate(planes, 1):
            ax = self.fig_2d.add_subplot(1, 3, idx)
            xs = [s[fD] for s in self.solvents]
            ys = [s[fH] for s in self.solvents]
            ra = [math.sqrt(4*(s["dD"]-cD)**2+(s["dP"]-cP)**2+(s["dH"]-cH)**2)
                  for s in self.solvents]
            colors = [GOOD_C if r<=R0 else "#45475a" for r in ra]
            sizes  = [35 if r<=R0 else 8 for r in ra]
            ax.scatter(xs, ys, c=colors, s=sizes, alpha=0.8, edgecolors="none")

            # Ellipse (projection of sphere)
            ell = mpatches.Ellipse((cx,cy), 2*rx, 2*ry, linewidth=1.5,
                                    edgecolor=ACCENT, facecolor="none", linestyle="--", alpha=0.8)
            ax.add_patch(ell)
            ax.scatter([cx],[cy], c=ACCENT, s=120, marker="*", zorder=5)

            if blend:
                bx = blend[f"blend_{fD}"] if f"blend_{fD}" in blend else None
                by = blend[f"blend_{fH}"] if f"blend_{fH}" in blend else None
                if bx and by:
                    ax.scatter([bx],[by], c="#fab387", s=120, marker="D", zorder=6)
                    for c in blend["components"]:
                        sv = next((s for s in self.solvents if s["name"]==c["name"]), None)
                        if sv:
                            ax.scatter([sv[fD]],[sv[fH]], c="#89b4fa", s=50, zorder=6)

            # Label inside-sphere
            for s, r in zip(self.solvents, ra):
                if r <= R0:
                    ax.annotate(s["name"][:10], (s[fD],s[fH]),
                                fontsize=5, color=GOOD_C, alpha=0.9,
                                xytext=(3,3), textcoords="offset points")

            ax.set_xlabel(xl); ax.set_ylabel(yl)
            ax.set_title(f"{xl} vs {yl}", pad=6)
            ax.grid(True, alpha=0.3); ax.set_facecolor("#181825")

        self.fig_2d.suptitle("2D Projections — Hansen Space", color=ACCENT, fontsize=11)
        self.fig_2d.tight_layout()
        self.canvas_2d.draw()

    # ── RED Ranking Chart ─────────────────────────────────────────────────────
    def _plot_red(self):
        if not self.results: return
        self.fig_red.clear()
        ax = self.fig_red.add_subplot(111)
        try: n = int(self.v_red_n.get())
        except: n = 15

        sr = self._sorted_results()[:n]
        labels = [f"#{i+1}: " + " + ".join(c["name"][:8] for c in r["components"])
                  for i, r in enumerate(sr)]
        reds   = [r["RED"] for r in sr]
        greens = [r["green_score"] for r in sr]

        # Colour by green score
        norm = plt.Normalize(min(greens), max(greens)+0.01)
        cmap = cm.RdYlGn_r
        bar_colors = [cmap(norm(g)) for g in greens]

        bars = ax.barh(range(len(sr)), reds, color=bar_colors, alpha=0.9, height=0.65)
        ax.set_yticks(range(len(sr))); ax.set_yticklabels(labels, fontsize=8)
        ax.axvline(0.5, color=GOOD_C, linewidth=1.2, linestyle="--", alpha=0.7, label="RED=0.5")
        ax.axvline(1.0, color=BAD_C,  linewidth=1.2, linestyle="--", alpha=0.7, label="RED=1.0")
        ax.set_xlabel("RED  (RA / R₀)")
        ax.set_title("Blend Ranking by RED Value  (colour = green score)",
                     color=ACCENT, pad=10)
        ax.set_facecolor("#181825")
        ax.legend(fontsize=8)

        # Value labels
        for bar, red in zip(bars, reds):
            ax.text(bar.get_width()+0.01, bar.get_y()+bar.get_height()/2,
                    f"{red:.3f}", va="center", ha="left", fontsize=7.5, color=TEXT_FG)

        # Colourbar for green score
        sm = plt.cm.ScalarMappable(cmap=cmap, norm=norm)
        sm.set_array([])
        cb = self.fig_red.colorbar(sm, ax=ax, fraction=0.03, pad=0.01)
        cb.set_label("Green Score", color=TEXT_FG)
        cb.ax.yaxis.set_tick_params(color=MUTED)

        self.fig_red.tight_layout()
        self.canvas_red.draw()

    # ── Evaporation Path ──────────────────────────────────────────────────────
    def _plot_evap(self):
        blend = self._get_blend(self.v_evap_blend)
        if not blend:
            return
        cD, cP, cH, R0 = self._target_params()

        try: steps = int(self.v_evap_steps.get())
        except: steps = 50

        # Get component solvents with evap rates
        comps = []
        for c in blend["components"]:
            sv = next((s for s in self.solvents if s["name"]==c["name"]), None)
            if sv:
                evap = sv.get("evap") or 0.1
                comps.append({"name":c["name"], "phi":c["phi"],
                               "dD":sv["dD"],"dP":sv["dP"],"dH":sv["dH"],
                               "evap":evap})

        if not comps: return

        # Simulate: at each step, remove a fraction proportional to evap rate
        phi_arr = np.array([c["phi"] for c in comps])
        evaps   = np.array([c["evap"] for c in comps])
        path_dD, path_dP, path_dH, path_ra = [], [], [], []

        for t in np.linspace(0, 1, steps):
            # Fraction remaining (simple exponential decay weighted by evap rate)
            remaining = phi_arr * np.exp(-evaps * t * 5)
            s = remaining.sum()
            if s < 1e-6: break
            phi_t = remaining / s
            dD = sum(phi_t[i]*comps[i]["dD"] for i in range(len(comps)))
            dP = sum(phi_t[i]*comps[i]["dP"] for i in range(len(comps)))
            dH = sum(phi_t[i]*comps[i]["dH"] for i in range(len(comps)))
            ra = math.sqrt(4*(dD-cD)**2+(dP-cP)**2+(dH-cH)**2)
            path_dD.append(dD); path_dP.append(dP)
            path_dH.append(dH); path_ra.append(ra)

        self.fig_evap.clear()
        fig = self.fig_evap
        ax1 = fig.add_subplot(1,2,1)
        ax2 = fig.add_subplot(1,2,2)

        # Left: path on dD-dP plane
        sc = ax1.scatter(path_dD, path_dP, c=range(len(path_dD)),
                         cmap="plasma", s=20, alpha=0.9)
        ax1.scatter([cD],[cP], c=ACCENT, s=150, marker="*", zorder=5, label="Target")
        ax1.scatter([path_dD[0]],[path_dP[0]], c=GOOD_C, s=80, marker="o", zorder=5, label="t=0")
        ax1.scatter([path_dD[-1]],[path_dP[-1]], c=BAD_C, s=80, marker="X", zorder=5, label="t=end")

        ell = mpatches.Ellipse((cD,cP), R0, 2*R0, linewidth=1.5,
                                edgecolor=ACCENT, facecolor="none",
                                linestyle="--", alpha=0.7)
        ax1.add_patch(ell)
        ax1.set_xlabel("δD"); ax1.set_ylabel("δP")
        ax1.set_title("Evaporation Path (dD-dP plane)", pad=6)
        ax1.legend(fontsize=7); ax1.set_facecolor("#181825"); ax1.grid(True,alpha=0.3)
        fig.colorbar(sc, ax=ax1, fraction=0.04, label="Time →")

        # Right: RA vs time
        t_axis = np.linspace(0, 1, len(path_ra))
        ax2.plot(t_axis, path_ra, color="#89b4fa", linewidth=2)
        ax2.axhline(R0, color=BAD_C, linewidth=1.3, linestyle="--", alpha=0.8, label=f"R₀={R0}")
        ax2.fill_between(t_axis, path_ra, R0, where=[r>R0 for r in path_ra],
                          alpha=0.2, color=BAD_C, label="Outside sphere")
        ax2.fill_between(t_axis, path_ra, 0, where=[r<=R0 for r in path_ra],
                          alpha=0.15, color=GOOD_C, label="Inside sphere")
        ax2.set_xlabel("Evaporation progress (0=initial, 1=end)")
        ax2.set_ylabel("RA (MPa½)")
        ax2.set_title("RA Distance during Evaporation", pad=6)
        ax2.legend(fontsize=7); ax2.set_facecolor("#181825"); ax2.grid(True,alpha=0.3)

        fig.suptitle(f"Evaporation Path — Blend #{self.v_evap_blend.get()}", color=ACCENT, fontsize=10)
        fig.tight_layout()
        self.canvas_evap.draw()

    # ══════════════════════════════════════════════════════════════════════════
    # HSP Fitter
    # ══════════════════════════════════════════════════════════════════════════
    def _fitter_add(self):
        name = self.cb_fitter_solv.get()
        if not name: return
        sv = next((s for s in self.solvents if s["name"]==name), None)
        if not sv: messagebox.showwarning("Not found", f"'{name}' not in database."); return
        soluble = self.v_fitter_sol.get() == "Yes"
        entry   = {"name":name,"dD":sv["dD"],"dP":sv["dP"],"dH":sv["dH"],"soluble":soluble}
        # Remove existing entry for same solvent
        self._fit_data = [d for d in self._fit_data if d["name"]!=name]
        self._fit_data.append(entry)
        self.lb_fitter.delete(0, tk.END)
        for d in self._fit_data:
            sym = "✓" if d["soluble"] else "✗"
            self.lb_fitter.insert(tk.END, f"{sym} {d['name']}")

    def _fitter_remove(self):
        sel = self.lb_fitter.curselection()
        if not sel: return
        idx = sel[0]
        self._fit_data.pop(idx)
        self.lb_fitter.delete(idx)

    def _fitter_clear(self):
        self._fit_data = []; self.lb_fitter.delete(0, tk.END)
        self.lbl_fit_res.config(text=""); self._fit_result = None

    def _fitter_run(self):
        if len(self._fit_data) < 4:
            messagebox.showwarning("Too few data", "Add at least 4 solvent tests."); return
        self.lbl_fit_res.config(text="⏳ Fitting…"); self.root.update()
        try:
            cD, cP, cH, R0, acc = fit_hsp_sphere(self._fit_data)
            self._fit_result = (cD, cP, cH, R0)
            self.lbl_fit_res.config(
                text=f"Fitted HSP:\n  δD = {cD}\n  δP = {cP}\n  δH = {cH}\n  R₀ = {R0}\n"
                     f"  Accuracy = {acc}%")
            self._plot_fitter(cD, cP, cH, R0)
        except Exception as e:
            messagebox.showerror("Fit error", str(e))
            self.lbl_fit_res.config(text="")

    def _fitter_send(self):
        if not self._fit_result:
            messagebox.showinfo("No result", "Fit sphere first."); return
        cD, cP, cH, R0 = self._fit_result
        self.v_mode.set("custom"); self._on_mode()
        self.v_dD.set(str(cD)); self.v_dP.set(str(cP))
        self.v_dH.set(str(cH)); self.v_R0.set(str(R0))
        self.nb.select(0)
        self._status("Fitted HSP sent to Optimizer. Run to find solvents.")

    def _plot_fitter(self, cD, cP, cH, R0):
        self.fig_fit.clear()
        ax = self.fig_fit.add_subplot(111, projection="3d")
        for d in self._fit_data:
            c = GOOD_C if d["soluble"] else BAD_C
            m = "o" if d["soluble"] else "X"
            ax.scatter([d["dD"]],[d["dP"]],[d["dH"]], c=c, s=80, marker=m)
            ax.text(d["dD"],d["dP"],d["dH"], " "+d["name"][:10], fontsize=6, color=c)

        ax.scatter([cD],[cP],[cH], c=ACCENT, s=200, marker="*", zorder=10)
        # Sphere
        u = np.linspace(0, 2*np.pi, 25); v = np.linspace(0, np.pi, 15)
        sx = cD + R0/2 * np.outer(np.cos(u), np.sin(v))
        sy = cP + R0   * np.outer(np.sin(u), np.sin(v))
        sz = cH + R0   * np.outer(np.ones(np.size(u)), np.cos(v))
        ax.plot_wireframe(sx, sy, sz, color=ACCENT, alpha=0.15, linewidth=0.5)

        from matplotlib.lines import Line2D
        legend_elements = [
            Line2D([0],[0], marker="o", color="w", markerfacecolor=GOOD_C, markersize=8, label="Soluble"),
            Line2D([0],[0], marker="X", color="w", markerfacecolor=BAD_C,  markersize=8, label="Insoluble"),
            Line2D([0],[0], marker="*", color="w", markerfacecolor=ACCENT, markersize=10, label="Fitted centre"),
        ]
        ax.legend(handles=legend_elements, fontsize=7)
        ax.set_xlabel("δD"); ax.set_ylabel("δP"); ax.set_zlabel("δH")
        ax.set_title(f"Fitted Sphere: δD={cD} δP={cP} δH={cH} R₀={R0}", pad=8)
        ax.set_facecolor("#181825")
        self.fig_fit.tight_layout()
        self.canvas_fit.draw()

    # ══════════════════════════════════════════════════════════════════════════
    # Export
    # ══════════════════════════════════════════════════════════════════════════
    def _export_results(self):
        if not self.results:
            messagebox.showinfo("Empty","No results to export."); return
        p = filedialog.asksaveasfilename(defaultextension=".xlsx",
                                          filetypes=[("Excel","*.xlsx")],
                                          initialfile="hsp_results.xlsx")
        if not p: return
        wb = openpyxl.Workbook(); ws = wb.active; ws.title = "HSP Results"
        hf = openpyxl.styles.Font(bold=True, color="FFFFFF")
        hb = openpyxl.styles.PatternFill("solid", start_color="1F3864")
        hdrs = ["#","RA","RED","ΔP","Green","Visc.(mPa·s)",
                "blend_dD","blend_dP","blend_dH",
                "Comp1","Vol%1","Comp2","Vol%2","Comp3","Vol%3","Comp4","Vol%4"]
        ws.append(hdrs)
        for c in ws[1]: c.font=hf; c.fill=hb
        for i, r in enumerate(self._sorted_results(), 1):
            row = [i, r["RA"], r["RED"], r["delta_P"], r["green_score"],
                   r["viscosity"] or "",
                   r["blend_dD"], r["blend_dP"], r["blend_dH"]]
            for c in r["components"]: row += [c["name"], c["vol_pct"]]
            ws.append(row)
        for col in ws.columns:
            ws.column_dimensions[col[0].column_letter].width = max(
                len(str(cell.value or "")) for cell in col)+3
        wb.save(p)
        self._status(f"Exported → {p}")
        messagebox.showinfo("Saved", f"Results saved:\n{p}")

    def _status(self, msg): self.status_var.set(msg)


# ═══════════════════════════════════════════════════════════════════════════════
# Entry point
# ═══════════════════════════════════════════════════════════════════════════════
def main():
    if USE_BOOT:
        root = ttk.Window(themename="darkly")
    else:
        root = tk.Tk()
        root.configure(bg=DARK_BG)
    app = HSPApp(root)
    root.mainloop()

if __name__ == "__main__":
    main()
