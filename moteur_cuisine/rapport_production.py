"""Rapport de production : ce que l'atelier a fabriqué sur une période (1 à 12 mois).

Principe
- À chaque export pour l'atelier réussi, une ligne est écrite dans le journal de production
  (projets/_journal/journal_production.json) : date, projet, caissons par type, panneaux
  consommés, surface des pièces, chutes conservées, perte et chants.
- Un projet compte une seule fois : s'il est exporté de nouveau, sa ligne est remplacée
  (date du dernier export).
- Le rapport additionne les lignes de la période choisie et produit un PDF avec graphiques.

Définitions (surfaces des panneaux bruts entiers) :
- matière utilisée  = surface des pièces placées
- chute conservée   = rectangles restants dont le plus petit côté atteint la taille minimale de chute
- perte             = tout le reste (rognage, traits de scie, petites chutes)
- chute totale      = chute conservée + perte
"""
import calendar
import datetime
import json
import math
from pathlib import Path

from .pdf_plans import DocumentPDF, LARGEUR_PAGE, HAUTEUR_PAGE, MARGE, largeur_texte, _rvb, _n

VERSION_JOURNAL = 1
NOMS_TYPES = {"bas": "Caissons bas", "tiroirs": "Caissons à tiroirs", "haut": "Caissons hauts",
              "colonne": "Colonnes"}
COULEURS_TYPES = {"bas": "#2563eb", "tiroirs": "#0f766e", "haut": "#d97706", "colonne": "#7c3aed"}
COULEUR_UTILISE, COULEUR_CHUTE, COULEUR_PERTE = "#2563eb", "#e0a33a", "#9aa5b1"
COULEURS_MATERIAUX = ["#2563eb", "#0f766e", "#d97706", "#7c3aed", "#db2777", "#4b5563"]
MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
MOIS_LONGS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre",
              "octobre", "novembre", "décembre"]


class PeriodeInvalide(ValueError):
    """Période refusée (moins d'un mois, plus de 12 mois, ou mal écrite)."""


# ------------------------------------------------------------------ journal

def entree_journal(nom, client, caissons_par_type, resultats_optimisation, chants, chute_min, date=None):
    """Ligne du journal pour un projet exporté.

    caissons_par_type : {"bas": 4, "haut": 3, ...}
    resultats_optimisation : liste de ResultatMateriau (moteur_cuisine.optimisation)
    chants : {épaisseur_mm: mètres}
    """
    date = date or datetime.date.today()
    materiaux = []
    for m in resultats_optimisation:
        surf_panneaux = len(m.panneaux) * m.longueur * m.largeur / 1e6
        surf_pieces = sum(p.surface_pieces for p in m.panneaux) / 1e6
        conservee = sum(l * w for p in m.panneaux for (_, _, l, w) in p.libres
                        if min(l, w) >= chute_min) / 1e6
        surf_panneaux, surf_pieces, conservee = round(surf_panneaux, 4), round(surf_pieces, 4), round(conservee, 4)
        materiaux.append({
            "code": m.code, "nom": m.nom, "panneaux": len(m.panneaux),
            "surface_panneaux_m2": surf_panneaux, "surface_pieces_m2": surf_pieces,
            "chute_conservee_m2": conservee,
            # la perte est le reste exact : les trois parts font toujours 100 %
            "perte_m2": round(max(0.0, surf_panneaux - surf_pieces - conservee), 4),
        })
    caissons = {k: int(v) for k, v in caissons_par_type.items() if v}
    return {
        "date": date.isoformat(), "projet": str(nom), "client": str(client or ""),
        "caissons": caissons, "nb_caissons": sum(caissons.values()),
        "materiaux": materiaux,
        "chants": [{"epaisseur": float(e), "metres": round(float(m), 2)} for e, m in chants.items()],
    }


def lire_journal(chemin):
    chemin = Path(chemin)
    if not chemin.exists():
        return []
    data = json.loads(chemin.read_text(encoding="utf-8"))
    return list(data.get("entrees", []))


