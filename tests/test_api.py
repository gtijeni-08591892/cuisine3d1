"""Tests du pont entre l'interface et le moteur (api.py) et du serveur local."""
import json
import tempfile
import threading
import unittest
import urllib.request
import urllib.error
from pathlib import Path

import api
import serveur
from moteur_cuisine import ExportBloque

CUISINE = {
    "nom": "Cuisine test", "client": "Client", "deduire_chant": False,
    "caissons": [
        {"type": "bas", "repere": "B1", "largeur": 600, "portes": 1, "tablettes": 1},
        {"type": "tiroirs", "repere": "B2", "largeur": 600, "tiroirs": 3, "type_tiroir": "metal",
         "marque": "metabox", "hauteur_metal": "M"},
        {"type": "haut", "repere": "H1", "largeur": 900, "portes": 2, "tablettes": 2},
        {"type": "colonne", "repere": "C1", "largeur": 600, "portes": 2, "tablettes": 4},
    ],
}


class TestApi(unittest.TestCase):
    def test_options(self):
        o = api.options()
        self.assertEqual(o["types_caisson"]["bas"]["profondeur"], 560)
        self.assertEqual(o["types_caisson"]["colonne"]["hauteur"], 2040)
        self.assertIn("metabox", o["systemes_tiroir"]["metal"])
        self.assertEqual(o["systemes_tiroir"]["metal"]["metabox"]["hauteurs"], ["N", "M", "K", "H"])

    def test_calcul_identique_au_moteur(self):
        r = api.calculer(CUISINE)
        self.assertFalse(r["bloque"])
        cote = next(p for p in r["liste_coupe"] if p["nom"] == "Côté" and "B1" in p["caissons"])
        self.assertEqual((cote["longueur"], cote["largeur"]), (720, 554))
        q = {a["code"]: a["quantite"] for a in r["quincaillerie"]}
        self.assertEqual(q["METABOX-MET-M-550"], 3)
        self.assertEqual(r["geometrie"]["H1"]["portes"], {"nombre": 2, "largeur": 447, "hauteur": 717})
        self.assertEqual(r["geometrie"]["B2"]["tiroirs"]["nombre"], 3)

    def test_valeurs_par_defaut_si_champ_vide(self):
        r = api.calculer({"caissons": [{"type": "bas", "repere": "B1", "largeur": 600,
                                        "hauteur": "", "profondeur": ""}]})
        cote = next(p for p in r["liste_coupe"] if p["nom"] == "Côté")
        self.assertEqual((cote["longueur"], cote["largeur"]), (720, 554))

    def test_saisie_invalide_signalee_et_bloquante(self):
        data = {"caissons": [{"type": "bas", "repere": "B1", "largeur": ""},
                             {"type": "bas", "repere": "B2", "largeur": 600, "portes": 1.5},
                             {"type": "inconnu", "repere": "X1", "largeur": 600},
                             {"type": "bas", "repere": "B3", "largeur": 600}]}
        r = api.calculer(data)
        self.assertTrue(r["bloque"])
        reps = [m["caisson"] for m in r["controles"] if m["niveau"] == "ERREUR"]
        self.assertEqual(reps, ["B1", "B2", "X1"])
        self.assertIn("B3", r["geometrie"])            # les caissons valides sont quand même calculés

    def test_repere_en_double(self):
        data = {"caissons": [{"type": "bas", "repere": "B1", "largeur": 600},
                             {"type": "haut", "repere": "B1", "largeur": 600}]}
        self.assertTrue(api.calculer(data)["bloque"])

    def test_deduction_chant(self):
        data = dict(CUISINE, deduire_chant=True)
        porte = next(p for p in api.calculer(data)["liste_coupe"] if p["nom"] == "Porte" and "B1" in p["caissons"])
        self.assertEqual((porte["longueur_coupe"], porte["largeur_coupe"]), (715, 595))

    def test_sauver_lister_charger_exporter(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            api.sauver(CUISINE, d)
            self.assertEqual(api.lister(d), ["Cuisine_test"])
            self.assertEqual(api.charger("Cuisine test", d)["caissons"], CUISINE["caissons"])
            r = api.exporter(CUISINE, d)
            self.assertIn("plans_de_coupe.csv", r["fichiers"])
            self.assertIn("plans_de_coupe.pdf", r["fichiers"])
            for f in r["fichiers"]:
                self.assertTrue((d / "Cuisine_test" / f).exists())

    def test_export_refuse_si_erreur(self):
        mauvais = {"nom": "X", "caissons": [{"type": "colonne", "repere": "C1", "largeur": 600, "hauteur": 3800}]}
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ExportBloque):
                api.exporter(mauvais, Path(d))
            mal_saisi = {"nom": "Y", "caissons": [{"type": "bas", "repere": "B1", "largeur": ""}]}
            with self.assertRaises(ExportBloque):
                api.exporter(mal_saisi, Path(d))

    def test_plans_de_coupe(self):
        r = api.plans_de_coupe(dict(CUISINE, trait_scie=4))
        nb = sum(len(p["pieces"]) for m in r["materiaux"] for p in m["panneaux"])
        self.assertEqual(nb, sum(p["quantite"] for p in api.calculer(CUISINE)["liste_coupe"]))
        self.assertTrue(all(0 < m["rendement"] <= 1 for m in r["materiaux"]))
        for m in r["materiaux"]:
            for p in m["panneaux"]:
                for c in p["chutes"]:
                    self.assertGreaterEqual(min(c["longueur"], c["largeur"]), r["chute_min"])

    def test_plans_outil_cnc(self):
        r = api.plans_de_coupe(dict(CUISINE, outil="cnc", epaisseur_outil=10))
        self.assertEqual((r["outil"], r["trait_scie"]), ("cnc", 10.0))
        r = api.plans_de_coupe(dict(CUISINE, outil="cnc"))
        self.assertEqual(r["trait_scie"], 12.0)                      # fraise par défaut
        pdf = api.pdf_plans_de_coupe(dict(CUISINE, outil="cnc", epaisseur_outil=10))
        self.assertTrue(pdf.startswith(b"%PDF"))
        self.assertIn(b"CNC, fraise de 10 mm", pdf)
        with self.assertRaises(ValueError):
            api.plans_de_coupe(dict(CUISINE, outil="laser"))

    def test_plans_rotation_et_trait(self):
        r = api.plans_de_coupe(dict(CUISINE, trait_scie="", rotation=False))
        self.assertEqual(r["trait_scie"], 4.0)
        self.assertFalse(any(a["tournee"] for m in r["materiaux"] for p in m["panneaux"] for a in p["pieces"]))

    def test_pdf_plans(self):
        pdf = api.pdf_plans_de_coupe(dict(CUISINE, trait_scie=4))
        self.assertTrue(pdf.startswith(b"%PDF-1.4"))
        self.assertTrue(pdf.rstrip().endswith(b"%%EOF"))
        panneaux = sum(len(m["panneaux"]) for m in api.plans_de_coupe(CUISINE)["materiaux"])
        self.assertEqual(pdf.count(b"/Type /Page "), 1 + panneaux)   # récapitulatif + 1 page par panneau

    def test_equipements(self):
        data = dict(CUISINE, caissons=CUISINE["caissons"] + [
            {"type": "four", "repere": "F1", "largeur": 762},
            {"type": "frigo", "repere": "R1", "largeur": 762},
            {"type": "lave_vaisselle", "repere": "LV1", "largeur": 610},
            {"type": "bas", "repere": "B9", "largeur": 900, "portes": 2, "evier": "double", "egouttoir": "droite"},
        ])
        r = api.calculer(data)
        self.assertFalse(r["bloque"])                       # les équipements ne sont pas des caissons
        self.assertNotIn("F1", r["geometrie"])
        noms = [e["designation"] for e in r["equipements"]]
        self.assertEqual(noms, ["Cuisinière / four 762 mm", "Réfrigérateur 762 mm", "Lave-vaisselle 610 mm",
                                "Évier 2 bacs avec égouttoir à droite", "Mitigeur d'évier",
                                "Plan de travail marbre 30 mm, Blanc Carrare : 2710 × 598 mm (à mesurer sur place)"])
        sans = dict(data, caissons=[dict(c) for c in data["caissons"]])
        sans["caissons"][-1]["mitigeur"] = "non"
        self.assertNotIn("Mitigeur d'évier", [e["designation"] for e in api.calculer(sans)["equipements"]])
        # les pièces des caissons sont inchangées par l'ajout d'équipements
        sans_eq = api.calculer(dict(CUISINE, caissons=CUISINE["caissons"] + [data["caissons"][-1]]))
        self.assertEqual(r["liste_coupe"], sans_eq["liste_coupe"])
        with tempfile.TemporaryDirectory() as d:
            res = api.exporter(data, Path(d))
            self.assertIn("equipements.csv", res["fichiers"])

    def test_nom_fichier_sans_caracteres_dangereux(self):
        self.assertEqual(api.nom_fichier("../../Cuisine é/test"), "Cuisine_étest")
        self.assertEqual(api.nom_fichier(""), "projet")


