// Robot Instagram : lit les posts publics des lieux de lieux.json (API officielle Business Discovery),
// Gemini lit l'affiche et le texte, et les soirées à venir sont rangées dans data/ig.json.
// Un post déjà lu n'est jamais relu (data/ig_vus.json), pour rester dans l'offre gratuite de Gemini.
import fs from 'node:fs';
import { sleep, readJSON, writeJSON, sansAcc, km, getJSON } from './common.mjs';

const META = process.env.META_TOKEN, GEMINI = process.env.GEMINI_KEY, CLAUDE = process.env.ANTHROPIC_KEY;
if (!META || (!GEMINI && !CLAUDE)) { console.error('Secrets manquants : META_TOKEN, et ANTHROPIC_KEY ou GEMINI_KEY'); process.exit(1); }
// Si le secret ANTHROPIC_KEY existe, Claude lit les affiches ; sinon Gemini.
const MODELE_CLAUDE = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
let claude = null;
let Anthropic = null;
if (CLAUDE) { ({ default: Anthropic } = await import('@anthropic-ai/sdk')); claude = new Anthropic({ apiKey: CLAUDE }); console.log('lecteur : Claude', MODELE_CLAUDE); }
else console.log('lecteur : Gemini');
const IG_ID = '17841433752336257';           // compte pro @seekvent
const RAW = 'https://raw.githubusercontent.com/GitProClaude/SeekVent-Data/main';
const JOURS = 7, MAX_POSTS = 40; // affiches lues au plus par passage (8 passages par jour) ; le reste attend le passage suivant
const MODELES = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-3-flash-preview']; // modèles gratuits ouverts à la clé de Max (essai du 21/12)
const lieux = readJSON('lieux.json', []).filter(l => l.actif && l.instagram);
const vus = readJSON('data/ig_vus.json', {});
const erreurs = [];
const etat = readJSON('data/ig_erreurs.json', {});
// L'horaire GitHub n'est qu'un secours de cron-job.org : il ne lit rien si un passage a eu lieu il y a moins de 4 h, sinon les deux se cumulent et Meta bloque.
if (process.env.GITHUB_EVENT_NAME === 'schedule' && Date.now() - new Date(etat.quand || 0).getTime() < 4 * 3600e3) { console.log('passage récent, rien à faire'); process.exit(0); }
// Passage précédent coupé par la limite de Meta : on reprend au compte où il s'est arrêté.
const iReprise = lieux.findIndex(l => l.instagram === etat.reprise);
if (iReprise > 0) lieux.push(...lieux.splice(0, iReprise));
let reprise = '';