def enregistrer(chemin, entree):
    """Ajoute l'entrée au journal ; remplace l'ancienne ligne du même projet."""
    chemin = Path(chemin)
    chemin.parent.mkdir(parents=True, exist_ok=True)
    cle = entree["projet"].strip().lower()
    entrees = [e for e in lire_journal(chemin) if e.get("projet", "").strip().lower() != cle]
    entrees.append(entree)
    entrees.sort(key=lambda e: (e["date"], e["projet"]))
    temporaire = chemin.with_suffix(".tmp")
    temporaire.write_text(json.dumps({"version": VERSION_JOURNAL, "entrees": entrees}, ensure_ascii=False, indent=1),
                          encoding="utf-8")
    temporaire.replace(chemin)          # écriture sûre : jamais de journal à moitié écrit
    return entrees


# ------------------------------------------------------------------ période

def _mois(texte, quoi):
    try:
        a, m = str(texte).strip()[:7].split("-")
        a, m = int(a), int(m)
        if not (1 <= m <= 12 and 2000 <= a <= 2100):
            raise ValueError
        return a, m
    except (ValueError, AttributeError):
        raise PeriodeInvalide(f"{quoi} invalide : écrire l'année et le mois, par exemple 2026-01")


def periode(debut, fin):
    """(premier jour, dernier jour, nombre de mois). Mois complets, de 1 à 12 mois."""
    a1, m1 = _mois(debut, "Mois de début")
    a2, m2 = _mois(fin, "Mois de fin")
    nb = (a2 - a1) * 12 + (m2 - m1) + 1
    if nb < 1:
        raise PeriodeInvalide("Le mois de fin doit être après le mois de début (ou le même mois).")
    if nb > 12:
        raise PeriodeInvalide(f"Période de {nb} mois : 12 mois au maximum.")
    return datetime.date(a1, m1, 1), datetime.date(a2, m2, calendar.monthrange(a2, m2)[1]), nb


def libelle_mois(a, m, long=False):
    return f"{(MOIS_LONGS if long else MOIS)[m - 1]} {a}"


def libelle_periode(d1, d2):
    if (d1.year, d1.month) == (d2.year, d2.month):
        return libelle_mois(d1.year, d1.month, True)
    return f"{libelle_mois(d1.year, d1.month, True)} à {libelle_mois(d2.year, d2.month, True)}"


# ------------------------------------------------------------------ synthèse

def _pct(part, total):
    return part / total * 100 if total else 0.0


