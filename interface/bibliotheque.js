// Bibliothèque de caissons : modèles standard (d'après les règles de l'atelier) et modèles personnalisés.
// Un clic sur un modèle l'ajoute à la cuisine ; un caisson réglé à la main peut devenir un modèle.
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString('fr-CA', { maximumFractionDigits: 1 });
const echapper = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let api = null;          // fonctions fournies par app.js
let donnees = null;      // { categories, standards, personnels }
let onglet = 'standards';
let categorie = 'tous';

async function charger() {
  const rep = await fetch('/api/bibliotheque');
  const d = await rep.json();
  if (!rep.ok) throw new Error(d.erreur || `Erreur ${rep.status}`);
  donnees = d;
}

// Petit dessin de face du caisson, à l'échelle
function dessin(v) {
  const L = +v.largeur || 600, H = +v.hauteur || 720;
  const e = Math.min(96 / L, 84 / H), w = L * e, h = H * e, x = (120 - w) / 2, y = (96 - h) / 2;
  const t = [`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" class="bi-corps"/>`];
  const ligne = (x1, y1, x2, y2) => t.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  const poignee = (px, py, vertical = true) => t.push(vertical
    ? `<line class="bi-poignee" x1="${px}" y1="${py - 5}" x2="${px}" y2="${py + 5}"/>`
    : `<line class="bi-poignee" x1="${px - 7}" y1="${py}" x2="${px + 7}" y2="${py}"/>`);
  if (v.type === 'angle_bas' || v.type === 'angle_haut') {       // en L : deux portes pliantes
    const P = +v.profondeur || 560, k = Math.max(0.2, Math.min(0.8, (L - P) / L));
    ligne(x + w * (1 - k), y, x + w * (1 - k), y + h);
    t.push(`<rect x="${x}" y="${y}" width="${w * (1 - k)}" height="${h}" class="bi-cache"/>`);
    poignee(x + w - 5, v.type === 'angle_haut' ? y + h - 10 : y + 12);
  } else if (v.type === 'aveugle_bas' || v.type === 'aveugle_haut') {   // partie cachée, fileur, porte
    const wp = (+v.largeur_porte || 450) * e, wf = (+v.fileur || 50) * e;
    t.push(`<rect x="${x}" y="${y}" width="${w - wp - wf}" height="${h}" class="bi-cache"/>`);
    ligne(x + w - wp - wf, y, x + w - wp - wf, y + h); ligne(x + w - wp, y, x + w - wp, y + h);
    poignee(x + w - 5, v.type === 'aveugle_haut' ? y + h - 10 : y + 12);
  } else if (v.type === 'tiroirs') {
    const n = Math.max(1, +v.tiroirs || 3);
    for (let i = 1; i < n; i++) ligne(x, y + (h * i) / n, x + w, y + (h * i) / n);
    for (let i = 0; i < n; i++) poignee(x + w / 2, y + (h * i) / n + 6, false);
  } else if (v.type === 'haut' && v.ouverture === 'relevante') {
    poignee(x + w / 2, y + h - 5, false);
    t.push(`<path class="bi-sens" d="M${x + w / 2} ${y + h * 0.65} v${-h * 0.35} m-4 4 l4 -4 l4 4"/>`);
  } else {
    const n = Math.max(1, +v.portes || 1);
    for (let i = 1; i < n; i++) ligne(x + (w * i) / n, y, x + (w * i) / n, y + h);
    for (let i = 0; i < n; i++) {
      const droite = n === 1 || i % 2 === 0;
      const px = x + (w * i) / n + (droite ? w / n - 5 : 5);
      poignee(px, v.type === 'haut' ? y + h - 10 : y + 12);
    }
  }
  if (v.evier && v.evier !== 'aucun') {
    t.push(`<path class="bi-evier" d="M${x + w * 0.2} ${y - 1} h${w * 0.6}"/>`);
    t.push(`<path class="bi-evier" d="M${x + w * 0.5} ${y - 1} v-8 h6"/>`);
  }
  return `<svg viewBox="0 0 120 96" aria-hidden="true">${t.join('')}</svg>`;
}

function details(v) {
  const p = [`${fmt(v.largeur)} × ${fmt(v.hauteur ?? '')} × ${fmt(v.profondeur ?? '')}`];
  if (v.type === 'angle_bas' || v.type === 'angle_haut') return `${fmt(v.largeur)} + ${fmt(v.largeur2 || v.largeur)} × ${fmt(v.hauteur ?? '')} · en L`;
  if (v.type === 'aveugle_bas' || v.type === 'aveugle_haut') p.push(`porte ${fmt(v.largeur_porte)}`);
  else if (v.type === 'tiroirs') p.push(`${v.tiroirs} tiroir${v.tiroirs > 1 ? 's' : ''}`);
  else if (v.ouverture === 'relevante') p.push('relevante');
  else if (v.portes) p.push(`${v.portes} porte${v.portes > 1 ? 's' : ''}`);
  return p.join(' · ');
}

