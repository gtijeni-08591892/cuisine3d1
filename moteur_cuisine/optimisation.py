"""Optimisation de la découpe sur panneaux (coupes guillotine, pour scie à panneaux et CNC).

Principe : chaque pièce est placée dans un rectangle libre d'un panneau ; le reste est
recoupé en deux rectangles par une coupe qui traverse tout le rectangle (coupe guillotine),
donc tout plan obtenu est réalisable à la scie à panneaux. Plusieurs stratégies sont
essayées et la meilleure est gardée (moins de panneaux, puis la plus grande chute).

Coordonnées en mm : x le long de la longueur du panneau (sens du fil), y le long de la largeur.
Les pièces sont placées à leurs cotes de COUPE (chant retiré si le projet le demande).
"""
from dataclasses import dataclass, field

from .pieces import arrondi


@dataclass(frozen=True)
class Placement:
    repere: int          # numéro de la ligne dans la liste de coupe
    nom: str
    caissons: str
    x: float
    y: float
    longueur: float      # dimension le long du panneau (x)
    largeur: float       # dimension en travers du panneau (y)
    tournee: bool        # True si la pièce a été tournée de 90°


@dataclass
class PanneauDecoupe:
    numero: int
    longueur: float
    largeur: float
    placements: list = field(default_factory=list)
    libres: list = field(default_factory=list)      # rectangles libres (x, y, l, w) = chutes

    @property
    def surface_pieces(self):
        return sum(p.longueur * p.largeur for p in self.placements)

    @property
    def rendement(self):
        return self.surface_pieces / (self.longueur * self.largeur)


@dataclass
class ResultatMateriau:
    code: str
    nom: str
    epaisseur: float
    longueur: float
    largeur: float
    veinage: bool
    panneaux: list
    non_places: list     # (repere, nom, longueur, largeur) des pièces trop grandes

    @property
    def rendement(self):
        if not self.panneaux:
            return 0.0
        total = sum(p.surface_pieces for p in self.panneaux)
        return total / (len(self.panneaux) * self.longueur * self.largeur)


def _placer(instances, longueur, largeur, rognage, trait, rotation, choix, coupe):
    """Une passe de placement. Renvoie (panneaux, non_places)."""
    ul, uw = longueur - 2 * rognage, largeur - 2 * rognage
    panneaux, non_places = [], []

    def candidats(a, b, tourne_ok):
        yield a, b, False
        if tourne_ok and a != b:
            yield b, a, True

    def meilleur(panneau, inst):
        best = None
        for i, (fx, fy, fl, fw) in enumerate(panneau.libres):
            for a, b, t in candidats(inst[3], inst[4], rotation and inst[5]):
                if a <= fl + 1e-6 and b <= fw + 1e-6:
                    if choix == "petit_cote":
                        score = (min(fl - a, fw - b), max(fl - a, fw - b))
                    else:  # "surface"
                        score = (fl * fw - a * b, min(fl - a, fw - b))
                    if best is None or score < best[0]:
                        best = (score, i, a, b, t)
        return best

    for inst in instances:
        repere, nom, caissons, a0, b0, tourne_ok = inst
        cible = None
        for p in panneaux:
            m = meilleur(p, inst)
            if m and (cible is None or m[0] < cible[1][0]):
                cible = (p, m)
        if cible is None:
            p = PanneauDecoupe(len(panneaux) + 1, longueur, largeur, libres=[(rognage, rognage, ul, uw)])
            m = meilleur(p, inst)
            if m is None:
                non_places.append((repere, nom, a0, b0))
                continue
            panneaux.append(p)
            cible = (p, m)
        p, (_, i, a, b, t) = cible
        fx, fy, fl, fw = p.libres.pop(i)
        p.placements.append(Placement(repere, nom, caissons, arrondi(fx), arrondi(fy), a, b, t))
        reste_l, reste_w = fl - a - trait, fw - b - trait
        # deux façons de couper le reste ; on choisit selon la règle
        if coupe == "court":
            coupe_en_long = reste_l < reste_w      # coupe sur l'axe du plus petit reste
        else:
            coupe_en_long = reste_l >= reste_w     # garde la plus grande chute d'un bloc
        if coupe_en_long:   # coupe parallèle à x sur toute la longueur du rectangle
            nouveaux = [(fx + a + trait, fy, reste_l, b), (fx, fy + b + trait, fl, reste_w)]
        else:               # coupe parallèle à y sur toute la largeur du rectangle
            nouveaux = [(fx + a + trait, fy, reste_l, fw), (fx, fy + b + trait, a, reste_w)]
        p.libres.extend(r for r in nouveaux if r[2] > 0.5 and r[3] > 0.5)
    return panneaux, non_places


