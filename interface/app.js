import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { initPlans, montrerPlans, rafraichirPlans, telechargerCnc } from './plans.js';
import { initRapport, montrerRapport } from './rapport.js';
import { initDevis, montrerDevis, rafraichirDevis } from './devis.js';
import { initDisposition } from './disposition.js';
import { initBibliotheque, ouvrirBibliotheque } from './bibliotheque.js';
import { initReleve, montrerReleve, rafraichirReleve } from './releve.js';
import { initPlan2D, montrerPlan2D, rafraichirPlan2D, commencerMursPlan2D } from './plan2d.js';
import { surveillerIcones } from './icones.js';

// ---------------------------------------------------------------- état
const CLE_LOCALE = 'cuisine3d-courant';
const NOMS_TYPES = { bas: 'Caisson bas', tiroirs: 'Caisson à tiroirs', haut: 'Caisson haut', colonne: 'Colonne',
  angle_bas: 'Caisson d\'angle bas (en L)', angle_haut: 'Caisson d\'angle haut (en L)', aveugle_bas: 'Coin aveugle bas', aveugle_haut: 'Coin aveugle haut',
  four: 'Cuisinière / four', frigo: 'Réfrigérateur', lave_vaisselle: 'Lave-vaisselle', fenetre: 'Fenêtre', porte: 'Porte' , hotte: 'Hotte', poteau: 'Poteau', poutre: 'Poutre', coffrage: 'Coffrage',
  four_encastre: 'Four encastrable', micro_ondes: 'Micro-ondes', machine_cafe: 'Machine à café', tiroir_chauffant: 'Tiroir chauffant',
  frigo_integre: 'Réfrigérateur intégrable', plaque: 'Plaque de cuisson', cave_vin: 'Cave à vin' };
const PREFIXES = { bas: 'B', tiroirs: 'B', haut: 'H', colonne: 'C', angle_bas: 'B', angle_haut: 'H', aveugle_bas: 'B', aveugle_haut: 'H', four: 'F', frigo: 'R', lave_vaisselle: 'LV',
  fenetre: 'O', porte: 'O' , hotte: 'HT', poteau: 'P', poutre: 'PO', coffrage: 'K',
  four_encastre: 'FE', micro_ondes: 'MO', machine_cafe: 'MC', tiroir_chauffant: 'TC', frigo_integre: 'RI', plaque: 'PC', cave_vin: 'CV' };
const EQUIP = new Set(['four', 'frigo', 'lave_vaisselle', 'hotte', 'four_encastre', 'micro_ondes', 'machine_cafe',
  'tiroir_chauffant', 'frigo_integre', 'plaque', 'cave_vin']);
// Appareils encastrés DANS un caisson (niche) ou posés SUR un caisson (plaque, micro-ondes à poser) : c.hote = id du caisson
const APP_HEBERGE = new Set(['four_encastre', 'micro_ondes', 'machine_cafe', 'tiroir_chauffant', 'frigo_integre', 'plaque']);
const estHeberge = (c) => !!c?.hote && APP_HEBERGE.has(c.type);
const RANG_HAUT = new Set(['haut', 'hotte', 'angle_haut', 'aveugle_haut']);
// Caissons d'angle : en L (deux ailes, portes pliantes) ou coin aveugle (porte + fileur, le reste caché derrière
// les caissons du mur voisin). Ils vont au début (coin avec le mur précédent) ou à la fin du mur (coin suivant).
const ANGLE_L = new Set(['angle_bas', 'angle_haut']);
const AVEUGLE = new Set(['aveugle_bas', 'aveugle_haut']);
const estCoin = (c) => !!c && (ANGLE_L.has(c.type) || AVEUGLE.has(c.type));
// place prise sur le mur voisin par un caisson posé dans le coin : l'aile du L, ou la profondeur
const priseVoisin = (c) => (ANGLE_L.has(c?.type) ? +c.largeur2 || +c.largeur || 0 : +c?.profondeur || 0);    // accrochés au mur, le haut aligné sur les colonnes
const OUV = new Set(['fenetre', 'porte', 'poteau', 'poutre', 'coffrage']);   // éléments posés dans le mur
// Obstacles du mur : ils dépassent dans la pièce de « saillie » ; un caisson posé devant est entaillé (encoches)
const OBST = new Set(['poteau', 'poutre', 'coffrage']);
// Boîte d'un obstacle, en repère du mur : de a0 à a1 le long du mur, de y0 à y1 en hauteur, saillie s
// Placement en hauteur : collé au plafond (poutre), au sol (coffrage), du sol au plafond (poteau),
// ou « à une hauteur précise » (o.libre_v) : o.bas = hauteur du bas depuis le sol, n'importe où (même au milieu d'un caisson)
const obstacleLibreV = (o) => o.libre_v === true || o.libre_v === '1';
function boiteObstacle(o) {
  const a0 = +o.position || 0, a1 = a0 + (+o.largeur || 0), s = Math.max(0, +o.saillie || 0), H = hauteurMurs();
  const h = Math.min(H, +o.hauteur || (o.type === 'poutre' ? 250 : o.type === 'coffrage' ? 200 : H));
  if (obstacleLibreV(o)) {
    const y0 = Math.min(Math.max(0, +o.bas || 0), Math.max(0, H - 10));
    return { a0, a1, s, y0, y1: Math.min(H, y0 + h) };
  }
  if (o.type === 'poutre') return { a0, a1, s, y0: H - h, y1: H };
  return { a0, a1, s, y0: 0, y1: h };
}
// Bas et haut de la caisse d'un caisson (sans les pieds ni le plan de travail)
function caisseVerticale(c) {
  const h = +c.hauteur || 0, pieds = +etat.h_pieds || 0;
  if (RANG_HAUT.has(c.type)) return [hautDesHauts() - h, hautDesHauts()];
  return [pieds, pieds + h];
}
const CAISSONS_FAB = new Set(['bas', 'tiroirs', 'haut', 'colonne', 'angle_bas', 'angle_haut', 'aveugle_bas', 'aveugle_haut']);
const MODELISABLES = ['bas', 'tiroirs', 'haut', 'colonne', 'angle_bas', 'angle_haut', 'aveugle_bas', 'aveugle_haut'];     // caissons fabriqués (pas l'électroménager)
// Obstacles d'un caisson posé contre un mur, dans le repère du caisson (vu de face : x depuis la gauche,
// y depuis le bas de la caisse, p = profondeur prise depuis l'arrière) : envoyés au moteur pour les encoches
function obstaclesCaisson(c) {
  const pl = implant.places[c.id];
  if (!pl || estLibre(c) || !CAISSONS_FAB.has(c.type)) return [];
  const [cy0, cy1] = caisseVerticale(c), r = Math.max(0, +c.recul || 0), res = [];
  for (const o of etat.ouvertures || []) {
    if (!OBST.has(o.type) || murDe(o) !== pl.mur) continue;
    const b = boiteObstacle(o);
    const x0 = Math.max(b.a0, pl.x) - pl.x, x1 = Math.min(b.a1, pl.x + pl.w) - pl.x;
    const y0 = Math.max(b.y0, cy0) - cy0, y1 = Math.min(b.y1, cy1) - cy0, p = b.s - r;
    if (x1 - x0 > 0.5 && y1 - y0 > 0.5 && p > 0.5) {
      res.push({ x0: Math.round(x0 * 10) / 10, x1: Math.round(x1 * 10) / 10, y0: Math.round(y0 * 10) / 10,
                 y1: Math.round(y1 * 10) / 10, p: Math.round(p * 10) / 10, nom: `${NOMS_TYPES[o.type].toLowerCase()} ${o.repere}` });
    }
  }
  return res;
}
const GRANDS = new Set(['colonne', 'frigo']);          // occupent aussi la rangée des caissons hauts
const NOMS_OUVERTURE = { francaise: 'à la française', coulissante: 'coulissante' };
const NOMS_EVIER = { aucun: 'Aucun', simple: '1 bac', double: '2 bacs' };
const NOMS_TIROIR = { laterale: 'Coulisses latérales', sous_montee: 'Sous-montées', metal: 'Métalliques' };
const NOMS_MARQUE = { blum: 'Blum', grass: 'Grass', metabox: 'MetaBox' };
const RANG_BAS = new Set(['bas', 'tiroirs', 'colonne', 'four', 'frigo', 'lave_vaisselle', 'cave_vin', 'angle_bas', 'aveugle_bas']);
const LARGEUR_MAX_UNE_PORTE = 600;   // même règle que le moteur (le moteur bloque de toute façon)

let options = null;
const NOMS_RELEVANT = { verin: 'vérins', aventos_hk: 'HK top', aventos_hk_xs: 'HK-XS',
                        aventos_hf: 'HF', aventos_hs: 'HS', aventos_hl: 'HL' };
let etat = projetVide();
let selection = null;
let murChoisi = null;
let murTravail = 'A';     // mur sur lequel le concepteur travaille : son axe (milieu) est toujours affiché en Plan 2D
function choisirMurTravail(m) {
  if (!m || m === 'I' || m === 'libre' || !mursPiece().includes(m) || m === murTravail) return false;
  murTravail = m;
  return true;
}
const murTravailValide = () => (mursPiece().includes(murTravail) ? murTravail : mursPiece()[0] || 'A');     // mur cliqué (3D ou Plan 2D) : on peut le supprimer
let resultat = null;
let implant = { places: {}, murs: {}, alertes: [], libres: {} };

function projetVide() {
  return { nom: '', client: '', deduire_chant: false, outil: 'scie', epaisseur_outil: 4,
           mur_a: 3600, en_l: false, mur_b: 2400, ouvertures: [],
           forme: 'droit', mur_c: 2400, mur_d: 3600, largeur_piece: 2400,
           ilot: false, ilot_longueur: 1800, ilot_x: 900, ilot_y: 1800,
           h_pieds: 150, plan_travail: 'marbre', couleur_plan: 'blanc_carrare', couleur_facade: 'blanc_mat',
           piece_fermee: true, epaisseur_mur: 150, murs_retires: [],
           sol: 'carrelage_gris', sol_format: 1, sol_pose: 'droite', credence: 'aucune', poignee: 'barre_inox', couleur_murs: 'blanc_casse', caissons: [], annotations: [] };
}

const $ = (id) => document.getElementById(id);
const fmt = (n) => (n === null || n === undefined || n === '') ? '' :
  Number(n).toLocaleString('fr-CA', { maximumFractionDigits: 1 });
const nouvelId = () => Math.random().toString(36).slice(2, 10);
const tousElements = () => [...etat.caissons, ...(etat.ouvertures || [])];
const trouver = (id) => tousElements().find((x) => x.id === id);
const listeDe = (el) => (OUV.has(el?.type) ? etat.ouvertures : etat.caissons);

// ---------------------------------------------------------------- serveur
async function appel(url, corps) {
  const rep = await fetch(url, corps === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  const data = await rep.json();
  if (!rep.ok) throw new Error(data.erreur || `Erreur ${rep.status}`);
  return data;
}

let minuterie = null, numeroCalcul = 0;
let minuterieReleve = null;
function planifierCalcul() {
  planifierHistorique();
  rafraichirDevis();
  clearTimeout(minuterie);
  minuterie = setTimeout(calculer, 150);
  rafraichirPlans();
  try { localStorage.setItem(CLE_LOCALE, JSON.stringify(etat)); } catch (e) { /* stockage indisponible */ }
}
async function calculer() {
  const n = ++numeroCalcul;
  try {
    const r = await appel('/api/calcul', donneesProjet());
    if (n !== numeroCalcul) return;           // un calcul plus récent est en route
    resultat = r;
  } catch (e) {
    afficherMessage(`Calcul impossible : ${e.message}`, 'err');
    return;
  }
  rendreTout();
}
function donneesProjet() {
  // chaque caisson posé devant un poteau, une poutre ou un coffrage part avec ses obstacles (encoches)
  // et chaque caisson qui reçoit un appareil encastré part avec ses niches (façades et tablettes fixes adaptées)
  return { ...etat, caissons: etat.caissons.map((c) => {
    const o = obstaclesCaisson(c), x = { ...c };
    if (o.length) x.obstacles = o;
    const niches = etat.caissons.filter((a) => a.hote === c.id && estHeberge(a) && placeAppareil(a) === 'dedans')
      .map((a) => ({ y0: +a.niche_y || 0, h: nicheAppareil(a).h, l: nicheAppareil(a).l, nom: `${NOMS_TYPES[a.type].toLowerCase()} ${a.repere}`,
                     facade: a.type === 'frigo_integre' }));
    if (niches.length) x.niches = niches;
    return x;
  }) };
}

// ---------------------------------------------------------------- forme de la pièce et murs
// Formes : mur droit (A), en L (A + B à gauche), en U (A + B + C à droite),
// deux murs face à face (A + D en face), avec en plus un îlot central (I) au choix.
const PASSAGE_ILOT = 1200;          // passage minimum autour de l'îlot (règle de l'atelier)
const FORMES = { droit: ['A'], L: ['A', 'B'], U: ['A', 'B', 'C'], parallele: ['A', 'D'] };
const NOMS_MURS = { A: 'Mur A', B: 'Mur B (gauche)', C: 'Mur C (droite)', D: 'Mur D (en face)', I: 'Îlot' };
const forme = () => (etat.forme === 'libre' || FORMES[etat.forme] ? etat.forme : (etat.en_l ? 'L' : 'droit'));
const mursPiece = () => { const r = mursRetires(); return (forme() === 'libre' ? mursLibres().map((m) => m.id) : FORMES[forme()]).filter((m) => !r.has(m)); };   // les vrais murs (sans les murs supprimés)
const nomMurMin = (m) => { const t = nomMurLong(m); return t.charAt(0).toLowerCase() + t.slice(1); };   // « mur B (gauche) »
const nomMurLong = (m) => (m === 'liaison' ? 'Mur de liaison' : forme() === 'libre' ? (m === 'I' ? 'Îlot' : `Mur ${m}`) : NOMS_MURS[m] || `Mur ${m}`)
  + (m !== 'liaison' && estLiaison(m) ? ' · liaison' : '');

// ---------------------------------------------------------------- murs dessinés (forme « libre »)
// etat.murs_libres = [{ id, L, angle }] dans l'ordre du dessin (sens des aiguilles d'une montre vu en plan) ;
// angle = angle intérieur avec le mur précédent (90 = angle droit, 135 = pan coupé, 270 = décrochement).
// Le mur A est l'ancre : il part de (0, 0) vers la droite ; les murs avant lui sont posés à reculons.
const LETTRES = 'ABCDEFGH';
function mursLibres() {
  let ms = Array.isArray(etat.murs_libres) ? etat.murs_libres.filter((m) => m && m.id) : [];
  if (!ms.length) ms = [{ id: 'A', L: +etat.mur_a || 3600, angle: 90 }];
  if (!ms.some((m) => m.id === 'A')) ms[0].id = 'A';
  return ms.map((m) => ({ id: m.id, L: Math.max(100, +m.L || 0), angle: Math.min(350, Math.max(10, +m.angle || 90)) }));
}
const tourner = (u, phi) => [u[0] * Math.cos(phi) - u[1] * Math.sin(phi), u[0] * Math.sin(phi) + u[1] * Math.cos(phi)];
const arr = (v) => Math.abs(v) < 1e-9 ? 0 : v;
function geometrieLibre() {
  const ms = mursLibres(), iA = ms.findIndex((m) => m.id === 'A');
  const res = new Array(ms.length);
  let O = [0, 0], u = [1, 0];
  for (let i = iA; i < ms.length; i++) {
    if (i > iA) u = tourner(u, (180 - ms[i].angle) * Math.PI / 180);
    u = u.map(arr);
    res[i] = { id: ms[i].id, O: [...O], u: [...u], n: [arr(-u[1]), arr(u[0])], L: ms[i].L, angle: ms[i].angle };
    O = [O[0] + u[0] * ms[i].L, O[1] + u[1] * ms[i].L];
  }
  O = [0, 0]; u = [1, 0];
  for (let i = iA - 1; i >= 0; i--) {
    u = tourner(u, -(180 - ms[i + 1].angle) * Math.PI / 180).map(arr);
    const debut = [O[0] - u[0] * ms[i].L, O[1] - u[1] * ms[i].L];
    res[i] = { id: ms[i].id, O: debut, u: [...u], n: [arr(-u[1]), arr(u[0])], L: ms[i].L, angle: ms[i].angle };
    O = debut;
  }
  return res;
}
// sommets du dessin : début du premier mur, puis la fin de chaque mur
function sommetsLibres() {
  const g = geometrieLibre();
  return [g[0].O, ...g.map((w) => [w.O[0] + w.u[0] * w.L, w.O[1] + w.u[1] * w.L])];
}
// Murs à partir des sommets (après un glisser à la souris) : longueurs et angles recalculés
function mursDepuisSommets(V, ids) {
  const res = [];
  for (let i = 0; i < ids.length; i++) {
    const a = V[i], b = V[i + 1];
    const L = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]));
    let angle = 90;
    if (i > 0) {
      const p = V[i - 1];
      const u0 = [a[0] - p[0], a[1] - p[1]], u1 = [b[0] - a[0], b[1] - a[1]];
      const phi = Math.atan2(u0[0] * u1[1] - u0[1] * u1[0], u0[0] * u1[0] + u0[1] * u1[1]);   // virage (+ = vers l'intérieur)
      angle = Math.round((180 - phi * 180 / Math.PI) * 10) / 10;
    }
    res.push({ id: ids[i], L, angle });
  }
  return res;
}
// virage (radians, + vers l'intérieur) entre deux directions
const virage = (u0, u1) => Math.atan2(u0[0] * u1[1] - u0[1] * u1[0], u0[0] * u1[0] + u0[1] * u1[1]);
// prolongement d'un mur épais dans un angle extérieur, pour que les angles soient pleins
const prolongement = (phi, ep) => (phi > 0.01 ? Math.min(3 * ep, ep * Math.tan(phi / 2)) : 0);
// l'îlot central va avec la cuisine en U (3 murs)
const ilotActif = () => !!etat.ilot && forme() === 'U';
const mursActifs = () => [...mursPiece(), ...(ilotActif() ? ['I'] : [])];   // + l'îlot
const murValide = (m) => (mursActifs().includes(m) ? m : 'A');
// Murs qui peuvent recevoir une fenêtre, une porte ou un poteau : les murs de la cuisine
// et, pièce fermée, les murs de liaison (B, C, D d'une forme toute faite ; « liaison » d'une pièce dessinée)
const mursOuv = () => (pieceFermee() || forme() === 'parallele' ? cotesPiece().map((c) => c.reel || c.id) : mursPiece());
const estLiaison = (m) => m !== 'I' && !mursActifs().includes(m) && mursOuv().includes(m);

// ---------------------------------------------------------------- caissons posés librement au sol
// c.libre = { x, z, rot } : centre de l'emprise au sol (repère du monde) et rotation 0/90/180/270°
// (0 = façade vers l'avant de la pièce, comme sur le mur A ; 90 = comme sur le mur B…).
// Un caisson libre n'appartient à aucun mur : pas d'implantation en file, ses cotes vont aux murs A et B.
const estLibre = (c) => !!c?.libre && !OUV.has(c.type);
const ROT = (r) => ((Math.round((+r || 0) / 90) * 90) % 360 + 360) % 360;
function empreinte(c) {
  const w = +c.largeur || 0, d = +c.profondeur || 0, r = ROT(c.libre?.rot);
  const lx = r % 180 === 0 ? w : d, lz = r % 180 === 0 ? d : w;
  const x = +c.libre?.x || 0, z = +c.libre?.z || 0;
  return { x, z, rot: r, w, d, x0: x - lx / 2, x1: x + lx / 2, z0: z - lz / 2, z1: z + lz / 2 };
}
// emprise au sol d'un élément posé contre un mur (pour les contrôles de chevauchement)
function empreinteMur(c) {
  const pl = implant.places[c.id];
  if (!pl) return null;
  const { O, u, n } = geomMur(pl.mur), d = +c.profondeur || 0, r = pl.recul || 0;
  const pts = [[pl.x, r], [pl.x + pl.w, r], [pl.x, r + d], [pl.x + pl.w, r + d]].map(([a, p]) => [O[0] + u[0] * a + n[0] * p, O[1] + u[1] * a + n[1] * p]);
  return { x0: Math.min(...pts.map((q) => q[0])), x1: Math.max(...pts.map((q) => q[0])),
           z0: Math.min(...pts.map((q) => q[1])), z1: Math.max(...pts.map((q) => q[1])) };
}
const seCroisent = (a, b) => a.x0 < b.x1 - 1 && a.x1 > b.x0 + 1 && a.z0 < b.z1 - 1 && a.z1 > b.z0 + 1;
const hauteursSeCroisent = (a, b) => { const [p, q] = zoneVerticaleElement(a), [r, t] = zoneVerticaleElement(b); return p < t && q > r; };
// Pose libre : centre voulu (x, z) ; aimant 60 mm contre les murs et contre les côtés des autres caissons libres
function poserLibre(c, x, z, rot = c.libre?.rot ?? 0) {
  const nouveau = { x: Math.round(x / 10) * 10, z: Math.round(z / 10) * 10, rot: ROT(rot) };
  const e = empreinte({ ...c, libre: nouveau });
  const b = bornesPiece();
  const lx = e.x1 - e.x0, lz = e.z1 - e.z0, AIM = 60;
  const candX = [b.x0 + lx / 2, b.x1 - lx / 2], candZ = [b.z0 + lz / 2, ...(Number.isFinite(b.z1) ? [b.z1 - lz / 2] : [])];   // contre un mur
  for (const o of etat.caissons) {
    if (o === c || !estLibre(o)) continue;
    const f = empreinte(o);
    candX.push(f.x0 - lx / 2, f.x1 + lx / 2, f.x0 + lx / 2, f.x1 - lx / 2);   // côte à côte, ou alignés
    candZ.push(f.z0 - lz / 2, f.z1 + lz / 2, f.z0 + lz / 2, f.z1 - lz / 2);
  }
  const aimant = (v, cands) => { const b = cands.map((k) => [Math.abs(k - v), k]).sort((p, q) => p[0] - q[0])[0]; return b && b[0] <= AIM ? Math.round(b[1]) : v; };
  nouveau.x = aimant(nouveau.x, candX); nouveau.z = aimant(nouveau.z, candZ);
  // il reste entre les murs (on ne traverse pas un mur en glissant)
  nouveau.x = Math.min(Math.max(nouveau.x, b.x0 + lx / 2), Math.max(b.x0 + lx / 2, b.x1 - lx / 2));
  nouveau.z = Math.max(nouveau.z, b.z0 + lz / 2);
  if (Number.isFinite(b.z1)) nouveau.z = Math.min(nouveau.z, Math.max(b.z0 + lz / 2, b.z1 - lz / 2));
  const avant = JSON.stringify(c.libre || null);
  c.libre = nouveau;
  return JSON.stringify(c.libre) !== avant;
}
// Détache un caisson de son mur : il garde sa place et son orientation actuelles
function detacher(c) {
  if (estLibre(c)) return false;
  const pl = implant.places[c.id];
  let x = 600, z = 1200, rot = 0;
  if (pl) {
    const { O, u, n } = geomMur(pl.mur), d = +c.profondeur || 0, a = pl.x + pl.w / 2;
    x = O[0] + u[0] * a + n[0] * d / 2; z = O[1] + u[1] * a + n[1] * d / 2;
    rot = Math.round(Math.atan2(n[0], n[1]) * 180 / Math.PI);
    // les autres caissons de la file ne bougent pas : celui qui suivait garde sa place
    const s = hautSuivant(c);
    if (s) s.ecart = Math.max(0, +s.ecart || 0) + (+c.largeur || 0) + Math.max(0, +c.ecart || 0);
  }
  c.libre = { x: Math.round(x), z: Math.round(z), rot: ROT(rot) };
  c.ecart = 0;
  return true;
}
function tournerLibre(c, sens = 1) {
  if (!estLibre(c)) return false;
  poserLibre(c, c.libre.x, c.libre.z, ROT(c.libre.rot + 90 * sens));
  return true;
}
// Clic droit sur un caisson : il tourne de 90° (un caisson contre un mur est d'abord posé au sol, à sa place)
function tournerCaisson(id, sens = 1) {
  const c = trouver(id);
  if (!c || OUV.has(c.type)) return false;
  if (estHeberge(c)) { afficherMessage(`${c.repere} suit le caisson ${trouver(c.hote)?.repere || ''} : tourne le caisson.`); return false; }
  if (RANG_HAUT.has(c.type)) { afficherMessage(`${c.repere} : un caisson haut reste accroché au mur, il ne tourne pas.`); return false; }
  if (!estLibre(c)) { implanter(); detacher(c); }
  tournerLibre(c, sens);
  selection = c.id;
  implanter(); rendreListe(); rendreEdition(); miseAJour();
  afficherMessage(`${c.repere} tourné : façade vers ${({ 0: 'l\'avant', 90: 'la droite', 180: 'le mur A', 270: 'la gauche' })[c.libre.rot]} (${c.libre.rot}°).`, 'ok');
  return true;
}

function profondeurIlot() {
  const bas = etat.caissons.filter((c) => c.mur === 'I' && RANG_BAS.has(c.type));
  return Math.max(560, ...bas.map((c) => +c.profondeur || 0));
}

// Chaque mur (ou l'îlot) : origine O, direction le long u, normale n vers la pièce, longueur.
// Coordonnées du monde : x vers la droite, z vers l'avant de la pièce (plan : y = z).
function geomMur(m) {
  if (m !== 'I' && !mursActifs().includes(m)) {          // mur de liaison (pièce fermée) : pour les ouvertures
    const c = cotesPiece().find((x) => !x.reel && x.id === m);
    if (c) return { O: c.O, u: c.u, n: c.n, L: c.L, liaison: true };
  }
  if (forme() === 'libre' && m !== 'I') {
    const g = geometrieLibre(), w = g.find((x) => x.id === m) || g.find((x) => x.id === 'A');
    return { O: w.O, u: w.u, n: w.n, L: w.L };
  }
  const la = +etat.mur_a || 0;
  switch (m) {
    case 'B': return { O: [0, 0], u: [0, 1], n: [1, 0], L: +etat.mur_b || 0 };
    case 'C': return { O: [la, 0], u: [0, 1], n: [-1, 0], L: +etat.mur_c || 0 };
    case 'D': return { O: [0, +etat.largeur_piece || 0], u: [1, 0], n: [0, -1], L: +etat.mur_d || 0 };
    case 'I': return { O: [+etat.ilot_x || 0, (+etat.ilot_y || 0) + profondeurIlot()], u: [1, 0], n: [0, -1],
                       L: +etat.ilot_longueur || 0, ilot: true };
    default: return { O: [0, 0], u: [1, 0], n: [0, 1], L: la };
  }
}

// ---------------------------------------------------------------- pièce : murs épais et murs de liaison
// La pièce est un rectangle : largeur W (le long de A) et profondeur P (de la face de A vers l'avant).
// « Pièce fermée » : les murs opposés sont reliés par des murs de liaison (décor, sans caisson),
// ce qui donne une vraie pièce en 3D et en plan. Les murs ont une épaisseur, prise vers l'extérieur.
const epMur = () => Math.min(600, Math.max(50, +etat.epaisseur_mur || 150));
const hauteurMurs = () => { const v = +etat.releve?.plafond?.valeur; return v >= 2000 && v <= 4500 ? v : 2500; };
const pieceFermee = () => etat.piece_fermee !== false;
// Murs supprimés : etat.murs_retires = ['B', 'liaison', …]. Le côté reste ouvert (rien n'est construit) mais la pièce
// garde sa forme et ses mesures. Le mur A (référence de la cuisine) ne se supprime pas.
const mursRetires = () => new Set((Array.isArray(etat.murs_retires) ? etat.murs_retires : []).filter((m) => m && m !== 'A'));
// Rectangle qui contient la pièce : { x0, x1, z0, z1 } (pose libre, contrôles)
function bornesPiece() {
  if (forme() === 'libre') {
    const pts = cotesPieceTous().flatMap((c) => [c.O, [c.O[0] + c.u[0] * c.L, c.O[1] + c.u[1] * c.L]]);
    const ferme = pieceFermee();
    return { x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])),
             z0: Math.min(...pts.map((p) => p[1])), z1: ferme ? Math.max(...pts.map((p) => p[1])) : Infinity };
  }
  const { W, P } = dimensionsPiece();
  return { x0: 0, x1: W, z0: 0, z1: pieceFermee() || forme() === 'parallele' ? P : Infinity };
}
function dimensionsPiece() {
  const f = forme(), la = +etat.mur_a || 0;
  if (f === 'libre') { const b = bornesPiece(); return { W: b.x1 - b.x0, P: Number.isFinite(b.z1) ? b.z1 - b.z0 : 2400 }; }
  const W = f === 'parallele' ? Math.max(la, +etat.mur_d || 0) : la;
  const P = Math.max(f === 'parallele' || pieceFermee() ? +etat.largeur_piece || 0 : 0,
                     ['L', 'U'].includes(f) ? +etat.mur_b || 0 : 0, f === 'U' ? +etat.mur_c || 0 : 0, 600);
  return { W, P };
}
// Côtés de la pièce : { id, O, u, n, L, reel } ; reel = mur de conception (A, B, C, D) ou null (liaison).
// Les murs supprimés ne sont pas construits (cotesPieceTous les garde pour la forme de la pièce).
function cotesPiece() {
  const r = mursRetires();
  return r.size ? cotesPieceTous().filter((c) => !r.has(c.reel || c.id)) : cotesPieceTous();
}
function cotesPieceTous() {
  if (forme() === 'libre') {
    const g = geometrieLibre(), ep = epMur();
    const res = g.map((w) => ({ ...w, reel: w.id, utile: w.L, deb: [0, 0] }));
    if (pieceFermee()) {                     // mur de liaison : de la fin du dernier mur au début du premier
      const a = g[g.length - 1], b = g[0];
      const fin = [a.O[0] + a.u[0] * a.L, a.O[1] + a.u[1] * a.L];
      const L = Math.hypot(b.O[0] - fin[0], b.O[1] - fin[1]);
      if (L > 30) {             // pièce refermée par un vrai mur dessiné : pas de liaison
        const u = [(b.O[0] - fin[0]) / L, (b.O[1] - fin[1]) / L];
        res.push({ id: 'liaison', O: fin, u, n: [-u[1], u[0]], L, reel: null, utile: L, deb: [0, 0] });
      }
    }
    for (let i = 0; i < res.length; i++) {   // angles pleins : prolongement selon le virage
      const prec = i > 0 ? res[i - 1] : (pieceFermee() ? res[res.length - 1] : null);
      const suiv = i < res.length - 1 ? res[i + 1] : (pieceFermee() ? res[0] : null);
      if (prec) res[i].deb[0] = prolongement(virage(prec.u, res[i].u), ep);
      if (suiv) res[i].deb[1] = prolongement(virage(res[i].u, suiv.u), ep);
    }
    return res;
  }
  const { W, P } = dimensionsPiece(), murs = mursPiece();
  const cotes = [
    { id: 'A', O: [0, 0], u: [1, 0], n: [0, 1], L: W, utile: +etat.mur_a || 0 },
    { id: 'B', O: [0, 0], u: [0, 1], n: [1, 0], L: P, utile: +etat.mur_b || 0 },
    { id: 'C', O: [W, 0], u: [0, 1], n: [-1, 0], L: P, utile: +etat.mur_c || 0 },
    { id: 'D', O: [0, P], u: [1, 0], n: [0, -1], L: W, utile: +etat.mur_d || 0 },
  ];
  const res = [];
  for (const c of cotes) {
    const reel = murs.includes(c.id);
    if (!reel && !pieceFermee()) continue;
    // mur de conception : sa longueur à lui ; si la pièce est fermée, il se prolonge jusqu'au coin suivant
    const L = reel && !pieceFermee() ? c.utile : c.L;
    res.push({ ...c, L, reel: reel ? c.id : null });
  }
  return res;
}

// ---------------------------------------------------------------- repères du relevé (eau, électricité…)
// Notés dans l'onglet « Relevé » ; affichés sur les murs en 3D et en Plan 2D.
// « encombre » : le radiateur et l'obstacle prennent de la place, un caisson ne doit pas passer devant.
const POINTS = {
  eau: { nom: 'Eau', couleur: '#2b7bd6', bas: 500, w: 100, h: 100, prof: 20 },
  evacuation: { nom: 'Évacuation', couleur: '#5b6472', bas: 400, w: 100, h: 100, prof: 20 },
  electricite: { nom: 'Électricité', couleur: '#d69e00', bas: 1100, w: 80, h: 80, prof: 20 },
  gaz: { nom: 'Gaz', couleur: '#d9480f', bas: 500, w: 80, h: 80, prof: 20 },
  radiateur: { nom: 'Radiateur', couleur: '#a16207', bas: 150, w: 800, h: 600, prof: 100, encombre: true },
  obstacle: { nom: 'Obstacle', couleur: '#374151', bas: 0, w: 300, h: 2500, prof: 300, encombre: true },
};
function pointsReleve() {
  const liste = [];
  for (const e of etat.releve?.elements || []) {
    const d = POINTS[e.type];
    if (!d || !mursPiece().includes(e.mur)) continue;
    const val = (v, def) => (v === '' || v === undefined || v === null || Number.isNaN(+v) ? def : +v);
    liste.push({ id: e.id, type: e.type, mur: e.mur, x0: val(e.position, 0), w: Math.max(40, val(e.largeur, d.w)),
                 h: Math.max(40, val(e.hauteur, d.h)), bas: val(e.bas, d.bas), prof: d.prof, couleur: d.couleur,
                 nom: d.nom, note: e.note || '', encombre: !!d.encombre });
  }
  return liste;
}

// ---------------------------------------------------------------- implantation
// ---------------------------------------------------------------- appareils encastrés / posés
// « dedans » : dans une niche du caisson ; « dessus » : posé sur le plan de travail (caisson bas) ou sur le caisson
function modeleAppareil(c) { return options?.equipements?.[c.type]?.modeles?.[c.modele] || {}; }
function placeAppareil(c) { return modeleAppareil(c).place || options?.equipements?.[c.type]?.place || 'dedans'; }
function nicheAppareil(c) {
  const m = modeleAppareil(c);
  return { l: m.niche_l || Math.max(0, (+c.largeur || 0) - 35), h: m.niche_h || (+c.hauteur || 0) + 5 };
}
const HOTES = { dedans: new Set(['bas', 'haut', 'colonne']), dessus: new Set(['bas', 'tiroirs', 'colonne', 'haut']) };
const hoteValide = (c, h) => !!h && !EQUIP.has(h.type) && !OUV.has(h.type) && HOTES[placeAppareil(c)].has(h.type);
// Bas de la niche par défaut (mm depuis le bas du caisson) : four à hauteur des yeux dans une colonne, sous le plan
// dans un caisson bas, en bas d'un caisson haut ; empilé au-dessus d'un autre appareil déjà encastré
function nicheParDefaut(c, h) {
  const H = +h.hauteur || 0, nh = nicheAppareil(c).h, pieds = +etat.h_pieds || 0;
  const autres = etat.caissons.filter((x) => x !== c && x.hote === h.id && placeAppareil(x) === 'dedans');
  let y;
  if (c.type === 'frigo_integre') y = 0;
  else if (h.type === 'bas') y = H - nh;
  else if (h.type === 'haut') y = 0;
  else if (c.type === 'tiroir_chauffant' && autres.length) y = Math.min(...autres.map((x) => +x.niche_y || 0)) - nh;
  else if (autres.length) y = Math.max(...autres.map((x) => (+x.niche_y || 0) + nicheAppareil(x).h));
  else y = 900 - pieds;                           // bas du four à ~90 cm du sol
  return Math.round(Math.min(Math.max(0, y), Math.max(0, H - nh)));
}
// Le modèle qui va le mieux dans la largeur du caisson (le plus large qui rentre)
function adapterModele(c, h) {
  const modeles = options?.equipements?.[c.type]?.modeles || {}, li = (+h.largeur || 0) - 36;
  const cands = Object.entries(modeles).filter(([, m]) => (m.place || options.equipements[c.type].place) === placeAppareil(c))
    .filter(([, m]) => (placeAppareil(c) === 'dessus' ? m.largeur <= (+h.largeur || 0) : (m.niche_l || m.largeur) <= li + 0.5));
  if (!cands.length) return false;
  const [k, m] = cands.reduce((a, b) => (b[1].largeur > a[1].largeur ? b : a));
  if (c.modele === k) return false;
  Object.assign(c, { modele: k, largeur: m.largeur, hauteur: m.hauteur, profondeur: m.profondeur });
  return true;
}
// Place 3D d'un appareil reçu par le caisson h (place du caisson ph)
function placeHeberge(c, h, ph) {
  const w = +c.largeur || 0, d = +c.profondeur || 0, hw = +h.largeur || 0, hd = +h.profondeur || 0;
  const [cy0, cy1] = caisseVerticale(h), mode = placeAppareil(c);
  let y0, dz, dx = (hw - w) / 2 + (mode === 'dessus' ? +c.decalage || 0 : 0);
  if (mode === 'dedans') { y0 = cy0 + (+c.niche_y || 0); dz = hd - Math.min(d, hd); }          // façade au nu du caisson
  else {
    const surPlan = SOUS_PLAN_3D.has(h.type);
    y0 = cy1 + (surPlan ? epComptoir() : 0) - (c.type === 'plaque' ? (+c.hauteur || 0) - 6 : 0);  // plaque : encastrée dans le plan
    dz = Math.max(0, (hd - d) / 2 + (surPlan ? 20 : 0));
  }
  if (ph.libre) {
    const th = ph.rot * Math.PI / 180, ax = [Math.cos(th), -Math.sin(th)], av = [Math.sin(th), Math.cos(th)];
    const lat = dx + w / 2 - hw / 2, prof = dz + Math.min(d, hd) / 2 - hd / 2;
    return { libre: true, x: ph.x + ax[0] * lat + av[0] * prof, z: ph.z + ax[1] * lat + av[1] * prof, rot: ph.rot,
             w, d: Math.min(d, hd), y0, heberge: true, mode };
  }
  return { mur: ph.mur, x: ph.x + dx, w, recul: (ph.recul || 0) + dz, rang: 'heberge', y0, heberge: true, mode };
}

function implanter() {
  const places = {}, alertes = [], murs = {};
  const parMur = { A: [], B: [], C: [], D: [], I: [] };
  for (const m of mursActifs()) parMur[m] = parMur[m] || [];
  for (const c of etat.caissons) if (!estLibre(c) && !estHeberge(c)) parMur[murDe(c)].push(c);
  const longueurs = Object.fromEntries(mursActifs().map((m) => [m, geomMur(m).L]));
  // Dans le coin, le mur B commence derrière ce qui occupe le début du mur A (ou l'aile d'un caisson d'angle en L).
  // Si c'est le mur B qui a un caisson d'angle au coin, c'est le mur A qui commence derrière lui.
  const departB = { bas: 0, haut: 0 }, departA = { bas: 0, haut: 0 }, reserveFin = {};
  const premierBas = parMur.A.find((c) => RANG_BAS.has(c.type));
  const premierHaut = parMur.A.find((c) => RANG_HAUT.has(c.type));
  if (premierBas) {
    departB.bas = priseVoisin(premierBas);
    if (premierBas.type === 'colonne') departB.haut = +premierBas.profondeur || 0;
  }
  if (premierHaut && !(premierBas?.type === 'colonne')) departB.haut = priseVoisin(premierHaut);
  if (forme() !== 'libre' && mursActifs().includes('B')) {
    for (const rang of ['bas', 'haut']) {
      const R = rang === 'bas' ? RANG_BAS : RANG_HAUT;
      const a = parMur.A.find((c) => R.has(c.type)), b = (parMur.B || []).find((c) => R.has(c.type));
      if (estCoin(b) && !estCoin(a)) { departA[rang] = priseVoisin(b); departB[rang] = 0; }
    }
  }
  // Mur C (forme en U) : il commence derrière ce qui occupe la fin du mur A, s'il arrive jusqu'au coin
  const departC = { bas: 0, haut: 0 };
  {
    let xa = 0, xh = 0, dernierBas = null, dernierHaut = null;
    for (const c of parMur.A.filter((c) => RANG_BAS.has(c.type))) { xa += +c.largeur || 0; dernierBas = c; }
    for (const c of parMur.A.filter((c) => RANG_HAUT.has(c.type))) { xh += (+c.largeur || 0) + Math.max(0, +c.ecart || 0); dernierHaut = c; }
    const la = +etat.mur_a || 0;
    if (dernierBas && xa >= la - (+dernierBas.profondeur || 560)) {
      departC.bas = priseVoisin(dernierBas);
      if (dernierBas.type === 'colonne') departC.haut = departC.bas;
    }
    if (dernierHaut && xh >= la - (+dernierHaut.profondeur || 320)) departC.haut = Math.max(departC.haut, priseVoisin(dernierHaut));
    // caisson d'angle au début du mur C : il prend la fin du mur A
    if (forme() === 'U') {
      for (const rang of ['bas', 'haut']) {
        const R = rang === 'bas' ? RANG_BAS : RANG_HAUT;
        const runA = parMur.A.filter((c) => R.has(c.type)), a = runA[runA.length - 1];
        const cc = (parMur.C || []).find((c) => R.has(c.type));
        if (estCoin(cc) && !estCoin(a)) { departC[rang] = 0; reserveFin.A = Math.max(reserveFin.A || 0, priseVoisin(cc)); }
      }
    }
  }
  const depart = forme() === 'libre' ? {} : { A: departA, B: departB, C: departC };
  // Murs dessinés : chaque mur commence derrière ce qui occupe la fin du mur précédent (selon l'angle)
  const geoL = forme() === 'libre' ? geometrieLibre() : null;
  let precedent = null;
  if (geoL) {                            // caisson d'angle au début d'un mur dessiné : il prend la fin du mur précédent
    geoL.forEach((w, i) => {
      const suivant = geoL[i + 1];
      if (!suivant || !parMur[w.id] || !parMur[suivant.id]) return;
      for (const R of [RANG_BAS, RANG_HAUT]) {
        const cc = parMur[suivant.id].find((c) => R.has(c.type));
        if (estCoin(cc) && cc.coin !== 'fin') reserveFin[w.id] = Math.max(reserveFin[w.id] || 0, priseVoisin(cc));
      }
    });
  }

  for (const mur of mursActifs()) {
    if (geoL) {
      const i = geoL.findIndex((w) => w.id === mur);
      const phi = i > 0 ? virage(geoL[i - 1].u, geoL[i].u) : 0;
      depart[mur] = { bas: 0, haut: 0 };
      if (precedent && phi > 0.01 && phi < Math.PI - 0.01) {
        const t = Math.tan(phi / 2);
        if (precedent.bas && precedent.finBas > precedent.L - precedent.bas + 1) depart[mur].bas = Math.round((precedent.priseBas ?? precedent.bas * t));
        if (precedent.haut && precedent.finHaut > precedent.L - precedent.haut + 1) depart[mur].haut = Math.round((precedent.priseHaut ?? precedent.haut * t));
        if (precedent.colonne) depart[mur].haut = Math.max(depart[mur].haut, depart[mur].bas);
      }
    }
    let x = depart[mur]?.bas ?? 0;
    const colonnes = [];
    let finBas = x, finHaut = 0;
    for (const c of parMur[mur].filter((c) => RANG_BAS.has(c.type))) {
      const w = +c.largeur || 0;
      x += Math.max(0, +c.ecart || 0);   // espace libre voulu avant cet élément (glisser à la souris ou taper la distance)
      places[c.id] = { mur, x, w, rang: 'bas', recul: Math.max(0, +c.recul || 0) };
      if (GRANDS.has(c.type)) colonnes.push([x, x + w]);
      x += w; finBas = x;
    }
    x = depart[mur]?.haut ?? 0;
    for (const c of parMur[mur].filter((c) => RANG_HAUT.has(c.type))) {
      if (mur === 'I') {                 // rien à accrocher au-dessus d'un îlot
        alertes.push({ niveau: 'AVERTISSEMENT', caisson: c.repere, texte: 'un caisson haut ne peut pas aller sur l\'îlot : choisis un mur' });
        continue;
      }
      const w = +c.largeur || 0;
      x += Math.max(0, +c.ecart || 0);   // espace libre voulu avant ce caisson haut (réglé par l'utilisateur)
      let bouge = true;
      while (bouge) {
        bouge = false;
        for (const [a, b] of colonnes) if (x < b && x + w > a) { x = b; bouge = true; }
      }
      places[c.id] = { mur, x, w, rang: 'haut', recul: Math.max(0, +c.recul || 0) };
      x += w; finHaut = x;
    }
    const fin = Math.max(finBas, finHaut, ...colonnes.map((i) => i[1]));
    murs[mur] = { longueur: longueurs[mur], bas: finBas, haut: finHaut, fin };
    if (geoL) {                            // ce qui occupe la fin de ce mur, pour le mur suivant
      const bas = parMur[mur].filter((c) => RANG_BAS.has(c.type)), hauts = parMur[mur].filter((c) => RANG_HAUT.has(c.type));
      const dB = bas[bas.length - 1], dH = hauts[hauts.length - 1];
      precedent = { L: longueurs[mur], finBas, finHaut, bas: dB ? +dB.profondeur || 0 : 0, haut: dH ? +dH.profondeur || 0 : 0,
                    colonne: dB?.type === 'colonne',
                    priseBas: ANGLE_L.has(dB?.type) ? priseVoisin(dB) : undefined, priseHaut: ANGLE_L.has(dH?.type) ? priseVoisin(dH) : undefined };
    }
    // caissons d'angle : de quel côté est le coin (début ou fin du mur) ; ailleurs qu'au bout du mur, on prévient
    for (const R of [RANG_BAS, RANG_HAUT]) {
      const run = parMur[mur].filter((c) => R.has(c.type));
      run.forEach((c, i) => {
        if (!estCoin(c) || !places[c.id]) return;
        const seul = run.length === 1;
        places[c.id].coin = seul ? (c.coin === 'fin' ? 'fin' : 'debut') : i === 0 ? 'debut' : i === run.length - 1 ? 'fin' : null;
        if (!places[c.id].coin) {
          places[c.id].coin = c.coin === 'fin' ? 'fin' : 'debut';
          alertes.push({ niveau: 'AVERTISSEMENT', caisson: c.repere, texte: 'un caisson d\'angle va dans un coin : place-le au début ou à la fin du mur' });
        }
      });
    }
    if (reserveFin[mur] && fin > longueurs[mur] - reserveFin[mur] + 0.5) {
      alertes.push({ niveau: 'ERREUR', caisson: `Mur ${mur}`, texte: `les caissons arrivent dans le coin pris par le caisson d'angle du mur voisin (${fmt(fin)} pour ${fmt(longueurs[mur] - reserveFin[mur])} mm libres)` });
    }
    if (fin > longueurs[mur] + 0.5) {        // jamais au-delà du mur : erreur (l'export et le CNC sont bloqués)
      alertes.push({ niveau: 'ERREUR', caisson: mur === 'I' ? 'Îlot' : `Mur ${mur}`,
        texte: mur === 'I' ? `les caissons font ${fmt(fin)} mm pour un îlot de ${fmt(longueurs[mur])} mm`
          : `les caissons dépassent le mur de ${fmt(fin - longueurs[mur])} mm (${fmt(fin)} pour ${fmt(longueurs[mur])} mm)` });
    }
  }
  // caissons posés librement : dans la pièce, sans chevaucher un autre élément à la même hauteur
  const libres = {};
  const bp = bornesPiece(), segs = cotesPiece();
  // derrière un mur : un coin de l'emprise est au-delà de la face d'un mur (dans sa longueur)
  const derriereUnMur = (e) => [[e.x0, e.z0], [e.x1, e.z0], [e.x0, e.z1], [e.x1, e.z1]].some(([x, z]) => segs.some((w) => {
    const a = (x - w.O[0]) * w.u[0] + (z - w.O[1]) * w.u[1], p = (x - w.O[0]) * w.n[0] + (z - w.O[1]) * w.n[1];
    return a > 1 && a < w.L - 1 && p < -1 && p > -epMur() - 400;
  }));
  const tous = etat.caissons.filter((c) => estLibre(c));
  for (const c of tous) {
    const e = empreinte(c);
    libres[c.id] = { libre: true, x: e.x, z: e.z, rot: e.rot, w: e.w, d: e.d, rang: RANG_HAUT.has(c.type) ? 'haut' : 'bas' };
    const dehors = forme() === 'libre' ? derriereUnMur(e)
      : e.x0 < bp.x0 - 1 || e.z0 < bp.z0 - 1 || e.x1 > bp.x1 + 1 || e.z1 > bp.z1 + 1;
    if (dehors) {
      alertes.push({ niveau: 'AVERTISSEMENT', caisson: c.repere, texte: 'posé librement : il sort de la pièce (traverse un mur)' });
    }
  }
  implant.places = places;                     // pour empreinteMur pendant le contrôle
  for (const c of tous) {
    const e = empreinte(c);
    for (const o of etat.caissons) {
      if (o === c || !hauteursSeCroisent(c, o)) continue;
      const f = estLibre(o) ? empreinte(o) : empreinteMur(o);
      if (!f || !seCroisent(e, f)) continue;
      if (estLibre(o) && etat.caissons.indexOf(o) < etat.caissons.indexOf(c)) continue;   // une seule alerte par paire
      alertes.push({ niveau: 'AVERTISSEMENT', caisson: c.repere, texte: `posé librement : il chevauche ${o.repere}` });
    }
  }
  // caissons hauts : au moins 600 mm au-dessus des caissons bas (sans plan de travail)
  const hBas = options?.types_caisson?.bas?.hauteur ?? 720, ecart = options?.ecart_bas_haut ?? 600;
  for (const c of etat.caissons) {
    if (c.type !== 'haut') continue;
    const espace = hautDesHauts() - (+c.hauteur || 0) - ((+etat.h_pieds || 0) + hBas);
    if (espace < ecart) {
      alertes.push({ niveau: 'AVERTISSEMENT', caisson: c.repere,
        texte: `seulement ${fmt(espace)} mm au-dessus des caissons bas (${fmt(ecart)} demandés) : caisson haut trop haut de ${fmt(ecart - espace)} mm` });
    }
  }
  // ouvertures : sur le mur, et rien ne doit passer devant
  const pieds = +etat.h_pieds || 0, ec = epComptoir();
  const zoneVerticale = (c) => {
    const h = +c.hauteur || 0;
    if (RANG_HAUT.has(c.type)) return [hautDesHauts() - h, hautDesHauts()];
    if (c.type === 'four' || c.type === 'frigo') return [0, h];
    if (c.type === 'colonne') return [0, pieds + h];
    return [0, pieds + h + ec];      // bas, tiroirs, lave-vaisselle (+ comptoir)
  };
  // îlot : il doit rester un passage d'au moins PASSAGE_ILOT (1 200 mm, règle de l'atelier) tout autour
  if (ilotActif()) {
    const g = geomMur('I'), d = profondeurIlot();
    const avant = +etat.ilot_y || 0;
    const fondA = Math.max(0, ...parMur.A.filter((c) => RANG_BAS.has(c.type)).map((c) => +c.profondeur || 0)) + epComptoirDebord();
    if (avant - fondA < PASSAGE_ILOT) {
      alertes.push({ niveau: 'AVERTISSEMENT', caisson: 'Îlot',
        texte: `passage de ${fmt(avant - fondA)} mm seulement entre le mur A et l'îlot (${fmt(PASSAGE_ILOT)} mm minimum)` });
    }
    const fondCote = (m) => Math.max(0, ...parMur[m].filter((c) => RANG_BAS.has(c.type)).map((c) => +c.profondeur || 0)) + (parMur[m].length ? epComptoirDebord() : 0);
    const gauche = g.O[0] - fondCote('B'), droite = (+etat.mur_a || 0) - (g.O[0] + g.L) - fondCote('C');
    if (gauche < PASSAGE_ILOT) alertes.push({ niveau: 'AVERTISSEMENT', caisson: 'Îlot',
      texte: `passage de ${fmt(gauche)} mm seulement entre le mur B et l'îlot (${fmt(PASSAGE_ILOT)} mm minimum)` });
    if (droite < PASSAGE_ILOT) alertes.push({ niveau: 'AVERTISSEMENT', caisson: 'Îlot',
      texte: `passage de ${fmt(droite)} mm seulement entre l'îlot et le mur C (${fmt(PASSAGE_ILOT)} mm minimum)` });
    if (forme() === 'parallele') {
      const fondD = Math.max(0, ...parMur.D.filter((c) => RANG_BAS.has(c.type)).map((c) => +c.profondeur || 0)) + epComptoirDebord();
      const libre = (+etat.largeur_piece || 0) - fondD - (avant + d);
      if (libre < PASSAGE_ILOT) alertes.push({ niveau: 'AVERTISSEMENT', caisson: 'Îlot',
        texte: `passage de ${fmt(libre)} mm seulement entre l'îlot et le mur D (${fmt(PASSAGE_ILOT)} mm minimum)` });
    }
    if (pieceFermee()) {                     // pièce fermée : passage entre l'îlot et le mur d'en face
      const libre = dimensionsPiece().P - (avant + d);
      if (libre < PASSAGE_ILOT) alertes.push({ niveau: 'AVERTISSEMENT', caisson: 'Îlot',
        texte: `passage de ${fmt(libre)} mm seulement entre l'îlot et le mur d'en face (${fmt(PASSAGE_ILOT)} mm minimum) : agrandis la profondeur de la pièce ou recule l'îlot` });
    }
    if (g.O[0] < 0 || g.O[0] + g.L > (+etat.mur_a || 0)) {
      alertes.push({ niveau: 'AVERTISSEMENT', caisson: 'Îlot', texte: 'l\'îlot sort de la pièce (position ou longueur à revoir)' });
    }
  }
  for (const o of etat.ouvertures || []) {
    const mur = murDe(o);
    if (mur === 'I') continue;
    const x0 = +o.position || 0, x1 = x0 + (+o.largeur || 0);
    let y0 = o.type === 'porte' ? 0 : +o.allege || 0, y1 = y0 + (+o.hauteur || 0);
    if (OBST.has(o.type)) ({ y0, y1 } = boiteObstacle(o));
    const Lm = longueurs[mur] ?? geomMur(mur).L;
    if (x1 > Lm + 0.5 || x0 < 0) {
      alertes.push({ niveau: 'AVERTISSEMENT', caisson: o.repere,
        texte: `${NOMS_TYPES[o.type].toLowerCase()} en dehors du ${nomMurMin(mur)} (${fmt(x0)} à ${fmt(x1)} pour ${fmt(Lm)} mm)` });
    }
    for (const c of parMur[mur] || []) {
      const pl = places[c.id];
      if (!pl) continue;
      const [cy0, cy1] = zoneVerticale(c);
      if (OBST.has(o.type) && (+c.recul || 0) >= (+o.saillie || 0)) continue;   // caisson décollé du mur : il passe devant
      if (OBST.has(o.type) && CAISSONS_FAB.has(c.type)) continue;     // caisson fabriqué : il est entaillé (le moteur le signale)
      if (pl.x < x1 && pl.x + pl.w > x0 && cy0 < y1 && cy1 > y0) {
        alertes.push({ niveau: 'AVERTISSEMENT', caisson: c.repere,
          texte: o.type === 'porte' ? `bloque la porte ${o.repere}`
            : OBST.has(o.type) ? `touche ${o.type === 'poutre' ? 'la' : 'le'} ${NOMS_TYPES[o.type].toLowerCase()} ${o.repere} (${fmt(x0)} à ${fmt(x1)} mm, saillie ${fmt(+o.saillie || 0)} mm) : un appareil ne peut pas être entaillé, décale-le`
            : `passe devant la fenêtre ${o.repere}` });
      }
    }
  }
  for (const p of pointsReleve().filter((x) => x.encombre)) {
    for (const c of parMur[p.mur] || []) {
      const pl = places[c.id];
      if (!pl) continue;
      const [cy0, cy1] = zoneVerticale(c);
      if (pl.x < p.x0 + p.w && pl.x + pl.w > p.x0 && cy0 < p.bas + p.h && cy1 > p.bas) {
        alertes.push({ niveau: 'AVERTISSEMENT', caisson: c.repere,
          texte: `passe devant ${p.type === 'radiateur' ? 'le radiateur' : 'l\'obstacle'} noté au relevé (mur ${p.mur}, à ${fmt(p.x0)} mm du coin)` });
      }
    }
  }
  implant = { places, murs, alertes, libres, heberges: {} };
  // appareils encastrés ou posés : leur place vient du caisson qui les reçoit
  for (const c of etat.caissons.filter(estHeberge)) {
    const h = trouver(c.hote), ph = h && (places[h.id] || libres[h.id]);
    if (!ph) { alertes.push({ niveau: 'ERREUR', caisson: c.repere, texte: 'le caisson qui le reçoit n\'existe plus : choisis-en un dans l\'inspecteur' }); continue; }
    implant.heberges[c.id] = placeHeberge(c, h, ph);
    if (c.type === 'plaque' && placeAppareil(c) === 'dessus' && SOUS_PLAN_3D.has(h.type)) {
      const m = options?.equipements?.plaque?.modeles?.[c.modele] || {};
      alertes.push({ niveau: 'AVERTISSEMENT', caisson: h.repere,
        texte: `découpe du plan de travail pour la plaque ${c.repere} : ${fmt(m.decoupe_l || (+c.largeur || 0) - 30)} × ${fmt(m.decoupe_p || 490)} mm, centrée sur ${h.repere}` });
    }
  }
}

// ---------------------------------------------------------------- 3D
const conteneur = $('vue3d');
const rendu = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });   // alpha : fond studio en plein écran
rendu.setPixelRatio(window.devicePixelRatio);
rendu.shadowMap.type = THREE.PCFSoftShadowMap;        // ombres douces (qualité haute et maximale)
rendu.setClearColor(0xf0f0f3);          // thème « Ardoise » : gris ardoise très clair (Radix slate-3)
conteneur.appendChild(rendu.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 10, 60000);
camera.position.set(2500, 2600, 5200);
const controles = new OrbitControls(camera, rendu.domElement);
controles.enableDamping = true;
controles.target.set(1500, 900, 300);
scene.add(new THREE.HemisphereLight(0xfffaf2, 0xb8b2a6, 2.3));   // lumière du jour, légèrement chaude
const soleil = new THREE.DirectionalLight(0xffffff, 1.6);
soleil.position.set(2000, 4000, 5000);
soleil.shadow.bias = -0.0004;
soleil.shadow.normalBias = 2;
soleil.shadow.intensity = 0.45;                   // ombres légères : on voit le relief sans assombrir les façades
scene.add(soleil, soleil.target);

// Qualité de l'image 3D : définition (pixels calculés par pixel d'écran) et ombres.
// « Haute » : image calculée au moins en double définition (bords nets même sur un écran ordinaire) + ombres douces.
const QUALITES = {
  normale: { nom: 'Normale', definition: 1, ombres: 0 },
  haute: { nom: 'Haute', definition: 2, ombres: 2048 },
  maximale: { nom: 'Maximale', definition: 3, ombres: 4096 },
};
let qualite = 'haute';
try { qualite = QUALITES[localStorage.getItem('cuisine3d-qualite')] ? localStorage.getItem('cuisine3d-qualite') : 'haute'; } catch (e) { /* rien */ }
function appliquerQualite() {
  const q = QUALITES[qualite];
  rendu.setPixelRatio(Math.min(4, Math.max(window.devicePixelRatio || 1, q.definition)));
  rendu.shadowMap.enabled = q.ombres > 0;
  soleil.castShadow = q.ombres > 0;
  if (q.ombres && soleil.shadow.mapSize.x !== q.ombres) {
    soleil.shadow.mapSize.set(q.ombres, q.ombres);
    soleil.shadow.map?.dispose(); soleil.shadow.map = null;
  }
  rendu.shadowMap.needsUpdate = true;
  scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
}
// le soleil suit la pièce : ses ombres couvrent toute la cuisine
function cadrerOmbres(x0, z0, x1, z1) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, r = Math.max(x1 - x0, z1 - z0) / 2 + 1500;
  soleil.target.position.set(cx, 0, cz);
  soleil.position.set(cx + 2000, 6000, cz + 4500);
  const c = soleil.shadow.camera;
  c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 100; c.far = 20000;
  c.updateProjectionMatrix();
}
const soleil2 = new THREE.DirectionalLight(0xffffff, 0.6);
soleil2.position.set(-3000, 2000, 1000);
scene.add(soleil2);

const MAT = {
  caisson: new THREE.MeshStandardMaterial({ color: 0xf6f5f1, roughness: 0.85 }),
  facade: new THREE.MeshStandardMaterial({ color: 0xf3f2ee, roughness: 0.55 }),   // façades blanc mat
  poignee: new THREE.MeshStandardMaterial({ color: 0x55585c, metalness: 0.6, roughness: 0.35 }),
  interieur: new THREE.MeshStandardMaterial({ color: 0xe7e1d6, roughness: 0.8 }),
  comptoir: new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.5 }),
  plinthe: new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.8 }),
  sol: new THREE.MeshStandardMaterial({ color: 0xd9d4cb, roughness: 1 }),
  // un seul côté : vu de derrière, un mur devient transparent (on voit toujours dans la pièce)
  mur: new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 1, side: THREE.FrontSide }),
};
// ---- couleurs de façade (unies ou effet bois), une matière 3D par couleur et par sens du fil
const teintes = () => options?.teintes_facade || {};
const teinteDe = (c) => (c?.couleur_facade && teintes()[c.couleur_facade] ? c.couleur_facade
  : (teintes()[etat.couleur_facade] ? etat.couleur_facade : options?.teinte_defaut || 'blanc_mat'));
const toilesBois = {};
// Image de bois dessinée (veines fines, quelques nœuds pour le pin) : sert à la 3D et aux pastilles du choix.
function toileBois(code) {
  if (toilesBois[code]) return toilesBois[code];
  const t = teintes()[code] || {};
  const toile = document.createElement('canvas');
  toile.width = 512; toile.height = 1024;                // double définition : veines nettes de près
  const ctx = toile.getContext('2d');
  ctx.scale(2, 2);
  ctx.fillStyle = t.hex || '#c9a272'; ctx.fillRect(0, 0, 256, 512);
  let graine = [...code].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
  const alea = () => ((graine = (graine * 1664525 + 1013904223) >>> 0) / 4294967296);
  const noeuds = code.startsWith('pin') ? [[60 + alea() * 140, 80 + alea() * 120], [40 + alea() * 170, 300 + alea() * 150]] : [];
  for (let i = 0; i < 70; i++) {                       // veines : lignes ondulées dans le sens de la hauteur
    const x0 = alea() * 256, amp = 2 + alea() * 6, per = 80 + alea() * 200, ph = alea() * 6.3;
    ctx.strokeStyle = t.hex2 || '#8a6a45';
    ctx.globalAlpha = 0.12 + alea() * 0.35;
    ctx.lineWidth = 0.6 + alea() * 2.2;
    ctx.beginPath();
    for (let y = 0; y <= 512; y += 8) {
      let x = x0 + amp * Math.sin(y / per * 6.3 + ph);
      for (const [nx, ny] of noeuds) {                  // les veines contournent les nœuds
        const dy = y - ny, dx = x - nx, r = 26;
        if (Math.abs(dy) < r * 2 && Math.abs(dx) < r) x += Math.sign(dx || 1) * (r - Math.abs(dx)) * Math.cos(dy / (r * 2) * 1.57);
      }
      if (y === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 0.8;
  for (const [nx, ny] of noeuds) {
    ctx.fillStyle = t.hex2 || '#8a6a45';
    ctx.beginPath(); ctx.ellipse(nx, ny, 9, 14, 0, 0, 6.3); ctx.fill();
    ctx.strokeStyle = t.hex2; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(nx, ny, 15, 22, 0, 0, 6.3); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return (toilesBois[code] = toile);
}
const matsFacade = {};
function matFacade(code, horizontal = false) {
  const cle = `${code}|${horizontal ? 'h' : 'v'}`;
  if (matsFacade[cle]) return matsFacade[cle];
  const t = teintes()[code];
  if (!t) return MAT.facade;
  const m = new THREE.MeshStandardMaterial({ color: t.bois ? 0xffffff : t.hex, roughness: t.lustre ? 0.22 : t.bois ? 0.62 : 0.55 });
  if (t.bois) {
    const tex = new THREE.CanvasTexture(toileBois(code));
    tex.colorSpace = THREE.SRGBColorSpace;
    if (horizontal) { tex.center.set(0.5, 0.5); tex.rotation = Math.PI / 2; }   // fil horizontal (tiroirs, relevantes)
    tex.userData.garder = true;
    tex.anisotropy = rendu.capabilities.getMaxAnisotropy();   // veines nettes même vues de biais          // partagée : pas libérée à chaque reconstruction
    m.map = tex;
  }
  return (matsFacade[cle] = m);
}

const COULEUR_CONTOUR = { normal: 0x4a5560, ERREUR: 0xe53e3e, AVERTISSEMENT: 0xd69e2e, sel: 0x3e63dd };
// Façades fines : sans gros contour noir (contour seulement si choisi, en erreur ou en avertissement),
// et les chants avant de la caisse sont foncés : les joints de 3 mm entre façades se lisent comme un trait fin.
const MAT_CONTOUR_FIN = new THREE.LineBasicMaterial({ color: 0xb9bfc6, transparent: true, opacity: 0.35 });
const MAT_CHANT_JOINT = new THREE.MeshStandardMaterial({ color: 0x80868d, roughness: 0.85 });
function materiauContour(couleur) {
  return couleur === COULEUR_CONTOUR.normal ? MAT_CONTOUR_FIN : new THREE.LineBasicMaterial({ color: couleur });
}
// panneau de caisse dont la face avant (le chant) est foncée
function boiteChant(w, h, d, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 1), Math.max(h, 1), Math.max(d, 1)),
    [MAT.caisson, MAT.caisson, MAT.caisson, MAT.caisson, MAT_CHANT_JOINT, MAT.caisson]);
  m.position.set(x, y, z);
  return m;
}

let groupeCuisine = new THREE.Group();
scene.add(groupeCuisine);
let pickables = [];

function boite(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 1), Math.max(h, 1), Math.max(d, 1)), mat);
  m.position.set(x, y, z);
  return m;
}

function etiquette(texte, couleur) {
  const toile = document.createElement('canvas');
  toile.width = 128; toile.height = 64;
  const ctx = toile.getContext('2d');
  ctx.fillStyle = couleur; ctx.beginPath(); ctx.roundRect(4, 8, 120, 48, 12); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '600 30px Manrope, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(texte, 64, 33);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(toile), depthTest: false }));
  sprite.scale.set(240, 120, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function niveauCaisson(repere) {
  const tous = [...(resultat?.controles || []), ...implant.alertes];
  if (tous.some((m) => m.caisson === repere && m.niveau === 'ERREUR')) return 'ERREUR';
  if (tous.some((m) => m.caisson === repere && m.niveau === 'AVERTISSEMENT')) return 'AVERTISSEMENT';
  return null;
}

const MAT_EQ = {
  inox: new THREE.MeshStandardMaterial({ color: 0xc4c8cd, metalness: 0.55, roughness: 0.35 }),
  noir: new THREE.MeshStandardMaterial({ color: 0x1f2328, roughness: 0.4 }),
  vitre: new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.15, metalness: 0.3 }),
  bac: new THREE.MeshStandardMaterial({ color: 0x9aa1a8, metalness: 0.6, roughness: 0.3 }),
  cadre: new THREE.MeshStandardMaterial({ color: 0xf7f7f5, roughness: 0.6 }),
  verre: new THREE.MeshStandardMaterial({ color: 0xa9d4f5, transparent: true, opacity: 0.45, roughness: 0.05 }),
  vantail: new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.7 }),
};

// Pose un groupe construit « face au mur » (x le long, z vers la pièce) sur n'importe quel mur ou sur l'îlot
function placer(g, place, w, y0) {
  if (place.libre) {                     // posé librement : le centre de l'emprise sur (x, z), tourné de rot
    const th = place.rot * Math.PI / 180, a = w / 2, b = (place.d || 0) / 2;
    g.rotation.y = th;
    g.position.set(place.x - (a * Math.cos(th) + b * Math.sin(th)), y0, place.z - (-a * Math.sin(th) + b * Math.cos(th)));
    return;
  }
  const { O, u, n } = geomMur(place.mur);
  const th = Math.atan2(n[0], n[1]);
  g.rotation.y = th;
  const xLocal = [Math.cos(th), -Math.sin(th)];
  const a = xLocal[0] * u[0] + xLocal[1] * u[1] > 0 ? place.x : place.x + w;
  const r = place.recul || 0;                            // décollé du mur (devant un poteau, une conduite…)
  g.position.set(O[0] + u[0] * a + n[0] * r, y0, O[1] + u[1] * a + n[1] * r);
}

function contourEtEtiquette(g, el, corps, hauteurEtiquette, d) {
  const niveau = niveauCaisson(el.repere);
  const couleur = el.id === selection ? COULEUR_CONTOUR.sel : (COULEUR_CONTOUR[niveau] || COULEUR_CONTOUR.normal);
  const contour = new THREE.LineSegments(new THREE.EdgesGeometry(corps.geometry), materiauContour(couleur));
  contour.position.copy(corps.position);
  g.add(contour);
  const etq = etiquette(el.repere || '?', el.id === selection ? '#3e63dd'
    : niveau === 'ERREUR' ? '#c53030' : niveau === 'AVERTISSEMENT' ? '#b7791f' : '#e07b24');
  etq.position.set(corps.position.x, hauteurEtiquette, d);
  g.add(etq);
}

function construireHotte3D(c, place) {
  const g = new THREE.Group();
  const w = +c.largeur || 0, h = Math.max(200, +c.hauteur || 0), d = +c.profondeur || 0;
  const y0 = hautDesHauts() - h;                     // le haut est aligné sur les caissons hauts
  const casq = Math.min(160, h * 0.3), lc = Math.min(300, w * 0.4);
  const corps = boite(w, h, d, MAT_EQ.inox, w / 2, h / 2, d / 2);
  corps.visible = false;                             // sert au contour et à la sélection
  g.add(corps);
  g.add(boite(w, casq, d, c.modele === 'vitree' ? MAT_EQ.vitre : MAT_EQ.inox, w / 2, casq / 2, d / 2));   // casquette (verre si vitrée)
  g.add(boite(w - 40, 8, d - 40, MAT_EQ.noir, w / 2, 2, d / 2));                           // filtres
  g.add(boite(lc, h - casq, Math.min(260, d * 0.55), MAT_EQ.inox, w / 2, casq + (h - casq) / 2, Math.min(260, d * 0.55) / 2));  // cheminée
  contourEtEtiquette(g, c, corps, h + 90, d / 2);
  g.traverse((o) => { if (o.isMesh) { o.userData.id = c.id; pickables.push(o); } });
  placer(g, place, w, y0);
  return g;
}

function construireEquipement3D(c, place) {
  if (c.type === 'hotte') return construireHotte3D(c, place);
  if (APP_HEBERGE.has(c.type)) return construireAppareil3D(c, place);
  const g = new THREE.Group();
  const w = +c.largeur || 0, h = +c.hauteur || 0, d = +c.profondeur || 0;
  const hBas = (+etat.h_pieds || 0) + (options?.types_caisson?.bas?.hauteur ?? 720);
  const y0 = c.type === 'lave_vaisselle' ? (+etat.h_pieds || 0) : c.type === 'cave_vin' ? Math.max(0, hBas - h) : 0;
  const corps = boite(w, h, d, MAT_EQ.inox, w / 2, h / 2, d / 2);
  g.add(corps);
  if (c.type === 'cave_vin') {                       // porte vitrée, clayettes, plan de travail par-dessus
    g.add(boite(w - 30, h - 70, 8, MAT_EQ.vitre, w / 2, (h - 70) / 2 + 15, d + 4));
    for (let k = 1; k < 7; k++) g.add(boite(w - 80, 6, d - 80, MAT_EQ.inox, w / 2, 20 + k * (h - 100) / 7, d / 2));
    g.add(boite(w - 6, 50, 6, MAT_EQ.noir, w / 2, h - 30, d + 3));
    g.add(boite(14, h * 0.45, 26, MAT.poignee, w - 40, h * 0.5, d + 13));
    if (y0 > 0) g.add(boite(w, y0, 16, MAT.plinthe, w / 2, -y0 / 2, d - 50));
    const ec = epComptoir(), pd = d + 18 + (options?.debord_plan ?? 20) - 10;
    if (ec > 0) g.add(boite(w, ec, pd, matComptoir(w, pd), w / 2, h + ec / 2, pd / 2));
  }
  if (c.type === 'four') {
    g.add(boite(w - 40, h * 0.5, 6, MAT_EQ.inox, w / 2, h * 0.36, d + 2));            // cadre de la porte
    g.add(boite(w - 120, h * 0.36, 8, MAT_EQ.vitre, w / 2, h * 0.34, d + 5));          // vitre du four
    g.add(boite(w - 140, 16, 26, MAT.poignee, w / 2, h * 0.62, d + 13));              // poignée
    g.add(boite(w, 14, d, MAT_EQ.noir, w / 2, h + 7, d / 2));                         // table de cuisson
    g.add(boite(w, 90, 40, MAT_EQ.inox, w / 2, h + 45, 20));                          // dosseret de commandes
    const feux = c.modele === 'large'                                                  // 36 po : 6 feux
      ? [[0.2, 0.32], [0.5, 0.32], [0.8, 0.32], [0.2, 0.68], [0.5, 0.68], [0.8, 0.68]]
      : [[0.3, 0.32], [0.7, 0.32], [0.3, 0.68], [0.7, 0.68]];
    const r = c.modele === 'large' ? w * 0.08 : w * 0.11;
    for (const [fx, fz] of feux) {
      const feu = new THREE.Mesh(new THREE.TorusGeometry(r, 3, 6, 40), MAT_ANNEAU);   // zone de cuisson (vitrocéramique)
      feu.rotation.x = Math.PI / 2; feu.position.set(w * fx, h + 15, d * fz); g.add(feu);
    }
  } else if (c.type === 'frigo') {
    const poignee = (x, y, hp) => g.add(boite(14, hp, 30, MAT.poignee, x, y, d + 15));
    if (c.modele === 'deux_portes') {                  // 2 portes côte à côte en haut, tiroir congélateur en bas
      const hc = h * 0.3;
      g.add(boite(w - 6, 6, 4, MAT_EQ.noir, w / 2, hc, d + 2));
      g.add(boite(6, h - hc - 10, 4, MAT_EQ.noir, w / 2, hc + (h - hc) / 2, d + 2));
      poignee(w / 2 - 40, hc + (h - hc) * 0.5, h * 0.3); poignee(w / 2 + 40, hc + (h - hc) * 0.5, h * 0.3);
      g.add(boite(w * 0.6, 14, 30, MAT.poignee, w / 2, hc - 60, d + 15));
    } else if (c.modele === 'cote_a_cote') {           // américain : congélateur à gauche, pleine hauteur
      const xs = w * 0.42;
      g.add(boite(6, h - 10, 4, MAT_EQ.noir, xs, h / 2, d + 2));
      poignee(xs - 40, h * 0.55, h * 0.45); poignee(xs + 40, h * 0.55, h * 0.45);
      g.add(boite(w * 0.2, h * 0.16, 4, MAT_EQ.noir, xs / 2, h * 0.62, d + 3));     // distributeur d'eau
    } else if (c.modele === 'compact') {               // une seule porte
      poignee(w - 50, h * 0.6, h * 0.35);
    } else {                                           // standard : congélateur en haut
      g.add(boite(w - 6, 6, 4, MAT_EQ.noir, w / 2, h * 0.72, d + 2));
      poignee(w - 50, h * 0.84, h * 0.16);
      poignee(w - 50, h * 0.45, h * 0.3);
    }
  } else if (c.type === 'lave_vaisselle') {
    if (c.modele === 'integre') {                      // façade assortie aux caissons, bandeau caché
      g.add(boite(w - 4, h - 4, 18, matFacade(teinteDe(c)), w / 2, h / 2, d + 9));
      g.add(boite(w - 160, 14, 24, MAT.poignee, w / 2, h - 90, d + 30));
    } else {
      g.add(boite(w - 6, 80, 6, MAT_EQ.noir, w / 2, h - 50, d + 3));                  // bandeau de commandes
      g.add(boite(w - 160, 14, 24, MAT.poignee, w / 2, h - 130, d + 12));
    }
    if (y0 > 0) g.add(boite(w, y0, 16, MAT.plinthe, w / 2, -y0 / 2, d - 50));
    const ec = epComptoir();
    const pd = d + 18 + (options?.debord_plan ?? 20);
    const rc = estLibre(c) ? 0 : Math.max(0, +c.recul || 0);   // décollé du mur : le plan de travail va jusqu'au mur
    if (ec > 0) g.add(boite(w, ec, pd + rc, matComptoir(w, pd + rc), w / 2, h + ec / 2, (pd - rc) / 2));
  }
  contourEtEtiquette(g, c, corps, h + (c.type === 'four' ? 190 : 140), d / 2);
  g.traverse((o) => { if (o.isMesh) { o.userData.id = c.id; pickables.push(o); } });
  placer(g, place, w, y0);
  return g;
}

// Évier, égouttoir et mitigeur posés sur le comptoir d'un caisson bas
function ajouterEvier(g, c, w, h, d) {
  const ec = epComptoir(), y = h + ec;
  const prof = Math.min(440, d - 120), zc = d / 2 + 40;
  const largeurBacs = c.evier === 'double' ? Math.min(w - 80, 2 * 380 + 40) : Math.min(w - 80, 460);
  const x0 = w / 2 - largeurBacs / 2;
  const nb = c.evier === 'double' ? 2 : 1, lb = (largeurBacs - (nb - 1) * 40) / nb;
  for (let i = 0; i < nb; i++) {
    const bac = boite(lb, 6, prof, MAT_EQ.bac, x0 + lb / 2 + i * (lb + 40), y + 1, zc);
    g.add(bac);
    g.add(boite(lb - 30, 4, prof - 30, MAT_EQ.noir, x0 + lb / 2 + i * (lb + 40), y + 3, zc));
  }
  if (c.egouttoir === 'gauche' || c.egouttoir === 'droite') {
    const le = 380, xe = c.egouttoir === 'gauche' ? x0 - le / 2 - 10 : x0 + largeurBacs + le / 2 + 10;
    g.add(boite(le, 4, prof, MAT_EQ.bac, xe, y + 1, zc));
    for (let k = -3; k <= 3; k++) g.add(boite(le - 60, 3, 8, MAT_EQ.inox, xe, y + 5, zc + k * (prof / 8)));
  }
  if (c.mitigeur !== 'non') {
    const zp = zc - prof / 2 - 40, mat = etat.poignee === 'barre_noire' ? MAT_NOIR_MAT : MAT_EQ.inox;
    const pied = new THREE.Mesh(new THREE.CylinderGeometry(18, 24, 300, 20), mat);
    pied.position.set(w / 2, y + 150, zp); g.add(pied);
    const arc = new THREE.Mesh(new THREE.TorusGeometry(110, 11, 12, 24, Math.PI), mat);   // bec en col de cygne
    arc.rotation.y = -Math.PI / 2; arc.position.set(w / 2, y + 300, zp + 110); g.add(arc);
    const bec = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 70, 16), mat);
    bec.position.set(w / 2, y + 265, zp + 220); g.add(bec);
    g.add(boite(14, 60, 14, mat, w / 2 + 30, y + 200, zp));                            // manette
  }
}

// Appareil encastré (dans une niche) ou posé : façade au nu des portes, détails selon le type
function construireAppareil3D(c, place) {
  const g = new THREE.Group();
  const w = +c.largeur || 0, h = +c.hauteur || 0, d = Math.max(20, place.d ?? (+c.profondeur || 0));
  const dedans = place.mode === 'dedans', z = d + (dedans ? 18 : 0);          // façade au même plan que les portes
  const corps = boite(w, h, d, MAT_EQ.noir, w / 2, h / 2, d / 2);
  g.add(corps);
  const verre = (x, y, l, hh, mat = MAT_EQ.noir) => g.add(boite(l, hh, 8, mat, x, y, z + 4));
  if (c.type === 'plaque') {                                 // plaque : verre noir au ras du plan, foyers
    g.remove(corps);
    const p = boite(w, 6, d, MAT_EQ.noir, w / 2, h - 3, d / 2); g.add(p);
    const gaz = (c.modele || '').startsWith('g');
    const n = w > 700 ? 5 : w < 400 ? 2 : 4;
    const pos = n === 5 ? [[0.2, 0.3], [0.2, 0.7], [0.5, 0.5], [0.8, 0.3], [0.8, 0.7]] : n === 2 ? [[0.5, 0.28], [0.5, 0.72]]
      : [[0.28, 0.3], [0.72, 0.3], [0.28, 0.7], [0.72, 0.7]];
    for (const [fx, fz] of pos) {
      const r = (n === 5 && fx === 0.5 ? 0.16 : 0.11) * Math.min(w, 600);
      const feu = new THREE.Mesh(new THREE.TorusGeometry(r, gaz ? 9 : 2.5, 6, 40), gaz ? MAT_EQ.inox : MAT_ANNEAU);
      feu.rotation.x = Math.PI / 2; feu.position.set(w * fx, h + 2, d * fz); g.add(feu);
    }
    contourEtEtiquette(g, c, p, h + 160, d / 2);
  } else {
    if (c.type === 'frigo_integre') {                       // façade assortie aux caissons
      g.add(boite(w + 2, h - 4, 18, matFacade(teinteDe(trouver(c.hote) || c)), w / 2, h / 2, z - 9 + 4));
      poignee3D(g, w - 40, h * 0.55, z - 5, Math.min(h * 0.3, 400), true);
    } else {
      verre(w / 2, h / 2, w, h);                              // façade en verre noir
      const bandeau = c.type === 'tiroir_chauffant' ? 0 : Math.min(70, h * 0.16);
      if (bandeau) g.add(boite(w - 20, bandeau - 10, 6, MAT_EQ.inox, w / 2, h - bandeau / 2, z + 9));   // commandes
      if (c.type === 'four_encastre') {
        g.add(boite(w - 120, (h - bandeau) * 0.55, 4, MAT_EQ.vitre, w / 2, (h - bandeau) * 0.48, z + 9));
        g.add(boite(w - 120, 14, 26, MAT.poignee, w / 2, h - bandeau - 40, z + 21));
      } else if (c.type === 'micro_ondes') {
        g.add(boite(w * 0.62, (h - bandeau) * 0.7, 4, MAT_EQ.vitre, w * 0.36, (h - bandeau) / 2, z + 9));
        g.add(boite(w * 0.2, h * 0.5, 4, MAT_EQ.inox, w * 0.82, h * 0.45, z + 9));
      } else if (c.type === 'machine_cafe') {
        g.add(boite(w * 0.3, h * 0.42, 40, MAT_EQ.inox, w / 2, h * 0.35, z + 20));       // bec et grille
        g.add(boite(w * 0.25, 10, 60, MAT_EQ.inox, w / 2, 40, z - 20));
      } else if (c.type === 'tiroir_chauffant') {
        g.add(boite(w - 160, 10, 18, MAT.poignee, w / 2, h - 30, z + 14));
      }
    }
    contourEtEtiquette(g, c, corps, h + 120, d / 2);
  }
  g.traverse((o) => { if (o.isMesh) { o.userData.id = c.id; pickables.push(o); } });
  placer(g, place, w, place.y0 ?? 0);
  return g;
}

function construirePoteau3D(o) {          // poteau, poutre ou coffrage : un bloc du mur qui dépasse dans la pièce
  const g = new THREE.Group();
  const b = boiteObstacle(o), L = b.a1 - b.a0, H = b.y1 - b.y0, s = Math.max(1, b.s);
  const corps = new THREE.Mesh(new THREE.BoxGeometry(Math.max(L, 1), Math.max(H, 1), s + 2),
    [MAT_MUR_EXT, MAT_MUR_EXT, MAT_MUR_COUPE, MAT_MUR_EXT, MAT.mur, MAT_MUR_EXT]);
  corps.position.set(L / 2, b.y0 + H / 2, s / 2 - 1);
  g.add(corps);
  contourEtEtiquette(g, o, corps, o.type === 'poutre' ? b.y0 - 120 : b.y1 + 90, s);
  g.traverse((x) => { if (x.isMesh) { x.userData.id = o.id; pickables.push(x); } });
  placer(g, { mur: murDe(o), x: +o.position || 0 }, L, 0);
  return g;
}

function construireOuverture3D(o) {
  if (OBST.has(o.type)) return construirePoteau3D(o);
  const g = new THREE.Group();
  const L = +o.largeur || 0, H = +o.hauteur || 0, cad = 50, prof = 40;
  const y0 = o.type === 'porte' ? 0 : +o.allege || 0;
  const cadre = new THREE.Group();
  cadre.add(boite(L, cad, prof, MAT_EQ.cadre, L / 2, H - cad / 2, prof / 2));
  if (o.type === 'fenetre') cadre.add(boite(L, cad, prof, MAT_EQ.cadre, L / 2, cad / 2, prof / 2));
  cadre.add(boite(cad, H, prof, MAT_EQ.cadre, cad / 2, H / 2, prof / 2));
  cadre.add(boite(cad, H, prof, MAT_EQ.cadre, L - cad / 2, H / 2, prof / 2));
  g.add(cadre);
  const li = L - 2 * cad, hi = H - (o.type === 'fenetre' ? 2 * cad : cad), yi = (o.type === 'fenetre' ? cad : 0) + hi / 2;
  const plein = o.type === 'porte' && o.ouverture === 'francaise' ? MAT_EQ.vantail : matCiel();
  if (o.ouverture === 'coulissante') {
    // deux panneaux décalés en profondeur qui se chevauchent
    const lp = li * 0.53;
    g.add(boite(lp, hi, 12, plein, cad + lp / 2, yi, 12));
    g.add(boite(lp, hi, 12, plein, L - cad - lp / 2, yi, 30));
    g.add(boite(30, hi * 0.95, 8, MAT_EQ.cadre, cad + lp, yi, 20));
    g.add(boite(16, 140, 30, MAT.poignee, cad + lp - 40, yi, 40));
  } else {
    const n = li >= 750 ? 2 : 1, lv = li / n;
    for (let i = 0; i < n; i++) {
      const xc = cad + lv / 2 + i * lv;
      g.add(boite(lv - 10, hi, 14, plein, xc, yi, 14));
      g.add(boite(16, 120, 30, MAT.poignee, n === 2 ? (i === 0 ? xc + lv / 2 - 40 : xc - lv / 2 + 40) : xc + lv / 2 - 50,
                  o.type === 'porte' ? 1050 : yi, 34));
    }
    if (n === 2) g.add(boite(24, hi, prof, MAT_EQ.cadre, L / 2, yi, prof / 2));
  }
  const corps = boite(L, H, prof, MAT_EQ.cadre, L / 2, H / 2, prof / 2);
  corps.visible = false;     // sert au contour et à la sélection
  g.add(corps);
  contourEtEtiquette(g, o, corps, H + 90, prof);
  g.traverse((x) => { if (x.isMesh) { x.userData.id = o.id; pickables.push(x); } });
  placer(g, { mur: murDe(o), x: +o.position || 0 }, L, y0);
  return g;
}

// Le haut des caissons hauts est toujours aligné sur le haut des colonnes,
// même s'il n'y a pas de colonne dans le projet.
function epComptoir() {
  const ep = +etat.epaisseur_plan;                // 30, 36 ou 40 mm, au choix pour tous les matériaux
  if ((options?.epaisseurs_plan || [30, 36, 40]).includes(ep)) return ep;
  return options?.plans_travail?.[etat.plan_travail]?.epaisseur ?? 30;
}

function couleurComptoir() {
  return options?.plans_travail?.[etat.plan_travail]?.couleurs?.[etat.couleur_plan]?.[1] ?? '#8d8a84';
}

// ---- aspect du plan de travail : motif dessiné (veines, grains, béton, bois, inox) sur 1 m × 1 m
const toilesPlan = {};
function toilePlan(type, code) {
  const cle = `${type}|${code}`;
  if (toilesPlan[cle]) return toilesPlan[cle];
  const c = options?.plans_travail?.[type]?.couleurs?.[code] || ['', '#8d8a84', 'uni', ''];
  const [, fond, motif = 'uni', ton2 = ''] = c;
  const T = 512, toile = document.createElement('canvas');
  toile.width = T; toile.height = T;
  const g = toile.getContext('2d');
  let graine = [...cle].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
  const alea = () => ((graine = (graine * 1664525 + 1013904223) >>> 0) / 4294967296);
  g.fillStyle = fond; g.fillRect(0, 0, T, T);
  const t2 = ton2 || fond;
  if (motif === 'veine') {                // marbre, quartz : quelques grandes veines souples et des veinules
    for (let k = 0; k < 14; k++) {
      const principale = k < 4;
      g.strokeStyle = t2; g.globalAlpha = principale ? 0.55 : 0.18 + alea() * 0.2;
      g.lineWidth = principale ? 1.5 + alea() * 3 : 0.6 + alea();
      g.beginPath();
      let x = alea() * T, y = -20, ang = 0.6 + alea() * 0.8;
      g.moveTo(x, y);
      while (y < T + 20 && x > -40 && x < T + 40) {
        ang += (alea() - 0.5) * 0.5;
        x += Math.cos(ang) * 14; y += Math.abs(Math.sin(ang)) * 14 + 4;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  } else if (motif === 'granit' || motif === 'paillettes') {   // grains : sombres, clairs et couleur du ton
    const n = motif === 'granit' ? 9000 : 1800;
    for (let k = 0; k < n; k++) {
      const r = motif === 'granit' ? 0.6 + alea() * 2.2 : 0.4 + alea() * 1.1;
      const choix = alea();
      g.fillStyle = choix < 0.5 ? t2 : choix < 0.8 ? '#ffffff' : '#000000';
      g.globalAlpha = motif === 'granit' ? 0.25 + alea() * 0.5 : 0.35 + alea() * 0.5;
      g.beginPath(); g.arc(alea() * T, alea() * T, r, 0, 6.3); g.fill();
    }
  } else if (motif === 'beton') {          // béton : nuages clairs et foncés, très doux
    for (let k = 0; k < 60; k++) {
      const x = alea() * T, y = alea() * T, r = 30 + alea() * 120;
      const d = g.createRadialGradient(x, y, 0, x, y, r);
      d.addColorStop(0, alea() < 0.5 ? t2 : '#ffffff'); d.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.12 + alea() * 0.12; g.fillStyle = d; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  } else if (motif === 'bois') {           // bloc de boucher : lattes de 40 à 70 mm, veines dans la longueur
    let y = 0;
    while (y < T) {
      const h = 20 + alea() * 16;
      g.globalAlpha = 0.12 + alea() * 0.18; g.fillStyle = alea() < 0.5 ? t2 : '#ffffff'; g.fillRect(0, y, T, h);
      g.globalAlpha = 0.25; g.strokeStyle = t2; g.lineWidth = 1;
      for (let k = 0; k < 6; k++) {
        const yy = y + alea() * h, amp = 1 + alea() * 2, per = 60 + alea() * 120;
        g.beginPath();
        for (let x = 0; x <= T; x += 8) { const v = yy + amp * Math.sin(x / per * 6.3); if (x === 0) g.moveTo(x, v); else g.lineTo(x, v); }
        g.stroke();
      }
      g.globalAlpha = 0.5; g.fillStyle = t2; g.fillRect(0, y + h - 0.6, T, 0.6);
      y += h;
    }
  } else if (motif === 'inox') {           // inox brossé : fines rayures dans la longueur
    for (let y = 0; y < T; y += 1) {
      g.globalAlpha = alea() * 0.18; g.fillStyle = alea() < 0.5 ? '#ffffff' : t2; g.fillRect(0, y, T, 1);
    }
  }
  g.globalAlpha = 1;
  return (toilesPlan[cle] = toile);
}
const FINIS = { poli: { roughness: 0.18, metalness: 0 }, satine: { roughness: 0.45, metalness: 0 },
                mat: { roughness: 0.75, metalness: 0 }, metal: { roughness: 0.32, metalness: 0.75 } };
let matsPlan = {};
// Matière du plan de travail pour une boîte de w × d mm : le motif garde sa taille réelle (1 m) quelle que soit la boîte
function matComptoir(w, d) {
  const type = etat.plan_travail, code = etat.couleur_plan;
  const cle = `${type}|${code}|${Math.round(w)}|${Math.round(d)}`;
  if (matsPlan[cle]) return matsPlan[cle];
  const fini = FINIS[options?.plans_travail?.[type]?.fini] || FINIS.satine;
  const tex = new THREE.CanvasTexture(toilePlan(type, code));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(Math.max(w, 1) / 1000, Math.max(d, 1) / 1000);
  tex.anisotropy = rendu.capabilities.getMaxAnisotropy();
  tex.userData.garder = true;
  return (matsPlan[cle] = new THREE.MeshStandardMaterial({ map: tex, ...fini }));
}
function viderMatsPlan() {
  for (const m of Object.values(matsPlan)) { m.map?.dispose(); m.dispose(); }
  matsPlan = {};
}

// Listes « Ambiance et finitions » du panneau Pièce
function remplirAmbiance() {
  remplirSol();
  const listes = [['amb-credence', 'credence', Object.entries(CREDENCES).map(([k, v]) => [k, v.nom])],
                  ['amb-poignee', 'poignee', Object.entries(POIGNEES).map(([k, v]) => [k, v.nom])],
                  ['amb-murs', 'couleur_murs', Object.entries(PEINTURES).map(([k, v]) => [k, v[0]])]];
  for (const [id, cle, choix] of listes) {
    const sel = $(id);
    if (!sel.options.length) {
      for (const [k, n] of choix) sel.add(new Option(n, k));
      sel.addEventListener('change', (e) => { etat[cle] = e.target.value; miseAJour(); });
    }
    if (!choix.some(([k]) => k === etat[cle])) etat[cle] = projetVide()[cle];
    sel.value = etat[cle];
  }
}

// Revêtement de sol (panneau Pièce) : type, teinte (vignettes), format, pose
function remplirSol() {
  if (!SOLS[etat.sol]) etat.sol = projetVide().sol;
  const def = defSol();
  const st = $('amb-sol-type');
  if (!st.options.length) {
    for (const [k, n] of Object.entries(TYPES_SOL)) st.add(new Option(n, k));
    st.addEventListener('change', (e) => {
      etat.sol = Object.keys(SOLS).find((k) => SOLS[k].type === e.target.value); etat.sol_format = 1;
      remplirSol(); miseAJour();
    });
    $('amb-sol-format').addEventListener('change', (e) => { etat.sol_format = Number(e.target.value); miseAJour(); });
    for (const [k, [n]] of Object.entries(POSES_SOL)) $('amb-sol-pose').add(new Option(n, k));
    $('amb-sol-pose').addEventListener('change', (e) => { etat.sol_pose = e.target.value; miseAJour(); });
  }
  st.value = def.type;
  const zone = $('amb-sol-teintes');
  zone.innerHTML = '';
  for (const [k, d] of Object.entries(SOLS).filter(([, d]) => d.type === def.type)) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sol-teinte' + (k === etat.sol ? ' actif' : ''); b.title = `${TYPES_SOL[d.type]} · ${d.nom}`;
    b.innerHTML = `<span class="sol-vignette" style="background-image:url('${imageSol(k)}')"></span><span>${echapperHtml(d.nom)}</span>`;
    b.addEventListener('click', () => {
      if (etat.sol === k) return;
      etat.sol = k; if (!d.formats?.some(([, v]) => v === +etat.sol_format)) etat.sol_format = 1;
      remplirSol(); miseAJour();
    });
    zone.appendChild(b);
  }
  const sf = $('amb-sol-format');
  sf.innerHTML = '';
  for (const [n, v] of def.formats || [['Sans joint', 1]]) sf.add(new Option(n, v));
  sf.value = String(facteurSol(def)); sf.disabled = !def.formats;
  const sp = $('amb-sol-pose');
  if (!POSES_SOL[etat.sol_pose]) etat.sol_pose = 'droite';
  sp.value = etat.sol_pose; sp.disabled = def.type === 'beton';
}

function remplirPlanTravail() {
  if (!options?.plans_travail) return;
  const st = $('pt-type');
  st.innerHTML = '';
  for (const [k, v] of Object.entries(options.plans_travail)) st.add(new Option(v.nom, k));
  const se = $('pt-ep');
  se.innerHTML = '';
  for (const e of options.epaisseurs_plan || [30, 36, 40]) se.add(new Option(`${e} mm`, e));
  se.value = String(epComptoir());
  if (!options.plans_travail[etat.plan_travail]) etat.plan_travail = 'marbre';
  st.value = etat.plan_travail;
  const couleurs = options.plans_travail[etat.plan_travail].couleurs;
  if (!couleurs[etat.couleur_plan]) etat.couleur_plan = Object.keys(couleurs)[0];
  // bouton « pastille + nom ▾ » : palette de toutes les couleurs, par matériau
  const zone = $('pt-teinte');
  zone.innerHTML = '';
  const bt = document.createElement('button');
  bt.type = 'button'; bt.className = 'choix-teinte'; bt.id = 'b-pt-teinte';
  const p = document.createElement('span'); p.className = 'pastille';
  p.style.backgroundImage = `url(${toilePlan(etat.plan_travail, etat.couleur_plan).toDataURL('image/jpeg', 0.8)})`;
  const n = document.createElement('span'); n.className = 'nom'; n.textContent = couleurs[etat.couleur_plan][0];
  const f = document.createElement('span'); f.className = 'fleche'; f.textContent = '▾';
  bt.append(p, n, f);
  bt.addEventListener('click', ouvrirPalettePlan);
  zone.appendChild(bt);
  $('h-comptoir').value = epComptoir();
}

// image du plan de travail pour le Plan 2D (vu de dessus), gardée tant que la matière ne change pas
let motifPlanCache = { cle: '', url: '' };
function motifPlanImage() {
  if (!options?.plans_travail) return '';
  const cle = `${etat.plan_travail}|${etat.couleur_plan}`;
  if (motifPlanCache.cle !== cle) motifPlanCache = { cle, url: toilePlan(etat.plan_travail, etat.couleur_plan).toDataURL('image/jpeg', 0.85) };
  return motifPlanCache.url;
}

function ouvrirPalettePlan() {
  let menu = $('menu-plan');
  const ancre = $('b-pt-teinte');
  if (!menu) {
    menu = document.createElement('div');
    menu.id = 'menu-plan'; menu.className = 'menu-teintes menu-plan cache'; menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'Plans de travail');
    document.body.appendChild(menu);
    document.addEventListener('mousedown', (e) => { if (!menu.contains(e.target) && !e.target.closest('#b-pt-teinte')) menu.classList.add('cache'); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.classList.add('cache'); });
  }
  if (!menu.classList.contains('cache')) { menu.classList.add('cache'); return; }
  menu.innerHTML = '';
  for (const [type, v] of Object.entries(options.plans_travail)) {
    const h = document.createElement('p'); h.className = 'teinte-groupe'; h.textContent = v.nom;
    const grille = document.createElement('div'); grille.className = 'teinte-grille';
    for (const [code, c] of Object.entries(v.couleurs)) {
      const b = document.createElement('button');
      b.type = 'button'; b.title = `${v.nom} — ${c[0]}`; b.dataset.plan = `${type}|${code}`;
      if (type === etat.plan_travail && code === etat.couleur_plan) b.classList.add('actif');
      const p = document.createElement('span'); p.className = 'pastille';
      p.style.backgroundImage = `url(${toilePlan(type, code).toDataURL('image/jpeg', 0.8)})`;
      const n = document.createElement('small'); n.textContent = c[0];
      b.append(p, n);
      b.addEventListener('click', () => {
        menu.classList.add('cache');
        etat.plan_travail = type; etat.couleur_plan = code;
        remplirPlanTravail(); $('h-hauts').value = hautDesHauts(); miseAJour();
        afficherMessage(`Plan de travail : ${v.nom.toLowerCase()} ${epComptoir()} mm, ${c[0]}.`, 'ok');
      });
      grille.appendChild(b);
    }
    menu.append(h, grille);
  }
  const a = document.createElement('p'); a.className = 'menu-astuce';
  a.textContent = 'Noms et couleurs génériques : remplace-les par la gamme de ton fournisseur au besoin. Le prix au mètre se règle dans Devis → Tarifs.';
  menu.appendChild(a);
  menu.classList.remove('cache');
  const r = ancre.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${r.bottom + 4 + menu.offsetHeight > innerHeight ? Math.max(8, r.top - menu.offsetHeight - 4) : r.bottom + 4}px`;
}

function epComptoirDebord() {          // ce qui dépasse devant les caissons bas : façade + débord du plan
  return 18 + (options?.debord_plan ?? 20);
}

function hautDesHauts() {
  return (+etat.h_pieds || 0) + (options?.hauteur_colonne ?? 2040);
}

// Le coin d'un caisson d'angle est-il à gauche dans le repère du groupe 3D (x = 0) ? (voir placer)
function coinAGauche(place, coin) {
  if (!place || place.libre || !place.mur) return coin !== 'fin';
  const { u, n } = geomMur(place.mur), th = Math.atan2(n[0], n[1]);
  const aligne = Math.cos(th) * u[0] - Math.sin(th) * u[1] > 0;
  return (coin !== 'fin') === aligne;
}
// Caisson d'angle en L : aile le long du mur (largeur) + aile le long du mur voisin (largeur2), même profondeur ;
// deux portes pliantes ; plan de travail en L pour le caisson bas
function construireAngle3D(c, place) {
  const g = new THREE.Group();
  const w = +c.largeur || 0, h = +c.hauteur || 0, d = +c.profondeur || 0, L2 = Math.max(d + 100, +c.largeur2 || w);
  const bas = c.type === 'angle_bas';
  const y0 = bas ? (+etat.h_pieds || 0) : hautDesHauts() - h;
  const jeu = resultat?.jeu_facade ?? 3, ep = 18, e = 18;
  const geo = resultat?.geometrie?.[c.repere]?.angle;
  const gauche = coinAGauche(place, place?.coin || c.coin);
  const X = (x) => (gauche ? x : w - x);             // repère « coin à gauche » vers le groupe
  const ajout = (m) => { m.position.x = X(m.position.x); g.add(m); return m; };
  // emprise (invisible) : sélection, glisser et contour
  const corpsA = ajout(boite(w, h, d, MAT.caisson, w / 2, h / 2, d / 2));
  const corpsB = ajout(boite(d, h, L2 - d, MAT.caisson, d / 2, h / 2, d + (L2 - d) / 2));
  corpsA.visible = corpsB.visible = false;
  // côté au bout de l'aile du mur, côté au bout de l'aile voisine, dessous et dessus en L, fonds, tablettes
  ajout(boiteChant(e, h, d, w - e / 2, h / 2, d / 2));
  // pièces de l'aile : leur chant visible regarde la pièce le long du mur voisin (+x, ou -x si le coin est à droite),
  // pas vers l'avant comme sur un caisson droit (sinon une grande face prenait la couleur du joint, toute foncée)
  const chantAile = (w, hh, dd, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 1), Math.max(hh, 1), Math.max(dd, 1)),
      gauche ? [MAT_CHANT_JOINT, MAT.caisson, MAT.caisson, MAT.caisson, MAT.caisson, MAT.caisson]
             : [MAT.caisson, MAT_CHANT_JOINT, MAT.caisson, MAT.caisson, MAT.caisson, MAT.caisson]);
    m.position.set(x, y, z);
    return m;
  };
  ajout(chantAile(d, h, e, d / 2, h / 2, L2 - e / 2));
  for (const y of [e / 2, h - e / 2]) {
    ajout(boiteChant(w - e, e, d, (w - e) / 2, y, d / 2));
    ajout(chantAile(d, e, L2 - d - e, d / 2, y, d + (L2 - d - e) / 2));
  }
  ajout(boite(w, h - 2 * e, 6, MAT.interieur, w / 2, h / 2, 3));
  ajout(boite(6, h - 2 * e, L2, MAT.interieur, 3, h / 2, L2 / 2));
  const nt = Math.max(0, +c.tablettes || 0);
  for (let k = 1; k <= nt; k++) {
    const y = (h * k) / (nt + 1);
    ajout(boite(w - e - 2, e, d - 40, MAT.caisson, (w - e) / 2, y, (d - 40) / 2 + 6));
    ajout(boite(d - 40, e, L2 - d - e - 2, MAT.caisson, (d - 40) / 2 + 6, y, d + (L2 - d - e) / 2));
  }
  const niveau = niveauCaisson(c.repere);
  const couleur = c.id === selection ? COULEUR_CONTOUR.sel : (COULEUR_CONTOUR[niveau] || COULEUR_CONTOUR.normal);
  for (const corps of [corpsA, corpsB]) {
    const contour = new THREE.LineSegments(new THREE.EdgesGeometry(corps.geometry), materiauContour(couleur));
    contour.position.copy(corps.position);
    g.add(contour);
  }
  // portes pliantes : celle de l'aile du mur (charnières au bout), celle du coin (articulée, s'ouvre avec elle)
  const dh = geo?.hauteur ?? h - jeu, wa = geo?.porte ?? w - d - jeu, wb = geo?.porte_coin ?? L2 - d - ep - jeu;
  const mat = matFacade(teinteDe(c));
  const pa = new THREE.Group();
  pa.position.set(X(w - jeu / 2), 0, d);
  pa.add(boite(wa, dh, ep, mat, gauche ? -wa / 2 : wa / 2, jeu / 2 + dh / 2, ep / 2));
  poignee3D(pa, gauche ? -wa + 35 : wa - 35, bas ? dh - 90 : 90, ep, Math.min(dh * 0.35, 192), true);
  animer(pa, `${c.id}-pa`, c.id, (o, t) => { o.rotation.y = (gauche ? 1 : -1) * t * 1.75; });
  g.add(pa);
  const pb = new THREE.Group();
  pb.position.set(X(d), 0, L2 - jeu / 2);
  pb.add(boite(ep, dh, wb, mat, gauche ? ep / 2 : -ep / 2, jeu / 2 + dh / 2, -wb / 2));
  animer(pb, `${c.id}-pb`, c.id, (o, t) => { o.rotation.y = (gauche ? -1 : 1) * t * 1.6; }, `${c.id}-pa`);
  g.add(pb);
  if (bas) {
    if (y0 > 0) {                                     // plinthes des deux fronts
      ajout(boite(w - d, y0, 16, MAT.plinthe, d + (w - d) / 2, -y0 / 2, d - 50));
      ajout(boite(16, y0, L2 - d, MAT.plinthe, d - 50, -y0 / 2, d + (L2 - d) / 2));
    }
    const ec = epComptoir(), pd = d + ep + (options?.debord_plan ?? 20);
    if (ec > 0) {                                     // plan de travail en L
      ajout(boite(w, ec, pd, matComptoir(w, pd), w / 2, h + ec / 2, pd / 2));
      ajout(boite(pd, ec, L2 - pd, matComptoir(pd, L2 - pd), pd / 2, h + ec / 2, pd + (L2 - pd) / 2));
    }
  }
  const etq = etiquette(c.repere || '?', c.id === selection ? '#3e63dd'
    : niveau === 'ERREUR' ? '#c53030' : niveau === 'AVERTISSEMENT' ? '#b7791f' : '#e07b24');
  etq.position.set(X(d / 2 + 40), h + (bas ? 140 : 90), d / 2 + 40);
  g.add(etq);
  g.traverse((o) => { if (o.isMesh) { o.userData.id = c.id; pickables.push(o); } });
  placer(g, place, w, y0);
  return g;
}

function construireCaisson3D(c, place) {
  if (EQUIP.has(c.type)) return construireEquipement3D(c, place);
  if (ANGLE_L.has(c.type)) return construireAngle3D(c, place);
  const g = new THREE.Group();
  const w = +c.largeur || 0, h = +c.hauteur || 0, d = +c.profondeur || 0;
  const surPieds = RANG_BAS.has(c.type);
  const y0 = surPieds ? (+etat.h_pieds || 0) : hautDesHauts() - h;
  const jeu = resultat?.jeu_facade ?? 3;
  const geo = resultat?.geometrie?.[c.repere];
  const ep = 18;

  // boîte invisible : sélection, glisser-déposer et contour
  const corps = boite(w, h, d, MAT.caisson, w / 2, h / 2, d / 2);
  corps.visible = false;
  g.add(corps);
  // caisson creux (côtés, dessous, dessus ou traverses, fond, tablettes) : visible quand on ouvre
  const e = 18;
  g.add(boiteChant(e, h, d, e / 2, h / 2, d / 2));
  g.add(boiteChant(e, h, d, w - e / 2, h / 2, d / 2));
  g.add(boiteChant(w - 2 * e, e, d, w / 2, e / 2, d / 2));
  if (c.type === 'bas' || c.type === 'tiroirs' || c.type === 'aveugle_bas') {
    g.add(boiteChant(w - 2 * e, e, 80, w / 2, h - e / 2, d - 40));
    g.add(boite(w - 2 * e, e, 80, MAT.caisson, w / 2, h - e / 2, 40));
  } else {
    g.add(boiteChant(w - 2 * e, e, d, w / 2, h - e / 2, d / 2));
  }
  g.add(boite(w - 2 * e, h - 2 * e, 6, MAT.interieur, w / 2, h / 2, 3));
  const nt = c.type === 'tiroirs' ? 0 : Math.max(0, +c.tablettes || 0);
  for (let k = 1; k <= nt; k++) {
    g.add(boite(w - 2 * e - 2, e, d - 40, MAT.caisson, w / 2, (h * k) / (nt + 1), (d - 40) / 2 + 6));
  }
  const niveau = niveauCaisson(c.repere);
  const couleur = c.id === selection ? COULEUR_CONTOUR.sel : (COULEUR_CONTOUR[niveau] || COULEUR_CONTOUR.normal);
  const contour = new THREE.LineSegments(new THREE.EdgesGeometry(corps.geometry), materiauContour(couleur));
  contour.position.copy(corps.position);
  g.add(contour);

  if (geo?.aveugle) {                                // coin aveugle : panneau caché, fileur, porte
    const gauche = coinAGauche(place, place?.coin || c.coin), A = geo.aveugle, dh = A.hauteur;
    const lp = +c.largeur_porte || 0, F = +c.fileur || 0, cache = Math.max(0, w - lp - F);
    const X = (x) => (gauche ? x : w - x);
    if (cache > 0) g.add(boite(cache, dh, 6, MAT.caisson, X(cache / 2), jeu / 2 + dh / 2, d + 3));
    if (F > 0) g.add(boite(F - jeu / 2, dh, ep, matFacade(teinteDe(c)), X(cache + F / 2 - jeu / 4), jeu / 2 + dh / 2, d + ep / 2));
    const dw = A.porte, xc = X(w - jeu / 2);          // charnières côté pièce, poignée près du fileur
    const pivot = new THREE.Group();
    pivot.position.set(xc, 0, d);
    pivot.add(boite(dw, dh, ep, matFacade(teinteDe(c)), gauche ? -dw / 2 : dw / 2, jeu / 2 + dh / 2, ep / 2));
    poignee3D(pivot, gauche ? -dw + 35 : dw - 35, c.type === 'aveugle_haut' ? 90 : dh - 90, ep, Math.min(dh * 0.35, 192), true);
    animer(pivot, `${c.id}-p0`, c.id, (o, t) => { o.rotation.y = (gauche ? 1 : -1) * t * 1.75; });
    g.add(pivot);
  } else if (geo?.zones) {                                  // appareils encastrés : portes et bandeaux autour des niches
    const n = Math.max(1, +c.portes || 1), dw = (w - n * jeu) / n;
    geo.zones.forEach((z, k) => {
      if (z.bandeau) { g.add(boite(w - jeu, z.hauteur, ep, matFacade(teinteDe(c)), w / 2, z.y0 + jeu / 2 + z.hauteur / 2, d + ep / 2)); return; }
      for (let i = 0; i < n; i++) {
        const x = jeu / 2 + i * (dw + jeu) + dw / 2, aDroite = n === 1 ? true : i % 2 === 0;
        const xc = aDroite ? x - dw / 2 : x + dw / 2;
        const pivot = new THREE.Group();
        pivot.position.set(xc, z.y0, d);
        pivot.add(boite(dw, z.hauteur, ep, matFacade(teinteDe(c)), x - xc, jeu / 2 + z.hauteur / 2, ep / 2));
        poignee3D(pivot, (aDroite ? x + dw / 2 - 35 : x - dw / 2 + 35) - xc, z.y0 === 0 ? z.hauteur - 90 : 90, ep, Math.min(z.hauteur * 0.35, 300), true);
        animer(pivot, `${c.id}-z${k}p${i}`, c.id, (o, t) => { o.rotation.y = (aDroite ? -1 : 1) * t * 1.75; });
        g.add(pivot);
      }
    });
  } else if (geo?.portes) {
    const { nombre, largeur: dw, hauteur: dh } = geo.portes;
    for (let i = 0; i < nombre; i++) {
      const x = jeu / 2 + i * (dw + jeu) + dw / 2;
      const aDroite = nombre === 1 ? true : i % 2 === 0;      // poignée à droite = charnières à gauche
      const xp = aDroite ? x + dw / 2 - 35 : x - dw / 2 + 35;
      const yp = c.type === 'haut' ? 90 : c.type === 'colonne' ? Math.min(dh / 2, 1000 - y0) : dh - 90;
      const xc = aDroite ? x - dw / 2 : x + dw / 2;           // axe des charnières
      const pivot = new THREE.Group();
      pivot.position.set(xc, 0, d);
      pivot.add(boite(dw, dh, ep, matFacade(teinteDe(c)), x - xc, jeu / 2 + dh / 2, ep / 2));
      poignee3D(pivot, xp - xc, yp, ep, Math.min(dh * 0.35, c.type === 'colonne' ? 400 : 192), true);
      animer(pivot, `${c.id}-p${i}`, c.id, (o, t) => { o.rotation.y = (aDroite ? -1 : 1) * t * 1.75; });
      g.add(pivot);
    }
  }
  if (geo?.relevante) {
    // façade(s) relevante(s) : panneau horizontal, poignée horizontale en bas
    const { nombre, largeur: fw, hauteur: fh } = geo.relevante;
    const haut = h - jeu / 2;
    const pivot = new THREE.Group();                         // axe en haut de la façade
    pivot.position.set(w / 2, haut, d);
    pivot.add(boite(fw, fh, ep, matFacade(teinteDe(c), true), 0, -fh / 2, ep / 2));
    let bas = pivot;
    if (nombre === 2) {                                      // AVENTOS HF : façade du bas pliée sur celle du haut
      bas = new THREE.Group();
      bas.position.set(0, -fh - jeu, 0);
      bas.add(boite(fw, fh, ep, matFacade(teinteDe(c), true), 0, -fh / 2, ep / 2));
      pivot.add(bas);
      animer(bas, `${c.id}-hf`, c.id, (o, t) => { o.rotation.x = t * 2.6; }, `${c.id}-r`);   // s'ouvre avec la façade du haut
    }
    poignee3D(bas, 0, -fh + 45, ep, Math.min(320, fw * 0.5), false);
    const parallele = c.systeme === 'aventos_hl';
    animer(pivot, `${c.id}-r`, c.id, (o, t) => {
      if (parallele) o.position.y = haut + t * fh * 0.95;     // HL : monte à l'horizontale
      else o.rotation.x = -t * 1.55;                          // bascule vers le haut
    });
    g.add(pivot);
  }
  if (geo?.tiroirs) {
    const { nombre, hauteur: fh, largeur: fw } = geo.tiroirs;
    for (let i = 0; i < nombre; i++) {
      const haut = h - jeu / 2 - i * (fh + jeu);
      const tir = new THREE.Group();
      tir.add(boite(fw, fh, ep, matFacade(teinteDe(c), true), w / 2, haut - fh / 2, d + ep / 2));
      poignee3D(tir, w / 2, haut - Math.min(45, fh / 3), d + ep, Math.min(320, fw * 0.5), false);
      // caisse du tiroir (cachée dans le caisson quand il est fermé)
      const hc = Math.max(60, fh - 60), pc = d - 60;
      tir.add(boite(w - 2 * e - 26, 12, pc, MAT.interieur, w / 2, haut - fh + 20, d - pc / 2));
      tir.add(boite(12, hc, pc, MAT.caisson, e + 19, haut - fh + 20 + hc / 2, d - pc / 2));
      tir.add(boite(12, hc, pc, MAT.caisson, w - e - 19, haut - fh + 20 + hc / 2, d - pc / 2));
      tir.add(boite(w - 2 * e - 26, hc, 12, MAT.caisson, w / 2, haut - fh + 20 + hc / 2, d - pc + 6));
      animer(tir, `${c.id}-t${i}`, c.id, (o, t) => { o.position.z = t * pc * 0.85; });
      g.add(tir);
    }
  }
  if (surPieds && y0 > 0) g.add(boite(w, y0, 16, MAT.plinthe, w / 2, -y0 / 2, d - 50));
  if (c.type === 'bas' || c.type === 'tiroirs' || c.type === 'aveugle_bas') {
    const ec = epComptoir();
    const pd = d + ep + (options?.debord_plan ?? 20);
    const rc = estLibre(c) ? 0 : Math.max(0, +c.recul || 0);   // décollé du mur : le plan de travail va jusqu'au mur
    if (ec > 0) g.add(boite(w, ec, pd + rc, matComptoir(w, pd + rc), w / 2, h + ec / 2, (pd - rc) / 2));
  }
  if (c.type === 'bas' && c.evier && c.evier !== 'aucun') ajouterEvier(g, c, w, h, d);
  const etq = etiquette(c.repere || '?', c.id === selection ? '#3e63dd'
    : niveau === 'ERREUR' ? '#c53030' : niveau === 'AVERTISSEMENT' ? '#b7791f' : '#e07b24');
  etq.position.set(w / 2, h + (c.type === 'bas' || c.type === 'tiroirs' || c.type === 'aveugle_bas' ? 140 : 90), d / 2);
  g.add(etq);

  g.traverse((o) => { if (o.isMesh) { o.userData.id = c.id; pickables.push(o); } });
  placer(g, place, w, y0);
  return g;
}

// ---------------------------------------------------------------- portes et tiroirs qui s'ouvrent
const ouverts = new Set();        // façades ouvertes dans la vue 3D (une clé par porte, tiroir ou relevante)
let toutOuvert = false;
let animes = [];                  // { obj, cle, id, appliquer }
const avancement = new Map();     // cle -> 0 (fermé) … 1 (ouvert), garde l'état entre deux reconstructions

// « facade » : la porte, le tiroir ou la relevante qui s'ouvre ; ses pièces 3D portent cette clé
function animer(obj, cle, id, appliquer, facade = cle) {
  const t = avancement.get(cle) ?? 0;
  appliquer(obj, t);
  obj.traverse((m) => { if (m.isMesh && !m.userData.facade) m.userData.facade = facade; });
  animes.push({ obj, cle, id, facade, appliquer });
}

function animerPas() {
  for (const a of animes) {
    const cible = toutOuvert || ouverts.has(a.facade) ? 1 : 0;
    const t = avancement.get(a.cle) ?? 0;
    if (Math.abs(cible - t) < 0.002) { if (t !== cible) { avancement.set(a.cle, cible); a.appliquer(a.obj, cible); } continue; }
    const n = t + (cible - t) * 0.14;
    avancement.set(a.cle, n);
    a.appliquer(a.obj, n);
  }
}

// Double-clic : sur une porte, un tiroir ou une relevante, seule cette façade s'ouvre ou se ferme ;
// ailleurs sur le caisson (côté, dessus), toutes ses façades ensemble.
function basculerOuverture(id, facade = null) {
  if (!id) return;
  if (toutOuvert) { toutOuvert = false; for (const a of animes) ouverts.add(a.facade); }
  if (facade) {
    if (ouverts.has(facade)) ouverts.delete(facade); else ouverts.add(facade);
  } else {
    const siennes = [...new Set(animes.filter((a) => a.id === id).map((a) => a.facade))];
    const uneOuverte = siennes.some((f) => ouverts.has(f));
    for (const f of siennes) { if (uneOuverte) ouverts.delete(f); else ouverts.add(f); }
  }
  majBoutonOuvrir();
}

function majBoutonOuvrir() {
  const b = $('b-ouvrir-tout');
  if (b) { b.classList.toggle('actif', toutOuvert); b.textContent = toutOuvert ? 'Fermer les portes' : 'Ouvrir les portes'; }
  $('b3-ouvrir')?.classList.toggle('actif', toutOuvert);
}

// ---------------------------------------------------------------- cotes
// Style commun à toutes les cotes : trait épais avec liseré blanc, flèches pleines,
// traits de rappel, étiquette bleue pleine à taille fixe à l'écran, posée à côté du trait.
let afficherCotes = false;
let afficherMilieux = true;       // axe du milieu de chaque mur (symétrie)
const ORANGE_MILIEU = '#e8590c';
// Milieu de chaque mur : ligne verticale en pointillés sur la face du mur, du sol au plafond, avec l'étiquette « Milieu »
function construireMilieux() {
  const grp = new THREE.Group(), H = hauteurMurs();
  const mat = new THREE.LineDashedMaterial({ color: ORANGE_MILIEU, dashSize: 60, gapSize: 35, depthTest: true });
  for (const m of mursPiece()) {
    const { O, u, n, L } = geomMur(m);
    const p = [O[0] + u[0] * L / 2 + n[0] * 3, O[1] + u[1] * L / 2 + n[1] * 3];
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(p[0], 0, p[1]), new THREE.Vector3(p[0], H, p[1])]);
    const ligne = new THREE.Line(geo, mat);
    ligne.computeLineDistances();
    grp.add(ligne);
    const sol = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(p[0], 2, p[1]), new THREE.Vector3(p[0] + n[0] * 700, 2, p[1] + n[1] * 700)]);
    const trait = new THREE.Line(sol, mat); trait.computeLineDistances(); grp.add(trait);   // au sol, vers la pièce
    const e = etiquette('Milieu', ORANGE_MILIEU);
    e.position.set(p[0] + n[0] * 30, H - 160, p[1] + n[1] * 30); e.scale.set(200, 100, 1);
    grp.add(e);
  }
  return grp;
}
// Milieu des caissons d'un rang sur un mur, comparé au milieu du mur : { decalage, x0, x1 } ou null
function decalageFile(mur, rang) {
  const liste = etat.caissons.filter((c) => !estLibre(c) && implant.places[c.id]?.mur === mur && implant.places[c.id].rang === rang);
  if (!liste.length) return null;
  const x0 = Math.min(...liste.map((c) => implant.places[c.id].x)), x1 = Math.max(...liste.map((c) => implant.places[c.id].x + implant.places[c.id].w));
  const L = implant.murs[mur]?.longueur ?? geomMur(mur).L;
  return { decalage: Math.round((x0 + x1) / 2 - L / 2), x0, x1, L, liste };
}
// Centre une file (rang bas ou haut) sur le milieu du mur : on décale le premier caisson, les autres suivent
function centrerFile(mur, rang) {
  const f = decalageFile(mur, rang);
  if (!f) return false;
  const premier = f.liste.reduce((a, b) => (implant.places[a.id].x <= implant.places[b.id].x ? a : b));
  const voulu = Math.max(0, (+premier.ecart || 0) - f.decalage);
  if (f.decalage > 0 && (+premier.ecart || 0) < f.decalage) {
    afficherMessage(`La file du ${nomMurMin(mur)} ne peut pas aller plus à gauche (le premier caisson est déjà contre le coin).`, 'err');
  }
  premier.ecart = Math.round(voulu);
  implanter();
  return true;
}
const MAT_COTE = new THREE.MeshBasicMaterial({ color: 0x3e63dd, depthTest: false });
const MAT_COTE_NEG = new THREE.MeshBasicMaterial({ color: 0xc53030, depthTest: false });
const MAT_COTE_HALO = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false });
const AXE_Y = new THREE.Vector3(0, 1, 0);

function monde(mur, a, y, out) {
  const { O, u, n } = geomMur(mur);
  return new THREE.Vector3(O[0] + u[0] * a + n[0] * out, y, O[1] + u[1] * a + n[1] * out);
}

function texteCote(texte, { negatif = false, grande = false } = {}) {
  const toile = document.createElement('canvas');
  toile.width = 560; toile.height = 120;            // assez large pour « devant : 1 380 mm »
  const ctx = toile.getContext('2d');
  ctx.font = '700 58px Manrope, Arial, sans-serif';
  const lt = Math.min(540, ctx.measureText(texte).width + 52);
  const x0 = (560 - lt) / 2;
  ctx.fillStyle = 'rgba(0,0,0,.22)';
  ctx.beginPath(); ctx.roundRect(x0 + 2, 16, lt, 92, 22); ctx.fill();
  ctx.fillStyle = negatif ? '#c53030' : '#3e63dd';
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.roundRect(x0, 10, lt, 92, 22); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(texte, 280, 58);
  const texture = new THREE.CanvasTexture(toile);
  texture.colorSpace = THREE.SRGBColorSpace;           // couleurs franches, pas délavées
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, sizeAttenuation: false }));
  const k = grande ? 1.3 : 1;                          // taille fixe à l'écran, lisible à tout zoom
  sp.scale.set(0.15 * k * 560 / 360, 0.05 * k, 1);
  sp.renderOrder = 14;
  return sp;
}

// Une cote complète de p1 à p2 (points du monde). place : 'dessus' (cote horizontale) ou 'droite' (verticale).
function dessinerCote(grp, p1, p2, texte, { place = 'dessus', negatif = false, grande = false, rappel = 90,
                                          axe = new THREE.Vector3(1, 0, 0) } = {}) {
  const l = p1.distanceTo(p2);
  if (l < 1) return;
  const mat = negatif ? MAT_COTE_NEG : MAT_COTE;
  const ep = grande ? 9 : 7, fl = grande ? 90 : 70, fr = grande ? 34 : 26;
  const barre = (u, v, m, e, ordre) => {
    const d = u.distanceTo(v);
    if (d < 1) return;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(e, e, d, 10), m);
    b.position.copy(u).add(v).multiplyScalar(0.5);
    b.quaternion.setFromUnitVectors(AXE_Y, v.clone().sub(u).normalize());
    b.renderOrder = ordre; grp.add(b);
  };
  const trait = (u, v) => { barre(u, v, MAT_COTE_HALO, ep + 6, 12); barre(u, v, mat, ep, 13); };
  const fleche = (pointe, dir) => {                    // pointe posée sur la limite, tournée selon dir
    const cone = new THREE.Mesh(new THREE.ConeGeometry(fr, fl, 16), mat);
    cone.quaternion.setFromUnitVectors(AXE_Y, dir);
    cone.position.copy(pointe).addScaledVector(dir, -fl / 2);
    cone.renderOrder = 13; grp.add(cone);
  };
  const dir = p2.clone().sub(p1).normalize();
  // traits de rappel perpendiculaires à la cote, dans le plan du mur :
  // verticaux pour une cote horizontale, le long du mur pour une cote verticale
  const lat = place === 'droite' ? axe : new THREE.Vector3(0, 1, 0);
  const rap = (p) => trait(p.clone().addScaledVector(lat, -rappel), p.clone().addScaledVector(lat, rappel));
  rap(p1); rap(p2);
  trait(p1, p2);
  if (l > 2.4 * fl) {
    fleche(p1, dir.clone().negate()); fleche(p2, dir);
  } else {                                             // petite distance : flèches à l'extérieur
    trait(p1.clone().addScaledVector(dir, -2 * fl), p1);
    trait(p2, p2.clone().addScaledVector(dir, 2 * fl));
    fleche(p1, dir); fleche(p2, dir.clone().negate());
  }
  const t = texteCote(texte, { negatif, grande });
  t.position.copy(p1).add(p2).multiplyScalar(0.5);
  if (place === 'dessus') t.center.set(0.5, -0.32);   // décalée à l'écran : ne cache jamais le trait
  else if (place === 'dessous') t.center.set(0.5, 1.32);
  else t.center.set(-0.06, 0.5);
  grp.add(t);
}

const axeMur = (mur) => { const { u } = geomMur(mur); return new THREE.Vector3(u[0], 0, u[1]); };

// cote horizontale le long d'un mur, de a0 à a1, à la hauteur y, à la distance out du mur
function coteH(grp, mur, a0, a1, y, out) {
  if (a1 - a0 < 1) return;
  dessinerCote(grp, monde(mur, a0, y, out), monde(mur, a1, y, out), fmt(a1 - a0), { place: 'dessus' });
}

// cote verticale de y0 à y1, à l'abscisse a
function coteV(grp, mur, a, y0, y1, out) {
  if (y1 - y0 < 1) return;
  dessinerCote(grp, monde(mur, a, y0, out), monde(mur, a, y1, out), fmt(y1 - y0), { place: 'droite', axe: axeMur(mur) });
}

function construireCotes() {
  const grp = new THREE.Group();
  const pieds = +etat.h_pieds || 0;
  const hBas = options?.types_caisson?.bas?.hauteur ?? 720, hHaut = options?.types_caisson?.haut?.hauteur ?? 720;
  const sommet = hautDesHauts();
  for (const mur of mursActifs()) {
    const longueur = geomMur(mur).L;
    const elems = etat.caissons.filter((c) => murDe(c) === mur && implant.places[c.id]);
    const profBas = Math.max(560, ...elems.filter((c) => rangDe(c) === 'bas').map((c) => +c.profondeur || 0));
    for (const c of elems) {
      const pl = implant.places[c.id];
      if (pl.rang === 'bas') coteH(grp, mur, pl.x, pl.x + pl.w, 60, profBas + 260);
      else coteH(grp, mur, pl.x, pl.x + pl.w, sommet + 110, 340);
    }
    coteH(grp, mur, 0, longueur, sommet + 330, 20);                     // longueur du mur
    for (const o of (etat.ouvertures || []).filter((x) => murDe(x) === mur)) {
      const x0 = +o.position || 0, x1 = x0 + (+o.largeur || 0);
      const yo = o.type === 'porte' ? Math.min((+o.hauteur || 0) + 80, 2400) : (+o.allege || 0) - 70;  // fenêtre : sous l'appui
      coteH(grp, mur, x0, x1, yo, 30);
      coteH(grp, mur, 0, x0, o.type === 'porte' ? yo + 170 : yo - 150, 30);  // position depuis le coin
    }
  }
  // hauteurs, au bout du mur A : pieds, caisson bas, 600 libres, caisson haut
  const a = (+etat.mur_a || 0) + 160;
  const yBas = pieds + hBas, yHaut = sommet - hHaut;
  coteV(grp, 'A', a, 0, pieds, 300);
  coteV(grp, 'A', a, pieds, yBas, 300);
  coteV(grp, 'A', a, yBas, yHaut, 300);
  coteV(grp, 'A', a, yHaut, sommet, 300);
  return grp;
}

// ---------------------------------------------------------------- distances d'un caisson haut
// Distances libres autour du caisson haut sélectionné : à gauche, à droite (fenêtre, porte,
// autre caisson, colonne ou bout du mur) et dessous (plan de travail, fenêtre, sol).
function zoneVerticaleElement(el) {
  const pieds = +etat.h_pieds || 0, h = +el.hauteur || 0;
  if (OBST.has(el.type)) { const b = boiteObstacle(el); return [b.y0, b.y1]; }
  if (OUV.has(el.type)) { const a = el.type === 'porte' ? 0 : +el.allege || 0; return [a, a + h]; }
  if (RANG_HAUT.has(el.type)) return [hautDesHauts() - h, hautDesHauts()];
  if (el.type === 'four' || el.type === 'frigo') return [0, h];
  if (el.type === 'colonne') return [0, pieds + h];
  return [0, pieds + h + epComptoir()];      // bas, tiroirs, lave-vaisselle : jusqu'au-dessus du plan de travail
}

function nomCible(el, dessous = false) {          // avec la préposition : « jusqu'au caisson H1 », « jusqu'à la fenêtre O1 »
  if (el.type === 'fenetre') return `à la fenêtre ${el.repere}`;
  if (el.type === 'porte') return `à la porte ${el.repere}`;
  if (el.type === 'poteau') return `au poteau ${el.repere}`;
  if (el.type === 'poutre') return `à la poutre ${el.repere}`;
  if (el.type === 'coffrage') return `au coffrage ${el.repere}`;
  if (el.type === 'haut') return `au caisson ${el.repere}`;
  if (el.type === 'colonne') return `à la colonne ${el.repere}`;
  if (el.type === 'frigo') return `au réfrigérateur ${el.repere}`;
  if (el.type === 'four') return `à la cuisinière ${el.repere}`;
  if (el.type === 'hotte') return `à la hotte ${el.repere}`;
  if (el.type === 'radiateur') return 'au radiateur';
  if (el.type === 'obstacle') return 'à l\'obstacle';
  if (!dessous && el.type === 'lave_vaisselle') return `au lave-vaisselle ${el.repere}`;
  if (!dessous) return `au caisson ${el.repere}`;          // voisin à côté
  return 'au plan de travail';     // en dessous : bas, tiroirs, lave-vaisselle
}

// Ce qui entoure un caisson haut sur son mur : caissons, équipements, fenêtres et portes
function voisinsHaut(c) {
  const pl = implant.places[c.id];
  const mur = pl.mur;
  const autres = [];
  for (const el of etat.caissons) {
    const p = implant.places[el.id];
    if (el.id === c.id || !p || p.mur !== mur) continue;
    autres.push({ el, x0: p.x, x1: p.x + p.w, zone: zoneVerticaleElement(el) });
  }
  for (const o of etat.ouvertures || []) {
    if (murDe(o) !== mur) continue;
    if (OBST.has(o.type) && (+c.recul || 0) >= (+o.saillie || 0)) continue;   // décollé : il passe devant l'obstacle
    const a = +o.position || 0;
    autres.push({ el: o, x0: a, x1: a + (+o.largeur || 0), zone: zoneVerticaleElement(o) });
  }
  for (const p of pointsReleve().filter((x) => x.encombre && x.mur === mur)) {
    autres.push({ el: { type: p.type, repere: '' }, x0: p.x0, x1: p.x0 + p.w, zone: [p.bas, p.bas + p.h] });
  }
  const [yb, yh] = zoneVerticaleElement(c);
  return { mur, autres, meme: autres.filter((a) => a.zone[0] < yh && a.zone[1] > yb) };
}

function distancesHaut(c) {
  const pl = implant.places[c.id];
  if (!pl || OUV.has(c.type)) return [];
  const mur = pl.mur, x0 = pl.x, x1 = pl.x + pl.w;
  const [yb, yh] = zoneVerticaleElement(c);
  const autres = [];
  for (const el of etat.caissons) {
    const p = implant.places[el.id];
    if (el.id === c.id || !p || p.mur !== mur) continue;
    autres.push({ el, x0: p.x, x1: p.x + p.w, zone: zoneVerticaleElement(el) });
  }
  for (const o of etat.ouvertures || []) {
    if (murDe(o) !== mur) continue;
    if (OBST.has(o.type) && (+c.recul || 0) >= (+o.saillie || 0)) continue;   // décollé : il passe devant l'obstacle
    if (OBST.has(o.type) && CAISSONS_FAB.has(c.type)) continue;              // caisson fabriqué : entaillé, pas un problème
    const a = +o.position || 0;
    autres.push({ el: o, x0: a, x1: a + (+o.largeur || 0), zone: zoneVerticaleElement(o) });
  }
  for (const p of pointsReleve().filter((x) => x.encombre && x.mur === mur)) {
    autres.push({ el: { type: p.type, repere: '' }, x0: p.x0, x1: p.x0 + p.w, zone: [p.bas, p.bas + p.h] });
  }
  const res = [];
  const meme = autres.filter((a) => a.zone[0] < yh && a.zone[1] > yb);      // à la même hauteur
  const milieu = (a) => (Math.max(yb, a.zone[0]) + Math.min(yh, a.zone[1])) / 2;
  const gauche = meme.filter((a) => a.x1 <= x0 + 0.5).sort((a, b) => b.x1 - a.x1)[0];
  res.push(gauche
    ? { sens: 'À gauche', valeur: x0 - gauche.x1, cible: nomCible(gauche.el), horiz: [gauche.x1, x0, milieu(gauche)] }
    : { sens: 'À gauche', valeur: x0, cible: mur === 'B' || mur === 'C' ? 'au coin' : `au bout du mur ${mur}`, horiz: [0, x0, (yb + yh) / 2] });
  const longueur = implant.murs[mur]?.longueur ?? 0;
  const droite = meme.filter((a) => a.x0 >= x1 - 0.5).sort((a, b) => a.x0 - b.x0)[0];
  res.push(droite
    ? { sens: 'À droite', valeur: droite.x0 - x1, cible: nomCible(droite.el), horiz: [x1, droite.x0, milieu(droite)] }
    : { sens: 'À droite', valeur: longueur - x1, cible: `au bout du mur ${mur}`, horiz: [x1, longueur, (yb + yh) / 2] });
  // passe devant une fenêtre, une porte ou un autre élément : en rouge
  for (const a of meme.filter((a) => a.x0 < x1 - 0.5 && a.x1 > x0 + 0.5)) {
    const g0 = Math.max(x0, a.x0), g1 = Math.min(x1, a.x1);
    res.push({ sens: 'Devant', valeur: -(g1 - g0), cible: nomCible(a.el), horiz: [g0, g1, milieu(a)], chevauche: true });
  }
  const dessous = autres.filter((a) => a.x0 < x1 && a.x1 > x0 && a.zone[1] <= yb + 0.5)
    .sort((a, b) => b.zone[1] - a.zone[1])[0];
  const yCible = dessous ? dessous.zone[1] : 0;
  const xm = dessous ? (Math.max(x0, dessous.x0) + Math.min(x1, dessous.x1)) / 2 : (x0 + x1) / 2;
  if (RANG_HAUT.has(c.type)) res.push({ sens: 'Dessous', valeur: yb - yCible, cible: dessous ? nomCible(dessous.el, true) : 'au sol', vert: [xm, yCible, yb] });
  for (const r of res) r.valeur = Math.round(r.valeur * 10) / 10;
  return res.map((r) => ({ ...r, mur, profondeur: +c.profondeur || 0 }));
}

// Décale un élément de « delta » mm (+ vers la droite). L'élément suivant du même rang sur le mur
// reste à sa place (son espace libre diminue d'autant) jusqu'à ce qu'ils se touchent.
function hautSuivant(c) {
  const i = etat.caissons.indexOf(c);
  return etat.caissons.slice(i + 1).find((y) => !estLibre(y) && rangDe(y) === rangDe(c) && murDe(y) === murDe(c)) || null;
}

function decalerHaut(c, delta) {
  const avant = Math.max(0, +c.ecart || 0);
  const apres = Math.max(0, Math.round(avant + delta));
  const reel = apres - avant;
  c.ecart = apres;
  const s = hautSuivant(c);
  if (s && reel) s.ecart = Math.max(0, Math.round((+s.ecart || 0) - reel));
  return reel;
}

// Fenêtre ou porte : distance à chaque bout du mur (coin ou bout) et, pour une fenêtre, hauteur de l'allège
function distancesOuverture(o) {
  const mur = murDe(o), L = geomMur(mur).L;
  const x0 = +o.position || 0, w = +o.largeur || 0, x1 = x0 + w;
  let y0 = o.type === 'porte' ? 0 : +o.allege || 0, h = +o.hauteur || 0;
  if (OBST.has(o.type)) { const b = boiteObstacle(o); y0 = b.y0; h = b.y1 - b.y0; }
  const ym = y0 + h / 2;
  const debut = mur === 'B' || mur === 'C' ? 'au coin' : `au début du mur ${mur}`;
  const res = [
    { sens: 'À gauche', valeur: x0, cible: debut, horiz: [0, x0, ym], ouverture: true },
    { sens: 'À droite', valeur: L - x1, cible: `au bout du mur ${mur}`, horiz: [x1, L, ym], ouverture: true },
  ];
  if (o.type === 'fenetre') res.push({ sens: 'Allège', valeur: y0, cible: 'au sol (bas de la fenêtre)', vert: [x0 + w / 2, 0, y0], ouverture: true });
  if (OBST.has(o.type) && h < hauteurMurs() - 10) res.push({ sens: 'Du sol', valeur: y0, cible: `au sol (bas ${o.type === 'poutre' ? 'de la poutre' : 'du ' + NOMS_TYPES[o.type].toLowerCase()})`, vert: [x0 + w / 2, 0, y0], ouverture: true });
  for (const r of res) r.valeur = Math.round(r.valeur * 10) / 10;
  return res.map((r) => ({ ...r, mur, profondeur: 0 }));
}
const distancesElement = (c) => (OUV.has(c.type) ? distancesOuverture(c) : distancesHaut(c));

// Caisson posé librement : distances au sol jusqu'aux murs de gauche (B) et du fond (A), et aux murs d'en face
// Caissons voisins d'un caisson posé au sol : le plus proche à gauche, à droite, derrière et devant
// (caissons libres et caissons contre un mur), avec la distance entre eux
function voisinsLibre(c) {
  const e = empreinte(c), res = {};
  for (const o of etat.caissons) {
    if (o === c) continue;
    const f = estLibre(o) ? empreinte(o) : empreinteMur(o);
    if (!f) continue;
    const enZ = Math.min(e.z1, f.z1) - Math.max(e.z0, f.z0) > 1, enX = Math.min(e.x1, f.x1) - Math.max(e.x0, f.x0) > 1;
    const zm = (Math.max(e.z0, f.z0) + Math.min(e.z1, f.z1)) / 2, xm = (Math.max(e.x0, f.x0) + Math.min(e.x1, f.x1)) / 2;
    const cand = [];
    if (enZ && f.x1 <= e.x0 + 1) cand.push(['gauche', e.x0 - f.x1, [f.x1, zm], [e.x0, zm]]);
    if (enZ && f.x0 >= e.x1 - 1) cand.push(['droite', f.x0 - e.x1, [e.x1, zm], [f.x0, zm]]);
    if (enX && f.z1 <= e.z0 + 1) cand.push(['fond', e.z0 - f.z1, [xm, f.z1], [xm, e.z0]]);
    if (enX && f.z0 >= e.z1 - 1) cand.push(['face', f.z0 - e.z1, [xm, e.z1], [xm, f.z0]]);
    for (const [cle, d, a, b] of cand) {
      if (!res[cle] || d < res[cle].valeur) res[cle] = { cle, sens: `Au caisson ${o.repere}`, valeur: Math.max(0, Math.round(d)), a, b, voisin: true };
    }
  }
  return res;
}
function distancesLibre(c) {
  const voisins = voisinsLibre(c);
  const avecVoisins = (liste) => {        // un caisson plus près que le mur dans la même direction le remplace
    const res = liste.map((r) => (voisins[r.cle] && voisins[r.cle].valeur <= r.valeur ? voisins[r.cle] : r));
    for (const v of Object.values(voisins)) if (!res.includes(v) && !liste.some((r) => r.cle === v.cle)) res.push(v);
    return res;
  };
  return avecVoisins(distancesLibreMurs(c));
}
function distancesLibreMurs(c) {
  const e = empreinte(c), { W, P } = dimensionsPiece();
  if (forme() === 'libre') {               // murs dessinés : distance à chaque mur en face du caisson (les 3 plus proches)
    const coins = [[e.x0, e.z0], [e.x1, e.z0], [e.x0, e.z1], [e.x1, e.z1]];
    const res = [];
    for (const w of cotesPiece().filter((x) => x.reel)) {
      const proj = coins.map(([x, z]) => [(x - w.O[0]) * w.u[0] + (z - w.O[1]) * w.u[1], (x - w.O[0]) * w.n[0] + (z - w.O[1]) * w.n[1]]);
      const a0 = Math.min(...proj.map((q) => q[0])), a1 = Math.max(...proj.map((q) => q[0]));
      if (a1 < 0 || a0 > w.L) continue;                    // pas en face de ce mur
      const p = Math.min(...proj.map((q) => q[1]));
      const am = Math.min(Math.max((a0 + a1) / 2, 0), w.L);
      const pied = [w.O[0] + w.u[0] * am, w.O[1] + w.u[1] * am];
      res.push({ cle: `mur:${w.id}`, sens: `Au mur ${w.id}`, valeur: Math.round(p), n: w.n,
                 a: pied, b: [pied[0] + w.n[0] * p, pied[1] + w.n[1] * p] });
    }
    return res.sort((q, r) => q.valeur - r.valeur).slice(0, 3);
  }
  const res = [
    { cle: 'gauche', sens: 'Au mur de gauche', valeur: Math.round(e.x0), a: [0, e.z], b: [e.x0, e.z] },
    { cle: 'fond', sens: 'Au mur du fond (A)', valeur: Math.round(e.z0), a: [e.x, 0], b: [e.x, e.z0] },
    { cle: 'droite', sens: 'Au mur de droite', valeur: Math.round(W - e.x1), a: [e.x1, e.z], b: [W, e.z] },
  ];
  if (pieceFermee() || forme() === 'parallele') res.push({ cle: 'face', sens: 'Au mur d\'en face', valeur: Math.round(P - e.z1), a: [e.x, e.z1], b: [e.x, P] });
  return res;
}
function cotesLibre(c) {
  const grp = new THREE.Group();
  for (const r of distancesLibre(c)) {
    if (Math.abs(r.valeur) < 1) continue;
    const y = 40;
    dessinerCote(grp, new THREE.Vector3(r.a[0], y, r.a[1]), new THREE.Vector3(r.b[0], y, r.b[1]),
                 r.valeur < 0 ? `dépasse : ${fmt(-r.valeur)} mm` : `${fmt(r.valeur)} mm`, { negatif: r.valeur < 0, grande: true });
  }
  return grp;
}

function cotesDistances(c) {
  const grp = new THREE.Group();
  const liste = distancesElement(c);
  // s'il passe devant une fenêtre ou une porte, on ne montre que ce problème (en rouge) et la hauteur
  const devant = liste.some((r) => r.chevauche);
  for (const r of liste) {
    if (Math.abs(r.valeur) < 1) continue;               // collé : rien à coter
    if (devant && r.horiz && !r.chevauche) continue;
    const neg = r.valeur < 0;
    const texte = r.chevauche ? `devant : ${fmt(-r.valeur)} mm` : neg ? `dépasse : ${fmt(-r.valeur)} mm` : `${fmt(r.valeur)} mm`;
    if (r.horiz) {                                      // tout près du mur, là où sont la fenêtre et les côtés
      const [a, b, y] = r.horiz;
      dessinerCote(grp, monde(r.mur, a, y, 60), monde(r.mur, b, y, 60), texte,
                   { place: r.chevauche ? 'dessous' : 'dessus', negatif: neg, grande: true, rappel: 110 });
    } else {                                            // devant le caisson, au-dessus du plan de travail
      const [x, a, b] = r.vert, d = r.profondeur + 25;
      dessinerCote(grp, monde(r.mur, x, a, d), monde(r.mur, x, b, d), texte,
                   { place: 'droite', negatif: neg, grande: true, rappel: 110, axe: axeMur(r.mur) });
    }
  }
  return grp;
}

function construirePoint3D(p) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: p.couleur, roughness: 0.6, transparent: p.encombre, opacity: p.encombre ? 0.85 : 1 });
  g.add(boite(p.w, p.h, p.prof, mat, p.w / 2, p.h / 2, p.prof / 2));
  if (p.type === 'radiateur') for (let x = 60; x < p.w - 30; x += 60) g.add(boite(14, p.h - 40, 8, MAT_EQ.cadre, x, p.h / 2, p.prof + 4));
  const etq = etiquette(p.nom, p.couleur);
  etq.scale.set(Math.max(320, p.nom.length * 36), 150, 1);
  etq.position.set(p.w / 2, p.h + 90, p.prof);
  g.add(etq);
  placer(g, { mur: p.mur, x: p.x0 }, p.w, p.bas);
  return g;
}

// Mur épais : boîtes autour des fenêtres et des portes (les embrasures se voient), dessus foncé
// comme une coupe d'architecte. Vu de l'extérieur, le mur est arasé bas pour voir dans la pièce.
let murs3D = [];
const MAT_MUR_COUPE = new THREE.MeshStandardMaterial({ color: 0x5d6670, roughness: 0.9 });
const MAT_MUR_EXT = new THREE.MeshStandardMaterial({ color: 0xcfd5dc, roughness: 1 });
const HAUT_ARASE = 120;
const MAT_MUR_CHOISI = new THREE.MeshStandardMaterial({ color: 0xb9cff8, roughness: 0.9, emissive: 0x3e63dd, emissiveIntensity: 0.08 });
function construireMur3D(cote) {
  const { O, u, n, L } = cote, H = hauteurMurs(), ep = epMur();
  const g = new THREE.Group();
  const th = Math.atan2(n[0], n[1]);
  g.rotation.y = th;
  // repère local : x le long du mur (sens écran), z vers la pièce, y vers le haut
  const xLocal = [Math.cos(th), -Math.sin(th)];
  const sens = xLocal[0] * u[0] + xLocal[1] * u[1] > 0 ? 1 : -1;
  const a0 = sens > 0 ? 0 : L;                       // position le long du mur de l'origine du groupe
  g.position.set(O[0] + u[0] * a0, 0, O[1] + u[1] * a0);
  const xDe = (a) => (a - a0) * sens;                 // abscisse locale d'un point du mur
  const idCote = cote.reel || cote.id;
  const trous = idCote ? (etat.ouvertures || []).filter((o) => !OBST.has(o.type) && murDe(o) === idCote)
    .map((o) => ({ a: +o.position || 0, w: +o.largeur || 0, bas: o.type === 'porte' ? 0 : +o.allege || 0, h: +o.hauteur || 0 }))
    .filter((t) => t.w > 0 && t.h > 0).sort((p, q) => p.a - q.a) : [];
  const choisi = !!idCote && idCote === murChoisi;
  const mats = choisi ? [MAT_MUR_CHOISI, MAT_MUR_CHOISI, MAT_MUR_CHOISI, MAT_MUR_CHOISI, MAT_MUR_CHOISI, MAT_MUR_CHOISI]
    : [MAT_MUR_EXT, MAT_MUR_EXT, MAT_MUR_COUPE, MAT_MUR_EXT, MAT.mur, MAT_MUR_EXT];  // +x -x +y -y +z(pièce) -z
  const plein = new THREE.Group(), arase = new THREE.Group();
  const bloc = (grp, a1, a2, y1, y2, debords = [0, 0]) => {
    const b = Math.min(a1, a2) - debords[0], e = Math.max(a1, a2) + debords[1];
    if (e - b < 1 || y2 - y1 < 1) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(e - b, y2 - y1, ep), mats);
    m.userData.mur = true; m.userData.murId = idCote;
    m.position.set((xDe(b) + xDe(e)) / 2, (y1 + y2) / 2, -ep / 2 - 1);
    grp.add(m);
  };
  // les murs se prolongent de l'épaisseur aux deux bouts : les angles extérieurs sont pleins
  const deb = cote.deb ? [...cote.deb] : [ep, ep];
  let a = 0;
  const morceaux = [];
  for (const t of trous) {
    const debut = Math.max(a, t.a), fin = Math.min(L, t.a + t.w);
    if (debut > a) morceaux.push([a, debut, 0, H]);
    if (fin > debut) {
      morceaux.push([debut, fin, 0, Math.min(H, t.bas)]);
      morceaux.push([debut, fin, Math.min(H, t.bas + t.h), H]);
    }
    a = Math.max(a, fin);
  }
  if (a < L) morceaux.push([a, L, 0, H]);
  morceaux.forEach(([m1, m2, y1, y2]) => bloc(plein, m1, m2, y1, y2, [m1 === 0 ? deb[0] : 0, m2 === L ? deb[1] : 0]));
  bloc(arase, 0, L, 0, HAUT_ARASE, deb);
  arase.visible = false;
  g.add(plein, arase);
  // centre de la face côté pièce et normale : pour savoir de quel côté est la caméra
  murs3D.push({ plein, arase, centre: new THREE.Vector3(O[0] + u[0] * L / 2, H / 2, O[1] + u[1] * L / 2),
                n: new THREE.Vector3(n[0], 0, n[1]), id: idCote });
  return g;
}
const _v = new THREE.Vector3();
let ouv3D = [];          // fenêtres et portes en 3D, avec leur mur : cachées avec le mur arasé (sauf la sélection)
function couperMurs() {
  const arases = new Set();
  for (const m of murs3D) {
    const dehors = _v.copy(camera.position).sub(m.centre).dot(m.n) < 0;
    m.plein.visible = !dehors; m.arase.visible = dehors;
    if (dehors) arases.add(m.id);
  }
  for (const o of ouv3D) o.objet.visible = !arases.has(o.mur) || o.id === selection;
}

// ---------------------------------------------------------------- ambiance : sol, crédence, poignées, peinture
// Revêtements de sol : type, teinte, format (facteur d'échelle du motif) et sens de pose.
// « image » : texture qui se répète (dossier textures), « taille » = [mm, mm] couverts par une image (format de base) ;
// sans image : motif dessiné (carreau, lames, chevrons, béton), « taille » = mm couverts par le dessin.
const TYPES_SOL = { carrelage: 'Carrelage', mosaique: 'Mosaïque', beton: 'Béton ciré', parquet: 'Parquet' };
const FORMATS_CARRE = [['600 × 600 mm', 1], ['300 × 300 mm', 0.5], ['800 × 800 mm', 4 / 3], ['1 200 × 1 200 mm', 2]];
const POSES_SOL = { droite: ['Droite', 0], travers: ['Perpendiculaire (90°)', 90], diagonale: ['En diagonale (45°)', 45] };
const SOLS = {
  carrelage_gris: { type: 'carrelage', nom: 'Gris clair', fond: '#c9cacb', joint: '#eef0f1', motif: 'carreau', taille: 1200, formats: FORMATS_CARRE },
  carrelage_blanc: { type: 'carrelage', nom: 'Blanc', fond: '#ecebe8', joint: '#ffffff', motif: 'carreau', taille: 1200, formats: FORMATS_CARRE },
  pierre_anthracite: { type: 'carrelage', nom: 'Pierre anthracite', image: 'textures/sol_pierre_anthracite.jpg', taille: [1200, 1200],
                       formats: [['600 × 400 mm', 1], ['900 × 600 mm', 1.5], ['1 200 × 800 mm', 2], ['300 × 200 mm', 0.5]] },
  travertin_beige: { type: 'carrelage', nom: 'Travertin beige', image: 'textures/sol_travertin_beige.jpg', taille: [1800, 1800],
                     formats: [['600 × 600 mm', 1], ['400 × 400 mm', 2 / 3], ['800 × 800 mm', 4 / 3], ['1 000 × 1 000 mm', 5 / 3]] },
  mosaique_anthracite: { type: 'mosaique', nom: 'Gris anthracite', image: 'textures/sol_mosaique_anthracite.jpg', taille: [600, 600],
                         formats: [['100 × 100 mm', 1], ['50 × 50 mm', 0.5], ['150 × 150 mm', 1.5]] },
  beton: { type: 'beton', nom: 'Gris naturel', fond: '#b9b6b0', ton: '#a29f99', motif: 'beton', taille: 1500 },
  beton_gris_clair: { type: 'beton', nom: 'Gris clair', image: 'textures/sol_beton_gris_clair.jpg', taille: [1200, 1200] },
  beton_bleu_nuit: { type: 'beton', nom: 'Bleu nuit', image: 'textures/sol_beton_bleu_nuit.jpg', taille: [1200, 1200] },
  chene_clair: { type: 'parquet', nom: 'Chêne clair', image: 'textures/sol_chene_clair.jpg', taille: [1200, 1200],
                 formats: [['Lames de 200 mm', 1], ['Lames de 150 mm', 0.75], ['Lames de 250 mm', 1.25]] },
  parquet_chene: { type: 'parquet', nom: 'Chêne miel', fond: '#c9a174', ton: '#a7804f', motif: 'lames', taille: 1500,
                   formats: [['Lames de 190 mm', 1], ['Lames de 140 mm', 0.75], ['Lames de 240 mm', 1.25]] },
  parquet_chevrons: { type: 'parquet', nom: 'Chevrons chêne', fond: '#e2c3a0', ton: '#c9a37a', motif: 'chevrons', taille: 1100,
                      formats: [['Lames de 90 mm', 1], ['Lames de 70 mm', 0.75], ['Lames de 120 mm', 4 / 3]] },
};
const defSol = () => SOLS[etat.sol] || SOLS.carrelage_gris;
// facteur d'échelle du format choisi (1 = format de base) ; béton : pas de format
function facteurSol(def = defSol()) {
  const f = +etat.sol_format || 1;
  return def.formats?.some(([, v]) => Math.abs(v - f) < 1e-6) ? f : 1;
}
const angleSol = () => (POSES_SOL[etat.sol_pose] || POSES_SOL.droite)[1];
// [mm, mm] couverts par une répétition du motif, format compris
function tailleSol(def = defSol()) {
  const t = Array.isArray(def.taille) ? def.taille : [def.taille || 1200, def.taille || 1200], f = facteurSol(def);
  return [t[0] * f, t[1] * f];
}
// Image du motif (aperçu, Plan 2D) : la texture, ou le dessin en image
const imagesSol = {};
function imageSol(cle) {
  const def = SOLS[cle];
  if (!def) return '';
  if (def.image) return def.image;
  return (imagesSol[cle] ||= toileAmbiance(`sol_${cle}`, def).toDataURL('image/jpeg', 0.85));
}
const chargeurTex = new THREE.TextureLoader();
const texturesSol = {};
// Matériau du sol : les coordonnées de texture suivent les mm du sol (le format et la pose ne déforment rien)
function appliquerSol(maillage, larg, prof) {
  const def = defSol(), [tx, tz] = tailleSol(def), a = angleSol() * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const uv = maillage.geometry.attributes.uv, pos = maillage.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    uv.setXY(i, (c * x - s * y) / tx, (s * x + c * y) / tz);
  }
  uv.needsUpdate = true;
  let tex = texturesSol[etat.sol];
  if (!tex) {
    tex = def.image ? chargeurTex.load(def.image) : new THREE.CanvasTexture(toileAmbiance(`sol_${etat.sol}`, def));
    tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = rendu.capabilities.getMaxAnisotropy(); tex.userData.garder = true;
    texturesSol[etat.sol] = tex;
  }
  maillage.material = new THREE.MeshStandardMaterial({ map: tex, roughness: def.type === 'beton' ? 0.55 : def.type === 'parquet' ? 0.65 : 0.45 });
}
const CREDENCES = {
  aucune: { nom: 'Aucune (peinture du mur)' },
  metro_blanc: { nom: 'Carreaux métro blancs', fond: '#f5f5f2', joint: '#d6d6d2', motif: 'metro' },
  metro_vert: { nom: 'Carreaux métro vert sauge', fond: '#a8b5a0', joint: '#e4e8e1', motif: 'metro' },
  motifs: { nom: 'Carreaux à motifs', fond: '#f3ead6', ton: '#2f3640', ton2: '#d9a441', motif: 'ciment' },
  comme_plan: { nom: 'Même matière que le plan de travail', motif: 'plan' },
  verre_blanc: { nom: 'Verre laqué blanc', fond: '#f6f7f8', motif: 'uni', brillant: true },
};
const POIGNEES = {
  barre_inox: { nom: 'Barre inox' }, barre_noire: { nom: 'Barre noire' },
  bouton: { nom: 'Bouton inox' }, sans: { nom: 'Sans poignée (gorge)' },
};
const PEINTURES = { blanc_casse: ['Blanc cassé', '#eef0ee'], gris_clair: ['Gris clair', '#dfe2e4'],
                    beige: ['Beige', '#e9e1d4'], vert_sauge: ['Vert sauge', '#d6ddd0'], bleu_gris: ['Bleu gris', '#d9e1e8'] };
const MAT_NOIR_MAT = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.5, metalness: 0.3 });
const MAT_ANNEAU = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.4 });
const toilesAmb = {};
function toileAmbiance(cle, def) {
  if (toilesAmb[cle]) return toilesAmb[cle];
  const T = 512, toile = document.createElement('canvas'); toile.width = T; toile.height = T;
  const g = toile.getContext('2d');
  let graine = [...cle].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
  const alea = () => ((graine = (graine * 1664525 + 1013904223) >>> 0) / 4294967296);
  g.fillStyle = def.fond || '#ddd'; g.fillRect(0, 0, T, T);
  if (def.motif === 'carreau') {          // 2 × 2 carreaux par toile, léger nuancé, joints clairs
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      g.globalAlpha = 0.06 + alea() * 0.06; g.fillStyle = alea() < 0.5 ? '#ffffff' : '#000000'; g.fillRect(i * 256, j * 256, 256, 256);
    }
    g.globalAlpha = 1; g.strokeStyle = def.joint; g.lineWidth = 4;
    for (let k = 0; k <= 2; k++) { g.beginPath(); g.moveTo(k * 256, 0); g.lineTo(k * 256, T); g.moveTo(0, k * 256); g.lineTo(T, k * 256); g.stroke(); }
  } else if (def.motif === 'chevrons' || def.motif === 'lames') {
    const lame = (x, y, l, h, rot) => {
      g.save(); g.translate(x, y); g.rotate(rot);
      g.globalAlpha = 1; g.fillStyle = def.fond; g.fillRect(0, 0, l, h);
      g.globalAlpha = 0.1 + alea() * 0.2; g.fillStyle = alea() < 0.5 ? def.ton : '#ffffff'; g.fillRect(0, 0, l, h);
      g.globalAlpha = 0.25; g.strokeStyle = def.ton; g.lineWidth = 0.8;
      for (let k = 0; k < 4; k++) { const yy = alea() * h; g.beginPath(); g.moveTo(0, yy); g.lineTo(l, yy + (alea() - 0.5) * 4); g.stroke(); }
      g.globalAlpha = 0.7; g.strokeStyle = def.ton; g.lineWidth = 1.5; g.strokeRect(0, 0, l, h);
      g.restore();
    };
    if (def.motif === 'lames') {
      for (let y = 0; y < T; y += 64) { const dec = alea() * 300; for (let x = -dec; x < T; x += 300) lame(x, y, 300, 64, 0); }
    } else {                              // chevrons : lames de 256 × 64 à ±45°
      const L = 181, l = 45;
      for (let y = -2 * L; y < T + 2 * L; y += 2 * l * 1.414) {
        for (let x = -2 * L; x < T + 2 * L; x += 2 * L * 0.707) {
          lame(x, y, L, l, Math.PI / 4);
          lame(x + L * 0.707, y + L * 0.707 - l * 0.707, L, l, -Math.PI / 4);
        }
      }
    }
  } else if (def.motif === 'beton') {
    for (let k = 0; k < 70; k++) {
      const x = alea() * T, y = alea() * T, r = 30 + alea() * 120, d = g.createRadialGradient(x, y, 0, x, y, r);
      d.addColorStop(0, alea() < 0.5 ? def.ton : '#ffffff'); d.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.12; g.fillStyle = d; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  } else if (def.motif === 'metro') {      // carreaux 75 × 150 posés en quinconce
    const lw = 128, lh = 64;
    for (let j = 0; j < T / lh; j++) for (let i = -1; i < T / lw + 1; i++) {
      const x = i * lw + (j % 2 ? lw / 2 : 0), y = j * lh;
      g.globalAlpha = 1; g.fillStyle = def.fond; g.fillRect(x + 2, y + 2, lw - 4, lh - 4);
      const d = g.createLinearGradient(0, y, 0, y + lh); d.addColorStop(0, 'rgba(255,255,255,0.5)'); d.addColorStop(1, 'rgba(0,0,0,0.06)');
      g.fillStyle = d; g.fillRect(x + 2, y + 2, lw - 4, lh - 4);
      g.strokeStyle = def.joint; g.lineWidth = 4; g.strokeRect(x, y, lw, lh);
    }
  } else if (def.motif === 'ciment') {     // carreaux à motifs (dessin original : rosace géométrique)
    const c = 128;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const x = i * c, y = j * c, m = c / 2;
      g.globalAlpha = 1; g.fillStyle = def.fond; g.fillRect(x, y, c, c);
      g.fillStyle = def.ton;
      g.beginPath(); g.moveTo(x + m, y + 10); g.lineTo(x + c - 10, y + m); g.lineTo(x + m, y + c - 10); g.lineTo(x + 10, y + m); g.closePath(); g.fill();
      g.fillStyle = def.fond; g.beginPath(); g.arc(x + m, y + m, 30, 0, 6.3); g.fill();
      g.fillStyle = def.ton2; g.beginPath(); g.arc(x + m, y + m, 18, 0, 6.3); g.fill();
      for (const [cx, cy] of [[x, y], [x + c, y], [x, y + c], [x + c, y + c]]) { g.beginPath(); g.arc(cx, cy, 16, 0, 6.3); g.fill(); }
      g.strokeStyle = '#d8ccb2'; g.lineWidth = 2; g.strokeRect(x, y, c, c);
    }
  }
  g.globalAlpha = 1;
  return (toilesAmb[cle] = toile);
}
const matsAmb = {};
// matière à motif répété : « tailleToile » mm de réel par toile, boîte de w × h mm
function matMotif(cle, def, w, h, tailleToile, opts = {}) {
  const k = `${cle}|${Math.round(w)}|${Math.round(h)}`;
  if (matsAmb[k]) return matsAmb[k];
  const tex = new THREE.CanvasTexture(toileAmbiance(cle, def));
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(Math.max(w, 1) / tailleToile, Math.max(h, 1) / tailleToile);
  tex.anisotropy = rendu.capabilities.getMaxAnisotropy(); tex.userData.garder = true;
  return (matsAmb[k] = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, ...opts }));
}
// Crédence : sur chaque mur, derrière les caissons bas, du plan de travail au-dessous des hauts (ou 600 mm)
function construireCredences() {
  const grp = new THREE.Group();
  const def = CREDENCES[etat.credence];
  if (!def || etat.credence === 'aucune') return grp;
  const yb = (+etat.h_pieds || 0) + (options?.types_caisson?.bas?.hauteur ?? 720) + epComptoir();
  for (const m of mursPiece()) {
    const bas = etat.caissons.filter((c) => !estLibre(c) && implant.places[c.id]?.mur === m && SOUS_PLAN_3D.has(c.type));
    if (!bas.length) continue;
    const x0 = Math.min(...bas.map((c) => implant.places[c.id].x)), x1 = Math.max(...bas.map((c) => implant.places[c.id].x + implant.places[c.id].w));
    const hauts = etat.caissons.filter((c) => implant.places[c.id]?.mur === m && implant.places[c.id].rang === 'haut');
    const yh = hauts.length ? Math.min(...hauts.map((c) => hautDesHauts() - (+c.hauteur || 0))) : yb + 600;
    const h = Math.max(100, Math.min(yh, yb + 900) - yb), w = x1 - x0;
    let mat;
    if (def.motif === 'plan') mat = matComptoir(w, h);
    else if (def.motif === 'uni') mat = new THREE.MeshStandardMaterial({ color: def.fond, roughness: 0.08, metalness: 0.1 });
    else mat = matMotif(etat.credence, def, w, h, def.motif === 'ciment' ? 800 : 600, { roughness: 0.25 });
    // morceaux entre les fenêtres et les portes (la crédence ne passe pas devant une ouverture)
    let morceaux = [[x0, x1]];
    for (const o of (etat.ouvertures || []).filter((o) => !OBST.has(o.type) && murDe(o) === m)) {
      const oy0 = o.type === 'porte' ? 0 : +o.allege || 0, oy1 = oy0 + (+o.hauteur || 0);
      if (oy1 <= yb || oy0 >= yb + h) continue;
      const a = +o.position || 0, b = a + (+o.largeur || 0);
      morceaux = morceaux.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q]] : [[p, Math.min(q, a)], [Math.max(p, b), q]]).filter(([u, v]) => v - u > 20));
    }
    for (const [p, q] of morceaux) {
      const g = new THREE.Group();
      g.add(boite(q - p, h, 8, mat, (q - p) / 2, h / 2, 4));
      placer(g, { mur: m, x: p }, q - p, yb);
      grp.add(g);
    }
  }
  return grp;
}
const SOUS_PLAN_3D = new Set(['bas', 'tiroirs', 'lave_vaisselle', 'cave_vin', 'angle_bas', 'aveugle_bas']);
// Poignée d'une façade selon le style choisi : x, y = centre ; vertical = porte, sinon tiroir
function poignee3D(parent, x, y, z, longueur, vertical) {
  const style = POIGNEES[etat.poignee] ? etat.poignee : 'barre_inox';
  if (style === 'sans') {                 // gorge : fine ombre en haut de la façade
    return;
  }
  const mat = style === 'barre_noire' ? MAT_NOIR_MAT : MAT.poignee;
  if (style === 'bouton') {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(12, 14, 26, 16), mat);
    b.rotation.x = Math.PI / 2; b.position.set(x, y, z + 13); parent.add(b);
    return;
  }
  const L = Math.max(96, longueur);
  parent.add(vertical ? boite(12, L, 12, mat, x, y, z + 30) : boite(L, 12, 12, mat, x, y, z + 30));
  for (const s of [-1, 1]) {              // les deux pieds de la barre
    parent.add(vertical ? boite(10, 10, 30, mat, x, y + s * (L / 2 - 14), z + 15) : boite(10, 10, 30, mat, x + s * (L / 2 - 14), y, z + 15));
  }
}
// Ciel derrière les fenêtres et les portes vitrées
let MAT_CIEL = null;
function matCiel() {
  if (MAT_CIEL) return MAT_CIEL;
  const T = 256, toile = document.createElement('canvas'); toile.width = T; toile.height = T;
  const g = toile.getContext('2d');
  const d = g.createLinearGradient(0, 0, 0, T); d.addColorStop(0, '#5b9ad6'); d.addColorStop(1, '#cfe5f7');
  g.fillStyle = d; g.fillRect(0, 0, T, T);
  let graine = 12345; const alea = () => ((graine = (graine * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let k = 0; k < 9; k++) {           // nuages
    const x = alea() * T, y = 30 + alea() * T * 0.6;
    for (let b = 0; b < 6; b++) {
      const r = 12 + alea() * 22, cx = x + (alea() - 0.5) * 60, cy = y + (alea() - 0.5) * 16;
      const n = g.createRadialGradient(cx, cy, 0, cx, cy, r); n.addColorStop(0, 'rgba(255,255,255,0.9)'); n.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = n; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    }
  }
  const tex = new THREE.CanvasTexture(toile); tex.colorSpace = THREE.SRGBColorSpace; tex.userData.garder = true;
  MAT_CIEL = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92 });
  return MAT_CIEL;
}

function reconstruire3D() {
  animes = [];
  MAT.comptoir.color.set(couleurComptoir());
  MAT.comptoir.roughness = (FINIS[options?.plans_travail?.[etat.plan_travail]?.fini] || FINIS.satine).roughness;
  if (Object.keys(matsPlan).some((k) => !k.startsWith(`${etat.plan_travail}|${etat.couleur_plan}|`))) viderMatsPlan();
  scene.remove(groupeCuisine);
  groupeCuisine.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material?.map?.isTexture && !o.material.map.userData.garder) o.material.map.dispose(); });
  groupeCuisine = new THREE.Group();
  pickables = [];
  murs3D = [];
  const [x0, z0, x1, z1] = cadrePiece();
  cadrerOmbres(x0, z0, x1, z1);
  const ls = x1 - x0 + 1500, ps = z1 - z0 + 1500;
  MAT.mur.color.set((PEINTURES[etat.couleur_murs] || PEINTURES.blanc_casse)[1]);
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(ls, ps), MAT.sol);
  appliquerSol(sol, ls, ps);
  sol.receiveShadow = true;
  sol.rotation.x = -Math.PI / 2; sol.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
  groupeCuisine.add(sol);
  if (!etat.a_dessiner) for (const cote of cotesPiece()) groupeCuisine.add(construireMur3D(cote));
  groupeCuisine.add(construireCredences());
  for (const c of etat.caissons) {
    const place = implant.places[c.id] || implant.libres?.[c.id] || implant.heberges?.[c.id];
    if (place) groupeCuisine.add(construireCaisson3D(c, place));
  }
  ouv3D = [];
  for (const o of etat.ouvertures || []) {
    const objet = construireOuverture3D(o);
    groupeCuisine.add(objet);
    if (!OBST.has(o.type)) ouv3D.push({ objet, mur: murDe(o), id: o.id });
  }
  for (const p of pointsReleve()) groupeCuisine.add(construirePoint3D(p));
  if (afficherCotes && tousElements().length) groupeCuisine.add(construireCotes());
  if (afficherMilieux) groupeCuisine.add(construireMilieux());
  const choisi = trouver(selection);
  if (choisi && estLibre(choisi)) groupeCuisine.add(cotesLibre(choisi));
  else if (choisi && (!OUV.has(choisi.type) || murDe(choisi) !== 'I')) groupeCuisine.add(cotesDistances(choisi));
  // ombres : les meubles portent ombre ; les murs et le sol la reçoivent (les murs ne cachent pas le soleil)
  groupeCuisine.traverse((o) => {
    if (!o.isMesh || o.isSprite) return;
    o.receiveShadow = true;
    o.castShadow = !o.userData.mur && o.visible && !(o.material?.transparent);
  });
  scene.add(groupeCuisine);
  rafraichirPlan2D();
  $('vide').classList.toggle('cache', tousElements().length > 0);
}

// Rectangle occupé par la pièce (murs et îlot) : [xmin, zmin, xmax, zmax]
function cadrePiece() {
  let x0 = 0, z0 = 0, x1 = +etat.mur_a || 3000, z1 = 1500;
  for (const c of cotesPiece()) {             // murs de la pièce (avec les murs de liaison)
    x1 = Math.max(x1, c.O[0] + c.u[0] * c.L); z1 = Math.max(z1, c.O[1] + c.u[1] * c.L);
  }
  for (const m of mursActifs()) {
    const { O, u, n, L } = geomMur(m);
    for (const [a, p] of [[0, 0], [L, 0], [0, 700], [L, 700]]) {
      const x = O[0] + u[0] * a + n[0] * p, z = O[1] + u[1] * a + n[1] * p;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
  }
  return [x0, z0, x1, z1];
}

function cadrer(vue) {
  const [x0, z0, x1, z1] = cadrePiece();
  const la = x1 - x0, lb = z1 - z0;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2 + 150, portee = Math.max(la, lb, 2000);
  if (vue === 'face') {
    controles.target.set(cx, 1100, 300);
    camera.position.set(cx, 1100, Math.max(portee * 1.45 + 600, z1 + 1500));
  } else if (vue === 'dessus') {
    controles.target.set(cx, 0, cz);
    camera.position.set(cx, portee * 1.9, cz + 1);
  } else {
    controles.target.set(cx * 0.9, 900, cz);
    camera.position.set(cx + portee * 0.55, 2300, portee * 1.25 + 800);
  }
  // distances prévues pour 40° : on les adapte à l'angle de vue choisi
  const k = Math.tan((20 * Math.PI) / 180) / Math.tan((camera.fov * Math.PI) / 360);
  camera.position.sub(controles.target).multiplyScalar(k).add(controles.target);
  controles.update();
}

function redimensionner() {
  const { clientWidth: w, clientHeight: h } = conteneur;
  if (!w || !h) return;
  rendu.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(redimensionner).observe(conteneur);
(function boucle() { requestAnimationFrame(boucle); animerPas(); controles.update(); couperMurs(); rendu.render(scene, camera); placerMiniBarre(); })();

// ---------------------------------------------------------------- outils posés sur la 3D
// Mini-barre au-dessus du caisson choisi : tourner, copier, supprimer sans aller au panneau de droite
const _boite = new THREE.Box3(), _b2 = new THREE.Box3(), _p = new THREE.Vector3();
function placerMiniBarre() {
  const mb = $('mini-barre');
  if (!mb) return;
  const el = selection && trouver(selection);
  const montrer = el && !OUV.has(el.type) && !estHeberge(el) && !glisser?.actif && !document.body.classList.contains('plein')
    && !document.body.matches('.mode-2d, .mode-plans, .mode-rapport, .mode-releve');
  if (!montrer) { mb.classList.add('cache'); return; }
  _boite.makeEmpty();
  for (const o of pickables) if (o.userData.id === selection && o.visible !== false) { _b2.setFromObject(o); _boite.union(_b2); }
  if (_boite.isEmpty()) { mb.classList.add('cache'); return; }
  _boite.getCenter(_p); _p.y = _boite.max.y;
  _p.project(camera);
  if (_p.z > 1) { mb.classList.add('cache'); return; }
  const r = conteneur.getBoundingClientRect(), sc = mb.parentElement.getBoundingClientRect();
  const x = (_p.x + 1) / 2 * r.width + (r.left - sc.left), y = (1 - _p.y) / 2 * r.height + (r.top - sc.top);
  mb.classList.remove('cache');
  $('mb-tourner').classList.toggle('cache', $('ed-tourner').classList.contains('cache'));
  const w = mb.offsetWidth, h = mb.offsetHeight;
  mb.style.left = `${Math.round(Math.min(Math.max(8, x - w / 2), sc.width - w - 8))}px`;
  mb.style.top = `${Math.round(Math.min(Math.max(8, y - h - 46), sc.height - h - 8))}px`;
}
// Image de la 3D (PNG). En plein écran : sans sélection, pour l'envoyer au client
function enregistrerImage3D() {
  const garder = selection, client = document.body.classList.contains('plein');
  if (client && selection) { selection = null; reconstruire3D(); }
  rendu.render(scene, camera);
  const src = rendu.domElement, toile = document.createElement('canvas');
  toile.width = src.width; toile.height = src.height;
  const g = toile.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, toile.width, toile.height);
  g.drawImage(src, 0, 0);
  const a = document.createElement('a');
  a.href = toile.toDataURL('image/png');
  a.download = `${(etat.nom || 'cuisine').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'cuisine'} - vue 3D.png`;
  document.body.appendChild(a); a.click(); a.remove();
  if (client && garder) { selection = garder; reconstruire3D(); }
  afficherMessage('Image de la 3D enregistrée (dossier Téléchargements).', 'ok');
}
// Plein écran = présentation client : fond studio, qualité et angle rangés dans « Affichage ▾ »
function majPresentation() {
  const plein = document.body.classList.contains('plein');
  const reglages = document.querySelectorAll('#b3-reglages > label, #ma3-place > label');
  const cible = plein ? $('ma3-place') : $('b3-reglages');
  reglages.forEach((l) => { if (l.parentElement !== cible) cible.appendChild(l); });
  rendu.setClearColor(0xf0f0f3, plein ? 0 : 1);
}
function brancherOutils3D() {
  $('b3-tout').addEventListener('click', () => cadrer(document.querySelector('.outils-3d button.actif[data-vue]')?.dataset.vue || '3d'));
  $('b3-plein').addEventListener('click', () => $('b-plein').click());
  $('b3-quitter').addEventListener('click', () => $('b-plein').click());
  $('b3-cotes').addEventListener('click', () => $('b-cotes').click());
  $('b3-axes').addEventListener('click', () => $('b-milieux').click());
  $('ma3-axes').addEventListener('click', () => $('b-milieux').click());
  $('ma3-legende').addEventListener('click', () => { document.body.classList.toggle('legende-visible'); $('ma3-legende').classList.toggle('actif'); });
  $('b3-ouvrir').addEventListener('click', () => $('b-ouvrir-tout').click());
  $('b3-image').addEventListener('click', enregistrerImage3D);
  $('mb-tourner').addEventListener('click', () => $('ed-tourner').click());
  $('mb-copier').addEventListener('click', () => $('ed-dupliquer').click());
  $('mb-supprimer').addEventListener('click', () => $('ed-supprimer').click());
  document.querySelectorAll('#cube-nav .face-cube').forEach((f) => f.addEventListener('click', () => {
    document.querySelector(`.outils-3d button[data-vue="${f.dataset.vue}"]`)?.click();
  }));
  // les boutons d'origine (barre de gauche, menus) gardent l'état : on le recopie ici
  const suivre = () => {
    $('b3-cotes').classList.toggle('actif', $('b-cotes').classList.contains('actif'));
    $('b3-axes').classList.toggle('actif', $('b-milieux').classList.contains('actif'));
    $('ma3-axes').classList.toggle('actif', $('b-milieux').classList.contains('actif'));
    const v = document.querySelector('.outils-3d button.actif[data-vue]')?.dataset.vue;
    document.querySelectorAll('#cube-nav .face-cube').forEach((f) => f.classList.toggle('actif', f.dataset.vue === v));
  };
  ['b-cotes', 'b-milieux'].forEach((id) => new MutationObserver(suivre).observe($(id), { attributes: true, attributeFilter: ['class'] }));
  document.querySelectorAll('.outils-3d button[data-vue]').forEach((b) => new MutationObserver(suivre).observe(b, { attributes: true, attributeFilter: ['class'] }));
  new MutationObserver(majPresentation).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  suivre(); majPresentation();
}

// ---------------------------------------------------------------- souris : sélection, glisser-déposer, ouvrir
const rayon = new THREE.Raycaster();
function viser(e) {
  scene.updateMatrixWorld();        // la scène a pu être reconstruite depuis le dernier affichage
  const r = rendu.domElement.getBoundingClientRect();
  rayon.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1,
                                        -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  return rayon.intersectObjects(pickables, false)[0] || null;
}

// mur sous la souris (3D) : id du côté de la pièce, ou null
function viserMur(e) {
  viser(e);
  const objs = murs3D.flatMap((m) => (m.plein.visible ? m.plein.children : m.arase.children));
  return rayon.intersectObjects(objs, false)[0]?.object.userData.murId || null;
}

// position le long d'un mur sous la souris : { mur, le_long }
function pointSurMur(e, ouv = false) {
  viser(e);
  const pt = new THREE.Vector3(), cands = [];
  const dir = rayon.ray.direction;
  for (const m of ouv ? mursOuv() : mursActifs()) {
    const { O, u, n, L } = geomMur(m);
    if (ouv && dir.x * n[0] + dir.z * n[1] >= 0) continue;     // mur vu de dos (côté caméra) : on vise au travers
    const plan = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(n[0], 0, n[1]), new THREE.Vector3(O[0], 0, O[1]));
    if (!rayon.ray.intersectPlane(plan, pt)) continue;
    const a = (pt.x - O[0]) * u[0] + (pt.z - O[1]) * u[1];
    if (a < -300 || a > L + 300 || pt.y < -200 || pt.y > 3000) continue;
    cands.push({ mur: m, le_long: a, dist: pt.distanceTo(rayon.ray.origin) });
  }
  cands.sort((p, q) => p.dist - q.dist);
  return cands[0] || null;
}

// Point du sol sous la souris (y = 0), ou null
const PLAN_SOL = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function pointSol(e) {
  viser(e);
  const pt = new THREE.Vector3();
  return rayon.ray.intersectPlane(PLAN_SOL, pt) ? pt : null;
}
// Ouverture (fenêtre, porte, poteau) : le mur visé, vu de face ; si la souris est sur le sol, le mur le plus proche.
// Elle passe ainsi librement d'un mur à l'autre, murs de liaison compris.
function cibleOuverture(e, el) {
  let cible = pointSurMur(e, true);
  const sol = pointSol(e);
  if (sol) {
    const parSol = murProcheDuSol(sol, el, mursOuv());
    if (parSol && (!cible || sol.distanceTo(rayon.ray.origin) < cible.dist)) cible = parSol;
  }
  return cible;
}
// Glisser un caisson : loin de tout mur, il passe « posé librement au sol » (au milieu de la cuisine).
// p = distance (mm) entre la souris (au sol) et la face du mur le plus proche. Seuils différents pour se
// détacher et pour se recoller : pas de va-et-vient. Les caissons hauts et la hotte restent aux murs.
function auSol(el, p) {
  if (OUV.has(el.type) || RANG_HAUT.has(el.type)) return false;
  const d = +el.profondeur || 560;
  return p > (estLibre(el) ? d / 2 + 150 : d + 350);
}
// Mur le plus proche d'un point du sol (dans la pièce) : on glisse « sur le sol » et le caisson va au mur voisin
function murProcheDuSol(pt, el, liste = mursActifs()) {
  let best = null;
  const actuel = !estLibre(el) ? murDe(el) : null;
  for (const m of liste) {
    if (m === 'I' && RANG_HAUT.has(el.type)) continue;
    const { O, u, n, L } = geomMur(m);
    const a = (pt.x - O[0]) * u[0] + (pt.z - O[1]) * u[1];
    const p = (pt.x - O[0]) * n[0] + (pt.z - O[1]) * n[1];
    if (a < -300 || a > L + 300 || p < -250) continue;
    const score = p - (m === actuel ? 250 : 0);           // on reste sur son mur près d'un coin (pas de va-et-vient)
    if (!best || score < best.score) best = { mur: m, le_long: a, p, score };
  }
  return best && best.p < 2500 ? best : null;
}

// ---------------------------------------------------------------- jamais de caisson qui dépasse le mur
// Dépassement de chaque mur (mm), d'après l'implantation courante
function depassements() {
  const r = {};
  for (const [m, x] of Object.entries(implant.murs || {})) r[m] = Math.max(0, (x.fin || 0) - (x.longueur || 0));
  return r;
}
const pire = (apres, avant) => Object.keys(apres).some((m) => apres[m] > (avant[m] || 0) + 0.5);
const placeLibre = (m) => Math.max(0, (implant.murs?.[m]?.longueur || 0) - (implant.murs?.[m]?.fin || 0));
// Essaie une modification des caissons ; si un mur déborde (plus qu'avant), tout revient comme avant.
// photo des caissons et ouvertures qui garde les mêmes objets (les références restent valables)
function photoElements() {
  const prendre = (liste) => ({ liste: [...(liste || [])], vals: (liste || []).map((x) => JSON.stringify(x)) });
  return { c: prendre(etat.caissons), o: prendre(etat.ouvertures) };
}
function remettreElements(p) {
  const remettre = (q) => { q.liste.forEach((x, i) => { for (const k of Object.keys(x)) delete x[k]; Object.assign(x, JSON.parse(q.vals[i])); }); return [...q.liste]; };
  etat.caissons = remettre(p.c); etat.ouvertures = remettre(p.o);
}
function essayerSansDepasser(modifier) {
  const avant = depassements(), photo = photoElements();
  const res = modifier();
  implanter();
  if (pire(depassements(), avant)) {
    remettreElements(photo);
    implanter();
    return { refuse: true };
  }
  return { refuse: false, res };
}
// Plus grande largeur qui tient (pas de 10 mm), en essayant « appliquer(largeur) » sans rien garder
function largeurMaxPossible(appliquer, depart) {
  let bon = 0, mauvais = Math.max(10, depart);
  for (let k = 0; k < 14 && mauvais - bon > 10; k++) {
    const w = Math.round((bon + mauvais) / 20) * 10;
    if (essayerSansDepasserPuisAnnuler(() => appliquer(w))) bon = w; else mauvais = w;
  }
  return bon;
}
function essayerSansDepasserPuisAnnuler(modifier) {
  const photo = photoElements();
  const t = essayerSansDepasser(modifier);
  remettreElements(photo);
  implanter();
  return !t.refuse;
}
// Fenêtre : « pas assez de place, nouvelle largeur ? » (proposée = la plus grande qui tient). Renvoie la largeur ou null.
const LARGEUR_MINI = 100;
function demanderLargeur(c, mur, max) {
  return new Promise((resoudre) => {
    const fond = document.createElement('div');
    fond.className = 'fond-fenetre';
    const possible = max >= LARGEUR_MINI;
    fond.innerHTML = `<div class="fenetre dl-fenetre" role="dialog" aria-modal="true" aria-labelledby="dl-titre">
      <h2 id="dl-titre">Pas assez de place sur ${echapperHtml(nomMurMin(mur))}</h2>
      <p>${echapperHtml(c.repere || '')} · ${echapperHtml(NOMS_TYPES[c.type] || '')} : <b>${fmt(+c.largeur || 0)} mm</b> de large.
         À cet endroit, la plus grande largeur possible est <b>${fmt(Math.max(0, max))} mm</b> : un caisson ne doit jamais dépasser le mur.</p>
      ${possible ? `<label class="dl-champ">Nouvelle largeur (mm)
        <input id="dl-largeur" type="number" min="${LARGEUR_MINI}" max="${max}" step="10" value="${max}"></label>
        <p class="tf-aide">Au plus ${fmt(max)} mm. Tu peux taper une largeur plus petite.</p>`
        : '<p class="tf-aide">Il n\'y a plus de place : choisis un autre mur, réduis un autre caisson ou allonge le mur.</p>'}
      <p id="dl-erreur" class="f-erreur cache"></p>
      <div class="tf-boutons"><div class="espace"></div>
        <button type="button" id="dl-non">Annuler</button>
        ${possible ? '<button type="button" id="dl-oui" class="principal">Mettre cette largeur</button>' : ''}</div></div>`;
    document.body.appendChild(fond);
    const fermer = (v) => { fond.remove(); resoudre(v); };
    fond.querySelector('#dl-non').addEventListener('click', () => fermer(null));
    fond.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermer(null); });
    const champ = fond.querySelector('#dl-largeur');
    const valider = () => {
      const v = Math.round(Number(champ.value));
      if (!(v >= LARGEUR_MINI && v <= max)) {
        const er = fond.querySelector('#dl-erreur');
        er.textContent = `Entre ${fmt(LARGEUR_MINI)} et ${fmt(max)} mm.`; er.classList.remove('cache'); champ.focus(); return;
      }
      fermer(v);
    };
    fond.querySelector('#dl-oui')?.addEventListener('click', valider);
    champ?.addEventListener('keydown', (e) => { if (e.key === 'Enter') valider(); });
    (champ || fond.querySelector('#dl-non')).focus();
    champ?.select();
  });
}
// Petit croquis SVG d'une pièce entaillée : la pièce (côté arrière en haut) et ses encoches hachurées
function croquisPiece(p) {
  const L = +p.longueur || 1, W = +p.largeur || 1, k = Math.min(150 / L, 70 / W), w = L * k, h = W * k;
  const rects = p.encoches.map((e, i) => {
    const x = e.x * k, y = (W - e.y - e.largeur) * k, ew = e.longueur * k, eh = e.largeur * k;
    return `<rect x="${x}" y="${y}" width="${ew}" height="${eh}" fill="url(#hach-enc)" stroke="#c0392b" stroke-width="1"/>`
      + `<text x="${x + ew / 2}" y="${y + eh / 2 + 3}" font-size="8" text-anchor="middle" fill="#c0392b" font-weight="700">E${i + 1}</text>`;
  }).join('');
  return `<svg class="croquis-piece" viewBox="-2 -2 ${w + 4} ${h + 4}" width="${w + 4}" height="${h + 4}" aria-label="Croquis de la pièce">
    <defs><pattern id="hach-enc" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="4" stroke="#e3a49c" stroke-width="1.4"/></pattern></defs>
    <rect x="0" y="0" width="${w}" height="${h}" fill="#e8f1fb" stroke="#1f5fa8" stroke-width="1.2"/>${rects}</svg>`;
}
const echapperHtml = (t) => String(t ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

// Ajoute un caisson (« inserer » le met dans la liste) ; s'il ne tient pas sur son mur, on propose une largeur
async function ajouterSansDepasser(c, inserer = () => etat.caissons.push(c)) {
  if (estLibre(c) || !essayerSansDepasser(inserer).refuse) return true;
  const mur = murDe(c), origine = +c.largeur || 0;
  const max = largeurMaxPossible((w) => { c.largeur = w; inserer(); }, origine || 600);
  c.largeur = origine;
  const v = await demanderLargeur({ ...c, largeur: origine }, mur, max);
  if (v == null) { c.largeur = origine; return false; }
  c.largeur = v;
  if (essayerSansDepasser(inserer).refuse) { afficherMessage('Toujours trop large pour ce mur.', 'err'); return false; }
  afficherMessage(`${c.repere} ajouté avec ${fmt(v)} mm de large.`, 'ok');
  return true;
}

const rangDe = (c) => (RANG_HAUT.has(c.type) ? 'haut' : 'bas');
// Caisson d'angle : il entre dans la liste avant les caissons de sa rangée sur son mur (ou après, coin de fin)
function insererAuCoin(c, coin = c.coin || 'debut') {
  const i = etat.caissons.indexOf(c);
  if (i >= 0) etat.caissons.splice(i, 1);
  const mur = murDe(c);
  const memes = etat.caissons.filter((x) => !estLibre(x) && !estHeberge(x) && !OUV.has(x.type) && murDe(x) === mur && rangDe(x) === rangDe(c));
  const j = !memes.length ? etat.caissons.length
    : coin === 'fin' ? etat.caissons.indexOf(memes[memes.length - 1]) + 1 : etat.caissons.indexOf(memes[0]);
  etat.caissons.splice(j, 0, c);
}
// Passe un caisson d'angle à l'autre bout de son mur (coin de début ou de fin)
function deplacerAuCoin(c, coin) {
  c.coin = coin === 'fin' ? 'fin' : 'debut';
  if (estLibre(c)) return;
  const i = etat.caissons.indexOf(c);           // celui qui le suivait garde sa place
  const mur = murDe(c);
  const suivant = etat.caissons.slice(i + 1).find((y) => !estLibre(y) && !estHeberge(y) && murDe(y) === mur && rangDe(y) === rangDe(c));
  implanter();
  if (suivant && implant.places[suivant.id] && implant.places[c.id]) suivant.ecart = Math.max(0, +suivant.ecart || 0) + (+c.largeur || 0) + Math.max(0, +c.ecart || 0);
  c.ecart = 0;
  insererAuCoin(c, c.coin);
  if (c.coin === 'fin') {                          // collé au bout du mur
    implanter();
    const pl = implant.places[c.id], L = implant.murs[mur]?.longueur ?? geomMur(mur).L;
    if (pl && pl.x + pl.w < L - 0.5) c.ecart = Math.round(L - pl.x - pl.w);
  } else {
    const premier = etat.caissons.find((y) => y !== c && !estLibre(y) && !estHeberge(y) && murDe(y) === mur && rangDe(y) === rangDe(c));
    if (premier) premier.ecart = 0;
  }
}
const murDe = (c) => (OUV.has(c?.type) && c.mur && c.mur !== 'I' && !mursActifs().includes(c.mur) && mursOuv().includes(c.mur) ? c.mur : murValide(c.mur || 'A'));

// Déplace le caisson c à l'endroit visé ; renvoie true si l'ordre a changé
function deposerCaisson(c, mur, leLong) {
  mur = murValide(mur);
  const autres = etat.caissons.filter((x) => x !== c && !estLibre(x) && murDe(x) === mur && rangDe(x) === rangDe(c));
  let avant = null;
  for (const a of autres) {            // on se place devant le premier voisin dont le milieu est après la souris
    const p = implant.places[a.id];
    if (p && leLong < p.x + p.w / 2) { avant = a; break; }
  }
  const i = etat.caissons.indexOf(c);
  const suivant = etat.caissons.slice(i + 1).find((y) => !estLibre(y) && murDe(y) === murDe(c) && rangDe(y) === rangDe(c));
  if (murDe(c) === mur && (avant ?? null) === (suivant ?? null)) return false;
  const w = +c.largeur || 0;
  // les autres caissons ne bougent pas : celui qui suivait garde sa place (son espace libre grandit) ...
  if (suivant) suivant.ecart = Math.max(0, +suivant.ecart || 0) + w + Math.max(0, +c.ecart || 0);
  etat.caissons.splice(i, 1);
  c.mur = mur;
  c.ecart = 0;
  let k;
  if (avant) k = etat.caissons.indexOf(avant);
  else if (autres.length) k = etat.caissons.indexOf(autres[autres.length - 1]) + 1;
  else k = etat.caissons.length;
  etat.caissons.splice(k, 0, c);
  // ... et celui devant lequel on se glisse garde aussi sa place (on prend sur son espace libre)
  if (avant) {
    const libre = Math.max(0, +avant.ecart || 0);
    const pris = Math.min(libre, w);
    avant.ecart = libre - pris;
    // dans un grand espace libre, on se pose à l'endroit visé
    const pa = implant.places[avant.id];
    if (pa && libre > w) {
      const debutLibre = pa.x - libre, voulu = Math.round((leLong - w / 2) / 10) * 10;
      const dec = Math.max(0, Math.min(libre - w, voulu - debutLibre));
      c.ecart = dec; avant.ecart = libre - w - dec;
    }
  } else if (autres.length === 0 || !avant) {
    // en bout de file : on se pose à l'endroit visé s'il reste de la place
    implanter();
    const p = implant.places[c.id];
    if (p) {
      const voulu = Math.round((leLong - w / 2) / 10) * 10, L = implant.murs[mur]?.longueur ?? Infinity;
      c.ecart = Math.max(0, Math.min(voulu - p.x, L - p.x - w));      // sans dépasser le bout du mur
    }
  }
  return true;
}

// Place un élément (caisson, équipement, ouverture) dont le milieu est à « centre » le long du mur
function glisserVers(el, mur, centre) {
  mur = OUV.has(el.type) && mursOuv().includes(mur) ? mur : murValide(mur);
  if (OUV.has(el.type) && mur === 'I') return false;          // pas de fenêtre sur l'îlot
  if (RANG_HAUT.has(el.type) && mur === 'I') return false;
  if (OUV.has(el.type)) {
    if (!mursOuv().includes(mur)) return false;
    const w = +el.largeur || 0, L = geomMur(mur).L;
    if (w > L + 0.5) return false;                              // trop large pour ce mur
    let pos = Math.max(0, Math.round((centre - w / 2) / 10) * 10);
    // aimant : contre le coin, le bout du mur ou le côté d'un caisson du même mur (à 50 mm près)
    const bords = [0, L - w, L / 2 - w / 2];              // + milieu du mur (fenêtre centrée)
    for (const c of etat.caissons) {
      const p = implant.places[c.id];
      if (p && p.mur === mur) bords.push(p.x + p.w, p.x - w);
    }
    const proche = bords.map((b) => [Math.abs(b - pos), b]).sort((p, q) => p[0] - q[0])[0];
    if (proche && proche[0] <= 50) pos = Math.max(0, Math.round(proche[1]));
    pos = Math.max(0, Math.min(pos, Math.round(L - w)));           // reste dans la longueur du mur
    if (pos === +el.position && mur === (el.mur || 'A')) return false;
    el.position = pos; el.mur = mur;
    return true;
  }
  if (estLibre(el)) {                  // posé librement puis glissé sans Maj : il revient contre le mur visé
    delete el.libre; el.ecart = 0; el.mur = mur;
    deposerCaisson(el, mur, centre);
    return true;
  }
  if (mur === murDe(el) && implant.places[el.id]) return glisserHaut(el, centre);   // glisse librement sur son mur
  return deposerCaisson(el, mur, centre);
}

// Caisson haut : il glisse librement le long de son mur (pas de 10 mm), les cotes suivent en direct.
// Aimant : il se colle au bord d'une fenêtre, d'une porte, d'un caisson ou du mur (à 50 mm près).
function glisserHaut(el, centre) {
  const pl = implant.places[el.id];
  const w = +el.largeur || 0;
  let voulu = Math.round((centre - w / 2) / 10) * 10;
  const { meme } = voisinsHaut(el);
  const longueur = implant.murs[murDe(el)]?.longueur ?? 0;
  // aimant : bords du mur et des voisins, et le MILIEU DU MUR (milieu du caisson, ou un de ses côtés, sur l'axe)
  const bords = [0, longueur - w, ...meme.flatMap((a) => [a.x1, a.x0 - w]), longueur / 2 - w / 2, longueur / 2, longueur / 2 - w];
  const proche = bords.map((b) => [Math.abs(b - voulu), b]).sort((p, q) => p[0] - q[0])[0];
  if (proche && proche[0] <= 50) voulu = Math.round(proche[1]);
  const base = pl.x - Math.max(0, +el.ecart || 0);       // où il serait sans espace libre
  if (voulu < base - w / 2) {                             // passé avant l'élément précédent : on change l'ordre
    el.ecart = 0;
    return deposerCaisson(el, murDe(el), centre);
  }
  const s = hautSuivant(el), ps = s && implant.places[s.id];
  if (ps && voulu + w / 2 > ps.x + ps.w) {                // passé après l'élément suivant : on change l'ordre
    el.ecart = 0;
    return deposerCaisson(el, murDe(el), centre);
  }
  return decalerHaut(el, Math.max(0, voulu - base) - Math.max(0, +el.ecart || 0)) !== 0;
}

let glisser = null;     // { id, x0, y0, actif }
let glisser2d = {};     // mémoire du glisser dans le Plan 2D (mur refusé, message déjà donné)
// Clic droit sur un caisson : il tourne de 90°. Clic droit glissé : déplace la vue (pas de rotation).
// « contextmenu » arrive au relâché (Windows), à l'appui (Mac, Linux), ou seul (pavé tactile) : on gère les trois.
let clicDroit = null;      // { x, y, relache, attente: id }
const bougeTrop = (d, e) => d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10;
conteneur.addEventListener('pointerdown', (e) => {
  if (e.button === 2) clicDroit = { x: e.clientX, y: e.clientY, relache: false, attente: null };
}, { capture: true });
window.addEventListener('pointerup', (e) => {
  if (e.button !== 2 || !clicDroit) return;
  clicDroit.relache = true;
  if (clicDroit.attente) {                      // le menu est venu à l'appui : on décide maintenant
    const id = clicDroit.attente; const bouge = bougeTrop(clicDroit, e); clicDroit = null;
    if (!bouge) tournerCaisson(id, e.shiftKey ? -1 : 1);
  }
});
conteneur.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const id = viser(e)?.object.userData.id;
  if (clicDroit && !clicDroit.relache) { clicDroit.attente = id || null; if (!id) clicDroit = null; return; }
  const depart = clicDroit; clicDroit = null;
  if (id && !bougeTrop(depart, e)) tournerCaisson(id, e.shiftKey ? -1 : 1);
});
conteneur.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const touche = viser(e);
  glisser = { id: touche?.object.userData.id ?? null, x0: e.clientX, y0: e.clientY, actif: false, decal: null,
              copier: e.ctrlKey || e.metaKey };
  if (glisser.id) {
    controles.enabled = false;     // on glisse le caisson, pas la vue
    const el = trouver(glisser.id), pt = pointSol(e);
    if (el && estLibre(el) && pt) glisser.decal = [pt.x - el.libre.x, pt.z - el.libre.z];   // il ne saute pas sous la souris
    // contre un mur : écart entre la souris et le milieu de l'élément, pour qu'il glisse sans sauter
    const pl = el && implant.places[el.id];
    const cible = el && !estLibre(el) && (OUV.has(el.type) ? cibleOuverture(e, el) : ((pt && !RANG_HAUT.has(el.type) && murProcheDuSol(pt, el)) || pointSurMur(e)));
    if (pl && cible && cible.mur === pl.mur) glisser.prise = cible.le_long - (pl.x + pl.w / 2);
    else if (el && OUV.has(el.type) && cible && cible.mur === murDe(el)) glisser.prise = cible.le_long - ((+el.position || 0) + (+el.largeur || 0) / 2);
  }
}, { capture: true });

// Un seul calcul par image affichée : le glisser reste fluide même avec beaucoup de caissons
let evGlisser = null, imageGlisser = 0;
window.addEventListener('pointermove', (e) => {
  if (!glisser?.id) return;
  evGlisser = e;
  if (!imageGlisser) imageGlisser = requestAnimationFrame(() => { imageGlisser = 0; if (evGlisser) traiterGlisser(evGlisser); });
});
// ---- Ctrl + glisser : copier un caisson (bas, haut, colonne, équipement…) avec la souris, en 3D et en Plan 2D
let copieEnCours = null;
let pressePapiers = null;        // Ctrl+C : id du caisson à coller (Ctrl+V)          // { id, source, avant } : la copie qu'on glisse, et l'état des murs avant
function copierPourGlisser(id) {
  const el = trouver(id);
  if (!el || OUV.has(el.type) || estHeberge(el)) return null;    // fenêtres, portes, appareils encastrés : bouton Dupliquer
  implanter();
  const avant = depassements();
  const copie = { ...JSON.parse(JSON.stringify(el)), id: nouvelId(), repere: prochainRepere(el.type), ecart: 0 };
  etat.caissons.splice(etat.caissons.indexOf(el) + 1, 0, copie);
  copieEnCours = { id: copie.id, source: el.id, avant };
  selection = copie.id;
  implanter(); rendreListe(); rendreEdition();
  return copie.id;
}
// Fin du glisser d'une copie : refusée si elle fait déborder un mur ; ses appareils encastrés suivent
function finirCopie() {
  if (!copieEnCours) return true;
  const { id, source, avant } = copieEnCours;
  copieEnCours = null;
  const c = trouver(id), src = trouver(source);
  if (!c) return true;
  implanter();
  if (pire(depassements(), avant)) {
    etat.caissons = etat.caissons.filter((x) => x !== c);
    selection = source;
    afficherMessage(`Pas de place pour la copie de ${src?.repere || ''} à cet endroit : copie annulée.`, 'err');
    return false;
  }
  for (const a of etat.caissons.filter((x) => x.hote === source)) {   // four, plaque… copiés avec leur caisson
    etat.caissons.push({ ...a, id: nouvelId(), repere: prochainRepere(a.type), hote: c.id });
  }
  afficherMessage(`${c.repere} : copie de ${src?.repere || ''}. Ctrl+Z pour annuler.`, 'ok');
  return true;
}

function traiterGlisser(e) {
  if (!glisser?.id) return;
  if (!glisser.actif) {
    if (Math.hypot(e.clientX - glisser.x0, e.clientY - glisser.y0) < 6) return;
    glisser.actif = true;
    if (glisser.copier) {                       // Ctrl : on emmène une copie, l'original reste en place
      const nid = copierPourGlisser(glisser.id);
      if (nid) { glisser.id = nid; glisser.decal = glisser.decal || null; }
    }
    document.querySelector('.scene')?.classList.add('glisse');
    document.querySelector('.scene')?.classList.toggle('glisse-copie', !!copieEnCours);
    if (selection !== glisser.id) { selection = glisser.id; rendreListe(); rendreEdition(); }   // cotes visibles pendant le glisser
  }
  const el = trouver(glisser.id);
  if (!el) return;
  if (estHeberge(el)) {                     // appareil encastré : on le glisse d'un caisson à un autre
    const h = trouver(viser(e)?.object.userData.id);
    if (h && h.id !== el.hote && hoteValide(el, h)) {
      el.hote = h.id; el.mur = h.mur;
      if (el.modele_auto !== false) adapterModele(el, h);
      if (placeAppareil(el) === 'dedans') el.niche_y = nicheParDefaut(el, h);
      implanter(); rendreListe(); reconstruire3D(); rendreCalcul();
      afficherMessage(`${el.repere} ${placeAppareil(el) === 'dedans' ? 'encastré dans' : 'posé sur'} ${h.repere}.`, 'ok');
    }
    return;
  }
  const sol = pointSol(e);
  // Pose libre sur le sol, n'importe où dans la pièce (R pour tourner) : avec Maj, ou tout seul quand on
  // emmène le caisson loin des murs (au milieu de la cuisine) ; ramené près d'un mur, il s'y recolle
  const prochain = sol && !OUV.has(el.type) ? murProcheDuSol(sol, el) : null;
  if (!OUV.has(el.type) && sol && (e.shiftKey || auSol(el, prochain ? prochain.p : Infinity))) {
    let change = detacher(el);
    if (change && !e.shiftKey && !glisser.prevenuSol) {
      glisser.prevenuSol = true;
      afficherMessage(`${el.repere} posé librement au sol : place-le où tu veux. Ramène-le près d'un mur pour l'y recoller ; clic droit pour le tourner.`, 'ok');
    }
    glisser.refusCible = null;
    if (!glisser.decal && change) glisser.decal = [0, 0];
    const [dx, dz] = glisser.decal || [0, 0];
    change = poserLibre(el, sol.x - dx, sol.z - dz) || change;
    if (change) { implanter(); rendreListe(); reconstruire3D(); rendreCalcul(); }
    return;
  }
  glisser.decal = null;
  // sinon : on glisse sur le sol et le caisson se range contre le mur le plus proche (ou le mur visé)
  const cible = OUV.has(el.type) ? cibleOuverture(e, el) : ((sol && !RANG_HAUT.has(el.type) && murProcheDuSol(sol, el)) || pointSurMur(e));
  if (!cible) return;
  const memeMur = cible.mur === (estLibre(el) ? null : murDe(el));
  const centre = cible.le_long - (memeMur ? glisser.prise || 0 : 0);
  if (!memeMur) glisser.prise = 0;
  if (OUV.has(el.type)) {                   // fenêtre, porte, poteau : restent dans la longueur du mur
    const L = geomMur(cible.mur).L, w = +el.largeur || 0;
    if (w > L) {
      if (glisser.tropLarge !== cible.mur) { glisser.tropLarge = cible.mur; afficherMessage(`${el.repere} (${fmt(w)} mm) est plus large que le ${nomMurMin(cible.mur)} (${fmt(L)} mm).`, 'err'); }
      return;
    }
    if (glisserVers(el, cible.mur, Math.min(Math.max(centre, w / 2), L - w / 2))) { implanter(); rendreListe(); reconstruire3D(); rendreCalcul(); rendreEdition(); }
    return;
  }
  if (glisserProtege(el, cible.mur, centre, glisser)) { implanter(); rendreListe(); reconstruire3D(); rendreCalcul(); }
}

// Glisser un caisson contre un mur sans jamais dépasser le mur (3D et Plan 2D).
// S'il ne tient pas à l'endroit visé sur son mur, il va le plus loin possible vers la souris ;
// sur un autre mur trop plein, il reste où il est et « memoire.refusCible » retient le mur visé.
function glisserProtege(el, mur, centre, memoire) {
  const memeMur = !estLibre(el) && mur === murDe(el);
  let essai = essayerSansDepasser(() => glisserVers(el, mur, centre));
  if (essai.refuse && memeMur) {
    const pl = implant.places[el.id];
    let bon = pl ? pl.x + pl.w / 2 : centre, mauvais = centre;
    for (let k = 0; k < 10 && Math.abs(mauvais - bon) > 5; k++) {      // recherche par moitiés de la position permise
      const milieu = (bon + mauvais) / 2;
      if (essayerSansDepasser(() => glisserVers(el, mur, milieu)).refuse) mauvais = milieu; else bon = milieu;
    }
    memoire.refusCible = null;
    return true;
  }
  if (essai.refuse) {
    memoire.refusCible = { mur, centre };
    if (!memoire.prevenu) {
      memoire.prevenu = true;
      afficherMessage(`Pas assez de place sur ${nomMurMin(mur)} (reste ${fmt(placeLibre(mur))} mm pour ${fmt(+el.largeur || 0)} mm). `
        + 'Lâche-le ici pour choisir une largeur qui tient.', 'err');
    }
    return false;
  }
  memoire.refusCible = null;
  return !!essai.res;
}
// Fin d'un glisser lâché sur un mur trop plein : on propose une largeur qui tient
function proposerLargeurApresGlisser(el, memoire, suite) {
  const { mur, centre } = memoire.refusCible, origine = +el.largeur || 0;
  const aller = (w) => { el.largeur = w; glisserVers(el, mur, centre); };
  const max = largeurMaxPossible(aller, origine);
  el.largeur = origine;
  demanderLargeur(el, mur, max).then((w) => {
    if (w != null && !essayerSansDepasser(() => aller(w)).refuse) {
      afficherMessage(`${el.repere} va sur ${nomMurMin(mur)} avec ${fmt(w)} mm de large.`, 'ok');
    }
    suite();
  });
}

window.addEventListener('pointerup', (e) => {
  if (imageGlisser) { cancelAnimationFrame(imageGlisser); imageGlisser = 0; if (evGlisser && glisser?.actif) traiterGlisser(evGlisser); }
  evGlisser = null;
  const g = glisser;
  glisser = null;
  controles.enabled = true;
  document.querySelector('.scene')?.classList.remove('glisse', 'glisse-copie');
  if (!g) return;
  if (g.actif) {
    selection = g.id;
    if (!finirCopie()) { rendreEdition(); miseAJour(); return; }
    const el = trouver(g.id);
    if (g.refusCible && el && !OUV.has(el.type)) {     // lâché sur un mur trop plein : nouvelle largeur ?
      proposerLargeurApresGlisser(el, g, () => { rendreEdition(); miseAJour(); });
      return;
    }
    rendreEdition();
    miseAJour();
    return;
  }
  if (e.target !== rendu.domElement) return;
  if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 4) return;   // rotation de la vue
  if (!g.id) { const m = viserMur(e); if (m) { selectionnerMur(m); return; } }
  selectionner(g.id);
});

rendu.domElement.addEventListener('dblclick', (e) => {
  const touche = viser(e);
  const el = touche && trouver(touche.object.userData.id);
  if (el && !OUV.has(el.type) && !EQUIP.has(el.type)) basculerOuverture(el.id, touche.object.userData.facade || null);
});

// ---------------------------------------------------------------- panneaux
function descriptionCaisson(c) {
  if (c.type === 'poteau') return `${fmt(c.largeur)} mm de large · saillie ${fmt(c.saillie)} mm`;
  if (c.type === 'poutre') return `${fmt(c.largeur)} mm de long · ${fmt(c.hauteur)} mm de haut · saillie ${fmt(c.saillie)} mm` + (obstacleLibreV(c) ? ` · bas à ${fmt(c.bas)} mm` : '');
  if (c.type === 'coffrage') return `${fmt(c.largeur)} mm de long · ${fmt(c.hauteur)} mm de haut · saillie ${fmt(c.saillie)} mm`;
  if (OUV.has(c.type)) return `${fmt(c.largeur)} × ${fmt(c.hauteur)} mm · ${NOMS_OUVERTURE[c.ouverture] || ''}`;
  if (EQUIP.has(c.type)) {
    const m = options?.equipements?.[c.type]?.modeles?.[c.modele];
    return `${fmt(c.largeur)} × ${fmt(c.hauteur)} mm · ${m ? m.nom.split(' · ')[0].toLowerCase() : 'équipement'}`;
  }
  const perso = c.couleur_facade && c.couleur_facade !== etat.couleur_facade ? ` · ${teintes()[c.couleur_facade]?.nom?.toLowerCase() || ''}` : '';
  return descriptionBase(c) + perso;
}
function descriptionBase(c) {
  if (ANGLE_L.has(c.type)) return `${fmt(c.largeur)} + ${fmt(+c.largeur2 || +c.largeur)} mm · en L, 2 portes pliantes`;
  if (AVEUGLE.has(c.type)) return `${fmt(c.largeur)} mm · coin aveugle, porte ${fmt(c.largeur_porte)} mm`;
  if (c.type === 'bas' && c.evier && c.evier !== 'aucun') return `${fmt(c.largeur)} mm · évier ${NOMS_EVIER[c.evier]}`;
  if (c.type === 'tiroirs') {
    const sys = c.type_tiroir === 'laterale' ? 'latérales' : `${NOMS_MARQUE[c.marque] || c.marque}`;
    return `${fmt(c.largeur)} mm · ${c.tiroirs} tiroir${c.tiroirs > 1 ? 's' : ''} ${sys}`;
  }
  if (c.type === 'haut' && c.ouverture === 'relevante') {
    return `${fmt(c.largeur)} mm · relevante ${NOMS_RELEVANT[c.systeme] || ''}`;
  }
  return `${fmt(c.largeur)} mm · ${c.portes} porte${c.portes > 1 ? 's' : ''}`;
}

function rendreListe() {
  const ul = $('liste-caissons');
  ul.innerHTML = '';
  const plusieurs = mursActifs().length > 1;
  for (const mur of mursActifs()) {
  const m = implant.murs[mur];
  const tete = document.createElement('li');
  tete.className = 'entete-mur';
  const nomMur = mur === 'I' ? 'Îlot' : `Mur ${mur}`;
  tete.textContent = m ? `▾ ${nomMur} · ${fmt(m.fin)} / ${fmt(m.longueur)} mm · reste ${fmt(m.longueur - m.fin)} mm` : `▾ ${nomMur}`;
  ul.appendChild(tete);
  for (const c of tousElements().filter((x) => !estLibre(x) && murDe(x) === mur)) {
    const li = document.createElement('li');
    if (c.id === selection) li.classList.add('sel');
    const niveau = niveauCaisson(c.repere);
    li.innerHTML = `<span class="rep"></span><span><span class="type"></span><br><span class="desc"></span></span>
      <span style="display:flex;align-items:center;gap:6px"><span class="mur"></span><span class="etat ${niveau === 'ERREUR' ? 'err' : niveau ? 'avert' : 'ok'}"></span></span>`;
    li.querySelector('.rep').textContent = c.repere || '?';
    li.querySelector('.type').textContent = NOMS_TYPES[c.type];
    li.querySelector('.desc').textContent = descriptionCaisson(c);
    li.querySelector('.mur').textContent = plusieurs ? (murDe(c) === 'I' ? 'îlot' : `mur ${murDe(c)}`) : '';
    li.addEventListener('click', () => selectionner(c.id));
    ul.appendChild(li);
  }
  }
  const libres = etat.caissons.filter(estLibre);
  if (libres.length) {                   // caissons posés librement au sol
    const tete = document.createElement('li');
    tete.className = 'entete-mur';
    tete.textContent = `▾ Posés librement au sol · ${libres.length}`;
    ul.appendChild(tete);
    for (const c of libres) {
      const li = document.createElement('li');
      if (c.id === selection) li.classList.add('sel');
      const niveau = niveauCaisson(c.repere);
      li.innerHTML = `<span class="rep"></span><span><span class="type"></span><br><span class="desc"></span></span>
        <span style="display:flex;align-items:center;gap:6px"><span class="mur"></span><span class="etat ${niveau === 'ERREUR' ? 'err' : niveau ? 'avert' : 'ok'}"></span></span>`;
      li.querySelector('.rep').textContent = c.repere || '?';
      li.querySelector('.type').textContent = NOMS_TYPES[c.type];
      li.querySelector('.desc').textContent = descriptionCaisson(c);
      li.querySelector('.mur').textContent = `libre ${ROT(c.libre.rot)}°`;
      li.addEventListener('click', () => selectionner(c.id));
      ul.appendChild(li);
    }
  }
  const occ = $('occupation');
  occ.innerHTML = '';
  for (const [mur, m] of Object.entries(implant.murs)) {
    if (!etat.caissons.length) break;
    const reste = m.longueur - m.fin;
    if (reste >= 0) continue;   // l'arbre affiche déjà l'occupation ; ici seulement les dépassements
    const ligne = document.createElement('div');
    ligne.innerHTML = `${mur === 'I' ? 'Îlot' : `Mur ${mur}`} : <b>${fmt(m.fin)}</b> / ${fmt(m.longueur)} mm · `;
    const s = document.createElement('span');
    s.textContent = reste >= 0 ? `reste ${fmt(reste)} mm` : `dépasse de ${fmt(-reste)} mm`;
    if (reste < 0) s.className = 'trop';
    ligne.appendChild(s);
    occ.appendChild(ligne);
  }
}

function champ(label, cle, type = 'number', attrs = {}) {
  return { label, cle, type, attrs };
}

function champsPour(c) {
  if (OUV.has(c.type)) {
    if (OBST.has(c.type)) {                  // poteau, poutre, coffrage : dépasse de « saillie » dans la pièce
      const f = [champ('Repère', 'repere', 'text')];
      if (mursOuv().length > 1) f.push({ label: 'Mur', cle: 'mur', type: 'select', choix: mursOuv().map((m) => [m, nomMurLong(m)]) });
      f.push(champ('Position depuis le coin (mm)', 'position', 'number', { step: 10, min: 0 }));
      f.push(champ(c.type === 'poteau' ? 'Largeur (mm)' : 'Longueur le long du mur (mm)', 'largeur', 'number', { step: 10, min: 20 }));
      f.push(champ('Saillie : dépasse du mur de (mm)', 'saillie', 'number', { step: 10, min: 0 }));
      f.push(champ(c.type === 'poutre' ? 'Hauteur de la poutre (retombée) (mm)' : 'Hauteur (mm)', 'hauteur', 'number', { step: 10, min: 20 }));
      f.push({ label: 'Placement en hauteur', cle: 'libre_v', type: 'select', structure: true,
               choix: [['', c.type === 'poutre' ? 'Collée au plafond' : c.type === 'coffrage' ? 'Posé au sol' : 'Du sol (bas à 0)'],
                       ['1', 'À une hauteur précise']] });
      if (obstacleLibreV(c)) f.push(champ('Bas depuis le sol (mm)', 'bas', 'number', { step: 10, min: 0, title: 'Hauteur du bas de l\'obstacle, mesurée depuis le sol fini' }));
      const n = etat.caissons.filter((x) => obstaclesCaisson(x).some((o) => o.nom.endsWith(` ${c.repere}`))).map((x) => x.repere);
      f.push({ info: (n.length ? `Caissons entaillés à sa forme : ${n.join(', ')}. ` : 'Aucun caisson devant pour l\'instant. ')
        + 'Un caisson posé devant reçoit des encoches automatiques (côtés, dessous, dessus, tablettes, fond) : formes et cotes dans la liste de coupe et les plans de coupe. « Décollé du mur » le fait passer devant sans encoche.' });
      return f;
    }
    const f = [champ('Repère', 'repere', 'text'),
      { label: 'Type', cle: 'type', type: 'select', structure: true, choix: [['fenetre', 'Fenêtre'], ['porte', 'Porte']] },
      { label: 'Ouverture', cle: 'ouverture', type: 'select', choix: [['francaise', 'À la française'], ['coulissante', 'Coulissante']] }];
    if (mursOuv().length > 1) f.push({ label: 'Mur', cle: 'mur', type: 'select', choix: mursOuv().map((m) => [m, nomMurLong(m)]) });
    f.push(champ('Position depuis le coin (mm)', 'position', 'number', { step: 10, min: 0 }));
    f.push(champ('Largeur (mm)', 'largeur', 'number', { step: 10, min: 300 }));
    f.push(champ('Hauteur (mm)', 'hauteur', 'number', { step: 10, min: 300 }));
    if (c.type === 'fenetre') f.push(champ('Allège : hauteur du bas (mm)', 'allege', 'number', { step: 10, min: 0 }));
    return f;
  }
  if (EQUIP.has(c.type)) {
    const modeles = options.equipements[c.type]?.modeles || {};
    const f = [champ('Repère', 'repere', 'text')];
    if (Object.keys(modeles).length) {
      if (!modeles[c.modele]) c.modele = Object.keys(modeles)[0];
      f.push({ label: 'Modèle', cle: 'modele', type: 'select', structure: true, plein: true,
               choix: Object.entries(modeles).map(([k, m]) => [k, m.nom]) });
      f.push({ info: 'Changer de modèle remet ses dimensions courantes ; ajuste-les ensuite selon la fiche de l\'appareil.' });
    }
    if (c.type === 'lave_vaisselle' && c.modele === 'integre') f.push({ teinte: true });
    f.push(champ('Largeur (mm)', 'largeur', 'number', { step: 1, min: 100 }),
               champ('Hauteur (mm)', 'hauteur', 'number', { step: 1 }), champ('Profondeur (mm)', 'profondeur', 'number', { step: 1 }));
    if (APP_HEBERGE.has(c.type)) {             // encastré dans / posé sur un caisson
      const mode = placeAppareil(c);
      const hotes = etat.caissons.filter((h) => hoteValide(c, h));
      f.push({ label: mode === 'dedans' ? 'Encastré dans' : 'Posé sur', cle: 'hote', type: 'select', structure: true, plein: true,
               choix: hotes.length ? hotes.map((h) => [h.id, `${h.repere} · ${NOMS_TYPES[h.type]} ${fmt(h.largeur)} mm`]) : [['', 'aucun caisson possible']] });
      if (mode === 'dedans') {
        const n = nicheAppareil(c), h = trouver(c.hote);
        f.push(champ('Bas de la niche (mm depuis le bas du caisson)', 'niche_y', 'number', { step: 10, min: 0 }));
        f.push({ info: `Niche ${fmt(n.l)} × ${fmt(n.h)} mm${h ? ` dans ${h.repere} (bas de la niche à ${fmt((+c.niche_y || 0) + caisseVerticale(h)[0])} mm du sol)` : ''}. Le caisson reçoit ses tablettes fixes et ses façades autour de la niche (liste de coupe).` });
      } else {
        f.push(champ('Décalage depuis le milieu du caisson (mm)', 'decalage', 'number', { step: 10 }));
      }
      return f;
    }
    const murs = c.type === 'hotte' ? mursPiece() : mursActifs();
    f.push({ label: 'Mur', cle: 'mur', type: 'select', structure: true, choix: [...murs.map((m) => [m, nomMurLong(m)]), ['libre', 'Posé librement au sol']] });
    if (c.type === 'hotte') {
      const dessous = hautDesHauts() - (+c.hauteur || 0) - ((+etat.h_pieds || 0) + (options?.types_caisson?.bas?.hauteur ?? 720) + epComptoir());
      f.push({ info: `Dessous de la hotte à ${fmt(dessous)} mm du plan de travail (650 à 750 conseillés). Change la hauteur pour l'ajuster.` });
    }
    return f;
  }
  const f = [champ('Repère', 'repere', 'text'), champ('Largeur (mm)', 'largeur', 'number', { step: 1, min: 100 }),
             champ('Hauteur (mm)', 'hauteur', 'number', { step: 1 }), champ('Profondeur (mm)', 'profondeur', 'number', { step: 1 })];
  {
    const murs = RANG_HAUT.has(c.type) ? mursPiece() : mursActifs();  // pas de haut ni de hotte sur l'îlot
    f.push({ label: 'Mur', cle: 'mur', type: 'select', structure: true, choix: [...murs.map((m) => [m, nomMurLong(m)]), ['libre', 'Posé librement au sol']] });
    if (!estLibre(c)) f.push(champ('Décollé du mur (mm)', 'recul', 'number', { step: 5, min: 0, title: 'Espace entre le mur et le dos du caisson (devant un poteau, une conduite…)' }));
  }
  if (estCoin(c)) {                       // caisson d'angle : en L ou coin aveugle
    if (!c.coin) c.coin = implant.places[c.id]?.coin || 'debut';
    if (ANGLE_L.has(c.type)) {
      f.splice(1, 1, champ('Aile le long du mur (mm)', 'largeur', 'number', { step: 1, min: 300, title: 'Mesurée au mur, depuis le coin' }),
               champ('Aile le long du mur voisin (mm)', 'largeur2', 'number', { step: 1, min: 300, title: 'Mesurée au mur voisin, depuis le coin' }));
    } else {
      f.push(champ('Largeur de la porte (mm)', 'largeur_porte', 'number', { step: 1, min: 150, max: 600 }),
             champ('Fileur (mm)', 'fileur', 'number', { step: 1, min: 0, max: 200, title: 'Bande de façade fixe entre le coin et la porte : la porte et la poignée passent devant les caissons voisins' }));
    }
    if (!estLibre(c)) {
      f.push({ label: 'Coin', cle: 'coin', type: 'select', structure: true, plein: true,
               choix: [['debut', 'Au début du mur (coin avec le mur précédent)'], ['fin', 'À la fin du mur (coin avec le mur suivant)']] });
    }
    f.push(champ('Tablettes', 'tablettes', 'number', { step: 1, min: 0, max: 8 }));
    const geo = resultat?.geometrie?.[c.repere];
    if (ANGLE_L.has(c.type)) {
      f.push({ info: `En L : deux portes pliantes${geo?.angle ? ` (${fmt(geo.angle.porte)} et ${fmt(geo.angle.porte_coin)} mm)` : ''}. Le mur voisin commence après l'aile de ${fmt(+c.largeur2 || +c.largeur)} mm. Dessous, dessus et tablettes découpés en L dans la liste de coupe.` });
    } else {
      const cache = (+c.largeur || 0) - (+c.largeur_porte || 0) - (+c.fileur || 0);
      f.push({ info: `Coin aveugle : ${fmt(cache)} mm cachés derrière les caissons du mur voisin, puis le fileur et la porte. La partie cachée doit être au moins aussi large que la profondeur des caissons voisins.` });
    }
    f.push({ teinte: true });
    return f;
  }
  if (c.type === 'tiroirs') {
    f.push(champ('Nombre de tiroirs', 'tiroirs', 'number', { step: 1, min: 1, max: 8 }));
    f.push({ label: 'Type de tiroir', cle: 'type_tiroir', type: 'select', structure: true,
             choix: options.types_tiroir.map((t) => [t, NOMS_TIROIR[t] || t]) });
    if (c.type_tiroir !== 'laterale') {
      const marques = Object.keys(options.systemes_tiroir[c.type_tiroir] || {});
      f.push({ label: 'Marque', cle: 'marque', type: 'select', structure: true,
               choix: marques.map((m) => [m, options.systemes_tiroir[c.type_tiroir][m].nom]) });
    }
    if (c.type_tiroir === 'metal') {
      const hauteurs = options.systemes_tiroir.metal[c.marque]?.hauteurs || [];
      if (hauteurs.length) f.push({ label: 'Hauteur', cle: 'hauteur_metal', type: 'select', choix: hauteurs.map((h) => [h, h]) });
      else f.push(champ('Hauteur (modèle)', 'hauteur_metal', 'text'));
    } else {
      f.push({ label: 'Assemblage', cle: 'assemblage_tiroir', type: 'select', plein: true,
               choix: options.assemblages_tiroir.map((a) => [a.code, a.nom]) });
    }
  } else {
    if (c.type === 'haut') {
      f.push({ label: 'Ouverture', cle: 'ouverture', type: 'select', structure: true,
               choix: [['battante', 'Battante (portes)'], ['relevante', 'Relevante (basculante)']] });
      if (c.ouverture === 'relevante') {
        f.push({ label: 'Système', cle: 'systeme', type: 'select', structure: true, plein: true,
                 choix: Object.entries(options.systemes_relevants || {}) });
      }
    }
    if (!(c.type === 'haut' && c.ouverture === 'relevante')) f.push(champ('Portes', 'portes', 'number', { step: 1, min: 0, max: 6 }));
    f.push(champ('Tablettes', 'tablettes', 'number', { step: 1, min: 0, max: 12 }));
    if (c.type === 'bas') {
      f.push({ label: 'Évier', cle: 'evier', type: 'select', structure: true, choix: Object.entries(NOMS_EVIER) });
      if (c.evier && c.evier !== 'aucun') {
        f.push({ label: 'Égouttoir', cle: 'egouttoir', type: 'select', choix: [['aucun', 'Aucun'], ['gauche', 'À gauche'], ['droite', 'À droite']] });
        f.push({ label: 'Mitigeur', cle: 'mitigeur', type: 'select', choix: [['oui', 'Oui'], ['non', 'Non']] });
      }
    }
  }
  f.push({ teinte: true });             // couleur des façades de ce caisson
  return f;
}

// ---------------------------------------------------------------- choix des couleurs de façade
function pastille(code) {
  const t = teintes()[code] || {};
  const p = document.createElement('span');
  p.className = 'pastille';
  if (t.bois) p.style.backgroundImage = `url(${toileBois(code).toDataURL()})`;
  else p.style.background = t.hex || '#eee';
  if (t.lustre) p.classList.add('lustre');
  return p;
}
// Bouton « pastille + nom ▾ ». Vide + ensemble = « Comme l'ensemble ».
function boutonTeinte(code, ensemble) {
  const bt = document.createElement('button');
  bt.type = 'button'; bt.className = 'choix-teinte';
  const reel = code || teinteDe(null);
  const nom = code ? teintes()[code]?.nom : (ensemble ? `Comme l'ensemble · ${teintes()[reel]?.nom || ''}` : teintes()[reel]?.nom);
  const n = document.createElement('span'); n.className = 'nom'; n.textContent = nom || '';
  const f = document.createElement('span'); f.className = 'fleche'; f.textContent = '▾';
  bt.append(pastille(reel), n, f);
  bt.title = 'Choisir la couleur des façades';
  return bt;
}
function fermerTeintes() { $('menu-teintes')?.classList.add('cache'); }
function ouvrirTeintes(ancre, actuel, ensemble, choisir) {
  let menu = $('menu-teintes');
  if (!menu) {
    menu = document.createElement('div');
    menu.id = 'menu-teintes'; menu.className = 'menu-teintes cache'; menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'Couleurs de façade');
    document.body.appendChild(menu);
    document.addEventListener('mousedown', (e) => { if (!menu.contains(e.target) && !e.target.closest('.choix-teinte')) fermerTeintes(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermerTeintes(); });
  }
  if (!menu.classList.contains('cache') && menu.dataset.ancre === ancre.id) { fermerTeintes(); return; }
  menu.dataset.ancre = ancre.id || '';
  menu.innerHTML = '';
  const choix = (code) => { fermerTeintes(); choisir(code); };
  if (ensemble) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'teinte-ensemble' + (actuel ? '' : ' actif');
    b.append(pastille(etat.couleur_facade), `Comme l'ensemble (${teintes()[etat.couleur_facade]?.nom || ''})`);
    b.addEventListener('click', () => choix(''));
    menu.appendChild(b);
  }
  const groupes = {};
  for (const [k, t] of Object.entries(teintes())) (groupes[t.groupe] = groupes[t.groupe] || []).push([k, t]);
  for (const [g, liste] of Object.entries(groupes)) {
    const h = document.createElement('p'); h.className = 'teinte-groupe'; h.textContent = g;
    const grille = document.createElement('div'); grille.className = 'teinte-grille';
    for (const [k, t] of liste) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.teinte = k; b.title = t.nom;
      if (k === actuel) b.classList.add('actif');
      const n = document.createElement('small'); n.textContent = t.nom;
      b.append(pastille(k), n);
      b.addEventListener('click', () => choix(k));
      grille.appendChild(b);
    }
    menu.append(h, grille);
  }
  if (!ensemble) {
    const perso = etat.caissons.filter((c) => c.couleur_facade);
    if (perso.length) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'teinte-raz';
      b.textContent = `Remettre les ${perso.length} caisson${perso.length > 1 ? 's' : ''} de couleur différente comme l'ensemble`;
      b.addEventListener('click', () => {
        perso.forEach((c) => delete c.couleur_facade);
        fermerTeintes(); rendreEdition(); miseAJour(); rendreTeinteEnsemble();
      });
      menu.appendChild(b);
    }
  }
  const p = document.createElement('p'); p.className = 'menu-astuce';
  p.textContent = 'Effet bois : le fil est respecté sur les plans de coupe (pièces non tournées). Chaque couleur a ses propres panneaux.';
  menu.appendChild(p);
  menu.classList.remove('cache');
  const r = ancre.getBoundingClientRect();
  const larg = menu.offsetWidth, haut = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - larg - 8))}px`;
  menu.style.top = `${r.bottom + 4 + haut > innerHeight ? Math.max(8, r.top - haut - 4) : r.bottom + 4}px`;
}
// Couleur de l'ensemble (panneau Pièce)
function rendreTeinteEnsemble() {
  const zone = $('teinte-ensemble');
  if (!zone || !options) return;
  if (!teintes()[etat.couleur_facade]) etat.couleur_facade = options.teinte_defaut || 'blanc_mat';
  zone.innerHTML = '';
  const bt = boutonTeinte(etat.couleur_facade, false);
  bt.id = 'b-teinte';
  bt.addEventListener('click', () => ouvrirTeintes(bt, etat.couleur_facade, false, (code) => {
    etat.couleur_facade = code; rendreTeinteEnsemble(); rendreEdition(); miseAJour();
  }));
  const n = etat.caissons.filter((c) => c.couleur_facade && c.couleur_facade !== etat.couleur_facade).length;
  zone.appendChild(bt);
  if (n) {
    const s = document.createElement('small'); s.className = 'teinte-note';
    s.textContent = `${n} caisson${n > 1 ? 's' : ''} dans une autre couleur`;
    zone.appendChild(s);
  }
}

// ---------------------------------------------------------------- bibliothèque du bas (maquette)
// Meubles, façades, poignées et matériaux en vignettes : un clic ajoute ou applique.
const SVG_POIGNEE = {
  barre_inox: '<path d="M10 14h28v20H10z"/><path d="M16 24h16" stroke-width="3.5"/>',
  barre_noire: '<path d="M10 14h28v20H10z"/><path d="M16 24h16" stroke-width="3.5" stroke="#111"/>',
  bouton: '<path d="M10 14h28v20H10z"/><circle cx="24" cy="24" r="3"/>',
  sans: '<path d="M10 14h28v20H10z"/><path d="M10 18h28"/>',
};
const vignettesPlan = {};
function vignettePlan(type, code) {
  const cle = `${type}|${code}`;
  return (vignettesPlan[cle] ||= toilePlan(type, code).toDataURL('image/jpeg', 0.7));
}
function carteBiblio({ titre, detail = '', image = '', couleur = '', svg = '', actif = false, aide = '', action }) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'bib-carte' + (actif ? ' actif' : '');
  b.title = aide || `${titre}${detail ? ` · ${detail}` : ''}`;
  const v = document.createElement('span'); v.className = 'vignette';
  if (image) v.style.backgroundImage = `url('${image}')`;
  else if (couleur) v.style.background = couleur;
  if (svg) v.innerHTML = svg.startsWith('<svg') ? svg : `<svg viewBox="0 0 48 48">${svg}</svg>`;
  const t = document.createElement('span'); t.textContent = titre;
  b.append(v, t);
  if (detail) { const d = document.createElement('small'); d.textContent = detail; b.append(d); }
  b.addEventListener('click', action);
  return b;
}
function groupeBiblio(titre, cartes, note = '') {
  const g = document.createElement('div'); g.className = 'bib-groupe';
  const h = document.createElement('h3'); h.textContent = titre;
  const l = document.createElement('div'); l.className = 'bib-cartes';
  l.append(...cartes);
  if (note) { const n = document.createElement('span'); n.className = 'bib-note'; n.textContent = note; l.append(n); }
  g.append(h, l);
  return g;
}
function rangeeBiblio(id, groupes) {
  const zone = $(id);
  if (!zone) return;
  const r = document.createElement('div'); r.className = 'bib-rangee';
  r.append(...groupes);
  zone.replaceChildren(r);
}
function caissonChoisi() {
  const c = trouver(selection);
  return c && etat.caissons.includes(c) && MODELISABLES.includes(c.type) ? c : null;
}
function rendreBiblioMeubles() {
  const groupes = [];
  const coins = (src) => ANGLE_L.has(src.dataset.ajout) || AVEUGLE.has(src.dataset.ajout);
  for (const [menu, titre, filtre] of [['menu-caissons', 'Caissons', (x) => !coins(x)], ['menu-caissons', 'Angles', coins],
    ['menu-electro', 'Équipements'], ['menu-ouvertures', 'Murs et obstacles']]) {
    const cartes = [...$(menu).querySelectorAll(':scope > button[data-ajout]')].filter(filtre || (() => true)).map((src) => carteBiblio({
      titre: src.querySelector('b')?.textContent || src.textContent.trim(),
      detail: src.querySelector('small')?.textContent || '',
      svg: src.querySelector('svg')?.outerHTML || '',
      action: () => ajouter(src.dataset.ajout),
    }));
    if (titre === 'Caissons') {
      cartes.push(carteBiblio({ titre: 'Mes modèles', detail: 'standard et personnalisés',
        svg: $('b-bibliotheque').querySelector('svg')?.outerHTML || '', action: () => $('b-bibliotheque').click() }));
    }
    groupes.push(groupeBiblio(titre, cartes));
  }
  rangeeBiblio('o-meubles', groupes);
}
function rendreBiblioFacades() {
  const c = caissonChoisi();
  const actuel = c ? (c.couleur_facade || etat.couleur_facade) : etat.couleur_facade;
  const cartes = Object.entries(teintes()).map(([code, t]) => {
    return carteBiblio({
      titre: t.nom, image: t.bois ? toileBois(code).toDataURL() : '', couleur: t.bois ? '' : (t.hex || '#eee'), actif: code === actuel,
      action: () => {
        if (c) { if (code === etat.couleur_facade) delete c.couleur_facade; else c.couleur_facade = code; }
        else etat.couleur_facade = code;
        rendreTeinteEnsemble(); rendreEdition(); miseAJour();
        afficherMessage(c ? `Façades de ${c.repere} : ${t.nom}.` : `Façades de tout l'ensemble : ${t.nom}.`, 'ok');
      },
    });
  });
  const note = c ? `S'applique au caisson ${c.repere} seulement. Clique dans le vide de la 3D pour changer tout l'ensemble.`
    : 'S\'applique à tout l\'ensemble. Sélectionne un caisson pour lui donner une autre couleur.';
  rangeeBiblio('o-facades', [groupeBiblio(c ? `Façades · caisson ${c.repere}` : 'Façades · tout l\'ensemble', cartes, note)]);
}
function rendreBiblioPoignees() {
  const cartes = Object.entries(POIGNEES).map(([k, p]) => carteBiblio({
    titre: p.nom, svg: SVG_POIGNEE[k] || SVG_POIGNEE.barre_inox, actif: etat.poignee === k,
    action: () => { etat.poignee = k; $('amb-poignee').value = k; miseAJour(); rendreBiblioPoignees(); afficherMessage(`Poignées : ${p.nom.toLowerCase()}.`, 'ok'); },
  }));
  rangeeBiblio('o-poignees', [groupeBiblio('Poignées · tout l\'ensemble', cartes)]);
}
function rendreBiblioMateriaux() {
  const groupes = [];
  for (const [type, v] of Object.entries(options?.plans_travail || {})) {
    groupes.push(groupeBiblio(`Plan de travail · ${v.nom}`, Object.entries(v.couleurs).map(([code, col]) => carteBiblio({
      titre: col[0], image: vignettePlan(type, code), actif: etat.plan_travail === type && etat.couleur_plan === code,
      aide: `Plan de travail ${v.nom.toLowerCase()} — ${col[0]}`,
      action: () => {
        etat.plan_travail = type; etat.couleur_plan = code;
        remplirPlanTravail(); $('h-hauts').value = hautDesHauts(); miseAJour(); rendreBiblioMateriaux();
        afficherMessage(`Plan de travail : ${v.nom.toLowerCase()} ${epComptoir()} mm, ${col[0]}.`, 'ok');
      },
    }))));
  }
  groupes.push(groupeBiblio('Revêtement de sol', Object.entries(SOLS).map(([k, d]) => carteBiblio({
    titre: d.nom, detail: TYPES_SOL[d.type] || '', image: imageSol(k), actif: etat.sol === k,
    action: () => {
      etat.sol = k; if (!d.formats?.some(([, f]) => f === +etat.sol_format)) etat.sol_format = 1;
      remplirSol(); miseAJour(); rendreBiblioMateriaux();
    },
  }))));
  groupes.push(groupeBiblio('Peinture des murs', Object.entries(PEINTURES).map(([k, [n, hex]]) => carteBiblio({
    titre: n, couleur: hex, actif: etat.couleur_murs === k,
    action: () => { etat.couleur_murs = k; $('amb-murs').value = k; miseAJour(); rendreBiblioMateriaux(); },
  }))));
  rangeeBiblio('o-materiaux', groupes);
}
// redessine seulement l'onglet visible de la bibliothèque
function rendreBibliotheque() {
  if (!options) return;
  const visible = document.querySelector('.onglet-biblio:not(.cache)')?.id;
  if (visible === 'o-meubles') rendreBiblioMeubles();
  else if (visible === 'o-facades') rendreBiblioFacades();
  else if (visible === 'o-poignees') rendreBiblioPoignees();
  else if (visible === 'o-materiaux') rendreBiblioMateriaux();
}
// panneau de droite : Propriétés / Pièce / Projet
function montrerVoletDroit(nom) {
  document.querySelectorAll('.onglets-droite button').forEach((b) => b.classList.toggle('actif', b.dataset.pd === nom));
  document.querySelectorAll('.pd-volet').forEach((v) => v.classList.toggle('cache', v.id !== `pd-${nom}`));
}

function rendreEdition() {
  const c = trouver(selection);
  if (c) murChoisi = null;
  rendreMurChoisi();
  $('edition').classList.toggle('cache', !c);
  $('ed-vide').classList.toggle('cache', !!c || !!murChoisi);
  if (!c) return;
  rendreCalcul();
  $('ed-titre').textContent = `${c.repere || ''} · ${NOMS_TYPES[c.type]}`;
  $('ed-modele').classList.toggle('cache', !MODELISABLES.includes(c.type));
  $('ed-tourner').classList.toggle('cache', OUV.has(c.type) || RANG_HAUT.has(c.type) || estHeberge(c));
  const zone = $('ed-champs');
  zone.innerHTML = '';
  for (const f of champsPour(c)) {
    if (f.info) {                       // simple texte d'aide sous les champs
      const p = document.createElement('p'); p.className = 'aide plein'; p.textContent = f.info;
      zone.appendChild(p); continue;
    }
    if (f.teinte) {                     // couleur des façades : la sienne ou celle de l'ensemble
      const lab = document.createElement('div');
      lab.className = 'champ-teinte plein';
      lab.append('Couleur des façades');
      const bt = boutonTeinte(c.couleur_facade || '', true);
      bt.id = 'ed-teinte';
      bt.addEventListener('click', () => ouvrirTeintes(bt, c.couleur_facade || '', true, (code) => {
        if (code) c.couleur_facade = code; else delete c.couleur_facade;
        rendreEdition(); miseAJour(); rendreTeinteEnsemble();
      }));
      lab.appendChild(bt);
      zone.appendChild(lab); continue;
    }
    const lab = document.createElement('label');
    if (f.plein) lab.classList.add('plein');
    lab.append(f.label);
    let el;
    if (f.type === 'select') {
      el = document.createElement('select');
      for (const [v, t] of f.choix) el.add(new Option(t, v));
      el.value = f.cle === 'mur' && estLibre(c) ? 'libre' : (c[f.cle] ?? f.choix[0][0]);
    } else {
      el = document.createElement('input');
      el.type = f.type;
      Object.entries(f.attrs).forEach(([k, v]) => el.setAttribute(k, v));
      el.value = c[f.cle] ?? '';
    }
    // largeur d'un caisson contre un mur : si elle ne tient pas, on propose la plus grande largeur possible
    if (f.cle === 'largeur' && !OUV.has(c.type)) {
      el.addEventListener('change', async () => {
        if (!el.classList.contains('invalide')) return;
        const voulu = Number(el.value) || +c.largeur || 0;
        const max = largeurMaxPossible((w) => { c.largeur = w; }, voulu);
        const v = await demanderLargeur({ ...c, largeur: voulu }, murDe(c), max);
        el.classList.remove('invalide');
        if (v != null) { c.largeur = v; afficherMessage(`${c.repere} : largeur ${fmt(v)} mm.`, 'ok'); }
        rendreEdition(); miseAJour();
      });
    }
    el.addEventListener(f.type === 'select' ? 'change' : 'input', async () => {
      let v = el.value;
      if (f.cle === 'mur' && !OUV.has(c.type)) {          // contre un mur, ou posé librement au sol
        if (v === 'libre') { detacher(c); afficherMessage(`${c.repere} posé librement : glisse-le où tu veux dans la pièce, clic droit pour le tourner.`, 'ok'); }
        else {
          const avant = { mur: c.mur, libre: c.libre, ecart: c.ecart };
          const essai = essayerSansDepasser(() => { delete c.libre; c.mur = v; c.ecart = 0; });
          if (essai.refuse) {                // pas la place sur ce mur : on propose une largeur qui tient
            const max = largeurMaxPossible((w) => { delete c.libre; c.mur = v; c.ecart = 0; c.largeur = w; }, +c.largeur || 0);
            const w = await demanderLargeur(c, v, max);
            if (w != null && !essayerSansDepasser(() => { delete c.libre; c.mur = v; c.ecart = 0; c.largeur = w; }).refuse) {
              afficherMessage(`${c.repere} va sur ${nomMurMin(v)} avec ${fmt(w)} mm de large.`, 'ok');
            } else Object.assign(c, avant);
          }
        }
        rendreEdition(); miseAJour();
        return;
      }
      if (f.type === 'number') v = v === '' ? '' : Number(v);
      if (f.cle === 'largeur' && !OUV.has(c.type) && !estLibre(c) && v !== '') {
        const avantDep = depassements(), ancienne = c.largeur;
        c.largeur = v; implanter();
        if (pire(depassements(), avantDep)) {    // trop large : on garde l'ancienne, on demandera à la validation
          c.largeur = ancienne; implanter();
          el.classList.add('invalide');
          el.title = `Trop large pour le mur : il reste ${fmt(placeLibre(murDe(c)))} mm. Valide (Entrée) pour choisir une largeur.`;
          return;
        }
        el.classList.remove('invalide'); el.title = '';
      }
      if (f.cle === 'coin' && estCoin(c)) {             // l'autre coin du mur : il change de bout
        deplacerAuCoin(c, v); rendreEdition(); miseAJour();
        afficherMessage(`${c.repere} va ${v === 'fin' ? 'à la fin' : 'au début'} du ${nomMurMin(murDe(c))}.`, 'ok');
        return;
      }
      if (f.cle === 'libre_v' && OBST.has(c.type)) {   // on garde la hauteur actuelle : l'obstacle ne saute pas
        const b = boiteObstacle(c);
        if (v === '1') c.bas = Math.round(b.y0);
      }
      c[f.cle] = v;
      if (f.cle === 'ouverture' && v === 'relevante' && !c.systeme) c.systeme = 'verin';
      if (f.cle === 'type_tiroir') {
        const marques = Object.keys(options.systemes_tiroir[v] || {});
        if (marques.length && !marques.includes(c.marque)) c.marque = marques[0];
      }
      if (f.cle === 'type_tiroir' || f.cle === 'marque') {
        const hauteurs = options.systemes_tiroir.metal?.[c.marque]?.hauteurs || [];
        if (c.type_tiroir === 'metal' && hauteurs.length && !hauteurs.includes(c.hauteur_metal)) c.hauteur_metal = hauteurs.includes('M') ? 'M' : hauteurs[0];
      }
      if (f.cle === 'hote' && APP_HEBERGE.has(c.type)) {   // autre caisson : modèle adapté à sa largeur, niche à sa place
        const h = trouver(v);
        if (h) {
          c.mur = h.mur;
          if (c.modele_auto !== false && adapterModele(c, h)) afficherMessage(`${c.repere} : modèle adapté à la largeur de ${h.repere} (${modeleAppareil(c).nom}).`, 'ok');
          if (placeAppareil(c) === 'dedans') c.niche_y = nicheParDefaut(c, h);
        }
      }
      if (f.cle === 'modele' && APP_HEBERGE.has(c.type)) c.modele_auto = false;   // choisi à la main : on n'y touche plus
      if (f.cle === 'modele' && EQUIP.has(c.type)) {      // nouveau modèle : ses dimensions courantes
        const m = options.equipements[c.type]?.modeles?.[v];
        if (m) Object.assign(c, { largeur: m.largeur, hauteur: m.hauteur, profondeur: m.profondeur });
      }
      if (f.cle === 'type' && OUV.has(c.type)) {
        if (v === 'porte') { c.allege = 0; if (+c.hauteur < 1900) c.hauteur = 2100; }
        else if (!c.allege) c.allege = 1000;
      }
      if (f.cle === 'largeur' && ['bas', 'haut', 'colonne'].includes(c.type) && c.ouverture !== 'relevante' && Number(c.portes) === 1 && Number(v) > LARGEUR_MAX_UNE_PORTE) {
        c.portes = 2;
        const champPortes = [...$('ed-champs').querySelectorAll('label')].find((l) => l.textContent.startsWith('Portes'));
        if (champPortes) champPortes.querySelector('input').value = 2;
        afficherMessage(`Plus de ${LARGEUR_MAX_UNE_PORTE} mm de large : passé à 2 portes (règle de l'atelier).`);
      }
      if (f.structure) rendreEdition();
      if (c.type === 'hotte' && f.cle === 'hauteur') {     // l'aide « dessous à … mm » suit la hauteur
        const aide = [...$('ed-champs').querySelectorAll('.aide.plein')].pop();
        const dessous = hautDesHauts() - (+c.hauteur || 0) - ((+etat.h_pieds || 0) + (options?.types_caisson?.bas?.hauteur ?? 720) + epComptoir());
        if (aide) aide.textContent = `Dessous de la hotte à ${fmt(dessous)} mm du plan de travail (650 à 750 conseillés). Change la hauteur pour l'ajuster.`;
      }
      if (f.cle === 'repere') $('ed-titre').textContent = `${c.repere} · ${NOMS_TYPES[c.type]}`;
      miseAJour();
    });
    lab.appendChild(el);
    zone.appendChild(lab);
  }
}

// Valeurs calculées par le moteur pour le caisson sélectionné
function rendreCalcul() {
  const z = $('ed-calcul');
  if (!z) return;
  const c = trouver(selection);
  z.innerHTML = '';
  if (!c || !resultat) return;
  if (EQUIP.has(c.type) || OUV.has(c.type)) {
    const t = document.createElement('span'); t.className = 't';
    t.textContent = EQUIP.has(c.type) ? 'Équipement : aucune pièce à fabriquer' : 'Ouverture : contrôlée avec les caissons';
    z.appendChild(t);
    if (EQUIP.has(c.type)) ajouterCopieReglages(z, c);
    const msgs = implant.alertes.filter((m) => m.caisson === c.repere);
    const a = document.createElement('span'); a.textContent = 'État';
    const b = document.createElement('span'); b.textContent = msgs.length ? 'avertissement' : 'OK';
    z.append(a, b);
    if (!estHeberge(c)) ajouterDistances(z, c);
    return;
  }
  const g = resultat.geometrie?.[c.repere];
  const lignes = [];
  if (g?.portes) lignes.push([`Porte${g.portes.nombre > 1 ? 's' : ''}`, `${g.portes.nombre} × ${fmt(g.portes.hauteur)} × ${fmt(g.portes.largeur)}`]);
  if (g?.tiroirs) lignes.push(['Façades de tiroir', `${g.tiroirs.nombre} × ${fmt(g.tiroirs.largeur)} × ${fmt(g.tiroirs.hauteur)}`]);
  const pieces = (resultat.liste_coupe || []).filter((p) => p.caissons.split(', ').includes(c.repere));
  if (pieces.length) lignes.push(['Lignes de coupe', String(pieces.length)]);
  const entaillees = pieces.filter((p) => p.encoches?.length);
  if (entaillees.length) lignes.push(['Pièces entaillées', `${entaillees.length} (voir la liste de coupe)`]);
  const msgs = (resultat.controles || []).filter((m) => m.caisson === c.repere);
  lignes.push(['État', msgs.some((m) => m.niveau === 'ERREUR') ? 'erreur' : msgs.length ? 'avertissement' : 'OK']);
  if (!g) lignes.push(['', 'saisie à corriger']);
  const t = document.createElement('span'); t.className = 't'; t.textContent = 'Calculé par le moteur';
  z.appendChild(t);
  for (const [a, b] of lignes) {
    const x = document.createElement('span'); x.textContent = a;
    const y = document.createElement('span'); y.textContent = b;
    z.append(x, y);
  }
  ajouterDistances(z, c);
}

// Copier le modèle et les dimensions d'un appareil vers un autre du même type (ou tous)
function ajouterCopieReglages(z, c) {
  const autres = etat.caissons.filter((x) => x !== c && x.type === c.type);
  if (!autres.length) return;
  const bloc = document.createElement('div'); bloc.className = 'copie-reglages';
  const sel = document.createElement('select');
  sel.add(new Option(`Copier ces réglages vers…`, ''));
  for (const x of autres) sel.add(new Option(`${x.repere} (${fmt(x.largeur)} × ${fmt(x.hauteur)} mm)`, x.id));
  if (autres.length > 1) sel.add(new Option(`Tous les ${NOMS_TYPES[c.type].toLowerCase()}s du projet (${autres.length})`, '*'));
  sel.addEventListener('change', () => {
    if (!sel.value) return;
    const cibles = sel.value === '*' ? autres : autres.filter((x) => x.id === sel.value);
    for (const x of cibles) {
      Object.assign(x, { modele: c.modele, largeur: c.largeur, hauteur: c.hauteur, profondeur: c.profondeur });
      if (c.couleur_facade) x.couleur_facade = c.couleur_facade;
      if (c.modele_auto === false) x.modele_auto = false;
    }
    afficherMessage(`Réglages de ${c.repere} copiés vers ${cibles.map((x) => x.repere).join(', ')}.`, 'ok');
    rendreEdition(); miseAJour();
  });
  bloc.appendChild(sel);
  z.appendChild(bloc);
}

// Symétrie : écart entre le milieu de l'élément (ou de sa file) et le MILIEU DU MUR, modifiable ; boutons « Centrer »
function ajouterSymetrie(bloc, c) {
  const mur = murDe(c), L = OUV.has(c.type) ? geomMur(mur).L : (implant.murs[mur]?.longueur ?? geomMur(mur).L);
  let milieu;
  if (OUV.has(c.type)) milieu = (+c.position || 0) + (+c.largeur || 0) / 2;
  else { const pl = implant.places[c.id]; if (!pl) return; milieu = pl.x + pl.w / 2; }
  const dec = Math.round(milieu - L / 2);
  const t = document.createElement('div'); t.className = 't t-sym'; t.textContent = `Milieu du ${nomMurMin(mur)} : ${fmt(L / 2)} mm du coin`;
  const l = document.createElement('div'); l.className = 'ligne-dist';
  const a = document.createElement('span'); a.className = 'sens'; a.textContent = 'Décalage';
  const champ = document.createElement('label'); champ.className = 'val-dist';
  const inp = document.createElement('input'); inp.type = 'number'; inp.step = '10'; inp.value = dec;
  inp.title = 'Distance entre le milieu de l\'élément et le milieu du mur (0 = centré ; + vers la droite, − vers la gauche)';
  const u = document.createElement('span'); u.textContent = 'mm';
  champ.append(inp, u);
  const q = document.createElement('small');
  q.textContent = dec === 0 ? 'centré sur le milieu du mur' : `de son milieu au milieu du mur (${dec > 0 ? 'vers la droite' : 'vers la gauche'})`;
  q.className = dec === 0 ? 'sym-ok' : '';
  const placer = (v) => {
    if (OUV.has(c.type)) c.position = Math.max(0, Math.round(L / 2 + v - (+c.largeur || 0) / 2));
    else {
      let reel = 0;
      const voulu = L / 2 + v - milieu;
      if (essayerSansDepasser(() => { reel = decalerHaut(c, voulu); }).refuse) afficherMessage(`${c.repere} : pas la place à cet endroit sans dépasser le mur.`, 'err');
      else if (Math.round(reel) !== Math.round(voulu)) afficherMessage(`${c.repere} ne peut pas aller plus à gauche : il touche le caisson précédent ou le coin. Utilise « Centrer toute la file ».`);
    }
    rendreEdition(); miseAJour();
  };
  inp.addEventListener('change', () => { const v = Number(inp.value); if (Number.isFinite(v)) placer(v); });
  l.append(a, champ, q);
  const boutons = document.createElement('div'); boutons.className = 'boutons-sym';
  const b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'lien-dist'; b1.dataset.ic = 'axe';
  b1.textContent = OUV.has(c.type) ? 'Centrer sur le mur' : `Centrer ${c.repere} sur le mur`;
  b1.addEventListener('click', () => placer(0));
  boutons.appendChild(b1);
  if (!OUV.has(c.type)) {
    const rang = implant.places[c.id]?.rang, f = decalageFile(mur, rang);
    if (f && f.liste.length > 1) {
      const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'lien-dist'; b2.dataset.ic = 'axe';
      b2.textContent = `Centrer toute la file ${rang === 'haut' ? 'haute' : 'basse'} (${f.decalage === 0 ? 'déjà centrée' : `décalée de ${fmt(Math.abs(f.decalage))} mm`})`;
      b2.addEventListener('click', () => { if (essayerSansDepasser(() => centrerFile(mur, rang)).refuse) afficherMessage('La file ne tient pas centrée sur ce mur.', 'err'); rendreEdition(); miseAJour(); });
      boutons.appendChild(b2);
    }
  }
  bloc.append(t, l, boutons);
}

// Caisson posé librement : distances aux murs (modifiables) et rotation
function ajouterPositionLibre(z, c) {
  const bloc = document.createElement('div'); bloc.className = 'distances';
  const titre = document.createElement('div'); titre.className = 't'; titre.textContent = 'Position au sol';
  const aide = document.createElement('p'); aide.className = 'aide-dist';
  aide.textContent = 'Tape la distance voulue (Entrée), ou glisse le caisson où tu veux (près d\'un mur, il s\'y recolle ; Maj : jamais recollé). Clic droit (ou R) : tourner de 90°.';
  bloc.append(titre, aide);
  for (const r of distancesLibre(c)) {
    const l = document.createElement('div'); l.className = 'ligne-dist' + (r.valeur < 0 ? ' neg' : '');
    const a = document.createElement('span'); a.className = 'sens'; a.textContent = r.sens;
    const v = document.createElement('input'); v.type = 'number'; v.step = 10; v.value = r.valeur;
    const u = document.createElement('span'); u.textContent = 'mm';
    v.addEventListener('change', () => {
      const actuel = distancesLibre(c).find((x) => x.cle === r.cle)?.valeur ?? r.valeur;   // déjà appliqué ? (Entrée puis perte du focus)
      const delta = Number(v.value) - actuel;
      if (!Number.isFinite(delta) || !delta) return;
      let dx = r.cle === 'gauche' ? delta : r.cle === 'droite' ? -delta : 0;
      let dz = r.cle === 'fond' ? delta : r.cle === 'face' ? -delta : 0;
      if (r.n) { dx = r.n[0] * delta; dz = r.n[1] * delta; }       // mur dessiné : on s'éloigne de ce mur
      c.libre = { ...c.libre, x: Math.round(c.libre.x + dx), z: Math.round(c.libre.z + dz) };   // valeur tapée : pas d'aimant
      rendreEdition(); miseAJour();
    });
    l.append(a, v, u);
    bloc.appendChild(l);
  }
  const l = document.createElement('div'); l.className = 'ligne-dist';
  const a = document.createElement('span'); a.className = 'sens'; a.textContent = 'Rotation (façade vers)';
  const sel = document.createElement('select');
  for (const [k, t] of [[0, '0° · l\'avant'], [90, '90° · la droite'], [180, '180° · le mur A'], [270, '270° · la gauche']]) sel.add(new Option(t, k));
  sel.value = String(ROT(c.libre.rot));
  sel.addEventListener('change', () => { poserLibre(c, c.libre.x, c.libre.z, Number(sel.value)); rendreEdition(); miseAJour(); });
  l.append(a, sel);
  bloc.appendChild(l);
  z.appendChild(bloc);
}

// Bloc « Distances libres » de l'inspecteur (caisson haut ou hotte) : distances modifiables
function ajouterDistances(z, c) {
  if (estLibre(c)) { ajouterPositionLibre(z, c); return; }
    const bloc = document.createElement('div'); bloc.className = 'distances';
    const titre = document.createElement('div'); titre.className = 't';
    titre.textContent = 'Distances libres';
    const aide = document.createElement('p'); aide.className = 'aide-dist';
    aide.textContent = OUV.has(c.type)
      ? 'Distances par rapport au mur. Tape la distance voulue (Entrée), ou glisse la fenêtre dans la vue.'
      : 'Tape la distance voulue (Entrée), ou glisse le caisson dans la vue.';
    if (OUV.has(c.type)) titre.textContent = 'Position sur le mur';
    bloc.append(titre, aide);
    for (const r of distancesElement(c)) {
      const l = document.createElement('div'); l.className = 'ligne-dist' + (r.valeur < 0 ? ' neg' : '');
      const a = document.createElement('span'); a.className = 'sens'; a.textContent = r.sens;
      const q = document.createElement('small'); q.textContent = `jusqu'${r.cible}`;
      if (r.chevauche) {
        const b = document.createElement('b'); b.textContent = `${fmt(-r.valeur)} mm`;
        q.textContent = `passe devant ${r.cible.replace(/^(à la |au |à l')/, (m) => ({ 'à la ': 'la ', 'au ': 'le ', "à l'": "l'" }[m]))} : à corriger`;
        l.append(a, b, q);
      } else if (r.sens === 'Dessous' && !r.ouverture) {   // la hauteur des caissons hauts est fixée par l'atelier
        const b = document.createElement('b'); b.textContent = `${fmt(r.valeur)} mm`;
        l.append(a, b, q);
      } else {
        const champ = document.createElement('label'); champ.className = 'val-dist';
        const inp = document.createElement('input');
        inp.type = 'number'; inp.step = '10'; inp.value = r.valeur;
        inp.setAttribute('aria-label', `${r.sens} : distance en mm ${q.textContent}`);
        const u = document.createElement('span'); u.textContent = 'mm';
        champ.append(inp, u);
        inp.addEventListener('change', () => {
          const v = Number(inp.value);
          if (!Number.isFinite(v)) { inp.value = r.valeur; return; }
          // à gauche : plus de distance = vers la droite ; à droite : plus de distance = vers la gauche
          if (r.ouverture) {                        // fenêtre ou porte : on change sa position ou son allège
            if (r.sens === 'Allège') c.allege = Math.max(0, Math.round(v));
            else if (r.sens === 'Du sol') { c.libre_v = '1'; c.bas = Math.max(0, Math.round(v)); }
            else c.position = Math.max(0, Math.round(r.sens === 'À gauche' ? v : geomMur(murDe(c)).L - (+c.largeur || 0) - v));
            rendreEdition(); miseAJour();
            return;
          }
          const delta = r.sens === 'À gauche' ? v - r.valeur : r.valeur - v;
          let reel = 0;
          const essai = essayerSansDepasser(() => { reel = decalerHaut(c, delta); });
          if (essai.refuse) {
            afficherMessage(`${c.repere} ne peut pas aller là : il dépasserait le bout du mur (place libre au bout : ${fmt(placeLibre(murDe(c)))} mm).`, 'err');
          } else if (Math.round(reel) !== Math.round(delta)) {
            afficherMessage(`Le caisson ${c.repere} ne peut pas aller plus à gauche : il touche déjà le caisson précédent ou le début du mur.`);
          }
          rendreEdition(); miseAJour();
        });
        l.append(a, champ, q);
      }
      bloc.appendChild(l);
    }
    if ((+c.ecart || 0) > 0) {
      const raz = document.createElement('button'); raz.type = 'button'; raz.className = 'lien-dist'; raz.dataset.ic = 'gauche';
      raz.textContent = `Recoller à gauche (espace actuel : ${fmt(c.ecart)} mm)`;
      raz.addEventListener('click', () => { decalerHaut(c, -(+c.ecart || 0)); rendreEdition(); miseAJour(); });
      bloc.appendChild(raz);
    }
    ajouterSymetrie(bloc, c);
    z.appendChild(bloc);
}

function rendreControles() {
  const tous = [...implant.alertes, ...(resultat?.controles || [])];
  const zone = $('o-controles');
  zone.innerHTML = '';
  const nbErr = tous.filter((m) => m.niveau === 'ERREUR').length;
  const nbAv = tous.length - nbErr;
  const badge = $('nb-controles');
  badge.textContent = nbErr || nbAv || '✓';
  badge.className = 'badge ' + (nbErr ? 'err' : nbAv ? 'avert' : 'ok');
  if (!etat.caissons.length) { zone.innerHTML = '<p class="ctl-note">Aucun caisson pour le moment.</p>'; return; }
  const note = document.createElement('p');
  note.className = 'ctl-note';
  note.textContent = nbErr ? `${nbErr} erreur(s) : l'export est bloqué tant qu'elles ne sont pas corrigées.`
    : 'Aucune erreur : l\'export est autorisé.';
  zone.appendChild(note);
  if (!tous.length) {
    const ok = document.createElement('div');
    ok.className = 'ctl OK';
    ok.textContent = 'Aucun problème détecté.';
    zone.appendChild(ok);
  }
  for (const m of tous.sort((a, b) => (a.niveau === 'ERREUR' ? 0 : 1) - (b.niveau === 'ERREUR' ? 0 : 1))) {
    const div = document.createElement('div');
    div.className = `ctl ${m.niveau}`;
    const b = document.createElement('b');
    b.textContent = m.caisson + ' : ';
    div.append(b, m.texte);
    div.addEventListener('click', () => {
      const c = tousElements().find((x) => x.repere === m.caisson);
      if (c) selectionner(c.id);
    });
    zone.appendChild(div);
  }
}

function texteChants(code, ep) {
  if (!code || code === '0000') return '—';
  const L = (+code[0]) + (+code[1]), l = (+code[2]) + (+code[3]);
  const parts = [];
  if (L) parts.push(`${L} long`);
  if (l) parts.push(`${l} court`);
  return `${parts.join(' + ')} · ${fmt(ep)} mm`;
}

function cellule(tr, texte, cls) {
  const td = document.createElement('td');
  if (cls) td.className = cls;
  td.textContent = texte;
  tr.appendChild(td);
  return td;
}

function rendreCoupe() {
  const zone = $('o-coupe');
  zone.innerHTML = '';
  const liste = resultat?.liste_coupe || [];
  if (!liste.length) { zone.innerHTML = '<p class="ctl-note">La liste de coupe apparaîtra ici.</p>'; return; }
  const deduire = etat.deduire_chant;
  const table = document.createElement('table');
  table.innerHTML = `<thead><tr><th>Pièce</th><th class="n">Long. (mm)</th><th class="n">Larg. (mm)</th><th class="n">Qté</th><th>Chants</th></tr></thead>`;
  const tb = document.createElement('tbody');
  const parMat = {};
  for (const p of liste) (parMat[p.materiau] ||= []).push(p);
  for (const [code, pieces] of Object.entries(parMat)) {
    const tr = document.createElement('tr');
    const td = cellule(tr, `${pieces[0].materiau_nom}`, 'groupe');
    td.colSpan = 5;
    tb.appendChild(tr);
    for (const p of pieces) {
      const r = document.createElement('tr');
      const nom = cellule(r, p.nom);
      const sous = document.createElement('span'); sous.className = 'sous'; sous.textContent = p.caissons;
      nom.appendChild(sous);
      const L = cellule(r, fmt(deduire ? p.longueur_coupe : p.longueur), 'n');
      const W = cellule(r, fmt(deduire ? p.largeur_coupe : p.largeur), 'n');
      if (deduire && (p.longueur_coupe !== p.longueur || p.largeur_coupe !== p.largeur)) {
        L.title = W.title = `Cote finie : ${fmt(p.longueur)} × ${fmt(p.largeur)}`;
      }
      cellule(r, p.quantite, 'n');
      cellule(r, texteChants(p.chants, p.ep_chant));
      tb.appendChild(r);
      if (p.encoches?.length) {               // pièce entaillée (poteau, poutre, coffrage) : croquis + cotes
        nom.insertAdjacentHTML('afterbegin', '<span class="pastille-encoche" title="Pièce entaillée">✂</span>');
        const re = document.createElement('tr');
        re.className = 'ligne-encoche';
        const td2 = document.createElement('td'); td2.colSpan = 5;
        td2.innerHTML = `<div class="encoche-bloc">${croquisPiece(p)}<ul>${p.encoches.map((e, i) =>
          `<li><b>E${i + 1}</b> ${echapperHtml(e.texte)}</li>`).join('')}</ul></div>`;
        re.appendChild(td2); tb.appendChild(re);
      }
    }
  }
  table.appendChild(tb);
  const note = document.createElement('p');
  note.className = 'ctl-note';
  note.textContent = deduire ? 'Cotes de coupe (épaisseur du chant retirée). Survole une cote pour voir la cote finie.'
    : 'Cotes finies = cotes de coupe (le chant n\'est pas retiré).';
  zone.append(note, table);
}

function rendreAccessoires() {
  const zone = $('o-accessoires');
  zone.innerHTML = '';
  const liste = resultat?.quincaillerie || [];
  if (!liste.length) { zone.innerHTML = '<p class="ctl-note">La liste des accessoires apparaîtra ici.</p>'; return; }
  const table = document.createElement('table');
  table.innerHTML = '<thead><tr><th>Désignation</th><th>Code</th><th class="n">Qté</th></tr></thead>';
  const tb = document.createElement('tbody');
  for (const a of liste) {
    const r = document.createElement('tr');
    cellule(r, a.designation); cellule(r, a.code).style.color = 'var(--doux)'; cellule(r, a.quantite, 'n');
    tb.appendChild(r);
  }
  table.appendChild(tb);
  zone.appendChild(table);
  const eq = resultat?.equipements || [];
  if (eq.length) {
    const t2 = document.createElement('table');
    t2.style.marginTop = '14px';
    t2.innerHTML = '<thead><tr><th>Équipements à prévoir</th><th>Repère</th><th class="n">Qté</th></tr></thead>';
    const b2 = document.createElement('tbody');
    for (const e of eq) {
      const r = document.createElement('tr');
      cellule(r, e.designation); cellule(r, e.repere).style.color = 'var(--doux)'; cellule(r, e.quantite, 'n');
      b2.appendChild(r);
    }
    t2.appendChild(b2);
    zone.appendChild(t2);
  }
}

function rendreMatiere() {
  const zone = $('o-matiere');
  zone.innerHTML = '';
  // outil de coupe : choisi ici aussi, tout le calcul suit (panneaux, chute, plans de coupe, CNC, rapport)
  const reglage = document.createElement('div');
  reglage.className = 'mat-outil';
  const o = etat.outil === 'cnc' ? 'cnc' : 'scie';
  reglage.innerHTML = `<span class="mat-titre">Calcul avec</span>
    <div class="seg" role="radiogroup" aria-label="Outil de coupe">
      <button type="button" data-o="scie" class="${o === 'scie' ? 'actif' : ''}">${ICONE_OUTIL.scie}Scie à panneaux</button>
      <button type="button" data-o="cnc" class="${o === 'cnc' ? 'actif' : ''}">${ICONE_OUTIL.cnc}CNC</button>
    </div>
    <label>${o === 'cnc' ? 'Diamètre de la fraise' : 'Épaisseur du disque'}
      <input id="mat-ep" type="number" step="0.1" min="0.1" max="${options?.outils?.[o]?.max ?? 20}" value="${etat.epaisseur_outil ?? ''}"> mm</label>`;
  reglage.querySelectorAll('button[data-o]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.o === o) return;
    etat.outil = b.dataset.o;
    etat.epaisseur_outil = options?.outils?.[etat.outil]?.epaisseur ?? etat.epaisseur_outil;
    rendreOutil(); rendreMatiere(); planifierCalcul();
    afficherMessage(`Outil de coupe : ${texteOutil(etat.outil, etat.epaisseur_outil)}. Tout est recalculé.`, 'ok');
  }));
  const champ = reglage.querySelector('#mat-ep');
  champ.addEventListener('change', () => {
    const v = Number(champ.value), max = options?.outils?.[o]?.max ?? 20;
    if (!(v > 0) || v > max) { champ.value = etat.epaisseur_outil; afficherMessage(`Entre une valeur entre 0,1 et ${max} mm.`); return; }
    etat.epaisseur_outil = v; rendreOutil(); planifierCalcul();
  });
  zone.appendChild(reglage);
  if (!resultat?.besoins?.length) { zone.insertAdjacentHTML('beforeend', '<p class="ctl-note">Les besoins en matière apparaîtront ici.</p>'); return; }
  const table = document.createElement('table');
  table.innerHTML = '<thead><tr><th>Matériau</th><th class="n">Pièces m²</th><th class="n">Panneaux</th>'
    + '<th class="n">Utilisé</th><th class="n">Chute m²</th><th class="n" title="Matière enlevée par le disque ou la fraise (approximation)">Trait m²</th></tr></thead>';
  const tb = document.createElement('tbody');
  for (const b of resultat.besoins) {
    const r = document.createElement('tr');
    cellule(r, b.nom); cellule(r, fmt(b.surface_m2), 'n'); cellule(r, b.estime ? `≈ ${b.panneaux}` : b.panneaux, 'n');
    cellule(r, b.rendement != null ? `${fmt(b.rendement * 100)} %` : '–', 'n');
    cellule(r, b.chute_m2 != null ? Number(b.chute_m2).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '–', 'n');
    cellule(r, b.trait_m2 != null ? Number(b.trait_m2).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '–', 'n');
    tb.appendChild(r);
  }
  table.appendChild(tb);
  const t2 = document.createElement('table');
  t2.style.marginTop = '16px';
  t2.innerHTML = '<thead><tr><th>Chant</th><th class="n">Mètres</th></tr></thead>';
  const tb2 = document.createElement('tbody');
  for (const ch of resultat.chants) {
    const r = document.createElement('tr');
    cellule(r, `Chant ${fmt(ch.epaisseur)} mm`); cellule(r, fmt(ch.metres), 'n');
    tb2.appendChild(r);
  }
  for (const ch of resultat.chants_facade || []) {         // dont : chant assorti à chaque couleur de façade
    const r = document.createElement('tr');
    cellule(r, `  dont ${ch.nom}`); cellule(r, fmt(ch.metres), 'n');
    tb2.appendChild(r);
  }
  t2.appendChild(tb2);
  const note = document.createElement('p');
  note.className = 'ctl-note';
  note.textContent = `Panneaux comptés par l'optimisation réelle : ${texteOutil(etat.outil === 'cnc' ? 'cnc' : 'scie', etat.epaisseur_outil)}`
    + (etat.outil === 'cnc' ? ' (pièces imbriquées, espacées de la fraise).' : ' (coupes de part en part).')
    + ' « Utilisé » = surface des pièces / surface des panneaux. Trait = matière enlevée par l\'outil (environ).';
  zone.append(table, t2, note);
}

function rendreEtat() {
  const z = $('etat-barre');
  if (!z) return;
  const tous = [...implant.alertes, ...(resultat?.controles || [])];
  const nbErr = tous.filter((m) => m.niveau === 'ERREUR').length;
  const nbAv = tous.length - nbErr;
  const panneaux = (resultat?.besoins || []).reduce((s, b) => s + b.panneaux, 0);
  const pieces = (resultat?.liste_coupe || []).reduce((s, p) => s + p.quantite, 0);
  const murs = Object.entries(implant.murs).map(([m, v]) => `${m === 'I' ? 'Îlot' : `Mur ${m}`} ${fmt(v.fin)} / ${fmt(v.longueur)} mm`).join(' · ');
  const statut = !etat_ok() ? '' : nbErr ? `<span class="e-err">● ${nbErr} erreur${nbErr > 1 ? 's' : ''} : export bloqué</span>`
    : `<span class="e-ok">● Prêt pour l'atelier</span>`;
  z.innerHTML = `${statut}${nbAv ? `<span class="e-av">● ${nbAv} avertissement${nbAv > 1 ? 's' : ''}</span>` : ''}`
    + `<span>${etat_ok() ? etat_nb() : 'Aucun caisson'}</span><span>${pieces} pièces</span><span>${panneaux} panneaux</span>`
    + `<span class="droite">${murs}</span>`;
}
const etat_ok = () => tousElements().length > 0;
const etat_nb = () => {
  const n = etat.caissons.filter((c) => !EQUIP.has(c.type)).length;
  const e = etat.caissons.length - n, p = (etat.ouvertures || []).filter((x) => OBST.has(x.type)).length;
  const o = (etat.ouvertures || []).length - p;
  return `${n} caisson${n > 1 ? 's' : ''}` + (e ? ` · ${e} équipement${e > 1 ? 's' : ''}` : '') + (o ? ` · ${o} ouverture${o > 1 ? 's' : ''}` : '')
    + (p ? ` · ${p} obstacle${p > 1 ? 's' : ''} (poteau, poutre…)` : '');
};

function rendreTout() {
  implanter();
  rendreListe();
  rendreControles();
  rendreCoupe();
  rendreAccessoires();
  rendreMatiere();
  reconstruire3D();
  rendreEtat();
  rendreCalcul();
}

// ---------------------------------------------------------------- annuler / rétablir
// On garde des photos du projet (50 au plus). Les changements rapprochés (frappe dans un champ,
// glisser à la souris) sont regroupés : une étape = une action pour l'utilisateur.
const HISTO_MAX = 50;
let histo = [], histoPos = -1, histoMinuterie = null;
const photo = () => JSON.stringify(etat);
function reinitHistorique() {
  clearTimeout(histoMinuterie);
  histo = [photo()]; histoPos = 0; majBoutonsHisto();
}
function planifierHistorique() {
  clearTimeout(histoMinuterie);
  histoMinuterie = setTimeout(noterHistorique, 600);
}
function noterHistorique() {
  clearTimeout(histoMinuterie); histoMinuterie = null;
  if (histoPos < 0) { reinitHistorique(); return; }
  const p = photo();
  if (p === histo[histoPos]) return;
  histo = histo.slice(0, histoPos + 1);
  histo.push(p);
  if (histo.length > HISTO_MAX + 1) histo.shift();
  histoPos = histo.length - 1;
  majBoutonsHisto();
}
function majBoutonsHisto() {
  const a = $('b-annuler'), r = $('b-retablir');
  if (!a) return;
  a.disabled = histoPos <= 0;
  r.disabled = histoPos >= histo.length - 1;
  a.title = a.disabled ? 'Rien à annuler' : `Annuler : ${decrireChangement(JSON.parse(histo[histoPos - 1]), JSON.parse(histo[histoPos]))} (Ctrl+Z)`;
  r.title = r.disabled ? 'Rien à rétablir' : `Rétablir : ${decrireChangement(JSON.parse(histo[histoPos]), JSON.parse(histo[histoPos + 1]))} (Ctrl+Y)`;
}
// Ce qui a changé entre deux photos, en mots simples
function decrireChangement(avant, apres) {
  if (JSON.stringify(avant.murs_retires || []) !== JSON.stringify(apres.murs_retires || [])) return 'suppression ou remise d\'un mur';
  const elems = (e) => [...(e.caissons || []), ...(e.ouvertures || [])];
  const ea = elems(avant), eb = elems(apres);
  const idsA = new Set(ea.map((x) => x.id)), idsB = new Set(eb.map((x) => x.id));
  const ajoutes = eb.filter((x) => !idsA.has(x.id)), retires = ea.filter((x) => !idsB.has(x.id));
  const noms = (l) => l.map((x) => x.repere).join(', ');
  if (ajoutes.length && retires.length) return 'changement des éléments';
  if (ajoutes.length) return `ajout de ${noms(ajoutes)}`;
  if (retires.length) return `suppression de ${noms(retires)}`;
  const modifies = eb.filter((x) => { const y = ea.find((z) => z.id === x.id); return JSON.stringify(y) !== JSON.stringify(x); });
  if (modifies.length === 1) {
    const x = modifies[0], y = ea.find((z) => z.id === x.id);
    if (x.position !== y.position || x.ecart !== y.ecart || x.mur !== y.mur) return `déplacement de ${x.repere}`;
    return `modification de ${x.repere}`;
  }
  if (modifies.length > 1) {
    return `modification de ${noms(modifies.slice(0, 4))}${modifies.length > 4 ? '…' : ''}`;
  }
  if (ea.map((x) => x.id).join() !== eb.map((x) => x.id).join()) return 'ordre des éléments';
  if (avant.forme !== apres.forme) return 'forme de la cuisine';
  if (JSON.stringify(avant.murs_libres) !== JSON.stringify(apres.murs_libres)) return 'murs de la pièce';
  if (avant.couleur_facade !== apres.couleur_facade) return 'couleur des façades';
  if (JSON.stringify(avant.releve) !== JSON.stringify(apres.releve)) return 'relevé des mesures';
  if (JSON.stringify(avant.devis) !== JSON.stringify(apres.devis)) return 'devis (prix, remise, lignes)';
  return 'réglages du projet';
}
function restaurerHistorique(sens) {
  if (histoMinuterie) noterHistorique();              // un changement en cours compte comme une étape
  const cible = histoPos + sens;
  if (cible < 0 || cible >= histo.length) {
    afficherMessage(sens < 0 ? 'Rien à annuler.' : 'Rien à rétablir.');
    return;
  }
  const quoi = sens < 0 ? decrireChangement(JSON.parse(histo[cible]), JSON.parse(histo[histoPos]))
                        : decrireChangement(JSON.parse(histo[histoPos]), JSON.parse(histo[cible]));
  histoPos = cible;
  etat = { ...projetVide(), ...JSON.parse(histo[histoPos]) };
  if (selection && !trouver(selection)) selection = null;
  remplirEntete(); rendreEdition(); miseAJour(); rafraichirReleve();
  clearTimeout(histoMinuterie); histoMinuterie = null;
  histo[histoPos] = photo();          // l'affichage a pu compléter quelques valeurs : la photo suit
  majBoutonsHisto();
  afficherMessage(`${sens < 0 ? 'Annulé' : 'Rétabli'} : ${quoi}.`, 'ok');
}
// Supprimer l'élément choisi (bouton de l'inspecteur ou touche Suppr du clavier)
function supprimerSelection() {
  const el = trouver(selection);
  if (!el) return murChoisi ? supprimerMur(murChoisi) : false;
  const recus = etat.caissons.filter((c) => c.hote === el.id).map((c) => c.repere);
  etat.caissons = etat.caissons.filter((c) => c.id !== el.id && c.hote !== el.id);
  etat.ouvertures = (etat.ouvertures || []).filter((c) => c.id !== el.id);
  selection = null; rendreEdition(); miseAJour();
  afficherMessage(`${el.repere} supprimé${recus.length ? ` avec ${recus.join(', ')}` : ''}. Ctrl+Z pour annuler.`, 'ok');
  return true;
}
const enSaisie = (e) => {
  const t = e.target;
  return t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
};
function raccourcisClavier(e) {
  if (!$('fenetre').classList.contains('cache')) return;          // fenêtre d'outil ouverte
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (ctrl && (k === 'z' || k === 'y')) {
    if (enSaisie(e)) {                         // dans un champ : on valide d'abord la frappe, puis on annule l'étape
      e.target.blur();
    }
    e.preventDefault();
    restaurerHistorique(k === 'y' || (k === 'z' && e.shiftKey) ? 1 : -1);
    return;
  }
  if (ctrl && (k === 'c' || k === 'v') && !enSaisie(e)) {   // copier / coller un caisson
    if (k === 'c') { const el = trouver(selection); if (el && !OUV.has(el.type)) { pressePapiers = el.id; e.preventDefault(); afficherMessage(`${el.repere} copié : Ctrl+V pour le coller à côté.`, 'ok'); } return; }
    if (pressePapiers && trouver(pressePapiers)) { e.preventDefault(); selection = pressePapiers; $('ed-dupliquer').click(); }
    return;
  }
  if ((k === 'r') && !ctrl && !e.altKey && !enSaisie(e)) {      // R : tourner de 90° un caisson posé librement
    const el = trouver(selection);
    if (el && tournerLibre(el, e.shiftKey ? -1 : 1)) {
      e.preventDefault(); rendreEdition(); miseAJour();
      afficherMessage(`${el.repere} tourné : ${el.libre.rot}°.`, 'ok');
    }
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !ctrl && !enSaisie(e)) {
    if (supprimerSelection()) e.preventDefault();
  }
}

function miseAJour() {
  implanter();
  rendreListe();
  reconstruire3D();
  rendreEtat();
  planifierCalcul();
}

function selectionner(id) {
  selection = id;
  murChoisi = null;
  { const el = trouver(id); if (el && !estLibre(el) && !estHeberge(el)) choisirMurTravail(murDe(el)); }
  if (id) montrerVoletDroit('proprietes');
  rendreListe();
  rendreEdition();
  if (!$('o-facades')?.classList.contains('cache')) rendreBiblioFacades();
  reconstruire3D();
}

// Un mur cliqué : ses réglages à droite ; Suppr / Retour arrière ou « Supprimer le mur » l'enlève
function selectionnerMur(m) {
  if (!m || m === 'I') { selectionner(null); return; }
  selection = null; murChoisi = m;
  choisirMurTravail(m);
  montrerVoletDroit('proprietes');
  rendreListe(); rendreEdition(); reconstruire3D();
}
function rendreMurChoisi() {
  const zone = $('ed-mur');
  if (!zone) return;
  const cote = murChoisi && cotesPiece().find((x) => (x.reel || x.id) === murChoisi);
  if (!cote) murChoisi = null;
  zone.classList.toggle('cache', !murChoisi);
  if (!murChoisi) { zone.innerHTML = ''; return; }
  const m = murChoisi, conception = mursPiece().includes(m);
  const caissons = etat.caissons.filter((c) => !estLibre(c) && !estHeberge(c) && murDe(c) === m);
  const ouvs = (etat.ouvertures || []).filter((o) => murDe(o) === m);
  zone.innerHTML = `<h2 class="nom-caisson"><span>${echapperHtml(nomMurLong(m))}</span></h2>
    <div class="calcul">
      <span>Longueur</span><b>${fmt(Math.round(cote.L))} mm</b>
      <span>Rôle</span><b>${conception ? 'mur de la cuisine' : 'mur de liaison (décor)'}</b>
      <span>Caissons contre ce mur</span><b>${caissons.length}</b>
      <span>Fenêtres, portes, obstacles</span><b>${ouvs.length}</b>
    </div>
    <p class="note-mur">${m === 'A'
      ? 'Le mur A est la référence de la cuisine : il ne se supprime pas. Change sa longueur ou la forme dans l\'onglet Pièce.'
      : 'Supprimer le mur laisse ce côté ouvert. Les caissons restent à leur place, posés au sol ; les fenêtres et portes de ce mur sont enlevées. Touche Suppr ou Retour arrière : même chose. Ctrl+Z pour annuler, ou Pièce → Remettre.'}</p>
    <div class="actions-edition"><button type="button" id="ed-mur-supprimer" class="danger" data-ic="supprimer"${m === 'A' ? ' disabled' : ''}>Supprimer le mur</button></div>`;
  $('ed-mur-supprimer').addEventListener('click', () => supprimerMur(m));
}
// Supprime un mur : les caissons posés contre lui sont posés au sol à leur place, ses ouvertures sont enlevées
function supprimerMur(m) {
  if (!m || m === 'I') return false;
  if (m === 'A') {
    afficherMessage('Le mur A est la référence de la cuisine : il ne se supprime pas. Change sa longueur ou la forme de la pièce (onglet Pièce).', 'err');
    return true;
  }
  implanter();
  const nom = nomMurLong(m);
  const poses = etat.caissons.filter((c) => !estLibre(c) && !estHeberge(c) && murDe(c) === m);
  for (const c of poses) detacher(c);
  const ouvs = (etat.ouvertures || []).filter((o) => murDe(o) === m);
  etat.ouvertures = (etat.ouvertures || []).filter((o) => !ouvs.includes(o));
  etat.murs_retires = [...mursRetires(), m];
  murChoisi = null; selection = null;
  rendreMursRetires(); rendreEdition(); miseAJour();
  const detail = [poses.length ? `${poses.map((c) => c.repere).join(', ')} posé${poses.length > 1 ? 's' : ''} au sol à leur place` : '',
    ouvs.length ? `${ouvs.map((o) => o.repere).join(', ')} enlevé${ouvs.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ; ');
  afficherMessage(`${nom} supprimé${detail ? ` : ${detail}` : ''}. Ctrl+Z pour annuler, ou Pièce → Remettre.`, 'ok');
  return true;
}
// Liste « Murs supprimés » du panneau Pièce, avec un bouton pour remettre chaque mur
function rendreMursRetires() {
  const z = $('murs-retires');
  if (!z) return;
  const r = [...mursRetires()];
  z.classList.toggle('cache', !r.length);
  z.innerHTML = '';
  if (!r.length) return;
  const t = document.createElement('span'); t.className = 'mr-titre'; t.textContent = 'Murs supprimés';
  z.append(t);
  for (const m of r) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'act-creer'; b.dataset.ic = 'retablir';
    b.textContent = `Remettre : ${nomMurLong(m)}`;
    b.title = 'Reconstruire ce mur (les caissons posés au sol restent où ils sont)';
    b.addEventListener('click', () => {
      etat.murs_retires = r.filter((x) => x !== m);
      rendreMursRetires(); rendreEdition(); miseAJour();
      afficherMessage(`${nomMurLong(m)} remis.`, 'ok');
    });
    z.append(b);
  }
}

// ---------------------------------------------------------------- actions
function prochainRepere(type) {
  const p = PREFIXES[type];
  const pris = new Set(tousElements().map((c) => c.repere));
  let i = 1;
  while (pris.has(`${p}${i}`)) i++;
  return `${p}${i}`;
}

// Mur où ajouter un élément : celui de l'élément sélectionné (pas de haut ni d'ouverture sur l'îlot)
function murPourAjout(type) {
  const sel = trouver(selection);
  const m = murValide(sel ? (sel.mur || 'A') : 'A');
  return m === 'I' && (OUV.has(type) || RANG_HAUT.has(type)) ? 'A' : m;
}

async function ajouter(type, modele, opts = {}) {
  // opts.mur : mur imposé (outil « Poser un caisson » du Plan 2D) ; opts.libre : [x, z] posé librement au sol
  murChoisi = null; montrerVoletDroit('proprietes');      // le nouvel élément montre ses réglages
  if (etat.a_dessiner) delete etat.a_dessiner;            // on commence à poser : la pièce par défaut apparaît
  let mur = opts.mur ? murValide(opts.mur) : murPourAjout(type);
  if (mur === 'I' && (OUV.has(type) || RANG_HAUT.has(type))) mur = 'A';
  choisirMurTravail(mur);
  const placer = async (c) => {
    if (!opts.libre) return ajouterSansDepasser(c);
    etat.caissons.push(c); c.libre = { x: 0, z: 0, rot: 0 }; poserLibre(c, opts.libre[0], opts.libre[1]);
    return true;
  };
  if (type === 'poteau') {
    const o = { id: nouvelId(), type, repere: prochainRepere(type), mur: mur === 'I' ? 'A' : mur,
                position: 600, largeur: 300, saillie: 200, hauteur: hauteurMurs(), allege: 0 };
    etat.ouvertures = etat.ouvertures || [];
    etat.ouvertures.push(o);
    selection = o.id; rendreEdition(); miseAJour();
    afficherMessage(`Poteau ${o.repere} ajouté : règle sa position, sa largeur et sa saillie dans l'inspecteur.`, 'ok');
    return;
  }
  if (type === 'poutre' || type === 'coffrage') {
    const o = { id: nouvelId(), type, repere: prochainRepere(type), mur: mur === 'I' ? 'A' : mur, position: 600,
                largeur: type === 'poutre' ? 1200 : 1000, saillie: type === 'poutre' ? 300 : 150,
                hauteur: type === 'poutre' ? 250 : 200, allege: 0 };
    etat.ouvertures = etat.ouvertures || [];
    etat.ouvertures.push(o);
    selection = o.id; rendreEdition(); miseAJour();
    afficherMessage(`${NOMS_TYPES[type]} ${o.repere} ajouté${type === 'poutre' ? 'e' : ''} : les caissons posés devant seront entaillés à sa forme.`, 'ok');
    return;
  }
  if (OUV.has(type)) {
    const o = { id: nouvelId(), type, repere: prochainRepere(type), ouverture: 'francaise', mur,
                position: 600, largeur: type === 'porte' ? 900 : 1200, hauteur: type === 'porte' ? 2100 : 1200,
                allege: type === 'porte' ? 0 : 1000 };
    etat.ouvertures = etat.ouvertures || [];
    etat.ouvertures.push(o);
    selection = o.id; rendreEdition(); miseAJour();
    return;
  }
  if (APP_HEBERGE.has(type)) {              // encastré dans / posé sur un caisson
    const e = options.equipements[type], modeles = e.modeles || {};
    const cle = modeles[modele] ? modele : Object.keys(modeles)[0], dims = modeles[cle] || e;
    const c = { id: nouvelId(), type, repere: prochainRepere(type), modele: cle, largeur: dims.largeur, hauteur: dims.hauteur,
                profondeur: dims.profondeur, decalage: 0, modele_auto: !modeles[modele] };
    const sel = trouver(selection);
    let h = sel && (sel.hote ? trouver(sel.hote) : sel);
    if (!hoteValide(c, h)) {                // sinon : un caisson libre qui convient (colonne pour un four, caisson bas pour une plaque)
      const libre = (x) => hoteValide(c, x) && !etat.caissons.some((a) => a.hote === x.id && placeAppareil(a) === placeAppareil(c) && placeAppareil(c) === 'dessus');
      const pref = placeAppareil(c) === 'dessus' ? ['bas', 'tiroirs'] : type === 'frigo_integre' ? ['colonne'] : ['colonne', 'bas', 'haut'];
      h = pref.map((t) => etat.caissons.find((x) => x.type === t && libre(x) && !(x.type === 'bas' && x.evier && x.evier !== 'aucun'))).find(Boolean);
    }
    if (!h) {
      afficherMessage(`${NOMS_TYPES[type]} : ajoute d'abord ${placeAppareil(c) === 'dessus' ? 'un caisson bas' : 'une colonne (ou un caisson bas)'}, sélectionne-le, puis ajoute l'appareil.`, 'err');
      return;
    }
    c.hote = h.id; c.mur = h.mur;
    if (c.modele_auto) adapterModele(c, h);
    if (placeAppareil(c) === 'dedans') c.niche_y = nicheParDefaut(c, h);
    etat.caissons.push(c);
    selection = c.id; rendreEdition(); miseAJour();
    afficherMessage(`${c.repere} (${modeleAppareil(c).nom || NOMS_TYPES[type]}) ${placeAppareil(c) === 'dedans' ? 'encastré dans' : 'posé sur'} ${h.repere}. Change le caisson ou la hauteur dans l'inspecteur.`, 'ok');
    return;
  }
  if (EQUIP.has(type)) {
    const e = options.equipements[type];
    const modeles = e.modeles || {};
    const cle = modeles[modele] ? modele : Object.keys(modeles)[0];
    const dims = modeles[cle] || e;
    const c = { id: nouvelId(), type, repere: prochainRepere(type), largeur: dims.largeur, hauteur: dims.hauteur,
                profondeur: dims.profondeur, mur };
    if (cle) c.modele = cle;
    if (!(await ajouterSansDepasser(c))) { miseAJour(); return; }
    if (type === 'hotte') {               // la hotte se place d'elle-même au-dessus de la cuisinière du mur
      implanter();
      const four = etat.caissons.find((x) => x.type === 'four' && murDe(x) === mur)
        || etat.caissons.find((x) => x.type === 'plaque' && implant.heberges?.[x.id]?.mur === mur);
      const pl = implant.places[c.id], pf = four && (implant.places[four.id] || implant.heberges[four.id]);
      if (pl && pf) {
        const voulu = Math.round(pf.x + pf.w / 2 - (+c.largeur || 0) / 2);
        if (voulu > pl.x) decalerHaut(c, voulu - pl.x);
      }
    }
    selection = c.id; rendreEdition(); miseAJour();
    return;
  }
  if (type === 'evier') {
    const d = options.types_caisson.bas;
    const c = { id: nouvelId(), type: 'bas', repere: prochainRepere('bas'), largeur: 900, hauteur: d.hauteur,
                profondeur: d.profondeur, portes: 2, tablettes: 0, mur, evier: 'simple', egouttoir: 'droite', mitigeur: 'oui' };
    if (!(await placer(c))) { miseAJour(); return; }
    selection = c.id; rendreEdition(); miseAJour();
    return;
  }
  const d = options.types_caisson[type];
  const c = { id: nouvelId(), type, repere: prochainRepere(type), largeur: d.largeur || 600,
              hauteur: d.hauteur, profondeur: d.profondeur, portes: d.portes, tablettes: d.tablettes, mur: 'A' };
  if (type === 'tiroirs') Object.assign(c, { tiroirs: d.tiroirs, type_tiroir: d.type_tiroir, marque: d.marque,
    hauteur_metal: d.hauteur_metal, assemblage_tiroir: d.assemblage_tiroir });
  if (ANGLE_L.has(type)) c.largeur2 = d.largeur2 || c.largeur;
  if (AVEUGLE.has(type)) Object.assign(c, { largeur_porte: d.largeur_porte, fileur: d.fileur });
  c.mur = mur;
  if (estCoin(c) && !opts.libre) {          // caisson d'angle : dans le coin, au début du mur
    c.coin = 'debut';
    if (!(await ajouterSansDepasser(c, () => insererAuCoin(c)))) { miseAJour(); return; }
    afficherMessage(`${c.repere} posé dans le coin, au début du ${nomMurMin(murDe(c))}. « Coin » dans les réglages pour l'autre bout du mur.`, 'ok');
  } else if (!(await placer(c))) { miseAJour(); return; }
  selection = c.id;
  rendreEdition();
  miseAJour();
}

// Ajoute un caisson d'après un modèle de la bibliothèque (standard ou personnalisé)
async function ajouterModele(valeurs) {
  murChoisi = null; montrerVoletDroit('proprietes');
  const mur = murPourAjout(valeurs.type);
  const c = { ...valeurs, id: nouvelId(), repere: prochainRepere(valeurs.type), mur };
  if (estCoin(c)) c.coin = 'debut';
  if (!(await ajouterSansDepasser(c, estCoin(c) ? () => insererAuCoin(c) : undefined))) { miseAJour(); return; }
  selection = c.id;
  rendreEdition();
  miseAJour();
}

function deplacer(sens) {
  if (estLibre(trouver(selection))) { afficherMessage('Caisson posé librement : glisse-le dans la pièce ou tape ses distances aux murs.'); return; }
  const o = (etat.ouvertures || []).find((x) => x.id === selection);
  if (o) { o.position = Math.max(0, (+o.position || 0) + sens * 100); rendreEdition(); miseAJour(); return; }
  const i = etat.caissons.findIndex((c) => c.id === selection);
  if (i < 0) return;
  const c = etat.caissons[i];
  const rang = (x) => x.type === 'haut' ? 'haut' : 'bas';
  let j = i + sens;
  while (j >= 0 && j < etat.caissons.length &&
         ((etat.caissons[j].mur || 'A') !== (c.mur || 'A') || rang(etat.caissons[j]) !== rang(c))) j += sens;
  if (j < 0 || j >= etat.caissons.length) return;
  [etat.caissons[i], etat.caissons[j]] = [etat.caissons[j], etat.caissons[i]];
  miseAJour();
}

function afficherMessage(texte, genre = '') {
  const m = $('message');
  m.textContent = texte;
  m.className = `message ${genre}`;
  clearTimeout(afficherMessage.t);
  // le temps de lire : plus long pour une erreur ou un long message
  afficherMessage.t = setTimeout(() => m.classList.add('cache'), Math.max(genre === 'err' ? 9000 : 4500, texte.length * 70));
}

// ---------------------------------------------------------------- outil de coupe
const ICONE_OUTIL = {
  scie: '<svg class="ic" viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><circle cx="10" cy="10" r="1.8"/></svg>',
  cnc: '<svg class="ic" viewBox="0 0 20 20"><path d="M7 2h6v5H7zM8.5 7h3l-1 3h-1zM10 10v4M3 16h14"/></svg>',
};
const texteOutil = (o, ep) => o === 'cnc' ? `CNC · fraise ${fmt(ep)} mm` : `Scie à panneaux · disque ${fmt(ep)} mm`;

function rendreOutil(majChampPlans = true) {
  const o = etat.outil === 'cnc' ? 'cnc' : 'scie';
  $('b-outil').innerHTML = ICONE_OUTIL[o];
  $('b-outil').append(o === 'cnc' ? `CNC · fraise ${fmt(etat.epaisseur_outil)} mm` : `Scie · disque ${fmt(etat.epaisseur_outil)} mm`);   // court : tient dans la barre du haut
  $('b-outil').title = `${texteOutil(o, etat.epaisseur_outil)} : cliquer pour changer l'outil de coupe`;
  if (majChampPlans) $('pl-trait').value = etat.epaisseur_outil;
  $('pl-trait-label').textContent = o === 'cnc' ? 'Fraise' : 'Disque';
}

let modeFenetre = 'nouveau';
const outilChoisi = () => document.querySelector('input[name="f-outil"]:checked')?.value || 'scie';

function majFenetreOutil(changementOutil) {
  const o = outilChoisi();
  const info = options.outils[o];
  $('f-ep-label').textContent = o === 'cnc' ? 'Diamètre de la fraise' : 'Épaisseur du disque';
  $('f-aide').textContent = o === 'cnc'
    ? 'Les pièces sont imbriquées librement et espacées du diamètre de la fraise. Rendement souvent meilleur.'
    : 'Chaque coupe traverse le panneau ou la bande, comme sur une scie à panneaux. Le disque enlève son épaisseur à chaque coupe.';
  if (changementOutil) $('f-ep').value = info.epaisseur;
  $('f-erreur').classList.add('cache');
}

function ouvrirFenetre(mode) {
  modeFenetre = mode;
  const nouveau = mode === 'nouveau';
  $('f-titre').textContent = nouveau ? 'Nouveau projet' : 'Outil de coupe';
  $('f-projet').classList.toggle('cache', !nouveau); $('f-depart-bloc').classList.toggle('cache', !nouveau);
  if (nouveau) document.querySelectorAll('input[name="f-depart"]').forEach((r) => { r.checked = r.value === 'releve'; });
  $('f-ok').textContent = nouveau ? 'Créer le projet' : 'Appliquer';
  $('f-nom').value = nouveau ? '' : etat.nom;
  $('f-client').value = nouveau ? '' : etat.client;
  const o = nouveau ? 'scie' : (etat.outil || 'scie');
  document.querySelectorAll('input[name="f-outil"]').forEach((r) => { r.checked = r.value === o; });
  majFenetreOutil(false);
  $('f-ep').value = nouveau ? options.outils.scie.epaisseur : etat.epaisseur_outil;
  $('fenetre').classList.remove('cache');
  (nouveau ? $('f-nom') : $('f-ep')).focus();
}

function fermerFenetre() { $('fenetre').classList.add('cache'); }

function validerFenetre() {
  const o = outilChoisi();
  const ep = Number($('f-ep').value);
  const max = options.outils[o].max;
  if (!$('f-ep').value || !(ep > 0) || ep > max) {
    $('f-erreur').textContent = `Entre une valeur entre 0,1 et ${max} mm.`;
    $('f-erreur').classList.remove('cache');
    $('f-ep').focus();
    return;
  }
  if (modeFenetre === 'nouveau') {
    const deZero = document.querySelector('input[name="f-depart"]:checked')?.value === 'plan2d';
    etat = { ...projetVide(), nom: $('f-nom').value.trim(), client: $('f-client').value.trim(), outil: o, epaisseur_outil: ep };
    if (deZero) Object.assign(etat, { forme: 'libre', a_dessiner: true, piece_fermee: true });   // pièce vide : on dessine les murs
    selection = null; resultat = null; murTravail = 'A';
    remplirEntete(); rendreEdition(); miseAJour(); cadrer('3d'); reinitHistorique();
    if (deZero) {
      document.querySelector('.modes button[data-mode="plan2d"]')?.click();
      commencerMursPlan2D();
      afficherMessage(`Projet créé · ${texteOutil(o, ep)}. Dessine les murs : clique un angle, tape la longueur (mm) puis Entrée, ou clique l'angle suivant.`, 'ok');
    } else {
      afficherMessage(`Projet créé · ${texteOutil(o, ep)}. Commence par le relevé des mesures, puis « Appliquer à la conception ».`, 'ok');
      document.querySelector('.modes button[data-mode="releve"]')?.click();
    }
  } else {
    etat.outil = o; etat.epaisseur_outil = ep;
    rendreOutil(); planifierCalcul();
    afficherMessage(`Outil de coupe : ${texteOutil(o, ep)}.`, 'ok');
  }
  fermerFenetre();
}

function remplirEntete() {
  if (Number(etat.h_pieds) === 100) etat.h_pieds = options?.hauteur_pieds ?? 150;   // ancienne valeur par défaut
  rendreOutil();
  $('p-nom').value = etat.nom; $('p-client').value = etat.client; $('p-chant').checked = !!etat.deduire_chant;
  if (!FORMES[etat.forme] && etat.forme !== 'libre') etat.forme = etat.en_l ? 'L' : 'droit';     // anciens projets
  $('mur-a').value = etat.mur_a; $('mur-b').value = etat.mur_b;
  for (const [id, cle] of Object.entries(CHAMPS_PIECE)) $(id).value = etat[cle] ?? projetVide()[cle];
  $('forme').value = etat.forme; $('ilot').checked = !!etat.ilot; majChampsPiece();
  remplirAmbiance();
  $('h-pieds').value = etat.h_pieds; $('h-comptoir').value = epComptoir(); remplirPlanTravail(); rendreTeinteEnsemble(); $('h-hauts').value = hautDesHauts(); rendreBibliotheque();
}

const CHAMPS_PIECE = { 'mur-c': 'mur_c', 'mur-d': 'mur_d', 'largeur-piece': 'largeur_piece', 'ep-mur': 'epaisseur_mur',
                       'ilot-longueur': 'ilot_longueur', 'ilot-x': 'ilot_x', 'ilot-y': 'ilot_y' };
// ---- éditeur des murs dessinés (panneau Pièce) : longueur et angle de chaque mur, dans l'ordre du dessin
function rendreMursLibres() {
  const z = $('murs-libres');
  const ms = mursLibres();
  const liaison = cotesPiece().find((c) => !c.reel);
  z.innerHTML = `<table class="ml-table"><thead><tr><th>Mur</th><th>Longueur (mm)</th><th title="Angle intérieur avec le mur précédent, mesuré dans la pièce : 90 = angle droit, 135 = pan coupé, 270 = coin rentrant (le mur recule : niche, décrochement)">Angle (°)</th><th></th></tr></thead><tbody>${
    ms.map((m, i) => `<tr data-i="${i}"><td><b>${m.id}</b></td>
      <td><input class="ml-l" type="number" min="100" step="10" value="${m.L}"></td>
      <td>${i === 0 ? '<span class="ml-dep" title="Premier mur du dessin">départ</span>' : `<input class="ml-a" type="number" min="10" max="350" step="0.5" value="${m.angle}">`}</td>
      <td>${m.id === 'A' ? '' : '<button type="button" class="dv-suppr ml-x" title="Retirer ce mur">×</button>'}</td></tr>`).join('')
  }</tbody></table>
  <div class="ml-boutons"><button type="button" class="dv-ajouter" id="ml-avant">+ Mur au début</button>
  <button type="button" class="dv-ajouter" id="ml-apres">+ Mur à la fin</button></div>
  <p class="tf-aide">${liaison ? `Mur de liaison (pièce fermée) : ${fmt(liaison.L)} mm. ` : ''}Dans le Plan 2D, glisse les points ronds des angles pour dessiner à la souris.</p>`;
  const appliquer = (liste) => {
    etat.murs_libres = liste;
    ramenerSurMursActifs(); rendreMursLibres(); rendreEdition(); miseAJour();
  };
  z.querySelectorAll('tr[data-i]').forEach((tr) => {
    const i = +tr.dataset.i;
    tr.querySelector('.ml-l').addEventListener('change', (e) => { const l = mursLibres(); l[i].L = Math.max(100, +e.target.value || 100); appliquer(l); });
    tr.querySelector('.ml-a')?.addEventListener('change', (e) => { const l = mursLibres(); l[i].angle = Math.min(350, Math.max(10, +e.target.value || 90)); appliquer(l); });
    tr.querySelector('.ml-x')?.addEventListener('click', () => {
      const l = mursLibres(); const id = l[i].id;
      l.splice(i, 1);
      etat.murs_libres = l;
      afficherMessage(`Mur ${id} retiré : ce qui était dessus passe sur le mur A.`);
      appliquer(l);
    });
  });
  const lettre = () => [...LETTRES].find((x) => !ms.some((m) => m.id === x));
  $('ml-apres').addEventListener('click', () => { const id = lettre(); if (!id) return afficherMessage('8 murs au plus.'); appliquer([...mursLibres(), { id, L: 1500, angle: 90 }]); });
  $('ml-avant').addEventListener('click', () => {
    const id = lettre(); if (!id) return afficherMessage('8 murs au plus.');
    const l = mursLibres();
    if (l[0]) l[0].angle = 90;             // angle entre le nouveau premier mur et l'ancien
    appliquer([{ id, L: 1500, angle: 90 }, ...l]);
  });
}

// Glisser un angle de la pièce dessinée dans le Plan 2D (pas de 10 mm ; aimant 45° sauf avec Alt)
function deplacerSommet(k, p, sansAimant = false) {
  const ms = mursLibres(), ids = ms.map((m) => m.id), iA = ids.indexOf('A');
  const V = sommetsLibres();
  if (k === iA || k < 0 || k >= V.length) return false;                // le début du mur A ne bouge pas
  let q = [Math.round(p[0] / 10) * 10, Math.round(p[1] / 10) * 10];
  if (k === iA + 1) q = [Math.max(100, q[0]), 0];                       // le mur A reste droit (il sert de repère)
  else if (!sansAimant) {
    const ref = k > iA ? V[k - 1] : V[k + 1];                             // le côté du mur A ne bouge pas
    const d = [q[0] - ref[0], q[1] - ref[1]], L = Math.hypot(d[0], d[1]);
    const a = Math.atan2(d[1], d[0]), pas = Math.PI / 4, ar = Math.round(a / pas) * pas;
    if (L > 50 && Math.abs(a - ar) < 5 * Math.PI / 180) {
      const Lr = Math.round(L / 10) * 10;
      q = [Math.round(ref[0] + Math.cos(ar) * Lr), Math.round(ref[1] + Math.sin(ar) * Lr)];
    }
  }
  if (q[0] === V[k][0] && q[1] === V[k][1]) return false;
  V[k] = q;
  const neuf = mursDepuisSommets(V, ids);
  if (neuf.some((m) => m.L < 100)) return false;
  etat.murs_libres = neuf;
  implanter(); rendreListe();
  return true;
}

// Passage d'une forme toute faite à « Dessinée » : mêmes murs, mêmes places dans la pièce.
// Les murs qui changent de sens (B à gauche, D en face) ont leurs éléments retournés.
function inverserElementsDuMur(id, L) {
  for (const o of etat.ouvertures || []) if (o.mur === id) o.position = Math.max(0, Math.round(L - (+o.position || 0) - (+o.largeur || 0)));
  const idx = etat.caissons.map((c, i) => [c, i]).filter(([c]) => !estLibre(c) && c.mur === id);
  const ordre = idx.map(([c]) => c).reverse();
  idx.forEach(([, i], k) => { etat.caissons[i] = ordre[k]; });
  // même place qu'avant, mesurée depuis l'autre bout : l'espace libre devant chaque caisson est recalculé
  for (const rang of ['bas', 'haut']) {
    let fin = 0;
    for (const c of ordre.filter((x) => rangDe(x) === rang)) {
      const pl = implant.places[c.id];
      if (!pl) { c.ecart = 0; continue; }
      const debut = L - pl.x - pl.w;
      c.ecart = Math.max(0, Math.round(debut - fin));
      fin = debut + (+c.largeur || 0);
    }
  }
}
function convertirEnLibre(ancienne) {
  const la = +etat.mur_a || 3600, mb = +etat.mur_b || 2400, mc = +etat.mur_c || 2400, P = +etat.largeur_piece || 2400;
  if (ancienne === 'L' || ancienne === 'U') {
    etat.murs_libres = [{ id: 'B', L: mb, angle: 90 }, { id: 'A', L: la, angle: 90 }, ...(ancienne === 'U' ? [{ id: 'C', L: mc, angle: 90 }] : [])];
    inverserElementsDuMur('B', mb);
  } else if (ancienne === 'parallele') {
    etat.murs_libres = [{ id: 'A', L: la, angle: 90 }, { id: 'C', L: P, angle: 90 }, { id: 'D', L: la, angle: 90 }];
    inverserElementsDuMur('D', la);
  } else {
    etat.murs_libres = [{ id: 'A', L: la, angle: 90 }];
  }
}

function majChampsPiece() {
  const f = forme();
  rendreMursRetires();
  $('lbl-mur-a').classList.toggle('cache', f === 'libre');
  $('murs-libres').classList.toggle('cache', f !== 'libre');
  if (f === 'libre') rendreMursLibres();
  $('lbl-mur-b').classList.toggle('cache', !['L', 'U'].includes(f));
  $('lbl-mur-c').classList.toggle('cache', f !== 'U');
  $('lbl-mur-d').classList.toggle('cache', f !== 'parallele');
  $('lbl-largeur-piece').classList.toggle('cache', f === 'libre' || (f !== 'parallele' && !pieceFermee()));
  $('lbl-largeur-piece').firstChild.textContent = f === 'parallele' ? 'Entre A et D (mm)' : 'Profondeur de la pièce (mm)';
  $('lbl-largeur-piece').title = f === 'parallele' ? 'Distance entre la face du mur A et la face du mur D'
    : 'Distance entre la face du mur A et le mur d\'en face (mur de liaison)';
  $('piece-fermee').checked = pieceFermee();
  $('lbl-ilot').classList.toggle('cache', f !== 'U');           // îlot : seulement avec la cuisine en U
  $('ilot').checked = ilotActif();
  $('champs-ilot').classList.toggle('cache', !ilotActif());
  etat.en_l = f !== 'droit';                 // compatibilité avec les anciens fichiers
}

// Un élément resté sur un mur qui n'existe plus revient sur le mur A
// ---- outils de dessin du Plan 2D
// Murs tracés au crayon : points du plan (mm) → pièce « dessinée ». Le tracé est remis dans le sens du
// logiciel (pièce à droite des murs) ; pour une pièce fermée, le mur le plus « horizontal » du haut devient A.
function mursDessines(points, ferme) {
  let V = points.map((q) => [Math.round(q[0]), Math.round(q[1])]);
  if (ferme) V = V.slice(0, -1);                          // le dernier point = le premier
  const n = V.length;
  let aire = 0;
  for (let i = 0; i < n; i++) { const a = V[i], b = V[(i + 1) % n]; aire += a[0] * b[1] - b[0] * a[1]; }
  if (aire < 0) V.reverse();
  // le mur le plus « horizontal vers la droite » (puis le plus haut) devient A : le dessin ne tourne pas
  const nbS = ferme ? n : n - 1;
  let k = 0, note = -Infinity;
  for (let i = 0; i < nbS; i++) {
    const p = V[i], q = V[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const s = (q[0] - p[0]) / L - (p[1] + q[1]) / 2 / 1e5;
    if (s > note + 1e-9) { note = s; k = i; }
  }
  if (ferme) { V = [...V.slice(k), ...V.slice(0, k)]; V.push([...V[0]]); k = 0; }
  const nb = V.length - 1;
  if (nb < 1) return false;
  if (nb > LETTRES.length) { afficherMessage(`Au plus ${LETTRES.length} murs : le tracé en a ${nb}.`, 'err'); return false; }
  const autres = LETTRES.slice(1, nb).split('');
  const ids = Array.from({ length: nb }, (_, i) => (i === k ? 'A' : autres.shift()));
  const ms = mursDepuisSommets(V, ids);
  if (ms.some((m) => m.L < 100)) { afficherMessage('Un mur fait moins de 100 mm : retrace en espaçant les points.', 'err'); return false; }
  // le logiciel pose le début du mur A en (0, 0), mur A vers la droite : annotations et caissons libres suivent
  const O = V[k], th = Math.atan2(V[k + 1][1] - O[1], V[k + 1][0] - O[0]), cs = Math.cos(-th), sn = Math.sin(-th);
  const vers = (q) => { const x = q[0] - O[0], y = q[1] - O[1]; return [Math.round(x * cs - y * sn), Math.round(x * sn + y * cs)]; };
  for (const an of etat.annotations || []) an.p = an.p.map(vers);
  const quart = Math.abs(th / (Math.PI / 2) - Math.round(th / (Math.PI / 2))) < 0.01;
  for (const c of etat.caissons) if (estLibre(c)) {
    [c.libre.x, c.libre.z] = vers([c.libre.x, c.libre.z]);
    if (quart) c.libre.rot = ROT((+c.libre.rot || 0) - Math.round(th * 180 / Math.PI));
  }
  etat.forme = 'libre'; etat.murs_libres = ms; etat.piece_fermee = !!ferme; etat.ilot = false;
  delete etat.a_dessiner; etat.murs_retires = []; murTravail = 'A';
  $('forme').value = 'libre';
  majChampsPiece(); ramenerSurMursActifs(); rendreEdition(); miseAJour(); cadrer('3d');
  afficherMessage(`${nb} mur(s) dessiné(s)${ferme ? ', pièce fermée' : ''}. Les longueurs et les angles se corrigent dans le panneau Pièce.`, 'ok');
  return true;
}
// Pose d'un caisson à l'endroit cliqué du Plan 2D : contre un mur (cible = { mur, le_long }) ou libre au sol (point)
async function poserCaissonPlan(type, cible, point) {
  const avant = new Set(etat.caissons.map((c) => c.id));
  await ajouter(type, null, cible ? { mur: cible.mur } : { libre: point });
  const c = etat.caissons.find((x) => !avant.has(x.id));
  if (!c) return;
  if (cible && !estLibre(c) && !estCoin(c)) {
    implanter();
    glisserProtege(c, murDe(c), cible.le_long, {});       // au plus près du clic, sans jamais dépasser le mur
  }
  selection = c.id; rendreEdition(); miseAJour();
}

function ramenerSurMursActifs() {
  for (const el of tousElements()) if (el.mur && el.mur !== murDe(el) && !(estLibre(el) && el.mur === 'libre')) el.mur = 'A';
  for (const o of etat.ouvertures || []) if (o.mur === 'I') o.mur = 'A';
}

async function rafraichirProjets() {
  try {
    const noms = await appel('/api/projets');
    const s = $('b-ouvrir');
    s.innerHTML = '<option value="">Ouvrir…</option>';
    for (const n of noms) s.add(new Option(n.replaceAll('_', ' '), n));
  } catch (e) { /* pas grave */ }
}

function lier() {
  const champsEtat = { 'p-nom': 'nom', 'p-client': 'client', 'mur-a': 'mur_a', 'mur-b': 'mur_b',
                       'h-pieds': 'h_pieds', ...CHAMPS_PIECE };
  for (const [id, cle] of Object.entries(champsEtat)) {
    $(id).addEventListener('input', (e) => {
      etat[cle] = e.target.type === 'number' ? Number(e.target.value) : e.target.value;
      if (cle === 'h_pieds') $('h-hauts').value = hautDesHauts();
      miseAJour();
    });
  }
  $('p-chant').addEventListener('change', (e) => { etat.deduire_chant = e.target.checked; planifierCalcul(); });
  $('pt-ep').addEventListener('change', (e) => {
    etat.epaisseur_plan = Number(e.target.value);
    $('h-comptoir').value = epComptoir(); $('h-hauts').value = hautDesHauts(); miseAJour();
  });
  $('pt-type').addEventListener('change', (e) => { etat.plan_travail = e.target.value; remplirPlanTravail(); $('h-hauts').value = hautDesHauts(); miseAJour(); });

  $('forme').addEventListener('change', (e) => {
    const ancienne = forme();
    etat.forme = e.target.value;
    if (mursRetires().size) { etat.murs_retires = []; murChoisi = null; }   // nouvelle forme : tous ses murs
    if (etat.forme === 'libre' && ancienne !== 'libre') {
      convertirEnLibre(ancienne);
      afficherMessage('Pièce dessinée : change la longueur et l\'angle de chaque mur, ou glisse les angles dans le Plan 2D.', 'ok');
    }
    if (etat.ilot && etat.forme !== 'U') {
      const n = etat.caissons.filter((c) => c.mur === 'I').length;
      etat.ilot = false;
      if (n) afficherMessage(`L'îlot va avec la cuisine en U : ses ${n} élément(s) passent sur le mur A.`);
    }
    if (etat.forme === 'parallele' && !(+etat.mur_d)) etat.mur_d = etat.mur_a;
    majChampsPiece(); ramenerSurMursActifs();
    rendreEdition(); miseAJour(); cadrer('3d');
  });
  $('piece-fermee').addEventListener('change', (e) => {
    etat.piece_fermee = e.target.checked;
    if (etat.piece_fermee && forme() !== 'parallele') {    // profondeur par défaut : au moins les murs B et C
      const { P } = dimensionsPiece();
      if (!(+etat.largeur_piece) || +etat.largeur_piece < P) etat.largeur_piece = P;
      $('largeur-piece').value = etat.largeur_piece;
    }
    majChampsPiece(); miseAJour(); cadrer('3d');
  });
  $('ilot').addEventListener('change', (e) => {
    etat.ilot = e.target.checked;
    if (etat.ilot) {             // îlot centré entre les murs B et C, à 1 200 mm des caissons du mur A (passage minimum)
      const L = +etat.ilot_longueur || 1800;
      etat.ilot_x = Math.max(0, Math.round(((+etat.mur_a || 0) - L) / 2 / 10) * 10);
      const basA = etat.caissons.filter((c) => murDe(c) === 'A' && RANG_BAS.has(c.type));
      const fondA = Math.max(560, ...basA.map((c) => +c.profondeur || 0)) + epComptoirDebord();
      etat.ilot_y = Math.round((fondA + PASSAGE_ILOT) / 10) * 10;
      $('ilot-x').value = etat.ilot_x; $('ilot-y').value = etat.ilot_y;
    }
    majChampsPiece(); ramenerSurMursActifs();
    rendreEdition(); miseAJour(); cadrer('3d');
  });
  document.querySelectorAll('.tuile[data-type]').forEach((b) => b.addEventListener('click', () => ajouter(b.dataset.type)));
  // listes déroulantes (barre de gauche) : « Équipements ▾ » (évier + électroménager) et « Ouvertures ▾ »
  const fermerMenus = () => document.querySelectorAll('[data-menu]').forEach((bt) => {
    $(bt.dataset.menu).classList.add('cache'); bt.setAttribute('aria-expanded', 'false');
  });
  document.querySelectorAll('[data-menu]').forEach((bouton) => {
    const menu = $(bouton.dataset.menu);
    bouton.addEventListener('click', (e) => {
      e.stopPropagation();
      const ouvrir = menu.classList.contains('cache');
      fermerMenus();
      if (!ouvrir) return;
      const r = bouton.getBoundingClientRect();
      if (bouton.closest('.outils-conception')) { menu.style.left = `${r.right + 6}px`; menu.style.top = `${r.top}px`; }   // barre de gauche : s'ouvre à droite
      else { menu.style.left = `${r.left}px`; menu.style.top = `${r.bottom + 4}px`; }
      menu.classList.remove('cache'); bouton.setAttribute('aria-expanded', 'true');
      const m = menu.getBoundingClientRect();                // reste dans l'écran (menus de droite)
      if (m.right > window.innerWidth - 8) menu.style.left = `${Math.max(8, window.innerWidth - 8 - m.width)}px`;
      if (m.bottom > window.innerHeight - 8) menu.style.top = `${Math.max(8, r.top - 4 - m.height)}px`;
      menu.querySelector('button')?.focus();
    });
    menu.querySelectorAll('button[data-ajout]').forEach((b) => b.addEventListener('click', () => { fermerMenus(); ajouter(b.dataset.ajout, b.dataset.modele); }));
    menu.querySelectorAll('button[role="menuitem"]:not([data-ajout])').forEach((b) => b.addEventListener('click', () => setTimeout(fermerMenus, 0)));
  });
  $('b-menu-tarifs').addEventListener('click', () => $('dv-tarifs').click());
  $('b-menu-outil').addEventListener('click', () => ouvrirFenetre('outil'));
  document.addEventListener('click', (e) => { if (!e.target.closest('.menu-electro')) fermerMenus(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermerMenus(); });
  $('ed-gauche').addEventListener('click', () => deplacer(-1));
  $('ed-droite').addEventListener('click', () => deplacer(1));
  $('ed-supprimer').addEventListener('click', supprimerSelection);
  $('b-annuler').addEventListener('click', () => restaurerHistorique(-1));
  $('b-retablir').addEventListener('click', () => restaurerHistorique(1));
  document.addEventListener('keydown', raccourcisClavier);
  $('ed-modele').addEventListener('click', () => ouvrirBibliotheque(true));
  $('ed-tourner').addEventListener('click', () => { if (selection) tournerCaisson(selection); });
  $('ed-dupliquer').addEventListener('click', async () => {
    const el = trouver(selection);
    if (!el) return;
    const liste = listeDe(el);
    const i = liste.indexOf(el);
    const copie = { ...el, id: nouvelId(), repere: prochainRepere(el.type) };
    if (estHeberge(el)) {                       // appareil encastré : la copie va dans le même caisson (au-dessus)
      const h = trouver(el.hote);
      if (placeAppareil(el) === 'dedans' && h) copie.niche_y = nicheParDefaut(copie, h);
      etat.caissons.push(copie);
      selection = copie.id; rendreEdition(); miseAJour();
      return;
    }
    if (OUV.has(el.type)) { copie.position = (+el.position || 0) + (+el.largeur || 0) + 300; liste.splice(i + 1, 0, copie); }
    else if (estLibre(el)) {                    // posé au sol : la copie se pose à côté, même orientation
      copie.libre = { ...el.libre };
      etat.caissons.splice(etat.caissons.indexOf(el) + 1, 0, copie);
      const e0 = empreinte(el);
      poserLibre(copie, el.libre.x + (e0.x1 - e0.x0) + 20, el.libre.z);
    }
    else if (!(await ajouterSansDepasser(copie, () => etat.caissons.splice(etat.caissons.indexOf(trouver(el.id)) + 1, 0, copie)))) { miseAJour(); return; }
    for (const a of etat.caissons.filter((x) => x.hote === el.id)) {   // ses appareils encastrés sont copiés avec lui
      etat.caissons.push({ ...a, id: nouvelId(), repere: prochainRepere(a.type), hote: copie.id });
    }
    selection = copie.id; rendreEdition(); miseAJour();
  });
  document.querySelectorAll('.vues button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.vues button').forEach((x) => x.classList.toggle('actif', x === b));
    cadrer(b.dataset.vue);
  }));
  document.querySelectorAll('.modes button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.modes button').forEach((x) => x.classList.toggle('actif', x === b));
    montrerPlans(b.dataset.mode === 'plans');
    montrerRapport(b.dataset.mode === 'rapport');
    montrerDevis(b.dataset.mode === 'devis');
    montrerReleve(b.dataset.mode === 'releve');
    document.body.classList.toggle('mode-releve', b.dataset.mode === 'releve');
    montrerPlan2D(b.dataset.mode === 'plan2d');
    document.body.classList.toggle('mode-plans', b.dataset.mode === 'plans');
    document.body.classList.toggle('mode-rapport', b.dataset.mode === 'rapport' || b.dataset.mode === 'devis');
    document.body.classList.toggle('mode-2d', b.dataset.mode === 'plan2d');
  }));
  document.querySelectorAll('.onglets button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.onglets button').forEach((x) => x.classList.toggle('actif', x === b));
    document.querySelectorAll('.onglet').forEach((o) => o.classList.toggle('cache', o.id !== `o-${b.dataset.onglet}`));
    rendreBibliotheque();
  }));
  document.querySelectorAll('.onglets-droite button').forEach((b) => b.addEventListener('click', () => montrerVoletDroit(b.dataset.pd)));
  $('b-nouveau').addEventListener('click', () => {
    if (etat.caissons.length && !window.confirm('Commencer un nouveau projet ? Ce qui n\'est pas enregistré sera perdu.')) return;
    ouvrirFenetre('nouveau');
  });
  $('b-outil').addEventListener('click', () => ouvrirFenetre('outil'));
  $('b-milieux').addEventListener('click', () => {
    afficherMilieux = !afficherMilieux;
    $('b-milieux').classList.toggle('actif', afficherMilieux);
    reconstruire3D(); rafraichirPlan2D();
  });
  $('b-cotes').addEventListener('click', () => {
    afficherCotes = !afficherCotes;
    $('b-cotes').classList.toggle('actif', afficherCotes);
    reconstruire3D();
  });
  $('b-ouvrir-tout').addEventListener('click', () => {
    toutOuvert = !toutOuvert;
    if (!toutOuvert) ouverts.clear();
    majBoutonOuvrir();
  });
  document.querySelectorAll('input[name="f-outil"]').forEach((r) => r.addEventListener('change', () => majFenetreOutil(true)));
  $('f-ep').addEventListener('input', () => $('f-erreur').classList.add('cache'));
  $('f-ep').addEventListener('keydown', (e) => { if (e.key === 'Enter') validerFenetre(); });
  $('f-ok').addEventListener('click', validerFenetre);
  $('f-annuler').addEventListener('click', fermerFenetre);
  $('fenetre').addEventListener('keydown', (e) => { if (e.key === 'Escape') fermerFenetre(); });
  $('b-sauver').addEventListener('click', async () => {
    if (!etat.nom.trim()) { afficherMessage('Donne un nom au projet avant de l\'enregistrer.', 'err'); $('p-nom').focus(); return; }
    try {
      const r = await appel('/api/sauver', etat);
      afficherMessage(`Projet enregistré (${r.fichier}).`, 'ok');
      rafraichirProjets();
    } catch (e) { afficherMessage(`Enregistrement impossible : ${e.message}`, 'err'); }
  });
  $('b-ouvrir').addEventListener('change', async (e) => {
    const nom = e.target.value;
    e.target.value = '';
    if (!nom) return;
    try {
      etat = { ...projetVide(), ...(await appel(`/api/projet?nom=${encodeURIComponent(nom)}`)) };
      selection = null; remplirEntete(); rendreEdition(); miseAJour(); cadrer('3d'); rafraichirReleve(); reinitHistorique();
      afficherMessage(`Projet « ${etat.nom} » ouvert.`, 'ok');
    } catch (err) { afficherMessage(`Ouverture impossible : ${err.message}`, 'err'); }
  });
  $('b-cnc').addEventListener('click', () => {
    if (!etat.caissons.some((c) => !EQUIP.has(c.type))) { afficherMessage('Fichier CNC : le projet ne contient aucun caisson à fabriquer.', 'err'); return; }
    if (resultat?.bloque) {
      const errs = resultat.controles.filter((m) => m.niveau === 'ERREUR').map((m) => `• ${m.caisson} : ${m.texte}`);
      afficherMessage(`Fichier CNC bloqué, à corriger d'abord (onglet Contrôles) :\n${errs.join('\n')}`, 'err');
      return;
    }
    telechargerCnc($('b-cnc'), (m) => afficherMessage(m, 'err'), (m) => afficherMessage(m, 'ok'));
  });
  $('b-exporter').addEventListener('click', async () => {
    if (!etat.nom.trim()) { afficherMessage('Donne un nom au projet avant d\'exporter.', 'err'); $('p-nom').focus(); return; }
    if (!etat.caissons.length) { afficherMessage('Le projet ne contient aucun caisson.', 'err'); return; }
    if (resultat?.bloque) {
      const errs = resultat.controles.filter((m) => m.niveau === 'ERREUR').map((m) => `• ${m.caisson} : ${m.texte}`);
      afficherMessage(`Export bloqué, à corriger d'abord :\n${errs.join('\n')}`, 'err');
      return;
    }
    try {
      const r = await appel('/api/exporter', donneesProjet());
      afficherMessage(`Fichiers créés dans :\n${r.dossier}\n(${r.fichiers.join(', ')})`
        + (r.avertissement ? `\n\nAttention : ${r.avertissement}` : ''), r.avertissement ? 'err' : 'ok');
    } catch (e) { afficherMessage(e.message, 'err'); }
  });
}

// ---------------------------------------------------------------- démarrage
async function demarrer() {
  surveillerIcones();             // une icône devant le texte de chaque action (règle d'interface)
  try { await Promise.all([document.fonts.load('600 30px Manrope'), document.fonts.load('700 58px Manrope'), document.fonts.load('400 14px Manrope'), document.fonts.load('400 14px Inter'), document.fonts.load('600 14px Inter')]); } catch (e) { /* police système en attendant */ }
  try {
    options = await appel('/api/options');
  } catch (e) {
    afficherMessage('Le moteur de calcul ne répond pas. Relance le logiciel avec « Lancer le logiciel ».', 'err');
    return;
  }
  let repris = false;
  try {
    const sauve = JSON.parse(localStorage.getItem(CLE_LOCALE) || 'null');
    if (sauve && Array.isArray(sauve.caissons)) { etat = { ...projetVide(), ...sauve }; repris = true; }
  } catch (e) { /* rien à reprendre */ }
  initDisposition();
  lier();
  brancherOutils3D();
  initRapport();
  initDevis({
    etat: () => etat,
    donnees: () => donneesProjet(),               // envoyé au serveur : avec les obstacles (encoches)
    changer: () => planifierCalcul(),              // enregistré avec le projet et annulable (Ctrl+Z)
    message: afficherMessage,
    options: () => options,
  });
  initReleve({
    etat: () => etat,
    sauverLocal: () => {
      try { localStorage.setItem(CLE_LOCALE, JSON.stringify(etat)); } catch (e) { /* rien */ }
      planifierHistorique();                   // le relevé s'annule aussi
      clearTimeout(minuterieReleve);           // les repères du relevé suivent en 3D et en Plan 2D
      minuterieReleve = setTimeout(() => { implanter(); rendreListe(); reconstruire3D(); rendreControles(); }, 300);
    },
    nouvelId, prochainRepere, message: afficherMessage,
    appliquer: () => { selection = null; remplirEntete(); rendreEdition(); miseAJour(); cadrer('3d'); },
  });
  initBibliotheque({
    ajouter: ajouterModele,
    selectionCaisson: () => { const c = trouver(selection); return c && MODELISABLES.includes(c.type) ? c : null; },
    message: afficherMessage,
  });
  initPlan2D({
    lire: () => ({
      etat, implant, selection, murChoisi, niveau: niveauCaisson, jeu: resultat?.jeu_facade ?? 3,
      geometrie: (rep) => resultat?.geometrie?.[rep], hautDesHauts, epComptoir,
      couleurPlan: couleurComptoir(), debordPlan: options?.debord_plan ?? 20,
      hauteurBas: options?.types_caisson?.bas?.hauteur ?? 720, hauteurHaut: options?.types_caisson?.haut?.hauteur ?? 720,
      murs: etat.a_dessiner ? [] : mursActifs(), geom: geomMur, murDe, cadre: cadrePiece(), points: pointsReleve(), dims: dimensionsPiece(),
      cotesPiece: etat.a_dessiner ? [] : cotesPiece(), mursOuv: mursOuv(), boiteObstacle,
      sol: { url: imageSol(etat.sol), taille: tailleSol(), angle: defSol().type === 'beton' ? 0 : angleSol() },
      ...(() => {                    // axes (milieux) des murs : celui du mur de travail toujours, les autres sur demande
        const mt = murTravailValide();
        const axes = etat.a_dessiner ? [] : mursPiece().map((m) => ({ mur: m, L: implant.murs[m]?.longueur ?? geomMur(m).L, travail: m === mt,
          bas: decalageFile(m, 'bas')?.decalage ?? null, haut: decalageFile(m, 'haut')?.decalage ?? null }));
        return { axes, milieux: axes.filter((a) => a.travail || afficherMilieux), murTravail: mt };
      })(),
      aDessiner: !!etat.a_dessiner, mursPieceListe: mursPiece(),
      epMur: epMur(), hauteurMurs: hauteurMurs(), motifPlan: motifPlanImage(),
      libre: forme() === 'libre' ? { sommets: sommetsLibres(), iA: mursLibres().findIndex((m) => m.id === 'A') } : null,
    }),
    trouver,
    glisserVers: (el, mur, centre) => (estHeberge(el) ? false : OUV.has(el.type) ? glisserVers(el, mur, centre) : glisserProtege(el, mur, centre, glisser2d)),
    deplacerSommet,
    finSommet: () => { rendreMursLibres(); rendreEdition(); miseAJour(); },
    glisserLibre: (el, x, z) => { if (estHeberge(el)) return false; glisser2d.refusCible = null; const a = detacher(el); return poserLibre(el, x, z) || a; },
    apercu: () => { implanter(); rendreListe(); },
    fin: (id) => {
      selection = id;
      if (!finirCopie()) { glisser2d = {}; rendreEdition(); miseAJour(); return; }
      const el = trouver(id);
      if (glisser2d.refusCible && el) { proposerLargeurApresGlisser(el, glisser2d, () => { glisser2d = {}; rendreEdition(); miseAJour(); }); return; }
      glisser2d = {}; rendreEdition(); miseAJour();
    },
    selectionner,
    selectionnerMur,
    copierPourGlisser,
    choisirMurTravail: (m) => { if (choisirMurTravail(m)) rafraichirPlan2D(); },
    changer: () => { planifierCalcul(); },
    auSol: (el, p) => !estHeberge(el) && auSol(el, p),
    tourner: (id) => tournerCaisson(id),
    // distances entre un caisson et ses voisins (ou les murs), pour les coter en Plan 2D
    distances: (id) => {
      const c = trouver(id);
      if (!c || OUV.has(c.type)) return [];
      if (estLibre(c)) return distancesLibre(c).map((r) => ({ ...r, libre: true }));
      return distancesElement(c).filter((r) => r.horiz && !r.chevauche);
    },
    // Élévation : glisser un obstacle vers le haut ou le bas (il passe « à une hauteur précise »)
    hauteurObstacle: (o, bas) => {
      const b = boiteObstacle(o), h = b.y1 - b.y0, H = hauteurMurs();
      if (h >= H - 10) return false;                       // poteau du sol au plafond : rien à monter
      const v = Math.round(Math.min(Math.max(0, bas), H - h) / 10) * 10;
      if (obstacleLibreV(o) && +o.bas === v) return false;
      if (!obstacleLibreV(o) && Math.abs(v - b.y0) < 20) return false;   // petit tremblement : on ne détache pas
      o.libre_v = '1'; o.bas = v;
      return true;
    },
    mursDessines,
    poserCaisson: poserCaissonPlan,
  });
  // angle de vue de la 3D (champ de vision), gardé d'une séance à l'autre
  const angle = $('angle-vue');
  try { angle.value = localStorage.getItem('cuisine3d-angle') || angle.value; } catch (e) { /* rien */ }
  const appliquerAngle = () => {
    // grand angle : la caméra se rapproche pour garder la cuisine à la même taille,
    // on voit donc plus large autour (comme un objectif grand angle)
    const ancien = camera.fov, nouveau = Number(angle.value);
    const k = Math.tan((ancien * Math.PI) / 360) / Math.tan((nouveau * Math.PI) / 360);
    const v = camera.position.clone().sub(controles.target).multiplyScalar(k);
    camera.position.copy(controles.target).add(v);
    camera.fov = nouveau; camera.updateProjectionMatrix();
    $('angle-valeur').textContent = `${angle.value}°`;
    try { localStorage.setItem('cuisine3d-angle', angle.value); } catch (e) { /* rien */ }
  };
  angle.addEventListener('input', appliquerAngle);
  appliquerAngle();
  $('qualite-3d').value = qualite;
  appliquerQualite();
  $('qualite-3d').addEventListener('change', (e) => {
    qualite = e.target.value;
    try { localStorage.setItem('cuisine3d-qualite', qualite); } catch (err) { /* rien */ }
    appliquerQualite(); redimensionner(); reconstruire3D();
    afficherMessage(`Qualité 3D : ${QUALITES[qualite].nom}.`, 'ok');
  });
  initPlans(() => donneesProjet(), (v) => { etat.epaisseur_outil = v === '' ? '' : Number(v); rendreOutil(false); planifierCalcul(); });
  remplirEntete();
  redimensionner();
  miseAJour();
  cadrer('3d');
  rafraichirProjets();
  reinitHistorique();
  if (!repris) ouvrirFenetre('nouveau');   // premier lancement : on commence par créer le projet
}
demarrer();
