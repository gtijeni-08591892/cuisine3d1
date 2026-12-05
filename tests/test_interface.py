"""Règles d'interface (vérifiées sur la page) :
1. les actions principales sont visibles ; 2. icône + texte ; 3. actions secondaires dans des menus « Plus » ;
4. une couleur par type d'action ; 5. dimensions en millimètres."""
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
PAGE = (Path(__file__).resolve().parents[1] / "interface" / "index.html").read_text(encoding="utf-8")
ICONES = (Path(__file__).resolve().parents[1] / "interface" / "icones.js").read_text(encoding="utf-8")


def bouton(id_):
    m = re.search(r'<button[^>]*id="%s"[^>]*>(.*?)</button>' % id_, PAGE, re.S)
    return m.group(0) if m else ""


class TestReglesInterface(unittest.TestCase):
    PRINCIPALES = ["b-nouveau", "b-sauver", "b-annuler", "b-retablir", "b-exporter", "b-cnc",
                   "ed-tourner", "ed-dupliquer", "ed-supprimer", "p2-imprimer", "pl-pdf"]

    def test_actions_principales_visibles_avec_icone_et_texte(self):
        for i in self.PRINCIPALES:
            b = bouton(i)
            self.assertTrue(b, i)
            self.assertNotIn("cache", re.search(r'class="([^"]*)"', b).group(1) if 'class="' in b else "", i)
            self.assertTrue('data-ic="' in b or '<svg' in b, f"{i} : pas d'icône")
            texte = re.sub(r"<[^>]+>", "", b).strip()
            self.assertTrue(len(texte) >= 3, f"{i} : pas de texte")

    def test_icones_connues(self):
        for nom in set(re.findall(r'data-ic="([a-z_]+)"', PAGE)):
            self.assertIn(f"  {nom}: ", ICONES, f"icône « {nom} » inconnue")

    def test_secondaires_dans_des_menus(self):
        for i, menu in [("ed-gauche", "menu-ed-plus"), ("ed-droite", "menu-ed-plus"), ("ed-modele", "menu-ed-plus"),
                        ("b-milieux", "menu-options-vue"), ("b-ouvrir-tout", "menu-options-vue"), ("p-chant", "menu-plus")]:
            bloc = re.search(r'<div id="%s".*?</div>' % menu, PAGE, re.S).group(0)
            self.assertIn(f'id="{i}"', bloc, f"{i} devrait être dans {menu}")

    def test_couleurs_par_type(self):
        self.assertIn("danger", bouton("ed-supprimer"))
        for i in ("b-nouveau", "ed-dupliquer", "f-ok"):
            self.assertIn("act-creer", bouton(i), i)
        for i in ("b-sauver", "b-cnc", "pl-cnc", "pl-imprimer"):
            self.assertIn("act-sortie", bouton(i), i)

    def test_dimensions_en_mm(self):
        for t in re.findall(r"<small>([^<]*\d[^<]*)</small>", PAGE):
            if re.search(r"\d{3}", t):
                self.assertIn("mm", t, t)
        self.assertNotRegex(PAGE, r">\s*\d+ ?cm\b")
        self.assertNotRegex(PAGE, r">\s*\d+ po<")



def bloc_balise(debut):
    """Texte d'une balise (de son ouverture à sa fermeture), en comptant les balises imbriquées du même nom."""
    i = PAGE.index(debut)
    nom = re.match(r"<(\w+)", debut).group(1)
    prof, j = 0, i
    for m in re.finditer(r"<(/?)%s\b" % nom, PAGE[i:]):
        prof += -1 if m.group(1) else 1
        if prof == 0:
            j = i + m.end()
            break
    return PAGE[i:PAGE.index(">", j) + 1]