// ---------- 1. Lire les derniers posts ----------
const DATE = /(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|\b(lun|mar|mer|jeu|ven|sam|dim)\.|janv|f[ée]vr|mars|avril|mai\b|juin|juil|ao[uû]t|sept|oct|nov|d[ée]c|ce soir|demain|r[ée]veillon|nouvel an|new year|\bnye\b|saint[- ]sylvestre|no[ëe]l|christmas|x-?mas|\b(le|du|au) \d{1,2}\b|this (fri|sat)|tonight|\b\d{1,2}[\/.]\d{1,2}\b|\b\d{1,2} ?[h:]\d{0,2}\b)/i;
const limite = l => Date.now() - Math.min(l.jours || JOURS, 45) * 864e5; // « jours » dans lieux.json : remonter plus loin pour un lieu (45 au plus, car les posts lus sont oubliés après 50 jours)
const posts = [];
const legendes = {}; // texte de chaque post lu, pour écrire un vrai résumé (resume.mjs)
for (const l of lieux) {
  const u = l.instagram.replace(/^@/, '').trim();
  const fields = `business_discovery.username(${u}){media.limit(25){id,caption,media_url,thumbnail_url,permalink,timestamp,media_type}}`;
  try {
    const r = await getJSON(`https://graph.facebook.com/v25.0/${IG_ID}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(META)}`, { timeout: 20000 }, 2);
    if (l.jours) console.log(`@${u}, derniers posts :`, (((r.business_discovery || {}).media || {}).data || []).slice(0, 6).map(m => `${String(m.timestamp).slice(0, 10)} ${m.media_type} ${m.permalink || ''}`).join(' | ') || 'aucun');
    for (const m of (((r.business_discovery || {}).media || {}).data || [])) {
      if (m && m.id && m.caption) legendes['ig-' + m.id] = String(m.caption).slice(0, 2000);
      if (!m || !m.id || vus['ig-' + m.id]) continue;
      if (!(new Date(m.timestamp).getTime() > limite(l))) continue;
      const cap = String(m.caption || '');
      if (cap.length > 40 && !DATE.test(cap)) { vus['ig-' + m.id] = Date.now(); console.log(`sans date, écarté : @${u} ${m.permalink || ''}`); continue; }
      const image = m.media_type === 'VIDEO' ? (m.thumbnail_url || '') : (m.media_url || '');
      if (!image) { console.log(`sans image, écarté : @${u} ${m.permalink || ''}`); continue; }
      posts.push({ uid: 'ig-' + m.id, caption: cap.slice(0, 2000), image, lien: m.permalink || '', publie_le: m.timestamp, lieu: l });
    }
  } catch (e) {
    const msg = String(e.message || e);
    erreurs.push(`@${u} : ${msg.slice(0, 160)}`);
    // Codes 4, 17, 32, 613 : limite horaire de Meta. Insister ne sert à rien et prolonge le blocage, la suite au prochain passage.
    if ([4, 17, 32, 613].includes(((e.body || {}).error || {}).code)) { reprise = l.instagram; console.error('Limite horaire de Meta atteinte : arrêt de la lecture, la suite au prochain passage.'); break; }
    // Seul le code 190 veut dire « jeton mort ». Un compte introuvable (code 110) est aussi une OAuthException : on passe au lieu suivant.
    if (((e.body || {}).error || {}).code === 190 || /Session has expired/i.test(msg)) { console.error('Le jeton Meta ne marche plus : à renouveler.'); break; }
  }
  await sleep(1500);
}
posts.sort((a, b) => new Date(b.publie_le) - new Date(a.publie_le));
const aLire = posts.slice(0, MAX_POSTS);
console.log('posts nouveaux', posts.length, '| lus cette fois', aLire.length);

