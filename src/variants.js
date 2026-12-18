// Other ways of writing the same detail. A run of words on a page ("twenty percent", "August 1st",
// "drops", "tomorrow") is also compared in a plain form ("20%", "1 august", "cut", the actual date),
// so a secret written differently still matches its fingerprints. No Node-only imports.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const SHORT = { jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const monthOf = (w) => (MONTHS.indexOf(w) >= 0 ? MONTHS.indexOf(w) : SHORT[w] ?? -1);
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth'];

// "15", "fifteen", "twenty five", "twenty-five" → 25; anything else → null
function numberOf(ws) {
  if (ws.length === 1 && /^\d+(\.\d+)?$/.test(ws[0])) return ws[0];
  const parts = ws.join(' ').split(/[\s-]+/);
  if (parts.length === 1 && UNITS.includes(parts[0])) return String(UNITS.indexOf(parts[0]));
  if (parts.length === 1 && TENS[parts[0]]) return String(TENS[parts[0]]);
  if (parts.length === 2 && TENS[parts[0]] && UNITS.indexOf(parts[1]) > 0 && UNITS.indexOf(parts[1]) < 10) return String(TENS[parts[0]] + UNITS.indexOf(parts[1]));
  return null;
}
// "1", "1st", "first", "twenty first" → 1..31; anything else → null
function dayOf(ws) {
  const s = ws.join(' ').replace(/-/g, ' ');
  let m = s.match(/^(\d{1,2})(st|nd|rd|th)?$/);
  if (m && +m[1] >= 1 && +m[1] <= 31) return +m[1];
  if (ORD.indexOf(s) > 0) return ORD.indexOf(s);
  if (s === 'thirtieth') return 30;
  m = s.match(/^(twenty|thirty) (\w+)$/);
  if (m && ORD.indexOf(m[2]) > 0 && ORD.indexOf(m[2]) < 10) {
    const d = TENS[m[1]] + ORD.indexOf(m[2]);
    return d <= 31 ? d : null;
  }
  return null;
}

// Words that say the same change. A match on any one is a match on all of them.
const GROUPS = [
  ['going up', 'go up', 'goes up', 'went up', 'gone up', 'rise', 'rises', 'rising', 'risen', 'rose', 'price rise', 'price rises', 'increase', 'increases', 'increasing', 'increased', 'price increase', 'price increases', 'hike', 'hikes', 'price hike', 'higher', 'more expensive', 'dearer',],
  ['going down', 'go down', 'goes down', 'went down', 'cut', 'cuts', 'cutting', 'price cut', 'cut the pro plan', 'drop', 'drops', 'dropping', 'dropped', 'reduce', 'reduces', 'reduced', 'reduction', 'decrease', 'decreases', 'decreased', 'cheaper', 'discount', 'discounts', 'discounted', 'markdown', 'price drop', 'price drops'],
  ['buying', 'buy', 'buys', 'bought', 'acquire', 'acquires', 'acquiring', 'acquired', 'acquisition', 'takeover', 'take over', 'taking over', 'merger', 'merging'],
];
const GROUP_OF = new Map();
for (const g of GROUPS) for (const p of g) GROUP_OF.set(p, g);

const pad = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const addDays = (now, n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);

// Relative dates, turned into the date they mean today: "tomorrow" on 30 June → "1 july".
function relative(ws, now) {
  const s = ws.join(' ');
  const out = [];
  const day = (d) => out.push(pad(d), MONTHS[d.getMonth()]);
  if (s === 'today') day(now);
  else if (s === 'tomorrow') day(addDays(now, 1));
  else if (s === 'yesterday') day(addDays(now, -1));
  else if (s === 'next week') day(addDays(now, 7));
  else if (s === 'next month' || s === 'this month' || s === 'last month') {
    const k = s.startsWith('next') ? 1 : s.startsWith('last') ? -1 : 0;
    out.push(MONTHS[(now.getMonth() + k + 12) % 12]);
  } else if (/^(in )?\S+ (days?|weeks?)( time)?$/.test(s) && ws[0] === 'in') {
    const n = +(numberOf([ws[1]]) ?? (ws[1] === 'a' ? 1 : NaN));
    if (n > 0 && n < 400) day(addDays(now, /week/.test(ws[2]) ? n * 7 : n));
  } else if (ws.length === 2 && ws[0] === 'next' && DAYS.includes(ws[1])) {
    const ahead = ((DAYS.indexOf(ws[1]) - now.getDay() + 7) % 7) || 7;
    day(addDays(now, ahead));
  }
  return out;
}