class TestDispositionMaquette(unittest.TestCase):
    """Barre du haut, outils à gauche, 3D au centre, propriétés à droite, bibliothèque en bas."""

    def test_plus_de_ruban(self):
        self.assertNotIn('class="ruban"', PAGE)

    def test_barre_du_haut(self):
        haut = bloc_balise('<header class="barre">')
        for i in ("b-nouveau", "b-ouvrir", "b-sauver", "b-cnc", "b-exporter", "b-plus"):
            self.assertIn(f'id="{i}"', haut, i)

    def test_outils_a_gauche(self):
        gauche = bloc_balise('<nav class="panneau gauche outils-conception"')
        for i in ("b-bibliotheque", "b-caissons", "b-electro", "b-ouvertures", "b-cotes", "b-plein"):
            self.assertIn(f'id="{i}"', gauche, i)

    def test_modes_au_dessus_et_outils_sur_la_3d(self):
        self.assertIn('data-mode="plans"', bloc_balise('<div class="barre-vue">'))
        scene = bloc_balise('<section class="scene">')
        for x in ('data-vue="3d"', 'id="cube-nav"', 'id="b3-tout"', 'id="b3-plein"', 'id="b3-cotes"', 'id="b3-image"',
                  'id="mini-barre"', 'id="b3-affichage"', 'id="qualite-3d"', 'id="angle-vue"'):
            self.assertIn(x, scene)

    def test_panneau_droit_a_onglets(self):
        droite = bloc_balise('<aside class="panneau droite">')
        for v in ("proprietes", "piece", "projet"):
            self.assertIn(f'data-pd="{v}"', droite)
            self.assertIn(f'id="pd-{v}"', droite)
        self.assertIn('id="edition"', droite)
        self.assertIn('id="forme"', droite)
        self.assertIn('id="liste-caissons"', droite)

    def test_bibliotheque_en_bas(self):
        bas = bloc_balise('<section class="bas-panneau">')
        for o in ("meubles", "facades", "poignees", "materiaux", "controles"):
            self.assertIn(f'data-onglet="{o}"', bas)
            self.assertIn(f'id="o-{o}"', bas)



class TestSupprimerUnMur(unittest.TestCase):
    """Un mur cliqué se supprime (bouton rouge, Suppr ou Retour arrière) et se remet depuis l'onglet Pièce."""
    APP = (Path(__file__).resolve().parents[1] / "interface" / "app.js").read_text(encoding="utf-8")

    def test_zones(self):
        self.assertIn('id="ed-mur"', bloc_balise('<aside class="panneau droite">'))
        self.assertIn('id="murs-retires"', PAGE)

    def test_bouton_rouge_et_clavier(self):
        self.assertIn('id="ed-mur-supprimer" class="danger" data-ic="supprimer"', self.APP)
        self.assertIn("return murChoisi ? supprimerMur(murChoisi) : false;", self.APP)

    def test_mur_A_garde(self):
        self.assertIn("filter((m) => m && m !== 'A')", self.APP)



class TestCaissonsAngle(unittest.TestCase):
    def test_menu(self):
        bloc = re.search(r'<div id="menu-caissons".*?</div>', PAGE, re.S).group(0)
        for t in ("angle_bas", "angle_haut", "aveugle_bas", "aveugle_haut"):
            self.assertIn(f'data-ajout="{t}"', bloc)

    def test_categorie_bibliotheque(self):
        self.assertIn('data-cat="angle"', PAGE)


class TestPlan2D(unittest.TestCase):
    def test_bas_et_hauts_ensemble_et_mur_de_travail(self):
        self.assertNotIn('data-calque=', PAGE)          # pas de bouton : bas et hauts toujours sur le même plan
        self.assertIn('id="p2-mur-travail"', PAGE)

    def test_depart_de_zero(self):
        self.assertIn('name="f-depart" value="plan2d"', PAGE)


class TestCopierALaSouris(unittest.TestCase):
    APP = (Path(__file__).resolve().parents[1] / "interface" / "app.js").read_text(encoding="utf-8")

    def test_ctrl_glisser(self):
        self.assertIn("copier: e.ctrlKey || e.metaKey", self.APP)
        self.assertIn("function copierPourGlisser", self.APP)
        self.assertIn("Ctrl + glisser", bouton("ed-dupliquer"))


class TestThemeArdoise(unittest.TestCase):
    def test_licences_presentes(self):
        dossier = Path(__file__).resolve().parents[1] / "interface" / "lib" / "icones"
        for f in ("LICENSE-Iconoir.txt", "LICENSE-Radix-Colors.txt"):
            self.assertIn("MIT License", (dossier / f).read_text(encoding="utf-8"), f)

    def test_plus_de_svg_en_dur_dans_les_boutons(self):
        self.assertNotIn('<svg class="ic"', PAGE)


if __name__ == "__main__":
    unittest.main()
