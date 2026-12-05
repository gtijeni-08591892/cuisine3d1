"""Encoches : un caisson posé devant un poteau, une poutre ou un coffrage est entaillé à la forme de l'obstacle.

Repère du caisson (vu de face) : x de la gauche vers la droite (0 à largeur), y du bas vers le haut
(0 à hauteur, bas du caisson sans les pieds), p = profondeur prise par l'obstacle depuis l'arrière du caisson
(fond compris).

Chaque pièce touchée reçoit une ou plusieurs Encoche (rectangle retiré, dans le repère de la pièce :
x le long de la longueur, y le long de la largeur). Si l'encoche coupe la pièce sur toute sa largeur,
la pièce est coupée en deux pièces.
"""
from dataclasses import dataclass, replace

from .pieces import arrondi

MINI = 0.5            # en dessous (mm), on ne retire rien


@dataclass(frozen=True)
class Obstacle:
    """Obstacle dans le repère du caisson (voir l'en-tête du module)."""
    x0: float
    x1: float
    y0: float
    y1: float
    p: float
    nom: str = "obstacle"


@dataclass(frozen=True)
class Encoche:
    """Rectangle retiré d'une pièce : x, y = coin le plus près de l'origine de la pièce."""
    x: float
    y: float
    longueur: float
    largeur: float
    obstacle: str = ""
    reperes: tuple = ("bout 0", "bout L", "bord 0", "bord W")   # noms des côtés x=0, x=L, y=0, y=W

    def bords(self, L: float, W: float) -> list:
        """Côtés de la pièce que l'encoche touche : x0, xL (petits côtés), y0, yW (grands côtés)."""
        b = []
        if self.x <= MINI:
            b.append("x0")
        if self.x + self.longueur >= L - MINI:
            b.append("xL")
        if self.y <= MINI:
            b.append("y0")
        if self.y + self.largeur >= W - MINI:
            b.append("yW")
        return b

    def texte(self, L: float, W: float) -> str:
        """Description pour l'atelier : dimensions et position depuis les bords de la pièce."""
        r0, rL, ry0, ryW = self.reperes
        dims = f"{self.longueur:g} × {self.largeur:g} mm"
        b = self.bords(L, W)
        nomme = {"x0": r0, "xL": rL, "y0": ry0, "yW": ryW}
        pos = []
        if "x0" not in b and "xL" not in b:
            pos.append(f"à {self.x:g} du côté {r0}")
        if "y0" not in b and "yW" not in b:
            pos.append(f"à {self.y:g} du côté {ry0}")
        if not b:
            ou = "découpe intérieure"
        elif len(b) == 2 and {"x0", "xL"} & set(b) and {"y0", "yW"} & set(b):
            ou = "encoche dans le coin " + "-".join(nomme[k] for k in b)
        else:
            ou = "encoche sur le côté " + " et ".join(nomme[k] for k in b)
        return f"{dims}, {ou}" + (" " + ", ".join(pos) if pos else "") + (f" ({self.obstacle})" if self.obstacle else "")


def _dans(t, x0, x1, y0, y1) -> bool:
    return x0 - 0.01 <= t.x <= x1 + 0.01 and y0 - 0.01 <= t.y <= y1 + 0.01


REPERES = {"Côté": ("bas", "haut", "avant", "arrière"), "Fond": ("bas", "haut", "gauche", "droite")}
REPERES_HORIZ = ("gauche", "droite", "avant", "arrière")


def reperes_de(nom):
    for cle, v in REPERES.items():
        if nom.startswith(cle):
            return v
    return REPERES_HORIZ


