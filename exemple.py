"""Exemple : une petite cuisine, avec export de la liste de coupe et des accessoires.

Lancer depuis le dossier « moteur » :  python exemple.py
Les fichiers sont créés dans le dossier « sorties ».
"""
from pathlib import Path

from moteur_cuisine import (Projet, CaissonBas, CaissonHaut, CaissonTiroirs, Colonne,
                            exporter_liste_coupe, exporter_quincaillerie, rapport_texte, ExportBloque)

projet = Projet("Cuisine exemple", client="Client test")
# Choix pour ce projet : True = on retire l'épaisseur du chant de la cote de coupe
projet.choisir_deduction_chant(False)
projet.ajouter(CaissonBas("B1", 450, portes=1, tablettes=1))
projet.ajouter(CaissonTiroirs("B2", 600, tiroirs=3))
projet.ajouter(CaissonBas("B3", 900, portes=2, tablettes=1))
projet.ajouter(CaissonHaut("H1", 900, portes=2, tablettes=2))
projet.ajouter(CaissonHaut("H2", 450, portes=1, tablettes=2))
projet.ajouter(Colonne("C1", 600, portes=2, tablettes=4))
# Types de tiroirs : "laterale" (B2), "sous_montee" et "metal" ; marques : "blum", "grass", "metabox"
projet.ajouter(CaissonTiroirs("B4", 600, tiroirs=3, type_tiroir="sous_montee", marque="grass",
                              assemblage_tiroir="vis"))
projet.ajouter(CaissonTiroirs("B5", 900, tiroirs=2, type_tiroir="metal", marque="blum", hauteur_metal="D"))
projet.ajouter(CaissonTiroirs("B6", 450, tiroirs=4, type_tiroir="metal", marque="metabox", hauteur_metal="M"))

print(rapport_texte(projet))

sorties = Path(__file__).parent / "sorties"
sorties.mkdir(exist_ok=True)
try:
    exporter_liste_coupe(projet, sorties / "liste_de_coupe.csv")
    exporter_quincaillerie(projet, sorties / "accessoires.csv")
    print(f"\nFichiers créés dans : {sorties}")
except ExportBloque as e:
    print(f"\n{e}")
