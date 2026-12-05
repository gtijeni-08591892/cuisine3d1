"""Tests du devis client (prix fixe par caisson, paramètres modifiables)."""
import json
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path

import api
import serveur
from moteur_cuisine import devis as dv


def projet(**extra):
    d = {"nom": "Test", "client": "Client", "plan_travail": "particule", "couleur_facade": "blanc_mat",
         "caissons": [{"id": "a", "type": "bas", "repere": "B1", "largeur": 600},
                      {"id": "b", "type": "haut", "repere": "H1", "largeur": 800}]}
    d.update(extra)
    return d


class TestTarifs(unittest.TestCase):
    def test_valeurs_par_defaut_et_fusion(self):
        t = dv.normaliser({"caissons": {"bas": {"prix": 500}}, "taxes": [{"nom": "TVH", "taux": 13}]})
        self.assertEqual(t["caissons"]["bas"]["prix"], 500)
        self.assertEqual(t["caissons"]["haut"]["prix"], dv.TARIFS_DEFAUT["caissons"]["haut"]["prix"])
        self.assertEqual(t["taxes"], [{"nom": "TVH", "taux": 13}])

    def test_valeur_invalide_refusee(self):
        with self.assertRaises(dv.TarifsInvalides):
            dv.normaliser({"caissons": {"bas": {"prix": -5}}})
        with self.assertRaises(dv.TarifsInvalides):
            dv.normaliser({"options": {"effet_bois_pct": "abc"}})

    def test_enregistrer_et_relire(self):
        d = Path(tempfile.mkdtemp())
        api.enregistrer_tarifs({"caissons": {"haut": {"prix": 333}}, "entreprise": {"nom": "Atelier X"}}, d)
        t = api.tarifs(d)["tarifs"]
        self.assertEqual(t["caissons"]["haut"]["prix"], 333)
        self.assertEqual(t["entreprise"]["nom"], "Atelier X")


class TestCalcul(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())

    def test_prix_selon_largeur(self):
        t = dv.normaliser({})
        p600, _ = dv.prix_caisson({"type": "bas", "largeur": 600}, t)
        p900, _ = dv.prix_caisson({"type": "bas", "largeur": 900}, t)
        self.assertEqual(p600, t["caissons"]["bas"]["prix"])
        self.assertAlmostEqual(p900 - p600, 3 * t["caissons"]["bas"]["par_100mm"])

    def test_options(self):
        t = dv.normaliser({})
        base, _ = dv.prix_caisson({"type": "tiroirs", "largeur": 600, "tiroirs": 3}, t)
        plus, det = dv.prix_caisson({"type": "tiroirs", "largeur": 600, "tiroirs": 5}, t)
        self.assertAlmostEqual(plus - base, 2 * t["options"]["tiroir_supp"])
        bois, det = dv.prix_caisson({"type": "bas", "largeur": 600}, t, bois=True)
        self.assertAlmostEqual(bois, t["caissons"]["bas"]["prix"] * (1 + t["options"]["effet_bois_pct"] / 100))
        self.assertTrue(any("bois" in x for x in det))

    def test_totaux_remise_taxes_acompte(self):
        r = api.devis(projet(devis={"remise": 10}), self.d)
        self.assertAlmostEqual(r["sous_total"], sum(l["total"] for l in r["lignes"]), places=2)
        self.assertAlmostEqual(r["remise"], round(r["sous_total"] * 0.10, 2), places=2)
        attendu = r["base_taxes"] + sum(x["montant"] for x in r["taxes"])
        self.assertAlmostEqual(r["total"], attendu, places=2)
        self.assertAlmostEqual(r["acompte"], round(r["total"] * r["acompte_pct"] / 100, 2), places=2)

    def test_prix_force_et_ligne_libre(self):
        r = api.devis(projet(devis={"prix": {"C:a": 999}, "lignes": [{"texte": "Démolition", "quantite": 2, "prix": 100}]}), self.d)
        b1 = next(l for l in r["lignes"] if l["repere"] == "B1")
        self.assertEqual(b1["prix"], 999)
        self.assertTrue(b1["force"])
        libre = next(l for l in r["lignes"] if l["texte"] == "Démolition")
        self.assertEqual(libre["total"], 200)

    def test_plan_de_travail_au_metre_et_pose(self):
        r = api.devis(projet(), self.d)
        pt = next(l for l in r["lignes"] if l["section"] == "plan_travail")
        self.assertAlmostEqual(pt["total"], 0.6 * dv.TARIFS_DEFAUT["plan_travail"]["particule"])
        pose = next(l for l in r["lignes"] if l["cle"] == "S:pose")
        self.assertEqual(pose["quantite"], 2)

    def test_pdf(self):
        o = api.devis_pdf(projet(devis={"notes": "Poignées noires"}), self.d)
        self.assertTrue(o.startswith(b"%PDF"))


