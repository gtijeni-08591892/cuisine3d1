"""Tests de la bibliothèque de caissons (modèles standard et personnalisés)."""
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

import api
import serveur
from moteur_cuisine import bibliotheque as biblio, ERREUR


class TestStandards(unittest.TestCase):
    def setUp(self):
        self.b = api.bibliotheque(Path(tempfile.mkdtemp()))

    def test_toutes_les_categories(self):
        cats = {m["categorie"] for m in self.b["standards"]}
        self.assertEqual(cats, {"bas", "evier", "tiroirs", "haut", "colonne", "angle"})

    def test_identifiants_uniques(self):
        ids = [m["id"] for m in self.b["standards"]]
        self.assertEqual(len(ids), len(set(ids)))

    def test_chaque_standard_se_construit_sans_erreur(self):
        """Un modèle standard ne doit jamais bloquer l'export : aucun contrôle en ERREUR."""
        for i, m in enumerate(self.b["standards"]):
            with self.subTest(m["nom"]):
                d = dict(m["valeurs"], repere=f"X{i}")
                r = api.calculer({"nom": "t", "caissons": [d]})
                erreurs = [c for c in r["controles"] if c["niveau"] == ERREUR]
                self.assertEqual(erreurs, [], m["nom"])

    def test_suit_les_regles_de_l_atelier(self):
        o = api.options()["types_caisson"]
        bas = next(m for m in self.b["standards"] if m["id"] == "std-bas-600")["valeurs"]
        self.assertEqual((bas["hauteur"], bas["profondeur"]), (o["bas"]["hauteur"], o["bas"]["profondeur"]))
        haut = next(m for m in self.b["standards"] if m["id"] == "std-haut-600")["valeurs"]
        self.assertEqual(haut["profondeur"], o["haut"]["profondeur"])

    def test_plus_de_600_deux_portes(self):
        for m in self.b["standards"]:
            v = m["valeurs"]
            if v["type"] in ("bas", "haut", "colonne") and v.get("ouverture") != "relevante" and v["largeur"] > 600:
                self.assertEqual(v["portes"], 2, m["nom"])


class TestPersonnels(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())

    def test_enregistrer_et_relire(self):
        m = api.enregistrer_modele({"nom": "Bas 550 spécial", "valeurs": {
            "type": "bas", "largeur": 550, "hauteur": 720, "profondeur": 580, "portes": 1, "tablettes": 2,
            "id": "abc", "repere": "B7", "mur": "B", "ecart": 120}}, self.d)
        self.assertTrue(m["id"].startswith("perso-"))
        self.assertNotIn("repere", m["valeurs"])
        self.assertNotIn("mur", m["valeurs"])
        self.assertNotIn("ecart", m["valeurs"])
        perso = api.bibliotheque(self.d)["personnels"]
        self.assertEqual([p["nom"] for p in perso], ["Bas 550 spécial"])
        self.assertEqual(perso[0]["valeurs"]["profondeur"], 580)

    def test_meme_nom_remplace(self):
        v = {"type": "haut", "largeur": 500, "portes": 1}
        a = api.enregistrer_modele({"nom": "Mon haut", "valeurs": v}, self.d)
        b = api.enregistrer_modele({"nom": "mon HAUT", "valeurs": dict(v, largeur=550)}, self.d)
        perso = api.bibliotheque(self.d)["personnels"]
        self.assertEqual(len(perso), 1)
        self.assertEqual(a["id"], b["id"])
        self.assertEqual(perso[0]["valeurs"]["largeur"], 550)

    def test_categorie_evier(self):
        m = api.enregistrer_modele({"nom": "Évier atelier", "valeurs": {
            "type": "bas", "largeur": 900, "portes": 2, "evier": "double"}}, self.d)
        self.assertEqual(m["categorie"], "evier")

    def test_refus(self):
        for demande in ({"nom": "", "valeurs": {"type": "bas", "largeur": 600}},
                        {"nom": "x" * 61, "valeurs": {"type": "bas", "largeur": 600}},
                        {"nom": "Frigo", "valeurs": {"type": "frigo", "largeur": 762}},
                        {"nom": "Sans largeur", "valeurs": {"type": "bas"}},
                        {"nom": "Texte", "valeurs": {"type": "bas", "largeur": "large"}}):
            with self.subTest(demande["nom"]), self.assertRaises(ValueError):
                api.enregistrer_modele(demande, self.d)
        self.assertEqual(api.bibliotheque(self.d)["personnels"], [])

    def test_supprimer(self):
        m = api.enregistrer_modele({"nom": "A", "valeurs": {"type": "bas", "largeur": 600}}, self.d)
        api.enregistrer_modele({"nom": "B", "valeurs": {"type": "bas", "largeur": 400}}, self.d)
        api.supprimer_modele({"id": m["id"]}, self.d)
        self.assertEqual([p["nom"] for p in api.bibliotheque(self.d)["personnels"]], ["B"])
        with self.assertRaises(ValueError):
            api.supprimer_modele({"id": m["id"]}, self.d)

    def test_pas_dans_la_liste_des_projets(self):
        api.enregistrer_modele({"nom": "A", "valeurs": {"type": "bas", "largeur": 600}}, self.d)
        self.assertEqual(api.lister(self.d), [])


