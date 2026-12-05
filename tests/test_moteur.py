"""Tests du moteur de calcul.

Lancer depuis le dossier « moteur » :  python -m unittest discover -s tests -v
Chaque fois qu'une cuisine réelle de l'atelier est validée, ajouter ici
un test qui vérifie que le logiciel retrouve exactement ses pièces.
"""
import csv
import tempfile
import unittest
from pathlib import Path

from moteur_cuisine import (CaissonBas, CaissonHaut, CaissonTiroirs, Colonne, Projet,
                            regles_par_defaut, nb_charnieres, longueur_coulisse,
                            exporter_liste_coupe, exporter_quincaillerie, rapport_texte,
                            ExportBloque, ERREUR, AVERTISSEMENT)

R = regles_par_defaut()


def par_nom(pieces):
    return {p.nom: p for p in pieces}


class TestCaissonBas(unittest.TestCase):
    def setUp(self):
        self.p = par_nom(CaissonBas("B1", 600, 720, 580, portes=1, tablettes=1).pieces(R))

    def test_cotes(self):
        c = self.p["Côté"]
        self.assertEqual((c.longueur, c.largeur, c.quantite), (720, 574, 2))
        self.assertEqual(c.chants.code(), "1000")

    def test_dessous_et_traverses(self):
        self.assertEqual((self.p["Dessous"].longueur, self.p["Dessous"].largeur), (564, 574))
        self.assertEqual((self.p["Traverse avant"].longueur, self.p["Traverse avant"].largeur), (564, 80))
        self.assertIn("Traverse arrière", self.p)
        self.assertNotIn("Dessus", self.p)

    def test_fond(self):
        f = self.p["Fond"]
        self.assertEqual((f.longueur, f.largeur, f.epaisseur), (720, 600, 6))

    def test_tablette(self):
        t = self.p["Tablette"]
        self.assertEqual((t.longueur, t.largeur, t.quantite), (562, 554, 1))

    def test_porte(self):
        porte = self.p["Porte"]
        self.assertEqual((porte.longueur, porte.largeur, porte.quantite), (717, 597, 1))
        self.assertEqual(porte.chants.code(), "1111")
        self.assertAlmostEqual(porte.metres_chant, 2.628)

    def test_deux_portes(self):
        porte = par_nom(CaissonBas("B2", 600, portes=2).pieces(R))["Porte"]
        self.assertEqual((porte.largeur, porte.quantite), (297, 2))

    def test_quincaillerie(self):
        q = {a.code: a.quantite for a in CaissonBas("B1", 600, portes=2, tablettes=1).quincaillerie(R)}
        self.assertEqual(q["CHA-110"], 4)
        self.assertEqual(q["POI-STD"], 2)
        self.assertEqual(q["TAQ-5"], 4)
        self.assertEqual(q["PIE-REG"], 4)
        q_large = {a.code: a.quantite for a in CaissonBas("B9", 1000, portes=2).quincaillerie(R)}
        self.assertEqual(q_large["PIE-REG"], 6)


class TestDimensionsAtelier(unittest.TestCase):
    def test_valeurs_par_defaut(self):
        b, t, h = CaissonBas("B1", 600), CaissonTiroirs("T1", 600), CaissonHaut("H1", 600)
        self.assertEqual((b.hauteur, b.profondeur), (720, 560))
        self.assertEqual((t.hauteur, t.profondeur), (720, 560))
        self.assertEqual((h.hauteur, h.profondeur), (720, 320))
        self.assertEqual(R.largeur_traverse, 80)
        self.assertEqual((Colonne("C1", 600).hauteur, Colonne("C1", 600).profondeur), (2040, 560))

    def test_tiroirs_profondeur_560(self):
        t = CaissonTiroirs("T1", 600)
        self.assertEqual(t.coulisse(R), 500)  # 554 - 10 = 544 -> coulisse 500
        self.assertEqual(t.controles(R), [])


