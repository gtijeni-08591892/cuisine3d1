// Onglet « Relevé des mesures » : au début d'un projet, on note les mesures prises sur place
// (murs, hauteur sous plafond, fenêtres, portes, arrivées d'eau, prises…), on coche chaque mesure
// vérifiée et chaque point de la demande du client, puis on applique le tout à la conception.
const $ = (id) => document.getElementById(id);
const fmt = (n) => (n === '' || n === null || n === undefined ? '' : Number(n).toLocaleString('fr-CA', { maximumFractionDigits: 1 }));
const echapper = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const FORMES = { droit: ['A'], L: ['A', 'B'], U: ['A', 'B', 'C'], parallele: ['A', 'D'] };
const NOMS_FORMES = { droit: 'Un mur (droit)', L: 'En L (murs A + B)', U: 'En U (murs A + B + C)', parallele: 'Deux murs face à face (A + D)' };
const NOMS_MURS = { A: 'Mur A (fond)', B: 'Mur B (gauche)', C: 'Mur C (droite)', D: 'Mur D (en face)' };
const TYPES = {
  fenetre: 'Fenêtre', porte: 'Porte', eau: 'Arrivée d\'eau', evacuation: 'Évacuation', electricite: 'Prise / électricité',
  gaz: 'Gaz', radiateur: 'Radiateur', obstacle: 'Poteau / obstacle',
};
const DEMANDE_DEFAUT = [
  'Plan ou croquis du client reçu', 'Électroménagers : modèles et dimensions', 'Évier : emplacement et type',
  'Hotte : type et évacuation', 'Façades : couleur et poignées', 'Plan de travail : matériau et couleur',
  'Hauteur du plan de travail souhaitée', 'Budget et délai',
];

let api = null;          // fonctions fournies par app.js
let visible = false;
let nId = 0;
const nouvelId = () => `r${Date.now().toString(36)}${(nId++).toString(36)}`;

// Le relevé est rangé dans le projet (etat.releve) : il est enregistré avec lui
function releve() {
  const etat = api.etat();
  if (!etat.releve) {
    etat.releve = {
      forme: etat.forme || (etat.en_l ? 'L' : 'droit'), date: new Date().toISOString().slice(0, 10),
      plafond: { valeur: '', ok: false },
      murs: Object.fromEntries(['A', 'B', 'C', 'D'].map((m) => [m, { valeur: '', ok: false, note: '' }])),
      largeur_piece: { valeur: '', ok: false },
      elements: [], demande: DEMANDE_DEFAUT.map((t) => ({ id: nouvelId(), texte: t, ok: false })), notes: '',
    };
  }
  return etat.releve;
}

function compter(r) {
  let fait = 0, total = 0;
  const compte = (ok) => { total++; if (ok) fait++; };
  compte(r.plafond.ok);
  for (const m of FORMES[r.forme]) compte(r.murs[m].ok);
  if (r.forme === 'parallele') compte(r.largeur_piece.ok);
  for (const e of r.elements) compte(e.ok);
  const mesures = [fait, total];
  let df = 0;
  for (const d of r.demande) if (d.ok) df++;
  return { mesures, demande: [df, r.demande.length] };
}

// Petits contrôles : ce qui sort du mur, ce qui n'est pas mesuré
function problemes(r) {
  const p = [];
  for (const e of r.elements) {
    const L = +r.murs[e.mur]?.valeur || 0;
    if (!FORMES[r.forme].includes(e.mur)) p.push(`${TYPES[e.type]} sur le ${NOMS_MURS[e.mur]}, qui n'existe pas dans cette forme`);
    else if (L && (+e.position || 0) + (+e.largeur || 0) > L) p.push(`${TYPES[e.type]} : dépasse le ${NOMS_MURS[e.mur]} (${fmt((+e.position || 0) + (+e.largeur || 0))} pour ${fmt(L)} mm)`);
    if (['fenetre', 'porte'].includes(e.type) && (!(+e.largeur) || !(+e.hauteur))) p.push(`${TYPES[e.type]} sur le ${NOMS_MURS[e.mur]} : largeur ou hauteur manquante`);
  }
  for (const m of FORMES[r.forme]) if (!(+r.murs[m].valeur)) p.push(`${NOMS_MURS[m]} : longueur manquante`);
  return p;
}

const coche = (cle, ok, titre) => `<label class="rl-coche" title="${titre}"><input type="checkbox" data-c="${cle}" ${ok ? 'checked' : ''}><span>Vérifié</span></label>`;
const nombre = (cle, v, attrs = '') => `<input type="number" data-n="${cle}" value="${echapper(v)}" step="10" min="0" ${attrs}>`;

