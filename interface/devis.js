// Onglet « Devis » : prix fixe par caisson + options, plan de travail, services, remise et taxes.
// Les prix unitaires sont des paramètres (bouton « Tarifs ») que chaque atelier règle selon son marché.
// Dans un projet, on peut forcer le prix d'une ligne, ajouter des lignes libres et une remise :
// tout est gardé dans etat.devis (enregistré avec le projet, annulable avec Ctrl+Z).
const $ = (id) => document.getElementById(id);
const echapper = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nombre = (v, d = 2) => Number(v).toLocaleString('fr-CA', { minimumFractionDigits: d, maximumFractionDigits: d });

let ctx = null;          // { etat, changer, message, options }
let visible = false;
let tarifs = null, defaut = null, devises = {};
let dernier = null, numero = 0, minuterie = null;

// montant dans la devise du devis (dinar tunisien : 3 décimales)
const argent = (v) => `${nombre(v, dernier?.decimales ?? 2)} ${dernier?.devise || devises[tarifs?.devise]?.symbole || '$'}`;
const reglage = () => {
  const e = ctx.etat();
  if (!e.devis || typeof e.devis !== 'object') e.devis = {};
  e.devis.prix = e.devis.prix || {};
  e.devis.lignes = e.devis.lignes || [];
  return e.devis;
};
const SECTIONS = [['caissons', 'Caissons'], ['equipements', 'Électroménager'], ['plan_travail', 'Plan de travail'],
                  ['services', 'Services'], ['autres', 'Autres']];

async function chargerTarifs() {
  const r = await fetch('/api/tarifs').then((x) => x.json());
  tarifs = r.tarifs; defaut = r.defaut; devises = r.devises || {};
}

function planifier() {
  clearTimeout(minuterie);
  minuterie = setTimeout(calculer, 120);
}

async function calculer() {
  if (!visible) return;
  const n = ++numero;
  try {
    if (!tarifs) await chargerTarifs();
    const rep = await fetch('/api/devis', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify((ctx.donnees || ctx.etat)()) });
    const data = await rep.json();
    if (!rep.ok) throw new Error(data.erreur || `Erreur ${rep.status}`);
    if (n !== numero) return;
    dernier = data;
    rendre();
  } catch (e) {
    $('dv-erreur').textContent = `Devis impossible : ${e.message}`;
    $('dv-erreur').classList.remove('cache');
  }
}

function changer() { ctx.changer(); planifier(); }

function rendre() {
  const d = dernier;
  $('dv-erreur').classList.add('cache');
  const r = reglage();
  $('dv-numero').value = r.numero || d.numero;
  $('dv-date').value = r.date || d.date;
  $('dv-remise').value = r.remise || '';
  $('dv-notes').value = r.notes || '';
  $('dv-entreprise-vide').classList.toggle('cache', !!tarifs?.entreprise?.nom);
  // tableau
  const corps = $('dv-lignes');
  corps.innerHTML = '';
  for (const [cle, titre] of SECTIONS) {
    const liste = d.lignes.filter((l) => l.section === cle);
    if (!liste.length && cle !== 'autres') continue;
    const tr = document.createElement('tr');
    tr.className = 'dv-section';
    tr.innerHTML = `<td colspan="6">${titre}</td>`;
    corps.appendChild(tr);
    for (const l of liste) corps.appendChild(ligneHtml(l));
    if (cle === 'autres') {
      const add = document.createElement('tr');
      add.innerHTML = '<td></td><td colspan="5"><button type="button" class="dv-ajouter">+ Ajouter une ligne (démolition, poignées, transport…)</button></td>';
      add.querySelector('button').addEventListener('click', () => {
        reglage().lignes.push({ texte: 'Nouvelle ligne', quantite: 1, prix: 0 });
        changer();
      });
      corps.appendChild(add);
    }
  }
  // totaux
  const t = $('dv-totaux');
  const lignes = [['Sous-total', d.sous_total]];
  if (d.remise) lignes.push([`Remise ${nombre(d.remise_pct, 0)} %`, -d.remise], ['Total avant taxes', d.base_taxes]);
  for (const x of d.taxes) lignes.push([`${x.nom} (${String(x.taux).replace('.', ',')} %)`, x.montant]);
  t.innerHTML = lignes.map(([a, v]) => `<div><span>${echapper(a)}</span><b>${argent(v)}</b></div>`).join('')
    + `<div class="dv-total"><span>TOTAL</span><b>${argent(d.total)}</b></div>`
    + (d.acompte_pct ? `<p class="dv-acompte">Acompte à la signature (${nombre(d.acompte_pct, 0)} %) : <b>${argent(d.acompte)}</b></p>` : '')
    + `<p class="dv-validite">Valide jusqu'au ${d.valide_jusqu.split('-').reverse().join('/')}</p>`;
}

