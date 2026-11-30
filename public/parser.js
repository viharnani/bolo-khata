// Bolo Khata: turns a spoken sentence into a ledger action.
// Works on what the browser's speech recognition returns: Hinglish in Roman
// script ("Ramesh ko 340 ka udhaar"), Hindi in Devanagari ("रमेश को 340 का उधार"),
// or English ("Ramesh paid 200"). No API key, no network: pure rules, so it runs
// offline on a cheap phone and every decision is explainable.
// Shared by the browser (public/app.js) and the server tests.

// Devanagari keywords -> the Roman form the rules use.
const DEVANAGARI_WORDS = {
  'को': 'ko', 'का': 'ka', 'की': 'ki', 'के': 'ke', 'ने': 'ne', 'से': 'se', 'में': 'mein',
  'उधार': 'udhaar', 'उधारी': 'udhaar', 'खाते': 'khaate', 'खाता': 'khaata', 'लिखो': 'likho', 'लिख': 'likh', 'डालो': 'daalo',
  'दिए': 'diye', 'दिये': 'diye', 'दिया': 'diya', 'दे': 'de', 'दिए।': 'diye', 'जमा': 'jama', 'मिले': 'mile', 'मिला': 'mila',
  'वापस': 'wapas', 'लौटाए': 'lautaye', 'चुकाए': 'chukaye', 'भरे': 'bhare',
  'हिसाब': 'hisaab', 'बाकी': 'baaki', 'बाक़ी': 'baaki', 'कितना': 'kitna', 'कितने': 'kitne', 'है': 'hai', 'हैं': 'hain',
  'आज': 'aaj', 'गया': 'gaya', 'गए': 'gaye', 'सबसे': 'sabse', 'ज्यादा': 'zyada', 'ज़्यादा': 'zyada', 'किसका': 'kiska', 'किसके': 'kiske',
  'रद्द': 'cancel', 'गलत': 'galat', 'ग़लत': 'galat', 'हटाओ': 'hatao', 'हाँ': 'haan', 'हां': 'haan', 'नहीं': 'nahi',
  'रुपये': 'rupaye', 'रुपए': 'rupaye', 'रूपये': 'rupaye', 'रु': 'rs', 'और': 'aur',
  'किलो': 'kilo', 'लीटर': 'litre', 'पैकेट': 'packet', 'दर्जन': 'darjan',
  'एक': 'ek', 'दो': 'do', 'तीन': 'teen', 'चार': 'chaar', 'पांच': 'paanch', 'पाँच': 'paanch', 'छह': 'chhe', 'छः': 'chhe', 'सात': 'saat',
  'आठ': 'aath', 'नौ': 'nau', 'दस': 'das', 'बीस': 'bees', 'तीस': 'tees', 'चालीस': 'chaalees', 'पचास': 'pachaas', 'साठ': 'saath',
  'सत्तर': 'sattar', 'अस्सी': 'assi', 'नब्बे': 'nabbe', 'सौ': 'sau', 'हजार': 'hazaar', 'हज़ार': 'hazaar', 'डेढ़': 'dedh', 'ढाई': 'dhaai', 'साढ़े': 'saadhe',
  'चावल': 'chawal', 'आटा': 'atta', 'तेल': 'tel', 'चीनी': 'cheeni', 'दाल': 'daal', 'दूध': 'doodh', 'साबुन': 'sabun', 'अंडे': 'ande', 'ब्रेड': 'bread',
};
const DEVANAGARI_DIGITS = '०१२३४५६७८९';

// Devanagari -> everyday Roman spelling, so "रमेश" matches a saved "Ramesh".
// Short-vowel style (आ -> a, ई -> i) because that is how names are usually typed.
const CONS = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh',
  'स': 's', 'ह': 'h', 'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'फ़': 'f', 'ड़': 'r', 'ढ़': 'rh' };
