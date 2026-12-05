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
const BASES = ['https://www.wowhead.com/forever/fr', 'https://www.wowhead.com/classic/fr', 'https://www.wowhead.com/fr'];

function fromOpensearch(raw) {
  const j = JSON.parse(raw);
  const names = j[1] || [], det = j[4] || [];
  return names.map((n, i) => (det[i] && det[i][0] === 5) ? { id: det[i][1], name: n } : null).filter(Boolean);
}
function fromSuggestions(raw) {
  const j = JSON.parse(raw);
  return (j.results || []).filter(x => x.type === 5).map(x => ({ id: x.id, name: x.name }));
}
function fromHtml(html) {
  const out = [], seen = new Set();
  // datos embebidos (Listview de quests)
  for (const m of html.matchAll(/\{"[^{}]*\}/g)) {
    if (!/"name":/.test(m[0]) || !/"id":\d+/.test(m[0]) || !/"(reqlevel|xp|side)":/.test(m[0])) continue;
    try { const o = JSON.parse(m[0]); if (o.id && o.name && !seen.has(o.id)) { seen.add(o.id); out.push({ id: o.id, name: o.name }); } } catch (e) {}
  }
  // enlaces a /quest=ID
  for (const m of html.matchAll(/href="[^"]*?\/quest=(\d+)[^"]*"[^>]*>([^<]+)</g)) {
    const id = +m[1];
    if (!seen.has(id) && m[2].trim()) { seen.add(id); out.push({ id, name: decode(m[2].trim()) }); }
  }
  return out;
}

async function doSearch(q) {
  const attempts = [];
  const enc = encodeURIComponent(q);
  for (const base of BASES) {
    const strategies = [
      [`${base}/search?q=${enc}&opensearch`, fromOpensearch],
      [`${base}/search/suggestions-template?q=${enc}`, fromSuggestions],
      [`${base}/search?q=${enc}`, fromHtml]
    ];
    for (const [url, parse] of strategies) {
      const at = { url };
      attempts.push(at);
      try {
        const r = await fetch(url, { headers: HEADERS });
        const body = await r.text();
        at.status = r.status; at.len = body.length; at.snippet = body.slice(0, 160).replace(/\s+/g, ' ');
        if (!r.ok) continue;
        const found = parse(body);
        at.found = found.length;
        if (found.length) return { results: found.slice(0, 15), attempts };
      } catch (e) { at.error = e.message; }
    }
  }
  return { results: [], attempts };
}
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json([]);
  res.json((await doSearch(q)).results);
});
app.get('/api/debug', async (req, res) => {
  const q = String(req.query.q || 'invoquer').trim();
  res.json((await doSearch(q)).attempts);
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