class TestServeurBibliotheque(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ancien = serveur.PROJETS
        serveur.PROJETS = Path(tempfile.mkdtemp())
        cls.srv = serveur.demarrer(port=8920, ouvrir=False)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.srv.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown(); cls.srv.server_close()
        serveur.PROJETS = cls.ancien

    def requete(self, chemin, corps=None):
        data = None if corps is None else json.dumps(corps).encode()
        req = urllib.request.Request(self.url + chemin, data=data, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_cycle_complet(self):
        code, b = self.requete("/api/bibliotheque")
        self.assertEqual(code, 200)
        self.assertGreater(len(b["standards"]), 20)
        code, m = self.requete("/api/modele", {"nom": "Colonne four", "valeurs": {"type": "colonne", "largeur": 600}})
        self.assertEqual(code, 200)
        code, b = self.requete("/api/bibliotheque")
        self.assertEqual([p["nom"] for p in b["personnels"]], ["Colonne four"])
        code, _ = self.requete("/api/modele_supprimer", {"id": m["id"]})
        self.assertEqual(code, 200)
        code, err = self.requete("/api/modele", {"nom": "", "valeurs": {"type": "bas", "largeur": 600}})
        self.assertEqual(code, 400)
        self.assertIn("nom", err["erreur"])


if __name__ == "__main__":
    unittest.main()


class TestFormesEtHotte(unittest.TestCase):
    def test_murs_actifs(self):
        self.assertEqual(api.murs_actifs({}), ["A"])
        self.assertEqual(api.murs_actifs({"en_l": True}), ["A", "B"])          # anciens projets
        self.assertEqual(api.murs_actifs({"forme": "U"}), ["A", "B", "C"])
        self.assertEqual(api.murs_actifs({"forme": "U", "ilot": True}), ["A", "B", "C", "I"])
        self.assertEqual(api.murs_actifs({"forme": "parallele", "ilot": True}), ["A", "D"])   # îlot : seulement en U
        self.assertEqual(api.murs_actifs({"forme": "n'importe quoi"}), ["A"])

    def test_plan_de_travail_par_mur_et_ilot(self):
        d = {"forme": "U", "ilot": True, "caissons": [
            {"type": "bas", "largeur": 600, "mur": "A"}, {"type": "bas", "largeur": 800, "mur": "C"},
            {"type": "bas", "largeur": 900, "mur": "I"}, {"type": "bas", "largeur": 400, "mur": "D"}]}
        lignes = {l["repere"]: l["designation"] for l in api.lignes_plan_travail(d)}
        self.assertIn("1000 ×", lignes["Mur A"])          # le mur D n'existe pas en U : ramené sur A
        self.assertIn("800 ×", lignes["Mur C"])
        self.assertIn("900 × 848", lignes["Îlot"])        # 560 + 18 + 20 + 250 de débord côté salle

    def test_hotte_equipement_sans_pieces(self):
        d = {"nom": "t", "caissons": [{"type": "bas", "repere": "B1", "largeur": 600},
                                      {"type": "hotte", "repere": "HT1", "largeur": 762, "hauteur": 640, "profondeur": 500}]}
        r = api.calculer(d)
        self.assertFalse(r["bloque"])
        self.assertFalse(any("HT1" in p["caissons"] for p in r["liste_coupe"]))
        self.assertTrue(any("Hotte 762" in e["designation"] for e in r["equipements"]))
        self.assertIn("hotte", api.options()["equipements"])


class TestModelesEquipement(unittest.TestCase):
    def test_modeles_et_liste_achats(self):
        import api
        for t, modeles in api.MODELES_EQUIPEMENT.items():
            self.assertIn(t, api.EQUIPEMENTS)
            self.assertTrue(modeles)
            for m in modeles.values():
                for k in ("nom", "largeur", "hauteur", "profondeur"):
                    self.assertIn(k, m)
        self.assertIn("modeles", api.options()["equipements"]["frigo"])
        self.assertEqual(api.nom_equipement({"type": "frigo", "modele": "deux_portes"}),
                         "Réfrigérateur — Deux portes 914 mm · congélateur en bas")
        self.assertEqual(api.nom_equipement({"type": "frigo"}), "Réfrigérateur")


class TestCouleursFacade(unittest.TestCase):
    DATA = {"nom": "t", "couleur_facade": "noyer", "caissons": [
        {"type": "bas", "repere": "B1", "largeur": 600},
        {"type": "bas", "repere": "B2", "largeur": 600, "couleur_facade": "blanc_mat"},
        {"type": "tiroirs", "repere": "B3", "largeur": 600}]}

    def test_couleur_ensemble_et_par_caisson(self):
        projet, erreurs = api.construire_projet(self.DATA)
        self.assertEqual(erreurs, [])
        fac = {(p.caisson, p.materiau.code) for p in projet.toutes_pieces() if p.materiau.code.startswith("FAC")}
        self.assertEqual(fac, {("B1", "FAC18-NOYER"), ("B2", "FAC18-BLANC_MAT"), ("B3", "FAC18-NOYER")})

    def test_effet_bois_veine_et_unie_tourne(self):
        projet, _ = api.construire_projet(self.DATA)
        mats = {p.materiau.code: p.materiau for p in projet.toutes_pieces()}
        self.assertTrue(mats["FAC18-NOYER"].veinage)
        self.assertFalse(mats["FAC18-BLANC_MAT"].veinage)

    def test_chaque_couleur_ses_panneaux_et_son_chant(self):
        r = api.calculer(self.DATA)
        codes = [b["code"] for b in r["besoins"]]
        self.assertIn("FAC18-NOYER", codes)
        self.assertIn("FAC18-BLANC_MAT", codes)
        noms = [c["nom"] for c in r["chants_facade"]]
        self.assertIn("Chant 1 mm · Noyer", noms)
        self.assertIn("teintes_facade", api.options())

    def test_sans_couleur_comme_avant(self):
        projet, _ = api.construire_projet({"caissons": [{"type": "bas", "repere": "B1", "largeur": 600}]})
        self.assertIn("FAC18", {p.materiau.code for p in projet.toutes_pieces()})


class TestCalculSelonOutil(unittest.TestCase):
    DATA = {"caissons": [{"type": "bas", "repere": "B1", "largeur": 600},
                         {"type": "colonne", "repere": "C1", "largeur": 600}]}

    def test_le_calcul_suit_l_outil_et_son_epaisseur(self):
        scie4 = api.calculer({**self.DATA, "outil": "scie", "epaisseur_outil": 4})
        scie8 = api.calculer({**self.DATA, "outil": "scie", "epaisseur_outil": 8})
        cnc6 = api.calculer({**self.DATA, "outil": "cnc", "epaisseur_outil": 6})
        self.assertEqual((scie4["outil"], scie4["epaisseur_outil"]), ("scie", 4.0))
        self.assertEqual((cnc6["outil"], cnc6["epaisseur_outil"]), ("cnc", 6.0))
        m4 = next(b for b in scie4["besoins"] if b["code"] == "MEL18")
        m8 = next(b for b in scie8["besoins"] if b["code"] == "MEL18")
        self.assertFalse(m4["estime"])
        self.assertAlmostEqual(m8["trait_m2"], 2 * m4["trait_m2"], places=2)
        self.assertGreaterEqual(m4["panneaux"], 1)

    def test_epaisseur_invalide_signalee(self):
        r = api.calculer({**self.DATA, "outil": "scie", "epaisseur_outil": 50})
        self.assertTrue(r["bloque"])


class TestPoseLibre(unittest.TestCase):
    def test_plan_de_travail_a_part_et_pieces_inchangees(self):
        libre = {"type": "bas", "repere": "B2", "largeur": 600, "mur": "A",
                 "libre": {"x": 1500, "z": 1800, "rot": 180}}
        data = {"caissons": [{"type": "bas", "repere": "B1", "largeur": 600, "mur": "A"}, libre]}
        lignes = api.lignes_plan_travail(data)
        self.assertEqual(sorted(l["repere"] for l in lignes), ["Mur A", "Posés librement"])
        projet, erreurs = api.construire_projet(data)
        self.assertEqual(erreurs, [])
        self.assertEqual({p.caisson for p in projet.toutes_pieces()}, {"B1", "B2"})


class TestMursDessines(unittest.TestCase):
    def test_plan_de_travail_par_mur_dessine(self):
        data = {"forme": "libre", "murs_libres": [{"id": "A", "L": 3000, "angle": 90}, {"id": "B", "L": 2000, "angle": 135}],
                "caissons": [{"type": "bas", "repere": "B1", "largeur": 600, "mur": "A"},
                             {"type": "bas", "repere": "B2", "largeur": 800, "mur": "B"}]}
        self.assertEqual(api.murs_actifs(data), ["A", "B"])
        lignes = sorted(l["repere"] for l in api.lignes_plan_travail(data))
        self.assertEqual(lignes, ["Mur A", "Mur B"])


class TestFichierCnc(unittest.TestCase):
    def test_route_cnc_zip_et_copie_dans_le_projet(self):
        d = Path(tempfile.mkdtemp())
        ancien = serveur.PROJETS
        serveur.PROJETS = d
        srv = serveur.demarrer(port=0, ouvrir=False)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            data = {"nom": "Essai CNC", "caissons": [{"type": "bas", "repere": "B1", "largeur": 600}]}
            req = urllib.request.Request(f"http://127.0.0.1:{srv.server_address[1]}/api/cnc", json.dumps(data).encode(),
                                         {"Content-Type": "application/json"})
            rep = urllib.request.urlopen(req)
            self.assertTrue(rep.read().startswith(b"PK"))
            self.assertGreater(int(rep.headers["X-Nb-DXF"]), 0)
            self.assertTrue(any(d.rglob("cnc/**/*.dxf")) or any(d.rglob("*.dxf")))
        finally:
            srv.shutdown(); srv.server_close()
            serveur.PROJETS = ancien
