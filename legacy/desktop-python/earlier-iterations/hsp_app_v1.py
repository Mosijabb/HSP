"""
HSP Solvent Optimizer — Standalone Desktop App
================================================
Requirements:  pip install scipy numpy openpyxl ttkbootstrap
Run:           python hsp_app.py
Database:      hsp_database.xlsx  (same folder, auto-created if missing)

Based on: Jabbari et al. 2018/2019
Extensions: SLSQP optimization, temperature correction, green scoring,
            miscibility checking, viscosity estimation
"""

import os
import sys
import json
import math
import threading
from itertools import combinations
from pathlib import Path

import numpy as np
from scipy.optimize import minimize
import openpyxl

# ── Try ttkbootstrap; fall back to plain ttk ─────────────────────────────────
try:
    import ttkbootstrap as ttk
    from ttkbootstrap.constants import *
    from ttkbootstrap.scrolled import ScrolledFrame
    USE_BOOTSTRAP = True
except ImportError:
    import tkinter.ttk as ttk
    USE_BOOTSTRAP = False

import tkinter as tk
from tkinter import messagebox, filedialog

# ── Paths ────────────────────────────────────────────────────────────────────
APP_DIR = Path(__file__).parent
DB_PATH = APP_DIR / "hsp_database.xlsx"

# ═════════════════════════════════════════════════════════════════════════════
# Database I/O
# ═════════════════════════════════════════════════════════════════════════════

def load_database(path: Path) -> tuple[list, dict, set]:
    """Load solvents, polymers, immiscible pairs from Excel."""
    if not path.exists():
        _create_default_db(path)

    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    solvents = []
    polymers = {}
    immiscible = set()

    # Solvents
    ws = wb["Solvents"]
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row[0]:
            continue
        try:
            solvents.append({
                "name":   str(row[0]).strip(),
                "cas":    str(row[1] or ""),
                "dD":     float(row[2] or 0),
                "dP":     float(row[3] or 0),
                "dH":     float(row[4] or 0),
                "nfpa":   int(row[5] or 0),
                "bp":     float(row[6]) if row[6] is not None else None,
                "visc":   float(row[7]) if row[7] is not None else None,
                "evap":   float(row[8]) if row[8] is not None else None,
                "ghs":    int(row[9] or 0),
                "mw":     float(row[10]) if row[10] is not None else None,
                "mv":     float(row[11]) if row[11] is not None else None,
                "notes":  str(row[12] or ""),
            })
        except Exception:
            pass

    # Polymers
    ws = wb["Polymers"]
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row[0]:
            continue
        try:
            polymers[str(row[0]).strip()] = {
                "dD": float(row[1] or 0),
                "dP": float(row[2] or 0),
                "dH": float(row[3] or 0),
                "R0": float(row[4] or 5),
                "notes": str(row[5] or ""),
            }
        except Exception:
            pass

    # Immiscible pairs
    try:
        ws = wb["Immiscible_Pairs"]
        for row in ws.iter_rows(min_row=2, values_only=True):
            if row[0] and row[1]:
                immiscible.add(frozenset([str(row[0]).strip(), str(row[1]).strip()]))
    except Exception:
        pass

    wb.close()
    return solvents, polymers, immiscible


def _create_default_db(path: Path):
    """Auto-create the database if not present (runs build_database.py)."""
    bd = APP_DIR / "build_database.py"
    if bd.exists():
        import subprocess
        subprocess.run([sys.executable, str(bd)], check=False)
    else:
        messagebox.showerror("Database missing",
            f"hsp_database.xlsx not found at:\n{path}\n\n"
            "Please run build_database.py first.")


# ═════════════════════════════════════════════════════════════════════════════
# HSP Core Solver
# ═════════════════════════════════════════════════════════════════════════════

def temperature_correct(s: dict, T: float) -> dict:
    alpha = 1.0e-3
    dT = T - 25.0
    s = dict(s)
    s["dD"] *= math.exp(-1.25 * alpha * dT)
    s["dP"] *= math.exp(-0.50 * alpha * dT)
    s["dH"] *= math.exp(-(0.00122 + 0.5 * alpha) * dT)
    return s


