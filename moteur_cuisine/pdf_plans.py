"""Plans de coupe en PDF, sans aucune bibliothèque externe.

Un petit générateur PDF (rectangles, traits, texte en police Manrope intégrée) suffit pour des plans
d'atelier nets et imprimables. Une page de récapitulatif, puis un panneau par page
(format Lettre paysage) avec la liste des pièces.
"""
import datetime
import json
from pathlib import Path

LARGEUR_PAGE, HAUTEUR_PAGE, MARGE = 792.0, 612.0, 30.0
COULEURS = ["#cfe3f7", "#d9efd9", "#f8e3c4", "#e6dcf5", "#f6d6dc", "#d3eeea", "#efe8c6", "#dde3ea",
            "#f3d9c8", "#d8e8c7", "#e3d3e8", "#cde6f0"]

# Police des documents : Manrope (licence SIL OFL, fichier polices/OFL-Manrope.txt), intégrée dans chaque PDF.
# polices/manrope.json : largeurs des caractères 32 à 255 (codage Windows-1252), en millièmes de la taille.
POLICES = Path(__file__).resolve().parent / "polices"
_METRIQUES = json.loads((POLICES / "manrope.json").read_text(encoding="utf-8"))


def largeur_texte(texte, taille, gras=False):
    """Largeur (points) d'un texte en Manrope, pour savoir s'il tient."""
    larg = _METRIQUES["Bold" if gras else "Regular"]["widths"]
    total = 0
    for c in _echapper_brut(texte):
        total += larg[c - 32] if 32 <= c <= 255 and larg[c - 32] else 560
    return total * taille / 1000


def _echapper_brut(texte):
    return texte.replace("→", "->").replace("↻", "(t)").encode("cp1252", errors="replace")


def _objets_police(ajouter, style):
    """Ajoute la police TrueType (programme + descripteur + largeurs) ; renvoie le numéro de l'objet police."""
    m, octets = _METRIQUES[style], (POLICES / f"Manrope-{style}.ttf").read_bytes()
    prog = ajouter(b"<< /Length %d /Length1 %d >>\nstream\n%s\nendstream" % (len(octets), len(octets), octets))
    bbox = " ".join(str(v) for v in m["bbox"]).encode()
    desc = ajouter(b"<< /Type /FontDescriptor /FontName /Manrope-%s /Flags 32 /FontBBox [%s] /ItalicAngle 0 "
                   b"/Ascent %d /Descent %d /CapHeight %d /StemV %d /FontFile2 %d 0 R >>"
                   % (style.encode(), bbox, m["ascent"], m["descent"], m["cap"], 120 if style == "Bold" else 80, prog))
    larg = " ".join(str(w) for w in m["widths"]).encode()
    return ajouter(b"<< /Type /Font /Subtype /TrueType /BaseFont /Manrope-%s /FirstChar 32 /LastChar 255 "
                   b"/Widths [%s] /Encoding /WinAnsiEncoding /FontDescriptor %d 0 R >>" % (style.encode(), larg, desc))