class TestAssemblage(unittest.TestCase):
    def q(self, c):
        return {a.code: a.quantite for a in c.quincaillerie(R)}

    def test_caisson_bas_traverses(self):
        # dessous : 2 joints × (3 tourillons + 2 vis) ; traverses : 4 bouts × (1 + 1)
        q = self.q(CaissonBas("B1", 600))
        self.assertEqual((q["TOU-8x30"], q["CONF-7x50"]), (10, 8))

    def test_caisson_haut_2_tourillons_2_vis_par_joint(self):
        # dessous + dessus : 4 joints × (2 tourillons + 2 vis)
        q = self.q(CaissonHaut("H1", 600))
        self.assertEqual((q["TOU-8x30"], q["CONF-7x50"]), (8, 8))

    def test_colonne_et_tiroirs(self):
        q = self.q(Colonne("C1", 600))
        self.assertEqual((q["TOU-8x30"], q["CONF-7x50"]), (12, 8))
        self.assertEqual(self.q(CaissonTiroirs("T1", 600))["CONF-7x50"], 8)


class TestAssemblageTiroirs(unittest.TestCase):
    def q(self, c):
        totaux = {}
        for a in c.quincaillerie(R):
            totaux[a.code] = totaux.get(a.code, 0) + a.quantite
        return totaux

    def test_par_defaut_tourillons_et_vis(self):
        # 3 tiroirs × 4 coins = 12 coins ; corps : 10 tourillons
        q = self.q(CaissonTiroirs("T1", 600))
        self.assertEqual(q["TOU-8x30"], 10 + 24)
        self.assertEqual(q["VIS-TIR"], 12)

    def test_vis_seulement(self):
        q = self.q(CaissonTiroirs("T1", 600, assemblage_tiroir="vis"))
        self.assertEqual(q["TOU-8x30"], 10)
        self.assertEqual(q["VIS-TIR"], 24)

    def test_tourillons_colles(self):
        q = self.q(CaissonTiroirs("T1", 600, tiroirs=2, assemblage_tiroir="tourillons"))
        self.assertEqual(q["TOU-8x30"], 10 + 16)
        self.assertNotIn("VIS-TIR", q)

    def test_choix_inconnu_bloque(self):
        c = CaissonTiroirs("T1", 600, assemblage_tiroir="agrafes")
        self.assertTrue(any(m.niveau == ERREUR and "agrafes" in m.texte for m in c.controles(R)))
        pr = Projet("Test")
        pr.ajouter(c)
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ExportBloque):
                exporter_liste_coupe(pr, Path(d) / "coupe.csv")


class TestTiroirsSousMontes(unittest.TestCase):
    """Cotes Blum TANDEM / MOVENTO : largeur intérieure = LW - 42, longueur = NL - 10."""
    def setUp(self):
        self.c = CaissonTiroirs("T1", 600, 720, 560, tiroirs=3, type_tiroir="sous_montee")
        self.p = par_nom(self.c.pieces(R))

    def test_coulisse(self):
        self.assertEqual(self.c.coulisse(R), 500)   # 554 - 10 = 544 -> 500

    def test_caisse(self):
        cote = self.p["Côté tiroir"]
        self.assertEqual((cote.longueur, cote.largeur, cote.quantite), (490, 197, 6))
        av = self.p["Avant/arrière tiroir"]
        self.assertEqual((av.longueur, av.quantite), (522, 6))
        # largeur extérieure = 522 + 2 × 16 = LW - 10
        self.assertEqual(av.longueur + 2 * R.tiroir.epaisseur, 564 - 10)
        fond = self.p["Fond tiroir (rainure)"]
        self.assertEqual((fond.longueur, fond.largeur, fond.quantite), (472, 536, 3))

    def test_quincaillerie(self):
        q = {a.code: a.quantite for a in self.c.quincaillerie(R)}
        self.assertEqual((q["BLUM-CSM-500"], q["BLUM-CSM-CLIP"]), (3, 3))
        self.assertNotIn("COU-500", q)
        self.assertEqual(self.c.controles(R), [])

    def test_cotes_trop_epais(self):
        from dataclasses import replace
        from moteur_cuisine import Materiau
        r18 = replace(R, tiroir=Materiau("MEL18", "Mélamine 18", 18, 2500, 1750))
        self.assertTrue(any(m.niveau == ERREUR and "16" in m.texte for m in self.c.controles(r18)))


