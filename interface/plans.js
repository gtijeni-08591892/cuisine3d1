// Vue interactive des plans de coupe (le calcul est fait par le moteur, ici on dessine).
const $ = (id) => document.getElementById(id);
const fmt = (n, d = 1) => Number(n).toLocaleString('fr-CA', { maximumFractionDigits: d });
const pct = (r) => `${Math.round(r * 100)} %`;
const COULEURS = ['#cfe3f7', '#d9efd9', '#f8e3c4', '#e6dcf5', '#f6d6dc', '#d3eeea', '#efe8c6', '#dde3ea',
                  '#f3d9c8', '#d8e8c7', '#e3d3e8', '#cde6f0'];
const SVGNS = 'http://www.w3.org/2000/svg';

let lireProjet = null;
let changerEpaisseur = () => {};
const texteOutil = (p) => p.outil === 'cnc' ? `CNC, fraise ${fmt(p.trait_scie)} mm` : `scie, disque ${fmt(p.trait_scie)} mm`;
let plans = null;
let matCourant = null;
let panneauCourant = 1;
let repereSurligne = null;
let visible = false;
let minuterie = null, numero = 0;

function el(nom, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, nom);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

// Taille de texte qui tient dans la largeur disponible (approximation : 0,56 × taille par caractère)
function tailleQuiTient(texte, largeurDispo, voulue, min = 18) {
  const t = Math.min(voulue, largeurDispo / (Math.max(texte.length, 1) * 0.56));
  return t >= min ? t : null;
}

function couleur(repere) { return COULEURS[(repere - 1) % COULEURS.length]; }