def _rvb(hexa):
    h = hexa.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def _echapper(texte):
    octets = _echapper_brut(texte)
    return octets.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def _n(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


class DocumentPDF:
    """Coordonnées en points, origine en HAUT à gauche (converties pour le PDF)."""

    def __init__(self, largeur=LARGEUR_PAGE, hauteur=HAUTEUR_PAGE):
        self.pages = []
        self.flux = None
        self.largeur, self.hauteur = largeur, hauteur      # Lettre paysage par défaut (devis : portrait)

    def page(self):
        self.flux = []
        self.pages.append(self.flux)

    def _y(self, y):
        return self.hauteur - y

    def rect(self, x, y, l, h, remplir=None, contour=None, epaisseur=0.5, pointilles=False):
        f = self.flux
        if remplir:
            f.append(b"%s %s %s rg" % tuple(_n(c).encode() for c in _rvb(remplir)))
        if contour:
            f.append(b"%s %s %s RG %s w" % (*(_n(c).encode() for c in _rvb(contour)), _n(epaisseur).encode()))
        f.append(b"[3 2] 0 d" if pointilles else b"[] 0 d")
        op = b"B" if remplir and contour else (b"f" if remplir else b"S")
        f.append(b"%s %s %s %s re %s" % (_n(x).encode(), _n(self._y(y + h)).encode(), _n(l).encode(),
                                         _n(h).encode(), op))

    def polygone(self, points, remplir=None, contour=None, epaisseur=0.5):
        f = self.flux
        if remplir:
            f.append(b"%s %s %s rg" % tuple(_n(c).encode() for c in _rvb(remplir)))
        if contour:
            f.append(b"%s %s %s RG %s w" % (*(_n(c).encode() for c in _rvb(contour)), _n(epaisseur).encode()))
        f.append(b"[] 0 d")
        chemin = [b"%s %s %s" % (_n(x).encode(), _n(self._y(y)).encode(), b"m" if i == 0 else b"l")
                  for i, (x, y) in enumerate(points)]
        op = b"b" if remplir and contour else (b"f" if remplir else b"s")
        f.append(b" ".join(chemin) + b" " + op)

    def ligne(self, x1, y1, x2, y2, couleur="#23221f", epaisseur=0.5):
        self.flux.append(b"%s %s %s RG %s w [] 0 d %s %s m %s %s l S" % (
            *(_n(c).encode() for c in _rvb(couleur)), _n(epaisseur).encode(),
            _n(x1).encode(), _n(self._y(y1)).encode(), _n(x2).encode(), _n(self._y(y2)).encode()))

    def hachures(self, x, y, l, h, pas=6, couleur="#cfcabe"):
        f = self.flux
        f.append(b"q %s %s %s %s re W n" % (_n(x).encode(), _n(self._y(y + h)).encode(), _n(l).encode(), _n(h).encode()))
        f.append(b"%s %s %s RG 0.5 w [] 0 d" % tuple(_n(c).encode() for c in _rvb(couleur)))
        d = -h
        while d < l:
            f.append(b"%s %s m %s %s l S" % (_n(x + d).encode(), _n(self._y(y + h)).encode(),
                                             _n(x + d + h).encode(), _n(self._y(y)).encode()))
            d += pas
        f.append(b"Q")

    def texte(self, x, y, texte, taille=9, gras=False, couleur="#23221f", aligne="gauche"):
        if aligne == "centre":
            x -= largeur_texte(texte, taille, gras) / 2
        elif aligne == "droite":
            x -= largeur_texte(texte, taille, gras)
        police = b"/F2" if gras else b"/F1"
        self.flux.append(b"%s %s %s rg BT %s %s Tf %s %s Td (%s) Tj ET" % (
            *(_n(c).encode() for c in _rvb(couleur)), police, _n(taille).encode(),
            _n(x).encode(), _n(self._y(y)).encode(), _echapper(texte)))

    def octets(self):
        objets = []

        def ajouter(contenu):
            objets.append(contenu)
            return len(objets)

        cat = ajouter(None)
        pages = ajouter(None)
        f1 = _objets_police(ajouter, "Regular")
        f2 = _objets_police(ajouter, "Bold")
        kids = []
        for flux in self.pages:
            corps = b"\n".join(flux)
            c = ajouter(b"<< /Length %d >>\nstream\n%s\nendstream" % (len(corps), corps))
            p = ajouter(b"<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %s %s] /Contents %d 0 R "
                        b"/Resources << /Font << /F1 %d 0 R /F2 %d 0 R >> >> >>"
                        % (pages, _n(self.largeur).encode(), _n(self.hauteur).encode(), c, f1, f2))
            kids.append(p)
        objets[cat - 1] = b"<< /Type /Catalog /Pages %d 0 R >>" % pages
        objets[pages - 1] = b"<< /Type /Pages /Kids [%s] /Count %d >>" % (
            b" ".join(b"%d 0 R" % k for k in kids), len(kids))
        sortie = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        positions = []
        for i, o in enumerate(objets, 1):
            positions.append(len(sortie))
            sortie += b"%d 0 obj\n%s\nendobj\n" % (i, o)
        xref = len(sortie)
        sortie += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objets) + 1)
        for pos in positions:
            sortie += b"%010d 00000 n \n" % pos
        sortie += b"trailer\n<< /Size %d /Root %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objets) + 1, cat, xref)
        return bytes(sortie)


def _fmt(v):
    s = f"{v:,.1f}".replace(",", " ").replace(".", ",")
    return s[:-2] if s.endswith(",0") else s


def _pct(r):
    return f"{round(r * 100)} %"


