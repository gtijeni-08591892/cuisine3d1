"""Fichiers de coupe pour la CNC : un DXF par panneau (format R12, lu par tous les logiciels FAO).

Chaque DXF contient, en millimètres, origine en bas à gauche du panneau :
  - calque PANNEAU      : contour du panneau brut
  - calque ROGNAGE      : zone utile (après rognage)
  - calque DECOUPE      : contour fermé de chaque pièce, à la cote de coupe (sans compensation d'outil :
                          le logiciel FAO décale la trajectoire du rayon de la fraise)
  - calque ETIQUETTES   : numéro, nom et dimensions de chaque pièce (pour l'opérateur, à ne pas usiner)
  - calques PERCAGE_D<diamètre>_P<profondeur> (ou _TRAVERSANT) : perçages de face, un cercle par trou
  - calques INFO_CHANT_D<diamètre>_P<profondeur> : perçages dans le chant (horizontaux), dessinés comme
    un trait de la longueur du perçage ; à faire à la perceuse ou à la tourillonneuse, pas à la CNC
Le ZIP contient aussi un résumé texte et la liste des pièces (CSV).
"""
import csv
import io
import re
import zipfile

from .pdf_plans import _texte_outil
from .pieces import Trou
from .encoches import contours

CALQUES = (("PANNEAU", 8), ("ROGNAGE", 9), ("DECOUPE", 1), ("ETIQUETTES", 3))
COULEURS_TROU = {"tourillon": 5, "confirmat": 6, "taquet": 2, "charnière": 4}


def calque_trou(t, epaisseur):
    if t.chant:
        return f"INFO_CHANT_D{_n(t.diametre)}_P{_n(t.profondeur)}"
    if t.profondeur >= epaisseur:
        return f"PERCAGE_D{_n(t.diametre)}_TRAVERSANT"
    return f"PERCAGE_D{_n(t.diametre)}_P{_n(t.profondeur)}"


def placer_trou(t, pl, hauteur_panneau):
    """Coordonnées DXF (origine en bas à gauche, Y retourné) d'un point (x, y) de la pièce placée."""
    def pt(x, y):
        X, Y = (pl.x + y, pl.y + x) if pl.tournee else (pl.x + x, pl.y + y)
        return X, hauteur_panneau - Y
    if not t.chant:
        return pt(t.x, t.y), None
    fin = t.x + t.profondeur if t.chant == "x0" else t.x - t.profondeur
    return pt(t.x, t.y), pt(fin, t.y)


def _ascii(t: str) -> str:
    """Le DXF R12 est en ASCII : on retire les accents et les caractères spéciaux."""
    rempl = str.maketrans("àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ×°", "aaaeeeeiioouuucAAAEEEEIIOOUUUCx ")
    return re.sub(r"[^\x20-\x7e]", "", str(t).translate(rempl))


def _n(v: float) -> str:
    return f"{v:.3f}".rstrip("0").rstrip(".")


class _Dxf:
    def __init__(self):
        self.ent = []
        self.calques = dict(CALQUES)

    def _g(self, *paires):
        for code, val in paires:
            self.ent.append(f"{code}\n{val}")

    def polyligne(self, calque, points):
        self._g((0, "POLYLINE"), (8, calque), (66, 1), (10, 0), (20, 0), (30, 0), (70, 1))
        for px, py in points:
            self._g((0, "VERTEX"), (8, calque), (10, _n(px)), (20, _n(py)), (30, 0))
        self._g((0, "SEQEND"), (8, calque))

    def rectangle(self, calque, x, y, l, w):
        self._g((0, "POLYLINE"), (8, calque), (66, 1), (10, 0), (20, 0), (30, 0), (70, 1))
        for px, py in ((x, y), (x + l, y), (x + l, y + w), (x, y + w)):
            self._g((0, "VERTEX"), (8, calque), (10, _n(px)), (20, _n(py)), (30, 0))
        self._g((0, "SEQEND"), (8, calque))

    def cercle(self, calque, x, y, rayon, couleur=7):
        self.calques.setdefault(calque, couleur)
        self._g((0, "CIRCLE"), (8, calque), (10, _n(x)), (20, _n(y)), (30, 0), (40, _n(rayon)))

    def ligne(self, calque, a, b, couleur=30):
        self.calques.setdefault(calque, couleur)
        self._g((0, "LINE"), (8, calque), (10, _n(a[0])), (20, _n(a[1])), (30, 0),
                (11, _n(b[0])), (21, _n(b[1])), (31, 0))

    def texte(self, calque, x, y, hauteur, t, centre=True):
        self._g((0, "TEXT"), (8, calque), (10, _n(x)), (20, _n(y)), (30, 0), (40, _n(hauteur)), (1, _ascii(t)))
        if centre:
            self._g((72, 1), (73, 2), (11, _n(x)), (21, _n(y)), (31, 0))

    def contenu(self, xmax, ymax):
        tete = ["0\nSECTION", "2\nHEADER",
                "9\n$ACADVER", "1\nAC1009",
                "9\n$INSUNITS", "70\n4",            # millimètres
                "9\n$EXTMIN", "10\n0", "20\n0", "30\n0",
                f"9\n$EXTMAX", f"10\n{_n(xmax)}", f"20\n{_n(ymax)}", "30\n0",
                "0\nENDSEC",
                "0\nSECTION", "2\nTABLES", "0\nTABLE", "2\nLAYER", f"70\n{len(self.calques)}"]
        for nom, couleur in self.calques.items():
            tete += ["0\nLAYER", f"2\n{nom}", "70\n0", f"62\n{couleur}", "6\nCONTINUOUS"]
        tete += ["0\nENDTAB", "0\nENDSEC", "0\nSECTION", "2\nENTITIES"]
        return "\n".join(tete + self.ent + ["0\nENDSEC", "0\nEOF", ""])


