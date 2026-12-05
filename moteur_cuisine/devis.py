"""Devis client : prix fixe par caisson, options, plan de travail, services, remise et taxes.

Principe (choisi par l'atelier) : chaque type de caisson a un prix de vente pour une largeur de
référence, plus un prix par 100 mm de largeur en plus ou en moins. Les options (tiroir en plus,
façade relevante, caisson d'évier, effet bois…), le plan de travail au mètre, l'électroménager,
la pose et la livraison s'ajoutent. Tous les prix unitaires sont des PARAMÈTRES modifiables
(fichier projets/_reglages/tarifs.json) : chaque utilisateur les règle selon son marché.

Dans un projet, l'utilisateur peut aussi forcer le prix d'une ligne, ajouter des lignes libres et
donner une remise (data["devis"]).
"""
import copy
import datetime
import json
import math
from pathlib import Path

from .pdf_plans import DocumentPDF, largeur_texte, _rvb, _n

VERSION_TARIFS = 1

# Devises proposées : symbole sur le devis et nombre de décimales (dinar tunisien : 3, les millimes)
DEVISES = {
    "CAD": {"nom": "Dollar canadien", "symbole": "$", "decimales": 2},
    "DZD": {"nom": "Dinar algérien", "symbole": "DA", "decimales": 2},
    "TND": {"nom": "Dinar tunisien", "symbole": "DT", "decimales": 3},
    "EUR": {"nom": "Euro", "symbole": "€", "decimales": 2},
}
_ANCIENS_SYMBOLES = {"$": "CAD", "€": "EUR", "DA": "DZD", "DT": "TND"}

TARIFS_DEFAUT = {
    "version": VERSION_TARIFS,
    "devise": "CAD",
    "entreprise": {"nom": "", "adresse": "", "telephone": "", "courriel": "", "numeros": ""},
    # prix de vente pour la largeur de référence, et par tranche de 100 mm en plus ou en moins
    "caissons": {
        "bas": {"nom": "Caisson bas", "largeur_ref": 600, "prix": 450.0, "par_100mm": 45.0},
        "tiroirs": {"nom": "Caisson à tiroirs", "largeur_ref": 600, "prix": 620.0, "par_100mm": 60.0},
        "haut": {"nom": "Caisson haut", "largeur_ref": 600, "prix": 320.0, "par_100mm": 35.0},
        "colonne": {"nom": "Colonne", "largeur_ref": 600, "prix": 980.0, "par_100mm": 90.0},
        "angle_bas": {"nom": "Caisson d'angle bas (en L)", "largeur_ref": 900, "prix": 820.0, "par_100mm": 60.0},
        "angle_haut": {"nom": "Caisson d'angle haut (en L)", "largeur_ref": 600, "prix": 520.0, "par_100mm": 45.0},
        "aveugle_bas": {"nom": "Coin aveugle bas", "largeur_ref": 1100, "prix": 640.0, "par_100mm": 40.0},
        "aveugle_haut": {"nom": "Coin aveugle haut", "largeur_ref": 800, "prix": 420.0, "par_100mm": 30.0},
    },
    "options": {
        "tiroirs_inclus": 3,          # tiroirs compris dans le prix du caisson à tiroirs
        "tiroir_supp": 70.0,          # par tiroir au-delà
        "relevante": 180.0,           # caisson haut à façade relevante (par caisson)
        "evier": 150.0,               # caisson d'évier (découpe, montage)
        "effet_bois_pct": 15.0,       # supplément sur le prix du caisson si façade effet bois
    },
    "plan_travail": {"quartz": 750.0, "granit": 650.0, "marbre": 850.0, "ceramique": 950.0, "stratifie": 220.0,
                     "bois": 600.0, "particule": 180.0, "inox": 1100.0, "beton": 700.0},     # par mètre linéaire
    "equipements": {"four": 0.0, "frigo": 0.0, "lave_vaisselle": 0.0, "hotte": 0.0,   # 0 = fourni par le client
                    "four_encastre": 0.0, "micro_ondes": 0.0, "machine_cafe": 0.0, "tiroir_chauffant": 0.0,
                    "frigo_integre": 0.0, "plaque": 0.0, "cave_vin": 0.0},
    "services": {"pose_par_caisson": 75.0, "livraison": 250.0},
    "taxes": [{"nom": "TPS", "taux": 5.0}, {"nom": "TVQ", "taux": 9.975}],
    "acompte_pct": 40.0,
    "validite_jours": 30,
    "conditions": "Acompte à la signature, solde à la livraison. Mesures à confirmer sur place avant fabrication.",
}