def synthese(entrees, debut, fin):
    """Totaux de la période, prêts pour l'écran et pour le PDF."""
    d1, d2, nb_mois = periode(debut, fin)
    retenues = [e for e in entrees if d1.isoformat() <= e.get("date", "") <= d2.isoformat()]
    retenues.sort(key=lambda e: (e["date"], e["projet"]))

    types = {}
    for e in retenues:
        for t, n in e.get("caissons", {}).items():
            types[t] = types.get(t, 0) + n
    nb_caissons = sum(types.values())
    ordre = [t for t in NOMS_TYPES if t in types] + sorted(t for t in types if t not in NOMS_TYPES)
    caissons_par_type = [{"code": t, "nom": NOMS_TYPES.get(t, t), "nombre": types[t],
                          "pct": _pct(types[t], nb_caissons)} for t in ordre]

    mats = {}
    for e in retenues:
        for m in e.get("materiaux", []):
            a = mats.setdefault(m["code"], {"code": m["code"], "nom": m["nom"], "panneaux": 0,
                                            "surface_panneaux_m2": 0.0, "surface_pieces_m2": 0.0,
                                            "chute_conservee_m2": 0.0, "perte_m2": 0.0})
            for k in ("panneaux", "surface_panneaux_m2", "surface_pieces_m2", "chute_conservee_m2", "perte_m2"):
                a[k] += m.get(k, 0)

    def pourcentages(d):
        s = d["surface_panneaux_m2"]
        d["pct_utilise"] = _pct(d["surface_pieces_m2"], s)
        d["pct_chute_conservee"] = _pct(d["chute_conservee_m2"], s)
        d["pct_perte"] = _pct(d["perte_m2"], s)
        d["chute_totale_m2"] = d["chute_conservee_m2"] + d["perte_m2"]
        d["pct_chute_totale"] = _pct(d["chute_totale_m2"], s)
        return d

    materiaux = [pourcentages(m) for m in sorted(mats.values(), key=lambda m: -m["surface_panneaux_m2"])]
    total = pourcentages({k: sum(m[k] for m in materiaux) for k in
                          ("panneaux", "surface_panneaux_m2", "surface_pieces_m2", "chute_conservee_m2", "perte_m2")})
    surf_tout = total["surface_panneaux_m2"]
    for m in materiaux:
        m["part_surface"] = _pct(m["surface_panneaux_m2"], surf_tout)

    par_mois = []
    a, m = d1.year, d1.month
    for _ in range(nb_mois):
        cle = f"{a:04d}-{m:02d}"
        du_mois = [e for e in retenues if e["date"].startswith(cle)]
        par_mois.append({"mois": cle, "libelle": libelle_mois(a, m), "projets": len(du_mois),
                         "caissons": sum(e.get("nb_caissons", 0) for e in du_mois),
                         "panneaux": sum(x.get("panneaux", 0) for e in du_mois for x in e.get("materiaux", []))})
        a, m = (a + 1, 1) if m == 12 else (a, m + 1)

    chants = {}
    for e in retenues:
        for c in e.get("chants", []):
            chants[c["epaisseur"]] = chants.get(c["epaisseur"], 0) + c["metres"]

    projets = [{"date": e["date"], "projet": e["projet"], "client": e.get("client", ""),
                "caissons": e.get("nb_caissons", 0),
                "panneaux": sum(x.get("panneaux", 0) for x in e.get("materiaux", []))} for e in retenues]

    return {
        "debut": d1.isoformat(), "fin": d2.isoformat(), "nb_mois": nb_mois,
        "libelle": libelle_periode(d1, d2),
        "nb_projets": len(retenues), "nb_caissons": nb_caissons,
        "caissons_par_type": caissons_par_type, "materiaux": materiaux, "total": total,
        "par_mois": par_mois,
        "chants": [{"epaisseur": e, "metres": round(v, 2)} for e, v in sorted(chants.items())],
        "projets": projets,
    }


# ------------------------------------------------------------------ PDF

def _fmt(v, dec=1):
    s = f"{v:,.{dec}f}".replace(",", " ").replace(".", ",")
    if dec and s.endswith("," + "0" * dec):
        s = s[:-(dec + 1)]
    return s


def _p(v):
    """Pourcentage lisible : 0 décimale au-delà de 10 %, 1 en dessous."""
    return f"{_fmt(v, 0 if v >= 10 or v == 0 else 1)} %"


class _Doc(DocumentPDF):
    """Ajoute au générateur PDF ce qu'il faut pour les graphiques."""

    def polygone(self, points, remplir):
        f = self.flux
        f.append(b"%s %s %s rg" % tuple(_n(c).encode() for c in _rvb(remplir)))
        x0, y0 = points[0]
        chemin = [b"%s %s m" % (_n(x0).encode(), _n(self._y(y0)).encode())]
        chemin += [b"%s %s l" % (_n(x).encode(), _n(self._y(y)).encode()) for x, y in points[1:]]
        f.append(b" ".join(chemin) + b" h f")

    def texte(self, x, y, texte, taille=9, gras=False, couleur="#23221f", aligne="gauche"):
        """Comme DocumentPDF.texte, mais « ² » est dessiné en petit chiffre surélevé
        (les polices de base des lecteurs PDF ne l'affichent pas toujours)."""
        if "²" not in texte:
            return super().texte(x, y, texte, taille, gras, couleur, aligne)
        morceaux = texte.split("²")
        petit = taille * 0.62
        total = sum(largeur_texte(m, taille, gras) for m in morceaux) + largeur_texte("2", petit, gras) * (len(morceaux) - 1)
        if aligne == "centre":
            x -= total / 2
        elif aligne == "droite":
            x -= total
        for i, m in enumerate(morceaux):
            if m:
                super().texte(x, y, m, taille, gras, couleur)
                x += largeur_texte(m, taille, gras)
            if i < len(morceaux) - 1:
                super().texte(x, y - taille * 0.38, "2", petit, gras, couleur)
                x += largeur_texte("2", petit, gras)

    def trait(self, x1, y1, x2, y2, couleur="#d5dae1", epaisseur=0.6):
        self.flux.append(b"%s %s %s RG %s w [] 0 d %s %s m %s %s l S" % (
            *(_n(c).encode() for c in _rvb(couleur)), _n(epaisseur).encode(),
            _n(x1).encode(), _n(self._y(y1)).encode(), _n(x2).encode(), _n(self._y(y2)).encode()))