class TestServeur(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        serveur.PROJETS = Path(cls.tmp.name)
        cls.s = serveur.demarrer(port=18765, ouvrir=False)
        cls.url = f"http://127.0.0.1:{cls.s.server_port}"
        threading.Thread(target=cls.s.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.s.shutdown()
        cls.s.server_close()
        cls.tmp.cleanup()

    def get(self, chemin):
        with urllib.request.urlopen(self.url + chemin) as r:
            return r.status, r.read()

    def post(self, chemin, data):
        req = urllib.request.Request(self.url + chemin, json.dumps(data).encode(), {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_page_et_librairies(self):
        self.assertEqual(self.get("/")[0], 200)
        self.assertEqual(self.get("/app.js")[0], 200)
        self.assertEqual(self.get("/lib/three.module.js")[0], 200)

    def test_fichiers_hors_interface_refuses(self):
        for chemin in ("/../api.py", "/..%2Fapi.py", "/lib/../../serveur.py"):
            with self.assertRaises(urllib.error.HTTPError) as e:
                self.get(chemin)
            self.assertEqual(e.exception.code, 404)

    def test_pdf_par_le_serveur(self):
        req = urllib.request.Request(self.url + "/api/plans_pdf", json.dumps(CUISINE).encode(),
                                     {"Content-Type": "application/json"})
        with urllib.request.urlopen(req) as r:
            self.assertEqual(r.headers["Content-Type"], "application/pdf")
            self.assertTrue(r.read().startswith(b"%PDF"))

    def test_calcul_et_export(self):
        code, r = self.post("/api/calcul", CUISINE)
        self.assertEqual(code, 200)
        self.assertFalse(r["bloque"])
        code, r = self.post("/api/exporter", {"nom": "Z", "caissons": [{"type": "colonne", "repere": "C1",
                                                                         "largeur": 600, "hauteur": 3800}]})
        self.assertEqual(code, 409)
        self.assertIn("Export", r["erreur"])


if __name__ == "__main__":
    unittest.main()


class TestRelevanteApi(unittest.TestCase):
    def test_geometrie_relevante(self):
        import api
        data = {"nom": "T", "caissons": [{"type": "haut", "repere": "H1", "largeur": 900,
                "ouverture": "relevante", "systeme": "aventos_hf"}]}
        r = api.calculer(data)
        g = r["geometrie"]["H1"]
        self.assertIsNone(g["portes"])
        self.assertEqual(g["relevante"]["nombre"], 2)
        self.assertIn("aventos_hf", api.options()["systemes_relevants"])
        self.assertEqual(api.options()["hauteur_colonne"], 2040)


class TestPlanTravail(unittest.TestCase):
    def test_marbre_par_defaut_et_longueurs(self):
        import api
        data = {"en_l": True, "caissons": [
            {"type": "bas", "repere": "B1", "largeur": 600, "mur": "A"},
            {"type": "lave_vaisselle", "repere": "LV1", "largeur": 610, "mur": "A"},
            {"type": "tiroirs", "repere": "B2", "largeur": 450, "mur": "B"},
            {"type": "haut", "repere": "H1", "largeur": 600, "mur": "A"}]}
        lignes = api.lignes_plan_travail(data)
        self.assertEqual([l["repere"] for l in lignes], ["Mur A", "Mur B"])
        self.assertIn("marbre 30 mm", lignes[0]["designation"])
        self.assertIn("1210 × 598", lignes[0]["designation"])

    def test_particule_36(self):
        import api
        data = {"plan_travail": "particule", "couleur_plan": "chene",
                "caissons": [{"type": "bas", "repere": "B1", "largeur": 900}]}
        self.assertIn("36 mm, Chêne", api.equipements(data)[0]["designation"])
        self.assertEqual(api.options()["hauteur_pieds"], 150)
        self.assertEqual(api.options()["ecart_bas_haut"], 600)


class TestFichierCnc(unittest.TestCase):
    def _data(self, **extra):
        return {"nom": "Cuisine Test", "outil": "cnc", "epaisseur_outil": 12,
                "caissons": [{"type": "bas", "repere": "B1", "largeur": 600},
                             {"type": "haut", "repere": "H1", "largeur": 800, "portes": 2}], **extra}

    def test_zip_et_dxf(self):
        import api, io, zipfile
        from moteur_cuisine.optimisation import optimiser
        z = zipfile.ZipFile(io.BytesIO(api.zip_cnc_projet(self._data())))
        noms = z.namelist()
        self.assertIn("LISEZMOI_CNC.txt", noms)
        self.assertIn("pieces_cnc.csv", noms)
        dxfs = [n for n in noms if n.endswith(".dxf")]
        self.assertTrue(dxfs)
        # autant de contours DECOUPE que de pièces placées, dans les limites du panneau
        projet, _ = api.construire_projet(self._data())
        outil, trait = api.reglage_outil(self._data(), projet.regles)
        res = optimiser(projet, trait_scie=trait, outil=outil)
        total = sum(len(p.placements) for r in res for p in r.panneaux)
        n_decoupe = 0
        for n in dxfs:
            t = z.read(n).decode("ascii")
            self.assertTrue(t.startswith("0\nSECTION") and t.rstrip().endswith("EOF"))
            lignes = t.split("\n")
            n_decoupe += sum(1 for i in range(len(lignes) - 1)
                             if lignes[i] == "0" and lignes[i + 1] == "POLYLINE" and lignes[i + 3] == "DECOUPE")
            xs = [float(lignes[i + 1]) for i in range(len(lignes) - 1) if lignes[i] == "10"]
            self.assertTrue(all(0 <= x <= 3750 for x in xs))
        self.assertEqual(n_decoupe, total)

    def test_bloque_si_erreur(self):
        import api
        from moteur_cuisine.export import ExportBloque
        data = self._data()
        data["caissons"][0]["largeur"] = 900       # 900 avec 1 porte : erreur 2 portes
        data["caissons"][0]["portes"] = 1
        with self.assertRaises(ExportBloque):
            api.zip_cnc_projet(data)

    def test_serveur(self):
        import json, threading, urllib.request
        import serveur
        s = serveur.demarrer(port=8890, ouvrir=False)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        try:
            req = urllib.request.Request(f"http://127.0.0.1:{s.server_port}/api/cnc", data=json.dumps(self._data()).encode(),
                                         headers={"Content-Type": "application/json"}, method="POST")
            with urllib.request.urlopen(req) as r:
                self.assertEqual(r.headers["Content-Type"], "application/zip")
                self.assertTrue(r.read().startswith(b"PK"))
        finally:
            s.shutdown(); s.server_close()


class TestCncPercages(unittest.TestCase):
    def test_cercles_dans_les_pieces(self):
        import api, io, zipfile, re
        data = {"nom": "T", "outil": "cnc", "epaisseur_outil": 12,
                "caissons": [{"type": "bas", "repere": "B1", "largeur": 600},
                             {"type": "colonne", "repere": "C1", "largeur": 600}]}
        z = zipfile.ZipFile(io.BytesIO(api.zip_cnc_projet(data)))
        for n in [x for x in z.namelist() if x.endswith(".dxf")]:
            l = z.read(n).decode("ascii").split("\n")
            paires = list(zip(l[0::2], l[1::2]))
            rects, cercles, i = [], [], 0
            while i < len(paires):
                code, val = paires[i]
                if code == "0" and val == "POLYLINE" and paires[i + 1][1] == "DECOUPE":
                    pts = []
                    j = i + 1
                    while paires[j] != ("0", "SEQEND"):
                        if paires[j][0] == "10":
                            pts.append((float(paires[j][1]), float(paires[j + 1][1])))
                        j += 1
                    rects.append((min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)))
                if code == "0" and val == "CIRCLE":
                    d = dict(paires[i + 1:i + 6])
                    cercles.append((float(d["10"]), float(d["20"]), float(d["40"])))
                i += 1
            for x, y, rr in cercles:
                self.assertTrue(any(a + rr - 1e-6 <= x <= c - rr + 1e-6 and b + rr - 1e-6 <= y <= e - rr + 1e-6
                                    for a, b, c, e in rects), (n, x, y))
        self.assertIn("PERCAGE_D35_P13", z.read("LISEZMOI_CNC.txt").decode())
