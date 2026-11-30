import { parse, matchCustomers, rupees } from './parser.js';

// ---- per-device shop id (each phone is its own shop) -------------------------
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
let shop = store.get('bk_shop', null);
if (!shop) { shop = 's' + Math.random().toString(36).slice(2, 10); store.set('bk_shop', shop); }
const q = `?shop=${shop}`;

const $ = (id) => document.getElementById(id);
const state = { customers: [], entries: [], lang: store.get('bk_lang', 'hi-IN'), pending: null, lastEntryId: null, ai: false };

const api = async (path, opts = {}) => {
  const r = await fetch(`/api/${path}${q}`, { headers: { 'content-type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'Request failed');
  return j;
};

// ---- speaking back (read-back is how a shopkeeper trusts a money ledger) -----
const speak = (hi, en) => {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(state.lang === 'hi-IN' ? hi : en);
  u.lang = state.lang;
  u.rate = 1;
  const v = speechSynthesis.getVoices().find((x) => x.lang === state.lang) || speechSynthesis.getVoices().find((x) => x.lang.startsWith(state.lang.slice(0, 2)));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
};

// ---- listening ----------------------------------------------------------------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false;
const setMic = (on) => {
  listening = on;
  $('mic').classList.toggle('live', on);
  $('micHint').textContent = on ? 'Sun raha hoon… boliye' : (SR ? 'Tap karke boliye' : 'Is browser mein mic nahi chalta. Neeche likhiye.');
};
const startListening = () => {
  if (!SR) { toast('Voice needs Chrome / Android. Type below instead.'); $('typeInput').focus(); return; }
  if (listening) { rec?.stop(); return; }
  speechSynthesis?.cancel();
  rec = new SR();
  rec.lang = state.lang;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  // Chrome sometimes stops listening without marking the last result final,
  // so remember what was heard and act on it when listening ends.
  let heardText = '', done = false;
  rec.onresult = (e) => {
    heardText = Array.from(e.results).map((r) => r[0].transcript).join(' ').trim();
    $('heard').textContent = `“${heardText}”`;
    const last = e.results[e.results.length - 1];
    if (last.isFinal && !done) { done = true; handle(heardText); }
  };
  rec.onerror = (e) => {
    setMic(false);
    if (e.error === 'not-allowed') toast('Mic permission blocked. Allow the microphone, or type below.');
    else if (e.error === 'no-speech') toast('Kuch suna nahi. Phir se boliye.');
    else if (e.error === 'network') toast('Voice needs internet in this browser. Type below.');
  };
  rec.onend = () => {
    setMic(false);
    if (!done && heardText) { done = true; handle(heardText); }
  };
  rec.start();
  setMic(true);
};

// ---- understanding -------------------------------------------------------------
async function understand(text) {
  const local = parse(text);
  if (local.intent !== 'unknown') return { ...local, by: 'rules' };
  // Rules didn't get it: the server can ask an AI model if a key is set.
  try { return await api('parse', { method: 'POST', body: { text } }); } catch { return local; }
}

async function handle(text) {
  $('heard').textContent = `“${text}”`;
  const r = await understand(text);
  $('aiNote').textContent = r.ai ? `Samjha nahi. (${r.ai})` : '';

  if (r.intent === 'confirm' && state.pending) return commit();
  if (r.intent === 'reject' && state.pending) return cancelPending('Theek hai, nahi likha.');
  if (r.intent === 'undo') return undo();
  if (r.intent === 'today') return sayToday();
  if (r.intent === 'top') return sayTop();
  if (r.intent === 'balance') return sayBalance(r.name);
  if (r.intent === 'credit' || r.intent === 'payment') return propose(r, text);

  if (r.reason === 'name') { speak('Kiske naam pe likhoon?', 'Whose name should I write it under?'); return showMessage(`Kiska udhaar? Naam ke saath boliye, jaise <em>"Ramesh ko ${r.amount} ka udhaar"</em>`); }
  if (r.reason === 'amount') { speak('Kitne rupaye?', 'How much?'); return showMessage(`${esc(r.name)}: kitne rupaye? Jaise <em>"${esc(r.name)} ko 200 ka udhaar"</em>`); }
  speak('Samjha nahi, phir se boliye', "Sorry, I didn't get that");
  showMessage('Samjha nahi. Aise boliye: <em>"Ramesh ko 340 ka udhaar"</em> ya <em>"Ramesh ne 200 diye"</em>');
}

// Step 1: work out which customer, then show a card to confirm. Nothing is
// saved until the shopkeeper says "haan" or taps Save: one wrong amount
// breaks trust in a money ledger.
function propose(r, said) {
  const matches = matchCustomers(r.name, state.customers);
  const base = { type: r.intent, amount: r.amount, note: (r.items || []).join(', '), said, spokenName: r.name };
  if (matches.length > 1) {
    state.pending = { ...base, choices: matches };
    speak(`Kaun sa ${r.name}?`, `Which ${r.name}?`);
    return renderCard();
  }
  state.pending = matches.length === 1 ? { ...base, customerId: matches[0].id, name: matches[0].name } : { ...base, name: r.name, isNew: true };
  readBack();
  renderCard();
}

const readBack = () => {
  const p = state.pending;
  const hi = p.type === 'credit' ? `${p.name} को ${p.amount} रुपये उधार। सही है?` : `${p.name} ने ${p.amount} रुपये जमा किए। सही है?`;
  const en = p.type === 'credit' ? `${p.name}, ${p.amount} rupees on credit. Correct?` : `${p.name} paid ${p.amount} rupees. Correct?`;
  speak(hi, en);
};

function renderCard() {
  const p = state.pending, card = $('card');
  if (!p) { card.className = 'card hidden'; card.innerHTML = ''; return; }
  if (p.choices) {
    card.className = 'card ask';
    card.innerHTML = `<p class="q">Kaun sa <b>${esc(p.spokenName)}</b>?</p>
      <div class="choices">${p.choices.map((c) => `<button class="btn ghost" data-pick="${c.id}">${esc(c.name)}<small>${rupees(c.balance)} baaki</small></button>`).join('')}
      <button class="btn ghost" data-pick="new">+ Naya grahak "${esc(p.spokenName)}"</button></div>
      <button class="link" data-act="cancel">Cancel</button>`;
    return;
  }
  const credit = p.type === 'credit';
  const cust = state.customers.find((c) => c.id === p.customerId);
  const after = (cust?.balance || 0) + (credit ? p.amount : -p.amount);
  card.className = `card ${credit ? 'credit' : 'payment'}`;
  card.innerHTML = `
    <div class="row"><span class="tag">${credit ? 'UDHAAR' : 'JAMA'}</span>${p.isNew ? '<span class="tag new">naya grahak</span>' : ''}</div>
    <p class="who">${esc(p.name)}</p>
    <p class="amt">${credit ? '+' : '−'} ${rupees(p.amount)}</p>
    ${p.note ? `<p class="note-line">${esc(p.note)}</p>` : ''}
    <p class="after">Ab baaki: <b>${rupees(after)}</b></p>
    <div class="actions">
      <button class="btn primary" data-act="save">✔ Haan, likho</button>
      <button class="btn ghost" data-act="cancel">✕ Nahi</button>
    </div>
    <p class="tiny">Ya mic dabake boliye "haan" / "nahi"</p>`;
}

$('card').addEventListener('click', (e) => {
  const pick = e.target.closest('[data-pick]')?.dataset.pick;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (pick) {
    const p = state.pending;
    if (pick === 'new') state.pending = { ...p, choices: null, name: p.spokenName, isNew: true };
    else { const c = state.customers.find((x) => x.id === pick); state.pending = { ...p, choices: null, customerId: c.id, name: c.name }; }
    readBack();
    renderCard();
  }
  if (act === 'save') commit();
  if (act === 'cancel') cancelPending('Theek hai, nahi likha.');
});

async function commit() {
  const p = state.pending;
  if (!p || p.choices) return;
  state.pending = null;
  renderCard();
  try {
    const r = await api('entries', { method: 'POST', body: { type: p.type, amount: p.amount, name: p.name, customerId: p.customerId, note: p.note, said: p.said } });
    apply(r);
    state.lastEntryId = r.entry.id;
    const bal = state.customers.find((c) => c.id === r.customer.id)?.balance || 0;
    speak(`लिख दिया। ${r.customer.name} का बाकी ${bal} रुपये।`, `Saved. ${r.customer.name} now owes ${bal} rupees.`);
    toast(`✔ Likh diya · ${r.customer.name}: ${rupees(bal)} baaki`, true);
  } catch (e) { toast(e.message); }
}

function cancelPending(msg) {
  state.pending = null;
  renderCard();
  speak('ठीक है', 'Okay');
  toast(msg);
}

async function undo() {
  if (!state.lastEntryId) { speak('Hatane ke liye kuch nahi', 'Nothing to undo'); return toast('Hatane ke liye kuch nahi.'); }
  apply(await api(`entries/${state.lastEntryId}`, { method: 'DELETE' }));
  state.lastEntryId = null;
  speak('पिछली एंट्री हटा दी', 'Removed the last entry');
  toast('↩ Pichhli entry hata di');
}

const isToday = (iso) => new Date(iso).toDateString() === new Date().toDateString();
const todayTotals = () => state.entries.filter((e) => isToday(e.at)).reduce((t, e) => (t[e.type] += e.amount, t), { credit: 0, payment: 0 });

function sayToday() {
  const t = todayTotals();
  speak(`आज ${t.credit} रुपये उधार गया, ${t.payment} रुपये जमा हुए।`, `Today: ${t.credit} rupees given on credit, ${t.payment} rupees collected.`);
  showMessage(`Aaj: <b>${rupees(t.credit)}</b> udhaar gaya, <b>${rupees(t.payment)}</b> jama hua.`);
}
function sayTop() {
  const top = state.customers.filter((c) => c.balance > 0).slice(0, 3);
  if (!top.length) { speak('किसी का बाकी नहीं है', 'Nobody owes anything'); return showMessage('Kisi ka baaki nahi hai. 🎉'); }
  speak(top.map((c) => `${c.name} ${c.balance} रुपये`).join(', '), top.map((c) => `${c.name} ${c.balance} rupees`).join(', '));
  showMessage('Sabse zyada baaki: ' + top.map((c) => `<b>${esc(c.name)}</b> ${rupees(c.balance)}`).join(' · '));
}
function sayBalance(name) {
  const m = matchCustomers(name, state.customers);
  if (!m.length) { speak(`${name} का कोई खाता नहीं`, `No account for ${name}`); return showMessage(`<b>${esc(name)}</b> ka koi khata nahi mila.`); }
  speak(m.map((c) => `${c.name} का बाकी ${c.balance} रुपये`).join('. '), m.map((c) => `${c.name} owes ${c.balance} rupees`).join('. '));
  if (m.length === 1) return openDetail(m[0].id);
  showMessage(m.map((c) => `<b>${esc(c.name)}</b>: ${rupees(c.balance)}`).join(' · '));
}

function showMessage(html) {
  state.pending = null;
  const card = $('card');
  card.className = 'card info';
  card.innerHTML = `<p>${html}</p>`;
}

// ---- rendering ----------------------------------------------------------------
function apply(r) {
  if (r.customers) state.customers = r.customers;
  if (r.entries) state.entries = r.entries;
  render();
}

function render() {
  const due = state.customers.reduce((s, c) => s + Math.max(0, c.balance), 0);
  const t = todayTotals();
  $('statDue').textContent = rupees(due);
  $('statToday').textContent = rupees(t.credit);
  $('statPaid').textContent = rupees(t.payment);
  $('custCount').textContent = state.customers.length ? `(${state.customers.length})` : '';
  $('empty').style.display = state.customers.length ? 'none' : 'block';
  $('customers').innerHTML = state.customers.map((c) => {
    const last = state.entries.find((e) => e.customerId === c.id);
    return `<li><button class="cust" data-id="${c.id}">
      <span class="avatar">${esc(c.name.slice(0, 1))}</span>
      <span class="cname">${esc(c.name)}<small>${last ? ago(last.at) + ' · ' + (last.type === 'credit' ? 'udhaar ' : 'jama ') + rupees(last.amount) : ''}</small></span>
      <span class="cbal ${c.balance > 0 ? 'due' : 'clear'}">${c.balance > 0 ? rupees(c.balance) : 'clear ✓'}</span></button></li>`;
  }).join('');
}

$('customers').addEventListener('click', (e) => {
  const id = e.target.closest('[data-id]')?.dataset.id;
  if (id) openDetail(id);
});

const waLink = (c) => {
  const msg = `Namaste ${c.name} ji, aapka ${rupees(c.balance)} ka udhaar baaki hai. Suvidha anusaar jama kar dijiye. Dhanyavaad! (Bolo Khata se bheja gaya)`;
  return `https://wa.me/${c.phone ? '91' + c.phone : ''}?text=${encodeURIComponent(msg)}`;
};

function openDetail(id) {
  const c = state.customers.find((x) => x.id === id);
  if (!c) return;
  const rows = state.entries.filter((e) => e.customerId === id);
  const d = $('detail');
  d.innerHTML = `
    <div class="d-head"><div><h3>${esc(c.name)}</h3><p class="muted">${c.phone ? '+91 ' + c.phone : 'Phone number nahi'}</p></div>
      <button class="close" aria-label="Close" data-close>✕</button></div>
    <p class="d-bal ${c.balance > 0 ? 'due' : 'clear'}">${c.balance > 0 ? rupees(c.balance) + ' baaki' : 'Sab clear ✓'}</p>
    <div class="d-actions">
      ${c.balance > 0 ? `<a class="btn wa" target="_blank" rel="noopener" href="${waLink(c)}">WhatsApp reminder bhejo</a>` : ''}
      <form class="phone" data-phone="${c.id}"><input inputmode="numeric" placeholder="Mobile number" value="${c.phone || ''}" aria-label="Mobile number" /><button class="btn small">Save</button></form>
    </div>
    <ul class="hist">${rows.map((e) => `<li><span class="${e.type}">${e.type === 'credit' ? '+ ' : '− '}${rupees(e.amount)}</span>
      <span>${e.type === 'credit' ? 'Udhaar' : 'Jama'}${e.note ? ' · ' + esc(e.note) : ''}<small>${new Date(e.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${e.said ? ' · “' + esc(e.said) + '”' : ''}</small></span></li>`).join('') || '<li class="muted">Koi entry nahi</li>'}</ul>`;
  d.showModal();
}
$('detail').addEventListener('click', (e) => { if (e.target.dataset.close !== undefined || e.target === $('detail')) $('detail').close(); });
$('detail').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = e.target.dataset.phone;
  apply(await api(`customers/${id}`, { method: 'PATCH', body: { phone: e.target.querySelector('input').value } }));
  toast('Number save ho gaya');
  openDetail(id);
});

// ---- small helpers ---------------------------------------------------------------
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return 'abhi';
  if (m < 60) return `${m} min pehle`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ghante pehle`;
  return `${Math.round(h / 24)} din pehle`;
}
let toastTimer;
function toast(msg, good = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast show ${good ? 'good' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), 2800);
}

// ---- wiring ------------------------------------------------------------------------
$('mic').addEventListener('click', startListening);
$('typeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('typeInput').value.trim();
  if (v) { handle(v); $('typeInput').value = ''; }
});
$('examples').addEventListener('click', (e) => { if (e.target.classList.contains('ex')) handle(e.target.textContent); });
document.querySelectorAll('.lang .chip').forEach((b) => b.addEventListener('click', () => {
  state.lang = b.dataset.lang;
  store.set('bk_lang', state.lang);
  document.querySelectorAll('.lang .chip').forEach((x) => x.classList.toggle('on', x === b));
}));
document.querySelectorAll('.lang .chip').forEach((x) => x.classList.toggle('on', x.dataset.lang === state.lang));
$('demoBtn').addEventListener('click', async () => {
  if (state.customers.length && !confirm('Demo data se aapka khata badal jayega. Theek hai?')) return;
  apply(await api('demo', { method: 'POST' }));
  toast('Demo dukaan load ho gayi');
});
if ('speechSynthesis' in window) speechSynthesis.getVoices();
setMic(false);

// test hook: lets the automated demo feed sentences exactly as speech recognition would
window.boloKhata = { handle, state };

api('ledger').then((r) => { state.ai = r.ai; apply(r); }).catch(() => toast('Server se connect nahi hua'));