NOMS_EQUIP = {"four": "Cuisinière / four", "frigo": "Réfrigérateur", "lave_vaisselle": "Lave-vaisselle", "hotte": "Hotte",
              "four_encastre": "Four encastrable", "micro_ondes": "Micro-ondes", "machine_cafe": "Machine à café",
              "tiroir_chauffant": "Tiroir chauffant", "frigo_integre": "Réfrigérateur intégrable",
              "plaque": "Plaque de cuisson", "cave_vin": "Cave à vin"}
SECTIONS = [("caissons", "Caissons"), ("equipements", "Électroménager"), ("plan_travail", "Plan de travail"),
            ("services", "Services"), ("autres", "Autres")]


class TarifsInvalides(ValueError):
    """Un prix ou un taux mal saisi."""


# ------------------------------------------------------------------ tarifs

def _nombre(v, nom, mini=0.0, maxi=1e7):
    try:
        x = float(v)
    except (TypeError, ValueError):
        raise TarifsInvalides(f"{nom} : nombre attendu")
    if not math.isfinite(x) or x < mini or x > maxi:
        raise TarifsInvalides(f"{nom} : entre {mini:g} et {maxi:g}")
    return round(x, 3)


def normaliser(tarifs):
    """Tarifs complets et vérifiés : ce qui manque vient des valeurs par défaut."""
    t = copy.deepcopy(TARIFS_DEFAUT)
    if not isinstance(tarifs, dict):
        return t
    d = str(tarifs.get("devise") or t["devise"]).strip()
    d = _ANCIENS_SYMBOLES.get(d, d.upper())          # anciens fichiers : « $ »
    t["devise"] = d if d in DEVISES else "CAD"
    for k in t["entreprise"]:
        t["entreprise"][k] = str((tarifs.get("entreprise") or {}).get(k, "") or "")[:300]
    for typ, d in t["caissons"].items():
        s = (tarifs.get("caissons") or {}).get(typ) or {}
        d["largeur_ref"] = _nombre(s.get("largeur_ref", d["largeur_ref"]), f"{d['nom']} : largeur de référence", 100, 3000)
        d["prix"] = _nombre(s.get("prix", d["prix"]), f"{d['nom']} : prix")
        d["par_100mm"] = _nombre(s.get("par_100mm", d["par_100mm"]), f"{d['nom']} : prix par 100 mm")
    o = tarifs.get("options") or {}
    for k, v in t["options"].items():
        maxi = 100 if k == "effet_bois_pct" else (20 if k == "tiroirs_inclus" else 1e7)
        t["options"][k] = _nombre(o.get(k, v), f"option {k}", 0, maxi)
    for grp in ("plan_travail", "equipements", "services"):
        src = tarifs.get(grp) or {}
        for k, v in t[grp].items():
            t[grp][k] = _nombre(src.get(k, v), f"{grp} {k}")
    if isinstance(tarifs.get("taxes"), list):
        t["taxes"] = []
        for x in tarifs["taxes"][:4]:
            nom = str((x or {}).get("nom") or "").strip()[:20]
            if nom:
                t["taxes"].append({"nom": nom, "taux": _nombre(x.get("taux", 0), f"taxe {nom}", 0, 50)})
    t["acompte_pct"] = _nombre(tarifs.get("acompte_pct", t["acompte_pct"]), "acompte", 0, 100)
    t["validite_jours"] = int(_nombre(tarifs.get("validite_jours", t["validite_jours"]), "validité", 1, 365))
    t["conditions"] = str(tarifs.get("conditions", t["conditions"]) or "")[:600]
    return t


def lire(chemin):
    chemin = Path(chemin)
    if not chemin.exists():
        return normaliser({})
    try:
        return normaliser(json.loads(chemin.read_text(encoding="utf-8")))
    except (ValueError, OSError):
        return normaliser({})