def _entete(doc, projet, titre, sous_titre):
    doc.texte(MARGE, MARGE + 12, titre, 14, gras=True)
    doc.texte(MARGE, MARGE + 27, sous_titre, 8.5, couleur="#5f5d57")
    doc.texte(LARGEUR_PAGE - MARGE, MARGE + 12, f"{projet.nom}" + (f" — {projet.client}" if projet.client else ""),
              9, couleur="#5f5d57", aligne="droite")


def _pied(doc, numero, total):
    doc.texte(LARGEUR_PAGE / 2, HAUTEUR_PAGE - 14, f"Page {numero} / {total}", 7.5, couleur="#8a877f", aligne="centre")


def _dessiner_panneau(doc, m, p, rognage, x0, y0, larg_dispo, haut_dispo, pieces=None):
    e = min(larg_dispo / m.longueur, haut_dispo / m.largeur)
    lx, ly = m.longueur * e, m.largeur * e
    x0 += (larg_dispo - lx) / 2
    doc.rect(x0, y0, lx, ly, remplir="#ece7dc", contour="#8a877f", epaisseur=0.8)
    doc.rect(x0 + rognage * e, y0 + rognage * e, (m.longueur - 2 * rognage) * e, (m.largeur - 2 * rognage) * e,
             contour="#b9b4a8", epaisseur=0.4, pointilles=True)
    for (cx, cy, cl, cw) in p.libres:
        X, Y, L, H = x0 + cx * e, y0 + cy * e, cl * e, cw * e
        doc.hachures(X, Y, L, H)
        doc.rect(X, Y, L, H, contour="#c9c4b8", epaisseur=0.3)
        t = f"chute {_fmt(cl)} × {_fmt(cw)}"
        if min(cl, cw) >= 150 and largeur_texte(t, 6.5) < L * 0.9 and H > 10:
            doc.texte(X + L / 2, Y + H / 2 + 2.3, t, 6.5, couleur="#8a877f", aligne="centre")
    for a in p.placements:
        X, Y, L, H = x0 + a.x * e, y0 + a.y * e, a.longueur * e, a.largeur * e
        doc.rect(X, Y, L, H, remplir=COULEURS[(a.repere - 1) % len(COULEURS)], contour="#55524b", epaisseur=0.5)
        piece = (pieces or {}).get(a.repere)
        for enc in (piece.encoches if piece else ()):     # encoche (poteau, poutre…) : partie retirée
            ex, ey, el, ew = (enc.y, enc.x, enc.largeur, enc.longueur) if a.tournee else (enc.x, enc.y, enc.longueur, enc.largeur)
            doc.rect(X + ex * e, Y + ey * e, el * e, ew * e, remplir="#ffffff", contour="#c0392b", epaisseur=0.6)
            doc.hachures(X + ex * e, Y + ey * e, el * e, ew * e, pas=4, couleur="#e3a49c")
        l1 = f"{a.repere} · {a.nom}"
        l2 = f"{_fmt(a.longueur)} × {_fmt(a.largeur)}" + (" (t)" if a.tournee else "")
        taille = min(9.0, H / 3.2)
        while taille >= 5 and (largeur_texte(l1, taille, True) > L * 0.92 or largeur_texte(l2, taille * 0.9) > L * 0.92):
            taille -= 0.5
        if taille >= 5 and H >= taille * 2.6:
            doc.texte(X + L / 2, Y + H / 2 - taille * 0.25, l1, taille, gras=True, aligne="centre")
            doc.texte(X + L / 2, Y + H / 2 + taille * 0.95, l2, taille * 0.9, couleur="#4b4943", aligne="centre")
        else:
            t = str(a.repere)
            taille = min(8.0, H * 0.7, L / (len(t) * 0.6))
            if taille >= 3.5:
                doc.texte(X + L / 2, Y + H / 2 + taille * 0.35, t, taille, gras=True, aligne="centre")
    if m.veinage:
        doc.texte(x0 + lx, y0 - 4, "sens du fil ->", 7.5, couleur="#8a6a3f", aligne="droite")
    return y0 + ly


