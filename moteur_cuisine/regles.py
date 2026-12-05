"""Matériaux et règles de construction de l'atelier.

Toutes les dimensions sont en millimètres.
Ces valeurs par défaut sont un point de départ : chaque atelier
les remplace par ses propres règles (voir le cahier des charges).
"""
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Materiau:
    code: str
    nom: str
    epaisseur: float
    longueur_brute: float  # dimension du panneau brut, dans le sens du fil
    largeur_brute: float
    veinage: bool = False  # True = la pièce ne peut pas être tournée sur le panneau

    def __post_init__(self):
        if self.epaisseur <= 0 or self.longueur_brute <= 0 or self.largeur_brute <= 0:
            raise ValueError(f"Matériau {self.code} : dimensions invalides")


@dataclass(frozen=True)
class Regles:
    caisson: Materiau
    fond: Materiau
    facade: Materiau
    tiroir: Materiau
    fond_tiroir: Materiau
    jeu_facade: float = 3.0            # joint entre façades (et total sur la hauteur)
    retrait_tablette: float = 20.0     # retrait de la tablette par rapport à l'avant
    jeu_tablette: float = 1.0          # jeu par côté pour les tablettes réglables
    largeur_traverse: float = 80.0     # traverses du haut des caissons bas
    jeu_coulisse: float = 13.0         # espace par côté pour la coulisse latérale
    jeu_arriere_coulisse: float = 10.0 # espace minimal derrière la coulisse
    ecart_facade_caisse: float = 40.0  # hauteur façade - hauteur caisse de tiroir
    longueurs_coulisses: tuple = (250, 300, 350, 400, 450, 500, 550, 600)
    rognage: float = 10.0              # bande perdue sur chaque bord du panneau brut
    trait_scie: float = 4.0            # épaisseur du trait de scie (validé par l'atelier)
    diametre_fraise: float = 12.0      # CNC : diamètre de la fraise de découpe (à confirmer)
    chute_min: float = 150.0           # plus petit côté d'une chute qu'on garde (validé par l'atelier)
    largeur_max_porte: float = 600.0       # avertissement si une porte dépasse cette largeur
    largeur_max_une_porte: float = 600.0   # au-delà, 2 portes obligatoires (règle de l'atelier)
    portee_max_tablette: float = 800.0
    hauteur_min_caisse_tiroir: float = 60.0
    largeur_min_caisson: float = 150.0
    rendement_panneau: float = 0.80    # pour l'estimation du nombre de panneaux
    chant_caisson: float = 0.5         # épaisseur du chant des pièces de caisson et de tiroir
    chant_facade: float = 1.0          # épaisseur du chant des façades
    deduire_chant: bool = False        # True = cote de coupe = cote finie - épaisseur des chants
    # Assemblage des caissons : tourillons + vis confirmat
    tourillon: str = "Tourillon 8 × 30 mm"
    vis_assemblage: str = "Vis confirmat 7 × 50 mm"
    tourillons_par_joint: int = 3      # dessous ou dessus contre un côté
    vis_par_joint: int = 2
    tourillons_par_joint_haut: int = 2 # caissons hauts (peu profonds)
    vis_par_joint_haut: int = 2
    tourillons_par_bout_traverse: int = 1
    vis_par_bout_traverse: int = 1
    vis_visibles: bool = True          # les confirmat passent par l'extérieur des côtés
    # Caisses de tiroir : 4 coins par tiroir, assemblage au choix (valeurs à confirmer)
    vis_tiroir: str = "Vis 4 × 40 mm"
    assemblages_tiroir: tuple = (
        # (code, description, tourillons par coin, vis de tiroir par coin)
        ("tourillons_vis", "Tourillons + vis", 2, 1),
        ("vis", "Vis seulement", 0, 2),
        ("tourillons", "Tourillons collés", 2, 0),
    )
    rainure_fond: float = 8.0               # profondeur de la rainure du fond (à confirmer)
    jeu_rainure: float = 1.0
    # Perçages (fichiers CNC). Valeurs courantes, à confirmer à l'atelier.
    marge_percage: float = 37.0            # premier et dernier perçage depuis l'avant / l'arrière
    tourillon_diametre: float = 8.0
    tourillon_prof_face: float = 12.0      # dans la face du côté
    tourillon_prof_chant: float = 20.0     # dans le chant du dessous / dessus / traverse
    confirmat_diametre_face: float = 7.0   # traversant dans le côté (vis visibles à l'extérieur)
    confirmat_diametre_chant: float = 5.0
    confirmat_prof_chant: float = 35.0
    taquet_diametre: float = 5.0
    taquet_profondeur: float = 12.0
    taquet_recul: float = 37.0             # rangées à 37 de l'avant et de l'arrière
    taquet_pas: float = 32.0               # système 32
    taquet_marge: float = 96.0             # zone de taquets : à 96 du dessous et du dessus
    charniere_diametre: float = 35.0
    charniere_profondeur: float = 13.0
    charniere_bord: float = 22.5           # centre du godet depuis le bord de la porte
    charniere_bout: float = 100.0          # centre du godet depuis le haut / le bas de la porte
    # Ouverture relevante (basculante) des caissons hauts.
    # Plages de hauteur de caisson tirées du catalogue Blum AVENTOS (à vérifier
    # au catalogue en vigueur) ; la force du mécanisme se choisit selon le poids
    # de la façade (facteur de puissance Blum).
    hauteur_pieds: float = 150.0          # pieds réglables (socle)
    densite_facade: float = 750.0          # kg/m³ pour estimer le poids de façade (à confirmer)
    systemes_relevants: dict = field(default_factory=lambda: {
        "verin": {"nom": "Vérins à gaz + charnières", "code": "VER-GAZ", "facades": 1,
                  "hauteur": None, "largeur": (None, 1200), "charnieres": True},
        "aventos_hk": {"nom": "Blum AVENTOS HK top", "code": "AV-HK", "facades": 1,
                       "hauteur": None, "largeur": (None, 1800), "charnieres": False},
        "aventos_hk_xs": {"nom": "Blum AVENTOS HK-XS", "code": "AV-HKXS", "facades": 1,
                          "hauteur": (240, 600), "largeur": (None, 1800), "charnieres": True},
        "aventos_hf": {"nom": "Blum AVENTOS HF (pliante, 2 façades)", "code": "AV-HF", "facades": 2,
                       "hauteur": (480, 1040), "largeur": (380, 1800), "charnieres": True},
        "aventos_hs": {"nom": "Blum AVENTOS HS (relevante par-dessus)", "code": "AV-HS", "facades": 1,
                       "hauteur": (350, 800), "largeur": (380, 1800), "charnieres": False},
        "aventos_hl": {"nom": "Blum AVENTOS HL (relevante parallèle)", "code": "AV-HL", "facades": 1,
                       "hauteur": (300, 580), "largeur": (380, 1800), "charnieres": False},
    })
    # Systèmes de tiroirs par marque. Cotes tirées des catalogues des fabricants
    # (panneau de 16 mm). LW = largeur intérieure du caisson, NL = longueur nominale.
    systemes_tiroir: dict = field(default_factory=lambda: {
        ("sous_montee", "blum"): {
            "nom": "Blum TANDEM / MOVENTO",
            "longueurs": (270, 300, 350, 400, 450, 500, 550, 600),
            "marge_arriere": 10.0,          # marge prudente
            "retrait_largeur": 42.0,        # largeur intérieure tiroir = LW - 42
            "retrait_longueur": 10.0,       # longueur tiroir = NL - 10
            "epaisseur_max": 16.0,
        },
        ("sous_montee", "grass"): {
            "nom": "Grass Dynapro",
            "longueurs": (250, 270, 300, 350, 400, 450, 500, 550, 600),
            "marge_arriere": 3.0,           # profondeur min = NL + 3
            "retrait_largeur": 42.0,        # LWS = LWK - 42
            "retrait_longueur": 10.0,       # SKL = NL - 10
            "epaisseur_max": 16.0,
        },
        ("metal", "blum"): {
            "nom": "Blum TANDEMBOX antaro",
            "longueurs": (270, 300, 350, 400, 450, 500, 550, 600, 650),
            "marge_arriere": 3.0,           # profondeur min = NL + 3
            "fond_retrait_largeur": 75.0,   # fond = LW - 75
            "fond_retrait_longueur": 24.0,  # fond = NL - 24 (dos en panneau)
            "dos_retrait_largeur": 87.0,    # dos = LW - 87
            "hauteurs_dos": {"M": 84, "K": 116, "C": 167, "D": 199},
        },
        ("metal", "metabox"): {
            "nom": "Blum METABOX",
            "longueurs": (270, 350, 400, 450, 500, 550),
            "marge_arriere": 4.0,           # profondeur min = NL + 4
            "fond_retrait_largeur": 31.0,   # fond = LW - 31
            "fond_retrait_longueur": 2.0,   # fond = NL - 2
            "dos_retrait_largeur": 31.0,    # dos = LW - 31
            # Côtés : N 54, M 86, K 118, H 150. Dos officiels N 39 et M 71 (= côté - 15) ;
            # K et H déduits de la même règle, à vérifier sur un premier tiroir.
            "hauteurs_dos": {"N": 39, "M": 71, "K": 103, "H": 135},
            "hauteurs_a_verifier": ("K", "H"),
        },
        ("metal", "grass"): {
            "nom": "Grass Vionaro",
            "longueurs": (270, 300, 350, 400, 450, 500, 550, 600),
            "marge_arriere": 3.0,           # MET = NL + 3
            "fond_retrait_largeur": 21.0,   # BB = LWK - 21
            "fond_retrait_longueur": 12.0,  # BL = NL - 12
            "dos_retrait_largeur": 42.0,    # RWB = LWK - 42
            "hauteurs_dos": {},             # hauteur du dos à fournir par l'atelier
        },
    })


def regles_par_defaut() -> Regles:
    return Regles(
        # Formats de panneaux de l'atelier (validés le 1er décembre 2026)
        caisson=Materiau("MEL18", "Mélamine 18 mm", 18, 3750, 2500),
        fond=Materiau("MEL6", "Panneau de fond 6 mm", 6, 3750, 2500),
        facade=Materiau("FAC18", "Façade 18 mm (veinée)", 18, 3750, 2500, veinage=True),
        tiroir=Materiau("MEL16", "Mélamine 16 mm", 16, 2500, 1750),
        fond_tiroir=Materiau("MEL6T", "Fond de tiroir 6 mm", 6, 2500, 1750),
    )