ENCRE, DOUX, PALE, FILET = "#1f2933", "#52606d", "#7b8794", "#d5dae1"
L_UTILE = LARGEUR_PAGE - 2 * MARGE


def _entete(doc, titre, s, atelier):
    doc.rect(0, 0, LARGEUR_PAGE, 6, remplir="#2563eb")
    doc.texte(MARGE, MARGE + 14, titre, 17, gras=True, couleur=ENCRE)
    doc.texte(MARGE, MARGE + 30, f"Période : {s['libelle']} ({s['nb_mois']} mois)", 9.5, couleur=DOUX)
    droite = atelier or "Rapport de production"
    doc.texte(LARGEUR_PAGE - MARGE, MARGE + 14, droite, 10, gras=True, couleur=ENCRE, aligne="droite")
    doc.texte(LARGEUR_PAGE - MARGE, MARGE + 30, f"Imprimé le {datetime.date.today().strftime('%d/%m/%Y')}",
              8.5, couleur=PALE, aligne="droite")
    doc.trait(MARGE, MARGE + 40, LARGEUR_PAGE - MARGE, MARGE + 40, FILET, 0.8)


def _pied(doc, n, total):
    doc.texte(MARGE, HAUTEUR_PAGE - 14, "Chiffres calculés à partir des exports pour l'atelier (journal de production).",
              7, couleur=PALE)
    doc.texte(LARGEUR_PAGE - MARGE, HAUTEUR_PAGE - 14, f"Page {n} / {total}", 7.5, couleur=PALE, aligne="droite")


def _tuile(doc, x, y, l, h, valeur, libelle, detail="", couleur=ENCRE):
    doc.rect(x, y, l, h, remplir="#f5f7fa", contour=FILET, epaisseur=0.6)
    doc.texte(x + 12, y + 18, libelle, 8.5, couleur=DOUX)
    doc.texte(x + 12, y + 44, valeur, 22, gras=True, couleur=couleur)
    if detail:
        doc.texte(x + 12, y + h - 10, detail, 7.5, couleur=PALE)


def _titre_bloc(doc, x, y, texte):
    doc.texte(x, y, texte.upper(), 8.5, gras=True, couleur=DOUX)


def _barres_mois(doc, s, x, y, l, h):
    """Barres verticales : caissons produits par mois."""
    _titre_bloc(doc, x, y, "Caissons produits par mois")
    y += 14
    mois = s["par_mois"]
    maxi = max([p["caissons"] for p in mois] + [1])
    pas = 10 ** max(0, int(math.log10(maxi)))
    haut = math.ceil(maxi / pas) * pas if maxi > 5 else 5
    zone_h = h - 40
    bas = y + zone_h + 8
    for i in range(0, 6):
        v = haut * i / 5
        yy = bas - zone_h * i / 5
        doc.trait(x + 26, yy, x + l, yy, "#e9ecf0" if i else "#9aa5b1", 0.5 if i else 0.8)
        doc.texte(x + 20, yy + 3, _fmt(v, 0), 7, couleur=PALE, aligne="droite")
    n = len(mois)
    case = (l - 30) / n
    larg = min(34, case * 0.62)
    for i, p in enumerate(mois):
        cx = x + 30 + case * i + case / 2
        hh = zone_h * p["caissons"] / haut
        if hh:
            doc.rect(cx - larg / 2, bas - hh, larg, hh, remplir="#2563eb")
            doc.texte(cx, bas - hh - 4, str(p["caissons"]), 8, gras=True, couleur=ENCRE, aligne="centre")
        etiq = p["libelle"] if n <= 6 else p["libelle"].split(" ")[0]
        doc.texte(cx, bas + 12, etiq, 7.5 if n <= 6 else 7, couleur=DOUX, aligne="centre")
    if n > 6:
        annees = sorted({p["mois"][:4] for p in mois})
        doc.texte(x + l, bas + 24, " – ".join(annees), 7, couleur=PALE, aligne="droite")