def entailler(piece, x0, x1, y0, y1, obstacle=""):
    """Retire le rectangle [x0, x1] × [y0, y1] de la pièce. Renvoie la liste des pièces qui restent."""
    L, W = piece.longueur, piece.largeur
    x0, x1, y0, y1 = max(0.0, x0), min(L, x1), max(0.0, y0), min(W, y1)
    if x1 - x0 < MINI or y1 - y0 < MINI:
        return [piece]
    plein_y, plein_x = y0 <= MINI and y1 >= W - MINI, x0 <= MINI and x1 >= L - MINI
    if plein_x and plein_y:
        return []                                     # la pièce disparaît
    if plein_y or plein_x:                            # coupée en deux le long de x (ou de y)
        res = []
        morceaux = [(0.0, x0), (x1, L)] if plein_y else [(0.0, y0), (y1, W)]
        bons = [(a, b) for a, b in morceaux if b - a >= MINI]
        for k, (a, b) in enumerate(bons, 1):
            nom = piece.nom + (f" (partie {k}/{len(bons)})" if len(bons) > 1 else " (raccourcie)" if plein_y else " (moins large)")
            if plein_y:
                enc = tuple(replace(e, x=arrondi(e.x - a)) for e in piece.encoches if e.x >= a - 0.01 and e.x + e.longueur <= b + 0.01)
                trous = tuple(replace(t, x=arrondi(t.x - a)) for t in piece.percages if a + 1 <= t.x <= b - 1)
                res.append(replace(piece, nom=nom, longueur=arrondi(b - a), encoches=enc, percages=trous))
            else:
                enc = tuple(replace(e, y=arrondi(e.y - a)) for e in piece.encoches if e.y >= a - 0.01 and e.y + e.largeur <= b + 0.01)
                trous = tuple(replace(t, y=arrondi(t.y - a)) for t in piece.percages if a + 1 <= t.y <= b - 1)
                res.append(replace(piece, nom=nom, largeur=arrondi(b - a), encoches=enc, percages=trous))
        return res
    enc = Encoche(arrondi(x0), arrondi(y0), arrondi(x1 - x0), arrondi(y1 - y0), obstacle, reperes_de(piece.nom))
    trous = tuple(t for t in piece.percages if not _dans(t, x0, x1, y0, y1))
    return [replace(piece, encoches=piece.encoches + (enc,), percages=trous)]


def _sur(pieces, nom, fn):
    res = []
    for p in pieces:
        res += fn(p) if p.nom == nom or p.nom.startswith(nom + " (") else [p]
    return res


def entailler_caisson(c, pieces, r):
    """Applique les obstacles du caisson c (liste c.obstacles) à ses pièces de corps."""
    obstacles = [o for o in getattr(c, "obstacles", ()) if o.p > MINI and o.x1 - o.x0 > MINI and o.y1 - o.y0 > MINI]
    if not obstacles:
        return pieces
    e, fe = r.caisson.epaisseur, r.fond.epaisseur
    L, H = c.largeur, c.hauteur
    pi = c.profondeur_pieces(r)
    lt = r.largeur_traverse
    # les deux côtés deviennent des pièces séparées (gauche, droite)
    res = []
    for p in pieces:
        if p.nom == "Côté" and p.quantite == 2:
            res += [replace(p, nom="Côté gauche", quantite=1), replace(p, nom="Côté droit", quantite=1)]
        else:
            res.append(p)
    pieces = res
    for o in obstacles:
        pp = o.p - fe                      # profondeur prise dans les côtés, le dessous, le dessus…
        nom = o.nom

        def cote(x_a, x_b):
            def f(p):
                if pp <= MINI or not (o.x0 < x_b and o.x1 > x_a):
                    return [p]
                return entailler(p, o.y0, o.y1, pi - pp, pi, nom)   # x = hauteur, y = profondeur depuis l'avant
            return f
        pieces = _sur(pieces, "Côté gauche", cote(0, e))
        pieces = _sur(pieces, "Côté droit", cote(L - e, L))

        def horizontale(y_a, y_b, d0, d1):
            """Pièce horizontale entre les côtés, de y_a à y_b en hauteur, de d0 à d1 en profondeur (depuis l'avant)."""
            def f(p):
                if pp <= MINI or not (o.y0 < y_b and o.y1 > y_a):
                    return [p]
                return entailler(p, o.x0 - e, o.x1 - e, pi - pp - d0, d1 - d0, nom)
            return f
        pieces = _sur(pieces, "Dessous", horizontale(0, e, 0, pi))
        pieces = _sur(pieces, "Dessus", horizontale(H - e, H, 0, pi))
        pieces = _sur(pieces, "Traverse avant", horizontale(H - e, H, 0, lt))
        pieces = _sur(pieces, "Traverse arrière", horizontale(H - e, H, pi - lt, pi))

        def fond(p):                  # le fond est au dos : il est toujours découpé (x = hauteur, y = largeur)
            return entailler(p, o.y0, o.y1, o.x0, o.x1, nom)
        pieces = _sur(pieces, "Fond", fond)
    # tablettes : à leur hauteur de départ (réparties dans le caisson) ; celles qui sont dans la hauteur
    # d'un obstacle sont entaillées, les autres restent entières
    res = []
    for p in pieces:
        if p.nom != "Tablette":
            res.append(p)
            continue
        n, dx = p.quantite, e + r.jeu_tablette
        groupes = {}
        for k in range(1, n + 1):
            yk = e + k * (H - 2 * e) / (n + 1)
            morceaux = [replace(p, quantite=1)]
            for o in obstacles:
                pp = o.p - fe
                if pp > MINI and o.y0 - 20 <= yk <= o.y1 + 20:
                    morceaux = [m for q in morceaux for m in entailler(q, o.x0 - dx, o.x1 - dx, q.largeur - pp, q.largeur, o.nom)]
            for m in morceaux:
                cle = (m.nom, m.longueur, m.largeur, m.encoches)
                groupes[cle] = replace(m, quantite=groupes[cle].quantite + 1) if cle in groupes else m
        res += list(groupes.values())
    return res


