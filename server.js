// Bolo Khata server: serves the app and stores each shop's ledger.
// Zero dependencies (Node's own http + fs), so `docker compose up` cannot fail on an install.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parse } from './public/parser.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const PORT = Number(process.env.PORT || 3000);
// Optional: a Gemini key lets the server understand sentences the rules can't.
// The app works fully without it; the UI then says "AI key not set".
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---- storage: one JSON file per shop, written atomically ----------------------
const shopFile = (shop) => path.join(DATA_DIR, `${shop.replace(/[^a-z0-9_-]/gi, '')}.json`);
const emptyLedger = () => ({ customers: [], entries: [] });
const load = (shop) => {
  try { return JSON.parse(fs.readFileSync(shopFile(shop), 'utf8')); } catch { return emptyLedger(); }
};
const save = (shop, ledger) => {
  const f = shopFile(shop);
  fs.writeFileSync(f + '.tmp', JSON.stringify(ledger));
  fs.renameSync(f + '.tmp', f);
};

const balances = (ledger) => {
  const b = Object.fromEntries(ledger.customers.map((c) => [c.id, 0]));
  for (const e of ledger.entries) b[e.customerId] = (b[e.customerId] || 0) + (e.type === 'credit' ? e.amount : -e.amount);
  return b;
};
const view = (ledger) => {
  const b = balances(ledger);
  return {
    customers: ledger.customers.map((c) => ({ ...c, balance: b[c.id] || 0 })).sort((x, y) => y.balance - x.balance),
    entries: ledger.entries.slice(-200).reverse(),
  };
};

// ---- demo data so judges see a living shop in one tap ------------------------
const DEMO = [
  ['Ramesh Kumar', '9845012345', [['credit', 340, 'atta, tel', 3], ['credit', 120, 'doodh', 2], ['payment', 200, '', 1]]],
  ['Ramesh Gupta', '', [['credit', 560, 'chawal, daal', 5]]],
  ['Sunita Devi', '9880023456', [['credit', 1250, 'monthly ration', 9], ['payment', 500, '', 4]]],
  ['Mohammed Irfan', '', [['credit', 75, 'chai, biscuit', 0]]],
  ['Lakshmi', '9900034567', [['credit', 410, 'sabun, tel', 6], ['payment', 410, '', 2]]],
];
const seed = () => {
  const ledger = emptyLedger();
  const now = Date.now();
  for (const [name, phone, rows] of DEMO) {
    const id = crypto.randomUUID();
    ledger.customers.push({ id, name, phone });
    for (const [type, amount, note, daysAgo] of rows)
      ledger.entries.push({ id: crypto.randomUUID(), customerId: id, type, amount, note, said: '', at: new Date(now - daysAgo * 86400000 - 3600000).toISOString() });
  }
  ledger.entries.sort((a, b) => a.at.localeCompare(b.at));
  return ledger;
};

// ---- optional AI fallback ------------------------------------------------------
const aiParse = async (text) => {
  const prompt = `You convert a kirana shopkeeper's spoken sentence (Hindi, Hinglish, English or another Indian language) into JSON for a credit ledger.
Return only JSON: {"intent":"credit|payment|balance|today|top|undo|unknown","name":string|null,"amount":number|null,"items":string[]}.
"credit" = customer took goods on credit (udhaar). "payment" = customer paid money back. Keep the name as spoken.
Sentence: ${JSON.stringify(text)}`;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_KEY}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`AI ${r.status}`);
  const j = await r.json();
  const out = JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
  return { ...out, items: out.items || [], text, by: 'ai' };
};

// ---- http -----------------------------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

const send = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
const readBody = (req) => new Promise((resolve, reject) => {
  let b = '';
  req.on('data', (c) => { b += c; if (b.length > 1e5) req.destroy(); });
  req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (e) { reject(e); } });
  req.on('error', reject);
});
const shopOf = (url) => (url.searchParams.get('shop') || 'demo').slice(0, 40).replace(/[^a-z0-9_-]/gi, '') || 'demo';