def _barres_types(doc, s, x, y, l):
    """Barres horizontales : caissons par type, avec pourcentages."""
    _titre_bloc(doc, x, y, "Caissons par type")
    y += 16
    maxi = max([t["nombre"] for t in s["caissons_par_type"]] + [1])
    larg_barre = l - 150
    for t in s["caissons_par_type"]:
        doc.texte(x, y + 10, t["nom"], 9, couleur=ENCRE)
        w = larg_barre * t["nombre"] / maxi
        doc.rect(x + 100, y + 1, larg_barre, 13, remplir="#eef0f3")
        if w:
            doc.rect(x + 100, y + 1, w, 13, remplir=COULEURS_TYPES.get(t["code"], "#4b5563"))
        doc.texte(x + l, y + 11, f"{t['nombre']}  ·  {_p(t['pct'])}", 9, gras=True, couleur=ENCRE, aligne="droite")
        y += 24
    if not s["caissons_par_type"]:
        doc.texte(x, y + 10, "Aucun caisson sur la période.", 9, couleur=PALE)
    return y


def _barre_100(doc, x, y, l, h, parts):
    """Barre empilée à 100 % ; parts = [(pourcentage, couleur)]."""
    cx = x
    for pct, couleur in parts:
        w = l * pct / 100
        if w > 0.2:
            doc.rect(cx, y, w, h, remplir=couleur)
            if w > 34:
                doc.texte(cx + w / 2, y + h / 2 + 3, _p(pct), 8, gras=True,
                          couleur="#ffffff" if couleur != COULEUR_PERTE and couleur != COULEUR_CHUTE else ENCRE,
                          aligne="centre")
        cx += w


def _camembert(doc, cx, cy, r, parts, trou=0.55):
    """Anneau (camembert évidé) ; parts = [(pourcentage, couleur)]."""
    angle = -math.pi / 2
    for pct, couleur in parts:
        if pct <= 0:
            continue
        fin = angle + 2 * math.pi * pct / 100
        n = max(2, int(abs(fin - angle) / 0.05))
        ext = [(cx + r * math.cos(angle + (fin - angle) * i / n), cy + r * math.sin(angle + (fin - angle) * i / n))
               for i in range(n + 1)]
        inte = [(cx + r * trou * math.cos(angle + (fin - angle) * i / n),
                 cy + r * trou * math.sin(angle + (fin - angle) * i / n)) for i in range(n, -1, -1)]
        doc.polygone(ext + inte, couleur)
        angle = fin


def _legende(doc, x, y, items):
    for texte, couleur in items:
        doc.rect(x, y - 7, 8, 8, remplir=couleur)
        doc.texte(x + 12, y, texte, 8, couleur=DOUX)
        x += 22 + largeur_texte(texte, 8)


