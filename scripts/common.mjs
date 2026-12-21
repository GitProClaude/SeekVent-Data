// Outils partagés par les robots Seekvent
import fs from 'node:fs';

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const readJSON = (p, def) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; } };
export const writeJSON = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 1) + '\n');
export const sansAcc = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const km = (a, b, c, d) => { const r = x => x * Math.PI / 180; const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
// Messes et offices religieux : ce ne sont pas des sorties
export const CULTE = /\b(messes?|evangile|liturgies?|vepres|adoration|catechese|catechisme|chapelet|prieres?|paroisse|nativite du seigneur|dimanche de l.avent|reunion des familles|mission dans l.eglise|repetition des chants|eucharistie|confessions?)\b/;

export async function getJSON(url, opts = {}, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const ac = new AbortController(); const to = setTimeout(() => ac.abort(), opts.timeout || 30000);
      const r = await fetch(url, { ...opts, signal: ac.signal }); clearTimeout(to);
      const t = await r.text();
      let j; try { j = JSON.parse(t); } catch { j = { raw: t.slice(0, 300) }; }
      if (!r.ok) { last = new Error(`HTTP ${r.status} ${url.split('?')[0]} ${JSON.stringify(j).slice(0, 300)}`); last.status = r.status; last.body = j; if (r.status < 500 && r.status !== 429) throw last; }
      else return j;
    } catch (e) { last = e; if (e.status && e.status < 500 && e.status !== 429) throw e; }
    await sleep(2000 * (i + 1));
  }
  throw last;
}