const VOWELS = { 'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au' };
const MATRAS = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au' };
export const translit = (word) => {
  const w = word.normalize('NFC');
  let out = '';
  const chars = [...w];
  for (let i = 0; i < chars.length; i++) {
    let c = chars[i];
    if (chars[i + 1] === '़') { c += '़'; i++; }
    if (CONS[c] !== undefined) {
      const before = out;
      out += CONS[c];
      const next = chars[i + 1];
      if (next === '्') { i++; continue; }
      if (MATRAS[next] !== undefined) { out += MATRAS[next]; i++; continue; }
      // inherent "a", dropped at the end of a word (रमेश -> ramesh, not ramesha)
      const atEnd = i + 1 >= chars.length || /[\s]/.test(next) || next === 'ं' || next === 'ँ';
      // Hindi drops a middle "a" between a vowel and a voweled consonant (इरफ़ान -> irfan, कमला -> kamla)
      const nextIsCons = CONS[next] !== undefined || CONS[(next || '') + '़'] !== undefined;
      const k = chars[i + 2] === '़' ? i + 3 : i + 2;
      const nextHasVowel = nextIsCons && k < chars.length && chars[k] !== '्' && !/\s/.test(chars[k]);
      const prevVowel = /[aeiou]$/.test(before);
      if (!atEnd && !(prevVowel && nextHasVowel)) out += 'a';
    } else if (VOWELS[c] !== undefined) out += VOWELS[c];
    else if (c === 'ं' || c === 'ँ') out += 'n';
    else if (c === 'ः') out += 'h';
    else if (!/[\u0900-\u097F]/.test(c)) out += c;
  }
  return out;
};

const UNITS = {
  zero: 0, ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4, paanch: 5, panch: 5, five: 5,
  chhe: 6, chhah: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, bees: 20, twenty: 20, tees: 30, thirty: 30, chaalees: 40, chalis: 40, forty: 40,
  pachaas: 50, pachas: 50, fifty: 50, saath: 60, sixty: 60, sattar: 70, seventy: 70, assi: 80, eighty: 80, nabbe: 90, ninety: 90,
};
const MULTIPLIERS = { sau: 100, hundred: 100, hazaar: 1000, hazar: 1000, thousand: 1000 };
const FRACTION = { dedh: 1.5, dhaai: 2.5, dhai: 2.5, saadhe: 0.5 };

const CREDIT_WORDS = ['udhaar', 'udhar', 'udhari', 'credit', 'khaate', 'khata', 'khaata', 'likho', 'likh', 'daalo', 'owes', 'borrowed', 'took'];
const PAYMENT_WORDS = ['diye', 'diya', 'jama', 'mile', 'mila', 'wapas', 'lautaye', 'chukaye', 'bhare', 'paid', 'pay', 'returned', 'gave', 'received', 'deposit'];
const BALANCE_WORDS = ['hisaab', 'hisab', 'baaki', 'baki', 'balance', 'owe', 'kitna', 'kitne', 'due'];
const UNDO_WORDS = ['cancel', 'galat', 'hatao', 'undo', 'wrong', 'delete'];
const ITEM_WORDS = ['chawal', 'rice', 'atta', 'aata', 'tel', 'oil', 'cheeni', 'sugar', 'daal', 'dal', 'doodh', 'milk', 'sabun', 'soap', 'ande', 'eggs', 'bread', 'chai', 'tea', 'biscuit', 'namak', 'salt', 'masala', 'ghee', 'maggi', 'paneer', 'dahi', 'curd'];
// Words that are never a customer's name.
const STOP = new Set(['ko', 'ka', 'ki', 'ke', 'ne', 'se', 'mein', 'hai', 'hain', 'aur', 'and', 'the', 'to', 'of', 'for', 'rs', 'rupaye', 'rupees', 'rupee', 'ruppe', 'please',
  'give', 'add', 'write', 'kilo', 'kg', 'litre', 'liter', 'packet', 'darjan', 'dozen', 'aaj', 'today', 'gaya', 'gaye', 'kitna', 'kitne', 'how', 'much', 'does', 'did', 'has',
  'kal', 'parso', 'bhai', 'ji', 'sir', 'madam', 'is', 'a', 'an', 'my', 'from', 'back', 'he', 'she', 'total', 'haan', 'nahi', 'yes', 'no', 'ok', 'okay']);