// Dessin d'un panneau en SVG (x = longueur du panneau, y = largeur)
function dessinPanneau(mat, p, { vignette = false } = {}) {
  const haut = !vignette && mat.veinage ? 80 : 20;
  const svg = el('svg', { viewBox: `-20 -${haut} ${mat.longueur + 40} ${mat.largeur + haut + 20}`,
                          preserveAspectRatio: 'xMidYMid meet' });
  {                                         // hachures rouges des encoches (aussi dans les vignettes)
    const d0 = el('defs', {}, svg);
    const he = el('pattern', { id: 'hach-encoche', width: 30, height: 30, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, d0);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 30, stroke: '#e3a49c', 'stroke-width': 8 }, he);
  }
  if (!vignette) {
    const defs = el('defs', {}, svg);
    const motif = el('pattern', { id: 'hachures', width: 60, height: 60, patternUnits: 'userSpaceOnUse',
                                  patternTransform: 'rotate(45)' }, defs);
    el('rect', { width: 60, height: 60, fill: '#f1efe9' }, motif);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 60, stroke: '#d6d2c8', 'stroke-width': 14 }, motif);
  }
  el('rect', { x: 0, y: 0, width: mat.longueur, height: mat.largeur, fill: '#e9e4d8', stroke: '#8a877f',
               'stroke-width': vignette ? 12 : 6, rx: 4 }, svg);
  const rog = plans.rognage;
  el('rect', { x: rog, y: rog, width: mat.longueur - 2 * rog, height: mat.largeur - 2 * rog, fill: 'none',
               stroke: '#b9b4a8', 'stroke-dasharray': '30 20', 'stroke-width': 3 }, svg);
  if (!vignette) {
    for (const c of p.chutes) {
      const g = el('g', {}, svg);
      el('rect', { x: c.x, y: c.y, width: c.longueur, height: c.largeur, fill: 'url(#hachures)',
                   stroke: '#c9c4b8', 'stroke-width': 3 }, g);
      const texte = `chute ${fmt(c.longueur, 0)} × ${fmt(c.largeur, 0)}`;
      const fs = c.largeur > 60 ? tailleQuiTient(texte, c.longueur * 0.9, Math.min(60, c.largeur * 0.3), 22) : null;
      if (fs) {
        const t = el('text', { x: c.x + c.longueur / 2, y: c.y + c.largeur / 2, 'text-anchor': 'middle',
                               'dominant-baseline': 'middle', 'font-size': fs, fill: '#8a877f' }, g);
        t.textContent = texte;
      }
    }
  }
  for (const a of p.pieces) {
    const g = el('g', { class: 'pc', 'data-repere': a.repere }, svg);
    el('rect', { x: a.x, y: a.y, width: a.longueur, height: a.largeur, fill: couleur(a.repere),
                 stroke: '#55524b', 'stroke-width': vignette ? 6 : 4 }, g);
    for (const [i, e] of (a.encoches || []).entries()) {   // encoche (poteau, poutre, coffrage) : partie à retirer
      el('rect', { x: e.x, y: e.y, width: e.longueur, height: e.largeur, fill: '#ffffff', stroke: 'none' }, g);
      el('rect', { x: e.x, y: e.y, width: e.longueur, height: e.largeur, fill: 'url(#hach-encoche)',
                   stroke: '#c0392b', 'stroke-width': vignette ? 6 : 5 }, g);
      if (!vignette && Math.min(e.longueur, e.largeur) >= 70) {
        const t = el('text', { x: e.x + e.longueur / 2, y: e.y + e.largeur / 2, 'text-anchor': 'middle', 'dominant-baseline': 'middle',
                               'font-size': Math.min(60, Math.min(e.longueur, e.largeur) * 0.4), 'font-weight': 700, fill: '#c0392b' }, g);
        t.textContent = `E${i + 1}`;
      }
    }
    if (!vignette) {
      const petit = Math.min(a.longueur, a.largeur);
      const cx = a.x + a.longueur / 2, cy = a.y + a.largeur / 2;
      const ligne1 = `${a.repere} · ${a.nom}`;
      const ligne2 = `${fmt(a.longueur)} × ${fmt(a.largeur)}${a.tournee ? ' ↻' : ''}`;
      const voulue = Math.max(34, Math.min(110, petit * 0.3));     // chiffres plus gros (lisibilité)
      const fs = petit >= 110 ? Math.min(tailleQuiTient(ligne1, a.longueur * 0.92, voulue) ?? 0,
                                         (tailleQuiTient(ligne2, a.longueur * 0.92, voulue * 0.85) ?? 0) / 0.85) : 0;
      if (fs >= 18 && fs * 2.3 < a.largeur) {
        const t1 = el('text', { x: cx, y: cy - fs * 0.55, 'text-anchor': 'middle', 'font-size': fs,
                                'font-weight': 600, fill: '#23221f' }, g);
        t1.textContent = ligne1;
        const t2 = el('text', { x: cx, y: cy + fs * 0.75, 'text-anchor': 'middle', 'font-size': fs * 0.85,
                                fill: '#4b4943' }, g);
        t2.textContent = ligne2;
      } else {
        const t = el('text', { x: cx, y: cy, 'text-anchor': 'middle', 'dominant-baseline': 'middle',
                               'font-size': Math.max(24, Math.min(60, petit * 0.5)), 'font-weight': 600,
                               fill: '#23221f' }, g);
        t.textContent = a.repere;
        if (a.largeur > a.longueur * 1.6) t.setAttribute('transform', `rotate(-90 ${cx} ${cy})`);
      }
    }
  }
  if (!vignette && mat.veinage) {
    const t = el('text', { x: mat.longueur, y: -22, 'text-anchor': 'end', 'font-size': 48, fill: '#8a6a3f' }, svg);
    t.textContent = 'sens du fil →';
  }
  return svg;
}

function materiauCourant() {
  return plans?.materiaux.find((m) => m.code === matCourant) || plans?.materiaux[0];
}

