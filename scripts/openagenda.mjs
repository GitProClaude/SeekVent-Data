// Robot OpenAgenda (Shotgun, Fnac Spectacles, See Tickets et agendas lyonnais)
// Reprend le robot n8n « Seekvent - Événements Lyon (OpenAgenda) » : chaque heure, lit les événements
// des 14 prochains jours dans le Grand Lyon, les met au format Seekvent et les range dans data/oa.json.
import { sleep, readJSON, writeJSON, sansAcc, km, CULTE, getJSON } from './common.mjs';

const KEY = process.env.OPENAGENDA_KEY;
if (!KEY) { console.error('Secret OPENAGENDA_KEY manquant'); process.exit(1); }
const OA = 'https://api.openagenda.com/v2';
const JOURS = 14; // fenêtre lue : les 14 prochains jours (comme la bande des jours de l'appli)
const H = { headers: { key: KEY } };
const FICHIER = 'data/oa.json';

// Zone : Grand Lyon (Villeurbanne, Vaulx, Décines, Bron, Vénissieux, Saint-Priest, Écully, Tassin, Rillieux)
const VILLE = 'Lyon';
const BB = [45.64, 4.70, 45.86, 5.04];
const MOTS = ['Lyon', 'Villeurbanne', 'Croix-Rousse', 'Guillotière', 'Confluence Lyon', 'Part-Dieu', 'Vaulx-en-Velin', 'Vénissieux', 'Caluire', 'Oullins', 'Décines', 'Bron', 'Saint-Priest', 'Écully', 'concert Lyon', 'club Lyon', 'théâtre Lyon', 'festival Lyon', 'bar Lyon', 'soirée Lyon'];

// ---------- 1. Trouver les agendas ----------
const NATION = [[9969608, 'shotgun'], [1681273, 'fnac-spectacles'], [9364747, 'seeticket']];
const NATION_SLUGS = new Set(NATION.map(x => x[1]));
const TOUJOURS = new Set(['villeurbanne2022', 'knight-clubbers', 'wikilleurbanne', 'evenements-lyon', 'evenements-a-lyon', 'office-de-tourisme-de-lyon']);
const HORS_SLUG = /^(francetravail|evenements-rdi-lallie-des-entrepreneurs-engages|agendas-de-la-douane|french-tech-.*|lafrenchtech|villeurbanne-mediatheques|.*europe.*|ficepparis|maiavelo|lclo-.*|pec-.*|gare-de-lyon.*|garedelyon|marseille-alive|hello-lille|ville-de-crest|martigues-tourisme)$/;
const NOMS = /lyon|villeurbanne|caluire|v[ée]nissieux|vaulx|\bbron\b|oullins|croix.?rouss|guilloti|part.?dieu|presqu|rayonne|tonkin|\brize\b|d[ée]cines|saint.?priest|[ée]cully|tassin|rillieux|meyzieu|saint.?fons/i;
const BRUIT = /test|colos?.apprenante|aide vacances|chambre.d.agri|archives|webinaire|french tech|candidat|en.?marche|recrut|entreprise|startup|plasturgie|industrie|emploi|formation/i;
const VIEUX = /\b20(1\d|2[0-5])\b/;

async function agendas() {
  const prio = NATION.map(([uid, slug]) => ({ uid, slug })), autres = [], vus = new Set(prio.map(a => a.uid));
  for (const q of MOTS) {
    let r;
    try { r = await getJSON(`${OA}/agendas?search=${encodeURIComponent(q)}&size=100`, { ...H, timeout: 20000 }); }
    catch (e) { console.warn('recherche agendas', q, e.message); continue; }
    for (const a of r.agendas || []) {
      if (!a || !a.uid || vus.has(a.uid) || HORS_SLUG.test(a.slug || '') || NATION_SLUGS.has(a.slug)) continue;
      if (TOUJOURS.has(a.slug)) { vus.add(a.uid); prio.push(a); continue; }
      const txt = [a.title, a.slug, a.description].map(x => String(x || '')).join(' ');
      if (!NOMS.test(txt) || BRUIT.test(String(a.title || '') + ' ' + String(a.slug || '')) || VIEUX.test(String(a.title || ''))) continue;
      vus.add(a.uid); autres.push(a);
    }
    await sleep(300);
  }
  return prio.concat(autres).slice(0, 130);
}