// The plain forms of one run of words (already split the way Blurr compares words).
export function variantsOf(ws, now = new Date()) {
  const s = ws.join(' ');
  const out = new Set();
  // percentages: "twenty percent", "20 per cent", "15 pc" → "20%"
  const pct = ws.length >= 2 && (ws[ws.length - 1] === 'percent' || ws[ws.length - 1] === 'pc' ? 1 : ws.slice(-2).join(' ') === 'per cent' ? 2 : 0);
  if (pct) {
    const n = numberOf(ws.slice(0, ws.length - pct));
    if (n !== null) out.add(`${n}%`);
  }
  // money in words: "38 million", "38 million dollars" → "38m" and "$38m"
  const mil = s.match(/^\$?(\d+(?:\.\d+)?) (million|mil)( dollars)?$/);
  if (mil) out.add(`${mil[1]}m`).add(`$${mil[1]}m`);
  // dates: "1st july", "july 1st", "1st of july", "the first of july" → "1 july" and "july 1"
  const w = ws[0] === 'the' ? ws.slice(1) : ws;
  const of = w.indexOf('of');
  const tryDate = (dayWs, mWord) => {
    const d = dayOf(dayWs);
    const m = monthOf(mWord);
    if (d && m >= 0) out.add(`${d} ${MONTHS[m]}`).add(`${MONTHS[m]} ${d}`);
  };
  if (w.length >= 2) {
    if (of > 0 && of === w.length - 2) tryDate(w.slice(0, of), w[w.length - 1]);
    else if (monthOf(w[0]) >= 0) tryDate(w.slice(1), w[0]);
    else tryDate(w.slice(0, -1), w[w.length - 1]);
  }
  if (ws.length === 1 && SHORT[s] !== undefined) out.add(MONTHS[SHORT[s]]);
  // relative dates
  for (const r of relative(ws, now)) out.add(r);
  // same-meaning change words
  const g = GROUP_OF.get(s);
  if (g) for (const p of g) out.add(p);
  out.delete(s);
  return [...out];
}

export const RELATIVE_DATE_RE = /\b(today|tomorrow|yesterday|next (week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|this month|last month|in (a|\w+) (days?|weeks?))\b/i;

// Any date or any amount in a sentence, as spans. Used when a hidden detail is a date or an amount:
// another date or amount said about the same thing is hidden too.
const MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ORDW = '(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth|twenty[- ]\\w+|thirty[- ]first)';
const DAYN = `(?:\\d{1,2}(?:st|nd|rd|th)?|${ORDW})`;
const DATE_ANY = new RegExp([
  `(?:the )?${DAYN}(?: of)? ${MON}\\b`,
  `${MON} ${DAYN}\\b`,
  `\\b(?:early|mid|late|end of|start of|beginning of) ${MON}\\b`,
  `\\b${MON}\\b`,
  `\\b(?:today|tomorrow|yesterday|tonight)\\b`,
  `\\b(?:next|this|last) (?:week|month|quarter|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b`,
  `\\bin (?:a|an|\\d+|one|two|three|four|five|six|seven|eight|nine|ten|a few) (?:days?|weeks?|months?)\\b`,
  `\\b(?:end|start) of (?:the )?(?:week|month|quarter|year)\\b`,
  `\\bq[1-4]\\b`,
  `\\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b`,
  `\\b\\d{4}-\\d{2}-\\d{2}\\b`,
].join('|'), 'gi');
const NUMW = '(?:\\d+(?:\\.\\d+)?|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)';
const AMOUNT_ANY = new RegExp([
  `\\b${NUMW} ?(?:%|percent\\b|per cent\\b|pc\\b)`,
  `[$€£]\\s?\\d[\\d,.]*\\s?(?:m|k|bn|million|billion)?\\b`,
  `\\b\\d[\\d,.]*\\s?(?:million|billion|bn)\\b`,
  `\\b(?:a|one) (?:half|third|quarter|fifth|tenth)\\b`,
  `\\b(?:double|triple|half price)\\b`,
].join('|'), 'gi');

export function slotSpans(sentence, kinds) {
  const out = [];
  const add = (re) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(sentence))) {
      const start = m.index;
      const end = start + m[0].length;
      if (!out.some((o) => start < o.end && end > o.start)) out.push({ start, end, text: sentence.slice(start, end) });
    }
  };
  if (kinds.has('date')) add(DATE_ANY);
  if (kinds.has('amount')) add(AMOUNT_ANY);
  return out.sort((a, b) => a.start - b.start);
}

// What kind of detail a fact is, from its label: a date, an amount, or neither.
export function slotKind(label) {
  const l = String(label || '').toLowerCase();
  if (/\b(when|date|day|time|deadline|month)\b/.test(l)) return 'date';
  if (/\b(how much|amount|percent|percentage|price|cost|value|size)\b/.test(l)) return 'amount';
  return null;
}
