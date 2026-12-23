// Résumés courts (demande de Max, 23/12) : Claude Haiku écrit 2 phrases à partir du texte complet de l'organisateur.
// Chaque résumé est gardé dans data/resumes.json : un événement n'est résumé qu'une fois (coût minime).
// Sans clé ou en cas d'erreur, on garde le texte raccourci fait par openagenda.mjs.
import crypto from 'node:crypto';
import { readJSON, writeJSON } from './common.mjs';

const FICHIER = 'data/oa.json', CACHE = 'data/resumes.json';
const rows = readJSON(FICHIER, []);
const cache = readJSON(CACHE, {});
const cle = r => r.uid + ':' + crypto.createHash('sha1').update(r.texte_long || '').digest('hex').slice(0, 10);
const aFaire = rows.filter(r => (r.texte_long || '').length > 220 && !cache[cle(r)]);
console.log('à résumer', aFaire.length, 'sur', rows.length);

if (aFaire.length && process.env.ANTHROPIC_KEY) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const claude = new Anthropic({ apiKey: process.env.ANTHROPIC_KEY });
  const jetons = { e: 0, s: 0 };
  for (let i = 0; i < Math.min(aFaire.length, 120); i += 10) {
    const lot = aFaire.slice(i, i + 10);
    const texte = lot.map((r, k) => `### ${k}\nTitre : ${r.titre}\nLieu : ${r.lieu}\nTexte : ${r.texte_long}`).join('\n\n');
    try {
      const r = await claude.messages.create({
        model: 'claude-haiku-5-5', max_tokens: 3000, output_config: { effort: 'low' },
        messages: [{ role: 'user', content: `Pour chaque sortie ci-dessous, écris un résumé en français pour une appli de sorties : 2 phrases courtes, 220 caractères au maximum, qui disent ce qui se passe et donnent envie. Pas de date, pas d'heure, pas de prix, pas d'adresse (déjà affichés). Pas de guillemets ni d'emoji.\nRéponds seulement avec un JSON : {"resumes": ["résumé 0", "résumé 1", ...]} dans le même ordre.\n\n${texte}` }]
      });
      jetons.e += r.usage?.input_tokens || 0; jetons.s += r.usage?.output_tokens || 0;
      const t = r.content.filter(b => b.type === 'text').map(b => b.text).join('');
      const j = JSON.parse((t.match(/\{[\s\S]*\}/) || ['{}'])[0]);
      (j.resumes || []).forEach((s, k) => { s = String(s || '').trim(); if (lot[k] && s.length > 30) cache[cle(lot[k])] = s.slice(0, 260); });
    } catch (e) { console.log('résumé impossible pour ce lot :', String(e.message).slice(0, 160)); }
  }
  console.log(`jetons Haiku : ${jetons.e} lus, ${jetons.s} écrits (≈ ${((jetons.e * 0.1 + jetons.s * 0.5) / 1e6).toFixed(4)} $)`);
}

let n = 0;
for (const r of rows) { const s = cache[cle(r)]; if (s) { r.description = (/^COMPLET\./.test(r.description) ? 'COMPLET. ' : '') + s; n++; } }
const vivants = new Set(rows.map(cle));
writeJSON(CACHE, Object.fromEntries(Object.entries(cache).filter(([k]) => vivants.has(k))));
writeJSON(FICHIER, rows);
console.log('résumés en place', n);
