// Onglet « Rapport de production » : choix de la période (1 à 12 mois), aperçu et PDF.
// Les chiffres viennent du moteur (journal des exports pour l'atelier) ; ici on affiche seulement.
const $ = (id) => document.getElementById(id);
const fmt = (n, d = 1) => Number(n).toLocaleString('fr-CA', { maximumFractionDigits: d });
const pc = (v) => `${fmt(v, v >= 10 || v === 0 ? 0 : 1)} %`;
const COUL_TYPES = { bas: '#2563eb', tiroirs: '#0f766e', haut: '#d97706', colonne: '#7c3aed' };
const COUL_MAT = ['#2563eb', '#0f766e', '#d97706', '#7c3aed', '#db2777', '#4b5563'];
const ATELIER_CLE = 'cuisine3d.atelier';

let visible = false;
let numero = 0;
let minuterie = null;

const moisTexte = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
function decaler(nbMois) {
  const d = new Date();
  return moisTexte(new Date(d.getFullYear(), d.getMonth() + nbMois, 1));
}
function nbMois(debut, fin) {
  const [a1, m1] = debut.split('-').map(Number);
  const [a2, m2] = fin.split('-').map(Number);
  return (a2 - a1) * 12 + (m2 - m1) + 1;
}
const echapper = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function demande() {
  return { debut: $('rp-debut').value, fin: $('rp-fin').value, atelier: $('rp-atelier').value.trim() };
}

// Vérification immédiate (le moteur vérifie aussi, c'est lui qui décide)
function erreurPeriode(d) {
  if (!d.debut || !d.fin) return 'Choisir le mois de début et le mois de fin.';
  const n = nbMois(d.debut, d.fin);
  if (n < 1) return 'Le mois de fin doit être après le mois de début (ou le même mois).';
  if (n > 12) return `Période de ${n} mois : 12 mois au maximum.`;
  return '';
}

function choisirRaccourci(n) {
  $('rp-fin').value = decaler(0);
  $('rp-debut').value = decaler(-(n - 1));
  document.querySelectorAll('.rp-raccourcis button').forEach((b) => b.classList.toggle('actif', +b.dataset.mois === n));
  planifier();
}

function planifier() {
  clearTimeout(minuterie);
  minuterie = setTimeout(calculer, 150);
}

async function calculer() {
  const d = demande();
  const err = erreurPeriode(d);
  $('rp-erreur').textContent = err;
  $('rp-erreur').classList.toggle('cache', !err);
  $('rp-pdf').disabled = !!err;
  if (err) return;
  const n = ++numero;
  try {
    const rep = await fetch('/api/rapport', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(d) });
    const s = await rep.json();
    if (!rep.ok) throw new Error(s.erreur || `Erreur ${rep.status}`);
    if (n === numero) afficher(s);
  } catch (e) {
    $('rp-erreur').textContent = e.message;
    $('rp-erreur').classList.remove('cache');
  }
}

function tuile(valeur, libelle, detail, cls = '') {
  return `<div class="rp-tuile ${cls}"><span>${libelle}</span><b>${valeur}</b><small>${detail}</small></div>`;
}

function barre100(m) {
  const parts = [[m.pct_utilise, 'u', 'Pièces'], [m.pct_chute_conservee, 'c', 'Chutes réutilisables'], [m.pct_perte, 'p', 'Perte']];
  return `<div class="rp-barre100">${parts.map(([v, c, t]) =>
    `<i class="${c}" style="width:${v}%" title="${t} : ${pc(v)}">${v >= 14 ? pc(v) : ''}</i>`).join('')}</div>`;
}

