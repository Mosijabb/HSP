"""
Build hsp_database.xlsx — the data file used by hsp_app.py
Run once to generate; edit freely afterwards in Excel.
Sources:
  Hansen CM (2007) Hansen Solubility Parameters: A User's Handbook, 2nd ed.
  Barton AFM (1991) CRC Handbook of Solubility Parameters
  Mark J (2007) Physical Properties of Polymers Handbook
  SolvPred v2.0 database (Fang et al.)
  PubChem physical properties
  ECHA GHS classifications
"""

import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

# ── DATA ────────────────────────────────────────────────────────────────────
# Solvents: name, CAS, dD, dP, dH, NFPA_health, bp_C, viscosity_mPas,
#           evap_rate (n-BuAc=1), GHS_hazard(0-3), MW, MV(mL/mol), notes
SOLVENTS = [
    # Alcohols
    ("Methanol",              "67-56-1",  15.1,12.3,22.3, 1, 65,  0.6,  2.10, 1, 32.0,  40.7,  "Primary alcohol; common cosolvent"),
    ("Ethanol",               "64-17-5",  15.8, 8.8,19.4, 0, 78,  1.2,  1.00, 0, 46.1,  58.7,  "Green solvent; widely available"),
    ("1-Propanol",            "71-23-8",  16.0, 6.8,17.4, 1, 97,  1.9,  0.43, 1, 60.1,  75.2,  ""),
    ("2-Propanol (IPA)",      "67-63-0",  15.8, 6.1,16.4, 0, 82,  2.4,  1.70, 0, 60.1,  76.9,  "Green; pharmaceutical grade common"),
    ("1-Butanol",             "71-36-3",  16.0, 5.7,15.8, 1,118,  2.6,  0.45, 1, 74.1,  91.5,  ""),
    ("2-Butanol",             "78-92-2",  15.8, 5.7,14.5, 1,100,  3.7,  0.70, 1, 74.1,  92.0,  ""),
    ("Isobutanol",            "78-83-1",  15.1, 5.7,16.0, 1,108,  3.3,  0.50, 1, 74.1,  92.8,  ""),
    ("tert-Butanol",          "75-65-0",  15.2, 5.1,14.7, 1, 83,  5.1,  0.60, 1, 74.1,  94.9,  ""),
    ("1-Pentanol",            "71-41-0",  15.9, 4.5,13.9, 1,138,  3.6,  0.19, 1, 88.1, 108.6,  ""),
    ("1-Hexanol",             "111-27-3", 15.9, 3.9,12.5, 1,158,  4.6,  0.06, 1,102.2, 125.2,  ""),
    ("1-Octanol",             "111-87-5", 17.0, 3.3,11.9, 1,195,  7.3,  0.01, 1,130.2, 157.7,  ""),
    ("1-Decanol",             "112-30-1", 17.6, 2.7,10.0, 1,229, 11.0,  0.00, 1,158.3, 191.8,  ""),
    ("Cyclohexanol",          "108-93-0", 17.4, 4.1,13.5, 1,161, 57.5,  0.02, 1,100.2, 106.0,  "Excellent PA cosolvent"),
    ("Benzyl alcohol",        "100-51-6", 18.4, 6.3,13.7, 1,205,  5.8,  0.01, 1,108.1, 103.8,  "Good PA/epoxy solvent"),
    ("2-Phenoxyethanol",      "122-99-6", 17.8, 5.7,14.3, 2,245, 22.0,  0.01, 2,138.2, 122.5,  ""),
    ("Furfuryl alcohol",      "98-00-0",  17.4, 7.6,15.1, 2,171,  4.6,  0.04, 2, 98.1,  86.5,  ""),
    ("Diacetone alcohol",     "123-42-2", 15.8, 8.2,10.8, 1,166,  2.9,  0.13, 1,116.2, 124.2,  ""),
    ("2-Ethyl-1-hexanol",     "104-76-7", 15.9, 3.3,11.8, 1,183,  6.2,  0.01, 1,130.2, 156.6,  ""),
    ("4-Methyl-2-pentanol",   "108-11-2", 15.4, 3.3,12.3, 1,132,  4.7,  0.22, 1,102.2, 127.2,  ""),
    ("Isoamyl alcohol",       "123-51-3", 15.8, 5.0,13.3, 1,131,  3.7,  0.19, 1, 88.1, 109.2,  ""),
    # Acids
    ("Formic acid",           "64-18-6",  14.3,11.9,16.6, 3,101,  1.8,  0.50, 2, 46.0,  37.8,  "Strong solvent; corrosive"),
    ("Acetic acid",           "64-19-7",  14.5, 8.0,13.5, 2,118,  1.1,  0.97, 2, 60.1,  57.6,  ""),
    ("Propionic acid",        "79-09-4",  14.7, 5.3,12.4, 2,141,  1.1,  0.35, 2, 74.1,  74.9,  ""),
    ("Butyric acid",          "107-92-6", 14.9, 4.1,10.6, 0,164,  1.6,  0.06, 1, 88.1,  92.5,  "PA cosolvent; low toxicity"),
    ("Lactic acid",           "50-21-5",  16.0, 8.3,25.0, 1,122, 40.0,  0.04, 1, 90.1,  73.1,  "Bio-based; green"),
    ("Benzoic acid",          "65-85-0",  21.0, 7.0, 9.8, 2,249,  None, 0.00, 2,122.1, 100.2,  "Solid at RT; mp 122°C"),
    ("Methyl salicylate",     "119-36-8", 18.1, 8.0,13.9, 2,223,  2.5,  0.01, 2,152.2, 128.6,  ""),
    # Ketones
    ("Acetone",               "67-64-1",  15.5,10.4, 7.0, 1, 56,  0.3,  6.30, 1, 58.1,  74.0,  "Very common; high evap"),
    ("Methyl ethyl ketone",   "78-93-3",  16.0, 9.0, 5.1, 1, 80,  0.4,  3.80, 1, 72.1,  90.1,  "MEK; fast evaporating"),
    ("Methyl isobutyl ketone","108-10-1", 15.3, 6.1, 4.1, 2,117,  0.6,  1.60, 2,100.2, 125.8,  "MIBK"),
    ("Methyl isoamyl ketone", "110-12-3", 15.3, 6.1, 4.1, 2,144,  0.9,  0.22, 2,114.2, 142.8,  ""),
    ("Methyl butyl ketone",   "591-78-6", 15.3, 6.1, 4.1, 2,127,  0.7,  0.44, 2,100.2, 123.6,  ""),
    ("Cyclohexanone",         "108-94-1", 17.8, 6.3, 5.1, 1,156,  2.2,  0.15, 1, 98.1, 104.0,  "Excellent PA/polymer solvent"),
    ("Diacetone alcohol",     "123-42-2", 15.8, 8.2,10.8, 1,166,  2.9,  0.13, 1,116.2, 124.2,  ""),
    ("Isophorone",            "78-59-1",  16.6, 8.2, 7.4, 2,215,  2.6,  0.01, 2,138.2, 150.5,  ""),
    ("gamma-Butyrolactone",   "96-48-0",  19.0,16.6, 7.4, 1,204,  1.7,  0.03, 1, 86.1,  76.8,  "GBL; strong polar solvent"),
    # Esters
    ("Methyl acetate",        "79-20-9",  15.5, 7.2, 7.6, 1, 57,  0.4,  5.50, 1, 74.1,  79.7,  "Fast evaporating"),
    ("Ethyl acetate",         "141-78-6", 15.8, 5.3, 7.2, 1, 77,  0.5,  5.50, 1, 88.1, 98.5,   "Very common; low toxicity"),
    ("n-Propyl acetate",      "109-60-4", 15.3, 4.3, 7.6, 1,102,  0.6,  2.30, 1,102.1, 115.7,  ""),
    ("n-Butyl acetate",       "123-86-4", 15.8, 3.7, 6.3, 1,126,  0.7,  1.00, 1,116.2, 132.5,  "Reference evap rate=1"),
    ("Isoamyl acetate",       "123-92-2", 15.3, 3.1, 7.0, 1,142,  0.8,  0.22, 1,130.2, 148.8,  ""),
    ("sec-Butyl acetate",     "105-46-4", 15.0, 3.7, 7.6, 1,112,  0.7,  0.80, 1,116.2, 133.5,  ""),
    ("2-Ethylhexyl acetate",  "103-09-3", 14.9, 2.9, 7.3, 1,199,  1.7,  0.01, 1,172.3, 200.5,  ""),
    ("Diethyl carbonate",     "105-58-8", 16.6, 3.1, 6.1, 1,127,  0.8,  0.44, 1,118.1, 121.0,  "Green; battery solvent"),
    ("Dimethyl carbonate",    "616-38-6", 15.5, 3.9, 9.7, 1, 90,  0.6,  2.00, 1, 90.1,  84.7,  "Green; low toxicity"),
    ("Propylene carbonate",   "108-32-7", 20.0,18.0, 4.1, 1,241,  2.5,  0.01, 1,102.1,  85.0,  "Polar; battery applications"),
    ("Dibutyl sebacate",      "109-43-3", 14.5, 4.5, 4.9, 0,349, 14.0,  0.00, 0,314.5, 340.0,  "Plasticizer; very low evap"),
    ("Dibutyl phthalate",     "84-74-2",  19.0, 4.3, 9.2, 0,340, 16.0,  0.00, 1,278.3, 266.0,  ""),
    # Ethers & Glycol ethers
    ("Diethyl ether",         "60-29-7",  14.5, 2.9, 5.1, 1, 35,  0.2, 36.0,  1, 74.1,  104.8, "Highly flammable; low bp"),
    ("THF",                   "109-99-9", 16.8, 5.7, 8.0, 1, 66,  0.5,  7.00, 1, 72.1,  81.7,  "Peroxide formation risk"),
    ("1,4-Dioxane",           "123-91-1", 19.0, 1.8, 7.4, 1,101,  1.2,  1.80, 2, 88.1,  85.7,  "IARC 2B carcinogen"),
    ("Anisole",               "100-66-3", 17.8, 4.1, 6.8, 2,154,  1.1,  0.11, 2,108.1, 109.0,  ""),
    ("Dibenzyl ether",        "103-50-4", 17.3, 3.7, 7.3, 1,298, 18.0,  0.00, 1,198.3, 192.7,  ""),
    ("Propylene glycol monomethyl ether","107-98-2",15.6,6.3,11.6,1,120,1.7,0.60,1, 90.1,  93.8,  "PGME; low toxicity"),
    ("Diethylene glycol monobutyl ether","112-34-5",16.0,7.0,10.6,1,231,6.5,0.01,1,162.2,170.6, "Butyl Carbitol"),
    ("Propylene glycol monobutyl ether","5131-66-8",15.3,4.5,9.2,1,170,3.3,0.05,1,132.2,143.9,  ""),
    ("DPGME",                 "34590-94-8",15.5,5.7,11.2,2,190, 3.5,  0.03, 1,148.2, 157.4,  "Dipropylene glycol methyl ether"),
    ("Ethylene glycol monoethyl ether","110-80-5",16.2,9.2,14.3,2,136,2.0,0.30,2, 90.1,  97.8,  "Cellosolve; reproductive toxin"),
    # Chlorinated / halogenated
    ("Dichloromethane",       "75-09-2",  18.2, 6.3, 6.1, 2, 40,  0.4, 20.0,  2, 84.9,  64.5,  "DCM; likely carcinogen"),
    ("Chloroform",            "67-66-3",  17.8, 3.1, 5.7, 2, 61,  0.6, 11.6,  2,119.4,  80.2,  "Suspected carcinogen"),
    ("Carbon tetrachloride",  "56-23-5",  17.8, 0.0, 0.6, 3, 77,  1.0,  8.50, 3,153.8,  97.1,  "Toxic; ozone depleting"),
    ("1,2-Dichloroethane",    "107-06-2", 16.0,13.0, 6.8, 2, 83,  0.8,  3.70, 2, 99.0,  79.4,  "EDC; toxic"),
    ("Bromochloromethane",    "74-97-5",  17.3, 5.7, 3.5, 2, 68,  0.5,  8.00, 2,129.4,  65.0,  ""),
    ("Bromoform",             "75-25-2",  21.4, 4.1, 6.1, 2,149,  1.9,  0.07, 2,252.7,  87.5,  ""),
    ("1-Bromonaphthalene",    "90-11-9",  20.3, 3.1, 4.1, 2,281,  4.9,  0.00, 2,207.1, 139.1,  "High bp; useful for high-T"),
    ("Ethylene dibromide",    "106-93-4", 19.0, 3.5, 8.0, 2,131,  1.7,  0.16, 3,187.9,  87.0,  "EDB; toxic, carcinogen"),
    ("o-Dichlorobenzene",     "95-50-1",  19.2, 6.3, 3.3, 2,180,  1.3,  0.03, 2,147.0, 112.8,  ""),
    ("Chlorobenzene",         "108-90-7", 19.0, 4.3, 2.0, 2,132,  0.8,  0.35, 2,112.6, 102.1,  ""),
    ("Cyclohexyl chloride",   "542-18-7", 17.3, 5.5, 2.0, 2,142,  1.3,  0.20, 2,118.6, 121.0,  ""),
    # Aromatic hydrocarbons
    ("Toluene",               "108-88-3", 18.0, 1.4, 2.0, 2,111,  0.6,  2.00, 2, 92.1, 106.8,  "Common; reproductive toxin"),
    ("Xylene (mixed)",        "1330-20-7",17.6, 1.0, 3.1, 2,138,  0.8,  0.68, 2,106.2, 123.3,  ""),
    ("o-Xylene",              "95-47-6",  17.8, 1.0, 3.1, 2,144,  0.8,  0.66, 2,106.2, 121.2,  ""),
    ("Ethylbenzene",          "100-41-4", 17.8, 0.6, 1.4, 2,136,  0.7,  0.75, 2,106.2, 123.1,  ""),
    ("Naphthalene",           "91-20-3",  19.2, 2.0, 5.9, 2,218,  None, 0.01, 2,128.2, 111.5,  "Solid; mp 80°C"),
    ("Biphenyl",              "92-52-4",  21.4, 1.0, 2.0, 1,255,  None, 0.00, 1,154.2, 155.9,  "Solid; mp 69°C"),
    ("Styrene",               "100-42-5", 18.6, 1.0, 4.1, 2,145,  0.7,  0.42, 2,104.2, 115.6,  ""),
    # Aliphatic hydrocarbons
    ("n-Hexane",              "110-54-3", 14.9, 0.0, 0.0, 1, 69,  0.3,  8.80, 1, 86.2, 131.6,  "Non-polar; low Kb"),
    ("n-Heptane",             "142-82-5", 15.3, 0.0, 0.0, 1, 98,  0.4,  3.00, 1,100.2, 147.5,  ""),
    ("Cyclohexane",           "110-82-7", 16.8, 0.0, 0.2, 1, 81,  1.0,  3.30, 1, 84.2,  108.7, ""),
    ("Mineral spirits",       "64742-47-8",15.8,0.0, 0.0, 2,160,  1.5,  0.10, 2,None,  None,   "Mixture; approx values"),
    # Nitrogen-containing
    ("DMF",                   "68-12-2",  17.4,13.7,11.3, 1,153,  0.9,  0.18, 2, 73.1,  77.0,  "Reproductive toxin; restricted"),
    ("DMAc",                  "127-19-5", 16.8,11.5,10.2, 1,165,  0.9,  0.09, 2, 87.1,  92.4,  "Reproductive toxin"),
    ("N-Methyl-2-pyrrolidone","872-50-4", 18.0,12.3, 7.2, 1,202,  1.7,  0.03, 1, 99.1,  96.5,  "NMP; SVoC; regulated"),
    ("N-Ethyl-2-pyrrolidone", "2687-91-4",17.4,11.3, 8.2, 1,212,  2.0,  0.02, 1,113.2, 113.0,  "NEP; less regulated than NMP"),
    ("N-Formylmorpholine",    "4394-85-8",17.6,15.7, 9.3, 2,242,  5.0,  0.00, 2,115.1,  98.9,  ""),
    ("Acetonitrile",          "75-05-8",  15.3,18.0, 6.1, 2, 82,  0.4,  5.00, 2, 41.1,  52.9,  "High polarity; common in HPLC"),
    ("Aniline",               "62-53-3",  19.4, 5.1,10.2, 3,184,  3.8,  0.01, 3, 93.1,  91.5,  "Toxic; carcinogen suspect"),
    ("Pyridine",              "110-86-1", 19.0, 8.8, 5.9, 2,115,  0.9,  1.50, 2, 79.1,  80.9,  ""),
    ("Morpholine",            "110-91-8", 18.8, 4.9,10.1, 2,128,  2.2,  0.40, 2, 87.1,  87.1,  ""),
    ("n-Butylamine",          "109-73-9", 16.2, 4.5, 8.0, 2, 78,  0.6,  4.00, 2, 73.1,  98.8,  ""),
    # Sulfur-containing
    ("DMSO",                  "67-68-5",  18.4,16.4,10.2, 1,189,  2.0,  0.01, 1, 78.1,  71.3,  "Very polar; skin penetrant"),
    ("Sulfolane",             "126-33-0", 20.3,18.2,11.0, 1,285, 10.3,  0.00, 1,120.2,  95.3,  "High bp polar solvent"),
    # Glycols & polyols
    ("Ethylene glycol",       "107-21-1", 17.0,11.0,26.0, 1,197, 16.9,  0.01, 1, 62.1,  55.8,  ""),
    ("Propylene glycol",      "57-55-6",  16.8, 9.4,23.3, 0,188, 40.4,  0.03, 0, 76.1,  73.6,  "GRAS; food safe"),
    ("1,3-Butanediol",        "107-88-0", 17.0, 9.6,20.6, 0,208, 91.0,  0.01, 0, 90.1,  89.9,  ""),
    ("Diethylene glycol",     "111-46-6", 16.6,12.0,20.7, 1,245, 30.2,  0.00, 1,106.1,  95.3,  ""),
    ("Glycerol",              "56-81-5",  17.4,12.1,29.3, 0,290,1412.0, 0.00, 0, 92.1,  73.3,  "GRAS; very viscous"),
    # Phenols
    ("Phenol",                "108-95-2", 18.0, 5.9,14.9, 3,182,  8.2,  0.02, 3, 94.1,  87.5,  "Toxic; caustic"),
    ("m-Cresol",              "108-39-4", 18.0, 5.1,12.9, 3,202, 13.0,  0.01, 3,108.1, 104.7,  "Toxic"),
    ("o-Cresol",              "95-48-7",  18.1, 5.6,13.0, 3,191,  None, 0.02, 3,108.1, 103.3,  ""),
    ("Resorcinol",            "108-46-3", 18.0, 8.4,21.1, 1,281,  None, 0.00, 2,110.1,  87.5,  "Solid; mp 110°C"),
    # Misc special
    ("Water",                 "7732-18-5",15.5,16.0,42.3, 0,100,  1.0,  0.30, 0, 18.0,  18.1,  "Universal solvent"),
    ("Carbon disulfide",      "75-15-0",  20.5, 0.0, 0.6, 3, 46,  0.4, 18.0,  3, 76.1,  60.0,  "Highly toxic and flammable"),
    ("Acetylacetone",         "123-54-6", 15.9, 9.5, 7.8, 2,140,  0.9,  0.40, 2,100.1, 103.4,  "Chelating solvent"),
    ("Triethyl phosphate",    "78-40-0",  16.7,11.4, 9.2, 1,215,  2.4,  0.01, 1,182.2, 169.5,  "Flame retardant/solvent"),
]