class TestServeur(unittest.TestCase):
    def test_routes(self):
        d = Path(tempfile.mkdtemp())
        ancien = serveur.PROJETS
        serveur.PROJETS = d
        srv = serveur.demarrer(port=0, ouvrir=False)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            base = f"http://127.0.0.1:{srv.server_address[1]}"
            def post(chemin, data):
                req = urllib.request.Request(base + chemin, json.dumps(data).encode(), {"Content-Type": "application/json"})
                return urllib.request.urlopen(req).read()
            post("/api/tarifs", {"caissons": {"bas": {"prix": 111}}})
            t = json.loads(urllib.request.urlopen(base + "/api/tarifs").read())
            self.assertEqual(t["tarifs"]["caissons"]["bas"]["prix"], 111)
            r = json.loads(post("/api/devis", projet()))
            self.assertEqual(next(l for l in r["lignes"] if l["repere"] == "B1")["prix"], 111)
            self.assertTrue(post("/api/devis_pdf", projet()).startswith(b"%PDF"))
        finally:
            srv.shutdown(); srv.server_close()
            serveur.PROJETS = ancien


if __name__ == "__main__":
    unittest.main()


class TestPlansDeTravail(unittest.TestCase):
    def test_chaque_type_a_un_prix_et_des_couleurs_completes(self):
        for k, v in api.PLANS_TRAVAIL.items():
            self.assertIn(k, dv.TARIFS_DEFAUT["plan_travail"])
            self.assertGreater(v["epaisseur"], 0)
            for code, c in v["couleurs"].items():
                self.assertEqual(len(c), 4, code)
                self.assertTrue(c[1].startswith("#"))
                self.assertIn(c[2], ("uni", "veine", "granit", "paillettes", "beton", "bois", "inox"))

    def test_quartz_dans_liste_et_devis(self):
        data = {"plan_travail": "quartz", "couleur_plan": "calacatta",
                "caissons": [{"id": "a", "type": "bas", "repere": "B1", "largeur": 1000}]}
        self.assertIn("quartz 30 mm, Blanc Calacatta", api.lignes_plan_travail(data)[0]["designation"])
        r = api.devis(data, Path(tempfile.mkdtemp()))
        pt = next(l for l in r["lignes"] if l["section"] == "plan_travail")
        self.assertAlmostEqual(pt["total"], dv.TARIFS_DEFAUT["plan_travail"]["quartz"])

    def test_trois_epaisseurs_pour_tous(self):
        self.assertEqual(api.EPAISSEURS_PLAN, [30, 36, 40])
        for k, v in api.PLANS_TRAVAIL.items():
            self.assertIn(v["epaisseur"], api.EPAISSEURS_PLAN, k)
        data = {"plan_travail": "granit", "couleur_plan": "noir_absolu", "epaisseur_plan": 40,
                "caissons": [{"type": "bas", "repere": "B1", "largeur": 600}]}
        self.assertIn("granit 40 mm", api.lignes_plan_travail(data)[0]["designation"])
        data["epaisseur_plan"] = 25                 # hors liste : épaisseur par défaut du matériau
        self.assertIn("granit 30 mm", api.lignes_plan_travail(data)[0]["designation"])


class TestDevises(unittest.TestCase):
    def test_quatre_devises_et_anciens_fichiers(self):
        self.assertEqual(set(dv.DEVISES), {"CAD", "DZD", "TND", "EUR"})
        self.assertEqual(dv.normaliser({"devise": "$"})["devise"], "CAD")
        self.assertEqual(dv.normaliser({"devise": "xyz"})["devise"], "CAD")
        self.assertEqual(dv.normaliser({"devise": "TND"})["devise"], "TND")

    def test_dinar_tunisien_trois_decimales(self):
        d = Path(tempfile.mkdtemp())
        api.enregistrer_tarifs({"devise": "TND", "taxes": [{"nom": "TVA", "taux": 19}],
                                "caissons": {"bas": {"prix": 333.333}}}, d)
        r = api.devis(projet(), d)
        self.assertEqual((r["devise"], r["decimales"]), ("DT", 3))
        self.assertEqual(r["taxes"][0]["nom"], "TVA")
        self.assertEqual(dv.argent(1234.5678, "DT", 3), "1 234,568 DT")
        self.assertTrue(api.devis_pdf(projet(), d).startswith(b"%PDF"))

    def test_euro_dans_le_pdf(self):
        d = Path(tempfile.mkdtemp())
        api.enregistrer_tarifs({"devise": "EUR"}, d)
        self.assertEqual(api.devis(projet(), d)["devise"], "€")
        self.assertTrue(api.devis_pdf(projet(), d).startswith(b"%PDF"))
