// À lancer une seule fois : reprend les événements que l'ancien système (n8n) connaît déjà.
import fs from 'node:fs';
import { readJSON, writeJSON } from './common.mjs';
const RAW = 'https://raw.githubusercontent.com/GitProClaude/SeekVent-Data/main';
const r = await fetch('https://breviotech.app.n8n.cloud/webhook/seekvent-evenements?ville=Lyon', { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', accept: 'application/json', origin: 'https://delightful-dusk-faf72f.netlify.app' } });
if (!r.ok) { console.error('n8n', r.status, (await r.text()).slice(0, 500)); process.exit(1); }
const { ev } = await r.json();
const K = ['uid', 'categorie', 'titre', 'debut', 'fin', 'lieu', 'adresse', 'lat', 'lon', 'prix', 'description', 'lien', 'source', 'style', 'image', 'ville'];
const rows = ev.map(a => Object.fromEntries(K.map((k, i) => [k, a[i] ?? ''])));
const oa = rows.filter(x => !x.uid.startsWith('ig-')), ig = rows.filter(x => x.uid.startsWith('ig-'));
fs.mkdirSync('images', { recursive: true });
for (const x of ig) {
  const id = x.uid.replace(/-\d{1,2}$/, '');
  if (!/^https:/.test(x.image)) continue;
  if (!fs.existsSync(`images/${id}.jpg`)) {
    try { const im = await fetch(x.image); if (im.ok) fs.writeFileSync(`images/${id}.jpg`, Buffer.from(await im.arrayBuffer())); else { console.warn('affiche', x.uid, im.status); continue; } }
    catch (e) { console.warn('affiche', x.uid, e.message); continue; }
  }
  x.image = `${RAW}/images/${id}.jpg`;
}
const loin = readJSON('data/ig_loin.json', []);
const vus = new Set(ig.map(x => x.uid));
for (const x of loin) if (!vus.has(x.uid)) ig.push(x);
const now = new Date().toISOString();
for (const x of [...oa, ...ig]) { x.gratuit = /gratuit|libre/i.test(x.prix); x.mis_a_jour ||= now; x.ville = 'Lyon'; }
const oldOa = readJSON('data/oa.json', []), oldIg = readJSON('data/ig.json', []);
const merge = (a, b) => { const m = new Map(a.map(x => [x.uid, x])); for (const x of b) if (!m.has(x.uid)) m.set(x.uid, x); return [...m.values()].sort((p, q) => p.debut.localeCompare(q.debut)); };
writeJSON('data/oa.json', merge(oldOa, oa));
writeJSON('data/ig.json', merge(oldIg, ig));
fs.rmSync('data/ig_loin.json');
console.log(`repris : ${oa.length} OpenAgenda, ${ig.length} Instagram`);
