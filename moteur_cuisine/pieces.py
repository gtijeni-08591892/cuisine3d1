"""Pièces, accessoires et messages de contrôle."""
from dataclasses import dataclass

from .regles import Materiau


def arrondi(x: float) -> float:
    """Arrondi au dixième de millimètre (évite les 563.99999)."""
    return round(x + 0.0, 1)


@dataclass(frozen=True)
class Chants:
    """Chants collés. longueur_1/2 = les deux grands côtés, largeur_1/2 = les deux petits."""
    longueur_1: bool = False
    longueur_2: bool = False
    largeur_1: bool = False
    largeur_2: bool = False

    @staticmethod
    def tous() -> "Chants":
        return Chants(True, True, True, True)

    @staticmethod
    def avant() -> "Chants":
        return Chants(longueur_1=True)

    def metres(self, longueur: float, largeur: float) -> float:
        nb_l = int(self.longueur_1) + int(self.longueur_2)
        nb_w = int(self.largeur_1) + int(self.largeur_2)
        return (nb_l * longueur + nb_w * largeur) / 1000.0

    def code(self) -> str:
        """Code lisible : 1 = chant, 0 = pas de chant (L1 L2 l1 l2)."""
        return "".join("1" if c else "0" for c in
                       (self.longueur_1, self.longueur_2, self.largeur_1, self.largeur_2))


@dataclass(frozen=True)
class Trou:
    """Perçage dans le repère de la pièce : x le long de la longueur, y le long de la largeur.
    chant = "" : perçage de face (CNC) ; "x0" / "xL" : perçage dans le chant au bout x = 0 / x = longueur
    (perçage horizontal, à faire à la perceuse ou à la tourillonneuse)."""
    x: float
    y: float
    diametre: float
    profondeur: float
    role: str = ""          # tourillon, confirmat, taquet, charnière
    chant: str = ""


@dataclass(frozen=True)
class Piece:
    nom: str
    materiau: Materiau
    longueur: float   # dans le sens du fil
    largeur: float
    quantite: int
    chants: Chants = Chants()
    caisson: str = ""
    ep_chant: float = 0.0     # épaisseur du chant collé sur cette pièce
    deduire_chant: bool = False
    percages: tuple = ()      # tuple de Trou (identique pour toutes les pièces regroupées)
    encoches: tuple = ()      # tuple d'Encoche : rectangles retirés (caisson devant un poteau, une poutre…)

    @property
    def longueur_coupe(self) -> float:
        """Cote à couper : les chants collés sur les petits côtés raccourcissent la longueur."""
        if not self.deduire_chant:
            return self.longueur
        n = int(self.chants.largeur_1) + int(self.chants.largeur_2)
        return arrondi(self.longueur - n * self.ep_chant)

    @property
    def largeur_coupe(self) -> float:
        if not self.deduire_chant:
            return self.largeur
        n = int(self.chants.longueur_1) + int(self.chants.longueur_2)
        return arrondi(self.largeur - n * self.ep_chant)

    @property
    def epaisseur(self) -> float:
        return self.materiau.epaisseur

    @property
    def surface_m2(self) -> float:
        return self.longueur * self.largeur * self.quantite / 1_000_000

    @property
    def metres_chant(self) -> float:
        return self.chants.metres(self.longueur, self.largeur) * self.quantite


@dataclass(frozen=True)
class Article:
    code: str
    designation: str
    quantite: int
    caisson: str = ""


ERREUR = "ERREUR"
AVERTISSEMENT = "AVERTISSEMENT"


@dataclass(frozen=True)
class Message:
    niveau: str   # ERREUR bloque l'export ; AVERTISSEMENT informe seulement
    caisson: str
    texte: str

    def __str__(self) -> str:
        return f"[{self.niveau}] {self.caisson} : {self.texte}"