export const normalize = (raw) => {
  let s = String(raw || '').trim();
  s = s.replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)));
  s = s.replace(/₹\s?/g, ' rs ');
  // Replace Devanagari keywords; keep other Devanagari words (names) as they are.
  s = s.split(/\s+/).map((w) => {
    const bare = w.replace(/[।,.!?]/g, '');
    if (DEVANAGARI_WORDS[bare]) return DEVANAGARI_WORDS[bare];
    return /[\u0900-\u097F]/.test(bare) ? translit(bare) : bare;
  }).join(' ');
  s = s.replace(/(\d),(\d)/g, '$1$2');
  return s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s.]/gu, ' ').replace(/\s+/g, ' ').trim();
};

// Reads the first amount in the token list. Handles "340", "do sau", "dedh sau",
// "saadhe teen sau", "two hundred fifty", "1.5 hazaar". Returns {value, start, end}.
export const findAmount = (tokens) => {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const isNum = /^\d+(\.\d+)?$/.test(t);
    if (!isNum && !(t in UNITS) && !(t in FRACTION)) continue;
    // a small number right before a unit word is a quantity ("do kilo"), not money
    if ((isNum || t in UNITS) && ['kilo', 'kg', 'litre', 'liter', 'packet', 'darjan', 'dozen'].includes(tokens[i + 1])) { i++; continue; }
    let total = 0, current = 0, j = i, used = false, frac = 0;
    for (; j < tokens.length; j++) {
      const w = tokens[j];
      if (/^\d+(\.\d+)?$/.test(w)) { current += Number(w); used = true; }
      else if (w in FRACTION) { frac = FRACTION[w]; used = true; }
      else if (w in UNITS) { current += UNITS[w]; used = true; }
      else if (w in MULTIPLIERS && used) {
        const m = MULTIPLIERS[w];
        let base = current || 1;
        if (frac === 0.5) base += 0.5; else if (frac) base = frac;
        frac = 0;
        if (m === 1000) { total = (total + base) * m; current = 0; } else { total += base * m; current = 0; }
      } else if (w === 'and' && used) continue;
      else break;
    }
    if (!used) continue;
    const value = Math.round(total + current + (frac && frac !== 0.5 ? frac : 0));
    if (value > 0) return { value, start: i, end: j };
  }
  return null;
};

const hasAny = (tokens, words) => tokens.some((t) => words.includes(t));

const titleCase = (s) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

// The customer's name: the words before "ko/ka/ne/se/ki" (Hindi word order), or
// after "give/paid by/does" (English). Unknown words that are not keywords.
export const findName = (tokens, amount) => {
  const skip = (t, i) => STOP.has(t) || CREDIT_WORDS.includes(t) || PAYMENT_WORDS.includes(t) || BALANCE_WORDS.includes(t) || UNDO_WORDS.includes(t)
    || ITEM_WORDS.includes(t) || /^\d/.test(t) || t in UNITS || t in MULTIPLIERS || t in FRACTION || (amount && i >= amount.start && i < amount.end);
  const markers = ['ko', 'ka', 'ki', 'ke', 'ne', 'se'];
  const mi = tokens.findIndex((t) => markers.includes(t));
  if (mi > 0) {
    const words = [];
    for (let k = mi - 1; k >= 0 && words.length < 2; k--) { if (skip(tokens[k], k)) break; words.unshift(tokens[k]); }
    if (words.length) return titleCase(words.join(' '));
  }
  const words = [];
  for (let k = 0; k < tokens.length; k++) {
    if (skip(tokens[k], k)) { if (words.length) break; continue; }
    words.push(tokens[k]);
    if (words.length === 2) break;
  }
  return words.length ? titleCase(words.join(' ')) : null;
};

