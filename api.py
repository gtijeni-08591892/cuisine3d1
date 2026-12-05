"""Pont entre l'interface (page web) et le moteur de calcul.

Toutes les fonctions reçoivent et renvoient des dictionnaires simples (JSON).
Aucune règle de construction n'est écrite ici : tout vient du moteur.
"""
import json
import re
from pathlib import Path

from moteur_cuisine import (Projet, CaissonBas, CaissonHaut, CaissonTiroirs, Colonne,
                            CaissonAngleBas, CaissonAngleHaut, CaissonAveugleBas, CaissonAveugleHaut,
                            regles_par_defaut, ERREUR, exporter_liste_coupe, exporter_quincaillerie,
                            rapport_texte, ExportBloque)
from moteur_cuisine.caissons import TYPES_TIROIR
from moteur_cuisine.regles import Materiau
from moteur_cuisine.encoches import Obstacle
from moteur_cuisine.optimisation import optimiser
from moteur_cuisine.pdf_plans import plans_pdf
from moteur_cuisine import rapport_production as production
from moteur_cuisine import bibliotheque as biblio
from moteur_cuisine import devis as devis_mod

TYPES_CAISSON = {
    "bas": ("Caisson bas", CaissonBas),
    "tiroirs": ("Caisson à tiroirs", CaissonTiroirs),
    "haut": ("Caisson haut", CaissonHaut),
    "colonne": ("Colonne", Colonne),
    "angle_bas": ("Caisson d'angle bas (en L)", CaissonAngleBas),
    "angle_haut": ("Caisson d'angle haut (en L)", CaissonAngleHaut),
    "aveugle_bas": ("Coin aveugle bas", CaissonAveugleBas),
    "aveugle_haut": ("Coin aveugle haut", CaissonAveugleHaut),
}
# Largeur proposée à l'ajout (mm) : les caissons d'angle sont plus larges qu'un caisson droit
LARGEUR_DEFAUT = {"angle_bas": 900, "angle_haut": 600, "aveugle_bas": 1100, "aveugle_haut": 800}
TYPES_ANGLE = ("angle_bas", "angle_haut")
TYPES_AVEUGLE = ("aveugle_bas", "aveugle_haut")


# Équipements : posés dans la cuisine mais pas fabriqués (aucune pièce à couper).
# Dimensions par défaut en mm (formats courants au Québec), modifiables dans l'interface.
EQUIPEMENTS = {
    "four": {"nom": "Cuisinière / four", "largeur": 762, "hauteur": 914, "profondeur": 650, "prefixe": "F"},
    "frigo": {"nom": "Réfrigérateur", "largeur": 762, "hauteur": 1778, "profondeur": 700, "prefixe": "R"},
    "lave_vaisselle": {"nom": "Lave-vaisselle", "largeur": 610, "hauteur": 720, "profondeur": 560, "prefixe": "LV"},
    # hotte : accrochée au mur dans le rang des caissons hauts, le haut aligné sur les hauts ;
    # « hauteur » = hauteur totale (cheminée + casquette) : 640 laisse 650 mm au-dessus de la cuisson
    "hotte": {"nom": "Hotte", "largeur": 762, "hauteur": 640, "profondeur": 500, "prefixe": "HT"},
    # Appareils encastrés ou posés : « place » = dedans (niche dans un caisson) ou dessus (posé sur le caisson /
    # sur le plan de travail). niche_l / niche_h : dimensions de la niche à prévoir dans le caisson.
    "four_encastre": {"nom": "Four encastrable", "largeur": 595, "hauteur": 595, "profondeur": 560, "prefixe": "FE",
                      "place": "dedans"},
    "micro_ondes": {"nom": "Micro-ondes", "largeur": 595, "hauteur": 382, "profondeur": 330, "prefixe": "MO",
                    "place": "dedans"},
    "machine_cafe": {"nom": "Machine à café encastrable", "largeur": 595, "hauteur": 455, "profondeur": 400,
                     "prefixe": "MC", "place": "dedans"},
    "tiroir_chauffant": {"nom": "Tiroir chauffant", "largeur": 595, "hauteur": 140, "profondeur": 550, "prefixe": "TC",
                         "place": "dedans"},
    "frigo_integre": {"nom": "Réfrigérateur intégrable", "largeur": 556, "hauteur": 1772, "profondeur": 545,
                      "prefixe": "RI", "place": "dedans"},
    "plaque": {"nom": "Plaque de cuisson", "largeur": 590, "hauteur": 55, "profondeur": 520, "prefixe": "PC",
               "place": "dessus"},
    "cave_vin": {"nom": "Cave à vin sous plan", "largeur": 595, "hauteur": 820, "profondeur": 570, "prefixe": "CV"},
}