const api = async (req, res, url) => {
  const shop = shopOf(url);
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, ai: Boolean(GEMINI_KEY) });

  if (url.pathname === '/api/ledger' && req.method === 'GET') {
    const ledger = load(shop);
    return send(res, 200, { ...view(ledger), ai: Boolean(GEMINI_KEY) });
  }

  if (url.pathname === '/api/parse' && req.method === 'POST') {
    const { text = '' } = await readBody(req);
    const rule = parse(text);
    if (rule.intent !== 'unknown') return send(res, 200, { ...rule, by: 'rules' });
    if (!GEMINI_KEY) return send(res, 200, { ...rule, by: 'rules', ai: 'AI key not set' });
    try { return send(res, 200, await aiParse(text)); } catch (e) { return send(res, 200, { ...rule, by: 'rules', ai: `AI unavailable (${e.message})` }); }
  }

  if (url.pathname === '/api/entries' && req.method === 'POST') {
    const { type, amount, name, customerId, note = '', said = '', phone = '' } = await readBody(req);
    const amt = Math.round(Number(amount));
    if (!['credit', 'payment'].includes(type) || !(amt > 0) || amt > 10_000_000) return send(res, 400, { error: 'Bad entry' });
    const ledger = load(shop);
    let customer = customerId && ledger.customers.find((c) => c.id === customerId);
    if (!customer) {
      const clean = String(name || '').trim().slice(0, 60);
      if (!clean) return send(res, 400, { error: 'Name needed' });
      customer = { id: crypto.randomUUID(), name: clean, phone: String(phone).replace(/\D/g, '').slice(-10) };
      ledger.customers.push(customer);
    }
    const entry = { id: crypto.randomUUID(), customerId: customer.id, type, amount: amt, note: String(note).slice(0, 120), said: String(said).slice(0, 300), at: new Date().toISOString() };
    ledger.entries.push(entry);
    save(shop, ledger);
    return send(res, 200, { entry, customer, ...view(ledger) });
  }

  if (url.pathname.startsWith('/api/entries/') && req.method === 'DELETE') {
    const id = url.pathname.split('/').pop();
    const ledger = load(shop);
    const before = ledger.entries.length;
    ledger.entries = ledger.entries.filter((e) => e.id !== id);
    if (ledger.entries.length === before) return send(res, 404, { error: 'Not found' });
    // drop customers left with no entries (e.g. a new name that was a mis-hearing)
    const used = new Set(ledger.entries.map((e) => e.customerId));
    ledger.customers = ledger.customers.filter((c) => used.has(c.id) || c.phone);
    save(shop, ledger);
    return send(res, 200, view(ledger));
  }

  if (url.pathname.startsWith('/api/customers/') && req.method === 'PATCH') {
    const id = url.pathname.split('/').pop();
    const { phone = '' } = await readBody(req);
    const ledger = load(shop);
    const c = ledger.customers.find((x) => x.id === id);
    if (!c) return send(res, 404, { error: 'Not found' });
    c.phone = String(phone).replace(/\D/g, '').slice(-10);
    save(shop, ledger);
    return send(res, 200, view(ledger));
  }

  if (url.pathname === '/api/demo' && req.method === 'POST') {
    const ledger = seed();
    save(shop, ledger);
    return send(res, 200, view(ledger));
  }
  if (url.pathname === '/api/reset' && req.method === 'POST') {
    save(shop, emptyLedger());
    return send(res, 200, view(emptyLedger()));
  }
  return send(res, 404, { error: 'Not found' });
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const rel = url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^([/\\])+/, '');
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Not found');
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'Server error' });
  }
});

server.listen(PORT, () => console.log(`Bolo Khata on http://localhost:${PORT}  (AI: ${GEMINI_KEY ? 'on' : 'key not set'})`));