function rendre() {
  if (!visible) return;
  const r = releve();
  const { mesures, demande } = compter(r);
  $('rl-progres').innerHTML = `<b>${mesures[0]} / ${mesures[1]}</b> mesures vérifiées · <b>${demande[0]} / ${demande[1]}</b> points de la demande`;
  $('rl-progres').classList.toggle('complet', mesures[0] === mesures[1] && demande[0] === demande[1]);
  const murs = FORMES[r.forme];
  $('rl-piece').innerHTML = `
    <div class="rl-ligne2">
      <label>Forme de la cuisine<select data-s="forme">${Object.entries(NOMS_FORMES).map(([k, v]) => `<option value="${k}" ${k === r.forme ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Date du relevé<input type="date" data-t="date" value="${echapper(r.date)}"></label>
    </div>
    <table class="rl-table"><thead><tr><th>Mesure</th><th class="n">mm</th><th>Vérifiée</th><th>Note</th></tr></thead><tbody>
      ${murs.map((m) => `<tr class="${r.murs[m].ok ? 'ok' : ''}"><td><b>${NOMS_MURS[m]}</b><small>longueur, d'un coin à l'autre</small></td>
        <td class="n">${nombre(`mur.${m}`, r.murs[m].valeur, 'placeholder="ex. 3600"')}</td><td>${coche(`mur.${m}`, r.murs[m].ok, 'Mesure vérifiée sur place')}</td>
        <td><input type="text" data-t="note.${m}" value="${echapper(r.murs[m].note)}" placeholder="faux-équerre, plinthe…"></td></tr>`).join('')}
      ${r.forme === 'parallele' ? `<tr class="${r.largeur_piece.ok ? 'ok' : ''}"><td><b>Entre A et D</b><small>distance entre les deux murs</small></td>
        <td class="n">${nombre('largeur', r.largeur_piece.valeur)}</td><td>${coche('largeur', r.largeur_piece.ok, 'Mesure vérifiée')}</td><td></td></tr>` : ''}
      <tr class="${r.plafond.ok ? 'ok' : ''}"><td><b>Hauteur sous plafond</b><small>du sol fini au plafond</small></td>
        <td class="n">${nombre('plafond', r.plafond.valeur, 'placeholder="ex. 2500"')}</td><td>${coche('plafond', r.plafond.ok, 'Mesure vérifiée')}</td><td></td></tr>
    </tbody></table>`;

  $('rl-elements').innerHTML = r.elements.length ? `
    <table class="rl-table"><thead><tr><th>Élément</th><th>Mur</th><th class="n">Depuis le coin</th><th class="n">Largeur</th><th class="n">Hauteur</th>
      <th class="n">Hauteur du bas</th><th>Vérifié</th><th>Note</th><th></th></tr></thead><tbody>
      ${r.elements.map((e, i) => `<tr class="${e.ok ? 'ok' : ''}">
        <td><select data-e="${i}.type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === e.type ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><select data-e="${i}.mur">${murs.map((m) => `<option value="${m}" ${m === e.mur ? 'selected' : ''}>${m}</option>`).join('')}</select></td>
        <td class="n">${nombre(`e.${i}.position`, e.position)}</td><td class="n">${nombre(`e.${i}.largeur`, e.largeur)}</td>
        <td class="n">${nombre(`e.${i}.hauteur`, e.hauteur)}</td><td class="n">${nombre(`e.${i}.bas`, e.bas)}</td>
        <td>${coche(`e.${i}`, e.ok, 'Mesure vérifiée sur place')}</td>
        <td><input type="text" data-t="e.${i}.note" value="${echapper(e.note)}" placeholder="${e.type === 'eau' ? 'eau froide + chaude' : ''}"></td>
        <td><button type="button" class="rl-suppr" data-suppr-e="${i}" aria-label="Supprimer cette ligne" title="Supprimer cette ligne">✕</button></td></tr>`).join('')}
    </tbody></table>` : '<p class="rl-vide">Aucun élément noté. Ajoute les fenêtres, les portes, les arrivées d\'eau, les prises…</p>';

  $('rl-demande').innerHTML = r.demande.map((d, i) => `<div class="rl-point ${d.ok ? 'ok' : ''}">
      <label class="rl-coche"><input type="checkbox" data-c="d.${i}" ${d.ok ? 'checked' : ''}><span class="sr">Fait</span></label>
      <input type="text" data-t="d.${i}" value="${echapper(d.texte)}" aria-label="Point de la demande">
      <button type="button" class="rl-suppr" data-suppr-d="${i}" aria-label="Supprimer ce point" title="Supprimer ce point">✕</button></div>`).join('');
  $('rl-notes').value = r.notes || '';
  const pb = problemes(r);
  $('rl-problemes').innerHTML = pb.length ? pb.map((t) => `<li>${echapper(t)}</li>`).join('') : '<li class="ok">Rien à signaler.</li>';
}

// Une saisie met à jour le relevé sans tout redessiner (on garde le curseur dans la case)
function saisie(e) {
  const r = releve(), t = e.target;
  if (t.dataset.n) {
    const v = t.value === '' ? '' : Number(t.value), k = t.dataset.n.split('.');
    if (k[0] === 'mur') r.murs[k[1]].valeur = v;
    else if (k[0] === 'plafond') r.plafond.valeur = v;
    else if (k[0] === 'largeur') r.largeur_piece.valeur = v;
    else if (k[0] === 'e') r.elements[+k[1]][k[2]] = v;
  } else if (t.dataset.t) {
    const k = t.dataset.t.split('.');
    if (k[0] === 'date') r.date = t.value;
    else if (k[0] === 'note') r.murs[k[1]].note = t.value;
    else if (k[0] === 'e') r.elements[+k[1]].note = t.value;
    else if (k[0] === 'd') r.demande[+k[1]].texte = t.value;
  } else return;
  api.sauverLocal();
  const pb = problemes(r);
  $('rl-problemes').innerHTML = pb.length ? pb.map((x) => `<li>${echapper(x)}</li>`).join('') : '<li class="ok">Rien à signaler.</li>';
}

function changement(e) {
  const r = releve(), t = e.target;
  if (t.dataset.c) {
    const k = t.dataset.c.split('.');
    if (k[0] === 'mur') r.murs[k[1]].ok = t.checked;
    else if (k[0] === 'plafond') r.plafond.ok = t.checked;
    else if (k[0] === 'largeur') r.largeur_piece.ok = t.checked;
    else if (k[0] === 'e') r.elements[+k[1]].ok = t.checked;
    else if (k[0] === 'd') r.demande[+k[1]].ok = t.checked;
  } else if (t.dataset.s === 'forme') {
    r.forme = t.value;
    for (const el of r.elements) if (!FORMES[r.forme].includes(el.mur)) el.mur = 'A';
  } else if (t.dataset.e) {
    const [i, cle] = t.dataset.e.split('.');
    r.elements[+i][cle] = t.value;
    if (cle === 'type' && t.value === 'porte') r.elements[+i].bas = 0;
  } else return;
  api.sauverLocal();
  rendre();
}

function clic(e) {
  const r = releve(), b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.supprE !== undefined) { r.elements.splice(+b.dataset.supprE, 1); api.sauverLocal(); rendre(); }
  if (b.dataset.supprD !== undefined) { r.demande.splice(+b.dataset.supprD, 1); api.sauverLocal(); rendre(); }
}

function ajouterElement(type) {
  const r = releve();
  const defauts = { fenetre: { largeur: 1200, hauteur: 1200, bas: 1000 }, porte: { largeur: 900, hauteur: 2100, bas: 0 } };
  r.elements.push({ id: nouvelId(), type, mur: 'A', position: '', largeur: defauts[type]?.largeur ?? '', hauteur: defauts[type]?.hauteur ?? '',
                    bas: defauts[type]?.bas ?? '', ok: false, note: '' });
  api.sauverLocal(); rendre();
  const lignes = $('rl-elements').querySelectorAll('tbody tr');
  lignes[lignes.length - 1]?.querySelector('[data-n$=".position"]')?.focus();
}

// Reporte le relevé dans la conception : forme, longueurs des murs, fenêtres et portes
function appliquer() {
  const r = releve(), etat = api.etat();
  const pb = problemes(r).filter((t) => t.includes('manquante') || t.includes("n'existe pas"));
  if (pb.length && !window.confirm(`Le relevé n'est pas complet :\n• ${pb.join('\n• ')}\n\nAppliquer quand même ce qui est rempli ?`)) return;
  etat.forme = r.forme;
  const cles = { A: 'mur_a', B: 'mur_b', C: 'mur_c', D: 'mur_d' };
  for (const m of FORMES[r.forme]) if (+r.murs[m].valeur > 0) etat[cles[m]] = +r.murs[m].valeur;
  if (r.forme === 'parallele' && +r.largeur_piece.valeur > 0) etat.largeur_piece = +r.largeur_piece.valeur;
  if (r.forme !== 'U') etat.ilot = false;
  etat.ouvertures = etat.ouvertures || [];
  let crees = 0, maj = 0;
  for (const el of r.elements.filter((x) => x.type === 'fenetre' || x.type === 'porte')) {
    let o = etat.ouvertures.find((x) => x.id === el.lien);
    const valeurs = { type: el.type, mur: el.mur, position: +el.position || 0, largeur: +el.largeur || 0, hauteur: +el.hauteur || 0,
                      allege: el.type === 'porte' ? 0 : +el.bas || 0 };
    if (o) { Object.assign(o, valeurs); maj++; } else {
      o = { id: api.nouvelId(), repere: api.prochainRepere(el.type), ouverture: 'francaise', ...valeurs };
      etat.ouvertures.push(o); el.lien = o.id; crees++;
    }
  }
  api.appliquer();
  const autres = r.elements.filter((x) => x.type !== 'fenetre' && x.type !== 'porte').length;
  api.message(`Relevé appliqué : forme et murs mis à jour, ${crees} ouverture(s) créée(s), ${maj} mise(s) à jour.`
    + (autres ? `\n${autres} autre(s) point(s) (eau, électricité…) restent notés dans le relevé.` : ''), 'ok');
}

// Fiche à imprimer : pour aller mesurer sur place (vide) ou pour garder une trace (remplie)
function imprimer() {
  const r = releve(), etat = api.etat();
  const ligne = (a, b, ok, note = '') => `<tr><td>${a}</td><td class="n">${b === '' || b === undefined ? '' : fmt(b)}</td><td class="c">${ok ? '☑' : '☐'}</td><td>${echapper(note)}</td></tr>`;
  const vides = (n) => Array.from({ length: n }, () => '<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td class="c">☐</td><td></td></tr>').join('');
  $('impression').innerHTML = `<div class="page-releve">
    <h2>Relevé des mesures — ${echapper(etat.nom || 'Projet')}${etat.client ? ' · ' + echapper(etat.client) : ''}</h2>
    <p>Date : ${echapper(r.date)} · Forme : ${NOMS_FORMES[r.forme]} · Toutes les mesures en millimètres</p>
    <table><thead><tr><th>Mesure</th><th class="n">mm</th><th class="c">Vérifiée</th><th>Note</th></tr></thead><tbody>
      ${FORMES[r.forme].map((m) => ligne(NOMS_MURS[m], r.murs[m].valeur, r.murs[m].ok, r.murs[m].note)).join('')}
      ${r.forme === 'parallele' ? ligne('Entre A et D', r.largeur_piece.valeur, r.largeur_piece.ok) : ''}
      ${ligne('Hauteur sous plafond', r.plafond.valeur, r.plafond.ok)}
    </tbody></table>
    <h3>Fenêtres, portes et obstacles</h3>
    <table><thead><tr><th>Élément</th><th>Mur</th><th class="n">Depuis le coin</th><th class="n">Largeur</th><th class="n">Hauteur</th><th class="n">Hauteur du bas</th><th class="c">Vérifié</th><th>Note</th></tr></thead><tbody>
      ${r.elements.map((e) => `<tr><td>${TYPES[e.type]}</td><td>${e.mur}</td><td class="n">${fmt(e.position)}</td><td class="n">${fmt(e.largeur)}</td><td class="n">${fmt(e.hauteur)}</td><td class="n">${fmt(e.bas)}</td><td class="c">${e.ok ? '☑' : '☐'}</td><td>${echapper(e.note)}</td></tr>`).join('')}
      ${vides(Math.max(3, 8 - r.elements.length))}
    </tbody></table>
    <h3>Demande du client</h3>
    <ul class="demande">${r.demande.map((d) => `<li>${d.ok ? '☑' : '☐'} ${echapper(d.texte)}</li>`).join('')}</ul>
    <h3>Notes du chantier</h3><div class="notes">${echapper(r.notes).replace(/\n/g, '<br>') || '&nbsp;'}</div>
  </div>`;
  document.body.classList.add('impr-releve');
  window.print();
  setTimeout(() => document.body.classList.remove('impr-releve'), 500);
}

export function initReleve(fonctions) {
  api = fonctions;
  const zone = $('releve');
  zone.addEventListener('input', saisie);
  zone.addEventListener('change', changement);
  zone.addEventListener('click', clic);
  document.querySelectorAll('#rl-ajout button').forEach((b) => b.addEventListener('click', () => ajouterElement(b.dataset.type)));
  $('rl-ajout-demande').addEventListener('click', () => {
    releve().demande.push({ id: nouvelId(), texte: '', ok: false }); api.sauverLocal(); rendre();
    const champs = $('rl-demande').querySelectorAll('input[type=text]'); champs[champs.length - 1]?.focus();
  });
  $('rl-notes').addEventListener('input', (e) => { releve().notes = e.target.value; api.sauverLocal(); });
  $('rl-appliquer').addEventListener('click', appliquer);
  $('rl-imprimer').addEventListener('click', imprimer);
}

export function montrerReleve(oui) {
  visible = oui;
  $('releve').classList.toggle('cache', !oui);
  if (oui) rendre();
}

export function rafraichirReleve() { rendre(); }
