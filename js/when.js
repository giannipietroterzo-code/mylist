// Date, orari e promemoria senza AI: "alle 16:00", "tra 20 minuti", "domani", "avvisami mezz'ora prima"
// Una voce può avere: due (YYYY-MM-DD), time (HH:MM), remind (minuti di anticipo, 0 = all'ora; null = nessun avviso)
// e repeat ({ every: 'day' | 'week' | 'month', n: 1, days: [0-6] | null }): quando la completi passa alla volta successiva
// e nag (minuti): avviso insistente, dopo il primo avviso torna ogni nag minuti finché la voce non è fatta

export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export const addDays = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return dayKey(d); };

// Momento dell'avviso (ms) o null
export function remindAt(it) {
  if (!it.due || !it.time || it.remind == null) return null;
  return new Date(`${it.due}T${it.time}:00`).getTime() - it.remind * 60000;
}

// "tra 20 minuti" → scadenza e orario esatti
export function fromNow(min, now = new Date()) {
  const d = new Date(now.getTime() + min * 60000);
  return { due: dayKey(d), time: hhmm(d) };
}

// Orario senza giorno: oggi se non è ancora passato, altrimenti domani
export const dayFor = (time, now = new Date()) => (time > hhmm(now) ? dayKey(now) : addDays(1, now));

// ---------- Ricorrenze ----------
const DAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const parseDay = (s) => new Date(`${s}T12:00:00`);

// Giorno successivo a "from" (escluso) secondo la regola
export function nextDue(rep, from) {
  const d = parseDay(from);
  const n = Math.max(1, rep.n || 1);
  if (rep.every === 'day') d.setDate(d.getDate() + n);
  else if (rep.every === 'week' && rep.days?.length) {
    do d.setDate(d.getDate() + 1); while (!rep.days.includes(d.getDay()));
  } else if (rep.every === 'week') d.setDate(d.getDate() + 7 * n);
  else {
    const day = parseDay(from).getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return dayKey(d);
}

// Prima volta valida a partire da oggi (se l'orario di oggi è già passato, la successiva)
export function firstDue(rep, time, now = new Date()) {
  const today = dayKey(now);
  const ok = (k) => !(rep.every === 'week' && rep.days?.length && !rep.days.includes(parseDay(k).getDay()));
  let k = today;
  if (!ok(k) || (time && time <= hhmm(now))) k = rep.every === 'week' && rep.days?.length ? nextDue(rep, today) : nextDue({ every: 'day', n: 1 }, today);
  while (!ok(k)) k = nextDue({ every: 'day', n: 1 }, k);
  return k;
}

// Dopo aver fatto la volta del giorno "done": la prossima, mai prima di oggi
export function advance(rep, done, now = new Date()) {
  let k = nextDue(rep, done);
  const today = dayKey(now);
  while (k < today) k = nextDue(rep, k);
  return k;
}

// Le prossime volte (date) da "from" fino a "until" (ms), per programmarle in anticipo
export function occurrences(it, untilMs) {
  const out = [];
  let k = it.due;
  for (let i = 0; k && i < 40; i++) {
    const at = remindAt({ ...it, due: k });
    if (at == null || at > untilMs) break;
    out.push({ due: k, at });
    if (!it.repeat) break;
    k = nextDue(it.repeat, k);
  }
  return out;
}

// Dal JSON del modello (smistamento e chat): minuti interi non negativi, o null
export const mins = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : Math.max(0, Math.round(+v)));
// Ripetizione valida o null: { every: 'day' | 'week' | 'month', n ≥ 1, days: [0-6] solo per 'week' }
export function cleanRepeat(r) {
  if (!r || !['day', 'week', 'month'].includes(r.every)) return null;
  const days = Array.isArray(r.days) ? [...new Set(r.days.map(Number).filter((d) => d >= 0 && d <= 6))] : [];
  return { every: r.every, n: Math.max(1, parseInt(r.n, 10) || 1), days: r.every === 'week' && days.length ? days : null };
}

// "ogni ora", "ogni mezz'ora", "ogni 20 min", "ogni 2 ore"
export function nagLabel(n) {
  if (!(n > 0)) return '';
  if (n === 60) return 'ogni ora';
  if (n === 30) return "ogni mezz'ora";
  if (n % 60 === 0) return `ogni ${n / 60} ore`;
  return `ogni ${n} min`;
}

