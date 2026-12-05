"""Tests de l'optimisation de la découpe : chaque plan est revérifié par un contrôle indépendant."""
import random
import unittest
from dataclasses import replace

from moteur_cuisine import (Projet, CaissonBas, CaissonHaut, CaissonTiroirs, Colonne, regles_par_defaut,
                            Materiau, Piece, Chants, optimiser, verifier)
from moteur_cuisine.optimisation import optimiser_materiau

R = regles_par_defaut()
MEL = Materiau("MEL18", "Mélamine 18", 18, 3750, 2500)
VEINE = Materiau("FAC18", "Façade veinée", 18, 3750, 2500, veinage=True)


def lignes(*dims, mat=MEL):
    return [(i, Piece(f"P{i}", mat, L, W, q)) for i, (L, W, q) in enumerate(dims, 1)]


class TestOptimiseur(unittest.TestCase):
    def test_simple_un_panneau(self):
        r = optimiser_materiau(lignes((1000, 1000, 4)), MEL, 10, 4)
        self.assertEqual(len(r.panneaux), 1)
        self.assertEqual(len(r.panneaux[0].placements), 4)
        self.assertEqual(verifier(r, 10, 4), [])

    def test_quantites_conservees(self):
        r = optimiser_materiau(lignes((720, 554, 10), (564, 554, 5), (564, 80, 8)), MEL, 10, 4)
        self.assertEqual(sum(len(p.placements) for p in r.panneaux), 23)
        self.assertEqual(verifier(r, 10, 4), [])

    def test_zone_utile_et_trait_de_scie(self):
        # 3730 utiles en longueur : 3 pièces de 1240 + 2 traits de 4 = 3728 -> tiennent sur une ligne
        r = optimiser_materiau(lignes((1240, 2480, 3)), MEL, 10, 4)
        self.assertEqual(len(r.panneaux), 1)
        # avec un trait de 6 : 3732 > 3730 -> il faut un 2e panneau
        r = optimiser_materiau(lignes((1240, 2480, 3)), MEL, 10, 6)
        self.assertEqual(len(r.panneaux), 2)
        self.assertEqual(verifier(r, 10, 6), [])

    def test_veinage_jamais_tourne(self):
        r = optimiser_materiau(lignes((2000, 600, 6), mat=VEINE), VEINE, 10, 4)
        self.assertTrue(all(not a.tournee for p in r.panneaux for a in p.placements))
        self.assertEqual(verifier(r, 10, 4), [])

    def test_rotation_si_permise(self):
        # 2600 de long ne tient qu'en travers... non : 2600 > 2480 utile en largeur,
        # mais une pièce 400 × 3000 non veinée doit être tournée pour tenir
        r = optimiser_materiau(lignes((400, 3000, 1)), MEL, 10, 4)
        self.assertEqual(len(r.non_places), 0)
        self.assertTrue(r.panneaux[0].placements[0].tournee)
        r = optimiser_materiau(lignes((400, 3000, 1), mat=VEINE), VEINE, 10, 4)
        self.assertEqual(len(r.non_places), 1)          # veinée : impossible de la tourner

    def test_piece_trop_grande(self):
        r = optimiser_materiau(lignes((4000, 500, 1), (500, 500, 2)), MEL, 10, 4)
        self.assertEqual([n[1] for n in r.non_places], ["P1"])
        self.assertEqual(sum(len(p.placements) for p in r.panneaux), 2)

    def test_hasard_toujours_valide(self):
        alea = random.Random(42)
        for essai in range(60):
            dims = [(alea.randint(60, 2400), alea.randint(60, 1200), alea.randint(1, 6)) for _ in range(alea.randint(1, 12))]
            mat = VEINE if essai % 3 == 0 else MEL
            trait = alea.choice([0, 3.2, 4, 5])
            r = optimiser_materiau(lignes(*dims, mat=mat), mat, 10, trait)
            self.assertEqual(verifier(r, 10, trait), [], dims)
            total = sum(q for _, _, q in dims)
            self.assertEqual(sum(len(p.placements) for p in r.panneaux) + len(r.non_places), total)

    def test_meme_resultat_a_chaque_fois(self):
        a = optimiser_materiau(lignes((720, 554, 10), (300, 200, 7)), MEL, 10, 4)
        b = optimiser_materiau(lignes((720, 554, 10), (300, 200, 7)), MEL, 10, 4)
        self.assertEqual([p.placements for p in a.panneaux], [p.placements for p in b.panneaux])


