"""Appareils encastrés : niches dans les caissons (façades, tablettes fixes, joues)."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import api


def liste(data):
    r = api.calculer(data)
    return r, {(p["nom"], p["longueur"], p["largeur"]): p["quantite"] for p in r["liste_coupe"]}


class TestAppareils(unittest.TestCase):
    def test_four_et_micro_ondes_empiles_dans_une_colonne(self):
        r, l = liste({"nom": "t", "caissons": [{"type": "colonne", "repere": "C1", "largeur": 600, "niches": [
            {"y0": 750, "h": 600, "l": 560, "nom": "four FE1"}, {"y0": 1350, "h": 362, "l": 560, "nom": "micro-ondes MO1"}]}]})
        self.assertEqual(l[("Tablette fixe (niche)", 564.0, 554.0)], 3)          # une seule entre les deux niches
        self.assertEqual(l[("Porte", 747.0, 597.0)], 1)                          # porte du bas
        self.assertEqual(l[("Porte", 325.0, 597.0)], 1)                          # porte du haut
        self.assertEqual([z["y0"] for z in r["geometrie"]["C1"]["zones"]], [0.0, 1712.0])

    def test_colonne_large_recoit_des_joues(self):
        _, l = liste({"nom": "t", "caissons": [{"type": "colonne", "repere": "C2", "largeur": 900, "portes": 2,
                                               "niches": [{"y0": 750, "h": 600, "l": 560, "nom": "four"}]}]})
        self.assertEqual(l[("Joue de niche", 600.0, 554.0)], 2)

    def test_frigo_integre_a_sa_facade(self):
        _, l = liste({"nom": "t", "caissons": [{"type": "colonne", "repere": "C3", "largeur": 600,
                                               "niches": [{"y0": 0, "h": 1780, "l": 560, "nom": "frigo", "facade": True}]}]})
        self.assertIn(("Façade d'appareil intégré", 1777.0, 597.0), l)

    def test_erreurs(self):
        r = api.calculer({"nom": "t", "caissons": [{"type": "bas", "repere": "B1", "largeur": 450,
                                                    "niches": [{"y0": 120, "h": 600, "l": 560, "nom": "four"}]},
                                                   {"type": "tiroirs", "repere": "T1", "largeur": 600,
                                                    "niches": [{"y0": 0, "h": 145, "l": 560, "nom": "tiroir"}]}]})
        err = [m["texte"] for m in r["controles"] if m["niveau"] == "ERREUR"]
        self.assertTrue(any("plus large" in t for t in err))
        self.assertTrue(any("tiroirs ne peut pas" in t for t in err))

    def test_catalogue(self):
        eq = api.options()["equipements"]
        for t in ("four_encastre", "micro_ondes", "plaque", "machine_cafe", "tiroir_chauffant", "frigo_integre", "cave_vin"):
            self.assertIn(t, eq)
            self.assertTrue(eq[t]["modeles"])


if __name__ == "__main__":
    unittest.main()
