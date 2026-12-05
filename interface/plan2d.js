// Plan 2D (vue de dessus) et élévations des murs, avec cotes détaillées.
// On peut y concevoir la cuisine : sélectionner, glisser les caissons et les ouvertures,
// puis passer en 3D. Tout est en millimètres (1 unité SVG = 1 mm).

const NS = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString('fr-CA', { maximumFractionDigits: 0 });
let EP_MUR = 150;          // épaisseur des murs : donnée par le projet à chaque dessin
// Dessin d'architecte : aucun remplissage de couleur, seulement des traits (noirs) et des cotes.
// Seule la sélection reste en bleu (on voit ce qu'on a choisi) ; les murs sont hachurés.
const NOIR = '#1c2024';
const COULEURS = {
  caisson: 'transparent', haut: 'transparent', equipement: 'transparent', colonne: 'transparent',
  trait: NOIR, cote: NOIR, sel: '#3e63dd', err: '#c53030', avert: '#b7791f', mur: NOIR,
  murPlan: '#60646c', repere: NOIR, sol: 'transparent', grille: 'transparent', facade: 'transparent', traitFacade: NOIR,
};
const MUR_HACHURE = 'url(#hachure-mur)';
const EQUIP = new Set(['four', 'frigo', 'lave_vaisselle', 'cave_vin']);
const OUV = new Set(['fenetre', 'porte', 'poteau', 'poutre', 'coffrage']);
const OBST = new Set(['poteau', 'poutre', 'coffrage']);
const SOUS_PLAN = new Set(['bas', 'tiroirs', 'lave_vaisselle', 'cave_vin', 'angle_bas', 'aveugle_bas']);