def ra_squared(phi, combo, target):
    dD = sum(phi[i] * combo[i]["dD"] for i in range(len(phi)))
    dP = sum(phi[i] * combo[i]["dP"] for i in range(len(phi)))
    dH = sum(phi[i] * combo[i]["dH"] for i in range(len(phi)))
    return (4*(dD-target["dD"])**2 +
               (dP-target["dP"])**2 +
               (dH-target["dH"])**2)


def optimize_blend(combo, target):
    n = len(combo)
    best = None
    # Try multiple starting points for robustness
    for seed in range(4):
        rng = np.random.default_rng(seed)
        x0 = rng.dirichlet(np.ones(n))
        res = minimize(
            ra_squared, x0, args=(combo, target),
            method="SLSQP",
            bounds=[(0.0, 1.0)] * n,
            constraints={"type": "eq", "fun": lambda x: np.sum(x) - 1.0},
            options={"ftol": 1e-12, "maxiter": 800}
        )
        if res.success and (best is None or res.fun < best["ra2"]):
            best = {"phi": res.x.tolist(), "ra2": float(res.fun)}
    return best


def delta_p_spread(combo):
    vals = [s["dP"] for s in combo]
    return max(vals) - min(vals)


def blend_viscosity(combo, phi):
    pairs = [(s["visc"], phi[i]) for i, s in enumerate(combo) if s["visc"] is not None]
    if not pairs:
        return None
    log_v = sum(p * math.log(v) for v, p in pairs)
    phi_sum = sum(p for _, p in pairs)
    return round(math.exp(log_v / phi_sum), 2) if phi_sum > 0 else None


def green_score(combo, phi):
    score = 0.0
    for i, s in enumerate(combo):
        bp_pen = max(0.0, (s["bp"] - 200) / 100) if s["bp"] else 0.0
        score += phi[i] * (s["nfpa"] + s["ghs"] + bp_pen)
    return round(score, 3)


def find_solvents(params: dict, all_solvents: list, immiscible: set,
                   progress_cb=None, cancel_flag=None) -> list:
    """
    Main solver. Returns list of result dicts, sorted by (delta_P, RA, green_score).
    """
    target = {
        "dD": params["dD"], "dP": params["dP"],
        "dH": params["dH"], "R0": params["R0"]
    }
    n_comp   = params["n_components"]
    T        = params["temperature"]
    max_dp   = params["max_delta_p"]
    max_nfpa = params["max_nfpa"]
    max_ghs  = params["max_ghs"]
    max_res  = params["max_results"]
    excl     = set(params.get("excluded_solvents", []))

    # Filter pool
    pool = [s for s in all_solvents
            if s["nfpa"] <= max_nfpa
            and s["ghs"] <= max_ghs
            and s["name"] not in excl]

    if T != 25.0:
        pool = [temperature_correct(s, T) for s in pool]

    results = []
    total_combos = math.comb(len(pool), n_comp)
    checked = 0

    for combo in combinations(pool, n_comp):
        if cancel_flag and cancel_flag[0]:
            break
        checked += 1
        combo = list(combo)

        # Fast ΔP filter
        if delta_p_spread(combo) > max_dp:
            continue

        # Immiscibility check
        names = [s["name"] for s in combo]
        skip = False
        for a, b in combinations(names, 2):
            if frozenset([a, b]) in immiscible:
                skip = True
                break
        if skip:
            continue

        opt = optimize_blend(combo, target)
        if opt is None:
            continue

        ra = math.sqrt(opt["ra2"])
        if ra > target["R0"]:
            continue

        phi = opt["phi"]
        R0  = target["R0"]
        gs  = green_score(combo, phi)
        vis = blend_viscosity(combo, phi)
        dp  = delta_p_spread(combo)

        results.append({
            "components": [
                {
                    "name":    combo[i]["name"],
                    "phi":     phi[i],
                    "vol_pct": round(phi[i]*100, 1),
                    "nfpa":    combo[i]["nfpa"],
                    "ghs":     combo[i]["ghs"],
                    "bp":      combo[i]["bp"],
                    "cas":     combo[i]["cas"],
                }
                for i in range(n_comp)
            ],
            "RA":           round(ra, 4),
            "RED":          round(ra / R0, 4) if R0 else None,
            "delta_P":      round(dp, 3),
            "green_score":  gs,
            "viscosity":    vis,
            "n_checked":    checked,
            "total_combos": total_combos,
        })

        if progress_cb:
            progress_cb(checked, total_combos, len(results))

    results.sort(key=lambda r: (r["delta_P"], r["RA"], r["green_score"]))
    return results[:max_res]


