// Fabrique events.json, la liste que lit l'appli Seekvent :
// soirées OpenAgenda/Shotgun (data/oa.json) + soirées Instagram (data/ig.json),
// celles qui ne sont pas finies et commencent dans les 32 jours, sans les messes.
import fs from 'node:fs';
import { readJSON, writeJSON, sansAcc, CULTE } from './common.mjs';
import { categorie } from './categorie.mjs';

const typeLieu = new Map(readJSON('lieux.json', []).map(l => [sansAcc(l.nom || ''), l.type_lieu || '']));

const now = Date.now(), max = now + 32 * 864e5;
const rows = [...readJSON('data/oa.json', []), ...readJSON('data/ig.json', [])]
  .filter(r => r && r.uid && r.debut && r.fin && isFinite(+r.lat) && isFinite(+r.lon) && +r.lat !== 0)
  .filter(r => new Date(r.fin).getTime() > now && new Date(r.debut).getTime() < max)
  .filter(r => !CULTE.test(sansAcc(r.titre)))
  .sort((a, b) => a.debut.localeCompare(b.debut));

const ev = rows.map(r => [r.uid, categorie(r, typeLieu.get(sansAcc(r.lieu || '')) || ''), r.titre || '', r.debut, r.fin, r.lieu || '', r.adresse || '',
  +(+r.lat).toFixed(6), +(+r.lon).toFixed(6), r.prix || '', r.description || '', r.lien || '', r.source || '', r.style || '', r.image || '', 'Lyon']);
writeJSON('events.json', { v: 2, ville: 'lyon', maj: new Date().toISOString(), n: ev.length, ev });

// Les copies d'affiches Instagram des soirées finies depuis plus de 2 jours sont effacées.
const garder = new Set(readJSON('data/ig.json', []).filter(r => new Date(r.fin).getTime() > now - 2 * 864e5).map(r => r.uid.replace(/-\d{1,2}$/, '')));
if (fs.existsSync('images')) for (const f of fs.readdirSync('images')) if (f.endsWith('.jpg') && !garder.has(f.slice(0, -4))) fs.unlinkSync('images/' + f);
console.log(`events.json : ${ev.length} événements (${ev.filter(e => e[0].startsWith('ig-')).length} Instagram)`);
