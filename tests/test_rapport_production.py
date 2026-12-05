"""Tests du rapport de production (journal, période, totaux, PDF, serveur)."""
import datetime
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

import api
import serveur
from moteur_cuisine import rapport_production as rp

CUISINE = {
    "nom": "Cuisine rapport", "client": "M. Test", "deduire_chant": False,
    "caissons": [
        {"type": "bas", "repere": "B1", "largeur": 600, "portes": 1, "tablettes": 1},
        {"type": "bas", "repere": "B2", "largeur": 800, "portes": 2, "tablettes": 1},
        {"type": "tiroirs", "repere": "T1", "largeur": 600, "tiroirs": 3, "type_tiroir": "laterale"},
        {"type": "haut", "repere": "H1", "largeur": 600, "portes": 1, "tablettes": 2},
        {"type": "colonne", "repere": "C1", "largeur": 600, "portes": 1, "tablettes": 4},
        {"type": "frigo", "repere": "R1", "largeur": 762},          # équipement : pas un caisson produit
    ],
}


def _journal_test(dossier):
    """Trois projets : deux en mars 2026, un en mai 2026."""
    for nom, date in (("Cuisine A", datetime.date(2026, 3, 4)), ("Cuisine B", datetime.date(2026, 3, 28)),
                      ("Cuisine C", datetime.date(2026, 5, 15))):
        data = dict(CUISINE, nom=nom)
        projet, _ = api.construire_projet(data)
        api.enregistrer_production(data, projet, dossier, date)


class TestPeriode(unittest.TestCase):
    def test_un_mois(self):
        d1, d2, n = rp.periode("2026-02", "2026-02")
        self.assertEqual((d1, d2, n), (datetime.date(2026, 2, 1), datetime.date(2026, 2, 28), 1))

    def test_douze_mois_a_cheval_sur_deux_annees(self):
        d1, d2, n = rp.periode("2025-07", "2026-06")
        self.assertEqual((d1, d2, n), (datetime.date(2025, 7, 1), datetime.date(2026, 6, 30), 12))

    def test_plus_de_douze_mois_refuse(self):
        with self.assertRaises(rp.PeriodeInvalide):
            rp.periode("2025-01", "2026-01")

    def test_fin_avant_debut_refusee(self):
        with self.assertRaises(rp.PeriodeInvalide):
            rp.periode("2026-05", "2026-04")

    def test_mois_mal_ecrit_refuse(self):
        for mauvais in ("", "2026", "2026-13", "mars", None):
            with self.assertRaises(rp.PeriodeInvalide):
                rp.periode(mauvais, "2026-04")

    def test_accepte_une_date_complete(self):
        self.assertEqual(rp.periode("2026-01-15", "2026-03-02")[2], 3)


class TestJournal(unittest.TestCase):
    def setUp(self):
        self.dossier = Path(tempfile.mkdtemp())

    def test_entree_compte_les_caissons_sans_les_equipements(self):
        projet, _ = api.construire_projet(CUISINE)
        e = api.enregistrer_production(CUISINE, projet, self.dossier, datetime.date(2026, 3, 1))
        self.assertEqual(e["caissons"], {"bas": 2, "tiroirs": 1, "haut": 1, "colonne": 1})
        self.assertEqual(e["nb_caissons"], 5)

    def test_surfaces_coherentes(self):
        projet, _ = api.construire_projet(CUISINE)
        e = api.enregistrer_production(CUISINE, projet, self.dossier, datetime.date(2026, 3, 1))
        for m in e["materiaux"]:
            total = m["surface_pieces_m2"] + m["chute_conservee_m2"] + m["perte_m2"]
            self.assertAlmostEqual(total, m["surface_panneaux_m2"], places=2)
            self.assertGreater(m["panneaux"], 0)
            self.assertGreater(m["surface_pieces_m2"], 0)
            self.assertGreaterEqual(m["perte_m2"], 0)

    def test_surface_pieces_egale_au_moteur(self):
        """La surface des pièces du journal = la surface calculée par le moteur (aux cotes de coupe)."""
        projet, _ = api.construire_projet(CUISINE)
        e = api.enregistrer_production(CUISINE, projet, self.dossier, datetime.date(2026, 3, 1))
        attendu = {}
        for p in projet.liste_coupe():
            attendu[p.materiau.code] = attendu.get(p.materiau.code, 0) + \
                p.longueur_coupe * p.largeur_coupe * p.quantite / 1e6
        for m in e["materiaux"]:
            self.assertAlmostEqual(m["surface_pieces_m2"], attendu[m["code"]], places=3)

    def test_nouvel_export_du_meme_projet_remplace_l_ancien(self):
        projet, _ = api.construire_projet(CUISINE)
        api.enregistrer_production(CUISINE, projet, self.dossier, datetime.date(2026, 3, 1))
        api.enregistrer_production(CUISINE, projet, self.dossier, datetime.date(2026, 4, 2))
        entrees = rp.lire_journal(api.chemin_journal(self.dossier))
        self.assertEqual(len(entrees), 1)
        self.assertEqual(entrees[0]["date"], "2026-04-02")

    def test_journal_pas_dans_la_liste_des_projets(self):
        projet, _ = api.construire_projet(CUISINE)
        api.enregistrer_production(CUISINE, projet, self.dossier)
        self.assertEqual(api.lister(self.dossier), [])

    def test_export_atelier_ecrit_le_journal(self):
        r = api.exporter(CUISINE, self.dossier)
        self.assertTrue(r["journal"])
        entrees = rp.lire_journal(api.chemin_journal(self.dossier))
        self.assertEqual([e["projet"] for e in entrees], ["Cuisine rapport"])
        self.assertEqual(entrees[0]["date"], datetime.date.today().isoformat())

    def test_export_bloque_n_ecrit_rien(self):
        mauvais = dict(CUISINE, caissons=[{"type": "bas", "repere": "B1"}])     # largeur manquante
        with self.assertRaises(Exception):
            api.exporter(mauvais, self.dossier)
        self.assertEqual(rp.lire_journal(api.chemin_journal(self.dossier)), [])