// ---------- 2. Gemini lit l'affiche ----------
const jour = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
const consigneMedia = p => `Tu aides l'appli de sorties Seekvent à Lyon. Voici un post Instagram publié le ${p.publie_le} par « ${p.lieu.nom} », un MÉDIA lyonnais (actus, culture, fête), pas un lieu. Nous sommes le ${jour}.

Texte du post :
${p.caption || '(aucun texte)'}

Regarde l'image et le texte. Fais un tri strict : garde SEULEMENT les sorties précises à venir à Lyon ou dans la métropole, qui ont à la fois une date précise (un jour, pas « tout le mois » ni « jusqu'au… ») et un lieu nommé. Ignore : actualités, portraits, mode, ouvertures de restaurants ou de boutiques, expositions longues, concours et jeux-concours, publicités et partenariats commerciaux, friperies, ventes et pop-ups, spectacles dans une autre ville (attention : L'Olympia, 9e arr., est à Paris), vidéos d'ambiance, événements hors de la métropole de Lyon, événements passés. Si le post est une sélection (ex. « les spectacles à voir en décembre »), garde chaque sortie qui a une date précise et un lieu, ignore les autres.

Réponds UNIQUEMENT avec ce JSON :
{"soirees": [{ "titre": "nom court", "lieu": "nom du lieu", "adresse": "adresse si écrite, sinon vide", "debut": "2026-12-19T20:00:00+01:00", "fin": "2026-12-19T23:00:00+01:00", "style": "", "categorie": "concert", "prix": "", "gratuit": false, "resume": "2 ou 3 phrases qui donnent envie et disent ce qui se passe (artistes, programme, infos utiles)"}]}
Si rien ne passe le tri, réponds {"soirees": []}.
categorie parmi : club (boîte de nuit, soirée DJ), bar, concert, spectacle (théâtre, humour, cabaret, danse), activite (jeux, quiz, cours, atelier), sport, autre. Si l'heure n'est pas écrite, mets 20:00 pour un concert ou un spectacle, 23:00 pour une soirée en club, 19:00 pour un bar, et la fin 3 heures plus tard (5 h pour un club). N'invente rien.`;
const consigne = p => `Tu aides l'appli de sorties Seekvent à Lyon. Voici un post Instagram publié le ${p.publie_le} par le lieu « ${p.lieu.nom} » (${p.lieu.adresse}). Nous sommes le ${jour}.

Texte du post :
${p.caption || '(aucun texte)'}

Regarde l'image (souvent une affiche) et le texte. Dis si ce post annonce une ou plusieurs soirées précises à venir, avec une date. Si le post annonce plusieurs soirées (programme de la semaine), mets-les toutes dans la liste. Une simple photo d'ambiance, un recrutement ou une soirée déjà passée ne comptent pas. Un match à venir dans ce lieu compte aussi (catégorie sport).

Réponds UNIQUEMENT avec ce JSON :
{"soirees": [{ "titre": "nom court de la soirée", "debut": "2026-12-19T23:00:00+01:00", "fin": "2026-12-20T05:00:00+01:00", "style": "techno, house, shatta, afro, rap, latino...", "categorie": "club", "prix": "15 €", "gratuit": false, "resume": "2 ou 3 phrases qui donnent envie et disent ce qui se passe (artistes, programme, infos utiles)"}]}
Si ce n'est pas une soirée à venir, réponds {"soirees": []}.
categorie parmi : club (boîte de nuit, soirée DJ), bar (soirée dans un bar), concert, spectacle (théâtre, humour, cabaret), activite (jeux, échecs, quiz, karaoké, cours, atelier), sport, autre. Si l'heure n'est pas écrite, mets 20:00 pour un concert ou un spectacle, 23:00 pour une soirée en club, 19:00 pour un bar, et mets la fin 5 heures plus tard (2 heures pour un match ou un spectacle, 3 heures pour un concert). Si une autre info manque, mets une chaîne vide. N'invente rien.`;