function rendre() {
  if (!donnees) return;
  const recherche = $('bi-recherche').value.trim().toLowerCase();
  document.querySelectorAll('#bi-onglets button').forEach((b) => b.classList.toggle('actif', b.dataset.onglet === onglet));
  document.querySelectorAll('#bi-categories button').forEach((b) => b.classList.toggle('actif', b.dataset.cat === categorie));
  $('bi-nb-perso').textContent = donnees.personnels.length;
  $('bi-enregistrer').classList.toggle('cache', onglet !== 'personnels');
  majZoneEnregistrer();
  const liste = (onglet === 'standards' ? donnees.standards : donnees.personnels)
    .filter((m) => categorie === 'tous' || m.categorie === categorie)
    .filter((m) => !recherche || `${m.nom} ${details(m.valeurs)}`.toLowerCase().includes(recherche));
  const grille = $('bi-grille');
  grille.innerHTML = '';
  if (!liste.length) {
    grille.innerHTML = `<p class="bi-vide">${onglet === 'personnels' && !donnees.personnels.length
      ? 'Aucun modèle personnalisé pour l\'instant. Règle un caisson comme tu veux dans la cuisine, sélectionne-le, puis enregistre-le ici.'
      : 'Aucun modèle ne correspond.'}</p>`;
    return;
  }
  for (const m of liste) {
    const carte = document.createElement('div');
    carte.className = 'bi-carte';
    carte.innerHTML = `<button type="button" class="bi-ajouter" title="Ajouter « ${echapper(m.nom)} » à la cuisine">
        ${dessin(m.valeurs)}<b>${echapper(m.nom)}</b><span>${echapper(details(m.valeurs))}</span></button>`;
    carte.querySelector('.bi-ajouter').addEventListener('click', () => {
      api.ajouter(m.valeurs);
      fermer();
      api.message(`${m.nom} ajouté. Tu peux le modifier dans l'inspecteur.`, 'ok');
    });
    if (!m.standard) {
      const sup = document.createElement('button');
      sup.type = 'button'; sup.className = 'bi-supprimer'; sup.title = `Supprimer le modèle « ${m.nom} »`;
      sup.setAttribute('aria-label', sup.title);
      sup.innerHTML = '<svg class="ic" viewBox="0 0 20 20"><path d="M5 6h10M8 6V4h4v2M6.5 6l.8 10h5.4l.8-10"/></svg>';
      sup.addEventListener('click', async () => {
        if (!window.confirm(`Supprimer le modèle « ${m.nom} » ? Les cuisines déjà dessinées ne changent pas.`)) return;
        try {
          const rep = await fetch('/api/modele_supprimer', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: m.id }) });
          if (!rep.ok) throw new Error((await rep.json()).erreur);
          await charger(); rendre();
        } catch (e) { api.message(`Suppression impossible : ${e.message}`, 'err'); }
      });
      carte.appendChild(sup);
    }
    grille.appendChild(carte);
  }
}

function majZoneEnregistrer() {
  const c = api.selectionCaisson();
  $('bi-sel').textContent = c ? `${c.repere} · ${details(c)}` : 'aucun caisson sélectionné';
  $('bi-nom').disabled = !c; $('bi-ok').disabled = !c;
}

async function enregistrer() {
  const c = api.selectionCaisson();
  if (!c) return;
  const nom = $('bi-nom').value.trim();
  if (!nom) { $('bi-nom').focus(); api.message('Donne un nom au modèle.', 'err'); return; }
  const existe = donnees.personnels.some((m) => m.nom.toLowerCase() === nom.toLowerCase());
  if (existe && !window.confirm(`Un modèle « ${nom} » existe déjà. Le remplacer ?`)) return;
  try {
    const rep = await fetch('/api/modele', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nom, valeurs: c }) });
    const d = await rep.json();
    if (!rep.ok) throw new Error(d.erreur);
    await charger();
    categorie = 'tous'; rendre();
    api.message(`Modèle « ${d.nom} » enregistré dans la bibliothèque.`, 'ok');
  } catch (e) { api.message(`Modèle non enregistré : ${e.message}`, 'err'); }
}

function nomPropose(c) {
  const t = { bas: 'Bas', tiroirs: 'Tiroirs', haut: 'Haut', colonne: 'Colonne' }[c.type] || 'Caisson';
  const plus = c.type === 'tiroirs' ? ` · ${c.tiroirs} tiroirs` : c.ouverture === 'relevante' ? ' relevant'
    : c.evier && c.evier !== 'aucun' ? ' évier' : ` · ${c.portes} porte${c.portes > 1 ? 's' : ''}`;
  return `${t} ${fmt(c.largeur)}${plus} (perso)`;
}

export async function ouvrirBibliotheque(versPerso = false) {
  onglet = versPerso ? 'personnels' : onglet;
  categorie = 'tous';
  $('bi-fond').classList.remove('cache');
  const c = api.selectionCaisson();
  $('bi-nom').value = versPerso && c ? nomPropose(c) : '';
  try { await charger(); } catch (e) { api.message(`Bibliothèque illisible : ${e.message}`, 'err'); }
  rendre();
  (versPerso ? $('bi-nom') : $('bi-recherche')).focus();
}

function fermer() { $('bi-fond').classList.add('cache'); }

export function initBibliotheque(fonctions) {
  api = fonctions;
  $('b-bibliotheque').addEventListener('click', () => ouvrirBibliotheque(false));
  $('bi-fermer').addEventListener('click', fermer);
  $('bi-fond').addEventListener('click', (e) => { if (e.target === $('bi-fond')) fermer(); });
  $('bi-fond').addEventListener('keydown', (e) => { if (e.key === 'Escape') fermer(); });
  document.querySelectorAll('#bi-onglets button').forEach((b) => b.addEventListener('click', () => { onglet = b.dataset.onglet; rendre(); }));
  document.querySelectorAll('#bi-categories button').forEach((b) => b.addEventListener('click', () => { categorie = b.dataset.cat; rendre(); }));
  $('bi-recherche').addEventListener('input', rendre);
  $('bi-ok').addEventListener('click', enregistrer);
  $('bi-nom').addEventListener('keydown', (e) => { if (e.key === 'Enter') enregistrer(); });
}