# Modèles de chaque équipement : le premier est celui par défaut. Les dimensions sont
# des valeurs courantes (pouces arrondis en mm), modifiables ensuite pour coller à la fiche
# technique de l'appareil choisi par le client.
MODELES_EQUIPEMENT = {
    "frigo": {
        "standard": {"nom": "Standard 762 mm · congélateur en haut", "largeur": 762, "hauteur": 1778, "profondeur": 700},
        "deux_portes": {"nom": "Deux portes 914 mm · congélateur en bas", "largeur": 914, "hauteur": 1778, "profondeur": 750},
        "cote_a_cote": {"nom": "Côte à côte 914 mm (américain)", "largeur": 914, "hauteur": 1778, "profondeur": 750},
        "compact": {"nom": "Compact 610 mm · une porte", "largeur": 610, "hauteur": 1676, "profondeur": 650},
    },
    "four": {
        "standard": {"nom": "Cuisinière 762 mm (30 po)", "largeur": 762, "hauteur": 914, "profondeur": 650},
        "large": {"nom": "Cuisinière 914 mm (36 po) · 6 feux", "largeur": 914, "hauteur": 914, "profondeur": 700},
        "compacte": {"nom": "Cuisinière compacte 610 mm (24 po)", "largeur": 610, "hauteur": 914, "profondeur": 650},
    },
    "lave_vaisselle": {
        "standard": {"nom": "Standard 610 mm (24 po)", "largeur": 610, "hauteur": 720, "profondeur": 560},
        "integre": {"nom": "Intégré 610 mm · façade assortie", "largeur": 610, "hauteur": 720, "profondeur": 560},
        "compact": {"nom": "Compact 457 mm (18 po)", "largeur": 457, "hauteur": 720, "profondeur": 560},
    },
    "four_encastre": {
        "f60": {"nom": "Four 600 mm", "largeur": 595, "hauteur": 595, "profondeur": 560, "niche_l": 560, "niche_h": 600},
        "f45": {"nom": "Four compact 450 mm (combiné micro-ondes)", "largeur": 595, "hauteur": 455, "profondeur": 560,
                "niche_l": 560, "niche_h": 460},
        "vapeur": {"nom": "Four vapeur 450 mm", "largeur": 595, "hauteur": 455, "profondeur": 560, "niche_l": 560, "niche_h": 460},
        "f76": {"nom": "Four mural 762 mm (30 po)", "largeur": 762, "hauteur": 724, "profondeur": 600, "niche_l": 724, "niche_h": 730},
        "f90": {"nom": "Four 900 mm", "largeur": 897, "hauteur": 477, "profondeur": 560, "niche_l": 860, "niche_h": 480},
    },
    "micro_ondes": {
        "e38": {"nom": "Encastrable 380 mm", "largeur": 595, "hauteur": 382, "profondeur": 330, "niche_l": 560, "niche_h": 362},
        "e45": {"nom": "Encastrable 450 mm", "largeur": 595, "hauteur": 455, "profondeur": 400, "niche_l": 560, "niche_h": 460},
        "pose": {"nom": "À poser sur le plan", "largeur": 500, "hauteur": 300, "profondeur": 400, "place": "dessus"},
    },
    "machine_cafe": {
        "e45": {"nom": "Encastrable 450 mm", "largeur": 595, "hauteur": 455, "profondeur": 400, "niche_l": 560, "niche_h": 460},
    },
    "tiroir_chauffant": {
        "t14": {"nom": "Tiroir 140 mm", "largeur": 595, "hauteur": 140, "profondeur": 550, "niche_l": 560, "niche_h": 145},
        "t29": {"nom": "Tiroir 290 mm", "largeur": 595, "hauteur": 290, "profondeur": 550, "niche_l": 560, "niche_h": 295},
    },
    "frigo_integre": {
        "r178": {"nom": "Intégrable 1 780 mm", "largeur": 556, "hauteur": 1772, "profondeur": 545, "niche_l": 560, "niche_h": 1780},
        "r122": {"nom": "Intégrable 1 220 mm", "largeur": 556, "hauteur": 1218, "profondeur": 545, "niche_l": 560, "niche_h": 1225},
        "r88": {"nom": "Intégrable sous plan 820 mm", "largeur": 596, "hauteur": 818, "profondeur": 545, "niche_l": 600, "niche_h": 820},
    },
    "plaque": {
        "i60": {"nom": "Induction 600 mm", "largeur": 590, "hauteur": 55, "profondeur": 520, "decoupe_l": 560, "decoupe_p": 490},
        "i80": {"nom": "Induction 800 mm", "largeur": 800, "hauteur": 55, "profondeur": 520, "decoupe_l": 750, "decoupe_p": 490},
        "g75": {"nom": "Gaz 750 mm · 5 feux", "largeur": 750, "hauteur": 45, "profondeur": 510, "decoupe_l": 560, "decoupe_p": 480},
        "g90": {"nom": "Gaz 900 mm · 5 feux", "largeur": 900, "hauteur": 45, "profondeur": 510, "decoupe_l": 850, "decoupe_p": 480},
        "i30": {"nom": "Induction 300 mm · domino", "largeur": 300, "hauteur": 55, "profondeur": 520, "decoupe_l": 270, "decoupe_p": 490},
    },
    "cave_vin": {
        "c60": {"nom": "Cave à vin 600 mm", "largeur": 595, "hauteur": 820, "profondeur": 570},
        "c30": {"nom": "Cave à vin 300 mm", "largeur": 295, "hauteur": 820, "profondeur": 570},
    },
    "hotte": {
        "cheminee": {"nom": "Murale à cheminée 762 mm", "largeur": 762, "hauteur": 640, "profondeur": 500},
        "large": {"nom": "Murale à cheminée 914 mm (36 po)", "largeur": 914, "hauteur": 640, "profondeur": 500},
        "vitree": {"nom": "Murale à visière vitrée 762 mm", "largeur": 762, "hauteur": 640, "profondeur": 500},
    },
}
for _t, _m in MODELES_EQUIPEMENT.items():
    EQUIPEMENTS[_t]["modeles"] = _m


def nom_equipement(d):
    """« Réfrigérateur deux portes · congélateur en bas 914 mm » pour la liste d'achats."""
    t = d.get("type")
    modele = MODELES_EQUIPEMENT.get(t, {}).get(d.get("modele") or "")
    nom = EQUIPEMENTS[t]["nom"]
    if modele:
        nom += " — " + modele["nom"]
    return nom

# Couleurs de façade. « bois » = effet bois : panneau veiné, la pièce ne se tourne pas sur le panneau.
# Les couleurs unies peuvent tourner (meilleure optimisation). hex / hex2 : rendu 3D (fond et veines).
TEINTES_FACADE = {
    "blanc_mat": {"nom": "Blanc mat", "groupe": "Unies", "hex": "#f3f2ee"},
    "blanc_lustre": {"nom": "Blanc lustré", "groupe": "Unies", "hex": "#fbfbf9", "lustre": True},
    "beige_lin": {"nom": "Beige lin", "groupe": "Unies", "hex": "#dcd2bf"},
    "gris_perle": {"nom": "Gris perle", "groupe": "Unies", "hex": "#c8c8c3"},
    "taupe": {"nom": "Taupe", "groupe": "Unies", "hex": "#8c8073"},
    "vert_sauge": {"nom": "Vert sauge", "groupe": "Unies", "hex": "#9aa891"},
    "bleu_marine": {"nom": "Bleu marine", "groupe": "Unies", "hex": "#24364f"},
    "anthracite": {"nom": "Gris anthracite", "groupe": "Unies", "hex": "#3d4045"},
    "noir_mat": {"nom": "Noir mat", "groupe": "Unies", "hex": "#1f2023"},
    "chene_naturel": {"nom": "Chêne naturel", "groupe": "Effet bois", "hex": "#c9a272", "hex2": "#a97f4f", "bois": True},
    "chene_blanchi": {"nom": "Chêne blanchi", "groupe": "Effet bois", "hex": "#ddcdb3", "hex2": "#c2ae8f", "bois": True},
    "chene_fume": {"nom": "Chêne fumé", "groupe": "Effet bois", "hex": "#76604a", "hex2": "#54412f", "bois": True},
    "erable": {"nom": "Érable", "groupe": "Effet bois", "hex": "#e3cda4", "hex2": "#cfb184", "bois": True},
    "frene_gris": {"nom": "Frêne gris", "groupe": "Effet bois", "hex": "#a8a095", "hex2": "#8a8277", "bois": True},
    "pin_noueux": {"nom": "Pin noueux", "groupe": "Effet bois", "hex": "#d6ad76", "hex2": "#b3864d", "bois": True},
    "merisier": {"nom": "Merisier", "groupe": "Effet bois", "hex": "#a35f3a", "hex2": "#7f4426", "bois": True},
    "teck": {"nom": "Teck", "groupe": "Effet bois", "hex": "#8f6038", "hex2": "#6c4524", "bois": True},
    "noyer": {"nom": "Noyer", "groupe": "Effet bois", "hex": "#614330", "hex2": "#452e20", "bois": True},
    "wenge": {"nom": "Wengé", "groupe": "Effet bois", "hex": "#3e2d23", "hex2": "#271b14", "bois": True},
}
TEINTE_DEFAUT = "blanc_mat"


