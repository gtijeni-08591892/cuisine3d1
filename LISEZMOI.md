# Logiciel cuisine — moteur de calcul + interface (version 0.2)

## Lancer le logiciel
Double-cliquer sur **« Lancer le logiciel.bat »** (dans le dossier « projet log kitchen »).
Une fenêtre noire s'ouvre (la laisser ouverte) et le logiciel s'affiche dans le navigateur.
Fermer la fenêtre noire pour arrêter le logiciel.

Les projets enregistrés et les fichiers exportés vont dans le dossier « projets ».

## Interface (version 1)

### Règles d'interface (à respecter pour tout nouvel écran)

1. **Les actions principales sont visibles** : Nouveau, Ouvrir, Enregistrer, Annuler / Rétablir, Exporter, Fichier CNC ; dans l'inspecteur : Tourner, Dupliquer, Supprimer ; Imprimer / Télécharger le PDF dans chaque vue.
2. **Icône + texte** : chaque action a une icône devant son texte. Mettre `data-ic="nom"` sur le bouton (liste des icônes dans `interface/icones.js`) : l'icône est ajoutée toute seule, même pour les boutons créés plus tard.
3. **Les actions secondaires vont dans un menu « Plus ▾ »** : en-tête (retirer le chant des cotes de coupe, tarifs du devis, outil de coupe), vue (milieux des murs, ouvrir les portes), inspecteur (déplacer à gauche / à droite, enregistrer comme modèle).
4. **Une couleur par type d'action** : vert = créer / ajouter / dupliquer (`act-creer`) ; bleu = enregistrer / exporter / imprimer / télécharger / valider (`act-sortie`, bleu plein = `principal`, l'action principale de la vue) ; rouge = supprimer (`danger`) ; gris = navigation et affichage.
5. **Dimensions en millimètres** partout : champs « (mm) », menus (« 762 × 914 mm », « Four 600 mm », pouces seulement entre parenthèses), formats de sol, arbre du projet, liste de coupe « Long. (mm) », barre d'état ; plans 2D : « Toutes les cotes sont en millimètres (mm) ».

6. **Polices** : l'interface (boutons, menus, champs, listes, onglets) est en **Inter** ; l'écriture et le style (titres, noms d'éléments, textes d'aide, messages, dessins du Plan 2D, étiquettes 3D) sont en **Manrope**, ainsi que tous les PDF (plans de coupe, devis, rapport : police intégrée, `moteur_cuisine/polices`). Fichiers locaux dans `interface/lib/fonts` (marche sans Internet), licence libre SIL OFL (OFL-Inter.txt, OFL-Manrope.txt). Variables CSS : `--police-ui` et `--police-texte`.

Ces règles sont vérifiées par `tests/test_interface.py`.
- Pièce : mur droit ou en L
- Ajout et modification des caissons par menus, déplacement, duplication
- Vue 3D (rotation à la souris, vues 3D / Face / Dessus), clic sur un caisson pour le modifier
- Contrôles, liste de coupe, accessoires et besoins matière mis à jour en direct
- Export pour l'atelier (bloqué tant qu'il reste une erreur), enregistrement et ouverture de projets
- Choix de l'outil de coupe à la création du projet : scie à panneaux (épaisseur du disque) ou CNC
  (diamètre de la fraise, pièces imbriquées librement)