def _page_synthese(doc, s):
    t = s["total"]
    y = MARGE + 56
    l = (L_UTILE - 4 * 12) / 5
    tuiles = [
        (str(s["nb_projets"]), "Projets fabriqués", "exportés pour l'atelier", ENCRE),
        (str(s["nb_caissons"]), "Caissons produits", f"{_fmt(s['nb_caissons'] / s['nb_mois'], 1)} par mois en moyenne", ENCRE),
        (str(t["panneaux"]), "Panneaux consommés", f"{_fmt(t['surface_panneaux_m2'])} m² de panneaux", ENCRE),
        (_p(t["pct_utilise"]), "Matière utilisée", f"{_fmt(t['surface_pieces_m2'])} m² de pièces", COULEUR_UTILISE),
        (_p(t["pct_chute_totale"]), "Chute totale", f"dont {_p(t['pct_chute_conservee'])} réutilisable", "#b45309"),
    ]
    for i, (v, lib, det, c) in enumerate(tuiles):
        _tuile(doc, MARGE + i * (l + 12), y, l, 66, v, lib, det, c)
    y += 92
    if not s["nb_projets"]:
        doc.texte(LARGEUR_PAGE / 2, y + 120, "Aucune production enregistrée sur cette période.", 13, gras=True,
                  couleur=DOUX, aligne="centre")
        doc.texte(LARGEUR_PAGE / 2, y + 140, "Un projet est compté quand il est exporté pour l'atelier.", 9,
                  couleur=PALE, aligne="centre")
        return
    gauche = L_UTILE * 0.56
    _barres_mois(doc, s, MARGE, y, gauche, 250)
    xd = MARGE + gauche + 36
    ld = LARGEUR_PAGE - MARGE - xd
    yb = _barres_types(doc, s, xd, y, ld)
    # utilisation globale de la matière
    yb += 18
    _titre_bloc(doc, xd, yb, "Utilisation de la matière (toutes matières)")
    _barre_100(doc, xd, yb + 10, ld, 22, [(t["pct_utilise"], COULEUR_UTILISE),
                                          (t["pct_chute_conservee"], COULEUR_CHUTE), (t["pct_perte"], COULEUR_PERTE)])
    _legende(doc, xd, yb + 48, [(f"Pièces {_p(t['pct_utilise'])}", COULEUR_UTILISE),
                                (f"Chutes réutilisables {_p(t['pct_chute_conservee'])}", COULEUR_CHUTE),
                                (f"Perte {_p(t['pct_perte'])}", COULEUR_PERTE)])
    # tableau mois par mois
    yt = y + 282
    _titre_bloc(doc, MARGE, yt, "Mois par mois")
    mois = s["par_mois"]
    x0, col = MARGE + 90, (L_UTILE - 90) / len(mois)
    yt += 18
    doc.rect(MARGE, yt - 11, L_UTILE, 15, remplir="#f5f7fa")
    for i, p in enumerate(mois):
        doc.texte(x0 + col * (i + 0.5), yt, p["libelle"], 7.5 if len(mois) <= 6 else 6.5, gras=True,
                  couleur=DOUX, aligne="centre")
    for nom, cle in (("Projets", "projets"), ("Caissons", "caissons"), ("Panneaux", "panneaux")):
        yt += 16
        doc.texte(MARGE + 4, yt, nom, 8.5, couleur=DOUX)
        for i, p in enumerate(mois):
            doc.texte(x0 + col * (i + 0.5), yt, str(p[cle]) if p[cle] else "–", 9, couleur=ENCRE, aligne="centre")
        doc.trait(MARGE, yt + 5, LARGEUR_PAGE - MARGE, yt + 5, "#eef0f3", 0.5)