def teinte_de(data, d):
    """Couleur de façade d'un caisson : la sienne si elle est choisie, sinon celle de l'ensemble."""
    t = d.get("couleur_facade") or data.get("couleur_facade")
    return t if t in TEINTES_FACADE else None


def materiau_facade(regles, code):
    """Panneau de façade dans la couleur choisie (même format que la façade de l'atelier)."""
    t, f = TEINTES_FACADE[code], regles.facade
    return Materiau(f"{f.code}-{code.upper()}", f"Façade {f.epaisseur:g} mm · {t['nom']}", f.epaisseur,
                    f.longueur_brute, f.largeur_brute, veinage=bool(t.get("bois")))


EVIERS = {"aucun": None, "simple": "Évier 1 bac", "double": "Évier 2 bacs"}
EGOUTTOIRS = {"aucun": None, "gauche": "à gauche", "droite": "à droite"}
TYPES_OUVERTURE = {"fenetre": "Fenêtre", "porte": "Porte"}
OUVERTURES = {"francaise": "à la française", "coulissante": "coulissante"}


# Implantation (valeurs de l'atelier)
HAUTEUR_PIEDS = regles_par_defaut().hauteur_pieds   # hauteur des pieds (socle)
ECART_BAS_HAUT = 600         # du dessus des caissons bas (sans plan de travail) au dessous des hauts
DEBORD_PLAN = 20             # débord du plan de travail devant les façades (à confirmer)
# Plans de travail : type → nom, épaisseur (mm), fini (brillance du rendu 3D) et couleurs.
# Couleur : [nom, couleur de fond, motif du rendu 3D, couleur des veines / grains].
# Motifs : uni, veine (marbre, quartz), granit, paillettes, beton, bois, inox.
# Noms de pierres courants (génériques) ; à remplacer par la gamme de ton fournisseur si besoin.
EPAISSEURS_PLAN = [30, 36, 40]   # épaisseurs proposées pour tous les plans de travail (mm)
PLANS_TRAVAIL = {
    "quartz": {"nom": "Quartz", "epaisseur": 30, "fini": "poli", "couleurs": {
        "blanc_pur": ["Blanc pur", "#f4f3f0", "uni", ""],
        "calacatta": ["Blanc Calacatta", "#f1efea", "veine", "#b7ab97"],
        "statuario": ["Blanc Statuario", "#eeeeec", "veine", "#9ea0a3"],
        "gris_nuage": ["Gris nuage", "#c9c8c4", "beton", "#b3b1ac"],
        "sable": ["Beige sable", "#ddd2bd", "paillettes", "#b9a888"],
        "taupe": ["Taupe", "#9b8f82", "paillettes", "#7f7468"],
        "beton_fonce": ["Gris béton foncé", "#6f706f", "beton", "#5c5d5c"],
        "noir_etoile": ["Noir étoilé", "#202124", "paillettes", "#cfd3d8"]}},
    "granit": {"nom": "Granit", "epaisseur": 30, "fini": "poli", "couleurs": {
        "noir_absolu": ["Noir absolu", "#1d1d1f", "granit", "#3a3a3e"],
        "gris_perle": ["Gris perle", "#a9a8a6", "granit", "#4b4b4d"],
        "blanc_cristal": ["Blanc cristal", "#dcdad6", "granit", "#5d5a57"],
        "brun_baltique": ["Brun baltique", "#6b4a35", "granit", "#1f1b19"],
        "vert_ubatuba": ["Vert Ubatuba", "#2e3a33", "granit", "#b49a62"]}},
    "marbre": {"nom": "Marbre", "epaisseur": 30, "fini": "poli", "couleurs": {
        "blanc_carrare": ["Blanc Carrare", "#e9e7e2", "veine", "#a6a7a8"],
        "calacatta_or": ["Calacatta doré", "#f2efe8", "veine", "#c4a46a"],
        "noir_marquina": ["Noir Marquina", "#2a2a2c", "veine", "#e4e2dc"],
        "gris": ["Gris", "#8f9196", "veine", "#d5d6d8"],
        "beige": ["Beige (Crema)", "#d9c7a5", "veine", "#b8a27a"],
        "emperador": ["Brun Emperador", "#6a4b39", "veine", "#c9ab8e"],
        "vert": ["Vert", "#4f6b58", "veine", "#d8e0d6"]}},
    "ceramique": {"nom": "Céramique grand format", "epaisseur": 30, "fini": "satine", "couleurs": {
        "blanc_marbre": ["Blanc effet marbre", "#efedea", "veine", "#adadaf"],
        "pierre_claire": ["Pierre claire", "#d6d0c4", "beton", "#c2bbac"],
        "beton_gris": ["Béton gris", "#9c9c99", "beton", "#888886"],
        "noir_mat": ["Noir mat", "#262626", "uni", ""],
        "chene": ["Effet chêne", "#b98d5f", "bois", "#94693e"]}},
    "stratifie": {"nom": "Stratifié", "epaisseur": 36, "fini": "satine", "couleurs": {
        "blanc": ["Blanc", "#f2f1ee", "uni", ""],
        "gris_pierre": ["Gris pierre", "#a7a59f", "granit", "#7e7c77"],
        "marbre_blanc": ["Effet marbre blanc", "#ecebe7", "veine", "#b2b2b2"],
        "chene_naturel": ["Effet chêne naturel", "#c29a6c", "bois", "#9c7447"],
        "noyer": ["Effet noyer", "#6d4c36", "bois", "#4a3122"],
        "beton": ["Effet béton", "#9a9893", "beton", "#85837e"],
        "noir": ["Noir", "#2b2b2b", "uni", ""]}},
    "bois": {"nom": "Bois massif (bloc de boucher)", "epaisseur": 36, "fini": "mat", "couleurs": {
        "erable": ["Érable", "#e3c99c", "bois", "#c9a876"],
        "chene": ["Chêne", "#c49a66", "bois", "#9e7243"],
        "merisier": ["Merisier", "#a6623d", "bois", "#7d4426"],
        "noyer": ["Noyer", "#5e4030", "bois", "#3e281d"]}},
    "particule": {"nom": "Panneau de particules mélaminé", "epaisseur": 36, "fini": "satine", "couleurs": {
        "blanc": ["Blanc", "#f2f1ee", "uni", ""], "chene": ["Chêne", "#b48a5a", "bois", "#8f673d"],
        "noyer": ["Noyer", "#6b4a33", "bois", "#4a3122"], "gris_beton": ["Gris béton", "#9a9893", "beton", "#86847f"],
        "gris_pierre": ["Gris pierre", "#b0ada6", "granit", "#85827c"], "noir": ["Noir", "#2b2b2b", "uni", ""]}},
    "inox": {"nom": "Acier inoxydable", "epaisseur": 40, "fini": "metal", "couleurs": {
        "brosse": ["Inox brossé", "#c3c6c9", "inox", "#a9adb1"]}},
    "beton": {"nom": "Béton ciré", "epaisseur": 40, "fini": "mat", "couleurs": {
        "gris_clair": ["Gris clair", "#bdbab3", "beton", "#a6a39c"],
        "anthracite": ["Anthracite", "#4d4e4f", "beton", "#3d3e3f"]}},
}
SOUS_PLAN = ("bas", "tiroirs", "lave_vaisselle", "angle_bas", "aveugle_bas")


