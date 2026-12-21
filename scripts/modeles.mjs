// Diagnostic : quels modèles Gemini cette clé peut utiliser gratuitement (n'affiche jamais la clé).
const K = process.env.GEMINI_KEY;
const l = await (await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': K } })).json();
const noms = (l.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', ''));
console.log('modèles :', noms.join(', '));
for (const m of noms.filter(n => /flash|gemma/.test(n) && !/tts|image|audio|live|embed/.test(n))) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': K }, body: JSON.stringify({ contents: [{ parts: [{ text: 'Réponds juste OK' }] }] }) });
  const t = await r.text();
  console.log(m, r.status, r.ok ? '' : (t.match(/"message": "([^"]{0,160})/) || [])[1]);
  await new Promise(s => setTimeout(s, 1500));
}