def dxf_panneau(res, panneau, rognage: float, pieces=None) -> str:
    """DXF d'un panneau optimisé. L'axe Y est retourné pour que le dessin
    ressemble au plan de coupe PDF (origine en bas à gauche)."""
    L, W = panneau.longueur, panneau.largeur
    d = _Dxf()
    d.rectangle("PANNEAU", 0, 0, L, W)
    if rognage > 0:
        d.rectangle("ROGNAGE", rognage, rognage, L - 2 * rognage, W - 2 * rognage)
    for p in panneau.placements:
        y = W - p.y - p.largeur
        piece = (pieces or {}).get(p.repere)
        if piece is not None and piece.encoches:
            # pièce entaillée (devant un poteau, une poutre…) : contour réel, encoches comprises
            for boucle in contours(piece.longueur_coupe, piece.largeur_coupe, piece.encoches):
                d.polyligne("DECOUPE", [placer_trou(Trou(px, py, 0, 0), p, W)[0] for px, py in boucle])
        else:
            d.rectangle("DECOUPE", p.x, y, p.longueur, p.largeur)
        cx, cy = p.x + p.longueur / 2, y + p.largeur / 2
        h = max(8.0, min(40.0, p.largeur / 5, p.longueur / 12))
        d.texte("ETIQUETTES", cx, cy + h * 0.7, h, f"{p.repere} {p.nom}")
        d.texte("ETIQUETTES", cx, cy - h * 0.7, h * 0.8,
                f"{_n(p.longueur)} x {_n(p.largeur)}{' T' if p.tournee else ''}")
        for t in (piece.percages if piece else ()):
            a, b = placer_trou(t, p, W)
            nom = calque_trou(t, res.epaisseur)
            if b is None:
                d.cercle(nom, a[0], a[1], t.diametre / 2, COULEURS_TROU.get(t.role, 7))
            else:
                d.ligne(nom, a, b)
    return d.contenu(L, W)


def _dossier(res) -> str:
    return re.sub(r"[^\w\-]", "_", _ascii(f"{res.code}_{_n(res.epaisseur)}mm"))


def zip_cnc(projet, resultats, trait: float, outil: str, rognage: float) -> bytes:
    """ZIP : un dossier par matériau, un DXF par panneau, plus un résumé et la liste des pièces."""
    tampon = io.BytesIO()
    lignes = [f"Projet : {projet.nom}" + (f" - client : {projet.client}" if projet.client else ""),
              f"Outil : {_texte_outil(outil, trait)}",
              f"Rognage : {_n(rognage)} mm sur chaque bord",
              "Unites : millimetres - origine en bas a gauche du panneau.",
              "Calques : PANNEAU (brut), ROGNAGE (zone utile), DECOUPE (pieces, cote de coupe sans",
              "compensation : regler la compensation de fraise dans la FAO), ETIQUETTES (a ne pas usiner).",
              "T = piece tournee de 90 degres (attention au fil du bois).",
              "Percages : calques PERCAGE_D<diametre>_P<profondeur> (ou _TRAVERSANT) = percages de face,",
              "un cercle par trou. Calques INFO_CHANT_... = percages dans le chant (horizontaux), a faire",
              "a la perceuse ou a la tourillonneuse : ne pas les usiner a la CNC.", ""]
    pieces = dict(enumerate(projet.liste_coupe(), 1))
    compte = {}
    csv_txt = io.StringIO()
    w = csv.writer(csv_txt, delimiter=";")
    w.writerow(["Fichier", "Matériau", "Panneau", "N° pièce", "Pièce", "X", "Y", "Longueur", "Largeur", "Tournée", "Caissons"])
    with zipfile.ZipFile(tampon, "w", zipfile.ZIP_DEFLATED) as z:
        for res in resultats:
            if not res.panneaux:
                continue
            dossier = _dossier(res)
            lignes.append(f"{res.nom} ({_n(res.longueur)} x {_n(res.largeur)}) : "
                          f"{len(res.panneaux)} panneau(x), rendement {res.rendement * 100:.0f} %")
            for pan in res.panneaux:
                nom = f"{dossier}/panneau_{pan.numero:02d}.dxf"
                z.writestr(nom, dxf_panneau(res, pan, rognage, pieces))
                for pl in pan.placements:
                    pc = pieces.get(pl.repere)
                    for t in (pc.percages if pc else ()):
                        cle = calque_trou(t, res.epaisseur)
                        compte[cle] = compte.get(cle, 0) + 1
                lignes.append(f"   {nom} : {len(pan.placements)} piece(s)")
                for p in pan.placements:
                    y = pan.largeur - p.y - p.largeur
                    w.writerow([nom, res.code, pan.numero, p.repere, p.nom, f"{p.x:.1f}".replace(".", ","),
                                f"{y:.1f}".replace(".", ","), f"{p.longueur:.1f}".replace(".", ","),
                                f"{p.largeur:.1f}".replace(".", ","), "oui" if p.tournee else "non", p.caissons])
            for np in res.non_places:
                lignes.append(f"   ATTENTION piece non placee (trop grande) : {np[0]} {_ascii(np[1])}")
        if compte:
            lignes += ["", "Nombre de percages :"]
            lignes += [f"   {k} : {v}" for k, v in sorted(compte.items())]
        z.writestr("LISEZMOI_CNC.txt", "\r\n".join(_ascii(l) for l in lignes) + "\r\n")
        z.writestr("pieces_cnc.csv", "﻿" + csv_txt.getvalue())
    return tampon.getvalue()