def longueur_sous_plan(d):
    """Longueur de plan de travail prise par un caisson ; le caisson d'angle en L ajoute son aile voisine."""
    L = float(d.get("largeur") or 0)
    if d.get("type") == "angle_bas":
        L += max(0.0, float(d.get("largeur2") or L) - float(d.get("profondeur") or 560))
    return L


def epaisseur_plan(data):
    """Épaisseur choisie (30, 36 ou 40 mm), sinon celle par défaut du matériau."""
    t, _ = plan_travail(data)
    try:
        ep = int(float(data.get("epaisseur_plan")))
    except (TypeError, ValueError):
        ep = 0
    return ep if ep in EPAISSEURS_PLAN else PLANS_TRAVAIL[t]["epaisseur"]


def plan_travail(data):
    """(type, couleur) du plan de travail, avec repli sur les valeurs par défaut."""
    t = data.get("plan_travail") if data.get("plan_travail") in PLANS_TRAVAIL else "marbre"
    couleurs = PLANS_TRAVAIL[t]["couleurs"]
    c = data.get("couleur_plan") if data.get("couleur_plan") in couleurs else next(iter(couleurs))
    return t, c


FORMES = {"droit": ["A"], "L": ["A", "B"], "U": ["A", "B", "C"], "parallele": ["A", "D"]}
DEBORD_ILOT = 250            # débord du plan de travail de l'îlot côté salle (à confirmer)


def murs_actifs(data):
    """Murs de la pièce selon sa forme (anciens projets : « en_l »), plus « I » pour l'îlot (cuisine en U)."""
    forme = data.get("forme")
    if forme == "libre":                   # pièce dessinée : les murs du dessin
        ids = [str(m.get("id")) for m in data.get("murs_libres") or [] if isinstance(m, dict) and m.get("id")]
        return ids or ["A"]
    if forme not in FORMES:
        forme = "L" if data.get("en_l") else "droit"
    return FORMES[forme] + (["I"] if data.get("ilot") and forme == "U" else [])   # îlot : cuisine en U


def lignes_plan_travail(data):
    """Longueur de plan de travail par mur (somme des caissons sous le plan, à vérifier sur place)."""
    t, c = plan_travail(data)
    pt = PLANS_TRAVAIL[t]
    longueurs, profondeurs = {}, {}
    actifs = murs_actifs(data)
    for d in data.get("caissons", []):
        if d.get("type") not in SOUS_PLAN:
            continue
        mur = d.get("mur") if d.get("mur") in actifs else "A"
        if d.get("libre"):                 # posé librement au sol : plan de travail à part
            mur = "libre"
        try:
            longueurs[mur] = longueurs.get(mur, 0) + longueur_sous_plan(d)
            prof = float(d.get("profondeur") or 560)
        except (TypeError, ValueError):
            continue
        profondeurs[mur] = max(profondeurs.get(mur, 0), prof)
    lignes = []
    for mur in sorted(longueurs):
        prof = profondeurs[mur] + 18 + DEBORD_PLAN
        if mur == "I":                     # îlot : débord côté salle pour les tabourets
            prof += DEBORD_ILOT
        nom = {"I": "Îlot", "libre": "Posés librement"}.get(mur, f"Mur {mur}")
        lignes.append({"repere": nom, "quantite": 1,
                       "designation": f"Plan de travail {pt['nom'].lower()} {epaisseur_plan(data)} mm, "
                                      f"{pt['couleurs'][c][0]} : {longueurs[mur]:g} × {prof:g} mm "
                                      f"(à mesurer sur place)"})
    return lignes


def longueurs_plan_travail(data):
    """[(libellé, longueur en mm, type de plan)] : même regroupement que la liste d'achats."""
    t, _ = plan_travail(data)
    actifs = murs_actifs(data)
    longueurs = {}
    for d in data.get("caissons", []):
        if d.get("type") not in SOUS_PLAN:
            continue
        mur = "libre" if d.get("libre") else (d.get("mur") if d.get("mur") in actifs else "A")
        try:
            longueurs[mur] = longueurs.get(mur, 0) + longueur_sous_plan(d)
        except (TypeError, ValueError):
            continue
    noms = {"I": "Îlot", "libre": "Posés librement"}
    return [(noms.get(m, f"Mur {m}"), longueurs[m], t) for m in sorted(longueurs)]


def equipements(data):
    """Liste des équipements à prévoir (électroménagers, évier, égouttoir, mitigeur)."""
    liste = []
    for d in data.get("caissons", []):
        t, rep = d.get("type"), str(d.get("repere", ""))
        if t in EQUIPEMENTS:
            liste.append({"repere": rep, "designation": f"{nom_equipement(d)} {_entier_ou(d.get('largeur'))} mm",
                          "quantite": 1})
        if t == "bas" and EVIERS.get(d.get("evier") or "aucun"):
            texte = EVIERS[d["evier"]]
            cote = EGOUTTOIRS.get(d.get("egouttoir") or "aucun")
            if cote:
                texte += f" avec égouttoir {cote}"
            liste.append({"repere": rep, "designation": texte, "quantite": 1})
            if d.get("mitigeur", "oui") != "non":
                liste.append({"repere": rep, "designation": "Mitigeur d'évier", "quantite": 1})
    return liste + lignes_plan_travail(data)