def _page_matiere(doc, s):
    y = MARGE + 62
    t = s["total"]
    # tableau
    cols = [(MARGE, "Matériau", "gauche"), (MARGE + 230, "Panneaux", "droite"), (MARGE + 320, "Panneaux m²", "droite"),
            (MARGE + 410, "Pièces m²", "droite"), (MARGE + 500, "Chutes réutil. m²", "droite"),
            (MARGE + 580, "Perte m²", "droite"), (MARGE + 650, "Utilisée", "droite"), (MARGE + 732, "Chute totale", "droite")]
    for x, titre, al in cols:
        doc.texte(x, y, titre, 8, gras=True, couleur=DOUX, aligne=al)
    y += 6
    doc.trait(MARGE, y, LARGEUR_PAGE - MARGE, y, "#9aa5b1", 0.8)

    def ligne(m, gras=False):
        valeurs = [m.get("nom", "Total"), str(m["panneaux"]), _fmt(m["surface_panneaux_m2"]), _fmt(m["surface_pieces_m2"]),
                   _fmt(m["chute_conservee_m2"]), _fmt(m["perte_m2"]), _p(m["pct_utilise"]), _p(m["pct_chute_totale"])]
        for (x, _, al), v in zip(cols, valeurs):
            doc.texte(x, y, v, 9, gras=gras, couleur=ENCRE, aligne=al)

    for i, m in enumerate(s["materiaux"]):
        y += 17
        doc.rect(MARGE, y - 10, 6, 6, remplir=COULEURS_MATERIAUX[i % len(COULEURS_MATERIAUX)])
        m2 = dict(m, nom="    " + m["nom"])
        ligne(m2)
        doc.trait(MARGE, y + 5, LARGEUR_PAGE - MARGE, y + 5, "#eef0f3", 0.5)
    y += 18
    ligne(dict(t, nom="Total"), gras=True)
    y += 30

    # barres 100 % par matériau
    l_barres = L_UTILE * 0.52
    _titre_bloc(doc, MARGE, y, "Pièces, chutes et perte par matériau")
    _legende(doc, MARGE, y + 16, [("Pièces", COULEUR_UTILISE), ("Chutes réutilisables", COULEUR_CHUTE),
                                  ("Perte", COULEUR_PERTE)])
    yb = y + 26
    for m in s["materiaux"][:7]:
        nom = m["nom"]
        while largeur_texte(nom, 8.5) > 140 and len(nom) > 6:
            nom = nom[:-2]
        doc.texte(MARGE, yb + 13, nom if nom == m["nom"] else nom + "…", 8.5, couleur=ENCRE)
        _barre_100(doc, MARGE + 148, yb + 2, l_barres - 148, 17,
                   [(m["pct_utilise"], COULEUR_UTILISE), (m["pct_chute_conservee"], COULEUR_CHUTE),
                    (m["pct_perte"], COULEUR_PERTE)])
        yb += 25

    # anneau : part de chaque matériau dans la surface consommée
    xa = MARGE + l_barres + 40
    _titre_bloc(doc, xa, y, "Part de chaque matériau (m² de panneaux)")
    r = 56
    cx, cy = xa + r + 4, y + 26 + r
    parts = [(m["part_surface"], COULEURS_MATERIAUX[i % len(COULEURS_MATERIAUX)]) for i, m in enumerate(s["materiaux"])]
    _camembert(doc, cx, cy, r, parts)
    doc.texte(cx, cy + 2, _fmt(t["surface_panneaux_m2"], 0), 13, gras=True, couleur=ENCRE, aligne="centre")
    doc.texte(cx, cy + 14, "m²", 8, couleur=DOUX, aligne="centre")
    lx = cx + r + 22
    ly = y + 30
    for i, m in enumerate(s["materiaux"][:6]):
        doc.rect(lx, ly - 7, 8, 8, remplir=COULEURS_MATERIAUX[i % len(COULEURS_MATERIAUX)])
        doc.texte(lx + 12, ly, _p(m["part_surface"]), 8, gras=True, couleur=ENCRE)
        nom = m["nom"]
        coupe = False
        while largeur_texte(nom + "…", 8) > LARGEUR_PAGE - MARGE - lx - 46 and len(nom) > 6:
            nom, coupe = nom[:-1], True
        doc.texte(lx + 46, ly, nom + ("…" if coupe else ""), 8, couleur=ENCRE)
        ly += 15

    # chants
    yc = max(yb, cy + r) + 22
    if s["chants"] and yc < HAUTEUR_PAGE - 50:
        _titre_bloc(doc, MARGE, yc, "Chants posés")
        texte = "    ".join(f"Chant {_fmt(c['epaisseur'])} mm : {_fmt(c['metres'])} m" for c in s["chants"])
        doc.texte(MARGE, yc + 16, texte, 9.5, couleur=ENCRE)


