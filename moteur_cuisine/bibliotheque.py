"""Bibliothèque de caissons : modèles standard de l'atelier et modèles personnalisés.

- Les modèles STANDARD sont calculés à partir des règles de l'atelier (hauteurs et profondeurs
  par défaut des caissons) : si une règle change, la bibliothèque suit.
- Les modèles PERSONNALISÉS sont enregistrés par l'utilisateur à partir d'un caisson qu'il a réglé
  (dimensions, portes, tiroirs, évier…). Ils sont communs à tous les projets de l'atelier et rangés
  dans projets/_bibliotheque/modeles.json.

Un modèle = {"id", "nom", "categorie", "valeurs": {type, largeur, hauteur, profondeur, …}}.
Les valeurs ne contiennent jamais le repère, le mur ni la position : elles sont données à l'ajout.
"""
import json
import re
import uuid
from pathlib import Path

VERSION = 1
MAX_MODELES = 300

CATEGORIES = {"bas": "Caissons bas", "evier": "Caissons d'évier", "tiroirs": "Caissons à tiroirs",
              "haut": "Caissons hauts", "colonne": "Colonnes", "angle": "Caissons d'angle"}

# Réglages qu'un modèle peut garder (tout le reste est ignoré)
CHAMPS = ("type", "largeur", "hauteur", "profondeur", "portes", "tablettes",
          "tiroirs", "type_tiroir", "marque", "hauteur_metal", "assemblage_tiroir",
          "ouverture", "systeme", "evier", "egouttoir", "mitigeur", "largeur2", "largeur_porte", "fileur")


class ModeleInvalide(ValueError):
    """Modèle refusé (nom vide, type inconnu, dimensions impossibles…)."""


def categorie_de(valeurs):
    if valeurs.get("type") == "bas" and valeurs.get("evier") not in (None, "", "aucun"):
        return "evier"
    if valeurs.get("type") in ("angle_bas", "angle_haut", "aveugle_bas", "aveugle_haut"):
        return "angle"
    return valeurs.get("type")


def nettoyer(valeurs):
    """Garde seulement les réglages utiles d'un caisson."""
    propre = {k: valeurs[k] for k in CHAMPS if k in valeurs and valeurs[k] not in (None, "")}
    for k in ("largeur", "hauteur", "profondeur", "largeur2", "largeur_porte", "fileur"):
        if k in propre:
            propre[k] = float(propre[k])
            if propre[k] == int(propre[k]):
                propre[k] = int(propre[k])
    return propre


def standards(defauts):
    """Modèles standard à partir des valeurs par défaut des caissons (api.options()["types_caisson"])."""
    modeles = []

    def ajouter(code, nom, **valeurs):
        modeles.append({"id": f"std-{code}", "nom": nom, "categorie": categorie_de(valeurs),
                        "standard": True, "valeurs": valeurs})

    bas, haut = defauts["bas"], defauts["haut"]
    tir, col = defauts["tiroirs"], defauts["colonne"]
    dims_bas = dict(hauteur=bas["hauteur"], profondeur=bas["profondeur"])
    for l in (300, 400, 450, 500, 600):
        ajouter(f"bas-{l}", f"Bas {l} · 1 porte", type="bas", largeur=l, portes=1, tablettes=1, **dims_bas)
    for l in (800, 900, 1000):
        ajouter(f"bas-{l}", f"Bas {l} · 2 portes", type="bas", largeur=l, portes=2, tablettes=1, **dims_bas)
    for l, ev in ((600, "simple"), (800, "simple"), (900, "double")):
        ajouter(f"evier-{l}", f"Évier {l} · {'1 bac' if ev == 'simple' else '2 bacs'}", type="bas", largeur=l,
                portes=1 if l <= 600 else 2, tablettes=0, evier=ev, egouttoir="droite" if l < 900 else "aucun",
                mitigeur="oui", **dims_bas)
    tiroir = dict(type_tiroir=tir["type_tiroir"], marque=tir["marque"], hauteur_metal=tir["hauteur_metal"],
                  assemblage_tiroir=tir["assemblage_tiroir"], hauteur=tir["hauteur"], profondeur=tir["profondeur"])
    for l in (400, 450, 600, 800):
        ajouter(f"tiroirs3-{l}", f"Tiroirs {l} · 3 tiroirs", type="tiroirs", largeur=l, tiroirs=3, **tiroir)
    for l in (600, 800):
        ajouter(f"tiroirs2-{l}", f"Tiroirs {l} · 2 grands tiroirs", type="tiroirs", largeur=l, tiroirs=2, **tiroir)
    dims_haut = dict(hauteur=haut["hauteur"], profondeur=haut["profondeur"])
    for l in (300, 400, 450, 500, 600):
        ajouter(f"haut-{l}", f"Haut {l} · 1 porte", type="haut", largeur=l, portes=1, tablettes=2, **dims_haut)
    for l in (800, 900, 1000):
        ajouter(f"haut-{l}", f"Haut {l} · 2 portes", type="haut", largeur=l, portes=2, tablettes=2, **dims_haut)
    for l in (600, 800, 900):
        ajouter(f"relevant-{l}", f"Haut relevant {l} × 400", type="haut", largeur=l, hauteur=400,
                profondeur=haut["profondeur"], portes=1, tablettes=1, ouverture="relevante", systeme="verin")
    if "angle_bas" in defauts:                      # caissons d'angle : en L et coin aveugle
        ab, ah, vb, vh = (defauts[k] for k in ("angle_bas", "angle_haut", "aveugle_bas", "aveugle_haut"))
        for l in (800, 900):
            ajouter(f"angle-bas-{l}", f"Angle bas en L {l} × {l}", type="angle_bas", largeur=l, largeur2=l,
                    hauteur=ab["hauteur"], profondeur=ab["profondeur"], tablettes=1)
        for l in (600, 650):
            ajouter(f"angle-haut-{l}", f"Angle haut en L {l} × {l}", type="angle_haut", largeur=l, largeur2=l,
                    hauteur=ah["hauteur"], profondeur=ah["profondeur"], tablettes=2)
        for l, p in ((1100, 450), (1200, 500)):
            ajouter(f"aveugle-bas-{l}", f"Coin aveugle bas {l} · porte {p}", type="aveugle_bas", largeur=l,
                    largeur_porte=p, fileur=vb["fileur"], hauteur=vb["hauteur"], profondeur=vb["profondeur"], tablettes=1)
        for l, p in ((800, 400), (900, 450)):
            ajouter(f"aveugle-haut-{l}", f"Coin aveugle haut {l} · porte {p}", type="aveugle_haut", largeur=l,
                    largeur_porte=p, fileur=vh["fileur"], hauteur=vh["hauteur"], profondeur=vh["profondeur"], tablettes=2)
    dims_col = dict(hauteur=col["hauteur"], profondeur=col["profondeur"])
    for l in (450, 600):
        ajouter(f"colonne-{l}", f"Colonne {l} · 1 porte", type="colonne", largeur=l, portes=1, tablettes=4, **dims_col)
    return modeles