def _entier_ou(v):
    try:
        return f"{float(v):g}"
    except (TypeError, ValueError):
        return "?"


def options():
    """Ce que l'interface doit proposer dans ses menus, avec les valeurs par défaut."""
    r = regles_par_defaut()
    defauts = {}
    for code, (nom, cls) in TYPES_CAISSON.items():
        c = cls("X", LARGEUR_DEFAUT.get(code, 600))
        d = {"nom": nom, "largeur": c.largeur, "hauteur": c.hauteur, "profondeur": c.profondeur,
             "portes": c.portes, "tablettes": c.tablettes}
        if code in TYPES_ANGLE:
            d.update(largeur2=c.largeur2)
        if code in TYPES_AVEUGLE:
            d.update(largeur_porte=c.largeur_porte, fileur=c.fileur)
        if code == "tiroirs":
            d.update(tiroirs=c.tiroirs, type_tiroir=c.type_tiroir, marque=c.marque,
                     hauteur_metal=c.hauteur_metal, assemblage_tiroir=c.assemblage_tiroir)
        if code == "haut":
            d.update(ouverture=c.ouverture, systeme=c.systeme)
        defauts[code] = d
    systemes = {}
    for (type_t, marque), s in r.systemes_tiroir.items():
        systemes.setdefault(type_t, {})[marque] = {
            "nom": s["nom"], "hauteurs": list(s.get("hauteurs_dos", {}).keys())}
    return {
        "types_caisson": defauts,
        "types_tiroir": list(TYPES_TIROIR),
        "systemes_tiroir": systemes,
        "assemblages_tiroir": [{"code": a[0], "nom": a[1]} for a in r.assemblages_tiroir],
        "hauteur_pieds": HAUTEUR_PIEDS,
        "ecart_bas_haut": ECART_BAS_HAUT,
        "debord_plan": DEBORD_PLAN,
        "plans_travail": PLANS_TRAVAIL,
        "epaisseurs_plan": EPAISSEURS_PLAN,
        "systemes_relevants": {k: v["nom"] for k, v in r.systemes_relevants.items()},
        "hauteur_colonne": Colonne("X", 600).hauteur,
        "jeu_facade": r.jeu_facade,
        "epaisseur_caisson": r.caisson.epaisseur,
        "equipements": EQUIPEMENTS,
        "teintes_facade": TEINTES_FACADE,
        "teinte_defaut": TEINTE_DEFAUT,
        "eviers": {k: v for k, v in EVIERS.items()},
        "types_ouverture": TYPES_OUVERTURE,
        "ouvertures": OUVERTURES,
        "outils": {"scie": {"nom": "Scie à panneaux", "epaisseur": r.trait_scie, "max": 20},
                   "cnc": {"nom": "CNC", "epaisseur": r.diametre_fraise, "max": 30}},
    }


def _nombre(d, cle, defaut=None):
    v = d.get(cle, defaut)
    if v is None or v == "":
        return defaut
    return float(v)


def _entier(d, cle, defaut=0):
    v = d.get(cle, defaut)
    if v is None or v == "":
        return defaut
    f = float(v)
    if f != int(f):
        raise ValueError(f"{cle} doit être un nombre entier")
    return int(f)


def construire_caisson(d):
    """Crée un caisson du moteur à partir d'un dictionnaire venant de l'interface."""
    type_c = d.get("type")
    if type_c not in TYPES_CAISSON:
        raise ValueError(f"type de caisson inconnu « {type_c} »")
    cls = TYPES_CAISSON[type_c][1]
    rep = str(d.get("repere", "")).strip()
    defaut = cls("X", LARGEUR_DEFAUT.get(type_c, 600))
    commun = dict(largeur=_nombre(d, "largeur"), hauteur=_nombre(d, "hauteur", defaut.hauteur),
                  profondeur=_nombre(d, "profondeur", defaut.profondeur))
    if commun["largeur"] is None:
        raise ValueError(f"{rep or '?'} : largeur manquante")
    if type_c == "tiroirs":
        return cls(rep, tiroirs=_entier(d, "tiroirs", 3),
                   type_tiroir=d.get("type_tiroir", "laterale"), marque=d.get("marque", "blum"),
                   hauteur_metal=d.get("hauteur_metal", "M"),
                   assemblage_tiroir=d.get("assemblage_tiroir", "tourillons_vis"), **commun)
    if type_c in TYPES_ANGLE:
        return cls(rep, largeur2=_nombre(d, "largeur2", commun["largeur"]), coin=d.get("coin") or "debut",
                   tablettes=_entier(d, "tablettes", defaut.tablettes), **commun)
    if type_c in TYPES_AVEUGLE:
        return cls(rep, largeur_porte=_nombre(d, "largeur_porte", defaut.largeur_porte),
                   fileur=_nombre(d, "fileur", defaut.fileur), coin=d.get("coin") or "debut",
                   tablettes=_entier(d, "tablettes", defaut.tablettes), **commun)
    extra = {}
    if type_c == "haut":
        extra = dict(ouverture=d.get("ouverture") or "battante", systeme=d.get("systeme") or "verin")
    return cls(rep, portes=_entier(d, "portes", defaut.portes),
               tablettes=_entier(d, "tablettes", defaut.tablettes), **commun, **extra)


def niches_de(d):
    """Niches d'appareils encastrés envoyées par l'interface pour un caisson."""
    res = []
    for n in d.get("niches") or []:
        try:
            v = {k: float(n[k]) for k in ("y0", "h", "l")}
        except (KeyError, TypeError, ValueError):
            continue
        if v["h"] > 0 and v["l"] > 0:
            res.append({**{k: round(x, 1) for k, x in v.items()}, "nom": str(n.get("nom") or "appareil")[:60],
                        "facade": bool(n.get("facade"))})
    return res


def obstacles_de(d):
    """Obstacles envoyés par l'interface pour un caisson (poteau, poutre, coffrage devant lequel il est posé)."""
    res = []
    for o in d.get("obstacles") or []:
        try:
            v = [float(o[k]) for k in ("x0", "x1", "y0", "y1", "p")]
        except (KeyError, TypeError, ValueError):
            continue
        if v[1] > v[0] and v[3] > v[2] and v[4] > 0:
            res.append(Obstacle(*[round(x, 1) for x in v], nom=str(o.get("nom") or "obstacle")[:60]))
    return res


