const express = require('express');
const path = require('path');
const app = express();
app.use(express.json({ limit: '200kb' }));
const fs = require('fs');
// Busca index.html en /public o, si subiste los archivos sueltos, en la raíz
const WEB = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname;
app.use(express.static(WEB, { index: 'index.html' }));
app.get('/', (req, res) => res.sendFile(path.join(WEB, 'index.html')));

const BASE = 'https://www.wowhead.com/forever/fr';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
  'Accept-Language': 'fr-FR,fr;q=0.9'
};
const MYMEMORY_EMAIL = process.env.MYMEMORY_EMAIL || ''; // opcional: sube el límite diario

function decode(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
}

async function getText(url) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' en ' + url);
  return r.text();
}

// --- Búsqueda de quests ---
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json([]);
  let out = [];
  try {
    const raw = await getText(`${BASE}/search/suggestions-template?q=${encodeURIComponent(q)}`);
    const j = JSON.parse(raw);
    out = (j.results || []).filter(x => x.type === 5).map(x => ({ id: x.id, name: x.name }));
  } catch (e) { console.error('suggestions:', e.message); }
  if (!out.length) {
    try {
      const html = await getText(`${BASE}/search?q=${encodeURIComponent(q)}`);
      const seen = new Set();
      const re = /href="(?:\/forever\/fr)?\/?quest=(\d+)[^"]*"[^>]*>([^<]+)</g;
      let m;
      while ((m = re.exec(html))) {
        if (!seen.has(m[1]) && m[2].trim()) { seen.add(m[1]); out.push({ id: +m[1], name: decode(m[2].trim()) }); }
      }
    } catch (e) { console.error('search html:', e.message); }
  }
  res.json(out.slice(0, 15));
});

// --- Texto de una quest ---
function section(html, name) {
  const re = new RegExp('<h2[^>]*>\\s*' + name + '\\s*</h2>([\\s\\S]*?)(?=<h2|<div class="(?:block|infobox)|<script|<table|$)', 'i');
  const m = html.match(re);
  if (!m) return '';
  return decode(m[1].replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, ''))
    .split('\n').map(s => s.trim()).filter(Boolean).join('\n');
}
app.get('/api/quest', async (req, res) => {
  const id = parseInt(req.query.id, 10);
  if (!id) return res.status(400).json({ error: 'id inválido' });
  try {
    const html = await getText(`${BASE}/quest=${id}`);
    const t = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = t ? decode(t[1].replace(/<[^>]+>/g, '')).trim() : 'Quest ' + id;
    const parts = ['Description', 'Progression', 'Achèvement'].map(n => section(html, n)).filter(Boolean);
    if (!parts.length) return res.status(502).json({ error: 'No pude extraer el texto (Wowhead pudo cambiar su formato o bloquear la petición).' });
    res.json({ id, title, text: parts.join('\n\n') });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// --- Traducción con MyMemory ---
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