# ------------------------------------------------------------------ modèles personnalisés

def lire(chemin):
    chemin = Path(chemin)
    if not chemin.exists():
        return []
    return list(json.loads(chemin.read_text(encoding="utf-8")).get("modeles", []))


def _ecrire(chemin, modeles):
    chemin = Path(chemin)
    chemin.parent.mkdir(parents=True, exist_ok=True)
    tmp = chemin.with_suffix(".tmp")
    tmp.write_text(json.dumps({"version": VERSION, "modeles": modeles}, ensure_ascii=False, indent=1),
                   encoding="utf-8")
    tmp.replace(chemin)                  # jamais de fichier à moitié écrit


def ajouter(chemin, nom, valeurs, verifier):
    """Enregistre un modèle personnalisé. « verifier(valeurs) » lève une erreur si le caisson est impossible.
    Un modèle du même nom est remplacé (mise à jour)."""
    nom = re.sub(r"\s+", " ", str(nom or "")).strip()
    if not nom:
        raise ModeleInvalide("Donne un nom au modèle.")
    if len(nom) > 60:
        raise ModeleInvalide("Nom trop long (60 caractères au plus).")
    propre = nettoyer(valeurs or {})
    if propre.get("type") not in CATEGORIES or propre.get("type") == "evier":
        raise ModeleInvalide("Seuls les caissons (bas, tiroirs, haut, colonne) peuvent devenir des modèles.")
    try:
        verifier(dict(propre, repere="X"))
    except (ValueError, TypeError) as e:
        raise ModeleInvalide(f"Caisson impossible : {e}")
    modeles = lire(chemin)
    autres = [m for m in modeles if m["nom"].lower() != nom.lower()]
    ancien = next((m for m in modeles if m["nom"].lower() == nom.lower()), None)
    if len(autres) >= MAX_MODELES:
        raise ModeleInvalide(f"La bibliothèque est pleine ({MAX_MODELES} modèles) : supprime des modèles inutiles.")
    modele = {"id": ancien["id"] if ancien else f"perso-{uuid.uuid4().hex[:10]}", "nom": nom,
              "categorie": categorie_de(propre), "standard": False, "valeurs": propre}
    _ecrire(chemin, sorted(autres + [modele], key=lambda m: (m["categorie"], m["nom"].lower())))
    return modele


def supprimer(chemin, ident):
    modeles = lire(chemin)
    restants = [m for m in modeles if m["id"] != ident]
    if len(restants) == len(modeles):
        raise ModeleInvalide("Modèle introuvable.")
    _ecrire(chemin, restants)
    return restants
