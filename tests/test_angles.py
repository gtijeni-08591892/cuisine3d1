"""Caissons d'angle : en L (portes pliantes, pièces découpées en L) et coin aveugle (porte, fileur, partie cachée)."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import api
from moteur_cuisine import CaissonAngleBas, CaissonAngleHaut, CaissonAveugleBas, CaissonAveugleHaut
from moteur_cuisine.regles import regles_par_defaut

R = regles_par_defaut()


def pieces(c):
    return {p.nom: p for p in c.pieces(R)}


class TestAngleEnL(unittest.TestCase):
    def test_pieces_en_L(self):
        p = pieces(CaissonAngleBas("B1", 900, 900))
        for nom in ("Dessous (en L)", "Dessus (en L)", "Tablette (en L)"):
            self.assertEqual(len(p[nom].encoches), 1, nom)
        d = p["Dessous (en L)"]
        e = d.encoches[0]
        # il reste une bande de la profondeur des côtés (560 - fond 6) le long de chaque mur
        self.assertAlmostEqual(d.largeur - e.largeur, 554)
        self.assertAlmostEqual(e.x, 554)
        self.assertIn("coin droite-avant", e.texte(d.longueur, d.largeur))

    def test_portes_pliantes(self):
        wa, wb, h = CaissonAngleBas("B1", 900, 900).portes_pliantes(R)
        self.assertEqual((wa, wb, h), (900 - 560 - 3, 900 - 560 - 18 - 3, 717))
        p = pieces(CaissonAngleBas("B1", 900, 900))
        self.assertIn("Porte pliante", p)
        self.assertIn("Porte pliante (côté coin)", p)

    def test_ailes_differentes_et_haut(self):
        c = CaissonAngleHaut("H1", 600, 700)
        p = pieces(c)
        self.assertEqual(p["Fond (aile)"].largeur, 700 - 6)
        self.assertTrue(any(a.code == "SUS-REG" for a in c.quincaillerie(R)))
        self.assertFalse([m for m in c.controles(R) if m.niveau == "ERREUR"])

    def test_aile_trop_courte(self):
        msgs = CaissonAngleBas("B1", 650, 900).controles(R)
        self.assertTrue(any(m.niveau == "ERREUR" and "aile du mur" in m.texte for m in msgs))

    def test_quincaillerie(self):
        q = {a.code: a.quantite for a in CaissonAngleBas("B1", 900, 900).quincaillerie(R)}
        self.assertEqual(q["CHA-PLI"], 2)
        self.assertEqual(q["PIE-REG"], 6)


class TestCoinAveugle(unittest.TestCase):
    def test_pieces(self):
        p = pieces(CaissonAveugleBas("B2", 1100))
        self.assertEqual(p["Porte"].largeur, 447)
        self.assertEqual(p["Fileur"].largeur, 75)
        self.assertEqual(p["Panneau aveugle (caché)"].largeur, 1100 - 450 - 75)

    def test_partie_cachee_trop_courte(self):
        msgs = CaissonAveugleBas("B2", 1000).controles(R)
        self.assertTrue(any("partie aveugle" in m.texte for m in msgs))

    def test_porte_trop_large(self):
        msgs = CaissonAveugleHaut("H2", 1300, largeur_porte=700).controles(R)
        self.assertTrue(any(m.niveau == "ERREUR" and "porte de 700" in m.texte for m in msgs))


class TestApi(unittest.TestCase):
    DATA = {"nom": "Angles", "forme": "L", "caissons": [
        {"id": "a", "type": "angle_bas", "repere": "B1", "largeur": 900, "largeur2": 900, "mur": "A"},
        {"id": "b", "type": "aveugle_haut", "repere": "H1", "largeur": 800, "largeur_porte": 400, "fileur": 50, "mur": "A"}]}

    def test_options_et_calcul(self):
        o = api.options()["types_caisson"]
        self.assertEqual(o["angle_bas"]["largeur"], 900)
        self.assertEqual(o["aveugle_bas"]["fileur"], 75)
        r = api.calculer(self.DATA)
        self.assertFalse(r["bloque"])
        self.assertIn("angle", r["geometrie"]["B1"])
        self.assertIn("aveugle", r["geometrie"]["H1"])

    def test_plan_de_travail_avec_aile(self):
        (_, L, _), = api.longueurs_plan_travail(self.DATA)
        self.assertEqual(L, 900 + 900 - 560)

    def test_cnc_et_pdf(self):
        self.assertTrue(api.zip_cnc_projet(self.DATA))
        self.assertTrue(api.pdf_plans_de_coupe(self.DATA).startswith(b"%PDF"))


if __name__ == "__main__":
    unittest.main()