class TestTiroirsMetal(unittest.TestCase):
    """Cotes Blum TANDEMBOX antaro : fond = LW - 75 × NL - 24, dos = LW - 87."""
    def setUp(self):
        self.c = CaissonTiroirs("T1", 600, 720, 560, tiroirs=3, type_tiroir="metal", hauteur_metal="M")
        self.p = par_nom(self.c.pieces(R))

    def test_pieces(self):
        self.assertEqual(self.c.coulisse(R), 550)   # 554 - 3 = 551 -> 550
        fond = self.p["Fond tiroir métal"]
        self.assertEqual((fond.longueur, fond.largeur, fond.quantite, fond.epaisseur), (526, 489, 3, 16))
        dos = self.p["Dos tiroir métal"]
        self.assertEqual((dos.longueur, dos.largeur, dos.quantite), (477, 84, 3))
        self.assertNotIn("Côté tiroir", self.p)

    def test_hauteurs(self):
        dos = par_nom(CaissonTiroirs("T2", 600, tiroirs=2, type_tiroir="metal", hauteur_metal="D").pieces(R))
        self.assertEqual(dos["Dos tiroir métal"].largeur, 199)

    def test_quincaillerie_sans_assemblage_bois(self):
        q = {}
        for a in self.c.quincaillerie(R):
            q[a.code] = q.get(a.code, 0) + a.quantite
        self.assertEqual(q["BLUM-MET-M-550"], 3)
        self.assertEqual(q["TOU-8x30"], 10)   # seulement le corps du caisson
        self.assertNotIn("VIS-TIR", q)
        self.assertEqual(self.c.controles(R), [])

    def test_tiroir_trop_haut_pour_la_facade(self):
        c = CaissonTiroirs("T1", 600, 720, 560, tiroirs=4, type_tiroir="metal", hauteur_metal="D")
        self.assertTrue(any(m.niveau == ERREUR for m in c.controles(R)))

    def test_choix_inconnus(self):
        for c in (CaissonTiroirs("T1", 600, type_tiroir="bois"),
                  CaissonTiroirs("T2", 600, type_tiroir="metal", hauteur_metal="Z")):
            self.assertTrue(any(m.niveau == ERREUR for m in c.controles(R)))
            self.assertNotIn("Côté tiroir", par_nom(c.pieces(R)))