def profondeur_prise(c, r, y_a=None, y_b=None) -> float:
    """Profondeur (mm, sans le fond) prise par les obstacles dans l'intérieur du caisson, entre y_a et y_b."""
    e, fe = r.caisson.epaisseur, r.fond.epaisseur
    y_a = e if y_a is None else y_a
    y_b = c.hauteur - e if y_b is None else y_b
    m = 0.0
    for o in getattr(c, "obstacles", ()):
        if o.y0 < y_b and o.y1 > y_a and o.x0 < c.largeur - e and o.x1 > e:
            m = max(m, o.p - fe)
    return max(0.0, m)


# ---------------------------------------------------------------- contour d'une pièce entaillée
def contours(L: float, W: float, encoches) -> list:
    """Contours fermés (listes de points) d'un rectangle L × W moins des rectangles : le contour
    extérieur et, s'il y en a, les découpes intérieures. Calcul sur la grille des bords."""
    xs = sorted({0.0, L, *[min(L, max(0.0, v)) for e in encoches for v in (e.x, e.x + e.longueur)]})
    ys = sorted({0.0, W, *[min(W, max(0.0, v)) for e in encoches for v in (e.y, e.y + e.largeur)]})

    def plein(i, j):
        if i < 0 or j < 0 or i >= len(xs) - 1 or j >= len(ys) - 1:
            return False
        cx, cy = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
        return not any(e.x < cx < e.x + e.longueur and e.y < cy < e.y + e.largeur for e in encoches)
    # arêtes orientées (matière à gauche), puis chaînage
    suivant = {}
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            if not plein(i, j):
                continue
            if not plein(i, j - 1):
                suivant.setdefault((xs[i], ys[j]), []).append((xs[i + 1], ys[j]))
            if not plein(i + 1, j):
                suivant.setdefault((xs[i + 1], ys[j]), []).append((xs[i + 1], ys[j + 1]))
            if not plein(i, j + 1):
                suivant.setdefault((xs[i + 1], ys[j + 1]), []).append((xs[i], ys[j + 1]))
            if not plein(i - 1, j):
                suivant.setdefault((xs[i], ys[j + 1]), []).append((xs[i], ys[j]))
    boucles = []
    while any(suivant.values()):
        depart = next(k for k, v in suivant.items() if v)
        boucle, pt = [depart], suivant[depart].pop()
        while pt != depart:
            boucle.append(pt)
            pt = suivant[pt].pop()
        # on retire les points alignés
        net = [q for k, q in enumerate(boucle)
               if not ((boucle[k - 1][0] == q[0] == boucle[(k + 1) % len(boucle)][0])
                       or (boucle[k - 1][1] == q[1] == boucle[(k + 1) % len(boucle)][1]))]
        boucles.append(net)
    boucles.sort(key=lambda b: -abs(sum(b[k][0] * b[k - 1][1] - b[k - 1][0] * b[k][1] for k in range(len(b)))))
    return boucles
