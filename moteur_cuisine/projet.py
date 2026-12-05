"""Projet de cuisine : regroupe les caissons et consolide les listes."""
import math
from dataclasses import replace
from collections import OrderedDict

from .pieces import Piece, Article, ERREUR
from .regles import Regles, regles_par_defaut


class Projet:
    def __init__(self, nom: str, client: str = "", regles: Regles = None, deduire_chant: bool = None):
        self.nom = nom
        self.client = client
        self.regles = regles or regles_par_defaut()
        self.caissons = []
        self.facades = {}          # repère -> Materiau de façade propre à ce caisson (couleur choisie)
        if deduire_chant is not None:
            self.choisir_deduction_chant(deduire_chant)

    def choisir_deduction_chant(self, deduire: bool):
        """Choix fait projet par projet : retirer ou non l'épaisseur du chant des cotes de coupe."""
        if not isinstance(deduire, bool):
            raise ValueError("Le choix de déduction du chant doit être oui (True) ou non (False)")
        self.regles = replace(self.regles, deduire_chant=deduire)

    def ajouter(self, caisson):
        if any(c.repere == caisson.repere for c in self.caissons):
            raise ValueError(f"Le repère {caisson.repere} existe déjà dans le projet")
        self.caissons.append(caisson)
        return caisson

    # --- listes ----------------------------------------------------------
    def choisir_facade(self, repere: str, materiau):
        """Façades d'un caisson dans un autre matériau (autre couleur) : coupées sur leurs propres panneaux."""
        if materiau is None:
            self.facades.pop(repere, None)
        else:
            self.facades[repere] = materiau

    def toutes_pieces(self):
        res = []
        for c in self.caissons:
            m = self.facades.get(c.repere)
            for p in c.pieces(self.regles):
                if m is not None and p.materiau is self.regles.facade:
                    p = replace(p, materiau=m)
                res.append(p)
        return res

    def liste_coupe(self):
        """Pièces identiques regroupées (même nom, matériau, dimensions et chants)."""
        groupes = OrderedDict()
        for p in self.toutes_pieces():
            cle = (p.nom, p.materiau.code, p.longueur, p.largeur, p.chants, p.ep_chant, p.percages, p.encoches)
            if cle in groupes:
                q, reps, ref = groupes[cle]
                groupes[cle] = (q + p.quantite, reps + [p.caisson], ref)
            else:
                groupes[cle] = (p.quantite, [p.caisson], p)
        resultat = []
        for q, reps, ref in groupes.values():
            reperes = ", ".join(dict.fromkeys(reps))
            resultat.append(Piece(ref.nom, ref.materiau, ref.longueur, ref.largeur, q, ref.chants, reperes,
                                  ref.ep_chant, ref.deduire_chant, ref.percages, ref.encoches))
        return resultat

    def quincaillerie(self):
        totaux = OrderedDict()
        for c in self.caissons:
            for a in c.quincaillerie(self.regles):
                cle = (a.code, a.designation)
                totaux[cle] = totaux.get(cle, 0) + a.quantite
        return [Article(code, des, q) for (code, des), q in totaux.items()]

    def controles(self):
        return [m for c in self.caissons for m in c.controles(self.regles)]

    def a_des_erreurs(self) -> bool:
        return any(m.niveau == ERREUR for m in self.controles())

    # --- résumé matières -------------------------------------------------
    def besoins_matiere(self):
        """Par matériau : surface (m²), chant (m) et estimation du nombre de panneaux."""
        res = OrderedDict()
        for p in self.toutes_pieces():
            d = res.setdefault(p.materiau.code, {"materiau": p.materiau, "surface_m2": 0.0, "chant_m": 0.0})
            d["surface_m2"] += p.surface_m2
            d["chant_m"] += p.metres_chant
        r = self.regles
        for d in res.values():
            m = d["materiau"]
            utile = (m.longueur_brute - 2 * r.rognage) * (m.largeur_brute - 2 * r.rognage) / 1_000_000
            d["surface_m2"] = round(d["surface_m2"], 3)
            d["chant_m"] = round(d["chant_m"], 2)
            d["panneaux_estimes"] = math.ceil(d["surface_m2"] / (utile * r.rendement_panneau)) if d["surface_m2"] else 0
        return res

    def chants_par_epaisseur(self):
        """Mètres de chant à prévoir, par épaisseur (mm)."""
        res = OrderedDict()
        for p in self.toutes_pieces():
            if p.metres_chant:
                res[p.ep_chant] = round(res.get(p.ep_chant, 0.0) + p.metres_chant, 2)
        return res