def _placer_libre(instances, longueur, largeur, rognage, trait, rotation, choix):
    """Placement libre pour CNC (méthode des « rectangles maximaux ») : les pièces peuvent être
    imbriquées sans coupe traversante. Chaque pièce est gonflée d'un trait (diamètre de la fraise)
    pour garder l'écart, et la zone utile aussi, pour qu'une pièce puisse toucher le bord utile."""
    k = trait
    zone = (rognage, rognage, longueur - 2 * rognage + k, largeur - 2 * rognage + k)
    panneaux, non_places = [], []

    def meilleur(panneau, inst):
        best = None
        for i, (fx, fy, fl, fw) in enumerate(panneau.libres):
            for a, b, t in ((inst[3], inst[4], False), (inst[4], inst[3], True)):
                if t and (not (rotation and inst[5]) or a == b):
                    continue
                A, B = a + k, b + k
                if A <= fl + 1e-6 and B <= fw + 1e-6:
                    if choix == "petit_cote":
                        score = (min(fl - A, fw - B), max(fl - A, fw - B))
                    elif choix == "surface":
                        score = (fl * fw - A * B, min(fl - A, fw - B))
                    else:  # "bas_gauche"
                        score = (fy + B, fx)
                    if best is None or score < best[0]:
                        best = (score, i, a, b, t)
        return best

    def decouper(libres, rx, ry, rl, rw):
        nouveaux = []
        for (fx, fy, fl, fw) in libres:
            if rx >= fx + fl or rx + rl <= fx or ry >= fy + fw or ry + rw <= fy:
                nouveaux.append((fx, fy, fl, fw))
                continue
            if rx > fx:
                nouveaux.append((fx, fy, rx - fx, fw))
            if rx + rl < fx + fl:
                nouveaux.append((rx + rl, fy, fx + fl - rx - rl, fw))
            if ry > fy:
                nouveaux.append((fx, fy, fl, ry - fy))
            if ry + rw < fy + fw:
                nouveaux.append((fx, ry + rw, fl, fy + fw - ry - rw))
        nouveaux = [r for r in nouveaux if r[2] > 0.5 and r[3] > 0.5]
        garde = []
        for i, a in enumerate(nouveaux):   # on retire les rectangles contenus dans un autre
            contenu = False
            for j, b in enumerate(nouveaux):
                if i != j and b[0] <= a[0] + 1e-9 and b[1] <= a[1] + 1e-9 and \
                        a[0] + a[2] <= b[0] + b[2] + 1e-9 and a[1] + a[3] <= b[1] + b[3] + 1e-9:
                    if a != b or j < i:
                        contenu = True
                        break
            if not contenu:
                garde.append(a)
        return garde

    for inst in instances:
        repere, nom, caissons, a0, b0, _ = inst
        cible = None
        for p in panneaux:
            m = meilleur(p, inst)
            if m and (cible is None or m[0] < cible[1][0]):
                cible = (p, m)
        if cible is None:
            p = PanneauDecoupe(len(panneaux) + 1, longueur, largeur, libres=[zone])
            m = meilleur(p, inst)
            if m is None:
                non_places.append((repere, nom, a0, b0))
                continue
            panneaux.append(p)
            cible = (p, m)
        p, (_, i, a, b, t) = cible
        fx, fy, _, _ = p.libres[i]
        p.placements.append(Placement(repere, nom, caissons, arrondi(fx), arrondi(fy), a, b, t))
        p.libres = decouper(p.libres, fx, fy, a + k, b + k)

    # chutes à afficher : rectangles libres réels (sans le trait), sans chevauchement
    for p in panneaux:
        reels = sorted(((x, y, l - k, w - k) for (x, y, l, w) in p.libres if l - k > 0.5 and w - k > 0.5),
                       key=lambda r: -(r[2] * r[3]))
        choisis = []
        for r in reels:
            if all(r[0] >= c[0] + c[2] or r[0] + r[2] <= c[0] or r[1] >= c[1] + c[3] or r[1] + r[3] <= c[1]
                   for c in choisis):
                choisis.append(r)
        p.libres = choisis
    return panneaux, non_places