class TestMarquesTiroirs(unittest.TestCase):
    def test_grass_dynapro(self):
        # Dynapro : LWS = LWK - 42, SKL = NL - 10, profondeur min = NL + 3
        c = CaissonTiroirs("T1", 600, 720, 560, type_tiroir="sous_montee", marque="grass")
        self.assertEqual(c.coulisse(R), 550)   # 554 - 3 = 551 -> 550
        p = par_nom(c.pieces(R))
        self.assertEqual((p["Côté tiroir"].longueur, p["Avant/arrière tiroir"].longueur), (540, 522))
        self.assertEqual((p["Fond tiroir (rainure)"].longueur, p["Fond tiroir (rainure)"].largeur), (522, 536))
        q = {a.code: a.quantite for a in c.quincaillerie(R)}
        self.assertEqual(q["GRASS-CSM-550"], 3)
        self.assertEqual(c.controles(R), [])

    def test_metabox(self):
        # METABOX : fond = LW - 31 × NL - 2, dos = LW - 31, hauteur M = 71
        c = CaissonTiroirs("T1", 600, 720, 560, type_tiroir="metal", marque="metabox", hauteur_metal="M")
        self.assertEqual(c.coulisse(R), 550)   # 554 - 4 = 550
        p = par_nom(c.pieces(R))
        self.assertEqual((p["Fond tiroir métal"].longueur, p["Fond tiroir métal"].largeur), (548, 533))
        self.assertEqual((p["Dos tiroir métal"].longueur, p["Dos tiroir métal"].largeur), (533, 71))
        self.assertEqual(c.controles(R), [])

    def test_metabox_hauteur_n(self):
        c = CaissonTiroirs("T1", 600, type_tiroir="metal", marque="metabox", hauteur_metal="N")
        self.assertEqual(par_nom(c.pieces(R))["Dos tiroir métal"].largeur, 39)

    def test_metabox_hauteurs_k_et_h(self):
        for h, dos in (("K", 103), ("H", 135)):
            c = CaissonTiroirs("T1", 600, tiroirs=2, type_tiroir="metal", marque="metabox", hauteur_metal=h)
            self.assertEqual(par_nom(c.pieces(R))["Dos tiroir métal"].largeur, dos)
            msgs = c.controles(R)
            self.assertEqual([m.niveau for m in msgs], [AVERTISSEMENT])   # avertit sans bloquer
            self.assertIn("vérifier", msgs[0].texte)

    def test_metabox_n_et_m_sans_avertissement(self):
        for h in ("N", "M"):
            c = CaissonTiroirs("T1", 600, tiroirs=2, type_tiroir="metal", marque="metabox", hauteur_metal=h)
            self.assertEqual(c.controles(R), [])

    def test_grass_vionaro_avertit_sans_bloquer(self):
        c = CaissonTiroirs("T1", 600, type_tiroir="metal", marque="grass", hauteur_metal="H89")
        msgs = c.controles(R)
        self.assertEqual([m.niveau for m in msgs], [AVERTISSEMENT])
        self.assertIn("522", msgs[0].texte)           # largeur du dos donnée
        p = par_nom(c.pieces(R))
        self.assertEqual((p["Fond tiroir métal"].longueur, p["Fond tiroir métal"].largeur), (538, 543))
        self.assertNotIn("Dos tiroir métal", p)        # pas de cote inventée
        pr = Projet("Test")
        pr.ajouter(c)
        with tempfile.TemporaryDirectory() as d:
            exporter_liste_coupe(pr, Path(d) / "coupe.csv")   # l'export passe

    def test_grass_vionaro_avec_hauteur_de_dos(self):
        from dataclasses import replace
        import copy
        systemes = copy.deepcopy(R.systemes_tiroir)
        systemes[("metal", "grass")]["hauteurs_dos"] = {"H89": 70}
        r2 = replace(R, systemes_tiroir=systemes)
        c = CaissonTiroirs("T1", 600, type_tiroir="metal", marque="grass", hauteur_metal="H89")
        p = par_nom(c.pieces(r2))
        # BB = LWK - 21, BL = NL - 12, RWB = LWK - 42
        self.assertEqual((p["Fond tiroir métal"].longueur, p["Fond tiroir métal"].largeur), (538, 543))
        self.assertEqual(p["Dos tiroir métal"].longueur, 522)
        self.assertEqual(c.controles(r2), [])
        self.assertEqual(R.systemes_tiroir[("metal", "grass")]["hauteurs_dos"], {})  # défaut intact

    def test_metabox_pas_en_sous_montee(self):
        c = CaissonTiroirs("T1", 600, type_tiroir="sous_montee", marque="metabox")
        self.assertTrue(any(m.niveau == ERREUR and "metabox" in m.texte for m in c.controles(R)))

    def test_marque_inconnue(self):
        c = CaissonTiroirs("T1", 600, type_tiroir="metal", marque="hettich")
        self.assertTrue(any(m.niveau == ERREUR for m in c.controles(R)))