def _croquis_piece(doc, rep, pc, x0, y0, larg, haut):
    """Une pièce entaillée dessinée à l'échelle, avec ses cotes et la liste de ses encoches."""
    from .encoches import contours
    L, W = pc.longueur, pc.largeur
    doc.texte(x0, y0 + 10, f"{rep} · {pc.nom} × {pc.quantite}", 9, gras=True)
    doc.texte(x0, y0 + 21, f"{pc.materiau.code} · {_fmt(L)} × {_fmt(W)} × {_fmt(pc.epaisseur)} · {pc.caisson}", 7.5,
              couleur="#5f5d57")
    zone_h = haut - 110
    e = min((larg - 40) / L, zone_h / W)
    ox, oy = x0 + 30, y0 + 34
    # le côté arrière de la pièce (y = largeur) est en haut du croquis
    P = lambda x, y: (ox + x * e, oy + (W - y) * e)
    for enc in pc.encoches:
        X, Y = P(enc.x, enc.y + enc.largeur)
        doc.hachures(X, Y, enc.longueur * e, enc.largeur * e, pas=4, couleur="#e3a49c")
    boucles = contours(L, W, pc.encoches)
    for i, b in enumerate(boucles):
        doc.polygone([P(*q) for q in b], remplir="#e8f1fb" if i == 0 else "#ffffff", contour="#1f5fa8", epaisseur=0.9)
    # noms des côtés de la pièce, puis cotes générales
    r0, rL, ry0, ryW = pc.encoches[0].reperes
    doc.texte(ox + L * e / 2, oy - 3, ryW, 6.5, couleur="#8a877f", aligne="centre")
    doc.texte(ox + L * e / 2, oy + W * e + 20, ry0, 6.5, couleur="#8a877f", aligne="centre")
    doc.texte(ox - 4, oy + W * e / 2 + 12, r0, 6.5, couleur="#8a877f", aligne="droite")
    doc.texte(ox + L * e + 3, oy + W * e / 2 + 3, rL, 6.5, couleur="#8a877f")
    doc.texte(ox + L * e / 2, oy + W * e + 11, f"{_fmt(L)}", 7.5, gras=True, aligne="centre")
    doc.texte(ox - 4, oy + W * e / 2 + 3, f"{_fmt(W)}", 7.5, gras=True, aligne="droite")
    # cotes de chaque encoche, dans l'encoche
    for n, enc in enumerate(pc.encoches, 1):
        X, Y = P(enc.x + enc.longueur / 2, enc.y + enc.largeur / 2)
        doc.texte(X, Y + 3, f"E{n}", 7, gras=True, couleur="#c0392b", aligne="centre")
    y = oy + W * e + 32
    for n, enc in enumerate(pc.encoches, 1):
        t = f"E{n} : {enc.texte(L, W)}"
        while largeur_texte(t, 7) > larg and len(t) > 10:
            t = t[:-2]
        doc.texte(x0, y, t, 7, couleur="#7a2a20")
        y += 10
    if len(boucles) > 1:
        doc.texte(x0, y, "Découpe intérieure : à faire à la CNC ou à la scie sauteuse.", 7, couleur="#5f5d57")


def _texte_outil(outil, trait):
    if outil == "cnc":
        return f"CNC, fraise de {_fmt(trait)} mm (placement libre)"
    return f"scie à panneaux, disque de {_fmt(trait)} mm (coupes traversantes)"