// ---------- 2. Lire les événements ----------
// Lit toutes les pages d'un agenda (100 événements par page, 5 pages au plus).
async function toutes(a, p) {
  const tout = [];
  let after = null;
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams(p);
    if (after) for (const v of after) q.append('after[]', v);
    let r;
    try { r = await getJSON(`${OA}/agendas/${a.uid}/events?${q}`, { ...H, timeout: 45000 }); }
    catch (e) { console.warn('agenda', a.slug || a.uid, e.message); break; }
    const ev = r.events || [];
    tout.push(...ev);
    if (ev.length < 100 || !Array.isArray(r.after) || !r.after.length) break;
    after = r.after;
  }
  return tout;
}
async function evenements(liste) {
  const lim = new Date(Date.now() + JOURS * 864e5).toISOString();
  const out = [];
  for (let i = 0; i < liste.length; i += 3) {
    const lot = liste.slice(i, i + 3);
    const res = await Promise.all(lot.map(a => {
      const p = new URLSearchParams([['relative[]', 'current'], ['relative[]', 'upcoming'], ['timings[lte]', lim],
        ['geo[northEast][lat]', BB[2]], ['geo[northEast][lng]', BB[3]], ['geo[southWest][lat]', BB[0]], ['geo[southWest][lng]', BB[1]],
        ['detailed', '1'], ['size', '100']]);
      return toutes(a, p);
    }));
    for (const r of res) out.push(...r);
    await sleep(250);
  }
  return out;
}

// ---------- 3. Mettre au format Seekvent ----------
const pick = v => v && typeof v === 'object' ? (v.fr || v.en || Object.values(v)[0] || '') : (v || '');
const norm = s => sansAcc(s).replace(/[^a-z0-9]+/g, '');
const W = s => new RegExp('(^|[^a-zà-ÿ])(' + s + ')([^a-zà-ÿ]|$)', 'i');
const SPORT_AMATEUR = /(tournoi|amateur|course|marathon|trail|semi-marathon|yoga|randonn|s[ée]ance|cours|loisir|initiation|d[ée]couverte|jeunes|u1[0-9]|u2[0-1]|f[ée]minines? r[ée]gional)/i;
const CATS = [
  ['sport', W('basket|basketball|match|football|rugby|handball|hockey|volley|water-polo|asvel|ldlc|olympique lyonnais|lou rugby|lyon hockey|ligue 1|top 14|euroleague|betclic')],
  ['club', W('club|clubbing|techno|house|dj|dj set|électro|electro|rave|b2b|trance')],
  ['concert', W('concert|live|jazz|rock|rap|orchestre|chorale|récital|recital|groupe|chanson|musique|musiques')],
  ['festival', W('festival|fête de la musique|marché de noël|braderie')],
  ['spectacle', W('spectacle|ballet|danse|comedy|humour|humoriste|one man show|one woman show|stand-up|stand up|théâtre|theatre|comédie|comedie|seul en scène|seule en scène|magie|magicien|cirque|impro|improvisation|mise en scène')],
  ['etudiant', W('étudiant|étudiants|etudiant|campus|université|universite')],
  ['bar', W('bar|apéro|apero|afterwork|dégustation|degustation|pub|blind test')],
  ['soiree', W('soirée|soiree|nuit|karaoké|karaoke|quiz|party')]
];
const HORS_URL = /\/(francetravail|evenements-rdi-lallie-des-entrepreneurs-engages|agendas-de-la-douane|french-tech-[a-z-]+|villeurbanne-mediatheques)\//;
const ENFANTS = W("enfants?|jeune public|jeunesse|à partir de \\d+ (ans|mois)|dès \\d+ ans|contes?|bébés?|tout-petits|en famille|atelier|ateliers|stage|séance d'essai|lectures?|numérique|cours de|initiation");
const ADULTE = W('soirée|soiree|club|dj|concert|bar|apéro|apero');
const VIDE = new Set(['lyon', 'club', 'soiree', 'concert', 'live', 'avec', 'pour', 'dans', 'transbo', 'presente', 'partie', 'premiere', 'night', 'party']);
const mots = s => new Set(sansAcc(s).split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !VIDE.has(w)));
const memeSoiree = (a, b) => { if (Math.abs(new Date(a.debut) - new Date(b.debut)) > 36e5) return false; if (km(a.lat, a.lon, b.lat, b.lon) > 0.2) return false; const m = mots(a.titre); for (const w of mots(b.titre)) if (m.has(w)) return true; return false; };