class TestCaissonHautEtColonne(unittest.TestCase):
    def test_haut_a_dessus_et_attaches(self):
        c = CaissonHaut("H1", 600, 760, 320, portes=2, tablettes=2)
        p = par_nom(c.pieces(R))
        self.assertEqual((p["Dessus"].longueur, p["Dessus"].largeur), (564, 314))
        self.assertEqual(p["Tablette"].quantite, 2)
        q = {a.code for a in c.quincaillerie(R)}
        self.assertIn("SUS-REG", q)
        self.assertNotIn("PIE-REG", q)

    def test_colonne_5_charnieres_par_porte(self):
        q = {a.code: a.quantite for a in Colonne("C1", 600, 2100, portes=1).quincaillerie(R)}
        self.assertEqual(q["CHA-110"], 5)


class TestTiroirs(unittest.TestCase):
    def setUp(self):
        self.c = CaissonTiroirs("T1", 600, 720, 580, tiroirs=3)
        self.p = par_nom(self.c.pieces(R))

    def test_facades(self):
        f = self.p["Façade tiroir"]
        self.assertEqual((f.longueur, f.largeur, f.quantite), (597, 237, 3))

    def test_caisses(self):
        self.assertEqual(self.c.coulisse(R), 550)
        cote = self.p["Côté tiroir"]
        self.assertEqual((cote.longueur, cote.largeur, cote.quantite), (550, 197, 6))
        av = self.p["Avant/arrière tiroir"]
        self.assertEqual((av.longueur, av.largeur, av.quantite), (506, 197, 6))
        fond = self.p["Fond tiroir"]
        self.assertEqual((fond.longueur, fond.largeur, fond.quantite), (550, 538, 3))

    def test_quincaillerie(self):
        q = {a.code: a.quantite for a in self.c.quincaillerie(R)}
        self.assertEqual(q["COU-550"], 3)
        self.assertEqual(q["POI-STD"], 3)
        self.assertNotIn("CHA-110", q)

    def test_pas_de_porte(self):
        self.assertNotIn("Porte", self.p)
        self.assertEqual(self.c.controles(R), [])


class TestRegles(unittest.TestCase):
    def test_charnieres(self):
        self.assertEqual([nb_charnieres(h) for h in (500, 900, 901, 1500, 2000, 2400)], [2, 2, 3, 3, 4, 5])

    def test_coulisse(self):
        self.assertEqual(longueur_coulisse(R, 574), 550)
        self.assertEqual(longueur_coulisse(R, 260), 250)
        self.assertIsNone(longueur_coulisse(R, 259))


class TestControles(unittest.TestCase):
    def niveaux(self, c):
        return [m.niveau for m in c.controles(R)]

    def test_caisson_normal_sans_message(self):
        self.assertEqual(CaissonBas("B1", 600, portes=1).controles(R), [])

    def test_une_porte_au_dela_de_600_interdit(self):
        msgs = CaissonBas("B1", 800, portes=1, tablettes=0).controles(R)
        self.assertEqual([m.niveau for m in msgs], [ERREUR])
        self.assertIn("2 portes", msgs[0].texte)
        for c in (CaissonHaut("H1", 650, portes=1), Colonne("C1", 601, portes=1)):
            self.assertIn(ERREUR, self.niveaux(c))

    def test_600_avec_une_porte_permis(self):
        self.assertEqual(CaissonBas("B1", 600, portes=1).controles(R), [])

    def test_deux_portes_au_dela_de_600(self):
        self.assertEqual(CaissonBas("B1", 900, portes=2, tablettes=0).controles(R), [])
        self.assertEqual(CaissonHaut("H1", 800, portes=0).controles(R), [])   # caisson ouvert : pas de porte

    def test_porte_trop_large_avec_deux_portes(self):
        # 1300 mm en 2 portes : 647 mm par porte -> avertissement seulement
        self.assertEqual(self.niveaux(CaissonBas("B1", 1300, portes=2, tablettes=0)), [AVERTISSEMENT])

    def test_tablette_trop_longue(self):
        self.assertIn(AVERTISSEMENT, self.niveaux(CaissonBas("B1", 1000, portes=2, tablettes=1)))

    def test_colonne_de_2500_tient_dans_le_panneau(self):
        self.assertEqual(Colonne("C1", 600, 2500, portes=2).controles(R), [])

    def test_formats_panneaux_atelier(self):
        self.assertEqual((R.caisson.longueur_brute, R.caisson.largeur_brute), (3750, 2500))
        self.assertEqual((R.tiroir.epaisseur, R.tiroir.longueur_brute, R.tiroir.largeur_brute), (16, 2500, 1750))

    def test_colonne_plus_haute_que_le_panneau(self):
        msgs = Colonne("C1", 600, 3800).controles(R)
        self.assertTrue(any(m.niveau == ERREUR and "Côté" in m.texte for m in msgs))

    def test_tiroirs_trop_peu_profond(self):
        msgs = CaissonTiroirs("T1", 600, 720, 250).controles(R)
        self.assertTrue(any(m.niveau == ERREUR and "coulisse" in m.texte for m in msgs))

    def test_trop_de_tiroirs(self):
        self.assertIn(ERREUR, self.niveaux(CaissonTiroirs("T1", 600, 720, 580, tiroirs=8)))

    def test_caisson_trop_etroit(self):
        self.assertIn(ERREUR, self.niveaux(CaissonBas("B1", 100)))

    def test_valeurs_impossibles_refusees(self):
        with self.assertRaises(ValueError):
            CaissonBas("B1", 600, portes=-1)
        with self.assertRaises(ValueError):
            CaissonTiroirs("T1", 600, tiroirs=0)
        with self.assertRaises(ValueError):
            CaissonBas("", 600)