# ═════════════════════════════════════════════════════════════════════════════
# GUI
# ═════════════════════════════════════════════════════════════════════════════

class HSPApp:
    def __init__(self, root):
        self.root = root
        self.root.title("HSP Solvent Optimizer — Jabbari et al.")
        self.root.minsize(1100, 700)

        # State
        self.solvents   = []
        self.polymers   = {}
        self.immiscible = set()
        self.results    = []
        self._cancel    = [False]
        self._worker    = None

        self._build_ui()
        self._load_db()

    # ── Database ─────────────────────────────────────────────────────────────
    def _load_db(self, path=None):
        p = Path(path) if path else DB_PATH
        try:
            self.solvents, self.polymers, self.immiscible = load_database(p)
            self._populate_polymer_list()
            self._populate_exclusion_list()
            self._status(f"Database loaded: {len(self.solvents)} solvents, "
                         f"{len(self.polymers)} polymers  [{p.name}]")
        except Exception as e:
            messagebox.showerror("Load error", str(e))

    def _populate_polymer_list(self):
        names = sorted(self.polymers.keys())
        self.cb_polymer["values"] = names
        if names:
            self.cb_polymer.current(0)
            self._on_polymer_select()

    def _populate_exclusion_list(self):
        self.lb_excl.delete(0, tk.END)
        for s in sorted(s["name"] for s in self.solvents):
            self.lb_excl.insert(tk.END, s)

    # ── UI layout ─────────────────────────────────────────────────────────────
    def _build_ui(self):
        style = ttk.Style() if not USE_BOOTSTRAP else None
        self.root.configure(bg="#1e1e2e")

        # ── Top bar
        top = tk.Frame(self.root, bg="#11111b", pady=8)
        top.pack(fill=tk.X)
        tk.Label(top, text="⬡  HSP Solvent Optimizer",
                 font=("Courier", 15, "bold"), fg="#cba6f7", bg="#11111b").pack(side=tk.LEFT, padx=16)
        tk.Label(top, text="Based on Jabbari et al. (2018, 2019) — Extended",
                 font=("Courier", 9), fg="#6c7086", bg="#11111b").pack(side=tk.LEFT)

        btn_load = tk.Button(top, text="📂 Load Database",
                             command=self._browse_db,
                             bg="#313244", fg="#cdd6f4", relief=tk.FLAT, padx=8)
        btn_load.pack(side=tk.RIGHT, padx=8)

        # ── Main panes
        paned = tk.PanedWindow(self.root, orient=tk.HORIZONTAL,
                                bg="#1e1e2e", sashwidth=5, sashrelief=tk.FLAT)
        paned.pack(fill=tk.BOTH, expand=True)

        left = tk.Frame(paned, bg="#181825", width=320)
        right = tk.Frame(paned, bg="#1e1e2e")
        paned.add(left,  minsize=300)
        paned.add(right, minsize=500)

        self._build_left(left)
        self._build_right(right)

        # ── Status bar
        self.status_var = tk.StringVar(value="Ready.")
        tk.Label(self.root, textvariable=self.status_var,
                 font=("Courier", 8), fg="#6c7086", bg="#11111b",
                 anchor=tk.W, padx=10).pack(fill=tk.X, side=tk.BOTTOM)

    def _build_left(self, parent):
        # Scrollable left panel
        canvas = tk.Canvas(parent, bg="#181825", highlightthickness=0)
        sb = tk.Scrollbar(parent, orient=tk.VERTICAL, command=canvas.yview)
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side=tk.RIGHT, fill=tk.Y)
        canvas.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)

        inner = tk.Frame(canvas, bg="#181825")
        cw_id = canvas.create_window((0,0), window=inner, anchor="nw")
        inner.bind("<Configure>", lambda e: canvas.configure(
            scrollregion=canvas.bbox("all")))
        canvas.bind("<Configure>", lambda e: canvas.itemconfig(cw_id, width=e.width))

        def section(text):
            tk.Label(inner, text=text.upper(), font=("Courier", 8, "bold"),
                     fg="#7f849c", bg="#181825").pack(anchor=tk.W, padx=12, pady=(14,2))
            tk.Frame(inner, bg="#313244", height=1).pack(fill=tk.X, padx=10, pady=2)

        def lbl_entry(parent_frame, text, var, width=9):
            row = tk.Frame(parent_frame, bg="#181825")
            row.pack(fill=tk.X, padx=12, pady=3)
            tk.Label(row, text=text, fg="#cdd6f4", bg="#181825",
                     font=("Courier", 9), width=22, anchor=tk.W).pack(side=tk.LEFT)
            e = tk.Entry(row, textvariable=var, width=width,
                         bg="#313244", fg="#cba6f7", insertbackground="#cba6f7",
                         relief=tk.FLAT, font=("Courier", 9))
            e.pack(side=tk.LEFT, padx=4)
            return e

        # ── Polymer / Target
        section("Polymer / Target")
        mode_frame = tk.Frame(inner, bg="#181825")
        mode_frame.pack(fill=tk.X, padx=12, pady=4)
        self.mode_var = tk.StringVar(value="polymer")
        for val, txt in [("polymer","From database"), ("custom","Custom HSP")]:
            tk.Radiobutton(mode_frame, text=txt, variable=self.mode_var,
                           value=val, command=self._on_mode_change,
                           bg="#181825", fg="#cdd6f4", selectcolor="#313244",
                           activebackground="#181825", font=("Courier", 9)
                           ).pack(side=tk.LEFT, padx=6)

        poly_row = tk.Frame(inner, bg="#181825")
        poly_row.pack(fill=tk.X, padx=12, pady=4)
        tk.Label(poly_row, text="Polymer", fg="#cdd6f4", bg="#181825",
                 font=("Courier", 9), width=22, anchor=tk.W).pack(side=tk.LEFT)
        self.cb_polymer = ttk.Combobox(poly_row, width=22, state="readonly",
                                        font=("Courier", 9))
        self.cb_polymer.pack(side=tk.LEFT)
        self.cb_polymer.bind("<<ComboboxSelected>>", lambda e: self._on_polymer_select())

        self.v_dD = tk.StringVar(value="18.5")
        self.v_dP = tk.StringVar(value="5.1")
        self.v_dH = tk.StringVar(value="12.2")
        self.v_R0 = tk.StringVar(value="6.5")
        self.e_dD = lbl_entry(inner, "δD  (MPa½)", self.v_dD)
        self.e_dP = lbl_entry(inner, "δP  (MPa½)", self.v_dP)
        self.e_dH = lbl_entry(inner, "δH  (MPa½)", self.v_dH)
        self.e_R0 = lbl_entry(inner, "R₀  (MPa½)", self.v_R0)

        # Polymer notes
        self.lbl_notes = tk.Label(inner, text="", fg="#6c7086", bg="#181825",
                                   font=("Courier", 8), wraplength=280, justify=tk.LEFT)
        self.lbl_notes.pack(anchor=tk.W, padx=12, pady=2)

        # ── Search params
        section("Search Parameters")
        ncomp_row = tk.Frame(inner, bg="#181825")
        ncomp_row.pack(fill=tk.X, padx=12, pady=4)
        tk.Label(ncomp_row, text="Components in blend", fg="#cdd6f4", bg="#181825",
                 font=("Courier", 9), width=22, anchor=tk.W).pack(side=tk.LEFT)
        self.v_ncomp = tk.IntVar(value=3)
        for n in [2, 3, 4]:
            tk.Radiobutton(ncomp_row, text=str(n), variable=self.v_ncomp,
                           value=n, bg="#181825", fg="#cdd6f4",
                           selectcolor="#313244", activebackground="#181825",
                           font=("Courier", 9)).pack(side=tk.LEFT, padx=4)

        self.v_temp   = tk.StringVar(value="25.0")
        self.v_maxdp  = tk.StringVar(value="5.0")
        self.v_maxnfpa= tk.StringVar(value="2")
        self.v_maxghs = tk.StringVar(value="2")
        self.v_maxres = tk.StringVar(value="30")
        lbl_entry(inner, "Temperature (°C)",    self.v_temp)
        lbl_entry(inner, "Max ΔP (miscibility)",self.v_maxdp)
        lbl_entry(inner, "Max NFPA health (0-3)",self.v_maxnfpa)
        lbl_entry(inner, "Max GHS hazard (0-3)", self.v_maxghs)
        lbl_entry(inner, "Max results",          self.v_maxres)

        # NFPA / GHS legend
        tk.Label(inner,
                 text="NFPA: 0=min 1=slight 2=mod 3=serious\nGHS:  0=safe 1=irritant 2=harmful 3=toxic",
                 fg="#6c7086", bg="#181825", font=("Courier", 7),
                 justify=tk.LEFT).pack(anchor=tk.W, padx=14, pady=(0,4))

        # ── Sort
        section("Sort Results By")
        sort_frame = tk.Frame(inner, bg="#181825")
        sort_frame.pack(fill=tk.X, padx=12, pady=4)
        self.v_sort = tk.StringVar(value="delta_P")
        for val, txt in [("delta_P","ΔP"), ("RA","RA"), ("green_score","Green")]:
            tk.Radiobutton(sort_frame, text=txt, variable=self.v_sort,
                           value=val, command=self._resort,
                           bg="#181825", fg="#cdd6f4", selectcolor="#313244",
                           activebackground="#181825", font=("Courier", 9)
                           ).pack(side=tk.LEFT, padx=6)

        # ── Exclude solvents
        section("Exclude Solvents")
        excl_frame = tk.Frame(inner, bg="#181825")
        excl_frame.pack(fill=tk.X, padx=12, pady=4)
        self.excl_filter = tk.StringVar()
        self.excl_filter.trace_add("write", self._filter_excl)
        tk.Entry(excl_frame, textvariable=self.excl_filter, width=20,
                 bg="#313244", fg="#cdd6f4", insertbackground="#cdd6f4",
                 relief=tk.FLAT, font=("Courier", 8),
                 ).pack(side=tk.LEFT, padx=0)

        lb_frame = tk.Frame(inner, bg="#181825")
        lb_frame.pack(fill=tk.X, padx=12, pady=2)
        sb2 = tk.Scrollbar(lb_frame)
        sb2.pack(side=tk.RIGHT, fill=tk.Y)
        self.lb_excl = tk.Listbox(lb_frame, selectmode=tk.MULTIPLE,
                                   yscrollcommand=sb2.set, height=6,
                                   bg="#313244", fg="#cdd6f4", selectbackground="#7f849c",
                                   font=("Courier", 8), relief=tk.FLAT,
                                   exportselection=False)
        self.lb_excl.pack(side=tk.LEFT, fill=tk.X, expand=True)
        sb2.config(command=self.lb_excl.yview)
        tk.Label(inner, text="Ctrl+click to select multiple solvents to exclude",
                 fg="#6c7086", bg="#181825", font=("Courier", 7)).pack(anchor=tk.W, padx=12)

        # ── Run buttons
        btn_frame = tk.Frame(inner, bg="#181825")
        btn_frame.pack(fill=tk.X, padx=12, pady=12)
        self.btn_run = tk.Button(btn_frame, text="▶  Run Optimizer",
                                  command=self._start_run,
                                  bg="#cba6f7", fg="#1e1e2e",
                                  font=("Courier", 10, "bold"),
                                  relief=tk.FLAT, padx=12, pady=6, cursor="hand2")
        self.btn_run.pack(side=tk.LEFT, fill=tk.X, expand=True)
        self.btn_cancel = tk.Button(btn_frame, text="■ Stop",
                                     command=self._cancel_run,
                                     bg="#f38ba8", fg="#1e1e2e",
                                     font=("Courier", 9), relief=tk.FLAT,
                                     padx=8, pady=6, state=tk.DISABLED)
        self.btn_cancel.pack(side=tk.LEFT, padx=(6,0))

        self.prog_var = tk.DoubleVar(value=0)
        self.progressbar = ttk.Progressbar(inner, variable=self.prog_var,
                                            maximum=100, length=280)
        self.progressbar.pack(padx=12, pady=4)

        self.lbl_prog = tk.Label(inner, text="", fg="#6c7086", bg="#181825",
                                  font=("Courier", 8))
        self.lbl_prog.pack(anchor=tk.W, padx=12)

    def _build_right(self, parent):
        # Results label
        self.lbl_res = tk.Label(parent, text="Results will appear here.",
                                 fg="#6c7086", bg="#1e1e2e", font=("Courier", 10))
        self.lbl_res.pack(anchor=tk.W, padx=16, pady=(10,4))

        # Export button
        self.btn_export = tk.Button(parent, text="💾 Export to Excel",
                                     command=self._export_results,
                                     bg="#313244", fg="#cdd6f4",
                                     font=("Courier", 9), relief=tk.FLAT,
                                     padx=8, pady=4)
        self.btn_export.pack(anchor=tk.E, padx=16)

        # Tree
        tree_frame = tk.Frame(parent, bg="#1e1e2e")
        tree_frame.pack(fill=tk.BOTH, expand=True, padx=8, pady=4)

        columns = ("rank","components","RA","RED","delta_P","green","visc","flag")
        self.tree = ttk.Treeview(tree_frame, columns=columns, show="headings",
                                  selectmode="browse")
        hdrs = {
            "rank":       ("#",    40),
            "components": ("Blend Composition",   420),
            "RA":         ("RA (MPa½)", 80),
            "RED":        ("RED",   60),
            "delta_P":    ("ΔP",    55),
            "green":      ("Green", 55),
            "visc":       ("Visc (mPa·s)", 90),
            "flag":       ("Note",  80),
        }
        for col, (hdr, w) in hdrs.items():
            self.tree.heading(col, text=hdr,
                              command=lambda c=col: self._sort_by_col(c))
            self.tree.column(col, width=w, anchor=tk.CENTER)
        self.tree.column("components", anchor=tk.W)

        sb_r = tk.Scrollbar(tree_frame, orient=tk.VERTICAL,  command=self.tree.yview)
        sb_h = tk.Scrollbar(tree_frame, orient=tk.HORIZONTAL, command=self.tree.xview)
        self.tree.configure(yscrollcommand=sb_r.set, xscrollcommand=sb_h.set)
        sb_r.pack(side=tk.RIGHT, fill=tk.Y)
        sb_h.pack(side=tk.BOTTOM, fill=tk.X)
        self.tree.pack(fill=tk.BOTH, expand=True)
        self.tree.bind("<<TreeviewSelect>>", self._on_select)

        # Tag colours
        self.tree.tag_configure("good",    background="#1e3a2e", foreground="#a6e3a1")
        self.tree.tag_configure("ok",      background="#2e2e1e", foreground="#f9e2af")
        self.tree.tag_configure("border",  background="#3a1e1e", foreground="#f38ba8")
        self.tree.tag_configure("oddrow",  background="#181825", foreground="#cdd6f4")
        self.tree.tag_configure("evenrow", background="#1e1e2e", foreground="#cdd6f4")

        # Detail panel
        self.detail_frame = tk.Frame(parent, bg="#11111b", height=160)
        self.detail_frame.pack(fill=tk.X, padx=8, pady=(0,8))
        self.detail_text = tk.Text(self.detail_frame, height=9, wrap=tk.WORD,
                                    bg="#11111b", fg="#cdd6f4",
                                    font=("Courier", 9), relief=tk.FLAT,
                                    padx=12, pady=8, state=tk.DISABLED)
        self.detail_text.pack(fill=tk.BOTH, expand=True)

    # ── Callbacks ─────────────────────────────────────────────────────────────
    def _on_mode_change(self):
        poly = self.mode_var.get() == "polymer"
        state = tk.DISABLED if poly else tk.NORMAL
        for e in [self.e_dD, self.e_dP, self.e_dH, self.e_R0]:
            e.config(state=state)
        self.cb_polymer.config(state="readonly" if poly else tk.DISABLED)
        if poly:
            self._on_polymer_select()

    def _on_polymer_select(self, *_):
        name = self.cb_polymer.get()
        if name in self.polymers:
            p = self.polymers[name]
            self.v_dD.set(str(p["dD"]))
            self.v_dP.set(str(p["dP"]))
            self.v_dH.set(str(p["dH"]))
            self.v_R0.set(str(p["R0"]))
            self.lbl_notes.config(text=f"Source: {p.get('notes','')}")

    def _filter_excl(self, *_):
        q = self.excl_filter.get().lower()
        self.lb_excl.delete(0, tk.END)
        for s in sorted(sv["name"] for sv in self.solvents):
            if q in s.lower():
                self.lb_excl.insert(tk.END, s)

    def _browse_db(self):
        p = filedialog.askopenfilename(
            title="Select hsp_database.xlsx",
            filetypes=[("Excel files", "*.xlsx")])
        if p:
            self._load_db(p)

    def _get_params(self):
        excluded = [self.lb_excl.get(i)
                    for i in self.lb_excl.curselection()]
        return {
            "dD":              float(self.v_dD.get()),
            "dP":              float(self.v_dP.get()),
            "dH":              float(self.v_dH.get()),
            "R0":              float(self.v_R0.get()),
            "n_components":    self.v_ncomp.get(),
            "temperature":     float(self.v_temp.get()),
            "max_delta_p":     float(self.v_maxdp.get()),
            "max_nfpa":        int(self.v_maxnfpa.get()),
            "max_ghs":         int(self.v_maxghs.get()),
            "max_results":     int(self.v_maxres.get()),
            "excluded_solvents": excluded,
        }

    # ── Run logic ─────────────────────────────────────────────────────────────
    def _start_run(self):
        if not self.solvents:
            messagebox.showwarning("No data", "Load the database first.")
            return
        try:
            params = self._get_params()
        except ValueError as e:
            messagebox.showerror("Invalid input", str(e))
            return

        self._cancel[0] = False
        self.btn_run.config(state=tk.DISABLED)
        self.btn_cancel.config(state=tk.NORMAL)
        self.prog_var.set(0)
        self.lbl_prog.config(text="Starting…")
        self.results = []
        self._clear_tree()
        self.lbl_res.config(text="⏳  Computing…")

        def worker():
            try:
                res = find_solvents(
                    params, self.solvents, self.immiscible,
                    progress_cb=self._on_progress,
                    cancel_flag=self._cancel
                )
                self.root.after(0, self._on_done, res)
            except Exception as e:
                self.root.after(0, lambda: messagebox.showerror("Solver error", str(e)))
                self.root.after(0, self._reset_buttons)

        self._worker = threading.Thread(target=worker, daemon=True)
        self._worker.start()

    def _cancel_run(self):
        self._cancel[0] = True
        self._status("Cancelling…")

    def _reset_buttons(self):
        self.btn_run.config(state=tk.NORMAL)
        self.btn_cancel.config(state=tk.DISABLED)

    def _on_progress(self, checked, total, found):
        pct = min(100.0, checked / max(1, total) * 100)
        self.root.after(0, lambda: self.prog_var.set(pct))
        self.root.after(0, lambda: self.lbl_prog.config(
            text=f"{checked:,}/{total:,} checked · {found} found"))

    def _on_done(self, results):
        self.results = results
        self._reset_buttons()
        self.prog_var.set(100)
        self.lbl_res.config(
            text=f"{'■' if self._cancel[0] else '✔'}  "
                 f"{len(results)} blends found")
        self._populate_tree()
        if results:
            self._status(f"Done. {len(results)} blends found.")
        else:
            self._status("No blends found — try relaxing filters.")

    def _clear_tree(self):
        for item in self.tree.get_children():
            self.tree.delete(item)

    def _populate_tree(self):
        self._clear_tree()
        key = self.v_sort.get()
        sorted_r = sorted(self.results, key=lambda r: (r[key], r["RA"]))
        for i, r in enumerate(sorted_r, 1):
            comp_str = "  +  ".join(
                f"{c['name']} ({c['vol_pct']}%)" for c in r["components"])
            red = r["RED"]
            tag = "good" if red and red < 0.5 else ("ok" if red and red < 0.8 else "border")
            flag = "⚠ borderline" if red and red > 0.7 else ("✓ good" if red and red < 0.5 else "")
            self.tree.insert("", tk.END, iid=str(i-1), tags=(tag,), values=(
                i,
                comp_str,
                r["RA"],
                r["RED"] if r["RED"] is not None else "—",
                r["delta_P"],
                r["green_score"],
                r["viscosity"] if r["viscosity"] is not None else "—",
                flag,
            ))

    def _resort(self):
        if self.results:
            self._populate_tree()

    def _sort_by_col(self, col):
        self.v_sort.set(col if col in ("RA","delta_P","green_score") else "delta_P")
        self._resort()

    def _on_select(self, _event=None):
        sel = self.tree.selection()
        if not sel:
            return
        idx = int(sel[0])
        if idx >= len(self.results):
            return

        key = self.v_sort.get()
        sorted_r = sorted(self.results, key=lambda r: (r[key], r["RA"]))
        r = sorted_r[idx]

        lines = []
        lines.append("━" * 70)
        lines.append(f"  BLEND #{idx+1}  —  RA = {r['RA']}  RED = {r['RED']}  "
                     f"ΔP = {r['delta_P']}  Green = {r['green_score']}")
        if r["viscosity"]:
            lines.append(f"  Estimated blend viscosity: {r['viscosity']} mPa·s")
        lines.append("")
        lines.append("  COMPOSITION:")
        for c in r["components"]:
            nfpa_s = f"NFPA:{c['nfpa']}"
            ghs_s  = ["Safe","Irritant","Harmful","Toxic"][c["ghs"]]
            bp_s   = f"bp {c['bp']}°C" if c["bp"] else "bp N/A"
            lines.append(f"    {c['name']:<32}  {c['vol_pct']:>6}%   "
                         f"{nfpa_s}  {ghs_s:<8}  {bp_s}   CAS {c['cas']}")
        lines.append("")
        red = r["RED"]
        if red:
            if red < 0.5:
                interp = "✓ Excellent match — very high probability of dissolution"
            elif red < 0.8:
                interp = "~ Good match — likely to dissolve; verify experimentally"
            else:
                interp = "⚠ Borderline — low confidence; experimental check recommended"
            lines.append(f"  Interpretation: {interp}")
        dp = r["delta_P"]
        if dp < 2:
            lines.append("  Miscibility: ✓ Low ΔP — good mutual solubility expected")
        elif dp < 5:
            lines.append("  Miscibility: ~ Moderate ΔP — verify miscibility")
        else:
            lines.append("  Miscibility: ⚠ High ΔP — immiscibility risk, check before use")
        lines.append("━" * 70)

        self.detail_text.config(state=tk.NORMAL)
        self.detail_text.delete("1.0", tk.END)
        self.detail_text.insert(tk.END, "\n".join(lines))
        self.detail_text.config(state=tk.DISABLED)

    # ── Export ────────────────────────────────────────────────────────────────
    def _export_results(self):
        if not self.results:
            messagebox.showinfo("No results", "Run the optimizer first.")
            return
        path = filedialog.asksaveasfilename(
            defaultextension=".xlsx",
            filetypes=[("Excel", "*.xlsx")],
            initialfile="hsp_results.xlsx")
        if not path:
            return

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Results"
        hdr_fill = openpyxl.styles.PatternFill("solid", start_color="1F3864")
        hdr_font = openpyxl.styles.Font(bold=True, color="FFFFFF")
        headers = ["#","RA (MPa½)","RED","ΔP","Green Score","Viscosity (mPa·s)",
                   "Component 1","Vol% 1","Component 2","Vol% 2",
                   "Component 3","Vol% 3","Component 4","Vol% 4"]
        ws.append(headers)
        for cell in ws[1]:
            cell.font = hdr_font
            cell.fill = hdr_fill

        key = self.v_sort.get()
        for i, r in enumerate(sorted(self.results, key=lambda x: (x[key], x["RA"])), 1):
            row = [i, r["RA"], r["RED"], r["delta_P"], r["green_score"],
                   r["viscosity"] or ""]
            for c in r["components"]:
                row += [c["name"], c["vol_pct"]]
            ws.append(row)

        for col in ws.columns:
            ws.column_dimensions[col[0].column_letter].width = max(
                len(str(cell.value or "")) for cell in col) + 4

        wb.save(path)
        self._status(f"Results saved: {path}")
        messagebox.showinfo("Saved", f"Results exported to:\n{path}")

    # ── Helpers ───────────────────────────────────────────────────────────────
    def _status(self, msg):
        self.status_var.set(msg)

# ═════════════════════════════════════════════════════════════════════════════
# Entry point
# ═════════════════════════════════════════════════════════════════════════════

def main():
    if USE_BOOTSTRAP:
        root = ttk.Window(themename="darkly")
    else:
        root = tk.Tk()
        root.configure(bg="#1e1e2e")

    app = HSPApp(root)
    root.mainloop()

if __name__ == "__main__":
    main()