def plans_pdf(projet, resultats, trait_scie, outil="scie"):
    """Renvoie les octets du PDF des plans de coupe."""
    r = projet.regles
    doc = DocumentPDF()
    date = datetime.date.today().strftime("%d/%m/%Y")
    pieces = dict(enumerate(projet.liste_coupe(), 1))
    entaillees = [(i, pc) for i, pc in pieces.items() if pc.encoches]
    pages_croquis = (len(entaillees) + 5) // 6
    total_pages = 1 + pages_croquis + sum(len(m.panneaux) for m in resultats)
    lignes_suite = []   # pages de suite si une liste de pièces déborde

    # --- page 1 : récapitulatif
    doc.page()
    _entete(doc, projet, "Plans de coupe — récapitulatif",
            f"{date} · {_texte_outil(outil, trait_scie)} · rognage {_fmt(r.rognage)} mm par bord · "
            f"chutes gardées à partir de {_fmt(r.chute_min)} mm"
            + (" · cotes de coupe avec épaisseur du chant retirée" if r.deduire_chant else ""))
    y = MARGE + 60
    colonnes = [(MARGE, "Matériau"), (MARGE + 250, "Panneau"), (MARGE + 360, "Nombre"),
                (MARGE + 440, "Pièces"), (MARGE + 520, "Utilisation")]
    for x, t in colonnes:
        doc.texte(x, y, t, 9, gras=True, couleur="#5f5d57")
    y += 6
    doc.rect(MARGE, y, LARGEUR_PAGE - 2 * MARGE, 0.01, contour="#cfcabe")
    for m in resultats:
        y += 18
        nb = sum(len(p.placements) for p in m.panneaux)
        for (x, _), t in zip(colonnes, [m.nom, f"{_fmt(m.longueur)} × {_fmt(m.largeur)}", str(len(m.panneaux)),
                                       str(nb), _pct(m.rendement)]):
            doc.texte(x, y, t, 10)
        if m.non_places:
            y += 14
            doc.texte(MARGE + 10, y, "Non placées (trop grandes) : " + ", ".join(
                f"{n[0]} {n[1]} {_fmt(n[2])} × {_fmt(n[3])}" for n in m.non_places), 8.5, couleur="#c0392b")
    y += 30
    doc.texte(MARGE, y, f"Total : {sum(len(m.panneaux) for m in resultats)} panneaux à débiter.", 10, gras=True)
    doc.texte(MARGE, y + 16, "(t) = pièce tournée de 90° sur le panneau. Les cotes affichées sur le plan sont "
              "celles de la pièce telle qu'elle est posée sur le panneau.", 8, couleur="#5f5d57")
    _pied(doc, 1, total_pages)

    # --- croquis des pièces entaillées (caissons devant un poteau, une poutre, un coffrage)
    numero = 1
    for k in range(pages_croquis):
        numero += 1
        doc.page()
        _entete(doc, projet, "Pièces entaillées — formes et cotes",
                "Caissons devant un poteau, une poutre ou un coffrage · cotes en mm, pièce finie · "
                "hachuré = à retirer · les côtés de la pièce sont nommés autour du croquis (vue de face du caisson)")
        for j, (rep, pc) in enumerate(entaillees[6 * k: 6 * k + 6]):
            bx = MARGE + (j % 3) * (LARGEUR_PAGE - 2 * MARGE) / 3
            by = MARGE + 50 + (j // 3) * 255
            _croquis_piece(doc, rep, pc, bx, by, (LARGEUR_PAGE - 2 * MARGE) / 3 - 14, 240)
        _pied(doc, numero, total_pages)

    # --- un panneau par page
    for m in resultats:
        for p in m.panneaux:
            numero += 1
            doc.page()
            _entete(doc, projet, f"{m.nom} — panneau {p.numero} / {len(m.panneaux)}",
                    f"Panneau {_fmt(m.longueur)} × {_fmt(m.largeur)} × {_fmt(m.epaisseur)} · {len(p.placements)} pièces · "
                    f"utilisé {_pct(p.rendement)} · {_texte_outil(outil, trait_scie)} · rognage {_fmt(r.rognage)} mm"
                    + (" · fil imposé" if m.veinage else ""))
            bas = _dessiner_panneau(doc, m, p, r.rognage, MARGE, MARGE + 50, LARGEUR_PAGE - 2 * MARGE, 330, pieces)
            # liste des pièces regroupées, sur deux colonnes
            groupes = {}
            for a in p.placements:
                g = groupes.setdefault(a.repere, [a, 0])
                g[1] += 1
            lignes = []
            for rep in sorted(groupes):
                a, q = groupes[rep]
                L, W = (a.largeur, a.longueur) if a.tournee else (a.longueur, a.largeur)
                lignes.append((str(rep), f"{a.nom} × {q} — {_fmt(L)} × {_fmt(W)} — {a.caissons}"))
            y = bas + 18
            doc.texte(MARGE, y, "Pièces (cotes de la pièce)", 8.5, gras=True, couleur="#5f5d57")
            y += 4
            par_col = max(1, int((HAUTEUR_PAGE - 30 - y) // 11))
            col_l = (LARGEUR_PAGE - 2 * MARGE) / 2
            for i, (rep, t) in enumerate(lignes[:2 * par_col]):
                cx = MARGE + (i // par_col) * col_l
                cy = y + 11 * (i % par_col + 1)
                doc.texte(cx, cy, rep, 7.5, gras=True)
                while largeur_texte(t, 7.5) > col_l - 30 and len(t) > 10:
                    t = t[:-2]
                doc.texte(cx + 20, cy, t, 7.5)
            if len(lignes) > 2 * par_col:
                doc.texte(LARGEUR_PAGE - MARGE, HAUTEUR_PAGE - 26,
                          f"+ {len(lignes) - 2 * par_col} autres pièces : voir la liste de coupe", 7.5,
                          couleur="#c0392b", aligne="droite")
            _pied(doc, numero, total_pages)
    return doc.octets()