class TestChants(unittest.TestCase):
    def test_epaisseurs(self):
        p = par_nom(CaissonBas("B1", 600).pieces(R))
        self.assertEqual(p["Côté"].ep_chant, 0.5)
        self.assertEqual(p["Porte"].ep_chant, 1.0)
        self.assertEqual(p["Fond"].ep_chant, 0.0)

    def test_sans_deduction_cote_coupe_egale_cote_finie(self):
        porte = par_nom(CaissonBas("B1", 600).pieces(R))["Porte"]
        self.assertEqual((porte.longueur_coupe, porte.largeur_coupe), (717, 597))

    def test_avec_deduction(self):
        from dataclasses import replace
        r2 = replace(R, deduire_chant=True)
        p = par_nom(CaissonBas("B1", 600).pieces(r2))
        self.assertEqual((p["Porte"].longueur_coupe, p["Porte"].largeur_coupe), (715, 595))
        self.assertEqual((p["Côté"].longueur_coupe, p["Côté"].largeur_coupe), (720, 553.5))

    def test_choix_par_projet(self):
        pr = Projet("Test", deduire_chant=True)
        pr.ajouter(CaissonBas("B1", 600, portes=1))
        porte = next(p for p in pr.liste_coupe() if p.nom == "Porte")
        self.assertEqual((porte.longueur_coupe, porte.largeur_coupe), (715, 595))
        pr.choisir_deduction_chant(False)
        porte = next(p for p in pr.liste_coupe() if p.nom == "Porte")
        self.assertEqual((porte.longueur_coupe, porte.largeur_coupe), (717, 597))
        self.assertFalse(R.deduire_chant)  # les règles par défaut ne sont pas modifiées
        with self.assertRaises(ValueError):
            pr.choisir_deduction_chant("oui")

    def test_metres_par_epaisseur(self):
        pr = Projet("Test")
        pr.ajouter(CaissonBas("B1", 600, portes=1))
        c = pr.chants_par_epaisseur()
        self.assertEqual(c[1.0], 2.63)
        self.assertEqual(sorted(c), [0.5, 1.0])


