# Cuisine3D

Logiciel de conception de cuisines en 3D pour ébénistes et cuisinistes : on dessine la cuisine,
et le logiciel sort la liste de coupe, les plans de coupe (scie à panneaux ou CNC), les fichiers DXF,
le devis et le rapport de production.

## Ce qu'il fait

- **Conception 3D et Plan 2D** : caissons bas, hauts, colonnes, tiroirs, caissons d'angle (en L et coin aveugle),
  électroménager (encastré ou posé), fenêtres, portes, poteaux, poutres. Pièce droite, en L, en U, face à face,
  îlot, ou murs dessinés à la souris (longueurs tapées au clavier).
- **Règles d'atelier** : un caisson ne dépasse jamais le mur (une largeur qui tient est proposée), encoches
  automatiques devant un obstacle, distances libres et axe du mur de travail toujours affichés.
- **Fabrication** : liste de coupe avec chants, perçages, quincaillerie ; placement des pièces sur les panneaux
  (scie guillotine ou imbrication CNC) ; DXF par panneau ; PDF des plans de coupe.
- **Vente et suivi** : relevé des mesures chez le client, devis avec taxes (TPS / TVQ), rapport de production.
- **Plan 2D façon dessin d'architecte** (traits et cotes), élévations de chaque mur, impression.
- Toutes les dimensions en millimètres.

## Lancer

1. Installer **Python 3.10 ou plus récent** (python.org). Aucune autre installation : seulement la bibliothèque standard.
2. Windows : double-clic sur **Lancer le logiciel.bat**. Ailleurs : `python3 serveur.py`.
3. Le logiciel s'ouvre dans le navigateur (adresse locale). Laisser la fenêtre ouverte pendant le travail.

## Tests

```
python -m unittest discover -s tests
```

## Organisation

| Dossier / fichier | Rôle |
|---|---|
| `moteur_cuisine/` | Moteur de calcul : caissons, pièces, encoches, optimisation des panneaux, DXF, PDF, devis, rapport |
| `api.py`, `serveur.py` | Serveur local et API utilisée par l'interface |
| `interface/` | Interface (HTML, CSS, JavaScript, Three.js pour la 3D) |
| `tests/` | Tests automatiques |
| `LISEZMOI.md` | Documentation détaillée de chaque fonction |

Les dossiers `projets/` et `sorties/` (projets des clients, fichiers produits) ne sont pas publiés.

## Composants tiers

- [Three.js](https://threejs.org) — licence MIT (`interface/lib/LICENSE-three.txt`)
- Polices Inter et Manrope — SIL Open Font License (`interface/lib/fonts/`, `moteur_cuisine/polices/`)
- Icônes [Iconoir](https://iconoir.com) et couleurs [Radix Colors](https://www.radix-ui.com/colors) — licence MIT (`interface/lib/icones/`)

© Cuisine3D. Tous droits réservés sur le code propre au projet (aucune licence de réutilisation n'est accordée pour l'instant).