function ligneHtml(l) {
  const tr = document.createElement('tr');
  const r = reglage();
  if (l.libre !== undefined) {               // ligne ajoutée à la main : tout est modifiable
    const x = r.lignes[l.libre];
    tr.innerHTML = `<td></td><td><input class="dv-texte" type="text" value="${echapper(x.texte)}"></td>
      <td class="n"><input class="dv-q" type="number" min="0" step="1" value="${x.quantite ?? 1}"></td>
      <td class="n"><input class="dv-p" type="number" min="0" step="0.01" value="${x.prix ?? 0}"></td>
      <td class="n"><b>${argent(l.total)}</b></td>
      <td><button type="button" class="dv-suppr" title="Supprimer la ligne">×</button></td>`;
    tr.querySelector('.dv-texte').addEventListener('change', (e) => { x.texte = e.target.value; changer(); });
    tr.querySelector('.dv-q').addEventListener('change', (e) => { x.quantite = Number(e.target.value) || 0; changer(); });
    tr.querySelector('.dv-p').addEventListener('change', (e) => { x.prix = Number(e.target.value) || 0; changer(); });
    tr.querySelector('.dv-suppr').addEventListener('click', () => { r.lignes.splice(l.libre, 1); changer(); });
    return tr;
  }
  tr.innerHTML = `<td><b>${echapper(l.repere)}</b></td>
    <td>${echapper(l.texte)}${l.note ? `<small>${echapper(l.note)}</small>` : ''}</td>
    <td class="n">${String(l.quantite).replace('.', ',')}</td>
    <td class="n"><input class="dv-p${l.force ? ' force' : ''}" type="number" min="0" step="0.01" value="${l.prix}"
         title="Prix unitaire : tape un autre prix pour ce projet seulement"></td>
    <td class="n"><b>${argent(l.total)}</b></td>
    <td>${l.force ? '<button type="button" class="dv-raz" title="Revenir au prix des tarifs">↺</button>' : ''}</td>`;
  tr.querySelector('.dv-p').addEventListener('change', (e) => {
    const v = e.target.value;
    if (v === '') delete r.prix[l.cle]; else r.prix[l.cle] = Number(v);
    changer();
  });
  tr.querySelector('.dv-raz')?.addEventListener('click', () => { delete r.prix[l.cle]; changer(); });
  return tr;
}