# Polymers: name, dD, dP, dH, R0, notes/source
POLYMERS = [
    ("Polyamide 66 (PA66)",       18.5, 5.1,12.2, 6.5, "Hansen 2007; Jabbari 2018"),
    ("Polyamide 6 (PA6)",         17.4, 6.6,12.4, 7.0, "Hansen 2007"),
    ("Polyamide 11 (PA11)",       17.0, 4.4,10.6, 7.0, "Jabbari 2019"),
    ("Polyamide 12 (PA12)",       17.2, 3.1, 9.8, 6.0, "Hansen 2007"),
    ("Polyamide 46 (PA46)",       18.6, 7.0,14.0, 7.5, "estimated"),
    ("Polyamide 610",             17.8, 4.7,10.8, 7.0, "estimated"),
    ("PVC (unplasticized)",       18.2, 7.5, 8.9, 3.5, "Hansen 2007"),
    ("PVC (plasticized, ~20%)",   18.0, 8.0,10.0, 5.0, "estimated"),
    ("PVDC (Saran)",              19.0, 5.1, 9.1, 4.5, "Hansen 2007"),
    ("PVDF",                      17.0,12.1,10.2, 6.0, "Hansen 2007"),
    ("Polystyrene (PS)",          21.3, 5.8, 4.3, 6.0, "Hansen 2007"),
    ("Polystyrene (high impact)", 19.0, 4.5, 4.0, 8.0, "estimated"),
    ("PMMA",                      18.6,10.5, 7.5, 6.5, "Hansen 2007"),
    ("Polyethylene (HDPE)",       18.0, 0.0, 0.0, 2.0, "Hansen 2007"),
    ("Polyethylene (LDPE)",       16.5, 0.0, 0.0, 3.5, "Hansen 2007"),
    ("Polypropylene (PP)",        17.4, 0.0, 0.0, 2.5, "Hansen 2007"),
    ("Polycarbonate (PC)",        20.0, 9.3, 6.7, 5.0, "Hansen 2007"),
    ("Polyethylene terephthalate (PET)", 19.5, 4.5, 9.5, 7.0, "Hansen 2007"),
    ("Polybutylene terephthalate (PBT)", 18.8, 5.2, 8.9, 7.0, "estimated"),
    ("Cellulose acetate (CA)",    18.6,12.7,11.0, 7.8, "Hansen 2007"),
    ("Cellulose triacetate (CTA)",18.0, 9.1, 9.1, 8.0, "Hansen 2007"),
    ("Cellulose (native)",        26.0, 8.0,26.2,10.2, "Hansen 2007"),
    ("Hydroxypropyl cellulose",   21.5, 5.4,19.5, 9.5, "Hansen 2007"),
    ("HPMC",                      24.3, 9.4,22.2,11.0, "estimated"),
    ("Polyurethane (general)",    18.0, 8.8,10.0, 6.5, "estimated"),
    ("Polyurethane (soft seg.)",  17.5, 6.0,10.0, 9.0, "estimated"),
    ("Epoxy resin (DGEBA)",       20.4,12.0,11.5, 7.0, "Hansen 2007"),
    ("Epoxy (cured)",             20.0, 8.0, 7.0, 6.0, "estimated"),
    ("Natural rubber",            16.6, 1.4, 0.8, 2.5, "Hansen 2007"),
    ("Nitrile rubber (NBR)",      17.4,12.4, 4.0, 4.5, "Hansen 2007"),
    ("Polychloroprene (Neoprene)",17.0, 4.3, 2.8, 4.5, "Hansen 2007"),
    ("Silicone (PDMS)",           14.9, 0.7, 3.5, 4.0, "Hansen 2007"),
    ("Polyacrylonitrile (PAN)",   21.7,14.1, 9.1, 7.0, "Hansen 2007"),
    ("Poly(vinyl acetate) (PVAc)",20.9,11.3, 9.7, 6.5, "Hansen 2007"),
    ("Poly(vinyl alcohol) (PVA)", 26.0, 9.0,29.0,10.0, "Hansen 2007"),
    ("Polyphenylene oxide (PPO)", 18.9, 4.1, 4.7, 3.5, "Hansen 2007"),
    ("Polysulfone (PSU)",         19.6, 8.6, 7.7, 5.0, "Hansen 2007"),
    ("Poly(ether sulfone) (PES)", 19.6, 9.4, 8.2, 5.0, "Hansen 2007"),
    ("Polyimide (PI)",            20.0,12.0,10.0, 6.5, "estimated"),
    ("ABS",                       18.8, 8.0, 4.0, 7.0, "estimated"),
    ("SAN copolymer",             19.0, 9.0, 4.0, 6.5, "estimated"),
    ("PEEK",                      19.6, 3.6, 6.1, 5.0, "Hansen 2007"),
    ("Polyoxymethylene (POM)",    18.3, 6.4, 8.3, 4.5, "Hansen 2007"),
    ("Poly(lactic acid) (PLA)",   18.6,10.0, 9.1, 7.5, "estimated"),
    ("Starch (gelatinized)",      24.5, 7.5,22.0,12.0, "estimated"),
    ("Lignin",                    21.9, 8.3,13.7,13.7, "estimated"),
]

