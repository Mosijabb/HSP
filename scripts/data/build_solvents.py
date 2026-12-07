"""Build src/data/solvents.json from the draft list, cross-checked against public tables.

Usage
-----
    python3 scripts/data/build_solvents.py <cache-dir>

<cache-dir> must contain the reference tables downloaded beforehand (they are NOT
redistributed in this repository):

  accudyne.html  https://www.accudynetest.com/solubility_table.html
                 (HSP column: Hansen, *HSP: A User's Handbook*, 2nd ed., 2007)
  abbott.xlsx    https://www.hansen-solubility.com/contents/HSP_Calculations.xlsx
                 (S. Abbott 2013, HSPiP values; needs openpyxl)
  stenutz.html   https://www.stenutz.eu/chem/solv24.php  ((cal/cm3)^0.5, converted x2.0455)

The PA11 table (Jabbari et al. 2019, Table 1) is read from src/core/__fixtures__.

Policy (docs/DATA.md):
  A  If Accu Dyne (Hansen 2007) lists the CAS: use its dD/dP/dH and molar volume.
  A  Else if the drafted value agrees (within 0.1 per component) with the PA11 table,
     Abbott 2013 or Stenutz: keep it, record which sources agree.
  A  Else if the PA11 table lists it (conflict): use the PA11 value.
  -  Else if any source lists it but none agree: OMIT (uncertain).
  B  Else (no independent source has it): keep, crossChecked = false.
"""
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).parent))
from solvents_draft import S as DRAFT  # noqa: E402

TOL = 0.1