function afficher(s) {
  const t = s.total;
  $('rp-titre').textContent = `Production : ${s.libelle} (${s.nb_mois} mois)`;
  const vide = !s.nb_projets;
  $('rp-vide').classList.toggle('cache', !vide);
  $('rp-contenu').classList.toggle('cache', vide);
  $('rp-tuiles').innerHTML =
    tuile(s.nb_projets, 'Projets fabriqués', 'exportés pour l\'atelier') +
    tuile(s.nb_caissons, 'Caissons produits', `${fmt(s.nb_caissons / s.nb_mois)} par mois en moyenne`) +
    tuile(t.panneaux, 'Panneaux consommés', `${fmt(t.surface_panneaux_m2)} m² de panneaux`) +
    tuile(pc(t.pct_utilise), 'Matière utilisée', `${fmt(t.surface_pieces_m2)} m² de pièces`, 'bleu') +
    tuile(pc(t.pct_chute_totale), 'Chute totale', `dont ${pc(t.pct_chute_conservee)} réutilisable`, 'ambre');
  if (vide) return;

  // caissons par mois (barres verticales)
  const maxi = Math.max(1, ...s.par_mois.map((p) => p.caissons));
  $('rp-mois').innerHTML = s.par_mois.map((p) => `
    <div class="rp-col" title="${p.libelle} : ${p.projets} projet(s), ${p.caissons} caissons, ${p.panneaux} panneaux">
      <span class="v">${p.caissons || ''}</span>
      <i style="height:${p.caissons / maxi * 100}%"></i>
      <span class="m">${s.par_mois.length > 6 ? p.libelle.split(' ')[0] : p.libelle}</span>
    </div>`).join('');

  // caissons par type (barres horizontales)
  const maxT = Math.max(1, ...s.caissons_par_type.map((x) => x.nombre));
  $('rp-types').innerHTML = s.caissons_par_type.map((x) => `
    <div class="rp-ligne"><span>${echapper(x.nom)}</span>
      <div class="rp-piste"><i style="width:${x.nombre / maxT * 100}%;background:${COUL_TYPES[x.code] || '#4b5563'}"></i></div>
      <b>${x.nombre} · ${pc(x.pct)}</b></div>`).join('');

  $('rp-global').innerHTML = barre100(t) +
    `<div class="rp-legende"><span><i class="u"></i>Pièces ${pc(t.pct_utilise)}</span>` +
    `<span><i class="c"></i>Chutes réutilisables ${pc(t.pct_chute_conservee)}</span>` +
    `<span><i class="p"></i>Perte ${pc(t.pct_perte)}</span></div>`;

  // matière par type de panneau
  $('rp-materiaux').innerHTML = `<table><thead><tr><th>Matériau</th><th class="n">Panneaux</th><th class="n">m²</th>
    <th class="n">Part</th><th>Pièces / chutes / perte</th><th class="n">Chute totale</th></tr></thead><tbody>
    ${s.materiaux.map((m, i) => `<tr><td><i class="pastille-mat" style="background:${COUL_MAT[i % COUL_MAT.length]}"></i>${echapper(m.nom)}</td>
      <td class="n">${m.panneaux}</td><td class="n">${fmt(m.surface_panneaux_m2)}</td><td class="n">${pc(m.part_surface)}</td>
      <td class="barre">${barre100(m)}</td><td class="n">${pc(m.pct_chute_totale)}</td></tr>`).join('')}
    <tr class="total"><td>Total</td><td class="n">${t.panneaux}</td><td class="n">${fmt(t.surface_panneaux_m2)}</td><td class="n">100 %</td>
      <td class="barre">${barre100(t)}</td><td class="n">${pc(t.pct_chute_totale)}</td></tr></tbody></table>` +
    (s.chants.length ? `<p class="rp-chants">Chants posés : ${s.chants.map((c) => `${fmt(c.epaisseur)} mm : ${fmt(c.metres)} m`).join(' · ')}</p>` : '');
}

async function telecharger() {
  const d = demande();
  if (erreurPeriode(d)) return;
  const b = $('rp-pdf');
  const texte = b.innerHTML;
  b.textContent = 'Préparation…';
  b.disabled = true;
  try {
    try { localStorage.setItem(ATELIER_CLE, d.atelier); } catch (e) { /* sans importance */ }
    const rep = await fetch('/api/rapport_pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(d) });
    if (!rep.ok) throw new Error((await rep.json()).erreur);
    const url = URL.createObjectURL(await rep.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = d.debut === d.fin ? `rapport_production_${d.debut}.pdf` : `rapport_production_${d.debut}_a_${d.fin}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) {
    $('rp-erreur').textContent = `PDF impossible : ${e.message}`;
    $('rp-erreur').classList.remove('cache');
  } finally {
    b.innerHTML = texte;
    b.disabled = false;
  }
}

export function initRapport() {
  $('rp-debut').value = decaler(-5);
  $('rp-fin').value = decaler(0);
  try { $('rp-atelier').value = localStorage.getItem(ATELIER_CLE) || ''; } catch (e) { /* sans importance */ }
  ['rp-debut', 'rp-fin'].forEach((id) => $(id).addEventListener('change', () => {
    document.querySelectorAll('.rp-raccourcis button').forEach((b) => b.classList.remove('actif'));
    planifier();
  }));
  document.querySelectorAll('.rp-raccourcis button').forEach((b) =>
    b.addEventListener('click', () => choisirRaccourci(+b.dataset.mois)));
  $('rp-pdf').addEventListener('click', telecharger);
}

async function listerAutomatiques() {
  try {
    const rep = await fetch('/api/rapports');
    const noms = await rep.json();
    if (!rep.ok) throw new Error(noms.erreur);
    const libelle = (n) => {
      const an = n.match(/annuel_(\d{4})/);
      if (an) return `Rapport annuel ${an[1]}`;
      const [a, m] = n.match(/(\d{4})-(\d{2})/).slice(1).map(Number);
      return `Rapport mensuel : ${new Date(a, m - 1, 1).toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' })}`;
    };
    $('rp-auto').innerHTML = noms.length
      ? noms.slice(0, 15).map((n) => `<a href="/api/rapport_fichier?nom=${encodeURIComponent(n)}" target="_blank" rel="noopener"
          class="${n.includes('annuel') ? 'annuel' : ''}">${libelle(n)}</a>`).join('')
      : '<span class="rp-auto-vide">Pas encore de rapport automatique : le premier sera créé après la fin du premier mois de production.</span>';
  } catch (e) {
    $('rp-auto').textContent = `Liste impossible : ${e.message}`;
  }
}

export function montrerRapport(oui) {
  visible = oui;
  $('rapport').classList.toggle('cache', !oui);
  if (oui) { calculer(); listerAutomatiques(); }
}