# Known immiscible pairs (name_A, name_B)
IMMISCIBLE = [
    ("Glycerol",       "Toluene"),
    ("Glycerol",       "Xylene (mixed)"),
    ("Glycerol",       "n-Hexane"),
    ("Glycerol",       "Cyclohexane"),
    ("Propylene glycol","Biphenyl"),
    ("Propylene glycol","Naphthalene"),
    ("Ethylene glycol","Toluene"),
    ("Ethylene glycol","Xylene (mixed)"),
    ("Ethylene glycol","n-Hexane"),
    ("Water",          "Toluene"),
    ("Water",          "Xylene (mixed)"),
    ("Water",          "n-Hexane"),
    ("Water",          "Cyclohexane"),
    ("Water",          "Diethyl ether"),
    ("Water",          "Bromoform"),
    ("Water",          "1-Bromonaphthalene"),
    ("Water",          "Chloroform"),
    ("Water",          "Dichloromethane"),
    ("Water",          "Carbon tetrachloride"),
    ("Methanol",       "n-Hexane"),
    ("Methanol",       "Cyclohexane"),
    ("n-Hexane",       "DMF"),
    ("n-Hexane",       "DMSO"),
    ("n-Hexane",       "Acetonitrile"),
]

def build_excel():
    wb = openpyxl.Workbook()

    # ── Styles ──────────────────────────────────────────────────────────────
    hdr_font  = Font(bold=True, color="FFFFFF", size=10)
    hdr_fill  = PatternFill("solid", start_color="1F3864")
    hdr_fill2 = PatternFill("solid", start_color="243F60")
    hdr_fill3 = PatternFill("solid", start_color="145A32")
    thin = Border(
        left=Side(style="thin", color="CCCCCC"),
        right=Side(style="thin", color="CCCCCC"),
        top=Side(style="thin", color="CCCCCC"),
        bottom=Side(style="thin", color="CCCCCC"),
    )
    alt1 = PatternFill("solid", start_color="EEF2FF")
    alt2 = PatternFill("solid", start_color="FFFFFF")
    warn = PatternFill("solid", start_color="FFF3CD")

    def write_header(ws, headers, fill):
        ws.append(headers)
        for cell in ws[1]:
            cell.font = hdr_font
            cell.fill = fill
            cell.alignment = Alignment(horizontal="center", wrap_text=True)
            cell.border = thin

    # ── Sheet 1: Solvents ───────────────────────────────────────────────────
    ws_s = wb.active
    ws_s.title = "Solvents"
    ws_s.freeze_panes = "A2"

    s_headers = [
        "Name","CAS","δD (MPa½)","δP (MPa½)","δH (MPa½)",
        "NFPA Health (0-3)","Bp (°C)","Viscosity (mPa·s)",
        "Evap Rate (nBuAc=1)","GHS Hazard (0-3)","MW (g/mol)","MV (mL/mol)","Notes"
    ]
    write_header(ws_s, s_headers, hdr_fill)

    for i, row in enumerate(SOLVENTS, 2):
        ws_s.append(list(row))
        fill = alt1 if i % 2 == 0 else alt2
        # Highlight toxic solvents
        if row[5] >= 3 or row[9] >= 3:
            fill = warn
        for cell in ws_s[i]:
            cell.fill = fill
            cell.border = thin
            cell.alignment = Alignment(horizontal="center")
        ws_s.cell(i, 1).alignment = Alignment(horizontal="left")
        ws_s.cell(i, 13).alignment = Alignment(horizontal="left")

    col_widths_s = [28,12,9,9,9,12,8,14,14,12,10,12,40]
    for j, w in enumerate(col_widths_s, 1):
        ws_s.column_dimensions[get_column_letter(j)].width = w

    ws_s.row_dimensions[1].height = 35

    # ── Sheet 2: Polymers ───────────────────────────────────────────────────
    ws_p = wb.create_sheet("Polymers")
    ws_p.freeze_panes = "A2"

    p_headers = ["Name","δD (MPa½)","δP (MPa½)","δH (MPa½)","R₀ (MPa½)","Notes / Source"]
    write_header(ws_p, p_headers, hdr_fill2)

    for i, row in enumerate(POLYMERS, 2):
        ws_p.append(list(row))
        fill = alt1 if i % 2 == 0 else alt2
        for cell in ws_p[i]:
            cell.fill = fill
            cell.border = thin
            cell.alignment = Alignment(horizontal="center")
        ws_p.cell(i, 1).alignment = Alignment(horizontal="left")
        ws_p.cell(i, 6).alignment = Alignment(horizontal="left")

    col_widths_p = [38,9,9,9,9,45]
    for j, w in enumerate(col_widths_p, 1):
        ws_p.column_dimensions[get_column_letter(j)].width = w

    ws_p.row_dimensions[1].height = 30

    # ── Sheet 3: Immiscible pairs ───────────────────────────────────────────
    ws_i = wb.create_sheet("Immiscible_Pairs")
    write_header(ws_i, ["Solvent A", "Solvent B", "Note"], hdr_fill3)
    for a, b in IMMISCIBLE:
        ws_i.append([a, b, "Known immiscible — avoid in same blend"])
    ws_i.column_dimensions["A"].width = 35
    ws_i.column_dimensions["B"].width = 35
    ws_i.column_dimensions["C"].width = 45

    # ── Sheet 4: Instructions ───────────────────────────────────────────────
    ws_info = wb.create_sheet("README")
    instructions = [
        ("HSP Solvent Optimizer — Database File", True),
        ("", False),
        ("SOLVENTS sheet — columns:", True),
        ("  Name          Unique solvent name (used as ID by the app)", False),
        ("  CAS           CAS registry number (optional, informational)", False),
        ("  δD, δP, δH    Hansen solubility parameters in MPa½", False),
        ("  NFPA Health   0=minimal, 1=slight, 2=moderate, 3=serious hazard", False),
        ("  Bp            Normal boiling point in °C", False),
        ("  Viscosity     Dynamic viscosity in mPa·s at ~25°C (leave blank if unknown)", False),
        ("  Evap Rate     Relative evaporation rate (n-butyl acetate = 1)", False),
        ("  GHS Hazard    0=not hazardous, 1=irritant, 2=harmful, 3=toxic", False),
        ("  MW            Molecular weight g/mol", False),
        ("  MV            Molar volume mL/mol", False),
        ("  Notes         Free text", False),
        ("", False),
        ("POLYMERS sheet — columns:", True),
        ("  Name          Unique polymer name (used as ID by the app)", False),
        ("  δD, δP, δH    Hansen solubility parameters in MPa½", False),
        ("  R₀            Interaction radius in MPa½ (from literature or experiment)", False),
        ("  Notes         Source / references", False),
        ("", False),
        ("IMMISCIBLE_PAIRS sheet:", True),
        ("  Add known immiscible solvent pairs here.", False),
        ("  The optimizer will skip blends containing these pairs.", False),
        ("", False),
        ("ADDING NEW ENTRIES:", True),
        ("  Just add rows to Solvents or Polymers sheets.", False),
        ("  The app reads all rows automatically on startup.", False),
        ("  HSP values in MPa½ (= 2.0455 × cal½/cm^(3/2) Hildebrand units)", False),
    ]
    for text, bold in instructions:
        ws_info.append([text])
        ws_info.cell(ws_info.max_row, 1).font = Font(bold=bold, size=10 if bold else 9)
    ws_info.column_dimensions["A"].width = 75

    path = "/home/claude/hsp_database.xlsx"
    wb.save(path)
    print(f"Database saved: {path}")
    print(f"  Solvents : {len(SOLVENTS)}")
    print(f"  Polymers : {len(POLYMERS)}")
    print(f"  Immiscible pairs: {len(IMMISCIBLE)}")

if __name__ == "__main__":
    build_excel()