let api = null;          // fonctions fournies par app.js
let visible = false;
let vue = 'plan';        // 'plan' | 'A' | 'B'
let cadre = null;        // viewBox courant [x, y, l, h]
let cadreAuto = true;
let glisser = null;
// ---- dessin sur le plan : outils, tracé en cours, annotation choisie
let outil = 'selection';
const calque = 'tous';    // plan : bas et hauts toujours ensemble (hauts en plein, bleu clair, par-dessus les bas)
let saisie = '';          // longueur tapée au clavier pendant le tracé des murs (mm)
const BLEU_HAUT = NOIR;          // hauts : mêmes traits que les bas
// opacité d'un rang selon le calque choisi
const opaciteRang = (rang) => (calque === 'tous' || (calque === 'bas') === (rang === 'bas') ? 1 : 0.16);
let brouillon = null;     // { type, points: [[x, y]...], courant: [x, y] }
let annotChoisie = null;
const AIDES = {
  selection: 'Glisser : déplacer · Ctrl + glisser : copier · molette : zoom · clic sur une annotation puis Suppr pour l\'effacer',
  cote: 'Clique-glisse d\'un point à l\'autre (aimant sur les angles et les caissons)',
  texte: 'Clique à l\'endroit du texte',
  fleche: 'Clique-glisse du départ vers la pointe',
  zone: 'Clique-glisse un rectangle (table, meuble existant, passage…)',
  mur: 'Clique chaque angle, ou tape la longueur (mm) puis Entrée · clic sur le 1er point : pièce fermée · Entrée (sans longueur) ou double-clic : finir · Échap : annuler · Alt : angle libre',
  caisson: 'Clique contre un mur pour y poser le caisson · Maj + clic : posé librement au sol',
};
const NOMS_ZONES = { zone: 'Zone', table: 'Table', meuble: 'Meuble existant', circulation: 'Passage', obstacle: 'Obstacle' };
const STYLE_ZONES = {
  zone: { fill: 'rgba(37, 99, 235, 0.08)', stroke: '#2563eb', dash: '30 18' },
  table: { fill: '#e7cfa8', stroke: '#8a6a45', dash: 'none' },
  meuble: { fill: '#d9dde3', stroke: '#5b6472', dash: 'none' },
  circulation: { fill: 'rgba(22, 163, 74, 0.10)', stroke: '#16a34a', dash: '24 14' },
  obstacle: { fill: 'url(#hachure)', stroke: '#c8372d', dash: 'none' },
};
const VIOLET = '#6d28d9';
const nouvelIdAnnot = () => `n${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

function el(nom, attrs = {}, parent = null) {
  const e = document.createElementNS(NS, nom);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function texte(parent, x, y, t, taille = 70, attrs = {}) {
  const e = el('text', { x, y, 'font-size': taille, 'text-anchor': 'middle', 'dominant-baseline': 'middle',
                         'font-family': 'Manrope, sans-serif', ...attrs }, parent);
  e.textContent = t;
  return e;
}

// ---------------------------------------------------------------- cotes
// Chiffres des cotes : gros, en gras, avec un liseré blanc pour rester lisibles sur les traits et les meubles
// (1 unité = 1 mm : 85 mm de haut ≈ 18 px à l'écran sur une cuisine entière, plus gros quand on zoome).
const tailleCote = (longueur) => Math.min(130, Math.max(85, longueur / 3.2));
const haloCote = (taille) => ({ fill: COULEURS.cote, 'font-weight': 700, stroke: '#ffffff', 'stroke-width': taille * 0.2,
                                'paint-order': 'stroke', 'stroke-linejoin': 'round' });
// cote horizontale entre x0 et x1 à la hauteur y ; le texte est au-dessus (sens = -1) ou dessous (+1)
function coteH(g, x0, x1, y, sens = -1, t = null) {
  if (x1 - x0 < 1) return;
  const c = el('g', { stroke: COULEURS.cote, 'stroke-width': 4, fill: 'none' }, g);
  el('line', { x1: x0, y1: y, x2: x1, y2: y }, c);
  for (const x of [x0, x1]) {
    el('line', { x1: x, y1: y - 40, x2: x, y2: y + 40 }, c);
    el('line', { x1: x - 25, y1: y + 25, x2: x + 25, y2: y - 25, 'stroke-width': 7 }, c);
  }
  const taille = tailleCote(x1 - x0);
  texte(g, (x0 + x1) / 2, y + sens * (taille * 0.62 + 30), t ?? fmt(x1 - x0), taille, haloCote(taille));
}

function coteV(g, x, y0, y1, sens = -1, t = null) {
  if (Math.abs(y1 - y0) < 1) return;
  const [a, b] = y0 < y1 ? [y0, y1] : [y1, y0];
  const c = el('g', { stroke: COULEURS.cote, 'stroke-width': 4, fill: 'none' }, g);
  el('line', { x1: x, y1: a, x2: x, y2: b }, c);
  for (const y of [a, b]) {
    el('line', { x1: x - 40, y1: y, x2: x + 40, y2: y }, c);
    el('line', { x1: x - 25, y1: y + 25, x2: x + 25, y2: y - 25, 'stroke-width': 7 }, c);
  }
  const taille = tailleCote(b - a), dx = sens * (taille * 0.62 + 30);
  texte(g, x + dx, (a + b) / 2, t ?? fmt(b - a), taille,
        { ...haloCote(taille), transform: `rotate(-90 ${x + dx} ${(a + b) / 2})` });
}

// ---------------------------------------------------------------- outils communs
function contour(ctx, c) {
  if (c.id === ctx.selection) return { stroke: COULEURS.sel, 'stroke-width': 14 };
  const n = ctx.niveau(c.repere);
  if (n === 'ERREUR') return { stroke: COULEURS.err, 'stroke-width': 10 };
  // avertissement : rien en couleur (dessin au trait) ; il reste listé dans Contrôles
  return { stroke: COULEURS.trait, 'stroke-width': 5 };
}

// Murs : la géométrie vient d'app.js (origine O, direction u le long du mur, normale n vers la pièce)
let GEO = null;
const murDe = (ctx, x) => ctx.murDe(x);
const murs = (ctx) => ctx.murs;
const longueur = (ctx, m) => ctx.geom(m).L;
const nomMur = (m) => (m === 'I' ? 'Îlot' : `Mur ${m}`);
// sens de rotation inverse (mur B, mur D, îlot) : les arcs et les élévations sont retournés
const inverse = (m) => { const { u, n } = GEO(m); return u[0] * n[1] - u[1] * n[0] < 0; };
const remplissage = (c) => EQUIP.has(c.type) ? COULEURS.equipement : c.type === 'colonne' ? COULEURS.colonne : COULEURS.caisson;

// point du plan à « a » le long du mur m et à « p » de sa face (vers la pièce)
function pointMur(m, a, p) {
  const { O, u, n } = GEO(m);
  return [O[0] + u[0] * a + n[0] * p, O[1] + u[1] * a + n[1] * p];
}
// aile d'un caisson d'angle en L, le long du mur voisin : début « a » le long du mur, longueur L2 depuis le mur
function aile(c, pl, d) {
  const L2 = Math.max(d + 100, +c.largeur2 || +c.largeur || 0);
  return { a: pl.coin === 'fin' ? pl.x + pl.w - d : pl.x, L2 };
}
// rectangle « posé contre le mur » : le long de a à a+w, profondeur p0..p1 depuis le mur
// (polygone : marche aussi pour un mur en biais)
function rectMur(m, a, w, p0, p1) {
  const pts = [pointMur(m, a, p0), pointMur(m, a + w, p0), pointMur(m, a + w, p1), pointMur(m, a, p1)];
  return { points: pts.map((q) => q.map((v) => Math.round(v * 10) / 10).join(',')).join(' ') };
}
// cote le long du mur (de a0 à a1, à p de la face) et cote en profondeur (à a, de p0 à p1)
// cote en biais (mur dessiné) : on dessine une cote horizontale dans un repère tourné ; le texte reste lisible
function coteOblique(g, p0, p1, cote) {
  let [a, b] = [p0, p1];
  let th = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
  if (th > 90 || th <= -90) { [a, b] = [b, a]; th = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; }
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const t = th * Math.PI / 180, yLocal = [-Math.sin(t), Math.cos(t)];
  const sensLocal = (yLocal[0] * cote.cote[0] + yLocal[1] * cote.cote[1]) >= 0 ? 1 : -1;
  const gg = el('g', { transform: `translate(${a[0]} ${a[1]}) rotate(${th})` }, g);
  coteH(gg, 0, L, 0, sensLocal, cote.t);
}
const droit = (v) => Math.abs(v) < 1e-6;
function coteLe(g, m, a0, a1, p, sens, t = null) {
  const { u, n } = GEO(m);
  const [x0, y0] = pointMur(m, a0, p), [x1, y1] = pointMur(m, a1, p);
  if (droit(u[1])) coteH(g, Math.min(x0, x1), Math.max(x0, x1), y0, sens * (n[1] || 1), t);
  else if (droit(u[0])) coteV(g, x0, Math.min(y0, y1), Math.max(y0, y1), sens * (n[0] || 1), t);
  else coteOblique(g, [x0, y0], [x1, y1], { cote: [n[0] * sens, n[1] * sens], t });
}
function cotePerp(g, m, a, p0, p1) {
  const { u } = GEO(m);
  const [x0, y0] = pointMur(m, a, p0), [x1, y1] = pointMur(m, a, p1);
  if (droit(u[1])) coteV(g, x0, Math.min(y0, y1), Math.max(y0, y1), 1);
  else if (droit(u[0])) coteH(g, Math.min(x0, x1), Math.max(x0, x1), y0, 1);
  else coteOblique(g, [x0, y0], [x1, y1], { cote: [u[0], u[1]], t: null });
}

// ---------------------------------------------------------------- plan (vue de dessus)
function dessinerPlan(svg, ctx) {
  const { etat, implant } = ctx;
  const [px0, pz0, px1, pz1] = ctx.cadre;
  const fond = el('g', {}, svg);
  const corps = el('g', {}, svg);
  const cotes = el('g', {}, svg);

  // sol quadrillé (carreaux de 300 mm), puis murs pleins bleu acier
  el('rect', { x: px0, y: pz0, width: px1 - px0, height: Math.max(pz1 - pz0, 2400), fill: 'transparent' }, fond);
  // murs de la pièce (murs de conception et murs de liaison), épais vers l'extérieur, angles pleins
  for (const c of ctx.cotesPiece || []) {
    const pt = (a, p) => [c.O[0] + c.u[0] * a + c.n[0] * p, c.O[1] + c.u[1] * a + c.n[1] * p];
    const [d0, d1] = c.deb || [EP_MUR, EP_MUR];
    const pts = [pt(-d0, -EP_MUR), pt(c.L + d1, -EP_MUR), pt(c.L, 0), pt(0, 0)];
    const idMur = c.reel || c.id, choisi = vue === 'plan' && idMur === ctx.murChoisi;     // mur cliqué : en bleu
    el('polygon', { points: pts.map((q) => q.join(',')).join(' '), fill: MUR_HACHURE,
                    stroke: choisi ? COULEURS.sel : NOIR, 'stroke-width': choisi ? 14 : 6, 'data-mur': idMur, class: 'mur2d' }, fond);
  }
  // lettre de chaque mur, en blanc dans l'épaisseur du mur
  for (const c of ctx.cotesPiece || []) {
    if (!c.reel || c.L < 400) continue;
    const [lx, ly] = [c.O[0] + c.u[0] * c.L / 2 - c.n[0] * EP_MUR / 2, c.O[1] + c.u[1] * c.L / 2 - c.n[1] * EP_MUR / 2];
    texte(fond, lx, ly, c.reel, Math.max(60, Math.min(EP_MUR * 0.9, 130)), { fill: NOIR, 'font-weight': 800, stroke: '#fff', 'stroke-width': 18, 'paint-order': 'stroke', 'pointer-events': 'none' });
  }
  if (ctx.aDessiner) {                       // conception de zéro : pas encore de murs
    const cx = (px0 + px1) / 2, cy = (pz0 + Math.max(pz1, pz0 + 2400)) / 2;
    if (!brouillon) {
      texte(cotes, cx, cy - 120, 'Dessine les murs de la pièce', 150, { fill: COULEURS.sel, 'font-weight': 700, 'pointer-events': 'none' });
      texte(cotes, cx, cy + 60, 'Clique le premier angle, puis tape la longueur (mm), une flèche pour la direction et Entrée — ou clique l\'angle suivant', 80, { fill: '#52606d', 'pointer-events': 'none' });
      texte(cotes, cx, cy + 180, 'Clique le premier point pour fermer la pièce · Entrée ou double-clic pour finir', 80, { fill: '#52606d', 'pointer-events': 'none' });
    }
  }
  // pièce dessinée : sol de la pièce et points d'angle à glisser
  if (ctx.libre && !ctx.aDessiner) {
    const V = ctx.libre.sommets;
    V.forEach((q, k) => {
      const fixe = k === ctx.libre.iA;            // début du mur A : point fixe (origine)
      el('circle', { cx: q[0], cy: q[1], r: 70, class: fixe ? 'sommet fixe' : 'sommet', 'data-sommet': fixe ? '' : k,
                     fill: fixe ? '#9aa5b1' : '#ffffff', stroke: COULEURS.sel, 'stroke-width': 14 }, cotes);
    });
  }
  // pièce fermée : profondeur de la pièce, cotée à droite à l'extérieur
  const liaison = (ctx.cotesPiece || []).some((c) => !c.reel);
  if (liaison) {
    const C = ctx.cotesPiece.find((c) => c.id === 'C');
    // inutile si le mur C (de conception) fait déjà toute la profondeur : sa cote le dit
    if (C && !(C.reel && Math.abs(C.utile - C.L) < 1)) coteV(cotes, C.O[0] + EP_MUR + 1150, 0, C.L, 1, `Pièce : ${fmt(C.L)}`);
  }

  // ouvertures dans les murs
  for (const o of etat.ouvertures || []) {
    const m = murDe(ctx, o), a = +o.position || 0, w = +o.largeur || 0;
    const g = el('g', { 'data-id': o.id, class: 'el2d' }, corps);
    if (o.type === 'poteau') {                      // poteau : fait partie du mur, dépasse dans la pièce
      const s = +o.saillie || 0, sel = o.id === ctx.selection;
      el('polygon', { ...rectMur(m, a, w, -EP_MUR, s), fill: MUR_HACHURE, stroke: sel ? COULEURS.sel : NOIR,
                   'stroke-width': sel ? 12 : 5, 'data-id': o.id }, g);
      if (s > 0) el('polygon', { ...rectMur(m, a, w, 0, s), fill: 'url(#hachure)', stroke: 'none', 'pointer-events': 'none' }, g);
      const [tx, ty] = pointMur(m, a + w / 2, s + 80);
      texte(g, tx, ty, o.repere, 60, { fill: COULEURS.trait, 'font-weight': 700, 'pointer-events': 'none' });
      continue;
    }
    if (o.type === 'poutre' || o.type === 'coffrage') {   // poutre (en haut : pointillés) ou coffrage (au sol : hachuré)
      const s = Math.max(20, +o.saillie || 0), sel = o.id === ctx.selection;
      el('polygon', { ...rectMur(m, a, w, 0, s), fill: o.type === 'poutre' ? 'rgba(60, 90, 130, 0.07)' : 'url(#hachure)',
                   stroke: sel ? COULEURS.sel : COULEURS.murPlan, 'stroke-width': sel ? 12 : 7,
                   'stroke-dasharray': o.type === 'poutre' ? '40 24' : 'none', 'data-id': o.id }, g);
      const [tx, ty] = pointMur(m, a + w / 2, s / 2);
      texte(g, tx, ty, `${o.repere} · ${o.type === 'poutre' ? 'poutre' : 'coffrage'}`, 55, { fill: COULEURS.trait, 'font-weight': 700, 'pointer-events': 'none' });
      continue;
    }
    el('polygon', { ...rectMur(m, a, w, -EP_MUR, 0), fill: '#fff', stroke: 'none' }, g);
    const sty = { stroke: o.id === ctx.selection ? COULEURS.sel : COULEURS.trait, 'stroke-width': o.id === ctx.selection ? 12 : 5, fill: 'none' };
    if (o.type === 'fenetre') {
      for (const p of [-EP_MUR, -EP_MUR / 2, 0]) {
        const [x1, y1] = pointMur(m, a, p), [x2, y2] = pointMur(m, a + w, p);
        el('line', { x1, y1, x2, y2, ...sty, 'stroke-width': p === -EP_MUR / 2 ? 3 : sty['stroke-width'] }, g);
      }
      if (o.ouverture === 'francaise') {          // battants dessinés vers l'intérieur
        const n = w >= 750 ? 2 : 1, lv = w / n;
        for (let i = 0; i < n; i++) {
          const charn = i === 0 ? a : a + w, sensA = i === 0 ? 1 : -1;
          const [hx, hy] = pointMur(m, charn, 0), [ex, ey] = pointMur(m, charn, lv), [bx, by] = pointMur(m, charn + sensA * lv, 0);
          el('line', { x1: hx, y1: hy, x2: ex, y2: ey, ...sty, 'stroke-width': 3, 'stroke-dasharray': '20 14' }, g);
          el('path', { d: `M ${ex} ${ey} A ${lv} ${lv} 0 0 ${inverse(m) === (i === 0) ? 1 : 0} ${bx} ${by}`, ...sty, 'stroke-width': 3, 'stroke-dasharray': '20 14' }, g);
        }
      } else {
        const [x1, y1] = pointMur(m, a + w * 0.15, -EP_MUR * 0.25), [x2, y2] = pointMur(m, a + w * 0.45, -EP_MUR * 0.25);
        el('line', { x1, y1, x2, y2, ...sty, 'stroke-width': 3, 'marker-end': 'url(#fleche)' }, g);
      }
    } else {                                        // porte
      if (o.ouverture === 'coulissante') {
        el('polygon', { ...rectMur(m, a, w * 0.55, -EP_MUR * 0.7, -EP_MUR * 0.45), ...sty, fill: '#fff' }, g);
        el('polygon', { ...rectMur(m, a + w * 0.45, w * 0.55, -EP_MUR * 0.45, -EP_MUR * 0.2), ...sty, fill: '#fff' }, g);
      } else {
        const [hx, hy] = pointMur(m, a, 0), [ex, ey] = pointMur(m, a, w), [bx, by] = pointMur(m, a + w, 0);
        el('line', { x1: hx, y1: hy, x2: ex, y2: ey, ...sty }, g);
        el('path', { d: `M ${ex} ${ey} A ${w} ${w} 0 0 ${inverse(m) ? 1 : 0} ${bx} ${by}`, ...sty, 'stroke-width': 3, 'stroke-dasharray': '20 14' }, g);
      }
    }
    // zone de prise pour le glisser
    el('polygon', { ...rectMur(m, a, w, -EP_MUR, 0), fill: 'transparent', 'data-id': o.id }, g);
    const [tx, ty] = pointMur(m, a + w / 2, -EP_MUR - 70);
    texte(g, tx, ty, o.repere, 55, { fill: COULEURS.trait, 'font-weight': 700 });
  }

  // caissons : d'abord le rang bas, puis les hauts en plein (bleu clair) par-dessus
  const elems = etat.caissons.filter((c) => implant.places[c.id]);
  const prof = (c) => +c.profondeur || 0;
  for (const rang of ['bas', 'haut']) {
    for (const c of elems.filter((x) => implant.places[x.id].rang === rang)) {
      const pl = implant.places[c.id], m = pl.mur, d = prof(c), r = pl.recul || 0;   // r : décollé du mur
      const op = opaciteRang(rang);
      const g = el('g', { 'data-id': c.id, class: 'el2d', ...(op < 1 ? { opacity: op, 'pointer-events': 'none' } : {}) }, corps);
      const st = contour(ctx, c);
      if (rang === 'bas') {
        const dessus = false;                // dessin au trait : on ne montre pas la matière du plan     // vu de dessus : on voit le plan de travail
        if (SOUS_PLAN.has(c.type)) {      // plan de travail (avec sa matière et sa couleur)
          el('polygon', { ...rectMur(m, pl.x, pl.w, 0, r + d + 18 + ctx.debordPlan), fill: 'none', stroke: NOIR, 'stroke-width': 3, 'data-id': c.id }, g);
        }
        const aileL = c.type === 'angle_bas' ? aile(c, pl, d) : null;    // caisson d'angle en L : aile sur le mur voisin
        if (aileL && SOUS_PLAN.has(c.type)) {
          el('polygon', { ...rectMur(m, aileL.a, d + 18 + ctx.debordPlan, r + d, r + aileL.L2), fill: 'none', stroke: NOIR, 'stroke-width': 3, 'data-id': c.id }, g);
        }
        el('polygon', { ...rectMur(m, pl.x, pl.w, r, r + d), fill: dessus ? 'transparent' : remplissage(c), ...st, 'data-id': c.id }, g);
        if (aileL) el('polygon', { ...rectMur(m, aileL.a, d, r + d, r + aileL.L2), fill: dessus ? 'transparent' : remplissage(c), ...st, 'data-id': c.id }, g);
        if (c.type === 'aveugle_bas' && !dessus) {      // partie cachée derrière le mur voisin : hachurée
          const cache = Math.max(0, pl.w - (+c.largeur_porte || 0) - (+c.fileur || 0));
          el('polygon', { ...rectMur(m, pl.coin === 'fin' ? pl.x + pl.w - cache : pl.x, cache, r, r + d), fill: 'url(#hachure)', stroke: 'none', 'pointer-events': 'none' }, g);
        }
        if (!EQUIP.has(c.type) && !dessus && aileL) {   // en L : une façade sur chaque front
          const debut = pl.coin !== 'fin', aF = debut ? pl.x + d : pl.x + 2;
          el('polygon', { ...rectMur(m, aF, pl.w - d - 2, r + d, r + d + 18), fill: 'transparent', stroke: COULEURS.trait, 'stroke-width': 3, 'data-id': c.id }, g);
          el('polygon', { ...rectMur(m, debut ? pl.x + d : pl.x + pl.w - d - 18, 18, r + d + 18, r + aileL.L2 - 2), fill: 'transparent', stroke: COULEURS.trait, 'stroke-width': 3, 'data-id': c.id }, g);
        } else if (!EQUIP.has(c.type) && !dessus) {   // façade
          el('polygon', { ...rectMur(m, pl.x + 2, pl.w - 4, r + d, r + d + 18), fill: 'transparent', stroke: COULEURS.trait, 'stroke-width': 3, 'data-id': c.id }, g);
        }
        if (c.type === 'bas' && c.evier && c.evier !== 'aucun') {
          const nb = c.evier === 'double' ? 2 : 1, lb2 = Math.min(380, (pl.w - 120) / nb);
          for (let i = 0; i < nb; i++) {
            const a0 = pl.x + pl.w / 2 - (nb * lb2) / 2 + i * lb2 + 15;
            el('polygon', { ...rectMur(m, a0, lb2 - 30, r + 80, r + d - 60), rx: 40, fill: 'transparent', stroke: COULEURS.trait, 'stroke-width': 4, 'data-id': c.id }, g);
          }
        }
        if (c.type === 'four') {         // feux de cuisson (6 sur la 36 po)
          const six = c.modele === 'large';
          const feux = six ? [[0.2, 0.3], [0.5, 0.3], [0.8, 0.3], [0.2, 0.7], [0.5, 0.7], [0.8, 0.7]] : [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]];
          for (const [fa, fp] of feux) {
            const [cx, cy] = pointMur(m, pl.x + pl.w * fa, r + d * fp);
            el('circle', { cx, cy, r: Math.min(pl.w, d) * (six ? 0.1 : 0.13), fill: 'none', stroke: COULEURS.trait, 'stroke-width': 4, 'data-id': c.id }, g);
          }
        }
        const yt = d > 450 ? Math.max(d * 0.45, 370) : d * 0.45;     // devant la projection des hauts (320 mm)
        const [tx, ty] = pointMur(m, pl.x + pl.w / 2, r + yt);
        const halo = { stroke: '#ffffff', 'stroke-width': 14, 'paint-order': 'stroke', 'stroke-linejoin': 'round' };
        texte(g, tx, ty, c.repere, 80, { fill: COULEURS.repere, 'font-weight': 700, 'pointer-events': 'none', ...halo });
        const [vx, vy] = pointMur(m, pl.x + pl.w / 2, r + yt + 95);
        texte(g, vx, vy, `${fmt(pl.w)}`, 72, { fill: '#36414c', 'font-weight': 600, 'pointer-events': 'none', ...halo });
      } else {
        // caissons hauts : bien visibles par-dessus les bas (contour bleu en pointillé, repère et largeur)
        const stH = st.stroke === COULEURS.trait ? { stroke: NOIR, 'stroke-width': 5 } : st;
        const fondH = 'transparent';                  // au trait, par-dessus les bas
        el('polygon', { ...rectMur(m, pl.x, pl.w, r, r + d), fill: fondH, ...stH, 'data-id': c.id }, g);
        if (c.type === 'angle_haut') { const al = aile(c, pl, d); el('polygon', { ...rectMur(m, al.a, d, r + d, r + al.L2), fill: fondH, ...stH, 'data-id': c.id }, g); }
        const halo = { stroke: '#ffffff', 'stroke-width': 12, 'paint-order': 'stroke', 'stroke-linejoin': 'round' };
        const [tx, ty] = pointMur(m, pl.x + pl.w / 2, r + d * 0.42);
        texte(g, tx, ty, c.repere, 64, { fill: BLEU_HAUT, 'font-weight': 700, 'pointer-events': 'none', ...halo });
        const [vx, vy] = pointMur(m, pl.x + pl.w / 2, r + d * 0.42 + 80);
        texte(g, vx, vy, `${fmt(pl.w)}`, 58, { fill: BLEU_HAUT, 'font-weight': 600, 'pointer-events': 'none', ...halo });
      }
    }
  }

  // caissons posés librement au sol : rectangle tourné, façade, repère
  for (const rang of ['bas', 'haut']) {
    for (const c of etat.caissons.filter((x) => implant.libres?.[x.id]?.rang === rang)) {
      const pl = implant.libres[c.id], w = pl.w, d = pl.d, th = pl.rot * Math.PI / 180;
      const P = [pl.x - (w / 2 * Math.cos(th) + d / 2 * Math.sin(th)), pl.z - (-w / 2 * Math.sin(th) + d / 2 * Math.cos(th))];
      const pt = (a, b) => [P[0] + a * Math.cos(th) + b * Math.sin(th), P[1] - a * Math.sin(th) + b * Math.cos(th)];
      const poly = (pts) => pts.map((q) => q.join(',')).join(' ');
      const op = opaciteRang(rang);
      const g = el('g', { 'data-id': c.id, class: 'el2d', ...(op < 1 ? { opacity: op, 'pointer-events': 'none' } : {}) }, corps);
      const st = contour(ctx, c);
      if (rang === 'bas') {
        if (SOUS_PLAN.has(c.type)) el('polygon', { points: poly([pt(0, 0), pt(w, 0), pt(w, d + 18 + ctx.debordPlan), pt(0, d + 18 + ctx.debordPlan)]),
                                                    fill: 'none', stroke: NOIR, 'stroke-width': 3 }, g);
        el('polygon', { points: poly([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]), fill: remplissage(c), ...st, 'data-id': c.id }, g);
        if (!EQUIP.has(c.type)) el('polygon', { points: poly([pt(2, d), pt(w - 2, d), pt(w - 2, d + 18), pt(2, d + 18)]),
                                                  fill: 'transparent', stroke: COULEURS.trait, 'stroke-width': 3, 'data-id': c.id }, g);
      } else {
        el('polygon', { points: poly([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]), fill: 'transparent', ...st, 'data-id': c.id }, g);
      }
      const [tx, ty] = pt(w / 2, d * 0.45);
      texte(g, tx, ty, c.repere, rang === 'bas' ? 80 : 60, { fill: COULEURS.repere, 'font-weight': 700, 'pointer-events': 'none' });
      if (rang === 'bas') { const [vx, vy] = pt(w / 2, d * 0.45 + 95); texte(g, vx, vy, `${fmt(w)}`, 72, { fill: '#36414c', 'font-weight': 600, 'pointer-events': 'none' }); }
    }
  }
  // caisson choisi : ses distances aux voisins et aux murs sont dessinées en bleu (dessinerDistances)

  // plaques et micro-ondes posés : vus de dessus sur le plan de travail
  for (const c of etat.caissons) {
    const p = implant.heberges?.[c.id];
    if (!p || p.libre || p.mode !== 'dessus') continue;
    const w = +c.largeur || 0, d = +c.profondeur || 0;
    const g = el('g', { 'data-id': c.id, class: 'el2d' }, corps);
    el('polygon', { ...rectMur(p.mur, p.x, w, p.recul, p.recul + d), fill: 'transparent', stroke: c.id === ctx.selection ? COULEURS.sel : NOIR, 'stroke-width': c.id === ctx.selection ? 12 : 3, 'data-id': c.id }, g);
    if (c.type === 'plaque') {
      const n = w > 700 ? 5 : w < 400 ? 2 : 4;
      const pos = n === 5 ? [[0.2, 0.3], [0.2, 0.7], [0.5, 0.5], [0.8, 0.3], [0.8, 0.7]] : n === 2 ? [[0.5, 0.28], [0.5, 0.72]] : [[0.28, 0.3], [0.72, 0.3], [0.28, 0.7], [0.72, 0.7]];
      for (const [fx, fz] of pos) { const [cx, cy] = pointMur(p.mur, p.x + w * fx, p.recul + d * fz); el('circle', { cx, cy, r: Math.min(w, 600) * 0.1, fill: 'none', stroke: NOIR, 'stroke-width': 4 }, g); }
    }
    const [tx, ty] = pointMur(p.mur, p.x + w / 2, p.recul + d / 2);
    texte(g, tx, ty, c.repere, 60, { fill: NOIR, 'font-weight': 700, 'pointer-events': 'none' });
  }
  // repères du relevé (eau, électricité, gaz, radiateur, obstacle) : par-dessus les caissons, pour placer l'évier et l'électroménager
  for (const p of ctx.points || []) {
    const g = el('g', { class: 'repere-releve', 'pointer-events': 'none' }, corps);
    const prof = p.encombre ? p.prof : 70;
    el('polygon', { ...rectMur(p.mur, p.x0, p.w, -20, prof), fill: p.encombre ? 'url(#hachure)' : 'transparent', stroke: NOIR, 'stroke-width': 4 }, g);
    const [tx, ty] = pointMur(p.mur, p.x0 + p.w / 2, prof + 70);
    texte(g, tx, ty, p.nom, 70, { fill: NOIR, 'font-weight': 700, stroke: '#fff', 'stroke-width': 10, 'paint-order': 'stroke' });
  }

  // ouvertures sur les murs de liaison : position depuis le coin et largeur
  for (const m of (ctx.mursOuv || []).filter((x) => !murs(ctx).includes(x))) {
    const ouv = (etat.ouvertures || []).filter((o) => murDe(ctx, o) === m).sort((a, b) => a.position - b.position);
    if (!ouv.length) continue;
    const L = longueur(ctx, m), pOuv = -EP_MUR - 260;
    let x = 0;
    for (const o of ouv) {
      const a = +o.position || 0, w = +o.largeur || 0;
      coteLe(cotes, m, x, a, pOuv, -1); coteLe(cotes, m, a, a + w, pOuv, -1);
      x = a + w;
    }
    coteLe(cotes, m, x, L, pOuv, -1);
  }
  // cotes : par mur, rang bas devant, rang haut et ouvertures derrière le mur, longueur totale
  for (const m of murs(ctx)) {
    const L = longueur(ctx, m);
    const ici = elems.filter((c) => implant.places[c.id].mur === m);
    const bas = ici.filter((c) => implant.places[c.id].rang === 'bas');
    const hauts = ici.filter((c) => implant.places[c.id].rang === 'haut');
    const pmax = Math.max(560, ...bas.map(prof)) + 18 + ctx.debordPlan;
    const ouv = (etat.ouvertures || []).filter((o) => murDe(ctx, o) === m).sort((a, b) => a.position - b.position);
    const chaine = (liste, p, sens) => {
      for (const c of liste) {
        const pl = implant.places[c.id];
        coteLe(cotes, m, pl.x, pl.x + pl.w, p, sens);
      }
    };
    let pBas = pmax + 230, pHaut = -EP_MUR - 230, pOuv = -EP_MUR - 480, pTot = -EP_MUR - (ouv.length ? 730 : 480);
    // En U, face à face ou avec un îlot, le milieu de la pièce est occupé : toutes les cotes passent
    // derrière le mur (ou derrière l'îlot), l'une au-dessus de l'autre, pour ne rien croiser.
    const dehors = murs(ctx).length > 2 || murs(ctx).includes('D') || murs(ctx).includes('I');
    let sensBas = 1;
    if (dehors) {
      let p = (m === 'I' ? 0 : -EP_MUR) - 230;
      const suivant = (present) => { const q = p; if (present) p -= 260; return q; };
      pBas = suivant(bas.length); sensBas = -1;
      pHaut = suivant(hauts.length);
      pOuv = suivant(ouv.length);
      pTot = p;
    }
    const etiquetteRang = (liste, p, sens, nom, couleur) => {
      if (!liste.length) return;
      const a0 = Math.min(...liste.map((c) => implant.places[c.id].x));
      const [x, y] = pointMur(m, a0 - 60, p + sens * 70);
      texte(cotes, x, y, nom, 80, { fill: couleur, 'font-weight': 700, 'text-anchor': 'end', stroke: '#fff', 'stroke-width': 10, 'paint-order': 'stroke', 'pointer-events': 'none' });
    };
    if (calque !== 'hauts') { chaine(bas, pBas, sensBas); etiquetteRang(bas, pBas, sensBas, 'Bas', '#36414c'); }
    if (calque !== 'bas') { chaine(hauts, pHaut, -1); etiquetteRang(hauts, pHaut, -1, 'Hauts', BLEU_HAUT); }
    // ouvertures : position depuis le coin et largeur
    let x = 0;
    for (const o of ouv) {
      const a = +o.position || 0, w = +o.largeur || 0;
      coteLe(cotes, m, x, a, pOuv, -1); coteLe(cotes, m, a, a + w, pOuv, -1);
      x = a + w;
    }
    if (ouv.length) coteLe(cotes, m, x, L, pOuv, -1);
    coteLe(cotes, m, 0, L, pTot, -1, `${nomMur(m)} : ${fmt(L)}`);
    // profondeurs au bout du rang bas
    if (bas.length) {
      const fin = Math.max(...bas.map((c) => implant.places[c.id].x + implant.places[c.id].w));
      const d = Math.max(...bas.map(prof));
      cotePerp(cotes, m, fin + 170, 0, d); cotePerp(cotes, m, fin + 340, 0, d + 18 + ctx.debordPlan);
    }
  }
  dessinerMilieux(svg, ctx);
  dessinerAnnotations(svg, ctx);
  dessinerDistances(svg, ctx);
  return [px0 - EP_MUR - 1150, pz0 - EP_MUR - 1050, px1 - px0 + 2 * EP_MUR + 2650, pz1 - pz0 + 2 * EP_MUR + 2000];
}

// ---------------------------------------------------------------- élévation d'un mur
function dessinerElevation(svg, ctx, m) {
  const { etat, implant } = ctx;
  const L = longueur(ctx, m);
  const H = ctx.hauteurMurs || 2500, pieds = +etat.h_pieds || 0, sommet = ctx.hautDesHauts(), ec = ctx.epComptoir();
  const X = (a, w = 0) => (inverse(m) ? L - a - w : a);     // vu de face : murs B, D et îlot retournés
  const Y = (h) => -h;
  const fond = el('g', {}, svg), corps = el('g', {}, svg), cotes = el('g', {}, svg);
  const obstacles = el('g', {}, svg);   // poteau, poutre, coffrage : par-dessus les caissons (on voit l'encoche)
  milieuElevation(svg, ctx, m, X, Y, H);
  // appareils encastrés (four, micro-ondes…) et posés (plaque, micro-ondes) : par-dessus leur caisson
  for (const c of etat.caissons) {
    const p = implant.heberges?.[c.id];
    if (!p || p.libre || p.mur !== m) continue;
    const w = +c.largeur || 0, h = +c.hauteur || 0, sel = c.id === ctx.selection;
    const g = el('g', { 'data-id': c.id, class: 'el2d' }, obstacles);
    if (c.type === 'plaque') {
      el('rect', { x: X(p.x, w), y: Y(p.y0 + h + 4), width: w, height: 14, fill: 'transparent', stroke: sel ? COULEURS.sel : NOIR, 'stroke-width': sel ? 10 : 3, 'data-id': c.id }, g);
      texte(g, X(p.x, w) + w / 2, Y(p.y0 + h) - 70, c.repere, 55, { fill: COULEURS.trait, 'font-weight': 700 });
      continue;
    }
    el('rect', { x: X(p.x, w), y: Y(p.y0 + h), width: w, height: h, fill: c.type === 'frigo_integre' ? '#f4f1ea' : '#2d3036',
                 stroke: sel ? COULEURS.sel : '#1d1f23', 'stroke-width': sel ? 12 : 4, 'data-id': c.id }, g);
    if (c.type === 'four_encastre' || c.type === 'micro_ondes') {
      el('rect', { x: X(p.x, w) + 50, y: Y(p.y0 + h) + Math.min(90, h * 0.2), width: c.type === 'micro_ondes' ? w * 0.6 : w - 100,
                   height: h * 0.55, fill: 'transparent', stroke: NOIR, 'stroke-width': 3 }, g);
    }
    texte(g, X(p.x, w) + w / 2, Y(p.y0 + h / 2), `${c.repere}`, Math.min(70, h * 0.3), { fill: c.type === 'frigo_integre' ? COULEURS.trait : '#ffffff', 'font-weight': 700 });
  }
  if (m !== 'I') el('rect', { x: 0, y: -H, width: L, height: H, fill: 'transparent', stroke: COULEURS.mur, 'stroke-width': 6 }, fond);
  el('line', { x1: -200, y1: 0, x2: L + 200, y2: 0, stroke: COULEURS.trait, 'stroke-width': 8 }, fond);

  for (const o of (etat.ouvertures || []).filter((x) => murDe(ctx, x) === m)) {
    const a = +o.position || 0, w = +o.largeur || 0, h = +o.hauteur || 0, y0 = o.type === 'porte' ? 0 : +o.allege || 0;
    const g = el('g', { 'data-id': o.id, class: 'el2d' }, OBST.has(o.type) ? obstacles : corps);
    const sel = o.id === ctx.selection;
    if (OBST.has(o.type)) {                       // poteau, poutre, coffrage : bloc hachuré à sa hauteur réelle
      const b = ctx.boiteObstacle(o), hb = b.y1 - b.y0;
      el('rect', { x: X(a, w), y: Y(b.y1), width: w, height: hb, fill: 'transparent', stroke: 'none', 'data-id': o.id }, g);
      el('rect', { x: X(a, w), y: Y(b.y1), width: w, height: hb, fill: 'url(#hachure)', stroke: sel ? COULEURS.sel : NOIR,
                   'stroke-width': sel ? 12 : 6, 'stroke-dasharray': sel ? 'none' : '30 16', 'data-id': o.id }, g);
      texte(g, X(a, w) + w / 2, Y(b.y1) + Math.min(90, hb / 2 + 20), o.repere, 60, { fill: COULEURS.trait, 'font-weight': 700, 'pointer-events': 'none' });
      continue;
    }
    el('rect', { x: X(a, w), y: Y(y0 + h), width: w, height: h, fill: 'transparent',
                 stroke: sel ? COULEURS.sel : COULEURS.trait, 'stroke-width': sel ? 12 : 5, 'data-id': o.id }, g);
    const tr = { stroke: COULEURS.trait, 'stroke-width': 3, 'stroke-dasharray': '18 12', fill: 'none' };
    if (o.ouverture === 'francaise') {
      const n = o.type === 'fenetre' && w >= 750 ? 2 : 1, lv = w / n;
      for (let i = 0; i < n; i++) {
        const x0 = X(a, w) + i * lv;
        if (i > 0 || n === 1) el('line', { x1: x0, y1: Y(y0 + h), x2: x0, y2: Y(y0), stroke: COULEURS.trait, 'stroke-width': 4 }, g);
        const charn = n === 2 ? (i === 0 ? x0 : x0 + lv) : x0, autre = n === 2 ? (i === 0 ? x0 + lv : x0) : x0 + lv;
        el('polyline', { points: `${autre},${Y(y0 + h)} ${charn},${Y(y0 + h / 2)} ${autre},${Y(y0)}`, ...tr }, g);
      }
    } else {
      el('line', { x1: X(a, w) + w / 2, y1: Y(y0 + h), x2: X(a, w) + w / 2, y2: Y(y0), stroke: COULEURS.trait, 'stroke-width': 4 }, g);
      el('line', { x1: X(a, w) + w * 0.2, y1: Y(y0 + h / 2), x2: X(a, w) + w * 0.42, y2: Y(y0 + h / 2), stroke: COULEURS.trait, 'stroke-width': 4, 'marker-end': 'url(#fleche)' }, g);
    }
    texte(g, X(a, w) + w / 2, Y(y0 + h) - 60, `${o.repere} · ${o.ouverture === 'francaise' ? 'à la française' : 'coulissante'}`, 52, { fill: COULEURS.trait });
  }

  const elems = etat.caissons.filter((c) => implant.places[c.id]?.mur === m);
  for (const c of elems) {
    const pl = implant.places[c.id], w = pl.w, h = +c.hauteur || 0, x = X(pl.x, w);
    const y0 = pl.rang === 'haut' ? sommet - h : (c.type === 'cave_vin' ? Math.max(0, pieds + (ctx.hauteurBas || 720) - h) : EQUIP.has(c.type) && c.type !== 'lave_vaisselle' ? 0 : pieds);
    const g = el('g', { 'data-id': c.id, class: 'el2d' }, corps);
    const st = contour(ctx, c);
    if (y0 > 0 && pl.rang === 'bas') el('rect', { x, y: Y(y0), width: w, height: y0, fill: 'transparent', stroke: NOIR, 'stroke-width': 3, 'data-id': c.id }, g);
    if (c.type === 'hotte') {          // hotte : casquette + cheminée
      const casq = Math.min(160, h * 0.3), lc = Math.min(300, w * 0.4), xc = x + (w - lc) / 2;
      el('rect', { x, y: Y(y0 + h), width: w, height: h, fill: 'transparent', 'data-id': c.id }, g);
      el('rect', { x: xc, y: Y(y0 + h), width: lc, height: h - casq, fill: remplissage(c), ...st, 'data-id': c.id }, g);
      el('polygon', { points: `${x},${Y(y0)} ${x + w},${Y(y0)} ${xc + lc + 40},${Y(y0 + casq)} ${xc - 40},${Y(y0 + casq)}`,
                      fill: remplissage(c), ...st, 'data-id': c.id }, g);
    } else el('rect', { x, y: Y(y0 + h), width: w, height: h, fill: remplissage(c), ...st, 'data-id': c.id }, g);
    if (c.type === 'frigo') {          // séparations des portes selon le modèle
      const ligne = (x1, y1, x2, y2) => el('line', { x1, y1, x2, y2, stroke: COULEURS.trait, 'stroke-width': 4, 'pointer-events': 'none' }, g);
      if (c.modele === 'deux_portes') { ligne(x, Y(h * 0.3), x + w, Y(h * 0.3)); ligne(x + w / 2, Y(h * 0.3), x + w / 2, Y(h)); }
      else if (c.modele === 'cote_a_cote') ligne(x + w * 0.42, Y(0), x + w * 0.42, Y(h));
      else if (c.modele !== 'compact') ligne(x, Y(h * 0.72), x + w, Y(h * 0.72));
    }
    const geo = ctx.geometrie(c.repere);
    const jeu = ctx.jeu;
    const tr = { stroke: '#8a9098', 'stroke-width': 3, 'stroke-dasharray': '18 12', fill: 'none', 'pointer-events': 'none' };
    if (geo?.portes) {
      const { nombre, largeur: dw } = geo.portes;
      for (let i = 0; i < nombre; i++) {
        const xd = x + jeu / 2 + i * (dw + jeu);
        el('rect', { x: xd, y: Y(y0 + h - jeu / 2), width: dw, height: h - jeu, fill: COULEURS.facade, stroke: COULEURS.traitFacade, 'stroke-width': 3, 'pointer-events': 'none' }, g);
        // triangle d'ouverture : la pointe montre le côté des charnières
        const aDroite = nombre === 1 ? true : i % 2 === 0;
        const charn = aDroite ? xd : xd + dw, autre = aDroite ? xd + dw : xd;
        el('polyline', { points: `${autre},${Y(y0 + h - jeu)} ${charn},${Y(y0 + h / 2)} ${autre},${Y(y0 + jeu)}`, ...tr }, g);
      }
    }
    if (geo?.relevante) {
      const { nombre, hauteur: fh } = geo.relevante;
      for (let i = 0; i < nombre; i++) {
        const yb = y0 + jeu / 2 + i * (fh + jeu);
        el('rect', { x: x + jeu / 2, y: Y(yb + fh), width: w - jeu, height: fh, fill: COULEURS.facade, stroke: COULEURS.traitFacade, 'stroke-width': 3, 'pointer-events': 'none' }, g);
      }
      // pointe en haut : s'ouvre vers le haut
      el('polyline', { points: `${x + jeu},${Y(y0 + jeu)} ${x + w / 2},${Y(y0 + h - jeu)} ${x + w - jeu},${Y(y0 + jeu)}`, ...tr }, g);
    }
    if (geo?.tiroirs) {
      const { nombre, hauteur: fh } = geo.tiroirs;
      for (let i = 0; i < nombre; i++) {
        const yh = y0 + h - jeu / 2 - i * (fh + jeu);
        el('rect', { x: x + jeu / 2, y: Y(yh), width: w - jeu, height: fh, fill: COULEURS.facade, stroke: COULEURS.traitFacade, 'stroke-width': 3, 'pointer-events': 'none' }, g);
        el('line', { x1: x + w / 2 - 70, y1: Y(yh - 45), x2: x + w / 2 + 70, y2: Y(yh - 45), stroke: '#555', 'stroke-width': 8, 'pointer-events': 'none' }, g);
      }
    }
    if (SOUS_PLAN.has(c.type) && ec > 0) {
      el('rect', { x: x - (pl.x === 0 ? 0 : 0), y: Y(pieds + h + ec), width: w, height: ec, fill: ctx.couleurPlan, stroke: COULEURS.trait, 'stroke-width': 3, 'pointer-events': 'none' }, g);
    }
    texte(g, x + w / 2, Y(y0 + h) + 70, c.repere, 60, { fill: COULEURS.repere, 'font-weight': 700, 'pointer-events': 'none' });
  }

  // cotes
  const bas = elems.filter((c) => implant.places[c.id].rang === 'bas');
  const hauts = elems.filter((c) => implant.places[c.id].rang === 'haut');
  for (const c of bas) { const pl = implant.places[c.id]; coteH(cotes, X(pl.x, pl.w), X(pl.x, pl.w) + pl.w, 200, 1); }
  for (const c of hauts) { const pl = implant.places[c.id]; coteH(cotes, X(pl.x, pl.w), X(pl.x, pl.w) + pl.w, Y(sommet) - 180, -1); }
  coteH(cotes, 0, L, Y(H) - 200, -1, `Mur ${m} : ${fmt(L)}`);
  // ouvertures : position depuis le coin
  for (const o of (etat.ouvertures || []).filter((x) => murDe(ctx, x) === m)) {
    const a = +o.position || 0, w = +o.largeur || 0, y0 = o.type === 'porte' ? 0 : +o.allege || 0, h = +o.hauteur || 0;
    let yc = Y(y0 + h) - 150;
    // si cette cote tombe sur celle des caissons hauts, on la monte entre celle-ci et la longueur du mur
    const yHauts = Y(sommet) - 180, yMur = Y(H) - 200;
    if (hauts.length && Math.abs(yc - yHauts) < 220) yc = (yHauts + yMur) / 2;
    if (inverse(m)) coteH(cotes, X(a, w) + w, L, yc, -1); else coteH(cotes, 0, a, yc, -1);
    coteV(cotes, X(a, w) + w + 110, Y(y0), Y(y0 + h), 1);
    if (y0 > 0) coteV(cotes, X(a, w) + w + 110, 0, Y(y0), 1);
  }
  // repères du relevé sur ce mur, cotés comme sur un plan d'installateur (rouge) : depuis le coin et depuis le sol
  const ROUGE = '#c8372d';
  const points = (ctx.points || []).filter((x) => x.mur === m);
  points.forEach((p, i) => {
    const g = el('g', { 'pointer-events': 'none' }, corps);
    el('rect', { x: X(p.x0, p.w), y: Y(p.bas + p.h), width: p.w, height: p.h, fill: p.encombre ? 'url(#hachure)' : 'transparent', 'fill-opacity': 1,
                 stroke: NOIR, 'stroke-width': 4 }, g);
    texte(g, X(p.x0, p.w) + p.w / 2, Y(p.bas + p.h) - 45, p.nom, 52,
          { fill: NOIR, 'font-weight': 700, stroke: '#fff', 'stroke-width': 10, 'paint-order': 'stroke' });
    const xm = X(p.x0, p.w) + p.w / 2, ym = Y(p.bas + p.h / 2);
    const tir = { stroke: ROUGE, 'stroke-width': 3, 'stroke-dasharray': '16 10' };
    el('line', { x1: xm, y1: ym, x2: xm, y2: 900 + i * 150, ...tir }, g);           // vers la chaîne du bas
    el('line', { x1: xm, y1: ym, x2: -560 - i * 150, y2: ym, ...tir }, g);         // vers la chaîne de gauche
    const cg = el('g', { class: 'cote-rouge' }, cotes);
    coteH(cg, Math.min(0, xm), Math.max(0, xm), 900 + i * 150, 1, `${fmt(Math.round(p.x0 + p.w / 2))}`);
    coteV(cg, -560 - i * 150, 0, ym, -1, `${fmt(Math.round(p.bas + p.h / 2))}`);
  });
  // chaîne des hauteurs à droite
  const hBas = ctx.hauteurBas, hHaut = ctx.hauteurHaut, xd = L + 220;
  coteV(cotes, xd, 0, Y(pieds), 1);
  coteV(cotes, xd, Y(pieds), Y(pieds + hBas), 1);
  coteV(cotes, xd, Y(pieds + hBas), Y(sommet - hHaut), 1);
  coteV(cotes, xd, Y(sommet - hHaut), Y(sommet), 1);
  coteV(cotes, xd + 260, 0, Y(pieds + hBas + ec), 1, `${fmt(pieds + hBas + ec)} plan`);
  // chaîne cumulée à gauche : sol → plan de travail → dessous des hauts → haut des hauts → plafond
  const xg = -260;
  const niveaux = [0, pieds + hBas + ec, sommet - hHaut, sommet, H].filter((v, i, t) => v > 0 || i === 0).sort((a, b) => a - b);
  for (let i = 1; i < niveaux.length; i++) if (niveaux[i] > niveaux[i - 1] + 1) coteV(cotes, xg, Y(niveaux[i - 1]), Y(niveaux[i]), -1);
  coteV(cotes, xg - 230, 0, Y(H), -1, `${fmt(H)} plafond`);
  // chaîne cumulée en bas : position de chaque caisson bas depuis le début du mur
  const bornes = [...new Set([0, L, ...bas.flatMap((c) => { const pl = implant.places[c.id]; return [X(pl.x, pl.w), X(pl.x, pl.w) + pl.w]; })])].sort((a, b) => a - b);
  {                                         // cotes cumulées (comme une règle) : un trait, une graduation par limite
    const y = 600, cc = el('g', { stroke: COULEURS.cote, 'stroke-width': 4 }, cotes);
    el('line', { x1: 0, y1: y, x2: L, y2: y }, cc);
    for (const b of bornes) {
      el('line', { x1: b, y1: y - 40, x2: b, y2: y + 40 }, cc);
      el('line', { x1: b - 25, y1: y + 25, x2: b + 25, y2: y - 25, 'stroke-width': 7 }, cc);
      if (b > 0) texte(cotes, b - 50, y + 170, fmt(b), 90, { ...haloCote(90), transform: `rotate(-90 ${b - 50} ${y + 170})` });
    }
  }
  coteV(cotes, xd + 520, 0, Y(sommet), 1);
  texte(cotes, L / 2, 420, m === 'I' ? 'Élévation de l\'îlot (côté des façades)' : `Élévation du mur ${m} (vue de face)`,
        70, { fill: '#5f6b76' });
  const bas3 = 1150 + points.length * 150;
  return [-900 - points.length * 150, -H - 450, L + 1800 + points.length * 150, H + 450 + bas3];
}

// ---------------------------------------------------------------- affichage
function dessiner() {
  if (!visible || !api) return;
  const ctx = api.lire();
  GEO = ctx.geom;
  EP_MUR = ctx.epMur || 150;
  const svg = $('p2-svg');
  svg.innerHTML = '';
  const defs = el('defs', {}, svg);
  const motif = el('pattern', { id: 'hachure', width: 60, height: 60, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  el('line', { x1: 0, y1: 0, x2: 0, y2: 60, stroke: '#6b7280', 'stroke-width': 4 }, motif);
  const hm = el('pattern', { id: 'hachure-mur', width: 70, height: 70, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  el('line', { x1: 0, y1: 0, x2: 0, y2: 70, stroke: NOIR, 'stroke-width': 5 }, hm);
  const grille = el('pattern', { id: 'grille', width: 300, height: 300, patternUnits: 'userSpaceOnUse' }, defs);
  el('rect', { width: 300, height: 300, fill: COULEURS.sol }, grille);
  el('path', { d: 'M 300 0 L 0 0 0 300', fill: 'none', stroke: COULEURS.grille, 'stroke-width': 4 }, grille);
  if (ctx.sol?.url) {                         // revêtement de sol, à l'échelle (format et sens de pose)
    const [tx, tz] = ctx.sol.taille;
    const ms = el('pattern', { id: 'motif-sol', width: tx, height: tz, patternUnits: 'userSpaceOnUse',
                               patternTransform: `rotate(${ctx.sol.angle || 0})` }, defs);
    el('image', { href: ctx.sol.url, width: tx, height: tz, preserveAspectRatio: 'none' }, ms);
  }
  if (ctx.motifPlan) {                       // matière du plan de travail, à l'échelle (1 m)
    const mp = el('pattern', { id: 'motif-plan', width: 1000, height: 1000, patternUnits: 'userSpaceOnUse' }, defs);
    el('image', { href: ctx.motifPlan, width: 1000, height: 1000, preserveAspectRatio: 'none' }, mp);
  }
  const fa = el('marker', { id: 'fleche-annot', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 5, markerHeight: 5, orient: 'auto' }, defs);
  el('path', { d: 'M0,0 L10,5 L0,10 z', fill: VIOLET }, fa);
  const fl = el('marker', { id: 'fleche', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto' }, defs);
  el('path', { d: 'M0,0 L10,5 L0,10 z', fill: COULEURS.trait }, fl);

  if (vue !== 'plan' && !ctx.murs.includes(vue)) vue = 'plan';
  const barre = $('p2-vues');
  for (const m of ctx.murs) {                    // murs dessinés : un bouton d'élévation par mur (E, F…)
    if (!barre.querySelector(`button[data-v="${m}"]`)) {
      const b = document.createElement('button');
      b.dataset.v = m; b.dataset.ic = 'mur'; b.textContent = nomMur(m);
      b.addEventListener('click', () => { vue = m; cadreAuto = true; api.choisirMurTravail(m); dessiner(); });
      barre.appendChild(b);
    }
  }
  $('p2-outils').classList.toggle('cache', vue !== 'plan');
  {                                              // mur de travail : liste des murs, celui choisi
    const sel = $('p2-mur-travail'), liste = ctx.aDessiner ? [] : (ctx.mursPieceListe || []);
    if (sel.dataset.liste !== liste.join()) {
      sel.innerHTML = ''; for (const m of liste) sel.add(new Option(nomMur(m), m)); sel.dataset.liste = liste.join();
    }
    sel.value = ctx.murTravail || '';
    sel.closest('label').classList.toggle('cache', !liste.length);
  }
  document.querySelectorAll('#p2-vues button').forEach((b) => {
    b.classList.toggle('actif', b.dataset.v === vue);
    if (b.dataset.v !== 'plan') b.classList.toggle('cache', !ctx.murs.includes(b.dataset.v));
  });
  const boite = vue === 'plan' ? dessinerPlan(svg, ctx) : dessinerElevation(svg, ctx, vue);
  {                                              // règle d'interface : toutes les dimensions sont en millimètres
    const [bx, by, bw, bh] = boite;
    texte(svg, bx + bw - 60, by + bh - 60, 'Toutes les cotes sont en millimètres (mm)', 70,
          { 'text-anchor': 'end', fill: '#5f5d57', 'font-style': 'italic', 'pointer-events': 'none' });
  }
  if (cadreAuto || !cadre) cadre = boite;
  svg.setAttribute('viewBox', cadre.join(' '));
  $('p2-vide').classList.toggle('cache', ctx.aDessiner || ctx.etat.caissons.length + (ctx.etat.ouvertures || []).length > 0);
}

function pointSvg(e) {
  const svg = $('p2-svg');
  const p = svg.createSVGPoint();
  p.x = e.clientX; p.y = e.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}

// distance (mm) entre la souris et la face du mur le plus proche (côté pièce), Infinity si aucun mur en face
function distanceMur(e) {
  const ctx = api.lire(), p = pointSvg(e);
  let best = Infinity;
  for (const m of ctx.murs) {
    const { O, u, n, L } = ctx.geom(m);
    const a = (p.x - O[0]) * u[0] + (p.y - O[1]) * u[1], prof = (p.x - O[0]) * n[0] + (p.y - O[1]) * n[1];
    if (a < -300 || a > L + 300 || prof < -250) continue;
    best = Math.min(best, Math.max(0, prof));
  }
  return best;
}

// position le long d'un mur sous la souris
function leLong(e, ouv = false) {
  const ctx = api.lire();
  const p = pointSvg(e);
  GEO = ctx.geom;
  if (vue === 'plan') {
    // le mur (ou l'îlot) le plus proche : on garde celui dont la bande de 0 à 900 mm contient la souris
    // (fenêtre, porte, poteau : murs de liaison compris, et la souris peut être dans l'épaisseur du mur)
    let meilleur = null;
    for (const m of ouv ? ctx.mursOuv : ctx.murs) {
      const { O, u, n, L } = ctx.geom(m);
      const a = (p.x - O[0]) * u[0] + (p.y - O[1]) * u[1], prof = (p.x - O[0]) * n[0] + (p.y - O[1]) * n[1];
      if (a < -400 || a > L + 400) continue;
      const score = ouv ? (prof < -EP_MUR - 400 ? Infinity : Math.abs(prof + EP_MUR / 2)) : prof < -300 ? Infinity : Math.abs(prof - 300);
      if (!meilleur || score < meilleur.score) meilleur = { mur: m, le_long: a, score };
    }
    return meilleur && meilleur.score < 1500 ? meilleur : { mur: 'A', le_long: p.x };
  }
  const L = longueur(ctx, vue);
  return { mur: vue, le_long: inverse(vue) ? L - p.x : p.x };
}

// ---------------------------------------------------------------- milieu de chaque mur (axe de symétrie)
const ORANGE = '#e8590c', VERT = '#2b8a3e';
const texteDecalage = (nom, d) => (d === 0 ? `${nom} : centré` : `${nom} : décalé de ${fmt(Math.abs(d))} mm ${d > 0 ? '→' : '←'}`);
function dessinerMilieux(svg, ctx) {
  const g = el('g', { class: 'milieux', 'pointer-events': 'none' }, svg);
  for (const mi of ctx.milieux || []) {
    const m = mi.mur, a = mi.L / 2, coul = NOIR;      // mur de travail : son axe en bleu
    const p0 = pointMur(m, a, -EP_MUR), p1 = pointMur(m, a, 1300);
    el('line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], stroke: coul, 'stroke-width': mi.travail ? 12 : 9, 'stroke-dasharray': '70 30 12 30' }, g);
    const [tx, ty] = pointMur(m, a, 1400);
    texte(g, tx, ty, mi.travail ? `Axe du ${nomMur(m).toLowerCase()} · ${fmt(a)} mm` : `Milieu ${fmt(a)} mm`, 70,
          { fill: coul, 'font-weight': 700, stroke: '#fff', 'stroke-width': 12, 'paint-order': 'stroke' });
    let k = 0;
    for (const [nom, d] of [['Bas', mi.bas], ['Hauts', mi.haut]]) {
      if (d === null || d === undefined) continue;
      const [x, y] = pointMur(m, a, 1490 + 85 * k++);
      texte(g, x, y, texteDecalage(nom, d), 58, { fill: NOIR, 'font-weight': d === 0 ? 700 : 500, stroke: '#fff', 'stroke-width': 10, 'paint-order': 'stroke' });
    }
  }
}
function milieuElevation(svg, ctx, m, X, Y, H) {
  const mi = (ctx.axes || ctx.milieux || []).find((x) => x.mur === m);      // l'élévation montre toujours l'axe de son mur
  if (!mi) return;
  const g = el('g', { class: 'milieux', 'pointer-events': 'none' }, svg);
  const x = X(mi.L / 2), coul = NOIR;
  el('line', { x1: x, y1: Y(0) + 120, x2: x, y2: Y(H) - 60, stroke: coul, 'stroke-width': 7, 'stroke-dasharray': '70 30 12 30' }, g);
  texte(g, x, Y(H) - 120, `${mi.travail ? `Axe du ${nomMur(m).toLowerCase()}` : 'Milieu'} ${fmt(mi.L / 2)} mm`, 70, { fill: coul, 'font-weight': 700, stroke: '#fff', 'stroke-width': 12, 'paint-order': 'stroke' });
  let k = 0;
  for (const [nom, d] of [['Bas', mi.bas], ['Hauts', mi.haut]]) {
    if (d === null || d === undefined) continue;
    texte(g, x, Y(H) + 90 + 80 * k++, texteDecalage(nom, d), 56, { fill: NOIR, 'font-weight': d === 0 ? 700 : 500, stroke: '#fff', 'stroke-width': 10, 'paint-order': 'stroke' });
  }
}

// ---------------------------------------------------------------- distances du caisson choisi (ou glissé)
// jusqu'au caisson voisin de chaque côté (ou jusqu'au mur), toujours affichées : conception précise
function dessinerDistances(svg, ctx) {
  const id = glisser?.id || ctx.selection;
  if (!id) return;
  const liste = api.distances(id);
  if (!liste.length) return;
  const g = el('g', { class: 'distances-2d', 'pointer-events': 'none' }, svg);
  const BLEU = '#1f5fa8';
  const c = api.trouver(id);
  for (const r of liste) {
    let a, b;
    if (r.libre) { a = r.a; b = r.b; }
    else {
      const p = (+c?.profondeur || 560) + 120;                // devant le caisson, contre le mur
      a = pointMur(r.mur, r.horiz[0], p); b = pointMur(r.mur, r.horiz[1], p);
    }
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1) continue;
    const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-u[1], u[0]];
    el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: BLEU, 'stroke-width': 9 }, g);
    for (const q of [a, b]) el('line', { x1: q[0] - n[0] * 55, y1: q[1] - n[1] * 55, x2: q[0] + n[0] * 55, y2: q[1] + n[1] * 55, stroke: BLEU, 'stroke-width': 9 }, g);
    const t = `${fmt(r.valeur)} mm`, fs = 95, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], lw = t.length * fs * 0.58 + 50;
    el('rect', { x: m[0] - lw / 2, y: m[1] - fs * 0.75, width: lw, height: fs * 1.5, rx: fs * 0.4, fill: BLEU }, g);
    texte(g, m[0], m[1] + 2, t, fs, { fill: '#ffffff', 'font-weight': 700 });
  }
}

// ---------------------------------------------------------------- annotations dessinées sur le plan
function dessinerAnnotations(svg, ctx) {
  const g = el('g', { class: 'annotations' }, svg);
  const liste = [...(ctx.etat.annotations || [])].sort((a, b) => (a.type === 'zone' ? 0 : 1) - (b.type === 'zone' ? 0 : 1));   // objets dessous
  if (brouillon && brouillon.type !== 'mur' && brouillon.courant) liste.push({ id: '_brouillon', type: brouillon.type, p: [brouillon.points[0], brouillon.courant], sorte: brouillon.sorte });
  for (const a of liste) {
    const ga = el('g', { 'data-annot': a.id, class: `annot${a.id === annotChoisie ? ' choisie' : ''}` }, g);
    const [p0, p1] = a.p;
    if (a.type === 'cote' && p1) {
      if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 1) continue;
      const cc = el('g', { class: 'cote-annot' }, ga);
      const d = [p1[0] - p0[0], p1[1] - p0[1]], L = Math.hypot(d[0], d[1]);
      coteOblique(cc, p0, p1, { cote: [-d[1] / L, d[0] / L], t: null });
      el('line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], stroke: 'transparent', 'stroke-width': 120 }, ga);   // zone de prise
    } else if (a.type === 'fleche' && p1) {
      el('line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], stroke: VIOLET, 'stroke-width': 12, 'marker-end': 'url(#fleche-annot)' }, ga);
      el('line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], stroke: 'transparent', 'stroke-width': 120 }, ga);
    } else if (a.type === 'zone' && p1) {
      const st = STYLE_ZONES[a.sorte] || STYLE_ZONES.zone;
      const x = Math.min(p0[0], p1[0]), y = Math.min(p0[1], p1[1]), w = Math.abs(p1[0] - p0[0]), h = Math.abs(p1[1] - p0[1]);
      el('rect', { x, y, width: w, height: h, fill: st.fill, stroke: st.stroke, 'stroke-width': 8, 'stroke-dasharray': st.dash, rx: a.sorte === 'table' ? 40 : 0 }, ga);
      if (w > 200 && h > 120) {
        texte(ga, x + w / 2, y + h / 2 - 20, a.texte || NOMS_ZONES[a.sorte] || 'Zone', 80, { fill: st.stroke, 'font-weight': 700, 'pointer-events': 'none' });
        texte(ga, x + w / 2, y + h / 2 + 75, `${fmt(w)} × ${fmt(h)}`, 60, { fill: st.stroke, 'pointer-events': 'none' });
      }
    } else if (a.type === 'texte') {
      texte(ga, p0[0], p0[1], a.texte || '', a.taille || 110, { fill: VIOLET, 'font-weight': 700, stroke: '#fff', 'stroke-width': 18, 'paint-order': 'stroke' });
    }
  }
  if (brouillon?.type === 'mur') {          // murs au crayon : tracé en cours
    const tape = saisie && pointSaisi();
    const pts = [...brouillon.points, ...(tape ? [tape] : brouillon.courant ? [brouillon.courant] : [])];
    el('polyline', { points: pts.map((q) => q.join(',')).join(' '), fill: 'none', stroke: COULEURS.murPlan, 'stroke-width': 40, 'stroke-linejoin': 'round', opacity: 0.7 }, g);
    pts.forEach((q, i) => el('circle', { cx: q[0], cy: q[1], r: i === 0 ? 90 : 55, fill: i === 0 ? '#fff' : COULEURS.murPlan, stroke: COULEURS.sel, 'stroke-width': 12 }, g));
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const enCours = i === pts.length - 1 && tape;
      if (L > 50 || enCours) texte(g, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 110, enCours ? `${saisie} mm ↵` : `${fmt(L)} mm`, enCours ? 130 : 100,
                                   { ...haloCote(100), fill: enCours ? ORANGE : COULEURS.sel, 'font-weight': enCours ? 800 : 600 });
    }
  }
}

// Point de la souris arrondi à 10 mm, collé aux angles des murs et des caissons à moins de 80 mm
function pointAimante(e, sans = false) {
  const p = pointSvg(e);
  let q = [Math.round(p.x / 10) * 10, Math.round(p.y / 10) * 10];
  if (sans) return q;
  const ctx = api.lire();
  GEO = ctx.geom;
  const cibles = [];
  for (const c of ctx.cotesPiece || []) cibles.push(c.O, [c.O[0] + c.u[0] * c.L, c.O[1] + c.u[1] * c.L]);
  for (const c of ctx.etat.caissons) {
    const pl = ctx.implant.places[c.id];
    if (!pl) continue;
    const d = +c.profondeur || 0, r = pl.recul || 0;
    for (const [a, pp] of [[pl.x, r], [pl.x + pl.w, r], [pl.x, r + d], [pl.x + pl.w, r + d]]) cibles.push(pointMur(pl.mur, a, pp));
  }
  let best = null;
  for (const t of cibles) { const dd = Math.hypot(t[0] - p.x, t[1] - p.y); if (dd < 80 && (!best || dd < best[0])) best = [dd, t]; }
  if (best) q = [Math.round(best[1][0]), Math.round(best[1][1])];
  return q;
}
// Murs au crayon : angle aimanté à 45° par rapport au point précédent (sauf avec Alt)
function pointMurCrayon(e) {
  const p = pointSvg(e);
  let q = [Math.round(p.x / 10) * 10, Math.round(p.y / 10) * 10];
  const pts = brouillon?.points || [];
  if (pts.length && !e.altKey) {
    const a = pts[pts.length - 1], d = [q[0] - a[0], q[1] - a[1]], L = Math.round(Math.hypot(d[0], d[1]) / 10) * 10;
    const ang = Math.atan2(d[1], d[0]), pas = Math.PI / 4, ar = Math.round(ang / pas) * pas;
    if (Math.abs(ang - ar) < 6 * Math.PI / 180) q = [Math.round(a[0] + Math.cos(ar) * L), Math.round(a[1] + Math.sin(ar) * L)];
  }
  if (pts.length > 2 && Math.hypot(q[0] - pts[0][0], q[1] - pts[0][1]) < 200) q = [...pts[0]];   // fermer la pièce
  return q;
}
// Point au bout de la longueur tapée, dans la direction de la souris (aimantée à 45°) depuis le dernier angle
function pointSaisi() {
  const pts = brouillon?.points || [];
  const L = Number(String(saisie).replace(',', '.'));
  if (!pts.length || !(L > 0)) return null;
  const a = pts[pts.length - 1], c = brouillon.courant || [a[0] + 1, a[1]];
  let ang = brouillon.direction ?? Math.atan2(c[1] - a[1], c[0] - a[0]);     // flèche du clavier, sinon la souris
  if (!brouillon.angleLibre && brouillon.direction === undefined) ang = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
  return [Math.round(a[0] + Math.cos(ang) * L), Math.round(a[1] + Math.sin(ang) * L)];
}
function majAideSaisie() {
  if (outil !== 'mur') return;
  $('p2-aide').textContent = saisie ? `Longueur tapée : ${saisie} mm · Entrée pour poser l'angle · Retour arrière pour corriger`
    : (brouillon?.points?.length ? 'Tape la longueur du mur (mm), une flèche ← → ↑ ↓ pour sa direction (sinon la souris), puis Entrée · Entrée seule : finir · Échap : annuler' : AIDES.mur);
}
// Conception de zéro : le Plan 2D s'ouvre avec le crayon des murs
export function commencerMursPlan2D() {
  vue = 'plan'; cadreAuto = true;
  changerOutil('mur');
}
function changerOutil(o) {
  outil = o; brouillon = null; annotChoisie = null; saisie = '';
  document.querySelectorAll('#p2-outils button').forEach((b) => b.classList.toggle('actif', b.dataset.outil === o));
  $('p2-aide').textContent = AIDES[o] || '';
  $('p2-svg').classList.toggle('crayon', o !== 'selection');
  dessiner();
}
function finirMurs() {
  if (!brouillon || brouillon.type !== 'mur') return;
  const pts = brouillon.points;
  brouillon = null;
  if (pts.length < 2) { dessiner(); return; }
  const ferme = pts.length > 3 && pts[pts.length - 1][0] === pts[0][0] && pts[pts.length - 1][1] === pts[0][1];
  api.mursDessines(pts, ferme);
  changerOutil('selection');
}
const annotations = () => { const e = api.lire().etat; e.annotations = e.annotations || []; return e.annotations; };
function ajouterAnnotation(a) { annotations().push({ id: nouvelIdAnnot(), ...a }); api.changer(); dessiner(); }