TRIS = {
    "surface": lambda i: (-(i[3] * i[4]), -max(i[3], i[4])),
    "grand_cote": lambda i: (-max(i[3], i[4]), -min(i[3], i[4])),
    "longueur": lambda i: (-i[3], -i[4]),
    "perimetre": lambda i: (-(i[3] + i[4]), -max(i[3], i[4])),
}


def optimiser_materiau(lignes, materiau, rognage, trait, rotation=True, guillotine=True):
    """lignes : [(repere, Piece)] d'un même matériau, aux cotes de coupe.
    guillotine=True : scie à panneaux (coupes traversantes) ; False : CNC (placement libre)."""
    instances = []
    for repere, p in lignes:
        for _ in range(p.quantite):
            instances.append((repere, p.nom, p.caisson, p.longueur_coupe, p.largeur_coupe,
                              not materiau.veinage))
    meilleur = None
    for nom_tri, cle in TRIS.items():
        ordre = sorted(instances, key=cle)
        variantes = ([(c, d) for c in ("petit_cote", "surface") for d in ("court", "long")] if guillotine
                     else [(c, None) for c in ("petit_cote", "surface", "bas_gauche")])
        for choix, coupe in variantes:
                if guillotine:
                    panneaux, non_places = _placer(ordre, materiau.longueur_brute, materiau.largeur_brute,
                                                   rognage, trait, rotation, choix, coupe)
                else:
                    panneaux, non_places = _placer_libre(ordre, materiau.longueur_brute, materiau.largeur_brute,
                                                         rognage, trait, rotation, choix)
                plus_grande_chute = max((l * w for p in panneaux[-1:] for (_, _, l, w) in p.libres), default=0)
                score = (len(non_places), len(panneaux), -plus_grande_chute)
                if meilleur is None or score < meilleur[0]:
                    meilleur = (score, panneaux, non_places)
    _, panneaux, non_places = meilleur
    return ResultatMateriau(materiau.code, materiau.nom, materiau.epaisseur, materiau.longueur_brute,
                            materiau.largeur_brute, materiau.veinage, panneaux, non_places)


OUTILS = ("scie", "cnc")


def optimiser(projet, trait_scie=None, rotation=True, outil="scie"):
    """Plans de coupe de tout le projet, un résultat par matériau.
    outil "scie" : scie à panneaux, trait = épaisseur du disque, coupes guillotine.
    outil "cnc"  : défonceuse CNC, trait = diamètre de la fraise, placement libre."""
    if outil not in OUTILS:
        raise ValueError(f"outil de coupe inconnu « {outil} » (choix : scie, cnc)")
    r = projet.regles
    defaut = r.trait_scie if outil == "scie" else r.diametre_fraise
    trait = defaut if trait_scie is None else float(trait_scie)
    maxi = 20 if outil == "scie" else 30
    if trait < 0 or trait > maxi:
        nom = "épaisseur du disque" if outil == "scie" else "diamètre de la fraise"
        raise ValueError(f"{nom} invalide (entre 0 et {maxi} mm)")
    par_materiau = {}
    for i, p in enumerate(projet.liste_coupe(), 1):
        par_materiau.setdefault(p.materiau.code, (p.materiau, []))[1].append((i, p))
    return [optimiser_materiau(lignes, mat, r.rognage, trait, rotation, guillotine=(outil == "scie"))
            for mat, lignes in par_materiau.values()]


def verifier(resultat, rognage, trait):
    """Contrôle indépendant d'un plan : renvoie la liste des problèmes (vide si tout est bon)."""
    pb = []
    for p in resultat.panneaux:
        for a in p.placements:
            if (a.x < rognage - 1e-6 or a.y < rognage - 1e-6 or
                    a.x + a.longueur > p.longueur - rognage + 1e-6 or a.y + a.largeur > p.largeur - rognage + 1e-6):
                pb.append(f"panneau {p.numero} : {a.nom} sort de la zone utile")
            if resultat.veinage and a.tournee:
                pb.append(f"panneau {p.numero} : {a.nom} tournée alors que le fil est imposé")
        pl = p.placements
        for i in range(len(pl)):
            for j in range(i + 1, len(pl)):
                a, b = pl[i], pl[j]
                separes = (a.x + a.longueur + trait <= b.x + 1e-6 or b.x + b.longueur + trait <= a.x + 1e-6 or
                           a.y + a.largeur + trait <= b.y + 1e-6 or b.y + b.largeur + trait <= a.y + 1e-6)
                if not separes:
                    pb.append(f"panneau {p.numero} : {a.nom} et {b.nom} se chevauchent ou trait de scie manquant")
    return pb