class TestSynthese(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dossier = Path(tempfile.mkdtemp())
        _journal_test(cls.dossier)

    def test_periode_filtre_les_projets(self):
        s = api.rapport_production({"debut": "2026-03", "fin": "2026-03"}, self.dossier)
        self.assertEqual(s["nb_projets"], 2)
        self.assertEqual(s["nb_caissons"], 10)
        s = api.rapport_production({"debut": "2026-01", "fin": "2026-12"}, self.dossier)
        self.assertEqual(s["nb_projets"], 3)
        s = api.rapport_production({"debut": "2026-06", "fin": "2026-08"}, self.dossier)
        self.assertEqual(s["nb_projets"], 0)

    def test_bornes_incluses(self):
        s = api.rapport_production({"debut": "2026-05", "fin": "2026-05"}, self.dossier)
        self.assertEqual(s["nb_projets"], 1)

    def test_caissons_par_type_et_pourcentages(self):
        s = api.rapport_production({"debut": "2026-01", "fin": "2026-12"}, self.dossier)
        types = {t["code"]: t for t in s["caissons_par_type"]}
        self.assertEqual(types["bas"]["nombre"], 6)
        self.assertAlmostEqual(types["bas"]["pct"], 40.0)
        self.assertAlmostEqual(sum(t["pct"] for t in s["caissons_par_type"]), 100.0)

    def test_pourcentages_matiere_font_100(self):
        s = api.rapport_production({"debut": "2026-01", "fin": "2026-12"}, self.dossier)
        for m in s["materiaux"] + [s["total"]]:
            self.assertAlmostEqual(m["pct_utilise"] + m["pct_chute_conservee"] + m["pct_perte"], 100.0, places=6)
            self.assertAlmostEqual(m["pct_chute_totale"], m["pct_chute_conservee"] + m["pct_perte"], places=6)
        self.assertAlmostEqual(sum(m["part_surface"] for m in s["materiaux"]), 100.0, places=6)

    def test_totaux_egaux_a_la_somme(self):
        s = api.rapport_production({"debut": "2026-01", "fin": "2026-12"}, self.dossier)
        self.assertEqual(s["total"]["panneaux"], sum(m["panneaux"] for m in s["materiaux"]))
        self.assertEqual(sum(p["caissons"] for p in s["par_mois"]), s["nb_caissons"])
        self.assertEqual(sum(p["panneaux"] for p in s["par_mois"]), s["total"]["panneaux"])

    def test_un_point_par_mois(self):
        s = api.rapport_production({"debut": "2026-02", "fin": "2026-05"}, self.dossier)
        self.assertEqual([p["mois"] for p in s["par_mois"]], ["2026-02", "2026-03", "2026-04", "2026-05"])
        self.assertEqual([p["projets"] for p in s["par_mois"]], [0, 2, 0, 1])

    def test_periode_trop_longue_refusee(self):
        with self.assertRaises(ValueError):
            api.rapport_production({"debut": "2025-01", "fin": "2026-03"}, self.dossier)


class TestPdf(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dossier = Path(tempfile.mkdtemp())
        _journal_test(cls.dossier)

    def _pages(self, pdf):
        return pdf.count(b"/Type /Page ")

    def test_pdf_avec_production(self):
        pdf = api.pdf_rapport_production({"debut": "2026-01", "fin": "2026-12", "atelier": "Atelier Test"}, self.dossier)
        self.assertTrue(pdf.startswith(b"%PDF-1.4"))
        self.assertTrue(pdf.rstrip().endswith(b"%%EOF"))
        self.assertEqual(self._pages(pdf), 3)          # synthèse, matière, projets
        self.assertIn(b"Rapport de production", pdf)
        self.assertIn(b"Atelier Test", pdf)
        self.assertIn(b"Cuisine C", pdf)

    def test_pdf_periode_vide(self):
        pdf = api.pdf_rapport_production({"debut": "2025-01", "fin": "2025-02"}, self.dossier)
        self.assertEqual(self._pages(pdf), 1)
        self.assertIn(b"Aucune production", pdf)

    def test_beaucoup_de_projets_plusieurs_pages(self):
        s = api.rapport_production({"debut": "2026-01", "fin": "2026-12"}, self.dossier)
        s["projets"] = s["projets"] * 20      # 60 lignes
        self.assertEqual(self._pages(rp.rapport_pdf(s)), 2 + 3)


class TestRapportsAutomatiques(unittest.TestCase):
    def setUp(self):
        self.dossier = Path(tempfile.mkdtemp())

    def test_rien_sans_production(self):
        self.assertEqual(api.rapports_automatiques(self.dossier, datetime.date(2026, 6, 1)), [])

    def test_mois_termines_et_annee_terminee(self):
        _journal_test(self.dossier)              # mars et mai 2026
        crees = api.rapports_automatiques(self.dossier, datetime.date(2027, 2, 3))
        mensuels = [n for n in crees if "mensuel" in n]
        # de mars 2026 (1er mois du journal) à janvier 2027 (dernier mois terminé) : 11 mois
        self.assertEqual(len(mensuels), 11)
        self.assertIn("rapport_mensuel_2026-03.pdf", crees)
        self.assertIn("rapport_mensuel_2027-01.pdf", crees)
        self.assertNotIn("rapport_mensuel_2027-02.pdf", crees)          # mois en cours : pas encore
        self.assertIn("rapport_annuel_2026.pdf", crees)
        self.assertNotIn("rapport_annuel_2027.pdf", crees)              # année en cours : pas encore
        pdf = api.lire_rapport("rapport_annuel_2026.pdf", self.dossier)
        self.assertTrue(pdf.startswith(b"%PDF"))
        self.assertIn(b"janvier 2026", pdf)

    def test_pas_d_annuel_avant_la_fin_de_l_annee(self):
        _journal_test(self.dossier)
        crees = api.rapports_automatiques(self.dossier, datetime.date(2026, 12, 31))
        self.assertFalse(any("annuel" in n for n in crees))
        self.assertIn("rapport_mensuel_2026-11.pdf", crees)

    def test_jamais_deux_fois(self):
        _journal_test(self.dossier)
        self.assertTrue(api.rapports_automatiques(self.dossier, datetime.date(2026, 7, 1)))
        self.assertEqual(api.rapports_automatiques(self.dossier, datetime.date(2026, 7, 9)), [])
        nouveaux = api.rapports_automatiques(self.dossier, datetime.date(2026, 8, 1))
        self.assertEqual(nouveaux, ["rapport_mensuel_2026-07.pdf"])

    def test_nom_d_atelier_retenu(self):
        _journal_test(self.dossier)
        api.pdf_rapport_production({"debut": "2026-03", "fin": "2026-03", "atelier": "Atelier Tijeni"}, self.dossier)
        api.rapports_automatiques(self.dossier, datetime.date(2026, 4, 2))
        self.assertIn(b"Atelier Tijeni", api.lire_rapport("rapport_mensuel_2026-03.pdf", self.dossier))

    def test_liste_et_noms_refuses(self):
        _journal_test(self.dossier)
        api.rapports_automatiques(self.dossier, datetime.date(2026, 6, 1))
        self.assertEqual(api.lister_rapports(self.dossier)[0], "rapport_mensuel_2026-05.pdf")
        for mauvais in ("../journal_production.json", "rapport_mensuel_2026-05.pdf/../x", "autre.pdf"):
            with self.assertRaises(ValueError):
                api.lire_rapport(mauvais, self.dossier)


class TestServeurRapport(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ancien = serveur.PROJETS
        serveur.PROJETS = Path(tempfile.mkdtemp())
        _journal_test(serveur.PROJETS)
        cls.srv = serveur.demarrer(port=8900, ouvrir=False)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.srv.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()
        serveur.PROJETS = cls.ancien

    def post(self, chemin, corps):
        req = urllib.request.Request(self.url + chemin, data=json.dumps(corps).encode(),
                                     headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.headers.get("Content-Type"), r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("Content-Type"), e.read()

    def test_rapport_json(self):
        code, _, corps = self.post("/api/rapport", {"debut": "2026-03", "fin": "2026-05"})
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(corps)["nb_projets"], 3)

    def test_rapport_pdf(self):
        code, type_c, corps = self.post("/api/rapport_pdf", {"debut": "2026-03", "fin": "2026-05"})
        self.assertEqual(code, 200)
        self.assertEqual(type_c, "application/pdf")
        self.assertTrue(corps.startswith(b"%PDF"))

    def test_periode_refusee_message_clair(self):
        code, _, corps = self.post("/api/rapport", {"debut": "2025-01", "fin": "2026-06"})
        self.assertEqual(code, 400)
        self.assertIn("12 mois", json.loads(corps)["erreur"])


if __name__ == "__main__":
    unittest.main()