export const findItems = (tokens, amount) => {
  const items = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!ITEM_WORDS.includes(tokens[i])) continue;
    // carry a quantity like "do kilo" / "2 litre" that comes right before the item
    let qty = '';
    const unit = tokens[i - 1];
    if (['kilo', 'kg', 'litre', 'liter', 'packet', 'darjan', 'dozen'].includes(unit)) {
      const n = tokens[i - 2];
      const q = /^\d+$/.test(n) ? n : UNITS[n];
      if (q !== undefined && !(amount && i - 2 >= amount.start && i - 2 < amount.end)) qty = `${q} ${unit === 'kg' ? 'kilo' : unit} `;
    }
    items.push(qty + tokens[i]);
  }
  return [...new Set(items)];
};

/**
 * parse("Ramesh ko 340 ka udhaar, do kilo atta aur tel")
 *   -> { intent: 'credit', name: 'Ramesh', amount: 340, items: ['2 kilo atta', 'tel'] }
 * intents: credit | payment | balance | today | top | undo | confirm | reject | unknown
 */
export const parse = (raw) => {
  const text = normalize(raw);
  const tokens = text.split(' ').filter(Boolean);
  if (!tokens.length) return { intent: 'unknown', text };
  if (tokens.length <= 3 && hasAny(tokens, ['haan', 'yes', 'save', 'theek', 'sahi', 'ok', 'okay', 'confirm'])) return { intent: 'confirm', text };
  if (tokens.length <= 3 && hasAny(tokens, ['nahi', 'no', 'mat'])) return { intent: 'reject', text };
  if (hasAny(tokens, UNDO_WORDS) && tokens.length <= 6) return { intent: 'undo', text };

  const amount = findAmount(tokens);
  if (hasAny(tokens, ['aaj', 'today']) && !amount) return { intent: 'today', text };
  if (hasAny(tokens, ['sabse', 'most', 'top', 'highest']) && !amount) return { intent: 'top', text };

  const name = findName(tokens, amount);
  const items = findItems(tokens, amount);
  const credit = hasAny(tokens, CREDIT_WORDS) || (items.length > 0 && !hasAny(tokens, PAYMENT_WORDS));
  const payment = hasAny(tokens, PAYMENT_WORDS) && !hasAny(tokens, ['udhaar', 'udhar', 'credit', 'khaate']);

  if (amount && name && payment) return { intent: 'payment', name, amount: amount.value, items: [], text };
  if (amount && name && (credit || tokens.includes('ko'))) return { intent: 'credit', name, amount: amount.value, items, text };
  if (name && !amount && hasAny(tokens, BALANCE_WORDS)) return { intent: 'balance', name, text };
  if (amount && !name) return { intent: 'unknown', reason: 'name', amount: amount.value, text };
  if (name && !amount && (credit || payment)) return { intent: 'unknown', reason: 'amount', name, text };
  return { intent: 'unknown', text };
};

// Small edit distance, for "Kaun sa Ramesh?" and for spelling drift between
// recognitions ("Suresh" vs "Suresh ji", "Mohammed" vs "Mohammad").
export const distance = (a, b) => {
  a = a.toLowerCase(); b = b.toLowerCase();
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};

/** Customers that a spoken name could mean. Exact first, then same first name, then near spellings. */
export const matchCustomers = (spoken, customers) => {
  const s = spoken.toLowerCase().trim();
  const exact = customers.filter((c) => c.name.toLowerCase() === s);
  if (exact.length) return exact;
  const first = customers.filter((c) => c.name.toLowerCase().split(' ')[0] === s.split(' ')[0]);
  if (first.length) return first;
  return customers.filter((c) => distance(c.name.split(' ')[0], s.split(' ')[0]) <= (s.length > 5 ? 2 : 1));
};

export const rupees = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
