"""Caissons entaillés devant un poteau, une poutre ou un coffrage."""
import io
import sys
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import api
from moteur_cuisine.caissons import CaissonBas, CaissonTiroirs, Colonne
from moteur_cuisine.encoches import Encoche, Obstacle, contours, entailler
from moteur_cuisine.regles import regles_par_defaut

R = regles_par_defaut()


def par_nom(pieces):
    return {p.nom: p for p in pieces}


class TestEncoches(unittest.TestCase):
    def test_poteau_sur_le_cote_droit(self):
        c = Colonne("C1", 600)
        c.obstacles = [Obstacle(400, 600, 0, 2040, 150, "poteau")]
        p = par_nom(c.pieces(R))
        e = R.caisson.epaisseur
        pi = c.profondeur_pieces(R)
        self.assertEqual(p["Côté gauche"].largeur, pi)                    # pas touché
        self.assertEqual(p["Côté droit (moins large)"].largeur, pi - (150 - R.fond.epaisseur))
        enc = p["Dessous"].encoches[0]
        self.assertEqual((enc.x, enc.longueur), (400 - e, (600 - 2 * e) - (400 - e)))
        self.assertIn("coin droite-arrière", enc.texte(p["Dessous"].longueur, p["Dessous"].largeur))
        self.assertEqual(p["Fond (moins large)"].largeur, 400)              # fond coupé à la largeur restante
        self.assertTrue(p["Tablette"].encoches)

    def test_poteau_au_milieu_coupe_le_fond_en_deux(self):
        c = Colonne("C2", 600)
        c.obstacles = [Obstacle(200, 400, 0, 2040, 100, "poteau")]
        noms = [p.nom for p in c.pieces(R)]
        self.assertIn("Fond (partie 1/2)", noms)
        self.assertIn("Fond (partie 2/2)", noms)
        d = par_nom(c.pieces(R))["Dessous"]
        self.assertEqual(d.encoches[0].bords(d.longueur, d.largeur), ["yW"])

    def test_coffrage_bas_ne_touche_que_le_bas(self):
        b = CaissonBas("B1", 600, tablettes=1)
        b.obstacles = [Obstacle(0, 600, 0, 200, 100, "coffrage")]
        p = par_nom(b.pieces(R))
        self.assertTrue(p["Côté gauche"].encoches and p["Côté droit"].encoches)
        self.assertIn("Dessous (moins large)", p)
        self.assertFalse(p["Tablette"].encoches)                           # tablette au-dessus du coffrage
        self.assertEqual(p["Traverse arrière"].encoches, ())

    def test_obstacle_au_milieu_du_caisson(self):
        c = Colonne("C1", 600, tablettes=4)
        c.obstacles = [Obstacle(200, 400, 750, 1000, 300, "poutre")]      # ni au sol ni au plafond, ni sur un côté
        p = c.pieces(R)
        fond = [x for x in p if x.nom == "Fond"][0]
        self.assertEqual(fond.encoches[0].bords(fond.longueur, fond.largeur), [])   # découpe intérieure
        self.assertEqual(len(contours(fond.longueur, fond.largeur, fond.encoches)), 2)
        tabs = [x for x in p if x.nom == "Tablette"]
        self.assertEqual(sum(t.quantite for t in tabs), 4)
        self.assertEqual(sum(t.quantite for t in tabs if t.encoches), 1)            # seule celle à ~820 mm
        self.assertFalse([x for x in p if x.nom.startswith("Côté") and x.encoches])

    def test_trop_profond_est_une_erreur(self):
        b = CaissonBas("B1", 600)
        b.obstacles = [Obstacle(0, 300, 0, 720, 600, "poteau")]
        self.assertTrue(any(m.niveau == "ERREUR" for m in b.controles(R)))

    def test_tiroirs_coulisses_plus_courtes(self):
        t = CaissonTiroirs("T1", 600)
        avant = t.coulisse(R)
        t.obstacles = [Obstacle(0, 600, 0, 720, 150, "poteau")]
        self.assertLess(t.coulisse(R), avant)

    def test_contours(self):
        b = contours(1000, 500, [Encoche(0, 400, 200, 100)])
        self.assertEqual(len(b), 1)
        self.assertEqual(len(b[0]), 6)                                      # forme en L
        self.assertEqual(len(contours(1000, 500, [Encoche(300, 100, 200, 100)])), 2)   # découpe intérieure
        self.assertEqual(entailler(Colonne("X", 600).pieces(R)[0], 0, 9999, 0, 9999), [])

    def test_api_pdf_dxf_csv(self):
        data = {"nom": "Enc", "caissons": [
            {"type": "colonne", "repere": "C1", "largeur": 600,
             "obstacles": [{"x0": 400, "x1": 600, "y0": 0, "y1": 2040, "p": 150, "nom": "poteau P1"}]},
            {"type": "bas", "repere": "B1", "largeur": 600, "obstacles": [{"x0": "a"}]}]}
        res = api.calculer(data)
        avec = [p for p in res["liste_coupe"] if p["encoches"]]
        self.assertTrue(avec and "poteau P1" in avec[0]["encoches"][0]["texte"])
        pdf = api.pdf_plans_de_coupe(data)
        self.assertIn(b"Pi\xe8ces entaill\xe9es", pdf)
        z = zipfile.ZipFile(io.BytesIO(api.zip_cnc_projet(data)))
        dxf = "".join(z.read(n).decode() for n in z.namelist() if n.endswith(".dxf"))
        self.assertIn("POLYLINE", dxf)


if __name__ == "__main__":
    unittest.main()
