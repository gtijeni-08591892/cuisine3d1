"""Lance le logiciel : petit serveur local + ouverture du navigateur.

Double-cliquer sur « Lancer le logiciel.bat » (Windows) ou :  python serveur.py
Le serveur n'est accessible que depuis cet ordinateur (127.0.0.1).
Aucune installation en plus de Python n'est nécessaire.
"""
import json
import mimetypes
import sys
import threading
import webbrowser
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse, parse_qs

import api
from moteur_cuisine import ExportBloque

RACINE = Path(__file__).resolve().parent
PAGE = RACINE / "interface"
PROJETS = RACINE.parent / "projets"
mimetypes.add_type("text/javascript", ".js")


class Gestionnaire(BaseHTTPRequestHandler):
    def log_message(self, *args):  # pas de bruit dans la fenêtre
        pass

    def _repondre(self, code, corps, type_contenu="application/json; charset=utf-8", entetes=None):
        if not isinstance(corps, bytes):
            corps = json.dumps(corps, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", type_contenu)
        for k, v in (entetes or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(corps)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(corps)

    def _lire_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 5_000_000:
            raise ValueError("requête trop grosse")
        return json.loads(self.rfile.read(n).decode("utf-8") or "{}")

    def do_GET(self):
        url = urlparse(self.path)
        try:
            if url.path == "/api/options":
                return self._repondre(200, api.options())
            if url.path == "/api/projets":
                return self._repondre(200, api.lister(PROJETS))
            if url.path == "/api/tarifs":
                return self._repondre(200, api.tarifs(PROJETS))
            if url.path == "/api/bibliotheque":
                return self._repondre(200, api.bibliotheque(PROJETS))
            if url.path == "/api/rapports":
                return self._repondre(200, api.lister_rapports(PROJETS))
            if url.path == "/api/rapport_fichier":
                nom = parse_qs(url.query).get("nom", [""])[0]
                return self._repondre(200, api.lire_rapport(nom, PROJETS), "application/pdf")
            if url.path == "/api/projet":
                nom = parse_qs(url.query).get("nom", [""])[0]
                return self._repondre(200, api.charger(nom, PROJETS))
        except ValueError as e:
            return self._repondre(400, {"erreur": str(e)})
        # fichiers de la page
        chemin = (PAGE / (url.path.lstrip("/") or "index.html")).resolve()
        if PAGE not in chemin.parents or not chemin.is_file():
            return self._repondre(404, {"erreur": "introuvable"})
        type_contenu = mimetypes.guess_type(chemin.name)[0] or "application/octet-stream"
        self._repondre(200, chemin.read_bytes(), type_contenu)

    def do_POST(self):
        url = urlparse(self.path)
        try:
            data = self._lire_json()
            if url.path == "/api/calcul":
                return self._repondre(200, api.calculer(data))
            if url.path == "/api/devis":
                return self._repondre(200, api.devis(data, PROJETS))
            if url.path == "/api/devis_pdf":
                return self._repondre(200, api.devis_pdf(data, PROJETS), "application/pdf")
            if url.path == "/api/tarifs":
                return self._repondre(200, api.enregistrer_tarifs(data, PROJETS))
            if url.path == "/api/optimiser":
                return self._repondre(200, api.plans_de_coupe(data))
            if url.path == "/api/plans_pdf":
                return self._repondre(200, api.pdf_plans_de_coupe(data), "application/pdf")
            if url.path == "/api/modele":
                return self._repondre(200, api.enregistrer_modele(data, PROJETS))
            if url.path == "/api/modele_supprimer":
                return self._repondre(200, api.supprimer_modele(data, PROJETS))
            if url.path == "/api/rapport":
                return self._repondre(200, api.rapport_production(data, PROJETS))
            if url.path == "/api/rapport_pdf":
                return self._repondre(200, api.pdf_rapport_production(data, PROJETS), "application/pdf")
            if url.path == "/api/cnc":
                octets = api.zip_cnc_projet(data)
                infos = {}
                try:                       # une copie dans le dossier du projet, en plus du téléchargement
                    dossier_cnc, nb = api.enregistrer_cnc(data, octets, PROJETS)
                    from urllib.parse import quote
                    infos = {"X-Dossier-CNC": quote(str(dossier_cnc)), "X-Nb-DXF": str(nb)}
                except OSError:
                    pass
                return self._repondre(200, octets, "application/zip", infos)
            if url.path == "/api/sauver":
                return self._repondre(200, api.sauver(data, PROJETS))
            if url.path == "/api/exporter":
                return self._repondre(200, api.exporter(data, PROJETS))
            return self._repondre(404, {"erreur": "introuvable"})
        except ExportBloque as e:
            return self._repondre(409, {"erreur": str(e)})
        except (ValueError, TypeError, json.JSONDecodeError) as e:
            return self._repondre(400, {"erreur": str(e)})
        except Exception as e:             # erreur imprévue : un message clair plutôt qu'une connexion coupée
            import traceback
            traceback.print_exc()
            return self._repondre(500, {"erreur": f"erreur interne ({type(e).__name__} : {e}). "
                                                  "Note ce message et envoie-le pour correction."})


def demarrer(port=8765, ouvrir=True):
    for p in range(port, port + 20):
        try:
            serveur = ThreadingHTTPServer(("127.0.0.1", p), Gestionnaire)
            break
        except OSError:
            continue
    else:
        sys.exit("Aucun port libre trouvé.")
    adresse = f"http://127.0.0.1:{serveur.server_port}/"
    print(f"Logiciel cuisine lancé : {adresse}")
    try:
        crees = api.rapports_automatiques(PROJETS)
        if crees:
            print("Rapports de production créés dans projets/rapports : " + ", ".join(crees))
    except Exception as e:          # un rapport raté ne doit jamais empêcher de travailler
        print(f"Rapports automatiques non créés : {e}")
    print("Laisser cette fenêtre ouverte. La fermer pour arrêter le logiciel.")
    if ouvrir:
        threading.Timer(0.8, lambda: webbrowser.open(adresse)).start()
    return serveur


if __name__ == "__main__":
    s = demarrer()
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        pass
