"""Caissons paramétriques.

Construction de base (à adapter aux règles de l'atelier) :
- caisson sans cadre, côtés pleine hauteur, dessous (et dessus) entre les côtés ;
- fond de 6 mm vissé en applique à l'arrière (couvre toute la largeur et la hauteur) ;
- façades en recouvrement total, joint `jeu_facade` entre elles ;
- tiroirs sur coulisses latérales.
"""
from .pieces import Piece, Article, Message, Chants, Trou, arrondi, ERREUR, AVERTISSEMENT
from .regles import Regles
from .encoches import entailler_caisson, entailler, profondeur_prise


def nb_charnieres(hauteur_porte: float) -> int:
    if hauteur_porte <= 900:
        return 2
    if hauteur_porte <= 1500:
        return 3
    if hauteur_porte <= 2000:
        return 4
    return 5


# ---------------------------------------------------------------- perçages
def _repartir(n, debut, fin):
    if n <= 0:
        return []
    if n == 1:
        return [arrondi((debut + fin) / 2)]
    pas = (fin - debut) / (n - 1)
    return [arrondi(debut + i * pas) for i in range(n)]


def motif_joint(tourillons, vis, profondeur, r: Regles):
    """Positions (le long de la profondeur) et genre (« T » tourillon, « V » vis) d'un joint.
    Le motif est symétrique avant / arrière : le côté gauche et le côté droit sont identiques."""
    n = tourillons + vis
    pos = _repartir(n, r.marge_percage, profondeur - r.marge_percage)
    genres = [None] * n
    for i in range(n // 2):
        g = "T" if i % 2 == 0 else "V"
        genres[i] = genres[n - 1 - i] = g
    if n % 2:
        genres[n // 2] = "T" if (n // 2) % 2 == 0 else "V"
    if genres.count("T") != tourillons:          # répartition non symétrique possible : simple
        genres = ["T"] * tourillons + ["V"] * vis
    return list(zip(pos, genres))


def trous_face(x, motif, r: Regles, ep):
    """Trous dans la face d'un côté, sur la ligne x (milieu de l'épaisseur de la pièce assemblée)."""
    t = []
    for y, g in motif:
        if g == "T":
            t.append(Trou(x, y, r.tourillon_diametre, r.tourillon_prof_face, "tourillon"))
        else:
            t.append(Trou(x, y, r.confirmat_diametre_face, ep, "confirmat"))   # traversant
    return t


def trous_chant(longueur, motif, r: Regles):
    """Trous dans les deux bouts d'un dessous, dessus ou traverse."""
    t = []
    for chant, x in (("x0", 0.0), ("xL", longueur)):
        for y, g in motif:
            if g == "T":
                t.append(Trou(x, y, r.tourillon_diametre, r.tourillon_prof_chant, "tourillon", chant))
            else:
                t.append(Trou(x, y, r.confirmat_diametre_chant, r.confirmat_prof_chant, "confirmat", chant))
    return t


def trous_charnieres(longueur, n, r: Regles, bord=None):
    """Godets de charnières le long d'un bord (y = distance du bord), répartis sur la longueur."""
    y = r.charniere_bord if bord is None else bord
    return [Trou(x, y, r.charniere_diametre, r.charniere_profondeur, "charnière")
            for x in _repartir(n, r.charniere_bout, longueur - r.charniere_bout)]


def longueur_coulisse(r: Regles, profondeur_interieure: float):
    """Plus longue coulisse standard qui entre dans le caisson, sinon None."""
    possibles = [c for c in r.longueurs_coulisses
                 if c <= profondeur_interieure - r.jeu_arriere_coulisse]
    return max(possibles) if possibles else None


def piece_entre_dans_panneau(p: Piece, r: Regles) -> bool:
    m = p.materiau
    utile_l = m.longueur_brute - 2 * r.rognage
    utile_w = m.largeur_brute - 2 * r.rognage
    if p.longueur <= utile_l and p.largeur <= utile_w:
        return True
    if not m.veinage and p.largeur <= utile_l and p.longueur <= utile_w:
        return True
    return False


def avec_chants(pieces, r: Regles):
    """Ajoute l'épaisseur de chant à chaque pièce qui en a (façade ou caisson)."""
    from dataclasses import replace
    res = []
    for p in pieces:
        if p.chants.code() == "0000":
            res.append(p)
        else:
            ep = r.chant_facade if p.materiau is r.facade else r.chant_caisson
            res.append(replace(p, ep_chant=ep, deduire_chant=r.deduire_chant))
    return res


class Caisson:
    type_nom = "Caisson"
    a_pieds = False
    suspendu = False
    traverses_haut = False  # True = traverses au lieu d'un dessus plein

    def __init__(self, repere: str, largeur: float, hauteur: float, profondeur: float,
                 portes: int = 0, tablettes: int = 0):
        if not repere:
            raise ValueError("Chaque caisson doit avoir un repère (ex. B1)")
        for nom, v in (("portes", portes), ("tablettes", tablettes)):
            if not isinstance(v, int) or v < 0:
                raise ValueError(f"{repere} : nombre de {nom} invalide ({v})")
        self.repere = repere
        self.largeur = float(largeur)
        self.hauteur = float(hauteur)
        self.profondeur = float(profondeur)
        self.portes = portes
        self.tablettes = tablettes
        self.obstacles = []      # Obstacle (moteur_cuisine.encoches) : poteau, poutre, coffrage à contourner
        # Niches d'appareils encastrés (four, micro-ondes, réfrigérateur intégrable…) :
        # {"y0": bas de la niche depuis le bas du caisson, "h": hauteur, "l": largeur utile, "nom": "four FE1"}
        self.niches = []

    # --- géométrie -------------------------------------------------------
    def profondeur_pieces(self, r: Regles) -> float:
        return arrondi(self.profondeur - r.fond.epaisseur)

    def largeur_interieure(self, r: Regles) -> float:
        return arrondi(self.largeur - 2 * r.caisson.epaisseur)

    def dimensions_portes(self, r: Regles):
        """(largeur, hauteur) d'une porte, ou None s'il n'y a pas de porte."""
        if self.portes == 0:
            return None
        n = self.portes
        if self.niches:                      # avec une niche : la plus haute des portes
            z = [h for _, h, bandeau in self.zones_facade(r) if not bandeau]
            if not z:
                return None
            return (arrondi(self.largeur / n - r.jeu_facade), max(z))
        return (arrondi(self.largeur / n - r.jeu_facade), arrondi(self.hauteur - r.jeu_facade))

    # --- niches d'appareils encastrés -----------------------------------------
    def zones_facade(self, r: Regles):
        """Façades autour des niches : [(y0, hauteur de la façade, bandeau)] du bas vers le haut.
        Une zone de moins de 250 mm reçoit un bandeau fixe (sans charnière) au lieu de portes."""
        if not self.niches:
            return [(0.0, arrondi(self.hauteur - r.jeu_facade), False)] if self.portes else []
        pris = sorted((max(0.0, n["y0"]), min(self.hauteur, n["y0"] + n["h"])) for n in self.niches)
        zones, y = [], 0.0
        for a, b in pris:
            if a - y > 1:
                zones.append((y, a))
            y = max(y, b)
        if self.hauteur - y > 1:
            zones.append((y, self.hauteur))
        res = []
        for a, b in zones:
            h = arrondi(b - a - r.jeu_facade)
            if h >= 40:
                res.append((arrondi(a), h, h < 250 or not self.portes))
        return res

    def nb_tablettes_fixes(self, r: Regles) -> int:
        """Tablettes fixes sous et sur les niches (une seule entre deux niches empilées)."""
        e = r.caisson.epaisseur
        hauteurs = {round(y) for n in self.niches for y in (n["y0"], n["y0"] + n["h"]) if e + 1 < y < self.hauteur - e - 1}
        return len(hauteurs)

    def _pieces_niches(self, r: Regles):
        """Tablettes fixes au-dessus et au-dessous de chaque niche, joues si la niche est plus étroite."""
        c, rep, e = r.caisson, self.repere, r.caisson.epaisseur
        pi, li = self.profondeur_pieces(r), self.largeur_interieure(r)
        n_fixes, joues = self.nb_tablettes_fixes(r), []
        for n in self.niches:
            if li - n["l"] > 30:                       # niche plus étroite que l'intérieur : deux joues
                joues.append(arrondi(n["h"]))
        pieces = []
        if n_fixes:
            pieces.append(Piece("Tablette fixe (niche)", c, li, pi, n_fixes, Chants.avant(), rep))
        for h in joues:
            pieces.append(Piece("Joue de niche", c, h, pi, 2, Chants.avant(), rep))
        for n in self.niches:            # réfrigérateur intégrable : sa façade, assortie aux portes
            if n.get("facade"):
                pieces.append(Piece("Façade d'appareil intégré", r.facade, arrondi(n["h"] - r.jeu_facade),
                                    arrondi(self.largeur - r.jeu_facade), 1, Chants.tous(), rep))
        return pieces

    # --- pièces ----------------------------------------------------------
    def _corps(self, r: Regles):
        c, rep = r.caisson, self.repere
        pi, li = self.profondeur_pieces(r), self.largeur_interieure(r)
        h, e = arrondi(self.hauteur), c.epaisseur
        tpj, vpj = self.par_joint(r)
        joint = motif_joint(tpj, vpj, pi, r)
        tb, vb = r.tourillons_par_bout_traverse, r.vis_par_bout_traverse
        lt = r.largeur_traverse
        # traverse avant : tourillon côté avant, vis derrière ; traverse arrière : l'inverse
        tr_av = list(zip(_repartir(tb + vb, 20, lt - 20), ["T"] * tb + ["V"] * vb))
        tr_ar = [(lt - y, g) for y, g in tr_av]
        trous_cote = trous_face(e / 2, joint, r, e)
        if self.traverses_haut:
            trous_cote += trous_face(h - e / 2, tr_av, r, e)
            trous_cote += trous_face(h - e / 2, [(pi - lt + y, g) for y, g in tr_ar], r, e)
        else:
            trous_cote += trous_face(h - e / 2, joint, r, e)
        if self.tablettes:
            for x in range(int(e + r.taquet_marge), int(h - e - r.taquet_marge) + 1, int(r.taquet_pas)):
                for y in (r.taquet_recul, pi - r.taquet_recul):
                    trous_cote.append(Trou(float(x), y, r.taquet_diametre, r.taquet_profondeur, "taquet"))
        pieces = [
            Piece("Côté", c, h, pi, 2, Chants.avant(), rep, percages=tuple(trous_cote)),
            Piece("Dessous", c, li, pi, 1, Chants.avant(), rep, percages=tuple(trous_chant(li, joint, r))),
        ]
        if self.traverses_haut:
            pieces += [
                Piece("Traverse avant", c, li, lt, 1, Chants.avant(), rep, percages=tuple(trous_chant(li, tr_av, r))),
                Piece("Traverse arrière", c, li, lt, 1, Chants(), rep, percages=tuple(trous_chant(li, tr_ar, r))),
            ]
        else:
            pieces.append(Piece("Dessus", c, li, pi, 1, Chants.avant(), rep, percages=tuple(trous_chant(li, joint, r))))
        pieces.append(Piece("Fond", r.fond, arrondi(self.hauteur), arrondi(self.largeur), 1, Chants(), rep))
        if self.tablettes:
            pieces.append(Piece("Tablette", c, arrondi(li - 2 * r.jeu_tablette),
                                arrondi(pi - r.retrait_tablette), self.tablettes, Chants.avant(), rep))
        if self.niches:                                 # appareils encastrés : façades autour des niches
            if not any(h >= 350 and not b for _, h, b in self.zones_facade(r)):
                pieces = [p for p in pieces if p.nom != "Tablette"]      # pas de place pour des tablettes réglables
            pieces += self._pieces_niches(r)
            larg = arrondi(self.largeur / max(1, self.portes) - r.jeu_facade)
            for _, h, bandeau in self.zones_facade(r):
                if bandeau:
                    pieces.append(Piece("Bandeau (façade fixe)", r.facade, arrondi(self.largeur - r.jeu_facade), h, 1,
                                        Chants.tous(), rep))
                else:
                    pieces.append(Piece("Porte", r.facade, h, larg, self.portes, Chants.tous(), rep,
                                        percages=tuple(trous_charnieres(h, nb_charnieres(h), r))))
            return pieces
        d = self.dimensions_portes(r)
        if d:
            largeur, hauteur = d
            # veinage vertical : longueur = hauteur de la porte
            pieces.append(Piece("Porte", r.facade, hauteur, largeur, self.portes, Chants.tous(), rep,
                                percages=tuple(trous_charnieres(hauteur, nb_charnieres(hauteur), r))))
        return pieces

    def pieces(self, r: Regles):
        return avec_chants(entailler_caisson(self, self._corps(r), r), r)

    # --- quincaillerie ---------------------------------------------------
    def par_joint(self, r: Regles):
        """(tourillons, vis) pour un joint dessous/dessus contre un côté."""
        return r.tourillons_par_joint, r.vis_par_joint

    def assemblage(self, r: Regles):
        """(tourillons, vis) pour assembler le corps du caisson."""
        joints = 4 if not self.traverses_haut else 2        # dessous (+ dessus) : 2 joints chacun
        bouts = 4 if self.traverses_haut else 0             # 2 traverses × 2 bouts
        tpj, vpj = self.par_joint(r)
        tour = joints * tpj + bouts * r.tourillons_par_bout_traverse
        vis = joints * vpj + bouts * r.vis_par_bout_traverse
        return tour, vis

    def quincaillerie(self, r: Regles):
        rep, art = self.repere, []
        tour, vis = self.assemblage(r)
        art.append(Article("TOU-8x30", r.tourillon, tour, rep))
        art.append(Article("CONF-7x50", r.vis_assemblage, vis, rep))
        if self.niches:
            zones = [h for _, h, bandeau in self.zones_facade(r) if not bandeau]
            if zones and self.portes:
                art.append(Article("CHA-110", "Charnière invisible 110°", sum(nb_charnieres(h) for h in zones) * self.portes, rep))
                art.append(Article("POI-STD", "Poignée", len(zones) * self.portes, rep))
            n_fixes = self.nb_tablettes_fixes(r)
            if n_fixes:
                art.append(Article("CONF-7x50", "Vis d'assemblage (tablettes fixes de niche)", 4 * n_fixes, rep))
        else:
            d = self.dimensions_portes(r)
            if d:
                art.append(Article("CHA-110", "Charnière invisible 110°",
                                   nb_charnieres(d[1]) * self.portes, rep))
                art.append(Article("POI-STD", "Poignée", self.portes, rep))
        if self.tablettes:
            art.append(Article("TAQ-5", "Taquet de tablette 5 mm", 4 * self.tablettes, rep))
        if self.a_pieds:
            art.append(Article("PIE-REG", f"Pied réglable {r.hauteur_pieds:g} mm", 4 if self.largeur <= 900 else 6, rep))
        if self.suspendu:
            art.append(Article("SUS-REG", "Attache de suspension réglable (paire)", 1, rep))
        return art

    # --- contrôles -------------------------------------------------------
    def controles(self, r: Regles):
        rep, msgs = self.repere, []
        if self.largeur < r.largeur_min_caisson:
            msgs.append(Message(ERREUR, rep, f"largeur {self.largeur:g} mm inférieure au minimum "
                                             f"({r.largeur_min_caisson:g} mm)"))
        if self.hauteur <= 2 * r.caisson.epaisseur:
            msgs.append(Message(ERREUR, rep, f"hauteur {self.hauteur:g} mm trop petite"))
        if self.profondeur <= r.fond.epaisseur + r.retrait_tablette:
            msgs.append(Message(ERREUR, rep, f"profondeur {self.profondeur:g} mm trop petite"))
        li = self.largeur_interieure(r)
        for n in sorted(self.niches, key=lambda n: n["y0"]):
            if n["y0"] < -0.5 or n["y0"] + n["h"] > self.hauteur + 0.5:
                msgs.append(Message(ERREUR, rep, f"{n['nom']} : sa niche ({n['h']:g} mm à {n['y0']:g} mm du bas) sort du "
                                                 f"caisson de {self.hauteur:g} mm de haut"))
            if n["l"] > li + 0.5:
                msgs.append(Message(ERREUR, rep, f"{n['nom']} : niche de {n['l']:g} mm de large pour {li:g} mm à l'intérieur "
                                                 f"du caisson ; il faut un caisson plus large"))
        ns = sorted(self.niches, key=lambda n: n["y0"])
        for a, b in zip(ns, ns[1:]):
            if a["y0"] + a["h"] > b["y0"] + 0.5:
                msgs.append(Message(ERREUR, rep, f"{a['nom']} et {b['nom']} se chevauchent dans le caisson"))
        for o in self.obstacles:
            if o.p >= self.profondeur - 1:
                msgs.append(Message(ERREUR, rep, f"{o.nom} : il prend {o.p:g} mm de profondeur pour un caisson de "
                                                 f"{self.profondeur:g} mm (décale le caisson, ou passe-le devant)"))
        if msgs:
            return msgs  # inutile de contrôler des pièces impossibles
        for n in self.niches:
            msgs.append(Message(AVERTISSEMENT, rep, f"niche pour {n['nom']} : {n['l']:g} × {n['h']:g} mm, à {n['y0']:g} mm du bas "
                                                    f"du caisson (tablettes fixes et façades adaptées dans la liste de coupe)"))
        for o in self.obstacles:
            msgs.append(Message(AVERTISSEMENT, rep,
                                f"entaillé pour {o.nom} : {o.x1 - o.x0:g} mm de large × {o.y1 - o.y0:g} mm de haut × "
                                f"{o.p:g} mm de profondeur (de {o.x0:g} à {o.x1:g} mm depuis la gauche) ; "
                                "cotes des encoches dans la liste de coupe"))

        d = self.dimensions_portes(r)
        if self.portes == 1 and self.largeur > r.largeur_max_une_porte:
            msgs.append(Message(ERREUR, rep, f"{self.largeur:g} mm de large avec 1 seule porte : 2 portes "
                                             f"obligatoires au-delà de {r.largeur_max_une_porte:g} mm"))
        elif d and d[0] > r.largeur_max_porte:
            msgs.append(Message(AVERTISSEMENT, rep,
                                f"porte de {d[0]:g} mm de large (max conseillé {r.largeur_max_porte:g} mm) "
                                f": risque de voilage, prévoir 2 portes"))
        if self.tablettes and self.largeur_interieure(r) > r.portee_max_tablette:
            msgs.append(Message(AVERTISSEMENT, rep,
                                f"tablette de {self.largeur_interieure(r):g} mm de portée "
                                f"(max conseillé {r.portee_max_tablette:g} mm) : risque de flèche"))
        for p in self.pieces(r):
            if p.longueur <= 0 or p.largeur <= 0:
                msgs.append(Message(ERREUR, rep, f"{p.nom} : dimension nulle ou négative "
                                                 f"({p.longueur:g} × {p.largeur:g})"))
            elif not piece_entre_dans_panneau(p, r):
                msgs.append(Message(ERREUR, rep, f"{p.nom} {p.longueur:g} × {p.largeur:g} mm ne tient pas "
                                                 f"dans un panneau {p.materiau.code}"))
        return msgs


class CaissonBas(Caisson):
    type_nom = "Caisson bas"
    a_pieds = True
    traverses_haut = True

    def __init__(self, repere, largeur, hauteur=720, profondeur=560, portes=1, tablettes=1):
        super().__init__(repere, largeur, hauteur, profondeur, portes, tablettes)


OUVERTURES_HAUT = ("battante", "relevante")


class CaissonHaut(Caisson):
    """Caisson haut. ouverture = "battante" (portes sur charnières) ou "relevante"
    (façade basculante vers le haut ; systeme = clé de Regles.systemes_relevants)."""
    type_nom = "Caisson haut"
    suspendu = True

    def __init__(self, repere, largeur, hauteur=720, profondeur=320, portes=1, tablettes=2,
                 ouverture="battante", systeme="verin"):
        super().__init__(repere, largeur, hauteur, profondeur, portes, tablettes)
        if ouverture not in OUVERTURES_HAUT:
            raise ValueError(f"{repere} : ouverture « {ouverture} » inconnue")
        self.ouverture = ouverture
        self.systeme = systeme

    @property
    def relevante(self):
        return self.ouverture == "relevante"

    def systeme_relevant(self, r: Regles):
        s = r.systemes_relevants.get(self.systeme)
        if s is None:
            raise ValueError(f"{self.repere} : système relevant « {self.systeme} » inconnu")
        return s

    def dimensions_portes(self, r: Regles):
        return None if self.relevante else super().dimensions_portes(r)

    def facades_relevantes(self, r: Regles):
        """(nombre, largeur, hauteur) des façades relevantes, ou None."""
        if not self.relevante:
            return None
        n = self.systeme_relevant(r)["facades"]
        larg = arrondi(self.largeur - r.jeu_facade)
        haut = arrondi((self.hauteur - n * r.jeu_facade) / n)
        return n, larg, haut

    def _corps(self, r: Regles):
        pieces = super()._corps(r)
        f = self.facades_relevantes(r)
        if f:
            n, larg, haut = f
            trous = ()
            if self.systeme_relevant(r)["charnieres"]:
                # godets le long du bord du haut (x = hauteur), répartis sur la largeur
                nb = 2 if self.largeur <= 900 else 3
                trous = tuple(Trou(haut - r.charniere_bord, y, r.charniere_diametre, r.charniere_profondeur, "charnière")
                              for y in _repartir(nb, r.charniere_bout, larg - r.charniere_bout))
            pieces.append(Piece("Façade relevante", r.facade, haut, larg, n, Chants.tous(), self.repere,
                                percages=trous))
        return pieces

    def poids_facade(self, r: Regles):
        f = self.facades_relevantes(r)
        if not f:
            return 0.0
        n, larg, haut = f
        return round(n * larg * haut * r.facade.epaisseur * 1e-9 * r.densite_facade, 1)

    def quincaillerie(self, r: Regles):
        art = super().quincaillerie(r)
        f = self.facades_relevantes(r)
        if not f:
            return art
        s, rep = self.systeme_relevant(r), self.repere
        n = f[0]
        if self.systeme == "verin":
            art.append(Article(s["code"], "Vérin à gaz pour porte relevante",
                               1 if self.largeur <= 600 else 2, rep))
        else:
            art.append(Article(s["code"], f"Ensemble {s['nom']} (mécanismes + bras, force selon le poids)", 1, rep))
        if s["charnieres"]:
            par_joint = 2 if self.largeur <= 900 else 3
            art.append(Article("CHA-110", "Charnière invisible 110°", par_joint * n, rep))
        art.append(Article("POI-STD", "Poignée", 1, rep))
        return art

    def controles(self, r: Regles):
        if not self.relevante:
            return super().controles(r)
        try:
            s = self.systeme_relevant(r)
        except ValueError as e:
            return [Message(ERREUR, self.repere, str(e))]
        portes = self.portes
        self.portes = 0              # la règle des 2 portes ne s'applique pas
        try:
            msgs = super().controles(r)
        finally:
            self.portes = portes
        rep = self.repere
        for nom, (mini, maxi), v in (("hauteur", s["hauteur"] or (None, None), self.hauteur),
                                     ("largeur", s["largeur"] or (None, None), self.largeur)):
            if (mini and v < mini) or (maxi and v > maxi):
                plage = f"{mini or '…'} à {maxi or '…'} mm"
                msgs.append(Message(AVERTISSEMENT, rep, f"{s['nom']} : {nom} {v:g} mm hors de la plage "
                                                        f"indiquée ({plage}), vérifier au catalogue"))
        msgs.append(Message(AVERTISSEMENT, rep, f"{s['nom']} : façade ≈ {str(self.poids_facade(r)).replace(".", ",")} kg, "
                                                "choisir la force du mécanisme au catalogue"))
        return msgs

    def par_joint(self, r: Regles):
        return r.tourillons_par_joint_haut, r.vis_par_joint_haut


class Colonne(Caisson):
    type_nom = "Colonne"
    a_pieds = True

    def __init__(self, repere, largeur, hauteur=2040, profondeur=560, portes=1, tablettes=4):
        super().__init__(repere, largeur, hauteur, profondeur, portes, tablettes)


TYPES_TIROIR = ("laterale", "sous_montee", "metal")
MARQUES = ("blum", "grass", "metabox")


class CaissonTiroirs(Caisson):
    """Caisson à tiroirs.

    type_tiroir :
    - "laterale"    : caisse en bois sur coulisses latérales à billes ;
    - "sous_montee" : caisse en bois sur coulisses cachées (marque "blum" ou "grass") ;
    - "metal"       : tiroir à côtés métalliques (marque "blum" = TANDEMBOX, "metabox", "grass" = Vionaro),
                      on ne coupe que le fond et le dos.
    """
    type_nom = "Caisson à tiroirs"
    a_pieds = True
    traverses_haut = True

    def __init__(self, repere, largeur, hauteur=720, profondeur=560, tiroirs=3,
                 assemblage_tiroir="tourillons_vis", type_tiroir="laterale", marque="blum",
                 hauteur_metal="M"):
        super().__init__(repere, largeur, hauteur, profondeur, portes=0, tablettes=0)
        if not isinstance(tiroirs, int) or tiroirs < 1:
            raise ValueError(f"{repere} : nombre de tiroirs invalide ({tiroirs})")
        self.tiroirs = tiroirs
        self.assemblage_tiroir = assemblage_tiroir
        self.type_tiroir = type_tiroir
        self.marque = marque
        self.hauteur_metal = hauteur_metal

    # --- choix ----------------------------------------------------------
    def systeme(self, r):
        return r.systemes_tiroir.get((self.type_tiroir, self.marque))

    def _assemblage_tiroir(self, r):
        for code, desc, tour, vis in r.assemblages_tiroir:
            if code == self.assemblage_tiroir:
                return desc, tour, vis
        choix = ", ".join(a[0] for a in r.assemblages_tiroir)
        raise ValueError(f"{self.repere} : assemblage de tiroir inconnu « {self.assemblage_tiroir} » "
                         f"(choix possibles : {choix})")

    def _erreurs_de_choix(self, r):
        if self.type_tiroir not in TYPES_TIROIR:
            return [f"type de tiroir inconnu « {self.type_tiroir} » (choix possibles : {', '.join(TYPES_TIROIR)})"]
        err = []
        if self.type_tiroir != "laterale":
            if self.systeme(r) is None:
                possibles = [m for (t, m) in r.systemes_tiroir if t == self.type_tiroir]
                return [f"pas de système « {self.marque} » pour le type {self.type_tiroir} "
                        f"(choix possibles : {', '.join(possibles)})"]
        if self.type_tiroir == "metal":
            hauteurs = self.systeme(r)["hauteurs_dos"]
            if hauteurs and self.hauteur_metal not in hauteurs:
                err.append(f"{self.systeme(r)['nom']} : hauteur « {self.hauteur_metal} » inconnue "
                           f"(choix possibles : {', '.join(hauteurs)})")
        else:
            try:
                self._assemblage_tiroir(r)
            except ValueError as e:
                err.append(str(e).split(" : ", 1)[1])
        return err

    # --- géométrie ------------------------------------------------------
    def hauteur_facade(self, r):
        return arrondi((self.hauteur - self.tiroirs * r.jeu_facade) / self.tiroirs)

    def hauteur_caisse(self, r):
        return arrondi(self.hauteur_facade(r) - r.ecart_facade_caisse)

    def coulisse(self, r):
        """Longueur nominale (NL) de la coulisse, selon le système choisi."""
        pi = self.profondeur_pieces(r)
        if self.type_tiroir == "laterale":
            longueurs, marge = r.longueurs_coulisses, r.jeu_arriere_coulisse
        else:
            s = self.systeme(r)
            if s is None:
                return None
            longueurs, marge = s["longueurs"], s["marge_arriere"]
        pi -= profondeur_prise(self, r)       # derrière, un obstacle : coulisses plus courtes
        possibles = [c for c in longueurs if c <= pi - marge]
        return max(possibles) if possibles else None

    def pieces(self, r):
        rep, n = self.repere, self.tiroirs
        pieces = entailler_caisson(self, self._corps(r), r)
        lf = arrondi(self.largeur - r.jeu_facade)
        # veinage horizontal : longueur = largeur de la façade
        pieces.append(Piece("Façade tiroir", r.facade, lf, self.hauteur_facade(r), n, Chants.tous(), rep))
        if self._erreurs_de_choix(r):
            return avec_chants(pieces, r)  # signalé par controles()
        nl, hc = self.coulisse(r), self.hauteur_caisse(r)
        if nl is None or hc <= 0:
            return avec_chants(pieces, r)
        li, et, s = self.largeur_interieure(r), r.tiroir.epaisseur, self.systeme(r)

        if self.type_tiroir == "metal":
            pieces.append(Piece("Fond tiroir métal", r.tiroir, arrondi(nl - s["fond_retrait_longueur"]),
                                arrondi(li - s["fond_retrait_largeur"]), n, Chants(), rep))
            h_dos = s["hauteurs_dos"].get(self.hauteur_metal)
            if h_dos is not None:   # sans hauteur connue, le dos n'est pas mis dans la liste (avertissement)
                pieces.append(Piece("Dos tiroir métal", r.tiroir, arrondi(li - s["dos_retrait_largeur"]),
                                    float(h_dos), n, Chants.avant(), rep))
            return avec_chants(pieces, r)

        if self.type_tiroir == "sous_montee":
            longueur_cote = arrondi(nl - s["retrait_longueur"])
            interieur = arrondi(li - s["retrait_largeur"])
            dans_rainure = 2 * (r.rainure_fond - r.jeu_rainure)
            pieces += [
                Piece("Côté tiroir", r.tiroir, longueur_cote, hc, 2 * n, Chants.avant(), rep),
                Piece("Avant/arrière tiroir", r.tiroir, interieur, hc, 2 * n, Chants.avant(), rep),
                Piece("Fond tiroir (rainure)", r.fond_tiroir, arrondi(longueur_cote - 2 * et + dans_rainure),
                      arrondi(interieur + dans_rainure), n, Chants(), rep),
            ]
            return avec_chants(pieces, r)

        largeur_caisse = arrondi(li - 2 * r.jeu_coulisse)
        pieces += [
            Piece("Côté tiroir", r.tiroir, float(nl), hc, 2 * n, Chants.avant(), rep),
            Piece("Avant/arrière tiroir", r.tiroir, arrondi(largeur_caisse - 2 * et), hc, 2 * n,
                  Chants.avant(), rep),
            Piece("Fond tiroir", r.fond_tiroir, float(nl), largeur_caisse, n, Chants(), rep),
        ]
        return avec_chants(pieces, r)

    def quincaillerie(self, r):
        art = super().quincaillerie(r)
        rep, n = self.repere, self.tiroirs
        if not self._erreurs_de_choix(r):
            nl = self.coulisse(r)
            if nl is not None:
                if self.type_tiroir == "metal":
                    nom = self.systeme(r)["nom"]
                    art.append(Article(f"{self.marque.upper()}-MET-{self.hauteur_metal}-{nl}",
                                       f"Tiroir {nom} hauteur {self.hauteur_metal}, {nl} mm "
                                       f"(côtés + coulisses + fixations)", n, rep))
                else:
                    if self.type_tiroir == "sous_montee":
                        nom = self.systeme(r)["nom"]
                        art.append(Article(f"{self.marque.upper()}-CSM-{nl}",
                                           f"Coulisse sous-montée {nom} {nl} mm (paire)", n, rep))
                        art.append(Article(f"{self.marque.upper()}-CSM-CLIP",
                                           f"Clips de fixation {nom} (paire)", n, rep))
                    else:
                        art.append(Article(f"COU-{nl}", f"Coulisse à billes {nl} mm (paire)", n, rep))
                    _, tour, vis = self._assemblage_tiroir(r)
                    coins = 4 * n
                    if tour:
                        art.append(Article("TOU-8x30", r.tourillon, tour * coins, rep))
                    if vis:
                        art.append(Article("VIS-TIR", r.vis_tiroir, vis * coins, rep))
        art.append(Article("POI-STD", "Poignée", n, rep))
        return art

    def controles(self, r):
        if self.niches:
            return [Message(ERREUR, self.repere, "un caisson à tiroirs ne peut pas recevoir d'appareil encastré : "
                                                 "choisis un caisson bas, une colonne ou un caisson haut")]
        msgs = super().controles(r)
        if any(m.niveau == ERREUR for m in msgs):
            return msgs
        for texte in self._erreurs_de_choix(r):
            msgs.append(Message(ERREUR, self.repere, texte))
        if any(m.niveau == ERREUR for m in msgs):
            return msgs
        if self.coulisse(r) is None:
            msgs.append(Message(ERREUR, self.repere,
                                f"aucune coulisse standard n'entre dans une profondeur de "
                                f"{self.profondeur_pieces(r):g} mm"))
        s = self.systeme(r)
        if self.type_tiroir == "metal" and not s["hauteurs_dos"]:
            nl = self.coulisse(r)
            if nl is not None:
                msgs.append(Message(AVERTISSEMENT, self.repere,
                                    f"{s['nom']} : dos de {arrondi(self.largeur_interieure(r) - s['dos_retrait_largeur']):g} mm "
                                    f"de large × {self.tiroirs} NON inclus dans la liste de coupe, hauteur à mesurer"))
        elif self.type_tiroir == "metal":
            h_dos = s["hauteurs_dos"][self.hauteur_metal]
            if self.hauteur_metal in s.get("hauteurs_a_verifier", ()):
                msgs.append(Message(AVERTISSEMENT, self.repere,
                                    f"{s['nom']} hauteur {self.hauteur_metal} : dos de {h_dos} mm calculé "
                                    f"(pas de cote officielle trouvée), à vérifier sur un premier tiroir"))
            if self.hauteur_facade(r) < h_dos:
                msgs.append(Message(ERREUR, self.repere,
                                    f"façade de {self.hauteur_facade(r):g} mm plus basse que le tiroir "
                                    f"{s['nom']} {self.hauteur_metal} ({h_dos} mm) : trop de tiroirs"))
        elif self.hauteur_caisse(r) < r.hauteur_min_caisse_tiroir:
            msgs.append(Message(ERREUR, self.repere,
                                f"caisse de tiroir de {self.hauteur_caisse(r):g} mm de haut "
                                f"(minimum {r.hauteur_min_caisse_tiroir:g} mm) : trop de tiroirs"))
        if self.type_tiroir == "sous_montee" and r.tiroir.epaisseur > s["epaisseur_max"]:
            msgs.append(Message(ERREUR, self.repere,
                                f"côtés de tiroir de {r.tiroir.epaisseur:g} mm : maximum "
                                f"{s['epaisseur_max']:g} mm pour {s['nom']}"))
        return msgs


# ---------------------------------------------------------------------- caissons d'angle
COINS = ("debut", "fin")      # côté du coin le long du mur : début du mur (x = 0) ou fin du mur


class CaissonAngle(Caisson):
    """Caisson d'angle en L : deux ailes de même profondeur qui se rejoignent dans le coin,
    deux portes pliantes (la porte du coin est articulée sur l'autre).

    largeur  = aile le long de son mur, mesurée au mur depuis le coin ;
    largeur2 = aile le long du mur voisin, mesurée au mur depuis le coin.
    Repère des pièces horizontales (vues de dessus, coin à gauche) : x de l'aile du mur voisin vers le côté
    du caisson, y de l'avant vers le mur ; l'encoche « coin droite-avant » donne la forme en L.
    """
    type_nom = "Caisson d'angle (en L)"

    def __init__(self, repere, largeur, largeur2=None, hauteur=720, profondeur=560, tablettes=1, coin="debut"):
        super().__init__(repere, largeur, hauteur, profondeur, portes=2, tablettes=tablettes)
        self.largeur2 = float(largeur2 if largeur2 not in (None, "") else largeur)
        self.coin = coin if coin in COINS else "debut"

    # --- géométrie ---------------------------------------------------------
    def dimensions_portes(self, r: Regles):
        return None                           # deux portes de largeurs différentes : voir portes_pliantes

    def portes_pliantes(self, r: Regles):
        """(porte de l'aile du mur, porte de l'aile voisine, hauteur). La porte voisine passe derrière
        l'épaisseur de l'autre porte dans le coin."""
        P, j = self.profondeur, r.jeu_facade
        return (arrondi(self.largeur - P - j), arrondi(self.largeur2 - P - r.facade.epaisseur - j),
                arrondi(self.hauteur - j))

    def _en_L(self, piece, aile):
        """Retire le coin avant-droit : il reste une bande de largeur « aile » le long de chaque mur."""
        L, W = piece.longueur, piece.largeur
        return entailler(piece, aile, L, 0.0, W - aile, "forme en L")

    def _corps(self, r: Regles):
        c, rep, e, f = r.caisson, self.repere, r.caisson.epaisseur, r.fond.epaisseur
        P, H = self.profondeur, arrondi(self.hauteur)
        pi = arrondi(P - f)
        lh, wh = arrondi(self.largeur - e - f), arrondi(self.largeur2 - e - f)   # entre les fonds et les côtés
        pieces = [Piece("Côté", c, H, pi, 2, Chants.avant(), rep)]
        for nom in ("Dessous (en L)", "Dessus (en L)"):
            pieces += self._en_L(Piece(nom, c, lh, wh, 1, Chants.avant(), rep), pi)
        pieces.append(Piece("Fond", r.fond, H, arrondi(self.largeur), 1, Chants(), rep))
        pieces.append(Piece("Fond (aile)", r.fond, H, arrondi(self.largeur2 - f), 1, Chants(), rep))
        if self.tablettes:
            jt, rt = r.jeu_tablette, r.retrait_tablette
            tab = Piece("Tablette (en L)", c, arrondi(lh - jt), arrondi(wh - jt), self.tablettes, Chants.avant(), rep)
            pieces += self._en_L(tab, arrondi(pi - rt))
        wa, wb, h = self.portes_pliantes(r)
        n = nb_charnieres(h)
        pieces.append(Piece("Porte pliante", r.facade, h, wa, 1, Chants.tous(), rep,
                            percages=tuple(trous_charnieres(h, n, r))))
        pieces.append(Piece("Porte pliante (côté coin)", r.facade, h, wb, 1, Chants.tous(), rep,
                            percages=tuple(trous_charnieres(h, n, r))))
        return pieces

    def pieces(self, r: Regles):
        return avec_chants(self._corps(r), r)         # pas d'encoche d'obstacle sur une forme en L

    # --- quincaillerie -------------------------------------------------------
    def quincaillerie(self, r: Regles):
        rep, art = self.repere, []
        h = self.portes_pliantes(r)[2]
        n = nb_charnieres(h)
        art.append(Article("TOU-8x30", r.tourillon, 8, rep))
        art.append(Article("CONF-7x50", r.vis_assemblage, 12, rep))
        art.append(Article("CHA-110", "Charnière invisible 110°", n, rep))
        art.append(Article("CHA-PLI", "Charnière de porte pliante (coin, 170°)", n, rep))
        art.append(Article("POI-STD", "Poignée", 1, rep))
        if self.tablettes:
            art.append(Article("TAQ-5", "Taquet de tablette 5 mm", 6 * self.tablettes, rep))
        if self.a_pieds:
            art.append(Article("PIE-REG", f"Pied réglable {r.hauteur_pieds:g} mm", 6, rep))
        if self.suspendu:
            art.append(Article("SUS-REG", "Attache de suspension réglable (paire)", 2, rep))
        return art

    # --- contrôles -----------------------------------------------------------
    def controles(self, r: Regles):
        rep, msgs, P = self.repere, [], self.profondeur
        for nom, L in (("aile du mur", self.largeur), ("aile voisine", self.largeur2)):
            if L < P + 150:
                msgs.append(Message(ERREUR, rep, f"{nom} de {L:g} mm pour {P:g} mm de profondeur : il faut au moins "
                                                 f"{P + 150:g} mm pour une porte"))
        if self.hauteur <= 2 * r.caisson.epaisseur:
            msgs.append(Message(ERREUR, rep, f"hauteur {self.hauteur:g} mm trop petite"))
        if msgs:
            return msgs
        wa, wb, _ = self.portes_pliantes(r)
        if max(wa, wb) > r.largeur_max_porte:
            msgs.append(Message(AVERTISSEMENT, rep, f"porte pliante de {max(wa, wb):g} mm de large (max conseillé "
                                                    f"{r.largeur_max_porte:g} mm) : risque de voilage"))
        for p in self.pieces(r):
            if not piece_entre_dans_panneau(p, r):
                msgs.append(Message(ERREUR, rep, f"{p.nom} {p.longueur:g} × {p.largeur:g} mm ne tient pas "
                                                 f"dans un panneau {p.materiau.code}"))
        msgs.append(Message(AVERTISSEMENT, rep, f"caisson d'angle en L {self.largeur:g} × {self.largeur2:g} mm : "
                                                f"dessous, dessus et tablettes découpés en L (cotes dans la liste de coupe)"))
        return msgs


class CaissonAngleBas(CaissonAngle):
    type_nom = "Caisson d'angle bas (en L)"
    a_pieds = True

    def __init__(self, repere, largeur, largeur2=None, hauteur=720, profondeur=560, tablettes=1, coin="debut"):
        super().__init__(repere, largeur, largeur2, hauteur, profondeur, tablettes, coin)


class CaissonAngleHaut(CaissonAngle):
    type_nom = "Caisson d'angle haut (en L)"
    suspendu = True

    def __init__(self, repere, largeur, largeur2=None, hauteur=720, profondeur=320, tablettes=2, coin="debut"):
        super().__init__(repere, largeur, largeur2, hauteur, profondeur, tablettes, coin)


class CaissonAveugle(Caisson):
    """Coin aveugle : caisson droit qui entre dans le coin, derrière les caissons du mur voisin.
    Côté coin : un panneau aveugle (caché, matière du caisson), puis un fileur (façade) pour que la porte et
    la poignée passent devant les caissons voisins ; côté pièce : une porte."""
    type_nom = "Caisson coin aveugle"

    def __init__(self, repere, largeur, hauteur=720, profondeur=560, tablettes=1, largeur_porte=450.0,
                 fileur=50.0, coin="debut"):
        super().__init__(repere, largeur, hauteur, profondeur, portes=0, tablettes=tablettes)
        self.largeur_porte = float(largeur_porte)
        self.fileur = float(fileur)
        self.coin = coin if coin in COINS else "debut"

    def partie_aveugle(self, r: Regles) -> float:
        return arrondi(self.largeur - self.largeur_porte - self.fileur)

    def _corps(self, r: Regles):
        pieces = super()._corps(r)                    # corps sans porte (portes = 0)
        rep, h = self.repere, arrondi(self.hauteur - r.jeu_facade)
        wp = arrondi(self.largeur_porte - r.jeu_facade)
        pieces.append(Piece("Porte", r.facade, h, wp, 1, Chants.tous(), rep,
                            percages=tuple(trous_charnieres(h, nb_charnieres(h), r))))
        if self.fileur > 0:
            pieces.append(Piece("Fileur", r.facade, h, arrondi(self.fileur), 1, Chants.tous(), rep))
        av = self.partie_aveugle(r)
        if av > 0:
            pieces.append(Piece("Panneau aveugle (caché)", r.caisson, h, av, 1, Chants(), rep))
        return pieces

    def quincaillerie(self, r: Regles):
        art = super().quincaillerie(r)
        rep, h = self.repere, self.hauteur - r.jeu_facade
        art.append(Article("CHA-110", "Charnière invisible 110°", nb_charnieres(h), rep))
        art.append(Article("POI-STD", "Poignée", 1, rep))
        art.append(Article("VIS-4x30", "Vis 4 × 30 (fileur et panneau aveugle)", 8, rep))
        return art

    def controles(self, r: Regles):
        msgs = super().controles(r)
        rep, av = self.repere, self.partie_aveugle(r)
        if self.largeur_porte < 150:
            msgs.append(Message(ERREUR, rep, f"porte de {self.largeur_porte:g} mm : trop étroite (150 mm minimum)"))
        elif self.largeur_porte > r.largeur_max_une_porte:
            msgs.append(Message(ERREUR, rep, f"porte de {self.largeur_porte:g} mm : au-delà de "
                                             f"{r.largeur_max_une_porte:g} mm, prendre un caisson plus étroit"))
        if av < self.profondeur:
            msgs.append(Message(AVERTISSEMENT, rep, f"partie aveugle de {av:g} mm, moins que la profondeur des caissons "
                                                    f"voisins ({self.profondeur:g} mm) : la porte risque de buter. "
                                                    "Élargir le caisson ou réduire la porte"))
        elif not any(m.niveau == ERREUR for m in msgs):
            msgs.append(Message(AVERTISSEMENT, rep, f"coin aveugle : porte {self.largeur_porte:g} mm, fileur "
                                                    f"{self.fileur:g} mm, partie cachée {av:g} mm derrière les caissons voisins"))
        return msgs


class CaissonAveugleBas(CaissonAveugle):
    type_nom = "Caisson coin aveugle bas"
    a_pieds = True
    traverses_haut = True

    def __init__(self, repere, largeur, hauteur=720, profondeur=560, tablettes=1, largeur_porte=450.0,
                 fileur=75.0, coin="debut"):
        super().__init__(repere, largeur, hauteur, profondeur, tablettes, largeur_porte, fileur, coin)


class CaissonAveugleHaut(CaissonAveugle):
    type_nom = "Caisson coin aveugle haut"
    suspendu = True

    def __init__(self, repere, largeur, hauteur=720, profondeur=320, tablettes=2, largeur_porte=400.0,
                 fileur=50.0, coin="debut"):
        super().__init__(repere, largeur, hauteur, profondeur, tablettes, largeur_porte, fileur, coin)