def construire_projet(data):
    """Renvoie (projet, erreurs de saisie). Un caisson mal saisi n'est pas ajouté mais signalé."""
    projet = Projet(str(data.get("nom") or "Sans nom"), str(data.get("client") or ""),
                    deduire_chant=bool(data.get("deduire_chant", False)))
    erreurs = []
    for d in data.get("caissons", []):
        if d.get("type") in EQUIPEMENTS:
            continue          # équipement : rien à fabriquer
        try:
            c = construire_caisson(d)
            c.obstacles = obstacles_de(d)
            c.niches = niches_de(d)
            c = projet.ajouter(c)
            teinte = teinte_de(data, d)
            if teinte:
                projet.choisir_facade(c.repere, materiau_facade(projet.regles, teinte))
        except (ValueError, TypeError) as e:
            erreurs.append({"niveau": ERREUR, "caisson": str(d.get("repere", "?")), "texte": str(e)})
    return projet, erreurs


def _piece(p):
    return {"nom": p.nom, "materiau": p.materiau.code, "materiau_nom": p.materiau.nom,
            "epaisseur": p.epaisseur, "longueur": p.longueur, "largeur": p.largeur,
            "longueur_coupe": p.longueur_coupe, "largeur_coupe": p.largeur_coupe,
            "quantite": p.quantite, "chants": p.chants.code(), "ep_chant": p.ep_chant,
            "fil": p.materiau.veinage, "caissons": p.caisson,
            "encoches": [{"x": e.x, "y": e.y, "longueur": e.longueur, "largeur": e.largeur,
                          "texte": e.texte(p.longueur, p.largeur)} for e in p.encoches]}


def calculer(data):
    projet, erreurs_saisie = construire_projet(data)
    r = projet.regles
    controles = erreurs_saisie + [{"niveau": m.niveau, "caisson": m.caisson, "texte": m.texte}
                                  for m in projet.controles()]
    # géométrie utile à la vue 3D, calculée par le moteur (façades réelles)
    geometrie = {}
    for c in projet.caissons:
        g = {"portes": None, "tiroirs": None}
        d = c.dimensions_portes(r)
        if d:
            g["portes"] = {"nombre": c.portes, "largeur": d[0], "hauteur": d[1]}
        if c.niches:                     # appareils encastrés : façades seulement autour des niches
            g["zones"] = [{"y0": y0, "hauteur": h, "bandeau": b} for y0, h, b in c.zones_facade(r)]
            g["niches"] = c.niches
        if isinstance(c, CaissonHaut) and c.relevante:
            try:
                n, larg, haut = c.facades_relevantes(r)
                g["relevante"] = {"systeme": c.systeme, "nombre": n, "largeur": larg, "hauteur": haut}
            except ValueError:
                pass
        if isinstance(c, (CaissonAngleBas, CaissonAngleHaut)):
            wa, wb, h = c.portes_pliantes(r)
            g["angle"] = {"porte": wa, "porte_coin": wb, "hauteur": h, "largeur2": c.largeur2}
        if isinstance(c, (CaissonAveugleBas, CaissonAveugleHaut)):
            g["aveugle"] = {"porte": c.largeur_porte - r.jeu_facade, "fileur": c.fileur,
                            "cache": c.partie_aveugle(r), "hauteur": c.hauteur - r.jeu_facade}
        if isinstance(c, CaissonTiroirs):
            g["tiroirs"] = {"nombre": c.tiroirs, "hauteur": c.hauteur_facade(r),
                            "largeur": c.largeur - r.jeu_facade}
        geometrie[c.repere] = g
    # découpe réelle avec l'outil choisi (scie : coupes guillotine, trait = disque ;
    # CNC : imbrication libre, trait = fraise) : nombre exact de panneaux, chute, matière perdue au trait
    outil, trait = reglage_outil(data, r)
    decoupe = {}
    try:
        for m in optimiser(projet, trait_scie=trait, rotation=bool(data.get("rotation", True)), outil=outil):
            surf_pan = len(m.panneaux) * m.longueur * m.largeur / 1e6
            surf_pieces = sum(p.surface_pieces for p in m.panneaux) / 1e6
            # chaque pièce est séparée de ses voisines par un passage d'outil sur deux côtés (approximation)
            trait_m2 = sum((a.longueur + a.largeur) * trait for p in m.panneaux for a in p.placements) / 1e6
            decoupe[m.code] = {"panneaux": len(m.panneaux), "rendement": round(m.rendement, 4),
                               "surface_panneaux_m2": round(surf_pan, 3),
                               "chute_m2": round(max(0.0, surf_pan - surf_pieces), 3),
                               "trait_m2": round(trait_m2, 3), "non_places": len(m.non_places)}
    except ValueError as e:
        controles.append({"niveau": ERREUR, "caisson": "Découpe", "texte": str(e)})
    besoins = [{"code": code, "nom": b["materiau"].nom, "surface_m2": b["surface_m2"],
                "chant_m": b["chant_m"],
                "panneaux": decoupe.get(code, {}).get("panneaux", b["panneaux_estimes"]),
                "estime": code not in decoupe, **{k: v for k, v in decoupe.get(code, {}).items() if k != "panneaux"}}
               for code, b in projet.besoins_matiere().items()]
    return {
        "outil": outil, "epaisseur_outil": trait,
        "liste_coupe": [_piece(p) for p in projet.liste_coupe()],
        "quincaillerie": [{"code": a.code, "designation": a.designation, "quantite": a.quantite}
                          for a in projet.quincaillerie()],
        "controles": controles,
        "bloque": any(m["niveau"] == ERREUR for m in controles),
        "besoins": besoins,
        "chants": [{"epaisseur": e, "metres": m} for e, m in projet.chants_par_epaisseur().items()],
        # chant des façades par couleur : à commander assorti à chaque teinte
        "chants_facade": [{"nom": b["materiau"].nom.replace(f"Façade {r.facade.epaisseur:g} mm", f"Chant {r.chant_facade:g} mm"),
                           "metres": b["chant_m"]}
                          for code, b in projet.besoins_matiere().items()
                          if code.startswith(r.facade.code + "-") and b["chant_m"]],
        "geometrie": geometrie,
        "jeu_facade": r.jeu_facade,
        "equipements": equipements(data),
    }


def reglage_outil(data, regles):
    """(outil, épaisseur) d'après le projet : scie (disque) ou CNC (fraise)."""
    outil = data.get("outil") or "scie"
    ep = data.get("epaisseur_outil")
    if ep in (None, ""):
        ep = data.get("trait_scie")            # anciens projets
    if ep in (None, ""):
        ep = regles.trait_scie if outil == "scie" else regles.diametre_fraise
    return outil, float(ep)