function brancher() {
  const svg = $('p2-svg');
  // clic droit sur un caisson : il tourne de 90°
  svg.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const cible = e.target.closest('[data-id]');
    const objet = cible && api.trouver(cible.getAttribute('data-id'));
    if (objet && !OUV.has(objet.type) && vue === 'plan' && api.tourner(objet.id)) dessiner();
  });
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (vue === 'plan' && outil !== 'selection') {                   // outils de dessin
      e.preventDefault();
      if (outil === 'mur') {
        const q = pointMurCrayon(e);
        if (!brouillon) brouillon = { type: 'mur', points: [q] };
        else {
          const pts = brouillon.points;
          if (q[0] === pts[0][0] && q[1] === pts[0][1] && pts.length > 2) { pts.push(q); finirMurs(); return; }
          if (Math.hypot(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]) > 100) pts.push(q);
        }
        saisie = ''; majAideSaisie(); dessiner(); return;
      }
      if (outil === 'texte') {
        const q = pointAimante(e, e.altKey);
        const t = window.prompt('Texte à écrire sur le plan :', '');
        if (t && t.trim()) ajouterAnnotation({ type: 'texte', p: [q], texte: t.trim().slice(0, 120) });
        return;
      }
      if (outil === 'caisson') {
        const q = pointSvg(e);
        api.poserCaisson($('p2-type-caisson').value, e.shiftKey ? null : leLong(e), [q.x, q.y]);
        return;
      }
      const q = pointAimante(e, e.altKey);                             // cote, flèche, objet : clic-glisser
      brouillon = { type: outil, points: [q], courant: q, sorte: $('p2-sorte-zone').value };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    const annot = vue === 'plan' && e.target.closest('[data-annot]');
    if (annot && annot.getAttribute('data-annot') !== '_brouillon') {   // choisir et glisser une annotation
      annotChoisie = annot.getAttribute('data-annot');
      api.selectionner(null);
      glisser = { annot: annotChoisie, p0: pointSvg(e), depart: JSON.stringify(annotations().find((a) => a.id === annotChoisie)?.p), actif: false, x0: e.clientX, y0: e.clientY };
      svg.setPointerCapture(e.pointerId);
      dessiner();
      return;
    }
    if (annotChoisie) { annotChoisie = null; dessiner(); }
    const som = e.target.closest('[data-sommet]');
    if (som && som.getAttribute('data-sommet') !== '' && vue === 'plan') {      // pièce dessinée : on glisse un angle
      glisser = { sommet: +som.getAttribute('data-sommet'), x0: e.clientX, y0: e.clientY, actif: false };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    const cible = e.target.closest('[data-id]');
    const id = cible?.getAttribute('data-id') ?? null;
    const p = pointSvg(e);
    glisser = { id, x0: e.clientX, y0: e.clientY, p0: p, cadre0: [...cadre], actif: false, ecart: null,
                copier: !!id && (e.ctrlKey || e.metaKey) };      // Ctrl + glisser : on emmène une copie
    if (!id && vue === 'plan') glisser.mur = e.target.closest('[data-mur]')?.getAttribute('data-mur') || null;   // clic sur un mur
    if (id) {
      // garde l'écart entre la souris et le début de l'élément, pour qu'il ne saute pas
      const el2 = api.trouver(id), l = leLong(e, OUV.has(el2?.type) && vue === 'plan');
      const lu = api.lire().implant;
      const pl = lu.places[id], lib = lu.libres?.[id];
      const debut = pl ? pl.x : +el2?.position || 0;
      glisser.ecart = lib ? (+el2?.largeur || 0) / 2 : l.le_long - debut;
      glisser.decal = lib ? [p.x - lib.x, p.y - lib.z] : null;
      if (vue !== 'plan' && OBST.has(el2?.type)) glisser.prisV = -p.y - api.lire().boiteObstacle(el2).y0;   // élévation : on monte / descend
    }
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    if (brouillon && vue === 'plan') {
      if (brouillon.type === 'mur') { if (brouillon.points.length) { brouillon.courant = pointMurCrayon(e); dessiner(); } return; }
      brouillon.courant = pointAimante(e, e.altKey); dessiner(); return;
    }
    if (glisser?.annot) {
      const a = annotations().find((x) => x.id === glisser.annot);
      if (!a) return;
      if (!glisser.actif && Math.hypot(e.clientX - glisser.x0, e.clientY - glisser.y0) < 4) return;
      glisser.actif = true;
      const p = pointSvg(e), dx = Math.round((p.x - glisser.p0.x) / 10) * 10, dy = Math.round((p.y - glisser.p0.y) / 10) * 10;
      a.p = JSON.parse(glisser.depart).map((q) => [q[0] + dx, q[1] + dy]);
      dessiner(); return;
    }
    if (!glisser) return;
    if (glisser.sommet !== undefined) {
      glisser.actif = true;
      const p = pointSvg(e);
      if (api.deplacerSommet(glisser.sommet, [p.x, p.y], e.altKey)) dessiner();
      return;
    }
    if (!glisser.actif && Math.hypot(e.clientX - glisser.x0, e.clientY - glisser.y0) < 5) return;
    glisser.actif = true;
    if (!glisser.id) {                 // déplacer la feuille
      const k = glisser.cadre0[2] / svg.clientWidth;
      cadre = [glisser.cadre0[0] - (e.clientX - glisser.x0) * k, glisser.cadre0[1] - (e.clientY - glisser.y0) * k, glisser.cadre0[2], glisser.cadre0[3]];
      cadreAuto = false;
      svg.setAttribute('viewBox', cadre.join(' '));
      return;
    }
    if (glisser.copier && !glisser.copie) {          // la copie part de la place de l'original
      glisser.copie = true;
      const nid = api.copierPourGlisser(glisser.id);
      if (nid) glisser.id = nid;
    }
    svg.classList.add('glisse');
    svg.classList.toggle('glisse-copie', !!glisser.copie);
    const objet = api.trouver(glisser.id);
    if (!objet) return;
    // pose libre sur le sol : avec Maj, ou tout seul quand on l'emmène loin des murs (au milieu de la cuisine)
    if (vue === 'plan' && !OUV.has(objet.type) && (e.shiftKey || api.auSol(objet, distanceMur(e)))) {
      const p = pointSvg(e), [dx, dy] = glisser.decal || [0, 0];
      if (api.glisserLibre(objet, p.x - dx, p.y - dy)) { glisser.decal = glisser.decal || [0, 0]; api.apercu(); dessiner(); }
      return;
    }
    glisser.decal = null;
    let bouge = false;
    if (vue !== 'plan' && glisser.prisV !== undefined && OBST.has(objet.type)) {   // élévation : hauteur de l'obstacle
      const p = pointSvg(e);
      bouge = api.hauteurObstacle(objet, -p.y - glisser.prisV);
    }
    const l = leLong(e, OUV.has(objet.type) && vue === 'plan');
    if (l.mur !== glisser.murPrec && glisser.murPrec !== undefined && OUV.has(objet.type)) glisser.ecart = (+objet.largeur || 0) / 2;   // nouveau mur : la souris au milieu
    glisser.murPrec = l.mur;
    const a = l.le_long - glisser.ecart + (+objet.largeur || 0) / 2;   // milieu de l'élément
    if (api.glisserVers(objet, l.mur, a) || bouge) { api.apercu(); dessiner(); }
  });
  svg.addEventListener('pointerup', () => {
    if (brouillon && brouillon.type !== 'mur') {
      const b = brouillon; brouillon = null;
      const [p0] = b.points, p1 = b.courant;
      if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 30) ajouterAnnotation({ type: b.type, p: [p0, p1], sorte: b.type === 'zone' ? b.sorte : undefined });
      else dessiner();
      return;
    }
    if (glisser?.annot) { const g = glisser; glisser = null; if (g.actif) api.changer(); return; }
    const g = glisser;
    glisser = null;
    svg.classList.remove('glisse', 'glisse-copie');
    if (!g) return;
    if (g.sommet !== undefined) { if (g.actif) api.finSommet(); return; }
    if (g.actif && g.id) { api.fin(g.id); return; }
    if (!g.actif) { if (!g.id && g.mur) api.selectionnerMur(g.mur); else api.selectionner(g.id); }
  });
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = pointSvg(e), k = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    cadre = [p.x - (p.x - cadre[0]) * k, p.y - (p.y - cadre[1]) * k, cadre[2] * k, cadre[3] * k];
    cadreAuto = false;
    svg.setAttribute('viewBox', cadre.join(' '));
  }, { passive: false });
  svg.addEventListener('dblclick', (e) => {
    if (brouillon?.type === 'mur') { finirMurs(); return; }
    const annot = e.target.closest('[data-annot]');
    if (annot) {                                  // modifier le texte d'une annotation
      const a = annotations().find((x) => x.id === annot.getAttribute('data-annot'));
      if (a && (a.type === 'texte' || a.type === 'zone')) {
        const t = window.prompt(a.type === 'texte' ? 'Texte :' : 'Nom de l\'objet :', a.texte || NOMS_ZONES[a.sorte] || '');
        if (t !== null) { a.texte = t.trim().slice(0, 120); if (a.type === 'texte' && !a.texte) annotations().splice(annotations().indexOf(a), 1); api.changer(); dessiner(); }
      }
      return;
    }
    if (outil === 'selection' && !e.target.closest('[data-id]')) { cadreAuto = true; dessiner(); }
  });
  document.querySelectorAll('#p2-outils button').forEach((b) => b.addEventListener('click', () => changerOutil(b.dataset.outil)));
  document.addEventListener('keydown', (e) => {
    if (!visible || vue !== 'plan' || e.target.closest?.('input, select, textarea')) return;
    if (e.key === 'Escape') { if (brouillon || outil !== 'selection') { e.stopPropagation(); changerOutil('selection'); } return; }
    if (outil === 'mur' && brouillon?.type === 'mur' && brouillon.points.length && !e.ctrlKey && !e.metaKey) {
      if (/^[0-9]$/.test(e.key) || ((e.key === ',' || e.key === '.') && !/[.,]/.test(saisie))) {      // longueur au clavier
        saisie = (saisie + e.key).slice(0, 7); brouillon.angleLibre = e.altKey;
        e.preventDefault(); e.stopImmediatePropagation(); majAideSaisie(); dessiner(); return;
      }
      const FLECHES = { ArrowRight: 0, ArrowDown: Math.PI / 2, ArrowLeft: Math.PI, ArrowUp: -Math.PI / 2 };
      if (e.key in FLECHES) {                    // direction du mur au clavier
        brouillon.direction = FLECHES[e.key];
        e.preventDefault(); e.stopImmediatePropagation(); majAideSaisie(); dessiner(); return;
      }
      if (e.key === 'Backspace') {
        if (saisie) saisie = saisie.slice(0, -1);
        else if (brouillon.points.length > 1) brouillon.points.pop();
        e.preventDefault(); e.stopImmediatePropagation(); majAideSaisie(); dessiner(); return;
      }
      if (e.key === 'Enter' && saisie) {
        const q = pointSaisi();
        saisie = '';
        if (q) {
          const p0 = brouillon.points[0];
          const ferme = brouillon.points.length > 2 && Math.hypot(q[0] - p0[0], q[1] - p0[1]) < 30;
          brouillon.points.push(ferme ? [...p0] : q);
          delete brouillon.direction;
          if (ferme) { finirMurs(); e.preventDefault(); return; }
        }
        e.preventDefault(); e.stopImmediatePropagation(); majAideSaisie(); dessiner(); return;
      }
    }
    if (e.key === 'Enter' && brouillon?.type === 'mur') { finirMurs(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && annotChoisie) {
      const l = annotations(), i = l.findIndex((a) => a.id === annotChoisie);
      if (i >= 0) { l.splice(i, 1); annotChoisie = null; api.changer(); dessiner(); e.preventDefault(); e.stopImmediatePropagation(); }
    }
  }, true);
  document.querySelectorAll('#p2-vues button').forEach((b) => b.addEventListener('click', () => {
    vue = b.dataset.v; cadreAuto = true;
    if (vue !== 'plan') api.choisirMurTravail(vue);       // l'élévation d'un mur : on travaille sur ce mur
    dessiner();
  }));
  $('p2-mur-travail').addEventListener('change', (e) => api.choisirMurTravail(e.target.value));
  $('p2-ajuster').addEventListener('click', () => { cadreAuto = true; dessiner(); });
  $('p2-imprimer').addEventListener('click', imprimer);
}

