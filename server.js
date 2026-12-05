const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();
app.use(express.json({ limit: '200kb' }));

// Busca index.html en /public o, si quedó suelto, en la raíz
const WEB = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname;
app.use(express.static(WEB, { index: 'index.html' }));
app.get('/', (req, res) => res.sendFile(path.join(WEB, 'index.html')));

const MYMEMORY_EMAIL = process.env.MYMEMORY_EMAIL || ''; // opcional: sube el límite diario

function decode(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
}

// --- Traducción francés → español con MyMemory ---
const cache = new Map();
async function tr(s) {
  if (cache.has(s)) return cache.get(s);
  const clean = s.replace(/<([^>]+)>/g, '$1').slice(0, 480);
  let url = 'https://api.mymemory.translated.net/get?langpair=fr|es&q=' + encodeURIComponent(clean);
  if (MYMEMORY_EMAIL) url += '&de=' + encodeURIComponent(MYMEMORY_EMAIL);
  try {
    const j = await (await fetch(url)).json();
    let t = (j.responseData && j.responseData.translatedText) || '';
    if (/MYMEMORY WARNING/i.test(t) || j.responseStatus === 429) return '';
    t = decode(t);
    cache.set(s, t);
    return t;
  } catch (e) { return ''; }
}
app.post('/api/translate', async (req, res) => {
  const sents = Array.isArray(req.body.sentences) ? req.body.sentences.slice(0, 80) : [];
  const out = new Array(sents.length).fill('');
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < sents.length) { const i = next++; out[i] = await tr(String(sents[i])); }
  }));
  res.json(out);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('WoW Français en puerto ' + PORT));