- Plans de coupe (bouton « Plans de coupe ») : optimisation adaptée à l'outil choisi,
  trait de scie réglable, sens du fil respecté, chutes affichées, survol et clic sur les pièces,
  impression, PDF des plans (bouton « Télécharger le PDF » et dans l'export), export « plans_de_coupe.csv »

- Relevé des mesures (bouton « Relevé », ouvert tout seul à la création d'un projet) : forme de la pièce, longueur de
  chaque mur, hauteur sous plafond, fenêtres, portes, arrivées d'eau, évacuations, prises, gaz, radiateurs, obstacles,
  chacun avec une case « Vérifié » ; liste « Demande du client » à cocher (points modifiables) ; notes du chantier ;
  compteur de ce qui est vérifié ; contrôles (élément qui dépasse du mur, mesure manquante). « Appliquer à la conception »
  règle la forme et les murs et crée ou met à jour les fenêtres et les portes (sans doublon si on applique de nouveau).
  « Imprimer la fiche » : fiche de relevé à emporter sur place. Le relevé est enregistré dans le projet (« releve »).
  Les repères du relevé (eau, évacuation, électricité, gaz, radiateur, obstacle) s'affichent sur les murs en 3D,
  en Plan 2D et en élévation ; un caisson qui passe devant un radiateur ou un obstacle est signalé dans les contrôles,
  et il sert de butée pour les distances et l'aimant.
- Rapport de production (bouton « Rapport de production ») : période de 1 à 12 mois, aperçu à l'écran
  et PDF avec graphiques : caissons produits par mois et par type, panneaux consommés, matière utilisée,
  chutes réutilisables et perte (en m² et en %), par matériau, chants posés, liste des projets.
  Un projet compte le jour de son export pour l'atelier (journal : projets/_journal/journal_production.json) ;
  s'il est exporté de nouveau, seule la date du dernier export compte.
- Rapports automatiques : au lancement du logiciel, le rapport de chaque mois terminé
  (rapport_mensuel_AAAA-MM.pdf) et le rapport annuel de chaque année terminée (rapport_annuel_AAAA.pdf)
  sont créés dans projets/rapports s'ils n'existent pas encore. Le nom de l'atelier saisi dans l'onglet
  est repris sur ces rapports.
- Distances d'un caisson haut : quand un caisson haut est sélectionné (ou vient d'être ajouté), ses distances
  libres à gauche, à droite (fenêtre, porte, caisson voisin, colonne, bout du mur) et dessous (plan de travail)
  sont cotées en bleu dans la vue et écrites dans l'inspecteur.
- Décaler un caisson haut : taper la distance voulue à gauche ou à droite dans l'inspecteur (Entrée), ou glisser
  le caisson dans la vue (pas de 10 mm, aimanté à 50 mm près contre une fenêtre, une porte, un caisson ou le mur).
  Le caisson haut suivant reste à sa place. S'il passe devant une fenêtre ou une porte, la cote devient rouge.
  « Recoller à gauche » remet le caisson contre le précédent. L'espace est enregistré dans le projet (« ecart »).
- Thème « Atelier » : murs bleu acier, sol quadrillé, meubles blancs au trait, repères orange, accent bleu profond.
- Chiffres des mesures agrandis (3D, Plan 2D, élévations, plans de coupe, inspecteur), en gras avec un liseré blanc.
- Bibliothèque de caissons (bouton « Bibliothèque » de la barre de gauche, ou carte « Mes modèles » de la bibliothèque du bas) : environ 30 modèles standard (bas, évier, tiroirs,
  hauts, relevants, colonnes) calculés d'après les règles de l'atelier, et « Mes caissons » : les modèles personnalisés.
  Pour créer un modèle : régler un caisson dans la cuisine, puis « Enregistrer comme modèle » dans l'inspecteur.
  Les modèles personnalisés sont communs à tous les projets (projets/_bibliotheque/modeles.json).
- Forme de la cuisine (panneau « Pièce ») : un mur, en L (A + B), en U (A + B à gauche + C à droite) ou deux murs
  face à face (A + D, avec la distance entre les deux). Option « Îlot central » (cuisine en U, 3 murs) : longueur, position depuis la gauche
  et distance depuis le mur A ; centré à l'activation, à 1 200 mm des caissons du mur A ; le logiciel avertit si un passage (murs A, B ou C)
  fait moins de 1 200 mm (règle de l'atelier, constante PASSAGE_ILOT dans interface/app.js). Pas de caisson haut ni
  d'ouverture sur l'îlot. Plan de travail de l'îlot : 250 mm de débord côté salle (à confirmer).
  Plan 2D : élévations de chaque mur et de l'îlot ; en U, face à face ou avec îlot, les cotes passent derrière les murs.
- (Ancien ruban, remplacé par la barre de gauche) un seul groupe « Ajouter » avec la Bibliothèque et trois listes : « Caissons ▾ » (bas, tiroirs,
  haut, colonne), « Équipements ▾ » (caisson d'évier, cuisinière / four, réfrigérateur, lave-vaisselle, hotte)
  et « Ouvertures ▾ » (fenêtre, porte).
- Modèles d'électroménager (choisis dans « Équipements ▾ » ou dans l'inspecteur, champ « Modèle ») ; chaque modèle
  donne des dimensions courantes, toujours modifiables ensuite selon la fiche de l'appareil :
  réfrigérateur standard (congélateur en haut, 762), deux portes (congélateur en bas, 914), côte à côte / américain
  (914), compact une porte (610) ; cuisinière 30 po (762), 36 po 6 feux (914), compacte 24 po (610) ;
  lave-vaisselle standard 24 po, intégré (façade assortie), compact 18 po (457) ; hotte à cheminée 30 po, 36 po,
  à visière vitrée. Le modèle apparaît dans la liste d'achats (api.MODELES_EQUIPEMENT).
- Couleurs de façade (api.TEINTES_FACADE) : 9 unies (blanc mat, blanc lustré, beige lin, gris perle, taupe,
  vert sauge, bleu marine, gris anthracite, noir mat) et 10 effets bois (chêne naturel, blanchi, fumé, érable,
  frêne gris, pin noueux, merisier, teck, noyer, wengé). Une couleur pour toute la cuisine (panneau Pièce) et,
  au besoin, une autre pour un caisson précis (inspecteur, « Comme l'ensemble » pour revenir).
  Chaque couleur devient son propre matériau (FAC18-NOYER…) : panneaux séparés dans les plans de coupe, la
  matière, les fichiers CNC et le rapport de production ; chant de façade donné par couleur (onglet Matière).
  Effet bois = veiné (pièces jamais tournées) ; unies = rotation permise. Rendu 3D : veines dessinées,
  fil vertical sur les portes, horizontal sur les tiroirs et les façades relevantes. Le lave-vaisselle
  « intégré » prend la couleur des façades. Projet.choisir_facade(repere, materiau) dans le moteur.
- Murs réels : chaque mur a une épaisseur (panneau Pièce, 150 mm par défaut, prise vers l'extérieur ; angles
  pleins) et une hauteur = hauteur sous plafond du relevé (2 500 sinon). Les fenêtres et les portes percent
  le mur (embrasures visibles). Dessus des murs foncé comme une coupe d'architecte.
  « Pièce fermée (murs de liaison) » : les murs opposés sont reliés par des murs de décor (sans caisson) pour
  former une vraie pièce rectangulaire : largeur = mur A (ou D si plus long), profondeur = « Profondeur de la
  pièce » (ou « Entre A et D »), au moins la longueur des murs B et C. En 3D, un mur vu de l'extérieur est arasé
  à 120 mm pour voir dans la pièce. En plan 2D, les murs sont dessinés avec leur épaisseur et la profondeur
  de la pièce est cotée. Avec un îlot, le passage jusqu'au mur d'en face est contrôlé (1 200 mm).
  app.js : cotesPiece(), dimensionsPiece(), construireMur3D(), couperMurs().
- Outil de coupe et calcul : scie à panneaux (épaisseur du disque, coupes guillotine) ou CNC (diamètre de la
  fraise, imbrication libre), en mm avec une décimale. Réglable au démarrage du projet, par le bouton outil du
  ruban, dans « Plans de coupe » et dans l'onglet Matière. Tout le calcul suit ce choix : api.calculer lance
  maintenant l'optimisation réelle → nombre exact de panneaux (onglet Matière et barre d'état), % utilisé,
  chute m², matière enlevée par l'outil (trait m², approximation : longueur + largeur de chaque pièce × trait),
  et aussi les plans de coupe, le PDF, les fichiers CNC et le rapport de production.
- Annuler / Rétablir : boutons ↶ ↷ en haut, Ctrl+Z et Ctrl+Y (ou Ctrl+Maj+Z). 50 étapes gardées ; les
  changements rapprochés (frappe dans un champ, glisser) comptent pour une seule étape (photos du projet
  prises 0,6 s après la dernière modification). Le message et l'infobulle disent ce qui est annulé
  (« suppression de B2 », « déplacement de H1 »…). Tout est annulable : caissons, ouvertures, pièce, murs,
  couleurs, outil, relevé. L'historique repart à zéro à l'ouverture ou à la création d'un projet.
- Touche Suppr (ou Retour arrière) : supprime le caisson ou l'ouverture sélectionné, sauf quand on écrit
  dans un champ. Ctrl+Z le fait revenir.
- Déplacer à la souris (3D et Plan 2D) :
  · sans touche : on glisse le caisson sur le sol et il se range contre le mur le plus proche (A, B, C, D ou
    îlot), dans la file de ce mur, avec ses cotes ;
  · avec Maj enfoncée : pose libre n'importe où sur le sol entre les murs (pas de 10 mm, aimant 60 mm contre
    les murs et contre les côtés des autres caissons libres, il ne traverse pas les murs). R tourne de 90°
    (Maj+R dans l'autre sens). Inspecteur : « Mur » → « Posé librement au sol », distances aux murs
    modifiables (gauche, fond A, droite, en face) et rotation (façade vers l'avant, la droite, le mur A, la gauche).
  · un caisson libre glissé sans Maj revient contre un mur.
  Contrôles : un caisson libre qui sort de la pièce ou qui chevauche un autre élément à la même hauteur est
  signalé. Plan de travail des caissons libres compté à part (« Posés librement ») ; pièces et quincaillerie
  inchangées. Données : c.libre = { x, z, rot } (centre de l'emprise au sol, rotation en degrés).
- Devis client (onglet « Devis », moteur_cuisine/devis.py) : prix fixe par caisson.
  Prix = prix du type pour la largeur de référence + (largeur − référence) / 100 × prix par 100 mm
  (minimum 30 % du prix de base), + options : tiroir au-delà des tiroirs compris, façade relevante, caisson
  d'évier, effet bois (+ %). Plan de travail au mètre linéaire (par mur, caissons libres à part),
  électroménager (0 = fourni par le client), pose par caisson, livraison, remise %, taxes, acompte %.
  Tous les prix unitaires sont des paramètres modifiables (bouton « Tarifs… », fichier
  projets/_reglages/tarifs.json, vérifiés : nombres positifs, taux 0–50 %) avec l'en-tête de l'entreprise,
  les taxes (raccourcis Québec TPS+TVQ, Ontario TVH, TPS seule, aucune), la validité et les conditions.
  Dans un projet (etat.devis, enregistré et annulable) : n°, date, remise, notes, prix forcé par ligne
  (↺ pour revenir au tarif), lignes libres. PDF Lettre portrait avec totaux, acompte et signature
  (DocumentPDF accepte maintenant une taille de page). API : GET/POST /api/tarifs, POST /api/devis,
  POST /api/devis_pdf. Tests : tests/test_devis.py.
- Poteaux dans le mur (menu « Murs ▾ » : fenêtre, porte, poteau) : position depuis le coin, largeur, saillie
  (ce qui dépasse du mur dans la pièce), hauteur (hauteur des murs par défaut). Rangés avec les ouvertures
  (etat.ouvertures, type « poteau », repère P1…), glissables le long du mur. 3D : bloc couleur mur ;
  plan : partie du mur hachurée qui avance ; élévation : hachuré. Les caissons ne s'adaptent PAS tout seuls
  (choix de l'atelier) : un caisson qui touche le poteau est signalé, l'utilisateur règle lui-même
  largeur, position ou « Décollé du mur ».
- « Décollé du mur (mm) » (c.recul) pour tout caisson contre un mur : le caisson avance dans la pièce
  (devant un poteau, une conduite…) ; le plan de travail va quand même jusqu'au mur ; si le recul atteint la
  saillie du poteau, il n'y a plus de conflit.
- Pièce dessinée (forme « Dessinée : murs et angles libres », etat.forme = "libre") : etat.murs_libres =
  [{ id, L, angle }] dans l'ordre du dessin (sens des aiguilles d'une montre vu en plan), jusqu'à 8 murs (A…H).
  angle = angle intérieur avec le mur précédent, mesuré dans la pièce (90 droit, 135 pan coupé, 270 coin
  rentrant : niche, décrochement). Le mur A est l'ancre : il part de (0, 0) vers la droite.
  Saisie : tableau dans le panneau Pièce (+ mur au début / à la fin, ×) ; à la souris : points d'angle à
  glisser dans le Plan 2D (pas de 10 mm, aimant à 45° sauf avec Alt ; le début de A est fixe, la fin de A
  glisse à l'horizontale). Pièce fermée : mur de liaison automatique de la fin du dernier mur au début du
  premier. Murs épais avec angles pleins (prolongement = épaisseur × tan(virage / 2)). Les caissons, fenêtres,
  portes, poteaux vont sur n'importe quel mur dessiné ; un mur commence derrière les caissons qui occupent
  la fin du mur précédent (profondeur × tan(virage / 2)). Plan 2D : murs, caissons et cotes en biais ;
  élévation par mur. Passage d'une forme toute faite à « Dessinée » : mêmes murs, mêmes places (les murs
  B et D changent de sens, leurs éléments sont retournés). app.js : geometrieLibre(), mursDepuisSommets(),
  deplacerSommet(), cotesPiece() ; api.murs_actifs() lit les murs dessinés.
- Qualité de l'image 3D (bouton « Qualité » au-dessus de l'angle de vue, gardé d'une séance à l'autre) :
  Normale (définition de l'écran, sans ombres), Haute par défaut (image calculée au moins en double
  définition, ombres douces 2048), Maximale (triple définition, ombres 4096 ; peut ralentir un vieil ordinateur).
  Les meubles portent ombre, les murs et le sol la reçoivent (les murs ne cachent pas le soleil). Veines du
  bois en double définition avec filtrage anisotrope (nettes vues de biais).
- Plans de travail (api.PLANS_TRAVAIL) : quartz, granit, marbre (30 mm), céramique grand format (12 mm),
  stratifié et bois massif (38 mm), particules mélaminé (36 mm), inox et béton ciré (40 mm), avec 50 couleurs
  et nuances (noms génériques à remplacer par la gamme du fournisseur). Chaque couleur : nom, fond, motif du
  rendu 3D (uni, veine, granit, paillettes, béton, bois, inox) et couleur des veines ou grains ; chaque type :
  fini (poli, satiné, mat, métal). Choix par une palette d'aperçus (panneau Pièce) ; le motif garde sa taille
  réelle (1 m) quelle que soit la largeur du caisson. Prix au mètre par type dans Devis → Tarifs.
  Épaisseur : 30, 36 ou 40 mm pour tous les matériaux (api.EPAISSEURS_PLAN, etat.epaisseur_plan ; liste
  « Épaisseur » à côté du matériau). Par défaut : 30 (quartz, granit, marbre, céramique), 36 (stratifié, bois,
  particules), 40 (inox, béton). Elle règle la hauteur du plan en 3D et la liste d'achats.
- Devises du devis (devis.DEVISES, choix dans Devis → Tarifs) : dollar canadien ($), dinar algérien (DA),
  dinar tunisien (DT, 3 décimales : millimes), euro (€). Montants arrondis à la plus petite unité de la devise.
  Raccourcis de taxes en plus : Algérie TVA 19 %, Tunisie TVA 19 %, France TVA 20 % (taux 2026, à vérifier).
  Anciens tarifs avec « $ » lus comme dollar canadien.
- Ambiance et finitions (panneau Pièce, enregistré avec le projet) : sol (carrelage gris ou blanc 60 × 60,
  parquet à chevrons, parquet chêne, béton ciré), crédence (aucune, métro blanc ou vert sauge, carreaux à
  motifs, même matière que le plan de travail, verre laqué blanc) posée derrière les caissons bas entre le plan
  de travail et les hauts (ou 600 mm), interrompue aux fenêtres et portes ; poignées (barre inox, barre noire,
  bouton, sans poignée) ; peinture des murs. Motifs dessinés à leur taille réelle. Fenêtres avec ciel, lumière
  du jour légèrement chaude, plaque de cuisson à zones, four avec cadre et vitre, robinet col de cygne.
- Plan 2D : le dessus des caissons bas montre la matière du plan de travail ; lettre de chaque mur dans son
  épaisseur ; repères en orange sur fond blanc. Élévations : chaîne cumulée en bas (position de chaque caisson
  depuis le début du mur), chaîne des niveaux à gauche (sol, plan de travail, dessous et haut des hauts,
  plafond = hauteur du relevé), arrivées du relevé cotées en rouge depuis le coin et depuis le sol.
- Façades fines en 3D : plus de gros contour noir autour des caissons (contour très léger ; en couleur seulement
  si le caisson est choisi, en erreur ou en avertissement) ; les chants avant de la caisse sont foncés, donc
  les joints de 3 mm entre les façades se voient comme un trait fin, comme sur une vraie cuisine.
- Bouton « Fichier CNC » : télécharge le ZIP (un DXF par panneau) ET en garde une copie dans le dossier du
  projet (projets/<nom>/fichiers_cnc.zip et DXF extraits dans projets/<nom>/cnc) ; le message dit où sont les
  fichiers et combien de DXF. Erreurs expliquées (projet bloqué → onglet Contrôles ; logiciel arrêté →
  relancer « Lancer le logiciel »). Le serveur renvoie maintenant un message clair pour toute erreur imprévue
  (au lieu de couper la connexion).
- Disposition de l'écran (interface/disposition.js) : voir « Disposition de l'écran (maquette) » plus bas ;
  panneaux réglables à la souris (séparateurs entre la vue et les panneaux ; double-clic = taille
  normale), boutons ‹ › sur les bords de la vue pour cacher ou montrer la barre d'outils de gauche et le panneau de droite,
  bouton ▾ pour réduire le panneau du bas à ses onglets, bouton « Agrandir » (Vue) pour cacher tous les
  panneaux (Échap pour revenir). Tailles et choix gardés d'une séance à l'autre sur cet ordinateur.
- Jamais de caisson qui dépasse le mur (caissons contre un mur) : tout ajout, glisser, changement de largeur,
  de mur ou de distance qui ferait dépasser un mur est refusé (essayerSansDepasser : on essaie, on revient en
  arrière si un mur déborde). En glissant sur son mur, le caisson s'arrête au bout du mur. S'il ne tient pas
  (ajout, Bibliothèque, Dupliquer, choix du mur, largeur tapée, caisson lâché sur un mur plein), une fenêtre
  « Pas assez de place » affiche la plus grande largeur possible à cet endroit et propose de la mettre (on peut
  taper plus petit, 100 mm au moins). Un mur qui déborde quand même (mur raccourci) est une ERREUR : export et
  CNC bloqués. Fenêtres, portes et poteaux restent dans la longueur du mur.
- Glisser plus fluide : un seul calcul par image affichée ; le caisson garde l'écart entre la souris et son
  milieu (il ne saute plus) ; il reste sur son mur près d'un coin (pas de va-et-vient) ; les autres caissons ne
  bougent pas quand on en retire ou en glisse un entre eux (on prend sur l'espace libre) ; lâché dans un grand
  espace libre ou au bout de la file, il se pose à l'endroit visé.
  La hotte se place dans le rang des hauts, centrée sur la cuisinière du même mur ; sa hauteur règle la distance
  au plan de travail (650 à 750 mm conseillés) ; elle se décale comme un caisson haut.
- Déplacer à la souris : tous les caissons et électroménagers glissent librement le long de leur mur (3D et Plan 2D),
  par pas de 10 mm, aimantés à 50 mm près contre un voisin, une fenêtre ou le bout du mur ; en passant par-dessus
  un voisin, l'ordre change. L'élément suivant reste en place. Les distances libres s'affichent en direct et se
  tapent aussi dans l'inspecteur (« Distances libres »).

Cœur du logiciel : à partir des dimensions d'un caisson et des règles de l'atelier,
il calcule toutes les pièces, les chants, les accessoires, et vérifie qu'il n'y a pas d'erreur
avant d'envoyer quoi que ce soit à l'atelier.

## Ce qu'il fait déjà
- 4 types de caissons : bas (traverses), haut (suspendu), colonne, bas à tiroirs
- 3 types de tiroirs, avec la marque au choix (cotes des catalogues des fabricants) :
  - coulisses latérales à billes
  - sous-montées : Blum TANDEM/MOVENTO ou Grass Dynapro
  - métalliques : Blum TANDEMBOX antaro (M, K, C, D), Blum METABOX (N, M),
    Grass Vionaro (hauteur du dos à renseigner dans regles.py avant usage)
- Assemblage des caisses de tiroir en bois au choix : tourillons + vis, vis, tourillons collés
- Pièces avec dimensions, matériau, chants et sens du fil
- Liste de coupe regroupée (pièces identiques additionnées) → CSV pour Excel ou un logiciel d'optimisation
- Liste d'accessoires : charnières (selon la hauteur de porte), coulisses (longueur choisie selon la profondeur),
  pieds, taquets, poignées, attaches de suspension
- Contrôles : pièce plus grande que le panneau, coulisse impossible, tiroirs trop bas, porte trop large,
  tablette trop longue…
- **L'export est bloqué tant qu'il reste une ERREUR** : un calcul faux n'arrive jamais à la scie.

## Ce qu'il ne fait pas encore
Export CNC (perçages, DXF), dessins techniques, stock, caissons de coin.

## Disposition de l'écran (maquette)
- Barre du haut : projet et client, Annuler / Rétablir, Nouveau, Ouvrir, Enregistrer, outil de coupe, Fichier CNC,
  Exporter, Plus ▾. Sur un écran étroit (moins de 1 500 px), l'outil de coupe passe dans Plus ▾ → Outil de coupe.
- Barre latérale gauche (outils de conception) : Bibliothèque, Caissons ▾, Équipements ▾, Murs ▾ ; puis Cotes,
  Plus ▾ (milieux des murs, ouvrir les portes) et Agrandir. Les listes s'ouvrent à droite de la barre.
- Centre : au-dessus de la vue, les vues (3D, Face, Dessus) et les modes (Relevé, Plan 2D, 3D, Plans de coupe,
  Devis, Rapport) ; la vue 3D occupe le reste.
- Panneau de droite à onglets : Propriétés (dimensions du caisson sélectionné, calcul, distances libres),
  Pièce (forme, murs, plan de travail, couleur de l'ensemble, ambiance) et Projet (liste des caissons par mur).
  Choisir un élément ramène sur Propriétés.
- Bibliothèque du bas, en vignettes : Meubles (caissons, équipements, murs et obstacles, Mes modèles : un clic
  ajoute), Façades (couleur du caisson sélectionné, ou de tout l'ensemble si rien n'est sélectionné), Poignées
  (tout l'ensemble), Matériaux (plans de travail par matière, revêtement de sol, peinture des murs). Les onglets
  Contrôles, Liste de coupe, Accessoires et Matière suivent.
- Tests : tests/test_interface.py (TestDispositionMaquette) vérifie la place de chaque zone.

## Apparence : thème « Ardoise » (fin et élégant)
- Icônes Iconoir (licence MIT, gratuites, usage commercial permis, aucune mention à afficher) : grille de 24 px,
  trait fin de 1,5 px. Copiées dans interface/icones.js (rien à télécharger, marche sans Internet) ; licence
  dans interface/lib/icones/LICENSE-Iconoir.txt. Les quelques icônes sans équivalent (mur…) gardent le tracé maison.
- Couleurs Radix Colors (licence MIT) : gris ardoise (slate) pour les fonds et filets, accent indigo #3e63dd pour
  la sélection, les cotes et le bouton principal ; vert = créer, bleu = enregistrer / sortir, rouge = supprimer.
  Licence dans interface/lib/icones/LICENSE-Radix-Colors.txt.
- Barres blanches séparées par des filets d'un pixel, onglet actif souligné d'un trait fin, fond 3D gris très clair.
  Tout le thème est le dernier bloc de style.css (« Thème Ardoise ») : facile à changer ou à retirer.

## Zone 3D (refaite)
- Conception : les outils flottent sur la 3D, qui prend toute la zone.
  - En haut à gauche : vues 3D, Face, Dessus, « Tout voir » (recadre la cuisine) et « Plein écran ».
  - En haut à droite : cube de navigation (clic sur DESSUS, FACE ou 3D = cette vue) ; sous lui, la légende réduite.
  - En bas : Cotes, Axes, Ouvrir (portes et tiroirs), Qualité, Angle de vue, Image (PNG de la 3D).
  - Au-dessus du caisson choisi : mini-barre Tourner, Copier, Supprimer.
  - La barre du haut ne garde que les modes (Relevé, Plan 2D, 3D, Plans de coupe, Devis, Rapport).
- Plein écran = présentation client : seulement la cuisine sur fond studio clair ; en haut, les vues,
  « Affichage ▾ » (qualité, angle, axes, légende) et « Quitter le plein écran » (ou Échap) ; en bas, Cotes,
  Ouvrir les portes et « Image pour le client » (image sans sélection, enregistrée dans Téléchargements).

## Copier des caissons à la souris
- Ctrl + glisser un caisson (bas, haut, colonne, angle, équipement), en 3D ou en Plan 2D : une copie part avec la
  souris et l'original reste en place (curseur « copie »). On la lâche contre un mur, ou au sol.
- La copie est refusée si elle fait déborder un mur (message) ; les appareils encastrés du caisson (four,
  plaque…) sont copiés avec lui. Ctrl+Z annule.
- Au clavier : Ctrl+C sur le caisson choisi, puis Ctrl+V (collé juste à côté, comme « Dupliquer »).
- Dupliquer un caisson posé librement au sol le pose maintenant à côté de l'original (avant : rien ne se passait).

## Plan 2D : caissons hauts, mur de travail, conception de zéro
- Dessin d'architecte : feuille blanche, aucun remplissage de couleur, seulement des traits noirs et les cotes
  (vue de dessus et élévations). Murs hachurés, plan de travail au trait, repères en noir. Restent en couleur :
  la sélection (bleu) et les erreurs (rouge) ; les avertissements sont dans Contrôles.
- Bas et hauts sur le même plan, toujours ensemble, tous au trait : les hauts par-dessus les bas, chacun avec
  sa ligne de cotes « Bas » et « Hauts ».
- Mur de travail (liste en haut du Plan 2D) : son axe (milieu) est toujours affiché en bleu, avec le décalage
  des caissons bas et hauts par rapport à l'axe. Il suit le caisson ou le mur choisi, le mur où l'on ajoute,
  et l'élévation ouverte (Mur A, Mur B…). Les autres milieux restent dans « Plus ▾ → Milieux ».
- Nouveau projet → « De zéro dans le Plan 2D » : la pièce est vide et le crayon des murs est prêt.
  Clique le premier angle, tape la longueur au clavier (mm), une flèche ← → ↑ ↓ pour la direction (sinon la
  souris, aimantée à 45°), puis Entrée ; Retour arrière corrige la longueur (ou retire le dernier angle).
  Clique le premier point (ou reviens dessus au clavier) pour fermer la pièce ; Entrée seule ou double-clic
  pour finir. L'outil « Caisson » pose ensuite les caissons contre les murs (angles compris).
- Données : etat.a_dessiner (pièce encore vide, effacé dès que les murs sont dessinés ou qu'on ajoute un caisson).

## Caissons d'angle (bas et haut)
- Caissons ▾ → « Caissons d'angle » (ou Bibliothèque → Angles, ou la bibliothèque du bas → Angles) :
  - **Angle en L** (bas 900 × 900, haut 600 × 600) : deux ailes de même profondeur qui se rejoignent dans le
    coin ; « Aile le long du mur » et « Aile le long du mur voisin » se règlent séparément. Deux portes pliantes
    (celle du coin est articulée sur l'autre). Dessous, dessus et tablettes découpés en L : une encoche
    « coin droite-avant » dans la liste de coupe, contour réel dans les DXF de la CNC et le PDF des plans.
    Le plan de travail suit le L (devis : longueur de l'aile ajoutée).
  - **Coin aveugle** (bas 1 100 mm, porte 450 + fileur 75 ; haut 800 mm, porte 400 + fileur 50) : caisson droit
    qui entre dans le coin derrière les caissons du mur voisin. Pièces : porte, fileur (façade), panneau aveugle
    caché (matière du caisson). Contrôle : la partie cachée doit être au moins aussi large que la profondeur
    des caissons voisins, sinon la porte bute.
- Un caisson d'angle se pose au début du mur (coin avec le mur précédent) ; « Coin » dans ses réglages le passe
  à la fin du mur (coin suivant). Le mur voisin commence automatiquement après lui (l'aile du L, ou la profondeur
  du coin aveugle). Si c'est le mur voisin qui a le caisson d'angle, c'est ce mur-ci qui commence après lui.
  Ailleurs qu'au bout d'un mur : avertissement.
- Quincaillerie : charnières 110° + charnières de porte pliante (L), pieds 6 (bas), 2 paires d'attaches (haut L),
  vis du fileur (aveugle). Tarifs du devis : 4 nouvelles lignes réglables (Devis → Tarifs).
- Moteur : moteur_cuisine/caissons.py (CaissonAngleBas/Haut, CaissonAveugleBas/Haut) ; tests : tests/test_angles.py.

## Supprimer un mur
- Clic sur un mur (vue 3D ou Plan 2D, vue Plan) : il passe en bleu et ses réglages s'affichent à droite
  (longueur, rôle, caissons et ouvertures contre lui).
- « Supprimer le mur » (bouton rouge), ou touche Suppr ou Retour arrière : le côté reste ouvert, la pièce garde
  sa forme et ses mesures. Les caissons posés contre ce mur restent à leur place, posés librement au sol ;
  les fenêtres, portes et obstacles de ce mur sont enlevés. Un mur de liaison (pièce fermée) se supprime aussi.
- Le mur A, référence de la cuisine, ne se supprime pas (on change sa longueur ou la forme).
- Pour revenir : Ctrl+Z, ou onglet Pièce → « Murs supprimés » → Remettre. Changer la forme de la cuisine remet
  tous les murs. Données : etat.murs_retires (liste des côtés supprimés), enregistrée avec le projet.

## Utilisation
Il faut Python 3.10 ou plus récent (python.org). Aucune autre installation.

```
cd moteur
python exemple.py                          # crée sorties/liste_de_coupe.csv et sorties/accessoires.csv
python -m unittest discover -s tests -v    # lance tous les tests
```

## Adapter à l'atelier
Toutes les règles (épaisseurs, jeux, retraits, formats de panneaux, longueurs de coulisses)
sont dans `moteur_cuisine/regles.py`. Les valeurs actuelles sont des valeurs de départ à valider
(voir le cahier des charges, section 5). Après chaque changement de règle, relancer les tests.

## Organisation
- `regles.py` — matériaux et règles de construction
- `pieces.py` — pièce, chants, accessoire, message de contrôle
- `caissons.py` — les types de caissons, leurs pièces, accessoires et contrôles
- `projet.py` — une cuisine complète : listes consolidées et besoins matière
- `export.py` — fichiers CSV et rapport
- `rapport_production.py` — journal de production, totaux d'une période, PDF du rapport, rapports automatiques
- `bibliotheque.py` — modèles de caissons standard et personnalisés
- `api.py` — pont entre l'interface et le moteur
- `serveur.py` — serveur local (seulement sur cet ordinateur)
- `interface/` — la page du logiciel (Three.js pour la 3D, inclus, fonctionne sans internet)
- `tests/` — les tests automatiques

## Caissons hauts

- Le haut des caissons hauts est toujours aligné sur le haut des colonnes (pieds + 2040 mm), même sans colonne.
- Ouverture au choix : battante (portes) ou relevante, avec vérins à gaz ou Blum AVENTOS HK top, HK-XS, HF, HS, HL.
  Le logiciel avertit si la taille sort de la plage du système et donne le poids estimé de la façade pour choisir la force.
- Pieds de 150 mm ; 600 mm entre le dessus des caissons bas (sans plan de travail) et le dessous des hauts.
  Avec bas 720 et hauts 720 : 150 + 720 + 600 + 720 = 2190 = haut des colonnes.

## Plan de travail

- Marbre 30 mm ou panneau de particules mélaminé 36 mm, avec choix de couleur (panneau « Pièce »).
- La longueur par mur est ajoutée aux « Équipements à prévoir » (à mesurer sur place).

## Vue 3D : souris

- Glisser un caisson ou un électroménager pour changer sa place (aussi d'un mur à l'autre en L) ; glisser une fenêtre ou une porte pour la déplacer.
- Fenêtre ou porte sélectionnée : cotes en direct jusqu'au début et au bout du mur (et allège d'une fenêtre), aussi
  pendant le glisser (aimant à 50 mm contre le coin, le bout du mur ou un caisson) ; modifiables dans « Position sur le mur ».
- Glisser dans le vide pour tourner la vue ; clic pour sélectionner.
- Double-clic sur une porte, un tiroir ou une façade relevante : seule cette façade s'ouvre ou se ferme.
  Double-clic sur le côté ou le dessus du caisson : toutes ses façades. Bouton « Ouvrir » : tout ouvrir.
- Bouton « Cotes » : largeurs de chaque caisson, longueur des murs, fenêtres et portes, et la chaîne des hauteurs 150 / 720 / 600 / 720.

## Plan 2D et élévations

- Bouton « Plan 2D » (groupe Affichage) : vue de dessus cotée, et élévations du mur A et du mur B.
- On peut concevoir en 2D : ajouter avec la barre de gauche ou la bibliothèque du bas, sélectionner, glisser les caissons et les ouvertures ; puis passer en « 3D ».
- Molette : zoom ; glisser le fond : se déplacer ; « Ajuster » ou double-clic dans le vide : tout voir.
- « Imprimer » : plan + élévations, une page chacun (choisir « Enregistrer en PDF » pour un PDF).
- En 3D, le réglage « Angle de vue » (30° à 100°) élargit le champ de vision.

### Électroménager encastré et posé

- Menu **Équipements ▾ › Encastrés dans un caisson · posés sur le plan** : four encastrable (60, 45 combiné, vapeur 45, 30 po, 90 cm), micro-ondes (encastré 38 / 45, à poser), plaque de cuisson (induction 60 / 80, gaz 75 / 90, domino 30), machine à café 45, tiroir chauffant 14 / 29, réfrigérateur intégrable (178, 122, sous plan), cave à vin sous plan (60, 30 : comme un lave-vaisselle).
- **Encastrer** : sélectionne le caisson (colonne, caisson bas ou haut) puis ajoute l'appareil ; sans sélection, le logiciel prend une colonne libre (ou un caisson bas). Le **modèle est adapté à la largeur du caisson** (le plus large qui rentre : colonne 900 → four 90 cm) tant qu'on n'a pas choisi un modèle à la main.
- Le caisson reçoit une **niche** : façades seulement autour (porte du bas, porte du haut ; bandeau fixe si moins de 250 mm), **tablettes fixes** sous et sur la niche (une seule entre deux appareils empilés), **joues de niche** si le caisson est plus large que la niche, **façade d'appareil intégré** pour le réfrigérateur intégrable ; tablettes réglables retirées s'il ne reste pas de place. Tout est dans la liste de coupe, les plans de coupe et le CNC.
- Hauteur : **Bas de la niche** dans l'inspecteur (par défaut : four à ~90 cm du sol dans une colonne, en haut d'un caisson bas, en bas d'un caisson haut ; un deuxième appareil s'empile au-dessus, le tiroir chauffant se met sous le four).
- **Poser** : plaque ou micro-ondes à poser sur un caisson bas (sur le plan de travail) ; « Décalage depuis le milieu du caisson ». Pour une plaque : la **découpe du plan de travail** (ex. 560 × 490) est dans les contrôles. La hotte ajoutée se centre au-dessus de la plaque.
- Changer de caisson : liste « Encastré dans / Posé sur », ou glisser l'appareil sur un autre caisson en 3D. Supprimer / dupliquer un caisson : ses appareils suivent.
- **Copier les réglages** : sur un appareil, « Copier ces réglages vers… » un autre appareil du même type, ou tous.
- Code : api.py (EQUIPEMENTS / MODELES_EQUIPEMENT : place, niche_l, niche_h, decoupe), caissons.py (niches, zones_facade, nb_tablettes_fixes, _pieces_niches), app.js (APP_HEBERGE, placeAppareil, nicheAppareil, nicheParDefaut, adapterModele, placeHeberge, construireAppareil3D, ajouterCopieReglages), plan2d.js (élévation et plan) ; tests/test_appareils.py.

### Milieu des murs (symétrie)

- Bouton **Milieux** (barre Vue, actif par défaut) : le milieu de chaque mur est marqué en orange (trait d'axe), en 3D (ligne du sol au plafond + « Milieu » + trait au sol), sur le Plan 2D (« Milieu 1 800 ») et sur chaque élévation. S'imprime avec les plans.
- À côté : **« Bas : centré »** en vert, ou **« Bas : décalé de 35 mm → »** en orange (et la même chose pour les hauts) : le milieu de la file de caissons comparé au milieu du mur.
- **Aimant** : en glissant un caisson le long du mur, son milieu (ou un de ses côtés) se colle sur le milieu du mur à 50 mm près ; une fenêtre aussi se centre toute seule.
- **Inspecteur** (caisson contre un mur, fenêtre, porte, poteau…) : « Milieu du mur A : 1 800 mm du coin », **Décalage** modifiable (0 = centré, + vers la droite), boutons **« Centrer B2 sur le mur »** et **« Centrer toute la file basse / haute »** (les caissons gardent leurs écarts entre eux, la file entière se place au milieu).
- Code (app.js) : construireMilieux, decalageFile, centrerFile, ajouterSymetrie ; plan2d.js : dessinerMilieux, milieuElevation.

### Caissons au milieu de la cuisine

- On glisse un caisson (bas, tiroirs, colonne, électroménager) où on veut, en 3D comme en Plan 2D : emmené loin des murs (au-delà de sa profondeur + 350 mm), il devient « posé librement au sol » tout seul ; ramené tout près d'un mur (moins de la moitié de sa profondeur + 150 mm), il s'y recolle dans la file. Seuils différents : pas de va-et-vient.
- Maj enfoncée : il reste libre même près d'un mur.
- Bouton **↻ Tourner** dans l'inspecteur. **Clic droit** sur un caisson (3D ou Plan 2D, sans bouger la souris ; marche aussi au pavé tactile et Ctrl+clic sur Mac) : il tourne de 90° (Maj + clic droit : dans l'autre sens ; R au clavier aussi). Contre un mur, il est d'abord posé au sol à sa place. Clic droit glissé en 3D : déplace la vue comme avant.
- **Distances toujours affichées** (bleu, en 3D et en Plan 2D) pour le caisson choisi ou glissé : jusqu'au caisson voisin de chaque côté (gauche, droite, derrière, devant), sinon jusqu'au mur. Les mêmes distances se tapent dans l'inspecteur (« Au caisson B2 : 320 mm »).
- Quand un caisson quitte sa file pour aller au sol, les autres caissons du mur restent à leur place.
- Code : tournerCaisson, voisinsLibre, distancesLibre / distancesLibreMurs (app.js) ; dessinerDistances, clic droit (plan2d.js). Les caissons hauts et la hotte restent aux murs.
- Code : auSol(el, p) (app.js), distanceMur(e) (plan2d.js).

### Revêtement de sol

- Panneau Pièce › Ambiance et finitions : **Revêtement de sol** (Carrelage, Mosaïque, Béton ciré, Parquet), **Teinte du sol** (vignettes), **Format** (taille des carreaux ou largeur des lames) et **Pose** (droite, perpendiculaire, en diagonale ; pas pour le béton).
- Teintes : carrelage gris clair, blanc, pierre anthracite, travertin beige ; mosaïque gris anthracite ; béton gris naturel, gris clair, bleu nuit ; parquet chêne clair, chêne miel, chevrons chêne.
- Visible en 3D (à l'échelle réelle) et sur le Plan 2D (imprimé avec le plan). Enregistré avec le projet (etat.sol, sol_format, sol_pose).
- Ajouter une teinte : mettre une image qui se répète sans raccord dans interface/textures, puis une ligne dans SOLS (app.js) avec type, nom, image, taille (mm couverts par l'image) et formats.

Code (app.js) : TYPES_SOL, SOLS, POSES_SOL, facteurSol, tailleSol, angleSol, imageSol, appliquerSol (coordonnées de texture en mm : format et pose sans déformation), remplirSol ; plan2d.js : motif « motif-sol ».

### Poteau, poutre, coffrage : caissons entaillés automatiquement

- Menu « Murs ▾ » : **Poteau dans le mur** (du sol au plafond), **Poutre au plafond** (retombée sous le plafond), **Coffrage au sol** (tuyaux, chauffage). Chacun : position, longueur le long du mur, saillie (dépasse du mur de…), hauteur ou retombée.
- Un caisson fabriqué (bas, tiroirs, haut, colonne) posé devant est **entaillé à la forme exacte de l'obstacle** : côtés, dessous, dessus, traverses, tablettes et fond. Les côtés deviennent « Côté gauche » / « Côté droit ». Une pièce coupée sur toute sa largeur devient plus courte (« raccourcie », « moins large ») ou en deux parties.
- **N'importe où, même au milieu du caisson** : « Placement en hauteur » = « À une hauteur précise » puis « Bas depuis le sol ». Dans l'élévation du mur (Plan 2D), on glisse l'obstacle vers le haut ou le bas (il est dessiné par-dessus les caissons, hachuré rouge) ; « Du sol » se tape aussi dans « Position sur le mur ». Au milieu d'un caisson, le fond reçoit une découpe intérieure (CNC ou scie sauteuse) et les tablettes à cette hauteur une encoche à l'arrière.
- Tablettes : à leur hauteur de départ (réparties), seules celles qui sont dans la hauteur de l'obstacle sont entaillées.
- Tiroirs : les coulisses sont choisies plus courtes pour passer devant l'obstacle.
- « Décollé du mur » ≥ saillie : le caisson passe devant, sans encoche. Obstacle plus profond que le caisson : ERREUR (export bloqué). L'électroménager n'est pas entaillé : avertissement.
- Où trouver les cotes : liste de coupe (✂, croquis + texte de chaque encoche E1, E2…), contrôles (« entaillé pour… »), PDF des plans de coupe (page « Pièces entaillées — formes et cotes » + encoches hachurées sur les panneaux), DXF CNC (contour réel de la pièce sur le calque DECOUPE, découpes intérieures comprises), CSV (colonne « Encoches »).

Code : interface app.js (OBST, boiteObstacle, caisseVerticale, obstaclesCaisson → envoyé au moteur dans donneesProjet, croquisPiece) ;
moteur moteur_cuisine/encoches.py (Obstacle, Encoche, entailler, entailler_caisson, profondeur_prise, contours), Piece.encoches, api.obstacles_de,
cnc_dxf (polyligne + contours), pdf_plans (_croquis_piece, polygone, ligne), export CSV ; tests/test_encoches.py.

### Fenêtres, portes et poteaux : d'un mur à l'autre

- On les glisse librement d'un mur à l'autre, en 3D comme en Plan 2D ; pièce fermée, les murs de liaison (ceux sans caisson) en reçoivent aussi.
- En 3D : on vise le mur vu de face ; si la souris passe sur le sol, l'ouverture va au mur le plus proche. Elle reste toujours dans la longueur du mur ; un mur plus court que l'ouverture est refusé (message).
- En Plan 2D : la souris peut être dans l'épaisseur du mur ; en changeant de mur, l'ouverture se centre sous la souris. Ses cotes s'affichent aussi sur les murs de liaison.
- Inspecteur : la liste « Mur » propose tous ces murs (« · liaison » pour un mur de liaison).
- En 3D, une ouverture d'un mur arasé (côté caméra) est cachée avec lui, sauf si elle est sélectionnée.

Code (app.js) : mursOuv(), estLiaison(m), geomMur(m) pour un mur de liaison, murDe(c) pour une ouverture, cibleOuverture(e, el), pointSurMur(e, ouv), murProcheDuSol(pt, el, liste), ouv3D + couperMurs ; plan2d.js : leLong(e, ouv), cotes des ouvertures sur les murs de liaison.

### Dessiner sur le Plan 2D (barre d'outils sous les vues, vue « Plan » seulement)

- **Choisir** : outil normal. Clic sur une annotation : elle est choisie (halo violet), on la glisse ; **Suppr** l'efface ; double-clic sur un texte ou un objet : changer son texte.
- **Cote** : clique-glisse d'un point à l'autre ; aimant à 80 mm sur les angles des murs et des caissons, pas de 10 mm (Alt : sans aimant).
- **Texte** : clic à l'endroit voulu, puis taper le texte.
- **Flèche** : clique-glisse du départ vers la pointe.
- **Objet** : clique-glisse un rectangle ; sorte au choix (zone, table, meuble existant, passage, obstacle hachuré). Ses dimensions s'affichent dedans.
- **Murs** (au crayon) : clic à chaque angle (aimant 45°, Alt : angle libre) ; clic sur le premier point = pièce fermée ; double-clic ou Entrée = finir (pièce ouverte) ; Échap = annuler. La pièce devient « Dessinée » : le mur le plus horizontal du haut devient A, le tracé est remis dans le bon sens, les annotations et les caissons libres suivent. Longueurs et angles se corrigent ensuite dans le panneau Pièce.
- **Caisson** : choisir le type (bas, tiroirs, haut, colonne, évier) puis cliquer contre un mur : le caisson se pose au plus près du clic, sans jamais dépasser le mur (s'il n'y a pas la place, la fenêtre de largeur s'ouvre). Maj + clic : posé librement au sol.
- Échap revient à « Choisir ». Les annotations sont enregistrées avec le projet (etat.annotations), s'annulent (Ctrl+Z) et s'impriment avec le plan.

Code : plan2d.js (outil, brouillon, annotChoisie, dessinerAnnotations, pointAimante, pointMurCrayon, changerOutil, finirMurs) ;
app.js (mursDessines(points, ferme), poserCaissonPlan(type, cible, point), ajouter(type, modele, { mur, libre }), api.changer).

## Fichier de coupe CNC

- Bouton « Fichier CNC » (barre du haut) ou « Fichier CNC (DXF) » (vue Plans de coupe).
- Télécharge un ZIP : un dossier par matériau, un DXF par panneau, `pieces_cnc.csv` et `LISEZMOI_CNC.txt`.
- DXF R12 en millimètres, origine en bas à gauche. Calques : PANNEAU (brut), ROGNAGE (zone utile),
  DECOUPE (contours des pièces, sans compensation de fraise : à régler dans le logiciel FAO), ETIQUETTES (à ne pas usiner).
- « Exporter » met aussi `fichiers_cnc.zip` et le dossier `cnc` dans le dossier du projet.
- Bloqué tant qu'il reste une erreur dans le projet.
- Perçages dans les DXF : calques `PERCAGE_D<diamètre>_P<profondeur>` ou `PERCAGE_D7_TRAVERSANT` (cercles),
  et `INFO_CHANT_...` pour les perçages dans le chant (à faire à la perceuse, pas à la CNC).
  Le nombre de trous par calque est dans `LISEZMOI_CNC.txt`.