function imprimer() {
  const ctx = api.lire();
  const zone = $('impression');
  zone.innerHTML = '';
  const garder = vue, auto = cadreAuto;
  const titres = { plan: 'Plan', A: 'Élévation du mur A', B: 'Élévation du mur B', C: 'Élévation du mur C',
                   D: 'Élévation du mur D', I: 'Élévation de l\'îlot' };
  GEO = ctx.geom;
  for (const v of ['plan', ...ctx.murs]) {
    vue = v; cadreAuto = true; dessiner();
    const page = document.createElement('div');
    page.className = 'page-plan page-2d';
    page.innerHTML = `<h3>${titres[v]} — ${ctx.etat.nom || 'Sans nom'}${ctx.etat.client ? ' · ' + ctx.etat.client : ''}</h3>
      <p>Cotes en millimètres · pieds ${fmt(ctx.etat.h_pieds)} · plan de travail ${fmt(ctx.epComptoir())} · haut des caissons hauts ${fmt(ctx.hautDesHauts())}</p>`;
    page.appendChild($('p2-svg').cloneNode(true));
    zone.appendChild(page);
  }
  vue = garder; cadreAuto = auto; dessiner();
  window.print();
}

export function initPlan2D(fonctions) {
  api = fonctions;
  brancher();
}

export function montrerPlan2D(oui) {
  visible = oui;
  $('plan2d').classList.toggle('cache', !oui);
  if (oui) { cadreAuto = true; dessiner(); }
}

export function rafraichirPlan2D() { dessiner(); }