def plans_de_coupe(data):
    """Optimisation de la découpe, prête à dessiner."""
    projet, erreurs_saisie = construire_projet(data)
    r = projet.regles
    outil, trait = reglage_outil(data, r)
    rotation = bool(data.get("rotation", True))
    resultats = optimiser(projet, trait_scie=trait, rotation=rotation, outil=outil)
    pieces = dict(enumerate(projet.liste_coupe(), 1))

    def encoches(a):
        """Encoches de la pièce placée, en coordonnées du panneau (pièce tournée ou non), et leur texte."""
        pc = pieces.get(a.repere)
        if pc is None or not pc.encoches:
            return []
        res = []
        for e in pc.encoches:
            x, y, l, w = (e.y, e.x, e.largeur, e.longueur) if a.tournee else (e.x, e.y, e.longueur, e.largeur)
            res.append({"x": round(a.x + x, 1), "y": round(a.y + y, 1), "longueur": l, "largeur": w,
                        "texte": e.texte(pc.longueur, pc.largeur)})
        return res
    sortie = []
    for m in resultats:
        sortie.append({
            "code": m.code, "nom": m.nom, "epaisseur": m.epaisseur, "longueur": m.longueur,
            "largeur": m.largeur, "veinage": m.veinage, "rendement": round(m.rendement, 4),
            "non_places": [{"repere": n[0], "nom": n[1], "longueur": n[2], "largeur": n[3]} for n in m.non_places],
            "panneaux": [{
                "numero": p.numero, "rendement": round(p.rendement, 4),
                "pieces": [{"repere": a.repere, "nom": a.nom, "caissons": a.caissons, "x": a.x, "y": a.y,
                            "longueur": a.longueur, "largeur": a.largeur, "tournee": a.tournee,
                            "encoches": encoches(a)}
                           for a in p.placements],
                "chutes": [{"x": round(x, 1), "y": round(y, 1), "longueur": round(l, 1), "largeur": round(w, 1)}
                           for (x, y, l, w) in p.libres if min(l, w) >= r.chute_min],
            } for p in m.panneaux],
        })
    return {"materiaux": sortie, "trait_scie": trait, "outil": outil, "rognage": r.rognage, "chute_min": r.chute_min,
            "rotation": rotation, "erreurs_saisie": erreurs_saisie}


def pdf_plans_de_coupe(data):
    """Octets du PDF des plans de coupe (mêmes réglages que la vue interactive)."""
    projet, _ = construire_projet(data)
    outil, trait = reglage_outil(data, projet.regles)
    resultats = optimiser(projet, trait_scie=trait, rotation=bool(data.get("rotation", True)), outil=outil)
    return plans_pdf(projet, resultats, trait, outil)


def zip_cnc_projet(data):
    """ZIP des fichiers de coupe CNC (un DXF par panneau). Refuse s'il reste une erreur."""
    from moteur_cuisine.cnc_dxf import zip_cnc
    from moteur_cuisine.export import _verifier
    projet, erreurs_saisie = construire_projet(data)
    if erreurs_saisie:
        raise ExportBloque("Fichier CNC annulé : " + " ; ".join(f"{e['caisson']} : {e['texte']}"
                                                               for e in erreurs_saisie))
    _verifier(projet, False)
    outil, trait = reglage_outil(data, projet.regles)
    resultats = optimiser(projet, trait_scie=trait, rotation=bool(data.get("rotation", True)), outil=outil)
    return zip_cnc(projet, resultats, trait, outil, projet.regles.rognage)


def _csv_plans(plans, chemin):
    import csv
    with chemin.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["Matériau", "Panneau", "N° pièce", "Pièce", "X", "Y", "Longueur", "Largeur", "Tournée", "Caissons"])
        n = lambda v: f"{v:.1f}".replace(".", ",")
        for m in plans["materiaux"]:
            for p in m["panneaux"]:
                for a in p["pieces"]:
                    w.writerow([m["code"], p["numero"], a["repere"], a["nom"], n(a["x"]), n(a["y"]),
                                n(a["longueur"]), n(a["largeur"]), "oui" if a["tournee"] else "non", a["caissons"]])


# --- fichiers -------------------------------------------------------------

def nom_fichier(nom: str) -> str:
    s = re.sub(r"[^\w\- ]", "", str(nom), flags=re.UNICODE).strip().replace(" ", "_")
    return s[:60] or "projet"


def sauver(data, dossier: Path):
    dossier.mkdir(parents=True, exist_ok=True)
    chemin = dossier / f"{nom_fichier(data.get('nom', 'projet'))}.json"
    chemin.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"fichier": chemin.name}


def lister(dossier: Path):
    if not dossier.exists():
        return []
    return sorted(p.stem for p in dossier.glob("*.json"))


def charger(nom: str, dossier: Path):
    chemin = dossier / f"{nom_fichier(nom)}.json"
    if not chemin.exists():
        raise ValueError(f"projet « {nom} » introuvable")
    return json.loads(chemin.read_text(encoding="utf-8"))


def enregistrer_cnc(data, octets: bytes, dossier: Path):
    """Copie du ZIP CNC dans le dossier du projet (projets/<nom>/) et DXF extraits dans « cnc ».
    Renvoie (dossier « cnc », nombre de fichiers DXF)."""
    import io, shutil, zipfile
    sortie = Path(dossier) / nom_fichier(str(data.get("nom") or "projet"))
    sortie.mkdir(parents=True, exist_ok=True)
    (sortie / "fichiers_cnc.zip").write_bytes(octets)
    shutil.rmtree(sortie / "cnc", ignore_errors=True)
    z = zipfile.ZipFile(io.BytesIO(octets))
    z.extractall(sortie / "cnc")
    return sortie / "cnc", sum(1 for n in z.namelist() if n.lower().endswith(".dxf"))