class TestProjet(unittest.TestCase):
    def test_regroupement_pieces_identiques(self):
        pr = Projet("Test")
        pr.ajouter(CaissonBas("B1", 600))
        pr.ajouter(CaissonBas("B2", 600))
        cotes = [p for p in pr.liste_coupe() if p.nom == "Côté"]
        self.assertEqual(len(cotes), 1)
        self.assertEqual(cotes[0].quantite, 4)
        self.assertEqual(cotes[0].caisson, "B1, B2")

    def test_repere_en_double(self):
        pr = Projet("Test")
        pr.ajouter(CaissonBas("B1", 600))
        with self.assertRaises(ValueError):
            pr.ajouter(CaissonHaut("B1", 600))

    def test_quantites_conservees(self):
        pr = Projet("Test")
        for i, l in enumerate((450, 600, 900)):
            pr.ajouter(CaissonBas(f"B{i}", l, portes=2))
        pr.ajouter(CaissonTiroirs("T1", 600))
        self.assertEqual(sum(p.quantite for p in pr.toutes_pieces()),
                         sum(p.quantite for p in pr.liste_coupe()))

    def test_besoins_matiere(self):
        pr = Projet("Test")
        pr.ajouter(CaissonBas("B1", 600, portes=1))
        b = pr.besoins_matiere()
        self.assertEqual(b["FAC18"]["chant_m"], 2.63)
        self.assertEqual(b["MEL18"]["panneaux_estimes"], 1)


class TestExport(unittest.TestCase):
    def test_csv_liste_coupe(self):
        pr = Projet("Test")
        pr.ajouter(CaissonBas("B1", 600))
        with tempfile.TemporaryDirectory() as d:
            chemin = exporter_liste_coupe(pr, Path(d) / "coupe.csv")
            with chemin.open(encoding="utf-8-sig") as f:
                lignes = list(csv.reader(f, delimiter=";"))
        self.assertEqual(lignes[0][1], "Pièce")
        cote = next(l for l in lignes if l[1] == "Côté")
        self.assertEqual(cote[4:9], ["720,0", "554,0", "720,0", "554,0", "2"])
        self.assertEqual(cote[10], "0,5")

    def test_export_bloque_si_erreur(self):
        pr = Projet("Test")
        pr.ajouter(Colonne("C1", 600, 3800))
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ExportBloque):
                exporter_liste_coupe(pr, Path(d) / "coupe.csv")
            with self.assertRaises(ExportBloque):
                exporter_quincaillerie(pr, Path(d) / "quinc.csv")
            self.assertFalse((Path(d) / "coupe.csv").exists())

    def test_rapport(self):
        pr = Projet("Test", "M. Client")
        pr.ajouter(CaissonBas("B1", 600))
        texte = rapport_texte(pr)
        self.assertIn("Aucun problème détecté", texte)
        self.assertIn("M. Client", texte)


if __name__ == "__main__":
    unittest.main()


class TestOuvertureRelevante(unittest.TestCase):
    def setUp(self):
        from moteur_cuisine.regles import regles_par_defaut
        self.r = regles_par_defaut()

    def test_battante_par_defaut(self):
        c = CaissonHaut("H1", 600)
        self.assertEqual(c.ouverture, "battante")
        self.assertTrue(any(p.nom == "Porte" for p in c.pieces(self.r)))

    def test_hf_deux_facades_et_charnieres(self):
        c = CaissonHaut("H1", 900, ouverture="relevante", systeme="aventos_hf")
        noms = {p.nom: p for p in c.pieces(self.r)}
        self.assertNotIn("Porte", noms)
        f = noms["Façade relevante"]
        self.assertEqual(f.quantite, 2)
        self.assertEqual(f.largeur, 897)
        self.assertAlmostEqual(2 * f.longueur + 2 * self.r.jeu_facade, 720)
        q = {a.code: a.quantite for a in c.quincaillerie(self.r)}
        self.assertEqual(q["AV-HF"], 1)
        self.assertEqual(q["CHA-110"], 4)
        self.assertEqual(q["POI-STD"], 1)

    def test_large_relevante_sans_erreur_deux_portes(self):
        c = CaissonHaut("H1", 1200, ouverture="relevante", systeme="aventos_hk")
        niveaux = [m.niveau for m in c.controles(self.r)]
        self.assertNotIn(ERREUR, niveaux)
        self.assertNotIn("CHA-110", {a.code for a in c.quincaillerie(self.r)})

    def test_hors_plage_avertit(self):
        c = CaissonHaut("H1", 600, ouverture="relevante", systeme="aventos_hl")   # 720 > 580
        textes = " ".join(m.texte for m in c.controles(self.r) if m.niveau == AVERTISSEMENT)
        self.assertIn("hors de la plage", textes)

    def test_verin(self):
        c = CaissonHaut("H1", 800, ouverture="relevante", systeme="verin")
        q = {a.code: a.quantite for a in c.quincaillerie(self.r)}
        self.assertEqual(q["VER-GAZ"], 2)
        self.assertEqual(q["CHA-110"], 2)

    def test_ouverture_inconnue(self):
        with self.assertRaises(ValueError):
            CaissonHaut("H1", 600, ouverture="coulissante")