function rendre() {
  const zoneMat = $('pl-materiaux');
  zoneMat.innerHTML = '';
  if (!plans || !plans.materiaux.length) {
    $('pl-vignettes').innerHTML = '';
    $('pl-entete').innerHTML = '';
    $('pl-dessin').innerHTML = '<p style="color:var(--doux)">Ajoute des caissons pour voir les plans de coupe.</p>';
    $('pl-info').textContent = '';
    return;
  }
  for (const m of plans.materiaux) {
    const b = document.createElement('button');
    b.className = m.code === materiauCourant().code ? 'actif' : '';
    b.innerHTML = `<span></span><span class="nb"></span>`;
    b.firstChild.textContent = m.nom;
    b.lastChild.textContent = `· ${m.panneaux.length} pan.`;
    b.addEventListener('click', () => { matCourant = m.code; panneauCourant = 1; repereSurligne = null; rendre(); });
    zoneMat.appendChild(b);
  }
  const mat = materiauCourant();
  matCourant = mat.code;
  if (panneauCourant > mat.panneaux.length) panneauCourant = 1;

  const vign = $('pl-vignettes');
  vign.innerHTML = '';
  for (const p of mat.panneaux) {
    const d = document.createElement('div');
    d.className = 'vignette' + (p.numero === panneauCourant ? ' actif' : '');
    d.appendChild(dessinPanneau(mat, p, { vignette: true }));
    const leg = document.createElement('div');
    leg.className = 'leg';
    leg.innerHTML = `<span>Panneau ${p.numero}</span><span>${pct(p.rendement)}</span>`;
    d.appendChild(leg);
    d.addEventListener('click', () => { panneauCourant = p.numero; rendre(); });
    vign.appendChild(d);
  }

  const p = mat.panneaux.find((x) => x.numero === panneauCourant);
  const ent = $('pl-entete');
  ent.innerHTML = '';
  const titre = document.createElement('span'); titre.className = 'titre';
  titre.textContent = p ? `${mat.nom} — panneau ${p.numero} / ${mat.panneaux.length}` : mat.nom;
  const stat = document.createElement('span'); stat.className = 'stat';
  stat.textContent = `${fmt(mat.longueur, 0)} × ${fmt(mat.largeur, 0)} mm · ${p ? p.pieces.length + ' pièces · utilisé ' + pct(p.rendement) + ' · ' : ''}`
    + `moyenne du matériau ${pct(mat.rendement)} · ${texteOutil(plans)} · cotes en mm`;
  const nav = document.createElement('span'); nav.className = 'nav';
  const prec = document.createElement('button'); prec.dataset.ic = 'gauche'; prec.textContent = 'Précédent';
  const suiv = document.createElement('button'); suiv.dataset.ic = 'droite'; suiv.textContent = 'Suivant';
  prec.addEventListener('click', () => changer(-1));
  suiv.addEventListener('click', () => changer(1));
  nav.append(prec, suiv);
  ent.append(titre, stat, nav);

  const dessin = $('pl-dessin');
  dessin.innerHTML = '';
  if (p) {
    const svg = dessinPanneau(mat, p);
    dessin.appendChild(svg);
    brancherInteractions(svg, mat);
  }
  appliquerSurlignage();
  rendreInfo(mat);
}

function rendreInfo(mat) {
  const info = $('pl-info');
  info.innerHTML = '';
  if (mat.non_places.length) {
    const a = document.createElement('div');
    a.className = 'alerte';
    a.textContent = `Pièces trop grandes pour ce panneau, non placées : ${mat.non_places.map((n) => `${n.repere} ${n.nom} (${fmt(n.longueur)} × ${fmt(n.largeur)})`).join(', ')}`;
    info.appendChild(a);
  }
  if (repereSurligne) {
    const toutes = mat.panneaux.flatMap((p) => p.pieces.filter((a) => a.repere === repereSurligne).map(() => p.numero));
    const ex = mat.panneaux.flatMap((p) => p.pieces).find((a) => a.repere === repereSurligne);
    if (ex) {
      const d = document.createElement('div');
      const panneaux = [...new Set(toutes)];
      d.innerHTML = `<b></b> <span></span>`;
      d.firstChild.textContent = `Pièce ${ex.repere} · ${ex.nom}`;
      d.lastChild.textContent = `— ${fmt(ex.longueur)} × ${fmt(ex.largeur)} · ${toutes.length} au total · `
        + `panneau${panneaux.length > 1 ? 'x' : ''} ${panneaux.join(', ')} · caissons ${ex.caissons}`;
      info.appendChild(d);
      return;
    }
  }
  if (!mat.non_places.length) {
    const d = document.createElement('div');
    d.textContent = 'Survole une pièce pour voir ses détails ; clique dessus pour retrouver toutes les pièces identiques.';
    info.appendChild(d);
  }
}