def parse_rows(text):
    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", text, flags=re.S | re.I)
    out = []
    for r in rows:
        cells = [html.unescape(re.sub(r"<[^>]+>", "", c)).strip()
                 for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", r, flags=re.S | re.I)]
        if cells:
            out.append(cells)
    return out


def load_accudyne(path):
    acc = {}
    for c in parse_rows(path.read_text(encoding="utf-8", errors="replace")):
        if len(c) >= 12 and re.match(r"\d+-\d\d-\d$", c[2]):
            try:
                acc[c[2]] = dict(name=c[0], hsp=(float(c[8]), float(c[9]), float(c[10])), mv=float(c[11]))
            except ValueError:
                pass
    return acc


def norm(n):
    return re.sub(r"[^a-z0-9]", "", n.lower())


def load_abbott(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    out = {}
    for ws in wb.worksheets:
        for r in ws.iter_rows(values_only=True):
            if (len(r) > 4 and isinstance(r[0], str) and all(isinstance(v, (int, float)) for v in r[1:5])
                    and r[0] not in ("MAX", "MIN", "Delta", "Target", "Blend", "Test Value")):
                out.setdefault(norm(r[0]), dict(name=r[0], hsp=(float(r[1]), float(r[2]), float(r[3])), mv=float(r[4])))
    return out


def load_stenutz(path):
    out = {}
    for c in parse_rows(path.read_text(encoding="utf-8", errors="replace")):
        if len(c) == 4:
            try:
                out[c[0].lower()] = tuple(round(float(v) * 2.0455, 2) for v in c[1:])
            except ValueError:
                pass
    return out


ABBOTT_ALIAS = {
    "1-Pentanol": "namylalcohol", "n-Amyl acetate": "namylacetate", "tert-Butanol": "tbutylalcohol",
    "tert-Butyl acetate": "tbutylacetate", "Isoamyl alcohol": "isopentylalcohol", "Isoamyl acetate": "isopentylacetate",
    "Diisopropyl ether": "isopropylether", "Methyl ethyl ketone": "methylethylketonemek",
    "Methyl isobutyl ketone": "methylisobutylketonemibk", "Methyl isoamyl ketone": "methylisoamylketone",
    "2-Pentanone": "methylpropylketone", "4-Methyl-2-pentanol": "methylisobutylcarbinol",
    "Dimethyl sulfoxide": "dimethylsulfoxidedmso", "N-Methyl-2-pyrrolidone": "nmethyl2pyrrolidonenmp",
    "N,N-Dimethylformamide": "nndimethylformamidedmf", "N,N-Dimethylacetamide": "nndimethylacetamide",
    "Dichloromethane": "methylenechloride", "Tetrahydrofuran": "tetrahydrofuranthf",
    "gamma-Butyrolactone": "gammabutyrolactonegbl", "Sulfolane": "sulfolanetetramethylenesulfone",
    "n-Hexane": "hexane", "n-Heptane": "heptane", "Xylene (mixed isomers)": "xylene",
    "2-Methoxyethanol": "ethyleneglycolmonomethylether", "2-Butoxyethanol": "ethyleneglycolmonobutylether",
    "Diethylene glycol monomethyl ether": "methylcarbitol", "1-Methoxy-2-propanol (PGME)": "propyleneglycolmonomethylether",
    "1-Methoxy-2-propyl acetate (PGMEA)": "propyleneglycolmonomethyletheracetate",
    "Propylene glycol n-butyl ether": "propyleneglycolmonobutylether", "2-Butoxyethyl acetate": "butylglycolacetate",
    "Diethylene glycol monobutyl ether": "diethyleneglycolmonobutylether",
}
STENUTZ_ALIAS = {
    "Isobutanol": ["2-methyl-1-propanol", "isobutanol"], "tert-Butanol": ["2-methyl-2-propanol", "tert-butanol"],
    "Isoamyl alcohol": ["3-methyl-1-butanol"], "Methyl ethyl ketone": ["2-butanone", "methyl ethyl ketone"],
    "Methyl isobutyl ketone": ["4-methyl-2-pentanone"], "Diethyl ketone": ["3-pentanone"],
    "Methyl isoamyl ketone": ["5-methyl-2-hexanone"], "Diisobutyl ketone": ["2,6-dimethyl-4-heptanone"],
    "1-Methoxy-2-propanol (PGME)": ["1-methoxy-2-propanol"], "Dimethoxymethane (methylal)": ["dimethoxymethane"],
    "N,N-Dimethylformamide": ["dimethylformamide", "n,n-dimethylformamide"],
    "N,N-Dimethylacetamide": ["dimethylacetamide", "n,n-dimethylacetamide"],
    "N-Methyl-2-pyrrolidone": ["n-methyl-2-pyrrolidone", "1-methyl-2-pyrrolidinone"],
    "1-Chlorobutane": ["1-chlorobutane"], "Cyclohexyl chloride": ["chlorocyclohexane"],
    "1,1,2-Trichlorotrifluoroethane (CFC-113)": ["1,1,2-trichlorotrifluoroethane"],
    "Diethylene glycol monomethyl ether": ["2-(2-methoxyethoxy)ethanol"],
    "Diethylene glycol monoethyl ether": ["2-(2-ethoxyethoxy)ethanol"],
    "Diethylene glycol monobutyl ether": ["2-(2-butoxyethoxy)ethanol"],
    "Isooctane": ["2,2,4-trimethylpentane"], "Decalin": ["decahydronaphthalene"],
    "Tetralin": ["1,2,3,4-tetrahydronaphthalene"], "Mesitylene": ["1,3,5-trimethylbenzene"],
    "Hexylene glycol": ["2-methyl-2,4-pentanediol"], "Methyl tert-butyl ether": ["methyl tert-butyl ether"],
    "n-Hexane": ["hexane"], "n-Heptane": ["heptane"], "n-Pentane": ["pentane"], "n-Octane": ["octane"],
    "n-Decane": ["decane"], "n-Dodecane": ["dodecane"], "n-Butyl acetate": ["butyl acetate"],
    "n-Propyl acetate": ["propyl acetate"], "n-Amyl acetate": ["pentyl acetate"],
    "Isoamyl acetate": ["isopentyl acetate"], "Xylene (mixed isomers)": ["xylene"],
}

FLAG_NOTES = {
    "flammable": "Flam. Liq. 1/2 (flash point < 23 °C)",
}


def slug(name):
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", name.lower())).strip("-")


def close(a, b):
    return all(abs(x - y) <= TOL + 1e-9 for x, y in zip(a, b))


def main(cache):
    acc = load_accudyne(cache / "accudyne.html")
    ab = load_abbott(cache / "abbott.xlsx")
    st = load_stenutz(cache / "stenutz.html")
    pa11 = json.loads((ROOT / "src/core/__fixtures__/pa11-jabbari-2019.json").read_text())["table1"]
    pa = {v["cas"].replace(",", ""): tuple(v["hsp"]) for v in pa11.values()}
    out, omitted, stats = [], [], {"A": 0, "B": 0, "omitted": 0, "accudyne": 0, "corrected": 0}
    for (name, cas, dD, dP, dH, mv, bp, cls, flags) in DRAFT:
        mine = (dD, dP, dH)
        refs = {}
        if cas in acc:
            refs["Accu Dyne (Hansen 2007)"] = acc[cas]["hsp"]
        if cas in pa:
            refs["Jabbari et al. 2019, Table 1"] = pa[cas]
        b = ab.get(ABBOTT_ALIAS.get(name, norm(name)))
        if b:
            refs["Abbott 2013 (HSPiP)"] = b["hsp"]
        for k in STENUTZ_ALIAS.get(name, []) + [name.lower()]:
            if k in st:
                refs["Stenutz"] = st[k]
                break
        notes = []
        if "Accu Dyne (Hansen 2007)" in refs:
            hsp = refs["Accu Dyne (Hansen 2007)"]
            mv = acc[cas]["mv"]
            stats["accudyne"] += 1
            if hsp != mine:
                stats["corrected"] += 1
            source = "Hansen (2007), Table A.1, as tabulated by Accu Dyne Test"
            tier = "A"
        elif any(close(v, mine) for v in refs.values()):
            hsp, tier = mine, "A"
            source = "Hansen (2007), Table A.1 (recalled), confirmed by the sources listed in crossCheck"
        elif "Jabbari et al. 2019, Table 1" in refs:
            hsp, tier = refs["Jabbari et al. 2019, Table 1"], "A"
            source = "Jabbari et al. (2019), Table 1 (compiled from ASTM STP1133, Hansen, Mark, Barton)"
            notes.append(f"Recalled Hansen value {mine} conflicts; PA11 paper value used.")
        elif refs:
            omitted.append((name, cas, mine, refs))
            stats["omitted"] += 1
            continue
        else:
            hsp, tier = mine, "B"
            source = "Hansen (2007), Table A.1 (recalled; not independently cross-checked)"
        agree = sorted(k for k, v in refs.items() if close(v, hsp))
        for k, v in refs.items():
            if not close(v, hsp):
                notes.append(f"{k} lists ({v[0]:g}, {v[1]:g}, {v[2]:g}).")
        stats[tier] += 1
        rec = {
            "id": slug(name), "name": name, "cas": cas,
            "dD": hsp[0], "dP": hsp[1], "dH": hsp[2],
            "molarVolume": mv,
        }
        if bp is not None:
            rec["boilingPoint"] = bp
        rec.update({"class": cls, "flags": flags, "source": source,
                    "crossChecked": tier == "A", "crossCheck": agree})
        if notes:
            rec["notes"] = " ".join(notes)
        out.append(rec)
    out.sort(key=lambda r: r["name"].lower())
    doc = {
        "_NOTICE": ("VALUES MUST BE VERIFIED BY THE USER AGAINST THE PRIMARY SOURCE BEFORE PUBLICATION USE. "
                    "HSP values are Hansen (2007) handbook values where available (see 'source' and 'crossCheck' "
                    "per record; crossChecked=false means a single, unconfirmed source). Hazard flags are indicative "
                    "only (CLP harmonised classification / REACH lists as of the build date) — always consult the "
                    "current ECHA C&L Inventory and the supplier SDS."),
        "version": "1.0.0",
        "units": {"dD": "MPa^0.5", "dP": "MPa^0.5", "dH": "MPa^0.5", "molarVolume": "cm3/mol", "boilingPoint": "degC"},
        "references": {
            "Hansen 2007": "Hansen, C. M. (2007). Hansen Solubility Parameters: A User's Handbook, 2nd ed. CRC Press, Boca Raton. Appendix A, Table A.1.",
            "Accu Dyne": "Accu Dyne Test, 'Surface Tension, Hansen Solubility Parameters, Molar Volume, Enthalpy of Evaporation, and Molecular Weight of Selected Liquids', https://www.accudynetest.com/solubility_table.html (HSP from Hansen 2007).",
            "Abbott 2013": "Abbott, S. (2013). HSP_Calculations.xlsx, https://www.hansen-solubility.com (HSPiP values; some differ from Hansen 2007).",
            "Stenutz": "Stenutz, R. Hansen solubility parameters, https://www.stenutz.eu/chem/solv24.php (converted from (cal/cm3)^0.5).",
            "Jabbari 2019": "Jabbari, M. et al. (2019). Finding Solvent for Polyamide 11 Using a Computer Software. Z. Phys. Chem. doi:10.1515/zpch-2018-1299, Table 1.",
        },
        "flagDefinitions": {
            "flammable": "CLP Flam. Liq. 1 or 2 (flash point < 23 °C)",
            "cmr-1a-1b": "CLP Carc., Muta. or Repr. category 1A/1B",
            "reach-svhc": "On the REACH Candidate List of Substances of Very High Concern",
            "reach-annex-xvii": "Subject to a REACH Annex XVII restriction entry (scope varies by use)",
            "acute-tox-1-3": "CLP Acute Tox. category 1–3 (any route)",
            "ozone-depleting": "Controlled under the Montreal Protocol",
            "solid-25c": "Melting point at or above ~25 °C (solid or near-solid at room temperature)",
            "peroxide-former": "Forms explosive peroxides on storage",
        },
        "stats": stats,
        "solvents": out,
    }
    (ROOT / "src/data/solvents.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(stats))
    print("omitted (conflicting sources, no agreement):")
    for name, cas, mine, refs in omitted:
        print(f"  {name} {cas} mine={mine} " + "; ".join(f"{k}={v}" for k, v in refs.items()))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