export function repeatLabel(rep) {
  if (!rep) return '';
  const n = rep.n > 1 ? rep.n : 0;
  if (rep.every === 'day') return n ? `Ogni ${n} giorni` : 'Ogni giorno';
  if (rep.every === 'month') return n ? `Ogni ${n} mesi` : 'Ogni mese';
  const d = [...(rep.days || [])].sort();
  if (d.join() === '1,2,3,4,5') return 'Lun–ven';
  if (d.join() === '0,6') return 'Weekend';
  if (d.length === 1) return `Ogni ${['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'][d[0]]}`;
  if (d.length) return [...d.filter((x) => x), ...d.filter((x) => !x)].map((x) => DAY_SHORT[x]).join(', ');
  return n ? `Ogni ${n} settimane` : 'Ogni settimana';
}
export const sameRepeat = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

const WORD = { un: 1, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, undici: 11, dodici: 12, quindici: 15, venti: 20, trenta: 30, quaranta: 40, cinquanta: 50 };
const num = (s) => (/^\d+$/.test(s) ? +s : WORD[s.toLowerCase()] ?? null);
const UNIT = { min: 1, minut: 1, or: 60, giorn: 1440, settiman: 10080 };

// Quantità di tempo: "20 minuti", "2 ore", "un'ora", "mezz'ora", "mezzora", "un quarto d'ora", "un giorno"
const AMOUNT = String.raw`(mezz['’ ]?\s?ora|un\s+quarto\s+d['’ ]?\s?ora|(?:\d+|un|uno|una|due|tre|quattro|cinque|sei|dieci|quindici|venti|trenta|quaranta|cinquanta)\s*['’]?\s*(?:minut[oi]|min|or[ae]|giorn[oi]|settiman[ae]))`;
function minutes(a) {
  a = a.toLowerCase();
  if (a.startsWith('mezz')) return 30;
  if (a.includes('quarto')) return 15;
  const m = a.match(/^(\d+|\p{L}+)\s*['’]?\s*(min|minut|or|giorn|settiman)/u);
  return m ? (num(m[1]) ?? 1) * UNIT[m[2]] : null;
}

const REMIND_VERB = String.raw`(?:avvisami|avvisarmi|avvertimi|ricordamelo|ricordami|ricordarmi|notificami|mandami\s+un\s+avviso|fammi\s+un\s+promemoria)`;
// insistente: "ogni ora", "ogni mezz'ora", "ogni 20 minuti", "ogni quarto d'ora" … "finché non l'ho fatto"
const EVERY = String.raw`ogni\s+(ora|mezz['’ ]?\s?ora|quarto\s+d['’ ]?\s?ora|(?:\d+|due|tre|quattro|cinque|sei|dieci|quindici|venti|trenta|quaranta|cinquanta)\s*(?:minut[oi]|min|or[ae]))`;
const UNTIL = String.raw`(?:finch[eé]|fino\s+a\s+quando|fintanto\s+che|fin\s+quando|fino\s+a\s+che)\s+non\s+(?:l['’]\s?(?:ho|avr[oò]|abbia)\s+(?:fatt[oa]|finit[oa]|pagat[oa]|chiamat[oa])|(?:è|sarà|sia)\s+(?:fatt[oa]|finit[oa])|(?:ho|avr[oò])\s+(?:fatto|finito)|(?:lo|la|li|le)\s+(?:faccio|finisco|segno|spunto)|(?:l['’]\s?)?\p{L}+(?:\s+\p{L}+)?)`;
function nagMinutes(w) {
  w = w.toLowerCase();
  if (w === 'ora') return 60;
  if (w.includes('quarto')) return 15;
  return minutes(w) || 60;
}
const HOUR = String.raw`(\d{1,2}|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici)`;
const DAYS = ['domenica', 'lunedi', 'martedi', 'mercoledi', 'giovedi', 'venerdi', 'sabato'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

/**
 * Estrae giorno, orario e avviso da una frase e li toglie dal testo.
 * parseWhen("Alle 16:00 devo prendere la pasticca avvisami mezzora prima")
 *   → { text: "Prendere la pasticca", due: oggi, time: "16:00", remind: 30 }
 */
export function parseWhen(raw, now = new Date()) {
  let t = ` ${raw.trim()} `;
  let due = null;
  let time = null;
  let lead = null;
  let inMin = null;
  let evening = /\b(stasera|stanotte)\b/i.test(t);
  const wants = new RegExp(`\\b${REMIND_VERB}\\b`, 'i').test(t);
  const cut = (re, fn) => { t = t.replace(re, (...m) => { fn(...m); return ' '; }); };
  let repeat = null;
  let nag = null;
  let partDefault = null;
  const dayIdx = (w) => DAYS.indexOf(w.toLowerCase().replace('ì', 'i'));
  const WD = String.raw`luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica`;

  // insistente: "ogni ora finché non l'ho fatto", "ricordamelo ogni mezz'ora", "finché non pago", "insisti"
  cut(new RegExp(`\\s(?:e\\s+)?(?:${REMIND_VERB}\\s+)?${EVERY}(?:\\s*,?\\s*${UNTIL})?(?=[\\s,.!?]|$)`, 'iu'), (m, w) => { nag = nagMinutes(w); });
  cut(new RegExp(`\\s(?:e\\s+)?(?:${REMIND_VERB}\\s+)?,?\\s*${UNTIL}(?=[\\s,.!?]|$)`, 'iu'), () => { nag = nag || 60; });
  cut(/\s(?:e\s+)?(?:insisti|insistente(?:mente)?|in\s+modo\s+insistente)(?=[\s,.!?])/iu, () => { nag = nag || 60; });
  // ricorrenze: "ogni giorno", "tutte le mattine", "ogni 2 giorni", "ogni lunedì e giovedì", "dal lunedì al venerdì", "ogni mese"
  cut(/\s(?:dal\s+luned[iì]\s+al\s+venerd[iì]|(?:nei|tutti\s+i|ogni)\s+giorn[oi]\s+feriali?|nei\s+feriali)(?=[\s,.!?])/iu, () => { repeat = { every: 'week', n: 1, days: [1, 2, 3, 4, 5] }; });
  cut(/\s(?:nel|ogni|tutti\s+i)\s+(?:weekend|fine\s+settimana)(?=[\s,.!?])/iu, () => { repeat = { every: 'week', n: 1, days: [0, 6] }; });
  // "il lunedì porto la carta" in italiano vuol dire tutti i lunedì (ma "entro il lunedì" no)
  cut(new RegExp(`(?<!\\b(?:entro|per|da|fino\\s+a))\\s(?:ogni|tutti\\s+i|tutte\\s+le|il|la)\\s+((?:${WD})(?:\\s*(?:,|e)\\s*(?:il\\s+|la\\s+)?(?:${WD}))*)(?=[\\s,.!?])`, 'iu'), (m, list) => {
    repeat = { every: 'week', n: 1, days: [...new Set(list.match(new RegExp(WD, 'giu')).map(dayIdx))] };
  });
  cut(/\s(?:ogni|tutt[ie]\s+(?:i|le))\s+(mattin[ae]|ser[ae]|nott[ie]|giorn[oi]|di|santo\s+giorno)(?=[\s,.!?])|\s(?:quotidianamente|giornalmente|una\s+volta\s+al\s+giorno)(?=[\s,.!?])/iu, (m, w = '') => {
    repeat = { every: 'day', n: 1, days: null };
    if (/^mattin/i.test(w)) partDefault = '08:00';
    if (/^(ser|nott)/i.test(w)) { partDefault = '20:00'; evening = true; }
  });
  cut(/\sogni\s+(\d+|due|tre|quattro|cinque|sei|sette|dieci|quindici|venti|trenta)\s+(giorn[oi]|settiman[ae]|mes[ei])(?=[\s,.!?])/iu, (m, k, u) => {
    repeat = { every: /^g/i.test(u) ? 'day' : /^s/i.test(u) ? 'week' : 'month', n: num(k) || 1, days: null };
  });
  cut(/\s(?:ogni\s+settimana|settimanalmente|una\s+volta\s+a(?:lla)?\s+settimana)(?=[\s,.!?])/iu, () => { repeat = { every: 'week', n: 1, days: null }; });
  cut(/\s(?:ogni\s+mese|mensilmente|una\s+volta\s+al\s+mese)(?=[\s,.!?])/iu, () => { repeat = { every: 'month', n: 1, days: null }; });

  // anticipo: "avvisami mezz'ora prima", "30 minuti prima", "con un'ora di anticipo"
  cut(new RegExp(`\\s(?:e\\s+)?(?:${REMIND_VERB}\\s+)?(?:con\\s+)?${AMOUNT}\\s+(?:prima|di\\s+anticipo)\\b`, 'iu'), (m, a) => { lead = minutes(a); });
  // relativo: "tra 20 minuti", "fra un'ora"
  cut(new RegExp(`\\s(?:tra|fra)\\s+${AMOUNT}(?=[\\s,.!?])`, 'iu'), (m, a) => { inMin = minutes(a); });
  // orario: "alle 16:00", "alle 4 e mezza del pomeriggio", "all'una", "per le 9", "a mezzogiorno"
  cut(/\s(?:a\s+)?(mezzogiorno|mezzanotte)(?=[\s,.!?])/iu, (m, w) => { time = w.toLowerCase() === 'mezzogiorno' ? '12:00' : '00:00'; });
  cut(new RegExp(`\\s(?:alle|all['’]\\s*|per\\s+le|verso\\s+le|entro\\s+le|dalle|ore)\\s*(?:ore\\s+)?${HOUR}(?:[:.](\\d{2}))?(?:\\s+e\\s+(mezza|mezzo|un\\s+quarto|\\d{1,2}))?(?:\\s+(?:di\\s+|del(?:la)?\\s+)?(mattina|pomeriggio|sera|notte))?(?=[\\s,.!?])`, 'iu'),
    (m, h, mm, plus, part) => {
      let H = num(h);
      if (H == null || H > 23) return;
      let M = mm ? +mm : 0;
      if (plus) M = /mezz/i.test(plus) ? 30 : /quarto/i.test(plus) ? 15 : +plus;
      const p = (part || '').toLowerCase();
      // "alle 4" detto a voce di solito è il pomeriggio; "alle 9 di sera" → 21
      if (H < 12 && (p === 'pomeriggio' || p === 'sera' || evening || (!p && !mm && H >= 1 && H <= 7))) H += 12;
      time = `${String(H).padStart(2, '0')}:${String(Math.min(M, 59)).padStart(2, '0')}`;
    });

  // giorno
  const rel = { oggi: 0, stasera: 0, stamattina: 0, stanotte: 0, domani: 1, dopodomani: 2 };
  cut(/\s(?:per\s+|entro\s+)?(oggi|stasera|stamattina|stanotte|dopodomani|domani)(?:\s+(mattina|pomeriggio|sera))?(?=[\s,.!?])/iu, (m, w, part) => {
    due = addDays(rel[w.toLowerCase()], now);
    if (part && /sera|pomeriggio/i.test(part)) evening = true;
  });
  cut(/\s(?:per\s+|entro\s+)?(?:il\s+|la\s+)?(luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica)(?:\s+prossim[oa])?(?=[\s,.!?])/iu, (m, w) => {
    const target = DAYS.indexOf(w.toLowerCase().replace('ì', 'i'));
    const diff = ((target - now.getDay() + 7) % 7) || 7;
    due = addDays(diff, now);
  });
  cut(new RegExp(`\\s(?:per\\s+|entro\\s+)?(?:il\\s+)?(\\d{1,2})\\s+(${MONTHS.join('|')})(?=[\\s,.!?])`, 'iu'), (m, d, mo) => {
    const y = now.getFullYear();
    let dt = new Date(y, MONTHS.indexOf(mo.toLowerCase()), +d);
    if (dayKey(dt) < dayKey(now)) dt = new Date(y + 1, dt.getMonth(), dt.getDate());
    due = dayKey(dt);
  });
  // "alle 9" detto dopo "stasera": correggi a 21
  if (time && evening && +time.slice(0, 2) < 12) time = `${+time.slice(0, 2) + 12}:${time.slice(3)}`;

  if (repeat && !time && partDefault) time = partDefault;
  // insistente senza un momento: il primo avviso arriva dopo il primo intervallo ("ricordamelo ogni ora" → tra un'ora)
  if (nag && inMin == null && !time && !due) inMin = nag;
  if (inMin != null) ({ due, time } = fromNow(inMin, now));
  else if (repeat) {
    // "ogni settimana" parte dal giorno detto (o da oggi) e si ripete in quel giorno
    if (repeat.every === 'week' && !repeat.days?.length && due) repeat.days = [parseDay(due).getDay()];
    due = due || firstDue(repeat, time, now);
  } else if (time && !due) due = dayFor(time, now);

  // "tra 20 minuti…" è quasi sempre un "avvisami": l'avviso parte anche senza chiederlo.
  // Una ricorrenza con orario ("ogni giorno alle 8 la pasticca") è un promemoria: avvisa all'ora
  let remind = lead != null ? lead : (wants && time) || inMin != null || (repeat && time) ? 0 : null;
  if (remind == null && (wants || nag) && due) { time = time || '09:00'; remind = 0; }
  if (remind != null && !time) { time = '09:00'; due = due || dayFor(time, now); }

  // pulizia del testo: verbi di servizio e connettori rimasti
  t = t.replace(new RegExp(`\\s(?:e\\s+)?${REMIND_VERB}(?:\\s+(?:di|che))?(?=\\s)`, 'giu'), ' ');
  t = t.replace(/\s+/g, ' ').trim().replace(/^[,.;:]\s*/, '').replace(/[,;:]\s*$/, '');
  for (let i = 0; i < 3; i++) t = t.replace(/^(?:devo|dovrei|bisogna|ricordati\s+di|ricordarsi\s+di|di|che|e)\s+/i, '');
  if (t) t = t[0].toUpperCase() + t.slice(1);
  return { text: t, due, time, remind, repeat, nag };
}