function appliquerSurlignage() {
  document.querySelectorAll('#plans .pc').forEach((g) => {
    const r = +g.dataset.repere;
    g.classList.toggle('surligne', repereSurligne !== null && r === repereSurligne);
    g.classList.toggle('attenue', repereSurligne !== null && r !== repereSurligne);
  });
}

function brancherInteractions(svg, mat) {
  const bulle = $('pl-bulle');
  const zone = $('plans');
  svg.querySelectorAll('.pc').forEach((g) => {
    const p = mat.panneaux.find((x) => x.numero === panneauCourant);
    const idx = [...svg.querySelectorAll('.pc')].indexOf(g);
    const a = p.pieces[idx];
    g.addEventListener('mousemove', (e) => {
      const r = zone.getBoundingClientRect();
      bulle.innerHTML = '';
      const b = document.createElement('b'); b.textContent = `${a.repere} · ${a.nom}`;
      bulle.append(b, document.createElement('br'),
        `${fmt(a.longueur)} × ${fmt(a.largeur)} mm${a.tournee ? ' (tournée)' : ''}`, document.createElement('br'),
        `Position : x ${fmt(a.x)} · y ${fmt(a.y)}`, document.createElement('br'), `Caissons : ${a.caissons}`);
      for (const [i, e] of (a.encoches || []).entries()) {
        const s = document.createElement('span'); s.className = 'bulle-encoche'; s.textContent = `✂ E${i + 1} : ${e.texte}`;
        bulle.append(document.createElement('br'), s);
      }
      bulle.style.left = `${Math.min(e.clientX - r.left + 14, r.width - 290)}px`;
      bulle.style.top = `${e.clientY - r.top + 14}px`;
      bulle.classList.remove('cache');
    });
    g.addEventListener('mouseleave', () => bulle.classList.add('cache'));
    g.addEventListener('click', (e) => {
      e.stopPropagation();
      repereSurligne = repereSurligne === a.repere ? null : a.repere;
      appliquerSurlignage();
      rendreInfo(mat);
    });
  });
  svg.addEventListener('click', () => { repereSurligne = null; appliquerSurlignage(); rendreInfo(mat); });
}

function changer(sens) {
  const mat = materiauCourant();
  if (!mat) return;
  panneauCourant = Math.min(mat.panneaux.length, Math.max(1, panneauCourant + sens));
  rendre();
}

async function calculer() {
  const n = ++numero;
  const trait = $('pl-trait').value;
  try {
    const rep = await fetch('/api/optimiser', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...lireProjet(), epaisseur_outil: trait, rotation: $('pl-rotation').checked }) });
    const data = await rep.json();
    if (!rep.ok) throw new Error(data.erreur);
    if (n !== numero) return;
    plans = data;
    rendre();
  } catch (e) {
    $('pl-dessin').textContent = `Optimisation impossible : ${e.message}`;
  }
}

export function rafraichirPlans() {
  if (!visible) return;
  clearTimeout(minuterie);
  minuterie = setTimeout(calculer, 250);
}

export function montrerPlans(oui) {
  visible = oui;
  $('plans').classList.toggle('cache', !oui);
  if (oui) calculer();
}

function imprimer() {
  if (!plans) return;
  const zone = $('impression');
  zone.innerHTML = '';
  const projet = lireProjet();
  for (const mat of plans.materiaux) {
    for (const p of mat.panneaux) {
      const page = document.createElement('div');
      page.className = 'page-plan';
      const h = document.createElement('h3');
      h.textContent = `${projet.nom || 'Projet'} — ${mat.nom} — panneau ${p.numero} / ${mat.panneaux.length}`;
      const info = document.createElement('p');
      info.textContent = `Panneau ${fmt(mat.longueur, 0)} × ${fmt(mat.largeur, 0)} · ${p.pieces.length} pièces · utilisé ${pct(p.rendement)} · `
        + `${texteOutil(plans)} · rognage ${fmt(plans.rognage)} mm${mat.veinage ? ' · fil imposé' : ''}`;
      page.append(h, info, dessinPanneau(mat, p));
      const t = document.createElement('div');
      t.className = 'liste-impr';
      const groupes = new Map();
      for (const a of p.pieces) {
        const g = groupes.get(a.repere) || { ...a, qte: 0 };
        g.qte += 1;
        groupes.set(a.repere, g);
      }
      for (const a of [...groupes.values()].sort((x, y) => x.repere - y.repere)) {
        const L = a.tournee ? a.largeur : a.longueur, W = a.tournee ? a.longueur : a.largeur;   // cotes de la pièce
        const ligne = document.createElement('div');
        const b = document.createElement('b'); b.textContent = `${a.repere}`;
        ligne.append(b, ` ${a.nom} × ${a.qte} — ${fmt(L)} × ${fmt(W)} — ${a.caissons}`);
        for (const [i, e] of (a.encoches || []).entries()) ligne.append(document.createElement('br'), `   ✂ E${i + 1} : ${e.texte}`);
        t.appendChild(ligne);
      }
      page.appendChild(t);
      zone.appendChild(page);
    }
  }
  window.print();
}