let modele = 0, quotaJour = false; const jetons = { e: 0, s: 0 };
const DEBUT = Date.now(), BUDGET = 20 * 60e3; // on s'arrête de lire au bout de 20 minutes, le reste attend le prochain passage
const avecDelai = (url, opts, ms) => { const ac = new AbortController(), to = setTimeout(() => ac.abort(), ms); return fetch(url, { ...opts, signal: ac.signal }).finally(() => clearTimeout(to)); };
async function gemini(p) {
  const img = await avecDelai(p.image, {}, 20000);
  if (!img.ok) throw new Error('affiche ' + img.status);
  const buf = Buffer.from(await img.arrayBuffer());
  let mime = (img.headers.get('content-type') || 'image/jpeg').split(';')[0];
  if (claude) {
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(mime)) mime = 'image/jpeg';
    try {
      const r = await claude.messages.create({
        model: MODELE_CLAUDE, max_tokens: 4000, output_config: { effort: 'low' },
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: mime, data: buf.toString('base64') } }, { type: 'text', text: (p.lieu.type_lieu === 'media' ? consigneMedia : consigne)(p) }] }]
      });
      p.buf = buf; jetons.e += r.usage?.input_tokens || 0; jetons.s += r.usage?.output_tokens || 0;
      if (r.stop_reason === 'refusal') return '{"soirees": []}';
      return r.content.filter(b => b.type === 'text').map(b => b.text).join('');
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) { quotaJour = true; throw new Error('Claude refuse la clé : à vérifier dans console.anthropic.com'); }
      throw new Error('Claude ' + (e.status || '') + ' ' + String(e.message).slice(0, 160));
    }
  }
  const body = JSON.stringify({ contents: [{ parts: [{ text: (p.lieu.type_lieu === 'media' ? consigneMedia : consigne)(p) }, { inline_data: { mime_type: mime, data: buf.toString('base64') } }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.1 } });
  for (let essai = 0; essai < 3; essai++) {
    const r = await avecDelai(`https://generativelanguage.googleapis.com/v1beta/models/${MODELES[modele]}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI }, body }, 90000);
    if (r.ok) { const j = await r.json(); p.buf = buf; return (((j.candidates || [])[0] || {}).content || {}).parts?.map(x => x.text || '').join('') || ''; }
    const t = (await r.text()).slice(0, 600);
    if ((r.status === 404 || r.status === 401 || r.status === 403 || (r.status === 429 && /PerDay|per day|limit: 0|exceeded your current quota/i.test(t)) || (r.status === 503 && essai > 0)) && modele < MODELES.length - 1) { console.log(`modèle ${MODELES[modele]} indisponible (${r.status} : ${(t.match(/"message": "([^"]{0,200})/) || [])[1] || ''}), on passe à ${MODELES[modele + 1]}`); modele++; continue; }
    if (r.status === 401 || r.status === 403) { quotaJour = true; throw new Error('Gemini refuse la clé (' + r.status + ') : clé à refaire dans aistudio.google.com/apikey'); }
    if (r.status === 429 && /PerDay|per day|limit: 0|exceeded your current quota/i.test(t)) { quotaJour = true; throw new Error('Gemini : limite du jour atteinte, la suite au prochain passage'); }
    if (r.status === 429 || r.status >= 500) { const w = +((t.match(/retry in ([\d.]+)s/i) || [])[1] || 30); console.log(`Gemini ${r.status}, pause ${Math.ceil(w)} s`); await sleep(Math.min(w, 60) * 1000 + 1000); continue; }
    throw new Error(`Gemini ${r.status} ${t.slice(0, 200)}`);
  }
  throw new Error('Gemini : trop de demandes, on réessaiera au prochain passage');
}

// Pour un média, la position vient du lieu écrit dans le post : lieu déjà connu, sinon géocodeur officiel (data.geopf.fr), dans la métropole seulement.
const tousLieux = readJSON('lieux.json', []);
const nL = x => sansAcc(x).replace(/^(le|la|les|l')\s*/, '').replace(/[^a-z0-9]/g, '');
async function ouEst(s) {
  const nom = String(s.lieu || '').trim(); if (!nom) return null;
  const k = nL(nom), c = tousLieux.find(l => l.lat && nL(l.nom) && (nL(l.nom) === k || (k.length > 5 && (nL(l.nom).includes(k) || k.includes(nL(l.nom))))));
  if (c) return { lieu: c.nom, adresse: c.adresse, lat: c.lat, lon: c.lon };
  for (const q of [s.adresse ? s.adresse + ' Lyon' : '', nom + ' Lyon'].filter(Boolean)) {
    try {
      const prm = new URLSearchParams({ q: q.slice(0, 200), limit: '1', index: 'poi,address', lat: '45.76', lon: '4.84' });
      const r = await getJSON('https://data.geopf.fr/geocodage/search?' + prm, { timeout: 15000 }, 2);
      const g = (r.features || [])[0];
      if (g && g.geometry && (g.properties || {}).score >= 0.5) {
        const [lo, la] = g.geometry.coordinates;
        if (km(45.76, 4.84, la, lo) < 15) return { lieu: nom, adresse: s.adresse || [].concat(g.properties.label || g.properties.name || '')[0], lat: Math.round(la * 1e6) / 1e6, lon: Math.round(lo * 1e6) / 1e6 };
      }
    } catch { }
    await sleep(150);
  }
  return null;
}

const CATS = ['club', 'bar', 'concert', 'spectacle', 'activite', 'sport', 'autre', 'soiree'];
const nouvelles = [];
let n = 0;
for (const p of aLire) {
  if (quotaJour || Date.now() - DEBUT > BUDGET) { console.log('arrêt : ' + (quotaJour ? 'Gemini indisponible (limite du jour ou clé refusée)' : 'temps écoulé') + `, ${aLire.length - n} posts gardés pour plus tard`); break; }
  n++; console.log(`${n}/${aLire.length} @${p.lieu.instagram}`);
  let txt;
  try { txt = await gemini(p); } catch (e) { erreurs.push(`${p.lieu.instagram} : ${String(e.message).slice(0, 160)}`); await sleep(5000); continue; }
  vus[p.uid] = Date.now();
  const m = txt.match(/\{[\s\S]*\}/);
  let r = null; try { r = m ? JSON.parse(m[0]) : null; } catch { }
  const liste = r && Array.isArray(r.soirees) ? r.soirees : [];
  // L'adresse d'image d'Instagram expire au bout de quelques jours : on garde une copie dans le dépôt.
  if (liste.length && p.buf) { fs.mkdirSync('images', { recursive: true }); fs.writeFileSync(`images/${p.uid}.jpg`, p.buf); p.image = `${RAW}/images/${p.uid}.jpg`; }
  for (const [k, s] of liste.entries()) {
    if (!s || !s.debut) continue;
    const debut = new Date(s.debut), fin = s.fin ? new Date(s.fin) : new Date(debut.getTime() + 5 * 3600e3);
    if (isNaN(debut) || isNaN(fin) || fin.getTime() < Date.now()) continue;
    let l = p.lieu;
    if (l.type_lieu === 'media') { const o = await ouEst(s); if (!o) { console.log('  lieu introuvable, écarté :', s.titre, '@', s.lieu); continue; } l = { ...l, nom: o.lieu, adresse: o.adresse, lat: o.lat, lon: o.lon, type_lieu: '' }; }
    nouvelles.push({
      uid: k === 0 ? p.uid : p.uid + '-' + k, titre: String(s.titre || ('Soirée ' + l.nom)).slice(0, 140),
      categorie: CATS.includes(s.categorie) ? s.categorie : (l.type_lieu === 'bar' ? 'bar' : 'club'),
      style: String(s.style || l.style || '').toLowerCase().slice(0, 80),
      debut: debut.toISOString(), fin: fin.toISOString(), lieu: l.nom, adresse: l.adresse, lat: l.lat, lon: l.lon,
      prix: String(s.prix || '').slice(0, 60), gratuit: !!s.gratuit, description: String(s.resume || '').slice(0, 450),
      image: p.image, lien: p.lien, source: 'Instagram @' + l.instagram, ville: 'Lyon', mis_a_jour: new Date().toISOString()
    });
  }
  await sleep(claude ? 1000 : 10000); // Gemini gratuit : une affiche toutes les 10 s au plus
}

// ---------- 3. Enlever les doublons et ranger ----------
const normN = s => sansAcc(s).replace(/^(le|la|les|l')\s*/, '').replace(/[^a-z0-9]/g, '');
const jourP = d => new Date(new Date(d).getTime() + 3600e3 - 6 * 3600e3).toISOString().slice(0, 10);
const dateP = d => new Date(new Date(d).getTime() + 3600e3).toISOString().slice(0, 10);
const VIDES = new Set(['club', 'soiree', 'soirees', 'night', 'concert', 'party', 'live', 'release', 'fete', 'avec', 'lyon', 'presente', 'edition', 'special', 'nouvel', 'reveillon', 'year', 'noel', 'christmas', 'decembre']);
const motsT = s => new Set(sansAcc(s).split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !/^\d+$/.test(w) && !VIDES.has(w)));
const motCommun = (a, b) => { const A = motsT(a); for (const w of motsT(b)) if (A.has(w)) return true; return false; };
const ig = readJSON('data/ig.json', []).filter(r => new Date(r.fin).getTime() > Date.now() - 6 * 3600e3);
const connus = readJSON('data/oa.json', []).concat(ig);
// Bars différents installés à la même adresse (L'Abreuvoir et La Taverne du Perroquet) : `adresse_partagee` dans lieux.json.
const partage = new Set(readJSON('lieux.json', []).filter(l => l.adresse_partagee).map(l => 'Instagram @' + l.instagram));
const NOUVEL_AN = /new year|nouvel an|reveillon|\bnye\b/; // un même compte annonce souvent son réveillon dans plusieurs posts
const postDe = u => u.replace(/^(ig-\d+)-\d{1,2}$/, '$1');
let ajout = 0;
for (const e of nouvelles) {
  const t = new Date(e.debut).getTime(), nl = normN(e.lieu);
  const doublon = connus.some(r => {
    if (r.uid === e.uid) return false;
    // Un même post peut annoncer un dîner puis une soirée (Poissonchat le 31) : à plus de 2 h d'écart, ce sont deux sorties.
    if (postDe(r.uid) === postDe(e.uid) && Math.abs(new Date(r.debut).getTime() - t) > 2 * 3600e3) return false;
    const proche = Math.abs(new Date(r.debut).getTime() - t) <= 3600e3 || ((jourP(r.debut) === jourP(e.debut) || dateP(r.debut) === dateP(e.debut)) && (motCommun(r.titre, e.titre) || (r.source === e.source && NOUVEL_AN.test(sansAcc(r.titre)) && NOUVEL_AN.test(sansAcc(e.titre)))));
    if (!proche) return false;
    const memeNom = nl && normN(r.lieu) && (normN(r.lieu).includes(nl) || nl.includes(normN(r.lieu)));
    if (memeNom) return true;
    if (!r.lat || !e.lat) return false;
    const d = km(r.lat, r.lon, e.lat, e.lon);
    // Deux lieux suivis peuvent être voisins (F&K et Barrio Club, Super7 et Loft Club) : même heure ne suffit pas, il faut la même adresse ou un mot commun dans le titre. Pareil face à OpenAgenda (La Taverne du Perroquet et Le Complexe).
    const deuxComptes = /^Instagram @/.test(r.source || '') && r.source !== e.source;
    return deuxComptes ? (d < 0.01 && !(partage.has(r.source) && partage.has(e.source))) || (d < 0.15 && motCommun(r.titre, e.titre)) : d < 0.03 || (d < 0.15 && motCommun(r.titre, e.titre));
  });
  if (doublon) { console.log('  doublon, écarté :', e.titre, '@', e.lieu, e.debut); continue; }
  const i = ig.findIndex(r => r.uid === e.uid);
  if (i >= 0) ig[i] = e; else { ig.push(e); ajout++; }
  connus.push(e);
}
for (const e of ig) { const t = legendes[e.uid] || legendes[e.uid.replace(/-\d{1,2}$/, '')]; if (t) e.texte_long = t; }
writeJSON('data/ig.json', ig.sort((a, b) => a.debut.localeCompare(b.debut)));
const garde = Date.now() - 50 * 864e5;
writeJSON('data/ig_vus.json', Object.fromEntries(Object.entries(vus).filter(([, t]) => t > garde)));
writeJSON('data/ig_erreurs.json', { quand: new Date().toISOString(), reprise, erreurs });
console.log(`OK : ${aLire.length} posts lus, ${nouvelles.length} soirées trouvées, ${ajout} nouvelles. Erreurs : ${erreurs.length}`);
if (claude) console.log(`Claude : ${jetons.e} jetons lus, ${jetons.s} écrits (environ ${((jetons.e * 2 + jetons.s * 10) / 1e6).toFixed(3)} $ au tarif Sonnet)`);
erreurs.slice(0, 10).forEach(e => console.log(' -', e));
if (aLire.length && nouvelles.length === 0 && erreurs.length >= aLire.length) process.exit(1);