function formater(events) {
  const now = Date.now(), byUid = new Map(), byKey = new Map(), out = [];
  for (const e of events) {
    if (!e || e.removed) continue;
    const titre = String(pick(e.title)).trim();
    if (!titre || /^\s*annul/i.test(titre)) continue;
    if (HORS_URL.test(e.canonicalUrl || '')) continue;
    const desc = String(pick(e.description));
    // Demande de Max (22/12) : texte complet dans la fiche (« Lire plus ») : on prend la description longue si elle existe.
    const longue = String(pick(e.longDescription) || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, ' ').replace(/[*_#>`]+/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    // 23/12 : Max trouve le texte complet trop long : on garde au plus ~450 caractères, coupés à la fin d'une phrase.
    const court = t => { t = t.replace(/\s*\n+\s*/g, ' ').replace(/^[\s.,;:!?\-–—"'»]+/, '').trim(); if (t.length <= 450) return t; const c = t.slice(0, 450); const f = Math.max(c.lastIndexOf('. '), c.lastIndexOf('! '), c.lastIndexOf('? ')); return f > 180 ? c.slice(0, f + 1) : c.slice(0, c.lastIndexOf(' ')) + '…'; };
    const complet_ = longue.length > desc.length ? longue : desc;
    const texte = court(complet_);
    if (CULTE.test(sansAcc(titre)) || /\b(liturgies?|messe suivie)\b/.test(sansAcc(desc.slice(0, 120)))) continue;
    const kw = Object.values(e.keywords || {}).flat().join(' ');
    if (ENFANTS.test(titre + ' ' + desc + ' ' + kw) && !ADULTE.test(titre)) continue;
    const all = (e.timings || []).map(x => ({ b: new Date(x.begin), f: new Date(x.end) }));
    if (all.length > 1) { const span = Math.max(...all.map(x => +x.f)) - Math.min(...all.map(x => +x.b)); if (span > 14 * 864e5 && !ADULTE.test(titre)) continue; }
    const t = all.filter(x => x.f.getTime() > now && x.b.getTime() < now + JOURS * 864e5).sort((a, b) => a.b - b.b)[0];
    if (!t) continue;
    const loc = e.location || {};
    const lat = Number(loc.latitude), lon = Number(loc.longitude);
    if (!isFinite(lat) || !isFinite(lon)) continue;
    const uid = 'oa-' + e.uid;
    if (byUid.has(uid)) continue;
    const cat = /comedy|stand.?up|humour|humoriste|th[ée][âa]tre|ballet|impro/i.test(titre) ? 'spectacle' : CATS[0][1].test(titre + ' ' + kw) ? 'sport' : (CATS.slice(1).find(([, r]) => r.test(titre + ' ' + kw + ' ' + desc)) || ['autre'])[0];
    if (cat === 'sport' && SPORT_AMATEUR.test(titre)) continue;
    const complet = /\bCOMPLET\s*$/i.test(titre);
    const cond = String(pick(e.conditions));
    const gratuit = /gratuit|entrée libre|entree libre|free/i.test(cond) && !/€/.test(cond);
    const img = e.image && e.image.base && e.image.filename ? e.image.base + e.image.filename : '';
    const row = {
      uid, titre: titre.replace(/\s*-?\s*COMPLET\s*$/i, '').slice(0, 140), categorie: cat,
      debut: t.b.toISOString(), fin: t.f.toISOString(),
      lieu: loc.name || '', adresse: [loc.address, loc.city].filter(Boolean).join(', '),
      lat, lon, prix: cond.slice(0, 120) || (gratuit ? 'Gratuit' : ''), gratuit,
      description: ((complet && !/complet/i.test(desc.slice(0, 160)) ? 'COMPLET. ' : '') + texte).slice(0, 500), texte_long: complet_.slice(0, 2500), image: img, lien: e.canonicalUrl || '',
      source: /\/shotgun\//.test(e.canonicalUrl || '') ? 'Shotgun via OpenAgenda' : 'OpenAgenda', style: '', ville: VILLE, mis_a_jour: new Date().toISOString()
    };
    const k = norm(row.titre) + '|' + Math.round(t.b.getTime() / 36e5);
    const k2 = norm(row.titre) + '|' + (Math.round(t.b.getTime() / 36e5) - 1);
    const d = byKey.get(k) || byKey.get(k2) || out.find(o => memeSoiree(o, row));
    if (d) { for (const f of ['prix', 'image', 'description', 'adresse']) if (!d[f] && row[f]) d[f] = row[f]; continue; }
    byUid.set(uid, row); byKey.set(k, row); out.push(row);
  }
  return out;
}

// ---------- 4. Vérifier la position avec le géocodeur officiel ----------
const KNOWN = {
  'le sucre': [45.737057, 4.815269], 'transbordeur': [45.783843, 4.860246], 'la rayonne': [45.756709, 4.917009],
  'toi toi le zinc': [45.779746, 4.877212], 'rock n eat': [45.77104, 4.811761], 'mediatheque du tonkin': [45.776126, 4.863607]
};
const normL = s => sansAcc(s).replace(/[^a-z0-9]+/g, ' ').trim();
async function positions(rows, cache) {
  for (const e of rows) {
    const k = Object.keys(KNOWN).find(n => normL(e.lieu).includes(n));
    if (k) { [e.lat, e.lon] = KNOWN[k]; continue; }
    const q = (e.adresse || e.lieu || '').slice(0, 200);
    if (!q) continue;
    const ck = q + '|' + e.lat.toFixed(3) + '|' + e.lon.toFixed(3);
    let f = cache[ck];
    if (f === undefined) {
      try {
        const p = new URLSearchParams({ q, limit: '1', index: 'address', lat: e.lat, lon: e.lon });
        const r = await getJSON('https://data.geopf.fr/geocodage/search?' + p, { timeout: 15000 }, 2);
        const g = (r.features || [])[0];
        f = g && g.geometry ? { c: g.geometry.coordinates, t: (g.properties || {}).type, s: (g.properties || {}).score } : null;
      } catch (err) { f = null; }
      cache[ck] = f; await sleep(120);
    }
    if (!f) continue;
    const [lo, la] = f.c, d = km(e.lat, e.lon, la, lo);
    if (d > 5) continue;
    const sur = (f.t === 'housenumber' && f.s >= 0.5 && d > 0.12) || (f.t === 'street' && f.s >= 0.6 && d > 0.8);
    if (sur) { e.lat = Math.round(la * 1e6) / 1e6; e.lon = Math.round(lo * 1e6) / 1e6; }
  }
}

// ---------- 5. Ranger ----------
const t0 = Date.now();
const liste = await agendas();
console.log('agendas', liste.length);
const brut = await evenements(liste);
console.log('événements lus', brut.length, '| dont Shotgun', brut.filter(e => /\/shotgun\//.test(e?.canonicalUrl || '')).length);
// Suivi des grandes billetteries dans le journal du robot : combien de sorties en France et à Lyon.
for (const [uid, slug] of NATION) {
  try {
    const v = async q => (await getJSON(`${OA}/agendas/${uid}/events?${q}&size=1`, { ...H, timeout: 20000 })) || {};
    const base = 'relative[]=current&relative[]=upcoming';
    const zone = `geo[northEast][lat]=${BB[2]}&geo[northEast][lng]=${BB[3]}&geo[southWest][lat]=${BB[0]}&geo[southWest][lng]=${BB[1]}`;
    const [france, lyon, texte] = [await v(base), await v(base + '&' + zone), await v(base + '&search=Lyon&detailed=1')];
    const x = (texte.events || [])[0], l = x?.location || {};
    console.log(`source ${slug} : ${france.total ?? '?'} à venir en France, ${lyon.total ?? '?'} dans la zone de Lyon, ${texte.total ?? '?'} avec le mot Lyon`, x ? `(ex. ${pick(x.title)} | ${l.city} ${l.latitude},${l.longitude} | ${x.nextTiming?.begin || x.timings?.[0]?.begin})` : '');
  } catch (e) { console.log(`source ${slug} : illisible`, String(e.message).slice(0, 120)); }
}
const rows = formater(brut);
const cache = readJSON('data/geocache.json', {});
await positions(rows, cache);
writeJSON('data/geocache.json', Object.fromEntries(Object.entries(cache).slice(-3000)));
const ancien = readJSON(FICHIER, []);
const parUid = new Map(ancien.filter(r => new Date(r.fin).getTime() > Date.now() - 6 * 3600e3).map(r => [r.uid, r]));
for (const r of rows) parUid.set(r.uid, r);
const final = [...parUid.values()].sort((a, b) => a.debut.localeCompare(b.debut));
if (rows.length === 0 && ancien.length > 0) { console.error('Aucun événement lu : on garde l\'ancienne liste'); process.exit(1); }
writeJSON(FICHIER, final);
console.log(`OK : ${rows.length} événements frais, ${final.length} gardés, en ${Math.round((Date.now() - t0) / 1000)} s`);