async function telechargerPdf() {
  const bouton = $('pl-pdf');
  const texte = bouton.textContent;
  bouton.textContent = 'Préparation…';
  try {
    const projet = lireProjet();
    const rep = await fetch('/api/plans_pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...projet, epaisseur_outil: $('pl-trait').value, rotation: $('pl-rotation').checked }) });
    if (!rep.ok) throw new Error((await rep.json()).erreur);
    const url = URL.createObjectURL(await rep.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `plans_de_coupe_${(projet.nom || 'projet').trim().replace(/[^\w\-]+/g, '_')}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) {
    $('pl-info').textContent = `PDF impossible : ${e.message}`;
  } finally {
    bouton.textContent = texte;
  }
}

// Fichiers de coupe CNC : un DXF par panneau, réunis dans un ZIP (mêmes réglages que les plans)
export async function telechargerCnc(bouton, surErreur, surSucces = () => {}) {
  const texte = bouton.innerHTML;                  // garde l'icône du bouton
  bouton.textContent = 'Préparation…';
  bouton.disabled = true;
  try {
    const projet = lireProjet();
    const rep = await fetch('/api/cnc', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...projet, epaisseur_outil: $('pl-trait').value || projet.epaisseur_outil,
                             rotation: $('pl-rotation').checked }) });
    if (!rep.ok) {
      let msg = `erreur ${rep.status}`;
      try { msg = (await rep.json()).erreur || msg; } catch (e) { /* réponse illisible */ }
      throw new Error(msg);
    }
    const nom = `CNC_${(projet.nom || 'projet').trim().replace(/[^\w\-]+/g, '_')}.zip`;
    const url = URL.createObjectURL(await rep.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = nom;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    const dossier = decodeURIComponent(rep.headers.get('X-Dossier-CNC') || '');
    const nb = rep.headers.get('X-Nb-DXF');
    surSucces(`Fichier CNC prêt : ${nom}${nb ? ` (${nb} fichier${nb > 1 ? 's' : ''} DXF, un par panneau)` : ''}.\n`
      + 'Il est dans ton dossier Téléchargements'
      + (dossier ? `, et les DXF sont aussi dans :\n${dossier}` : '.'));
  } catch (e) {
    surErreur(`Fichier CNC impossible : ${e.message === 'Failed to fetch'
      ? 'le logiciel ne répond pas. Relance « Lancer le logiciel » puis réessaie.' : e.message}`);
  } finally {
    bouton.innerHTML = texte;
    bouton.disabled = false;
  }
}

export function initPlans(lecture, surChangementEpaisseur) {
  lireProjet = lecture;
  if (surChangementEpaisseur) changerEpaisseur = surChangementEpaisseur;
  $('pl-trait').addEventListener('input', () => { changerEpaisseur($('pl-trait').value); rafraichirPlans(); });
  $('pl-rotation').addEventListener('change', rafraichirPlans);
  $('pl-imprimer').addEventListener('click', imprimer);
  $('pl-pdf').addEventListener('click', telechargerPdf);
  $('pl-cnc').addEventListener('click', () => telechargerCnc($('pl-cnc'), (m) => { $('pl-info').textContent = m; },
                                                              (m) => { $('pl-info').textContent = m; }));
  document.addEventListener('keydown', (e) => {
    if (!visible || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowRight') changer(1);
    if (e.key === 'ArrowLeft') changer(-1);
  });
}