class TestModeCNC(unittest.TestCase):
    """Placement libre (CNC) : écart = diamètre de la fraise entre les pièces."""
    def test_hasard_toujours_valide(self):
        alea = random.Random(7)
        for essai in range(50):
            dims = [(alea.randint(60, 2400), alea.randint(60, 1200), alea.randint(1, 6)) for _ in range(alea.randint(1, 12))]
            mat = VEINE if essai % 3 == 0 else MEL
            fraise = alea.choice([6, 8, 10, 12])
            r = optimiser_materiau(lignes(*dims, mat=mat), mat, 10, fraise, guillotine=False)
            self.assertEqual(verifier(r, 10, fraise), [], dims)
            self.assertEqual(sum(len(p.placements) for p in r.panneaux) + len(r.non_places),
                             sum(q for _, _, q in dims))
            for p in r.panneaux:       # chutes : dans la zone utile, sans chevaucher de pièce
                for (x, y, l, w) in p.libres:
                    self.assertGreaterEqual(x, 10 - 1e-6)
                    self.assertLessEqual(x + l, p.longueur - 10 + 1e-6)
                    for a in p.placements:
                        self.assertTrue(x >= a.x + a.longueur or x + l <= a.x or
                                        y >= a.y + a.largeur or y + w <= a.y)

    def test_bord_utile_atteint(self):
        # 3 pièces de 1236 + 2 écarts de 12 = 3732 > 3730 : il faut 2 panneaux ;
        # avec 1235 : 3729 -> 1 panneau, la dernière pièce touche le bord utile
        self.assertEqual(len(optimiser_materiau(lignes((1236, 2480, 3)), MEL, 10, 12, guillotine=False).panneaux), 2)
        r = optimiser_materiau(lignes((1235, 2480, 3)), MEL, 10, 12, guillotine=False)
        self.assertEqual(len(r.panneaux), 1)
        self.assertEqual(verifier(r, 10, 12), [])

    def test_cnc_au_moins_aussi_bon_sur_cas_typique(self):
        pr = Projet("Test")
        for i, l in enumerate((450, 600, 900, 600, 450, 300)):
            pr.ajouter(CaissonBas(f"B{i}", l, portes=1 if l <= 600 else 2))
        pr.ajouter(Colonne("C1", 600, portes=2))
        scie = optimiser(pr, trait_scie=12, outil="scie")
        cnc = optimiser(pr, trait_scie=12, outil="cnc")
        for a, b in zip(scie, cnc):
            self.assertEqual(verifier(b, R.rognage, 12), [])
            self.assertLessEqual(len(b.panneaux), len(a.panneaux) + 1)

    def test_outil_et_valeurs(self):
        pr = Projet("Test")
        pr.ajouter(CaissonBas("B1", 600))
        self.assertTrue(optimiser(pr, outil="cnc"))                 # fraise par défaut 12
        with self.assertRaises(ValueError):
            optimiser(pr, outil="laser")
        with self.assertRaises(ValueError):
            optimiser(pr, trait_scie=25, outil="scie")             # disque trop épais
        self.assertTrue(optimiser(pr, trait_scie=25, outil="cnc"))  # fraise de 25 permise


class TestOptimisationProjet(unittest.TestCase):
    def projet(self, **kw):
        pr = Projet("Test", **kw)
        for i, l in enumerate((450, 600, 900, 600)):
            pr.ajouter(CaissonBas(f"B{i}", l, portes=1 if l <= 600 else 2))
        pr.ajouter(CaissonTiroirs("T1", 600, type_tiroir="metal", marque="metabox"))
        pr.ajouter(CaissonHaut("H1", 900, portes=2))
        pr.ajouter(Colonne("C1", 600, portes=2))
        return pr

    def test_projet_complet_valide(self):
        pr = self.projet()
        res = optimiser(pr)
        codes = {r.code for r in res}
        self.assertEqual(codes, {p.materiau.code for p in pr.liste_coupe()})
        for r in res:
            self.assertEqual(verifier(r, R.rognage, R.trait_scie), [])
            self.assertEqual(r.non_places, [])
        places = sum(len(p.placements) for r in res for p in r.panneaux)
        self.assertEqual(places, sum(p.quantite for p in pr.liste_coupe()))

    def test_cotes_de_coupe_utilisees(self):
        pr = self.projet(deduire_chant=True)
        fac = next(r for r in optimiser(pr) if r.code == "FAC18")
        porte = next(a for p in fac.panneaux for a in p.placements if a.nom == "Porte" and "B0" in a.caissons)
        self.assertEqual((porte.longueur, porte.largeur), (715, 445))   # 717 × 447 finie, chant 1 mm × 2

    def test_trait_invalide(self):
        with self.assertRaises(ValueError):
            optimiser(self.projet(), trait_scie=-1)


if __name__ == "__main__":
    unittest.main()
