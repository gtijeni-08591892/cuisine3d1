"""Exports CSV (format Excel français : séparateur « ; », virgule décimale)."""
import csv
from pathlib import Path

from .pieces import ERREUR


class ExportBloque(Exception):
    """Levée quand le projet contient des erreurs : on n'envoie rien à l'atelier."""


def _n(x: float) -> str:
    return f"{x:.1f}".replace(".", ",")


def _verifier(projet, forcer: bool):
    erreurs = [m for m in projet.controles() if m.niveau == ERREUR]
    if erreurs and not forcer:
        details = "\n".join(str(m) for m in erreurs)
        raise ExportBloque(f"Export annulé, {len(erreurs)} erreur(s) à corriger :\n{details}")


def exporter_liste_coupe(projet, chemin, forcer=False) -> Path:
    _verifier(projet, forcer)
    chemin = Path(chemin)
    with chemin.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["N°", "Pièce", "Matériau", "Épaisseur", "Longueur finie", "Largeur finie",
                    "Longueur coupe", "Largeur coupe", "Qté", "Chants (L1 L2 l1 l2)", "Chant (mm)",
                    "Fil imposé", "Caissons", "Encoches (poteau, poutre…)"])
        for i, p in enumerate(projet.liste_coupe(), 1):
            w.writerow([i, p.nom, p.materiau.code, _n(p.epaisseur), _n(p.longueur), _n(p.largeur),
                        _n(p.longueur_coupe), _n(p.largeur_coupe), p.quantite, p.chants.code(),
                        _n(p.ep_chant) if p.ep_chant else "", "oui" if p.materiau.veinage else "non",
                        p.caisson, " ; ".join(e.texte(p.longueur, p.largeur) for e in p.encoches)])
    return chemin


def exporter_quincaillerie(projet, chemin, forcer=False) -> Path:
    _verifier(projet, forcer)
    chemin = Path(chemin)
    with chemin.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["Code", "Désignation", "Quantité"])
        for a in projet.quincaillerie():
            w.writerow([a.code, a.designation, a.quantite])
    return chemin


def rapport_texte(projet) -> str:
    lignes = [f"PROJET : {projet.nom}", f"Client : {projet.client or '-'}",
              f"Caissons : {len(projet.caissons)}",
              f"Épaisseur du chant retirée de la coupe : {'oui' if projet.regles.deduire_chant else 'non'}", ""]
    msgs = projet.controles()
    lignes.append("CONTRÔLES")
    lignes += [f"  {m}" for m in msgs] or ["  Aucun problème détecté."]
    lignes += ["", "BESOINS MATIÈRE (estimation)"]
    for code, d in projet.besoins_matiere().items():
        lignes.append(f"  {code:6} {d['materiau'].nom:28} {_n(d['surface_m2'])} m²  "
                      f"chant {_n(d['chant_m'])} m  ≈ {d['panneaux_estimes']} panneau(x)")
    lignes += ["", "CHANTS"]
    for ep, m in projet.chants_par_epaisseur().items():
        lignes.append(f"  Chant {_n(ep)} mm : {_n(m)} m")
    return "\n".join(lignes)