async function telecharger() {
  const b = $('dv-pdf');
  const texte = b.innerHTML;
  b.textContent = 'Préparation…'; b.disabled = true;
  try {
    const rep = await fetch('/api/devis_pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify((ctx.donnees || ctx.etat)()) });
    if (!rep.ok) throw new Error((await rep.json()).erreur);
    const url = URL.createObjectURL(await rep.blob());
    const a = document.createElement('a');
    const nom = (ctx.etat().nom || 'projet').replace(/[^\p{L}\p{N}_-]+/gu, '_');
    a.href = url; a.download = `devis_${nom}_${$('dv-numero').value || ''}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) {
    ctx.message(`PDF impossible : ${e.message}`, 'err');
  } finally { b.innerHTML = texte; b.disabled = false; }
}

// ---------------------------------------------------------------- fenêtre des tarifs
const champ = (id, valeur, attrs = 'type="number" min="0" step="0.01"') => `<input id="${id}" ${attrs} value="${echapper(valeur)}">`;
const TAXES_TYPES = {
  qc: [{ nom: 'TPS', taux: 5 }, { nom: 'TVQ', taux: 9.975 }],
  on: [{ nom: 'TVH', taux: 13 }],
  dz: [{ nom: 'TVA', taux: 19 }],
  tn: [{ nom: 'TVA', taux: 19 }],
  fr: [{ nom: 'TVA', taux: 20 }],
  tps: [{ nom: 'TPS', taux: 5 }],
  aucune: [],
};

function remplirTarifs(t) {
  const S = echapper(devises[t.devise]?.symbole || '$');     // symbole de la devise choisie
  const o = ctx.options() || {};
  const e = t.entreprise;
  const caissons = Object.entries(t.caissons).map(([k, c]) => `<tr data-type="${k}">
      <td><input class="tf-nom" type="text" value="${echapper(c.nom)}"></td>
      <td>${champ(`tf-c-${k}-ref`, c.largeur_ref, 'type="number" min="100" step="10"')}</td>
      <td>${champ(`tf-c-${k}-prix`, c.prix)}</td><td>${champ(`tf-c-${k}-p100`, c.par_100mm)}</td></tr>`).join('');
  const plans = Object.entries(t.plan_travail).map(([k, v]) =>
    `<label>${echapper(o.plans_travail?.[k]?.nom || k)} (${S}/m)${champ(`tf-pt-${k}`, v)}</label>`).join('');
  const noms = { four: 'Cuisinière / four', frigo: 'Réfrigérateur', lave_vaisselle: 'Lave-vaisselle', hotte: 'Hotte',
    four_encastre: 'Four encastrable', micro_ondes: 'Micro-ondes', machine_cafe: 'Machine à café', tiroir_chauffant: 'Tiroir chauffant',
    frigo_integre: 'Réfrigérateur intégrable', plaque: 'Plaque de cuisson', cave_vin: 'Cave à vin' };
  const equip = Object.entries(t.equipements).map(([k, v]) => `<label>${noms[k] || k}${champ(`tf-eq-${k}`, v)}</label>`).join('');
  $('tf-corps').innerHTML = `
    <section><h4>Entreprise (en-tête du devis)</h4><div class="tf-grille">
      <label class="large">Nom${champ('tf-e-nom', e.nom, 'type="text"')}</label>
      <label class="large">Adresse${champ('tf-e-adresse', e.adresse, 'type="text"')}</label>
      <label>Téléphone${champ('tf-e-telephone', e.telephone, 'type="text"')}</label>
      <label>Courriel${champ('tf-e-courriel', e.courriel, 'type="text"')}</label>
      <label class="large">Numéros (TPS, TVQ, RBQ…)${champ('tf-e-numeros', e.numeros, 'type="text"')}</label></div></section>
    <section><h4>Prix des caissons</h4>
      <p class="tf-aide">Prix de vente pour la largeur de référence, puis + ou − par tranche de 100 mm. Ex. : bas 600 = 450, + 45 par 100 mm → bas 900 = 585.</p>
      <table class="tf-table"><thead><tr><th>Type</th><th>Largeur de réf. (mm)</th><th>Prix (${S})</th><th>Par 100 mm (${S})</th></tr></thead><tbody>${caissons}</tbody></table></section>
    <section><h4>Options</h4><div class="tf-grille">
      <label>Tiroirs compris (caisson à tiroirs)${champ('tf-o-inclus', t.options.tiroirs_inclus, 'type="number" min="0" step="1"')}</label>
      <label>Par tiroir en plus (${S})${champ('tf-o-tiroir', t.options.tiroir_supp)}</label>
      <label>Façade relevante (${S} par caisson)${champ('tf-o-relevante', t.options.relevante)}</label>
      <label>Caisson d'évier (${S})${champ('tf-o-evier', t.options.evier)}</label>
      <label>Façade effet bois (+ %)${champ('tf-o-bois', t.options.effet_bois_pct, 'type="number" min="0" max="100" step="0.5"')}</label></div></section>
    <section><h4>Plan de travail (au mètre linéaire)</h4><div class="tf-grille">${plans}</div></section>
    <section><h4>Électroménager (0 = fourni par le client)</h4><div class="tf-grille">${equip}</div></section>
    <section><h4>Services</h4><div class="tf-grille">
      <label>Pose (${S} par caisson)${champ('tf-s-pose', t.services.pose_par_caisson)}</label>
      <label>Livraison (${S})${champ('tf-s-livraison', t.services.livraison)}</label></div></section>
    <section><h4>Taxes</h4>
      <div class="tf-presets">Remplir pour :
        <button type="button" data-taxes="qc">Québec</button><button type="button" data-taxes="on">Ontario</button>
        <button type="button" data-taxes="tps">TPS seule</button><button type="button" data-taxes="dz">Algérie</button>
        <button type="button" data-taxes="tn">Tunisie</button><button type="button" data-taxes="fr">France</button>
        <button type="button" data-taxes="aucune">Aucune</button></div>
      <div id="tf-taxes"></div>
      <button type="button" id="tf-taxe-plus" class="dv-ajouter">+ Ajouter une taxe</button>
      <p class="tf-aide">Vérifie les taux en vigueur dans ta province.</p></section>
    <section><h4>Conditions</h4><div class="tf-grille">
      <label>Acompte (%)${champ('tf-acompte', t.acompte_pct, 'type="number" min="0" max="100" step="1"')}</label>
      <label>Validité du devis (jours)${champ('tf-validite', t.validite_jours, 'type="number" min="1" max="365" step="1"')}</label>
      <label>Devise<select id="tf-devise">${Object.entries(devises).map(([k, d]) =>
        `<option value="${k}"${k === t.devise ? ' selected' : ''}>${echapper(d.nom)} (${echapper(d.symbole)})</option>`).join('')}</select></label>
      <label class="large">Conditions de paiement<textarea id="tf-conditions" rows="2">${echapper(t.conditions)}</textarea></label></div></section>`;
  rendreTaxes(t.taxes);
  $('tf-devise').addEventListener('change', () => remplirTarifs(lireTarifs()));   // symboles à jour dans la fenêtre
  $('tf-corps').querySelectorAll('[data-taxes]').forEach((b) => b.addEventListener('click', () => rendreTaxes(TAXES_TYPES[b.dataset.taxes])));
  $('tf-taxe-plus').addEventListener('click', () => { const l = lireTaxes(); if (l.length < 4) { l.push({ nom: 'Taxe', taux: 0 }); rendreTaxes(l); } });
}

function rendreTaxes(liste) {
  const z = $('tf-taxes');
  z.innerHTML = liste.map((x, i) => `<div class="tf-taxe" data-i="${i}">
      <input class="tf-tx-nom" type="text" value="${echapper(x.nom)}" placeholder="Nom">
      <input class="tf-tx-taux" type="number" min="0" max="50" step="0.001" value="${x.taux}"> %
      <button type="button" class="dv-suppr" title="Retirer">×</button></div>`).join('') || '<p class="tf-aide">Aucune taxe.</p>';
  z.querySelectorAll('.dv-suppr').forEach((b) => b.addEventListener('click', () => {
    const l = lireTaxes(); l.splice(+b.parentElement.dataset.i, 1); rendreTaxes(l);
  }));
}
const lireTaxes = () => [...document.querySelectorAll('#tf-taxes .tf-taxe')].map((d) => ({
  nom: d.querySelector('.tf-tx-nom').value.trim(), taux: Number(d.querySelector('.tf-tx-taux').value) || 0 }));

function lireTarifs() {
  const v = (id) => $(id).value;
  const t = JSON.parse(JSON.stringify(tarifs));
  for (const k of Object.keys(t.entreprise)) t.entreprise[k] = v(`tf-e-${k}`).trim();
  document.querySelectorAll('.tf-table tr[data-type]').forEach((tr) => {
    const k = tr.dataset.type;
    t.caissons[k] = { nom: tr.querySelector('.tf-nom').value.trim() || t.caissons[k].nom,
      largeur_ref: v(`tf-c-${k}-ref`), prix: v(`tf-c-${k}-prix`), par_100mm: v(`tf-c-${k}-p100`) };
  });
  t.options = { tiroirs_inclus: v('tf-o-inclus'), tiroir_supp: v('tf-o-tiroir'), relevante: v('tf-o-relevante'),
                evier: v('tf-o-evier'), effet_bois_pct: v('tf-o-bois') };
  for (const k of Object.keys(t.plan_travail)) t.plan_travail[k] = v(`tf-pt-${k}`);
  for (const k of Object.keys(t.equipements)) t.equipements[k] = v(`tf-eq-${k}`);
  t.services = { pose_par_caisson: v('tf-s-pose'), livraison: v('tf-s-livraison') };
  t.taxes = lireTaxes().filter((x) => x.nom);
  t.acompte_pct = v('tf-acompte'); t.validite_jours = v('tf-validite'); t.devise = v('tf-devise') || 'CAD';
  t.conditions = v('tf-conditions');
  return t;
}

async function ouvrirTarifs() {
  try { await chargerTarifs(); } catch (e) { ctx.message('Tarifs illisibles.', 'err'); return; }
  remplirTarifs(tarifs);
  $('tf-erreur').classList.add('cache');
  $('tf-fond').classList.remove('cache');
  $('tf-e-nom').focus();
}
const fermerTarifs = () => $('tf-fond').classList.add('cache');

async function enregistrerTarifs() {
  try {
    const rep = await fetch('/api/tarifs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lireTarifs()) });
    const data = await rep.json();
    if (!rep.ok) throw new Error(data.erreur || `Erreur ${rep.status}`);
    tarifs = data.tarifs;
    fermerTarifs();
    ctx.message('Tarifs enregistrés : ils servent à tous les devis.', 'ok');
    planifier();
  } catch (e) {
    $('tf-erreur').textContent = e.message;
    $('tf-erreur').classList.remove('cache');
  }
}

export function initDevis(fonctions) {
  ctx = fonctions;
  $('dv-tarifs').addEventListener('click', ouvrirTarifs);
  $('dv-entreprise-lien').addEventListener('click', ouvrirTarifs);
  $('dv-pdf').addEventListener('click', telecharger);
  $('dv-numero').addEventListener('change', (e) => { reglage().numero = e.target.value.trim(); changer(); });
  $('dv-date').addEventListener('change', (e) => { reglage().date = e.target.value; changer(); });
  $('dv-remise').addEventListener('change', (e) => { reglage().remise = Math.min(100, Math.max(0, Number(e.target.value) || 0)); changer(); });
  $('dv-notes').addEventListener('change', (e) => { reglage().notes = e.target.value; changer(); });
  $('tf-enregistrer').addEventListener('click', enregistrerTarifs);
  $('tf-annuler').addEventListener('click', fermerTarifs);
  $('tf-defaut').addEventListener('click', () => {
    if (!window.confirm('Remettre tous les prix aux valeurs par défaut ? (l\'entreprise est gardée)')) return;
    const e = lireTarifs().entreprise;
    remplirTarifs({ ...defaut, entreprise: e });
  });
  $('tf-fond').addEventListener('keydown', (e) => { if (e.key === 'Escape') fermerTarifs(); });
}

export function montrerDevis(oui) {
  visible = oui;
  $('devis').classList.toggle('cache', !oui);
  if (oui) calculer();
}

export function rafraichirDevis() { if (visible) planifier(); }
