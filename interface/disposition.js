// Disposition de l'écran : panneaux réglables à la souris (séparateurs), repliables, et mode « Agrandir ».
// Les tailles sont gardées d'une séance à l'autre (navigateur de cet ordinateur).
const $ = (id) => document.getElementById(id);
const CLE = 'cuisine3d-disposition-2';
const DEFAUT = { g: 92, d: 300, b: 200, gFerme: false, dFerme: false, bFerme: false, plein: false };
const BORNES = { g: [84, 140], d: [240, 520], b: [90, 520] };
let dispo = { ...DEFAUT };

function sauver() { try { localStorage.setItem(CLE, JSON.stringify(dispo)); } catch (e) { /* rien */ } }

function appliquer() {
  const r = document.body.style;
  r.setProperty('--g', `${dispo.g}px`);
  r.setProperty('--d', `${dispo.d}px`);
  r.setProperty('--b', `${dispo.b}px`);
  const b = document.body.classList;
  b.toggle('gauche-fermee', dispo.gFerme || dispo.plein);
  b.toggle('droite-fermee', dispo.dFerme || dispo.plein);
  b.toggle('bas-ferme', dispo.bFerme || dispo.plein);
  b.toggle('plein', dispo.plein);
  $('b-replier-g').textContent = dispo.gFerme || dispo.plein ? '›' : '‹';
  $('b-replier-d').textContent = dispo.dFerme || dispo.plein ? '‹' : '›';
  $('b-replier-b').textContent = dispo.bFerme || dispo.plein ? '▴' : '▾';
  $('b-plein').classList.toggle('actif', dispo.plein);
}

function basculer(cle) {
  if (dispo.plein) {                      // en mode agrandi : on rouvre seulement ce panneau
    dispo.plein = false;
    dispo.gFerme = cle !== 'gFerme'; dispo.dFerme = cle !== 'dFerme'; dispo.bFerme = cle !== 'bFerme';
  } else dispo[cle] = !dispo[cle];
  appliquer(); sauver();
}

function brancherSeparateur(sep) {
  const cle = sep.dataset.sep;
  sep.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sep.setPointerCapture(e.pointerId);
    document.body.classList.add('redimension');
    const depart = { x: e.clientX, y: e.clientY, v: dispo[cle] };
    const bouger = (ev) => {
      const delta = cle === 'g' ? ev.clientX - depart.x : cle === 'd' ? depart.x - ev.clientX : depart.y - ev.clientY;
      dispo[cle] = Math.round(Math.min(BORNES[cle][1], Math.max(BORNES[cle][0], depart.v + delta)));
      if (cle === 'g') dispo.gFerme = false;
      if (cle === 'd') dispo.dFerme = false;
      if (cle === 'b') dispo.bFerme = false;
      dispo.plein = false;
      appliquer();
    };
    const fin = () => {
      sep.removeEventListener('pointermove', bouger);
      sep.removeEventListener('pointerup', fin);
      document.body.classList.remove('redimension');
      sauver();
    };
    sep.addEventListener('pointermove', bouger);
    sep.addEventListener('pointerup', fin);
  });
  sep.addEventListener('dblclick', () => { dispo[cle] = DEFAUT[cle]; appliquer(); sauver(); });
}

export function initDisposition() {
  try { dispo = { ...DEFAUT, ...JSON.parse(localStorage.getItem(CLE) || '{}') }; } catch (e) { dispo = { ...DEFAUT }; }
  for (const k of ['g', 'd', 'b']) dispo[k] = Math.min(BORNES[k][1], Math.max(BORNES[k][0], +dispo[k] || DEFAUT[k]));
  document.querySelectorAll('.separateur').forEach(brancherSeparateur);
  $('b-replier-g').addEventListener('click', () => basculer('gFerme'));
  $('b-replier-d').addEventListener('click', () => basculer('dFerme'));
  $('b-replier-b').addEventListener('click', () => basculer('bFerme'));
  $('b-plein').addEventListener('click', () => { dispo.plein = !dispo.plein; appliquer(); sauver(); });
  // Échap : quitte le mode agrandi (sauf si on écrit dans un champ ou si une fenêtre est ouverte)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dispo.plein && !e.target.closest('input, select, textarea, .fond-fenetre:not(.cache)')) {
      dispo.plein = false; appliquer(); sauver();
    }
  });
  appliquer();
}