class TestPercages(unittest.TestCase):
    def setUp(self):
        from moteur_cuisine.regles import regles_par_defaut
        self.r = regles_par_defaut()

    def _caissons(self):
        from moteur_cuisine.caissons import CaissonBas, CaissonHaut, Colonne, CaissonTiroirs
        return [CaissonBas("B1", 600), CaissonBas("B2", 900, portes=2), CaissonHaut("H1", 800, portes=2),
                Colonne("C1", 600), CaissonTiroirs("T1", 600),
                CaissonHaut("H2", 900, ouverture="relevante", systeme="aventos_hf")]

    def test_trous_egaux_a_la_quincaillerie(self):
        for c in self._caissons():
            pieces = c.pieces(self.r)
            face = [t for p in pieces for t in p.percages for _ in range(p.quantite) if not t.chant]
            chant = [t for p in pieces for t in p.percages for _ in range(p.quantite) if t.chant]
            tour, vis = c.assemblage(self.r)
            self.assertEqual(sum(t.role == "tourillon" for t in face), tour, c.repere)
            self.assertEqual(sum(t.role == "confirmat" for t in face), vis, c.repere)
            self.assertEqual(sum(t.role == "tourillon" for t in chant), tour, c.repere)
            self.assertEqual(sum(t.role == "confirmat" for t in chant), vis, c.repere)
            q = {a.code: a.quantite for a in c.quincaillerie(self.r)}
            self.assertEqual(sum(t.role == "charnière" for t in face), q.get("CHA-110", 0), c.repere)

    def test_trous_dans_la_piece_et_symetriques(self):
        for c in self._caissons():
            for p in c.pieces(self.r):
                for t in p.percages:
                    self.assertTrue(0 <= t.x <= p.longueur and 0 <= t.y <= p.largeur, (c.repere, p.nom, t))
                    if not t.chant:   # le trou entier est dans la pièce
                        self.assertTrue(t.diametre / 2 <= t.x <= p.longueur - t.diametre / 2, (p.nom, t))
                        self.assertTrue(t.diametre / 2 <= t.y <= p.largeur - t.diametre / 2, (p.nom, t))
                if p.nom == "Côté":
                    # côté gauche = côté droit : motif symétrique avant / arrière
                    a = sorted((t.x, t.y, t.diametre) for t in p.percages)
                    b = sorted((t.x, round(p.largeur - t.y, 3), t.diametre) for t in p.percages)
                    self.assertEqual(a, b, c.repere)

    def test_taquets_seulement_avec_tablettes(self):
        from moteur_cuisine.caissons import CaissonBas
        avec = CaissonBas("B1", 600, tablettes=1).pieces(self.r)
        sans = CaissonBas("B2", 600, tablettes=0).pieces(self.r)
        cote = lambda ps: next(p for p in ps if p.nom == "Côté")
        self.assertTrue(any(t.role == "taquet" for t in cote(avec).percages))
        self.assertFalse(any(t.role == "taquet" for t in cote(sans).percages))
