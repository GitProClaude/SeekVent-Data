// Fabrique events.json, la liste que lit l'appli Seekvent :
// soirées OpenAgenda/Shotgun (data/oa.json) + soirées Instagram (data/ig.json),
// celles qui ne sont pas finies et commencent dans les 32 jours, sans les messes.
import fs from 'node:fs';
import { readJSON, writeJSON, sansAcc, CULTE } from './common.mjs';
import { categorie } from './categorie.mjs';

const typeLieu = new Map(readJSON('lieux.json', []).map(l => [sansAcc(l.nom || ''), l.type_lieu || '']));

// « Les Cadeaux du Cœur - Acte 2 Théâtre, Lyon » -> « Les Cadeaux du Cœur » : on enlève le lieu, la ville ou « Tournée » répétés à la fin du titre.
const MOTS_VIDES = new Set(['le', 'la', 'les', 'de', 'du', 'des', 'salle', 'theatre', 'espace', 'centre', 'lyon', 'l']);
function titrePropre(titre = '', lieu = '') {
  let t = String(titre).trim();
  const motsLieu = sansAcc(lieu).split(/[^a-z0-9]+/).filter(m => m.length >= 3 && !MOTS_VIDES.has(m));
  for (let i = 0; i < 3; i++) {
    const m = t.match(/^(.{6,}?)\s+[-–—|]\s+([^-–—|]+)$/);
    if (!m) break;
    const fin = sansAcc(m[2]).trim();
    const parleDuLieu = motsLieu.some(w => fin.includes(w));
    if (parleDuLieu || /^(lyon|tournee|en tournee|.*,\s*lyon)$/.test(fin)) t = m[1].trim(); else break;
  }
  return t;
}
// Remet l'espace manquant entre deux phrases collées (« ThéâtrePlongez », « duCœur »).
const texteAere = (s = '') => String(s).replace(/([a-zà-ÿ.!?»”)])([A-ZÀ-ÖØ-ÞŒ])(?=[a-zà-ÿœæ])/g, '$1 $2');

// Erreurs repérées à la main (audit du 23/12) : horaires précisés, ou sorties à ne pas montrer.
const CORRECTIONS = { 'Night Club 23:59 Nouvel An - 12H Marathon': { debut: '2026-12-31T22:59:00.000Z', fin: '2027-01-01T10:59:00.000Z' } };
const MASQUES = /^(Amandine Lourdel . Renversée|JACKPOT . Pop-up vintage)/; // L'Olympia est à Paris ; publicité pour une friperie
const H = 3600e3;
function corriger(r) {
  r = { ...r, ...(CORRECTIONS[r.titre] || {}) };
  // Fin inconnue sur Instagram : le robot mettait 5 h partout. Un spectacle dure plutôt 2 h, un concert 3 h.
  const duree = new Date(r.fin) - new Date(r.debut);
  if (/^ig-/.test(r.uid) && duree === 5 * H && (r.categorie === 'spectacle' || r.categorie === 'concert')) r.fin = new Date(new Date(r.debut).getTime() + (r.categorie === 'spectacle' ? 2 : 3) * H).toISOString();
  // Entrée gratuite écrite dans le post mais pas dans le prix.
  if (!r.prix && /entr[ée]e (gratuite|libre) (toute la (nuit|soir[ée]e)|pour tous)/i.test((r.texte_long || '') + ' ' + (r.resume_brut || ''))) r.prix = 'Gratuit';
  return r;
}
// Une exposition ouverte en journée n'est pas une sortie du soir.
const expo = r => /\bexposition\b/i.test(r.texte_long || '') && /^oa-/.test(r.uid) && heureParis(r.debut) < 12;
// « THEATRE A L'OUEST - LYON » -> « Théâtre à l'Ouest », « 69005, LYON, LYON » -> « 69005 Lyon ».
const ACCENTS = { theatre: 'théâtre', releve: 'relève', cathedrale: 'cathédrale', mutualite: 'mutualité', montee: 'montée', decines: 'décines', hopital: 'hôpital' };
const PETITS = new Set(['le', 'la', 'les', 'de', 'du', 'des', 'et', 'en', 'sur', 'au', 'aux', 'a', 'd', 'l', 'mont']);
const casse = s => String(s).toLowerCase().replace(/[a-zà-ÿœ]+/g, (m, i) => m === 'a' && i ? 'à' : PETITS.has(m) && i ? m : (w => w[0].toUpperCase() + w.slice(1))(ACCENTS[m] || m));
const minuscules = s => /[A-ZÀ-Þ]{4}/.test(s) && !/[a-zà-ÿ]/.test(s) ? casse(s) : s;
const lieuPropre = (s = '') => minuscules(s.replace(/\s+-\s+LYON$/i, '')).replace(/^La Releve$/, 'La Relève');
function adressePropre(s = '') {
  const p = [];
  for (const x of String(s).split(',').map(y => minuscules(y.trim())).filter(Boolean)) {
    const fin = p.length ? sansAcc(p[p.length - 1]) : '';
    if (fin && (fin === sansAcc(x) || fin.endsWith(' ' + sansAcc(x)))) continue; // ville répétée
    if (/^\d{5}$/.test(p[p.length - 1] || '')) p[p.length - 1] += ' ' + x; else p.push(x);
  }
  return p.join(', ');
}

const heureParis = d => +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: 'numeric', hourCycle: 'h23' }).format(new Date(d));
const now = Date.now(), max = now + 32 * 864e5;
const rows = [...readJSON('data/oa.json', []), ...readJSON('data/ig.json', [])]
  .filter(r => r && r.uid && r.debut && r.fin && isFinite(+r.lat) && isFinite(+r.lon) && +r.lat !== 0)
  .map(corriger)
  .filter(r => new Date(r.fin).getTime() > now && new Date(r.debut).getTime() < max)
  .filter(r => !CULTE.test(sansAcc(r.titre)) && !MASQUES.test(r.titre) && !expo(r))
  .sort((a, b) => a.debut.localeCompare(b.debut));

let ev = rows.map(r => [r.uid, categorie(r, typeLieu.get(sansAcc(r.lieu || '')) || ''), titrePropre(r.titre, r.lieu), r.debut, r.fin, lieuPropre(r.lieu), adressePropre(r.adresse),
  +(+r.lat).toFixed(6), +(+r.lon).toFixed(6), r.prix || '', texteAere(r.description), r.lien || '', r.source || '', r.style || '', r.image || '', 'Lyon']);
// Choix de Max (22/12) : pas de spectacles en journée (avant 17 h, surtout jeune public), le théâtre du soir reste.
for (let i = ev.length - 1; i >= 0; i--) if (ev[i][1] === 'spectacle' && heureParis(ev[i][3]) < 17) ev.splice(i, 1);
writeJSON('events.json', { v: 2, ville: 'lyon', maj: new Date().toISOString(), n: ev.length, ev });

// Les copies d'affiches Instagram des soirées finies depuis plus de 2 jours sont effacées.
const garder = new Set(readJSON('data/ig.json', []).filter(r => new Date(r.fin).getTime() > now - 2 * 864e5).map(r => r.uid.replace(/-\d{1,2}$/, '')));
if (fs.existsSync('images')) for (const f of fs.readdirSync('images')) if (f.endsWith('.jpg') && !garder.has(f.slice(0, -4))) fs.unlinkSync('images/' + f);
console.log(`events.json : ${ev.length} événements (${ev.filter(e => e[0].startsWith('ig-')).length} Instagram)`);
