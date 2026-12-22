// Découverte de lieux (lancé à la main) : liste les bars, boîtes et salles de Lyon/Villeurbanne dans OpenStreetMap
// qui ont un compte Instagram, puis vérifie avec l'API Meta lesquels sont des comptes pros lisibles.
// Résultat : candidats.json (rien n'est ajouté à lieux.json automatiquement).
import { getJSON, readJSON, writeJSON, sleep, sansAcc } from './common.mjs';
const META = process.env.META_TOKEN, IG_ID = '17841433752336257';
const BB = '45.70,4.77,45.81,4.93';
const q = `[out:json][timeout:90];(nwr["amenity"~"^(bar|pub|nightclub|theatre|arts_centre|events_venue|music_venue)$"](${BB});nwr["leisure"="dance"](${BB}););out center tags;`;
const osm = await getJSON('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'seekvent-decouverte/1.0' }, timeout: 120000 }, 3);
const deja = new Set(readJSON('lieux.json', []).map(l => sansAcc(l.instagram)));
const handle = v => { const m = String(v || '').trim().match(/(?:instagram\.com\/)?@?([A-Za-z0-9._]{2,30})\/?(?:\?.*)?$/); return m ? m[1].toLowerCase() : null; };
const vus = new Map(); let total = 0;
for (const e of osm.elements || []) {
  const t = e.tags || {}; total++;
  const h = handle(t['contact:instagram'] || t.instagram);
  if (!h || deja.has(h) || vus.has(h) || ['p', 'explore', 'reel'].includes(h)) continue;
  const adr = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  vus.set(h, { nom: t.name || h, instagram: h, type_osm: t.amenity || t.leisure, adresse: adr ? `${adr}, ${t['addr:postcode'] || ''} ${t['addr:city'] || 'Lyon'}`.replace(/\s+/g, ' ').trim() : '', lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon });
}
console.log(`OSM : ${total} lieux, ${vus.size} nouveaux comptes Instagram`);
const out = [];
for (const c of vus.values()) {
  if (out.length >= 150) break;
  try {
    const f = `business_discovery.username(${c.instagram}){username,followers_count,media_count,media.limit(3){timestamp}}`;
    const r = await getJSON(`https://graph.facebook.com/v25.0/${IG_ID}?fields=${encodeURIComponent(f)}&access_token=${encodeURIComponent(META)}`, { timeout: 20000 }, 1);
    const b = r.business_discovery || {};
    c.pro = true; c.abonnes = b.followers_count || 0; c.dernier_post = ((b.media || {}).data || [])[0]?.timestamp || null;
  } catch (e) { c.pro = false; c.erreur = String(e.body?.error?.message || e.message).slice(0, 120); if (/limit|#4|#17|#32/i.test(c.erreur)) { console.log('Limite Meta atteinte, arrêt'); out.push(c); break; } }
  out.push(c); await sleep(1500);
}
out.sort((a, b) => (b.pro - a.pro) || (b.abonnes || 0) - (a.abonnes || 0));
writeJSON('candidats.json', { maj: new Date().toISOString(), osm_total: total, verifies: out.length, restants: vus.size - out.length, lieux: out });
console.log(`Vérifiés : ${out.length}, pros : ${out.filter(c => c.pro).length}`);