def exporter(data, dossier: Path):
    """Exporte les CSV et le rapport. Refuse s'il reste une erreur (saisie ou moteur)."""
    projet, erreurs_saisie = construire_projet(data)
    if erreurs_saisie:
        raise ExportBloque("Export annulé : " + " ; ".join(f"{e['caisson']} : {e['texte']}"
                                                          for e in erreurs_saisie))
    sortie = dossier / nom_fichier(projet.nom)
    sortie.mkdir(parents=True, exist_ok=True)
    exporter_liste_coupe(projet, sortie / "liste_de_coupe.csv")
    exporter_quincaillerie(projet, sortie / "accessoires.csv")
    (sortie / "rapport.txt").write_text(rapport_texte(projet), encoding="utf-8")
    _csv_plans(plans_de_coupe(data), sortie / "plans_de_coupe.csv")
    (sortie / "plans_de_coupe.pdf").write_bytes(pdf_plans_de_coupe(data))
    fichiers = ["liste_de_coupe.csv", "accessoires.csv", "plans_de_coupe.pdf", "plans_de_coupe.csv", "rapport.txt"]
    # fichiers CNC : le ZIP et, à côté, les DXF déjà extraits dans le dossier « cnc »
    import io, shutil, zipfile
    octets = zip_cnc_projet(data)
    (sortie / "fichiers_cnc.zip").write_bytes(octets)
    shutil.rmtree(sortie / "cnc", ignore_errors=True)
    zipfile.ZipFile(io.BytesIO(octets)).extractall(sortie / "cnc")
    fichiers += ["fichiers_cnc.zip", "cnc/"]
    eq = equipements(data)
    if eq:
        import csv
        with (sortie / "equipements.csv").open("w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f, delimiter=";")
            w.writerow(["Repère", "Désignation", "Quantité"])
            for e in eq:
                w.writerow([e["repere"], e["designation"], e["quantite"]])
        fichiers.insert(2, "equipements.csv")
    resultat = {"dossier": str(sortie), "fichiers": fichiers, "journal": True}
    try:
        enregistrer_production(data, projet, dossier)
    except (OSError, ValueError) as e:      # les fichiers d'atelier sont faits : on prévient seulement
        resultat["journal"] = False
        resultat["avertissement"] = f"Export fait, mais non ajouté au journal de production : {e}"
    return resultat


# --- rapport de production ---------------------------------------------------

def chemin_journal(dossier: Path) -> Path:
    return Path(dossier) / "_journal" / "journal_production.json"


def enregistrer_production(data, projet, dossier: Path, date=None):
    """Inscrit le projet exporté dans le journal de production (remplace un export précédent du même projet)."""
    types = {}
    for d in data.get("caissons", []):
        if d.get("type") in TYPES_CAISSON:
            types[d["type"]] = types.get(d["type"], 0) + 1
    outil, trait = reglage_outil(data, projet.regles)
    resultats = optimiser(projet, trait_scie=trait, rotation=bool(data.get("rotation", True)), outil=outil)
    entree = production.entree_journal(projet.nom, projet.client, types, resultats,
                                       projet.chants_par_epaisseur(), projet.regles.chute_min, date)
    production.enregistrer(chemin_journal(dossier), entree)
    return entree


def rapport_production(demande, dossier: Path):
    """Synthèse de la production entre deux mois (« 2026-01 » à « 2026-06 »), de 1 à 12 mois."""
    entrees = production.lire_journal(chemin_journal(dossier))
    return production.synthese(entrees, demande.get("debut"), demande.get("fin"))


def pdf_rapport_production(demande, dossier: Path):
    s = rapport_production(demande, dossier)
    atelier = str(demande.get("atelier") or "").strip()[:80]
    if atelier:                      # retenu pour les rapports automatiques
        try:
            ecrire_atelier(dossier, atelier)
        except OSError:
            pass
    return production.rapport_pdf(s, atelier)


def dossier_rapports(dossier: Path) -> Path:
    return Path(dossier) / "rapports"


def ecrire_atelier(dossier: Path, nom: str):
    chemin = Path(dossier) / "_journal" / "atelier.txt"
    chemin.parent.mkdir(parents=True, exist_ok=True)
    chemin.write_text(nom, encoding="utf-8")


def lire_atelier(dossier: Path) -> str:
    chemin = Path(dossier) / "_journal" / "atelier.txt"
    return chemin.read_text(encoding="utf-8").strip() if chemin.exists() else ""


def rapports_automatiques(dossier: Path, aujourd_hui=None):
    """Crée les rapports mensuels et annuels qui manquent (appelé au lancement du logiciel)."""
    entrees = production.lire_journal(chemin_journal(dossier))
    return production.generer_automatiques(entrees, dossier_rapports(dossier), lire_atelier(dossier), aujourd_hui)


def lister_rapports(dossier: Path):
    d = dossier_rapports(dossier)
    if not d.exists():
        return []
    return sorted((p.name for p in d.glob("rapport_*.pdf")), reverse=True)


def lire_rapport(nom: str, dossier: Path) -> bytes:
    if not re.fullmatch(r"rapport_(mensuel_\d{4}-\d{2}|annuel_\d{4})\.pdf", str(nom)):
        raise ValueError("nom de rapport invalide")
    chemin = dossier_rapports(dossier) / nom
    if not chemin.exists():
        raise ValueError(f"rapport « {nom} » introuvable")
    return chemin.read_bytes()


# --- bibliothèque de caissons -------------------------------------------------

def chemin_bibliotheque(dossier: Path) -> Path:
    return Path(dossier) / "_bibliotheque" / "modeles.json"


def bibliotheque(dossier: Path):
    """Modèles standard (d'après les règles de l'atelier) et modèles personnalisés."""
    return {"categories": biblio.CATEGORIES,
            "standards": biblio.standards(options()["types_caisson"]),
            "personnels": biblio.lire(chemin_bibliotheque(dossier))}


def enregistrer_modele(demande, dossier: Path):
    """demande = {"nom": …, "valeurs": {réglages d'un caisson}}. Même nom = mise à jour."""
    return biblio.ajouter(chemin_bibliotheque(dossier), demande.get("nom"), demande.get("valeurs"),
                          construire_caisson)


def supprimer_modele(demande, dossier: Path):
    return biblio.supprimer(chemin_bibliotheque(dossier), str(demande.get("id", "")))


# ------------------------------------------------------------------ devis client

def chemin_tarifs(dossier: Path) -> Path:
    return Path(dossier) / "_reglages" / "tarifs.json"


def tarifs(dossier: Path):
    """Prix unitaires du devis (modifiables par l'utilisateur) et valeurs par défaut."""
    return {"tarifs": devis_mod.lire(chemin_tarifs(dossier)), "defaut": devis_mod.normaliser({}),
            "devises": devis_mod.DEVISES}


def enregistrer_tarifs(data, dossier: Path):
    return {"tarifs": devis_mod.ecrire(chemin_tarifs(dossier), data)}


def devis(data, dossier: Path):
    """Devis du projet avec les tarifs enregistrés (ou ceux envoyés, pour un aperçu)."""
    t = data.get("tarifs") or devis_mod.lire(chemin_tarifs(dossier))
    bois = {k for k, v in TEINTES_FACADE.items() if v.get("bois")}
    noms_plans = {k: v["nom"].lower() for k, v in PLANS_TRAVAIL.items()}
    noms_teintes = {k: v["nom"] for k, v in TEINTES_FACADE.items()}
    noms_modeles = {(typ, k): m["nom"] for typ, ms in MODELES_EQUIPEMENT.items() for k, m in ms.items()}
    return devis_mod.calculer(data, t, longueurs_plan_travail(data), bois, noms_plans, noms_teintes, noms_modeles)


def devis_pdf(data, dossier: Path) -> bytes:
    return devis_mod.pdf(devis(data, dossier))