def _pages_projets(doc, s, depart, total_pages):
    par_page = 26
    lots = [s["projets"][i:i + par_page] for i in range(0, len(s["projets"]), par_page)] or [[]]
    for k, lot in enumerate(lots):
        doc.page()
        _entete(doc, "Projets de la période" + (f" (suite {k + 1})" if k else ""), s, s.get("atelier"))
        y = MARGE + 62
        cols = [(MARGE, "Date", "gauche"), (MARGE + 80, "Projet", "gauche"), (MARGE + 360, "Client", "gauche"),
                (MARGE + 630, "Caissons", "droite"), (MARGE + 732, "Panneaux", "droite")]
        for x, titre, al in cols:
            doc.texte(x, y, titre, 8, gras=True, couleur=DOUX, aligne=al)
        y += 6
        doc.trait(MARGE, y, LARGEUR_PAGE - MARGE, y, "#9aa5b1", 0.8)
        for p in lot:
            y += 16
            d = datetime.date.fromisoformat(p["date"]).strftime("%d/%m/%Y")
            for (x, _, al), v in zip(cols, [d, p["projet"][:48], p["client"][:44], str(p["caissons"]), str(p["panneaux"])]):
                doc.texte(x, y, v, 9, couleur=ENCRE, aligne=al)
            doc.trait(MARGE, y + 5, LARGEUR_PAGE - MARGE, y + 5, "#eef0f3", 0.5)
        if k == len(lots) - 1:
            y += 20
            doc.texte(MARGE + 80, y, "Total", 9, gras=True)
            doc.texte(MARGE + 630, y, str(s["nb_caissons"]), 9, gras=True, aligne="droite")
            doc.texte(MARGE + 732, y, str(s["total"]["panneaux"]), 9, gras=True, aligne="droite")
        _pied(doc, depart + k, total_pages)


def rapport_pdf(s, atelier=""):
    """Octets du PDF du rapport de production (synthèse issue de synthese())."""
    s = dict(s, atelier=atelier)
    doc = _Doc()
    vide = not s["nb_projets"]
    nb_pages_projets = 0 if vide else max(1, math.ceil(len(s["projets"]) / 26))
    total = 1 + (0 if vide else 1) + nb_pages_projets
    doc.page()
    _entete(doc, "Rapport de production", s, atelier)
    _page_synthese(doc, s)
    _pied(doc, 1, total)
    if not vide:
        doc.page()
        _entete(doc, "Consommation de matière", s, atelier)
        _page_matiere(doc, s)
        _pied(doc, 2, total)
        _pages_projets(doc, s, 3, total)
    return doc.octets()


# ------------------------------------------------------------------ rapports automatiques

def _mois_precedent(a, m):
    return (a - 1, 12) if m == 1 else (a, m - 1)


def generer_automatiques(entrees, dossier, atelier="", aujourd_hui=None):
    """Écrit dans « dossier » les rapports terminés qui manquent :
    - un rapport mensuel par mois écoulé (rapport_mensuel_AAAA-MM.pdf), à partir du premier mois du journal ;
    - un rapport annuel par année terminée (rapport_annuel_AAAA.pdf, janvier à décembre).
    Un mois écoulé ne change plus (un export est toujours daté du jour), donc un rapport existant
    n'est jamais réécrit. Renvoie la liste des fichiers créés."""
    if not entrees:
        return []
    aujourd_hui = aujourd_hui or datetime.date.today()
    dossier = Path(dossier)
    premier = min(e["date"] for e in entrees)
    a0, m0 = int(premier[:4]), int(premier[5:7])
    crees = []

    def ecrire(nom, debut, fin):
        chemin = dossier / nom
        if chemin.exists():
            return
        dossier.mkdir(parents=True, exist_ok=True)
        temporaire = chemin.with_suffix(".tmp")
        temporaire.write_bytes(rapport_pdf(synthese(entrees, debut, fin), atelier))
        temporaire.replace(chemin)
        crees.append(nom)

    # mois terminés, du plus récent au plus ancien (24 au plus, pour rattraper un long arrêt)
    a, m = _mois_precedent(aujourd_hui.year, aujourd_hui.month)
    for _ in range(24):
        if (a, m) < (a0, m0):
            break
        cle = f"{a:04d}-{m:02d}"
        ecrire(f"rapport_mensuel_{cle}.pdf", cle, cle)
        a, m = _mois_precedent(a, m)

    # années terminées
    for annee in range(a0, aujourd_hui.year):
        ecrire(f"rapport_annuel_{annee}.pdf", f"{annee}-01", f"{annee}-12")
    return sorted(crees)