def ecrire(chemin, tarifs):
    t = normaliser(tarifs)
    chemin = Path(chemin)
    chemin.parent.mkdir(parents=True, exist_ok=True)
    tmp = chemin.with_suffix(".tmp")
    tmp.write_text(json.dumps(t, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(chemin)
    return t


# ------------------------------------------------------------------ calcul

def _arrondi(v, decimales=2):
    return round(v + 1e-9, decimales)


def prix_caisson(d, tarifs, bois=False):
    """Prix unitaire d'un caisson et détail des options."""
    typ = d.get("type")
    base = tarifs["caissons"].get(typ)
    if not base:
        return 0.0, []
    try:
        largeur = float(d.get("largeur") or 0)
    except (TypeError, ValueError):
        largeur = 0.0
    prix = base["prix"] + (largeur - base["largeur_ref"]) / 100 * base["par_100mm"]
    prix = max(prix, base["prix"] * 0.3)                # un petit caisson garde un prix minimum
    details = []
    o = tarifs["options"]
    if typ == "tiroirs":
        try:
            n = int(d.get("tiroirs") or 0)
        except (TypeError, ValueError):
            n = 0
        en_plus = max(0, n - int(o["tiroirs_inclus"]))
        if en_plus and o["tiroir_supp"]:
            prix += en_plus * o["tiroir_supp"]
            details.append(f"{en_plus} tiroir{'s' if en_plus > 1 else ''} en plus")
    if typ == "haut" and d.get("ouverture") == "relevante" and o["relevante"]:
        prix += o["relevante"]
        details.append("façade relevante")
    if typ == "bas" and (d.get("evier") or "aucun") != "aucun" and o["evier"]:
        prix += o["evier"]
        details.append("caisson d'évier")
    if bois and o["effet_bois_pct"]:
        prix *= 1 + o["effet_bois_pct"] / 100
        details.append(f"effet bois +{o['effet_bois_pct']:g} %")
    return _arrondi(prix), details


def _dims(d):
    try:
        if d.get("type") in ("angle_bas", "angle_haut"):          # en L : les deux ailes
            return (f"{float(d.get('largeur') or 0):g} + {float(d.get('largeur2') or d.get('largeur') or 0):g} × "
                    f"{float(d.get('hauteur') or 0):g} × {float(d.get('profondeur') or 0):g}")
        return f"{float(d.get('largeur') or 0):g} × {float(d.get('hauteur') or 0):g} × {float(d.get('profondeur') or 0):g}"
    except (TypeError, ValueError):
        return ""


def calculer(data, tarifs, longueurs_plan=None, teintes_bois=(), noms_plans=None, noms_teintes=None, noms_modeles=None):
    """Devis d'un projet.

    longueurs_plan : [(libellé, longueur mm, type de plan)] (plan de travail par mur)
    teintes_bois   : codes des couleurs de façade « effet bois »
    """
    t = normaliser(tarifs)
    dev = DEVISES[t["devise"]]
    ar = lambda v: _arrondi(v, dev["decimales"])      # arrondi à la plus petite unité de la devise
    reglage = data.get("devis") or {}
    forces = reglage.get("prix") or {}
    lignes = []

    def ligne(cle, section, repere, texte, quantite, prix, note=""):
        if cle in forces and forces[cle] not in ("", None):
            try:
                calcule = prix
                prix = max(0.0, float(forces[cle]))
                note = f"prix modifié (calculé : {argent(calcule, dev['symbole'], dev['decimales'])})"
            except (TypeError, ValueError):
                pass
        lignes.append({"cle": cle, "section": section, "repere": repere, "texte": texte, "quantite": quantite,
                       "prix": ar(prix), "total": ar(prix * quantite), "note": note,
                       "force": cle in forces and forces[cle] not in ("", None)})

    globale = data.get("couleur_facade")
    nb_caissons = 0
    for d in data.get("caissons", []):
        typ = d.get("type")
        rep = str(d.get("repere") or "?")
        if typ in t["caissons"]:
            nb_caissons += 1
            teinte = d.get("couleur_facade") or globale
            prix, details = prix_caisson(d, t, bois=teinte in teintes_bois)
            nom = t["caissons"][typ]["nom"]
            if typ == "bas" and (d.get("evier") or "aucun") != "aucun":
                nom = "Caisson d'évier"
            texte = f"{nom} {_dims(d)} mm"
            if noms_teintes and teinte in noms_teintes:
                texte += f" · {noms_teintes[teinte]}"
            ligne(f"C:{d.get('id') or rep}", "caissons", rep, texte, 1, prix, ", ".join(details))
        elif typ in t["equipements"]:
            prix = t["equipements"][typ]
            nom = NOMS_EQUIP.get(typ, typ)
            modele = (noms_modeles or {}).get((typ, d.get("modele")))
            texte = f"{nom}{' — ' + modele if modele else ''} {float(d.get('largeur') or 0):g} mm"
            ligne(f"E:{d.get('id') or rep}", "equipements", rep, texte, 1, prix,
                  "" if prix else "fourni par le client")
    for libelle, longueur, type_plan in (longueurs_plan or []):
        prix_m = t["plan_travail"].get(type_plan, 0.0)
        metres = round(longueur / 1000, 3)
        nom_plan = (noms_plans or {}).get(type_plan, type_plan)
        ligne(f"P:{libelle}", "plan_travail", libelle, f"Plan de travail {nom_plan} · {f'{round(longueur):,}'.replace(',', ' ')} mm",
              1, prix_m * metres, f"{prix_m:g} {dev['symbole']}/m")
    s = t["services"]
    if s["pose_par_caisson"] and nb_caissons:
        ligne("S:pose", "services", "", f"Pose ({nb_caissons} caisson{'s' if nb_caissons > 1 else ''})",
              nb_caissons, s["pose_par_caisson"])
    if s["livraison"]:
        ligne("S:livraison", "services", "", "Livraison", 1, s["livraison"])
    for i, x in enumerate(reglage.get("lignes") or []):
        texte = str((x or {}).get("texte") or "").strip()
        if not texte:
            continue
        try:
            q = max(0.0, float(x.get("quantite") or 1))
            p = max(0.0, float(x.get("prix") or 0))
        except (TypeError, ValueError):
            q, p = 1.0, 0.0
        lignes.append({"cle": f"L:{i}", "section": "autres", "repere": "", "texte": texte[:200], "quantite": q,
                       "prix": ar(p), "total": ar(p * q), "note": "", "force": False, "libre": i})

    sous_total = ar(sum(l["total"] for l in lignes))
    try:
        remise_pct = min(100.0, max(0.0, float(reglage.get("remise") or 0)))
    except (TypeError, ValueError):
        remise_pct = 0.0
    remise = ar(sous_total * remise_pct / 100)
    base = ar(sous_total - remise)
    taxes = [{"nom": x["nom"], "taux": x["taux"], "montant": ar(base * x["taux"] / 100)} for x in t["taxes"]]
    total = ar(base + sum(x["montant"] for x in taxes))
    date = str(reglage.get("date") or datetime.date.today().isoformat())
    try:
        jour = datetime.date.fromisoformat(date)
    except ValueError:
        jour = datetime.date.today()
        date = jour.isoformat()
    return {
        "numero": str(reglage.get("numero") or f"D-{jour.strftime('%Y%m%d')}")[:40],
        "date": date,
        "valide_jusqu": (jour + datetime.timedelta(days=t["validite_jours"])).isoformat(),
        "devise": dev["symbole"], "code_devise": t["devise"], "decimales": dev["decimales"],
        "entreprise": t["entreprise"], "conditions": t["conditions"],
        "client": str(data.get("client") or ""), "projet": str(data.get("nom") or ""),
        "notes": str(reglage.get("notes") or "")[:600],
        "lignes": lignes, "sous_total": sous_total, "remise_pct": remise_pct, "remise": remise,
        "base_taxes": base, "taxes": taxes, "total": total,
        "acompte_pct": t["acompte_pct"], "acompte": ar(total * t["acompte_pct"] / 100),
    }


# ------------------------------------------------------------------ PDF (Lettre portrait)

L_PAGE, H_PAGE, M = 612.0, 792.0, 40.0
ENCRE, DOUX, PALE, FILET, ACCENT = "#1f2933", "#52606d", "#7b8794", "#d5dae1", "#1f5fa8"


def argent(v, devise="$", decimales=2):
    s = f"{v:,.{decimales}f}".replace(",", " ").replace(".", ",")
    return f"{s} {devise}"


def _date_fr(iso):
    try:
        return datetime.date.fromisoformat(iso).strftime("%d/%m/%Y")
    except ValueError:
        return iso


def _couper(texte, largeur, taille, gras=False):
    """Coupe un texte en lignes qui tiennent dans « largeur »."""
    lignes = []
    for para in str(texte).split("\n"):
        mots, cour = para.split(" "), ""
        for m in mots:
            essai = (cour + " " + m).strip()
            if largeur_texte(essai, taille, gras) <= largeur or not cour:
                cour = essai
            else:
                lignes.append(cour)
                cour = m
        lignes.append(cour)
    return lignes


class _Doc(DocumentPDF):
    def trait(self, x1, y1, x2, y2, couleur=FILET, epaisseur=0.6):
        self.flux.append(b"%s %s %s RG %s w [] 0 d %s %s m %s %s l S" % (
            *(_n(c).encode() for c in _rvb(couleur)), _n(epaisseur).encode(),
            _n(x1).encode(), _n(self._y(y1)).encode(), _n(x2).encode(), _n(self._y(y2)).encode()))


def pdf(dv):
    """Octets du PDF du devis (résultat de calculer())."""
    doc = _Doc(L_PAGE, H_PAGE)
    dev, dec = dv["devise"], dv.get("decimales", 2)
    cols = [M, M + 46, L_PAGE - M - 215, L_PAGE - M - 175, L_PAGE - M]   # repère, désignation, qté (bord droit), prix, total
    pages = []

    def entete(premiere):
        doc.page()
        pages.append(doc.flux)
        doc.rect(0, 0, L_PAGE, 6, remplir=ACCENT)
        e = dv["entreprise"]
        y = M + 10
        doc.texte(M, y, e.get("nom") or "Votre entreprise", 15, gras=True, couleur=ENCRE)
        y += 14
        for t in [e.get("adresse"), " · ".join(x for x in (e.get("telephone"), e.get("courriel")) if x), e.get("numeros")]:
            for l in _couper(t or "", 300, 8.5) if t else []:
                doc.texte(M, y, l, 8.5, couleur=DOUX)
                y += 11
        doc.texte(L_PAGE - M, M + 12, "DEVIS", 22, gras=True, couleur=ACCENT, aligne="droite")
        doc.texte(L_PAGE - M, M + 30, f"N° {dv['numero']}", 9.5, gras=True, couleur=ENCRE, aligne="droite")
        doc.texte(L_PAGE - M, M + 43, f"Date : {_date_fr(dv['date'])}", 8.5, couleur=DOUX, aligne="droite")
        doc.texte(L_PAGE - M, M + 55, f"Valide jusqu'au {_date_fr(dv['valide_jusqu'])}", 8.5, couleur=DOUX, aligne="droite")
        y = max(y, M + 64) + 10
        if premiere:
            doc.rect(M, y, L_PAGE - 2 * M, 44, remplir="#f5f7fa", contour=FILET, epaisseur=0.6)
            doc.texte(M + 10, y + 15, "CLIENT", 7.5, gras=True, couleur=PALE)
            doc.texte(M + 10, y + 32, dv["client"] or "—", 11, gras=True, couleur=ENCRE)
            doc.texte(M + 260, y + 15, "PROJET", 7.5, gras=True, couleur=PALE)
            doc.texte(M + 260, y + 32, dv["projet"] or "—", 11, gras=True, couleur=ENCRE)
            y += 58
        # en-tête du tableau
        doc.rect(M, y, L_PAGE - 2 * M, 18, remplir="#e8eef6")
        for x, t, al in [(cols[0] + 4, "Repère", "gauche"), (cols[1], "Désignation", "gauche"),
                         (cols[3], "Qté", "droite"), (L_PAGE - M - 90, "Prix unitaire", "droite"),
                         (cols[4] - 4, "Montant", "droite")]:
            doc.texte(x, y + 12.5, t, 8, gras=True, couleur=DOUX, aligne=al)
        return y + 24

    y = entete(True)
    bas_page = H_PAGE - M - 30
    for cle, titre in SECTIONS:
        liste = [l for l in dv["lignes"] if l["section"] == cle]
        if not liste:
            continue
        if y + 34 > bas_page:
            y = entete(False)
        doc.texte(M + 4, y + 10, titre.upper(), 8, gras=True, couleur=ACCENT)
        y += 16
        for l in liste:
            texte = _couper(l["texte"], cols[2] - cols[1] - 10, 9)
            note = _couper(l["note"], cols[2] - cols[1] - 10, 7.5) if l["note"] else []
            h = 12 * len(texte) + 10 * len(note) + 4
            if y + h > bas_page:
                y = entete(False)
            doc.texte(cols[0] + 4, y + 9, l["repere"], 9, gras=True, couleur=ENCRE)
            yy = y + 9
            for t in texte:
                doc.texte(cols[1], yy, t, 9, couleur=ENCRE)
                yy += 12
            for t in note:
                doc.texte(cols[1], yy - 2, t, 7.5, couleur=PALE)
                yy += 10
            q = l["quantite"]
            doc.texte(cols[3], y + 9, f"{q:g}".replace(".", ","), 9, couleur=ENCRE, aligne="droite")
            doc.texte(L_PAGE - M - 90, y + 9, argent(l["prix"], dev, dec) if l["prix"] or not l["note"] else "—", 9,
                      couleur=ENCRE, aligne="droite")
            doc.texte(cols[4] - 4, y + 9, argent(l["total"], dev, dec), 9, gras=True, couleur=ENCRE, aligne="droite")
            y += h
            doc.trait(M, y - 2, L_PAGE - M, y - 2)
        y += 6
    # totaux
    lignes_tot = [("Sous-total", dv["sous_total"], False)]
    if dv["remise"]:
        lignes_tot.append((f"Remise {dv['remise_pct']:g} %", -dv["remise"], False))
        lignes_tot.append(("Total avant taxes", dv["base_taxes"], False))
    for tx in dv["taxes"]:
        lignes_tot.append((f"{tx['nom']} ({str(tx['taux']).rstrip('0').rstrip('.').replace('.', ',')} %)", tx["montant"], False))
    lignes_tot.append(("TOTAL", dv["total"], True))
    besoin = 16 * len(lignes_tot) + 110
    if y + besoin > bas_page:
        y = entete(False)
    x0 = L_PAGE - M - 230
    for libelle, v, fort in lignes_tot:
        if fort:
            doc.rect(x0, y, 230, 22, remplir=ACCENT)
            doc.texte(x0 + 10, y + 15, libelle, 11, gras=True, couleur="#ffffff")
            doc.texte(L_PAGE - M - 8, y + 15, argent(v, dev, dec), 11, gras=True, couleur="#ffffff", aligne="droite")
            y += 28
        else:
            doc.texte(x0 + 10, y + 11, libelle, 9, couleur=DOUX)
            doc.texte(L_PAGE - M - 8, y + 11, argent(v, dev, dec), 9, couleur=ENCRE, aligne="droite")
            y += 16
    if dv["acompte_pct"]:
        doc.texte(L_PAGE - M - 8, y + 6, f"Acompte à la signature ({dv['acompte_pct']:g} %) : {argent(dv['acompte'], dev, dec)}",
                  9, gras=True, couleur=ENCRE, aligne="droite")
        y += 18
    # conditions, notes, signature
    y += 8
    for titre, texte in (("Notes", dv["notes"]), ("Conditions", dv["conditions"])):
        if not texte:
            continue
        doc.texte(M, y, titre.upper(), 7.5, gras=True, couleur=PALE)
        y += 11
        for l in _couper(texte, L_PAGE - 2 * M, 8.5):
            if y > bas_page:
                y = entete(False)
            doc.texte(M, y, l, 8.5, couleur=DOUX)
            y += 11
        y += 6
    if y + 46 > H_PAGE - 34:
        y = entete(False)
    y += 10
    doc.trait(M, y + 20, M + 220, y + 20, PALE)
    doc.texte(M, y + 32, "Bon pour accord — signature du client et date", 8, couleur=PALE)
    # pieds de page
    for i, flux in enumerate(pages, 1):
        doc.flux = flux
        doc.texte(L_PAGE / 2, H_PAGE - 18, f"Devis {dv['numero']} · page {i} / {len(pages)}", 7.5, couleur=PALE, aligne="centre")
    return doc.octets()
