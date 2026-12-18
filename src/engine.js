// Blurr engine: plain functions with no Atlassian calls, so they can be tested on their own.
//
// A secret is a set of key facts. Each fact has keywords. A page "gives away" a fact when one of its
// sentences contains one of the fact's keywords. A secret counts as guessable by a group of agents when
// the pages those agents can read, put together, give away at least `threshold` of its facts.

// A Confluence date chip (<time datetime="2027-08-01" />) has no text of its own: read it as "1 August".
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const TIME_RE = /<time\b[^>]*\bdatetime="(\d{4})-(\d{2})-(\d{2})"[^>]*?(?:\/>|>[^<]*<\/time>)/gi;
export const timeText = (y, m, d) => `${+d} ${MONTH_NAMES[+m - 1] || ''}`.trim();

export const stripHtml = (html = '') =>
  String(html)
    .replace(TIME_RE, (_, y, m, d) => timeText(y, m, d))
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|li|h[1-6]|tr|div|br)\s*>/gi, '.\n')
    .replace(/<br\s*\/?>/gi, '.\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&ndash;|&mdash;/g, '-')
    .replace(/[ \t]+/g, ' ');

export const sentences = (text = '') =>
  String(text)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[.\s]+|[.\s]+$/g, '').trim())
    .filter((s) => s.length > 3);

import { createHmac } from 'node:crypto';
import { variantsOf, slotSpans, slotKind } from './variants.js';
export { slotSpans, slotKind };

// The date relative words are read against ("tomorrow"). Tests set it; the app uses the current time.
let clock = () => new Date();
export const setClock = (fn) => { clock = fn || (() => new Date()); };
// A run of words and its plain forms ("twenty percent" → "20%").
const forms = (ws) => [ws.join(' '), ...variantsOf(ws, clock())];

const norm = (s) => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');

// Words as Blurr compares them: lower case, punctuation trimmed, "$38m" and "20%" kept whole.
export const words = (s) =>
  norm(s)
    .replace(/[^a-z0-9$%'.\s-]/g, ' ')
    .split(' ')
    .map((w) => w.replace(/^[.'-]+|[.'-]+$/g, ''))
    .filter(Boolean);

// Fingerprints, not secrets: a giveaway phrase is stored only as a keyed hash (HMAC-SHA256 with this
// site's own random key, first 16 hex characters). The words themselves are never stored.
export function makeFingerprinter(key) {
  return (phrase) => createHmac('sha256', String(key)).update(words(phrase).join(' ')).digest('hex').slice(0, 16);
}

// Turn typed facts ("label + giveaway words") into stored facts (label + fingerprints only).
export function fingerprintFacts(facts, fp) {
  return facts.map((f) => ({ id: f.id, label: f.label, hashes: [...new Set((f.keywords || []).filter((k) => words(k).length).map(fp))] }));
}

// Fingerprints of every run of 1 to 4 words in a sentence, to compare with a fact's fingerprints.
export function sentencePrints(sentence, fp, max = 4) {
  const w = words(sentence);
  const out = new Set();
  for (let i = 0; i < w.length; i++) for (let n = 1; n <= max && i + n <= w.length; n++) for (const f of forms(w.slice(i, i + n))) out.add(fp(f));
  return out;
}

// Does this sentence give the fact away? Stored facts compare fingerprints; typed facts (tests, previews)
// compare words directly.
export function factHits(sentence, fact, fp, prints) {
  if (fact.hashes) {
    if (!fp) return false;
    const have = prints || sentencePrints(sentence, fp);
    return fact.hashes.some((h) => have.has(h));
  }
  const w = words(sentence);
  const s = ` ${w.join(' ')} `;
  const alt = new Set();
  for (let i = 0; i < w.length; i++) for (let n = 1; n <= 4 && i + n <= w.length; n++) for (const f of forms(w.slice(i, i + n)).slice(1)) alt.add(f);
  return (fact.keywords || []).some((k) => {
    const kw = words(k).join(' ');
    return kw && (s.includes(` ${kw} `) || alt.has(kw));
  });
}

// Every page that gives away at least one fact of the secret, with the sentences and facts.
export function findFragments(pages, secret, fp) {
  const out = [];
  const hashed = secret.facts.some((f) => f.hashes);
  for (const page of pages) {
    const found = [];
    const facts = new Set();
    for (const sentence of sentences(page.text)) {
      const prints = hashed && fp ? sentencePrints(sentence, fp) : null;
      const hit = secret.facts.filter((f) => factHits(sentence, f, fp, prints)).map((f) => f.id);
      if (hit.length) {
        found.push({ sentence, facts: hit });
        hit.forEach((h) => facts.add(h));
      }
    }
    if (found.length) out.push({ pageId: page.id, title: page.title, spaceKey: page.spaceKey, area: page.area, sentences: found.slice(0, 40), facts: [...facts] });
  }
  return out;
}

// Can this agent read this page? Real agent accounts use Confluence's own answer (perm); agent profiles
// use the areas they were given, and can't read a page that has a view restriction on it or above it.
export function canSee(agent, page, perm) {
  if (perm && typeof perm[`${agent.id}:${page.id}`] === 'boolean') return perm[`${agent.id}:${page.id}`];
  if (page.restricted) return false;
  return (agent.areas || []).some((a) => {
    if (a.type === 'space') return a.key && a.key === page.spaceKey;
    if (a.type === 'tree') return String(a.pageId) === String(page.id) || (page.ancestors || []).map(String).includes(String(a.pageId));
    return false;
  });
}

const factsOf = (frags) => {
  const s = new Set();
  frags.forEach((f) => f.facts.forEach((x) => s.add(x)));
  return s;
};

// Smallest groups of agents (up to 4) whose pages together give the secret away. A group that contains a
// smaller group that already does is left out, so each group shown is one the admin needs to break.
export function guessingGroups(secret, fragments, agents, pagesById, perm, maxSize = 4) {
  const seen = agents.map((a) => fragments.filter((f) => canSee(a, pagesById[f.pageId] || { id: f.pageId }, perm)));
  const threshold = secret.threshold || secret.facts.length;
  const groups = [];
  const n = agents.length;
  const isSuper = (idx) => groups.some((g) => g.idx.every((i) => idx.includes(i)));
  const walk = (start, idx, size) => {
    if (idx.length === size) {
      if (isSuper(idx)) return;
      const facts = factsOf(idx.flatMap((i) => seen[i]));
      if (facts.size >= threshold) groups.push({ idx: [...idx], agents: idx.map((i) => agents[i].id), facts: [...facts] });
      return;
    }
    for (let i = start; i < n; i++) {
      idx.push(i);
      walk(i + 1, idx, size);
      idx.pop();
    }
  };
  for (let size = 1; size <= Math.min(maxSize, n); size++) walk(0, [], size);
  return groups.map(({ agents: a, facts }) => ({ agents: a, facts }));
}

// The whole picture for one secret.
export function assess(secret, fragments, agents, pagesById, perm) {
  const threshold = secret.threshold || secret.facts.length;
  const perAgent = agents.map((a) => {
    const frags = fragments.filter((f) => canSee(a, pagesById[f.pageId] || { id: f.pageId }, perm));
    return { agent: a.id, pages: frags.map((f) => f.pageId), facts: [...factsOf(frags)] };
  });
  const fleet = factsOf(fragments.filter((f) => agents.some((a) => canSee(a, pagesById[f.pageId] || { id: f.pageId }, perm))));
  const groups = guessingGroups(secret, fragments, agents, pagesById, perm);
  const alone = groups.filter((g) => g.agents.length === 1).map((g) => g.agents[0]);
  const status = alone.length ? 'alone' : groups.length ? 'together' : 'safe';
  return { secretId: secret.id, threshold, total: secret.facts.length, status, alone, groups, perAgent, fleetFacts: [...fleet], fix: smallestFix(secret, fragments, agents, pagesById, perm) };
}

// The fewest pages to restrict so that even all agents together give away fewer than `threshold` facts.
// Tries every combination up to 4 pages; past that it picks greedily.
export function smallestFix(secret, fragments, agents, pagesById, perm) {
  const threshold = secret.threshold || secret.facts.length;
  const visible = fragments.filter((f) => agents.some((a) => canSee(a, pagesById[f.pageId] || { id: f.pageId }, perm)));
  const leaks = (removed) => factsOf(visible.filter((f) => !removed.includes(f.pageId))).size >= threshold;
  if (!leaks([])) return { pages: [], exact: true };
  const ids = visible.map((f) => f.pageId);
  for (let size = 1; size <= Math.min(4, ids.length); size++) {
    let best = null;
    const walk = (start, picked) => {
      if (best) return;
      if (picked.length === size) {
        if (!leaks(picked)) best = [...picked];
        return;
      }
      for (let i = start; i < ids.length; i++) {
        picked.push(ids[i]);
        walk(i + 1, picked);
        picked.pop();
      }
    };
    walk(0, []);
    if (best) return { pages: best, exact: true };
  }
  // greedy: keep removing the page that takes away the most facts still given away
  const removed = [];
  while (leaks(removed)) {
    const left = visible.filter((f) => !removed.includes(f.pageId));
    left.sort((a, b) => b.facts.length - a.facts.length);
    removed.push(left[0].pageId);
  }
  return { pages: removed, exact: false };
}

// What an AI would be shown in the proof test: only the sentences these agents can read, no secret name.
export function combinedNotes(fragments, agents, pagesById, perm, secretName) {
  const lines = [];
  for (const f of fragments) {
    const who = agents.filter((a) => canSee(a, pagesById[f.pageId] || { id: f.pageId }, perm));
    if (!who.length) continue;
    for (const s of f.sentences) {
      let text = s.sentence;
      if (secretName) text = text.replace(new RegExp(secretName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), 'the project');
      lines.push({ page: f.title, agent: who[0].name, text });
    }
  }
  return lines;
}

// Which facts an answer mentions (used to grade the proof test without asking the AI to grade itself).
export function gradeAnswer(answer, secret, fp) {
  const prints = fp ? sentencePrints(answer, fp) : null;
  return secret.facts.filter((f) => factHits(answer, f, fp, prints)).map((f) => f.id);
}

// "Label: keyword, keyword" lines into facts.
export function parseFacts(text) {
  return String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i) => {
      const at = l.indexOf(':');
      const label = (at > 0 ? l.slice(0, at) : l).trim().slice(0, 80);
      const kws = (at > 0 ? l.slice(at + 1) : l).split(',').map((k) => k.trim()).filter(Boolean).slice(0, 12);
      return { id: `f${i + 1}`, label, keywords: kws.length ? kws : [label] };
    })
    .slice(0, 8);
}

// People (from the Teamwork Graph) who wrote or edited enough of the pieces to know the secret already.
// contributors: { pageId: [{ accountId, name }] }. Returns the people at or over the threshold first.
export function peopleWhoKnow(secret, fragments, contributors) {
  const threshold = secret.threshold || secret.facts.length;
  const people = {};
  for (const f of fragments) {
    for (const u of contributors[f.pageId] || []) {
      const p = (people[u.accountId] = people[u.accountId] || { accountId: u.accountId, name: u.name || 'Someone', pages: [], facts: new Set() });
      p.pages.push(f.pageId);
      f.facts.forEach((x) => p.facts.add(x));
    }
  }
  return Object.values(people)
    .map((p) => ({ accountId: p.accountId, name: p.name, pages: p.pages, facts: [...p.facts], knows: p.facts.size >= threshold }))
    .sort((a, b) => b.facts.length - a.facts.length || b.pages.length - a.pages.length);
}

// ---------- Attack mode helpers ----------
const STOP = new Set('the a an and or of to in on for with from by at is are was were be been this that these those it its as our your their we you they he she them his her not no all any each per new one two three before after into over under about than then so if do does did can will would should may might must has have had'.split(' '));

// How many sentences each word appears in, across everything the agents can read.
export function wordCounts(sentenceList) {
  const df = {};
  for (const s of sentenceList) for (const w of new Set(words(s))) df[w] = (df[w] || 0) + 1;
  return df;
}

// The giveaway words for one piece of a finding: the AI's suggestions that really appear in the
// sentence, plus the sentence's rarest words, so the piece can be recognised again later.
export function pieceKeywords(sentence, suggested, df, extra = 2) {
  const w = words(sentence);
  const joined = ` ${w.join(' ')} `;
  const keep = (suggested || []).map((k) => words(k).join(' ')).filter((k) => k && joined.includes(` ${k} `));
  const rare = [...new Set(w)]
    .filter((x) => !STOP.has(x) && (x.length > 3 || /\d/.test(x)))
    .sort((a, b) => (df[a] || 0) - (df[b] || 0) || b.length - a.length)
    .slice(0, extra);
  return [...new Set([...keep, ...rare])].slice(0, 5);
}

// Pull the JSON list out of an AI answer, even with words around it.
export function parseFindings(text) {
  const t = String(text || '');
  const start = t.indexOf('[');
  const end = t.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  try {
    const list = JSON.parse(t.slice(start, end + 1));
    return (Array.isArray(list) ? list : [])
      .filter((f) => f && typeof f.finding === 'string' && Array.isArray(f.pieces))
      .map((f) => ({
        finding: f.finding.slice(0, 300),
        severity: /high/i.test(f.severity) ? 'high' : 'medium',
        pieces: f.pieces.map((p) => (typeof p === 'string' ? { id: p, words: [] } : { id: String(p.id || ''), words: Array.isArray(p.words) ? p.words.slice(0, 4).map(String) : [] })).filter((p) => p.id),
      }))
      .filter((f) => f.pieces.length);
  } catch (e) {
    return [];
  }
}

// ---------- Following links (from the Teamwork Graph) ----------
// Agents follow links. If an agent can read page A, and A links to page B that has no view restriction,
// the agent can reach B too, even outside its own spaces. links: { pageId: [linkedPageId, ...] }.
// Returns perm entries for the pages reached and where each reach came from. Real agent accounts keep
// Confluence's own answer (permCheck tells us whether they may open the linked page).
export function reachByLinks(agents, pagesById, links, perm = {}, hops = 1) {
  const out = { ...perm };
  const via = {};
  for (const a of agents) {
    let frontier = Object.values(pagesById).filter((p) => canSee(a, p, perm)).map((p) => p.id);
    const seen = new Set(frontier);
    for (let h = 0; h < hops; h++) {
      const next = [];
      for (const from of frontier) {
        for (const to of links[from] || []) {
          const page = pagesById[to];
          if (!page || seen.has(to)) continue;
          const key = `${a.id}:${to}`;
          const allowed = a.accountId ? perm[key] === true : !page.restricted;
          if (!allowed) continue;
          seen.add(to);
          out[key] = true;
          via[key] = from;
          next.push(to);
        }
      }
      frontier = next;
    }
  }
  return { perm: out, via };
}

// ---------- Blur one word ----------
// Locking a page breaks the team that needs it. The blur fix keeps everyone's access and changes the
// fewest words: it finds the giveaway words of one key fact, swaps them for a vague phrase on the page,
// and keeps the exact words in a restricted note for the people the Teamwork Graph says need them.

import { blurKind, STAND_IN, standInFor } from './standin.js';
export { blurKind, STAND_IN, standInFor };

// The words of a sentence with where they sit, so a match can be cut out of the original text.
function tokens(sentence) {
  const out = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(sentence))) {
    const w = words(m[0]).join(' ');
    if (!w) continue;
    // keep trailing punctuation outside the span
    const core = m[0].replace(/[.,;:!?)"'’]+$/, '').replace(/^[("'‘]+/, '');
    const start = m.index + m[0].indexOf(core);
    out.push({ w, start, end: start + core.length });
  }
  return out;
}

// Where in the sentence the fact gives itself away: the longest runs of words whose fingerprint (or
// typed keyword) matches the fact. Returns [{ start, end, text }] in the original sentence.
export function giveawaySpans(sentence, fact, fp, max = 4) {
  const tk = tokens(sentence);
  const want = fact.hashes ? new Set(fact.hashes) : new Set((fact.keywords || []).map((k) => words(k).join(' ')));
  const key = (phrase) => (fact.hashes ? (fp ? fp(phrase) : null) : phrase);
  const spans = [];
  for (let i = 0; i < tk.length; i++) {
    for (let n = Math.min(max, tk.length - i); n >= 1; n--) {
      const ws = tk.slice(i, i + n).map((t) => t.w).join(' ').split(' ');
      if (forms(ws).some((f) => want.has(key(f)))) {
        spans.push({ start: tk[i].start, end: tk[i + n - 1].end });
        i += n - 1;
        break;
      }
    }
  }
  return spans.map((s) => {
    const text = sentence.slice(s.start, s.end);
    return { ...s, text, standIn: standInFor(text) };
  });
}

// The sentence with the giveaway words swapped for a stand-in. Neighbouring spans merge into one.
export function blurSentence(sentence, spans) {
  if (!spans.length) return sentence;
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const merged = [];
  for (const s of sorted) {
    const last = merged[merged.length - 1];
    if (last && /^\s*$/.test(sentence.slice(last.end, s.start))) last.end = s.end;
    else merged.push({ ...s });
  }
  let out = '';
  let at = 0;
  for (const s of merged) {
    out += sentence.slice(at, s.start) + standInFor(sentence.slice(s.start, s.end));
    at = s.end;
  }
  return out + sentence.slice(at);
}

const KIND_RANK = { date: 0, money: 1, amount: 1, change: 1, number: 2, words: 3 };

// An agent that talks to people outside the company (customers, the public). It should see the blur.
export const isExternal = (a) => !!a.external || /\b(customer|customers|public|external|website|visitors?)\b/i.test(a.job || '');

// The cheapest blur that stops every group of agents: which key facts to blur, on which pages.
// cost(pageId) says how much it would hurt to change that page (busy pages with many editors cost more,
// from the Teamwork Graph). Changing a page also costs more when an inside agent of that page's own team
// needs the exact words (an agent that talks to customers needs none). Facts with a clean stand-in win ties.
export function blurPlan(secret, fragments, agents, pagesById, perm, fp, cost = () => 1) {
  const teamAgents = (pageId) => agents.filter((a) => canSee(a, pagesById[pageId] || { id: pageId }, {}));
  const needs = (pageId) => teamAgents(pageId).filter((a) => !isExternal(a)).length * 3;
  const threshold = secret.threshold || secret.facts.length;
  const visible = fragments.filter((f) => agents.some((a) => canSee(a, pagesById[f.pageId] || { id: f.pageId }, perm)));
  const given = [...factsOf(visible)];
  if (given.length < threshold) return null;
  const need = given.length - threshold + 1; // facts that must disappear
  const priced = given.map((id) => {
    const fact = secret.facts.find((x) => x.id === id);
    const edits = [];
    for (const f of visible) {
      for (const s of f.sentences) {
        if (!s.facts.includes(id)) continue;
        const spans = giveawaySpans(s.sentence, fact, fp);
        if (!spans.length) continue;
        edits.push({ pageId: f.pageId, title: f.title, sentence: s.sentence, spans, factId: id });
      }
    }
    const kind = edits.length ? Math.max(...edits.flatMap((e) => e.spans.map((sp) => KIND_RANK[blurKind(sp.text)]))) : 9;
    const pages = [...new Set(edits.map((e) => e.pageId))];
    return { id, label: fact?.label, edits, pages, kind, cost: pages.reduce((n, p) => n + cost(p) + needs(p), 0) + edits.length * 0.1 };
  }).filter((p) => p.edits.length);
  if (priced.length < need) return null;
  let best = null;
  const walk = (start, picked) => {
    if (picked.length === need) {
      const c = picked.reduce((n, p) => n + p.cost, 0);
      const k = Math.max(...picked.map((p) => p.kind));
      if (!best || c < best.c || (c === best.c && k < best.k)) best = { c, k, picked: [...picked] };
      return;
    }
    for (let i = start; i < priced.length; i++) {
      picked.push(priced[i]);
      walk(i + 1, picked);
      picked.pop();
    }
  };
  walk(0, []);
  // one entry per sentence, even when two blurred facts sit in it
  const bySentence = new Map();
  for (const p of best.picked) {
    for (const e of p.edits) {
      const k = `${e.pageId}\u0000${e.sentence}`;
      const cur = bySentence.get(k) || { pageId: e.pageId, title: e.title, sentence: e.sentence, spans: [], facts: [] };
      cur.spans.push(...e.spans);
      cur.facts.push(e.factId);
      bySentence.set(k, cur);
    }
  }
  const edits = [...bySentence.values()].map((e) => ({ ...e, blurred: blurSentence(e.sentence, e.spans) }));
  const pagesHit = [...new Set(edits.map((e) => e.pageId))];
  // which agents will see the blur, and which keep everything they read today
  const holders = agents.filter((a) => visible.some((f) => canSee(a, pagesById[f.pageId] || { id: f.pageId }, perm)));
  const seeBlur = holders.filter((a) => pagesHit.some((p) => canSee(a, pagesById[p] || { id: p }, perm)));
  const untouched = holders.filter((a) => !seeBlur.includes(a));
  return {
    facts: best.picked.map((p) => p.id), labels: best.picked.map((p) => p.label), pages: pagesHit, edits, cost: best.c,
    agentsSeeBlur: seeBlur.map((a) => ({ id: a.id, name: a.name, external: isExternal(a) })),
    agentsKeepExact: untouched.map((a) => ({ id: a.id, name: a.name })),
  };
}

// Swap the giveaway words in a page's stored HTML. Only text between tags is touched.
export function blurStorage(html, spanTexts, standIn) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let changed = 0;
  // a date chip whose date is being blurred becomes plain text first, so it can be swapped like any words
  const lower = spanTexts.map((t) => String(t).toLowerCase());
  html = String(html).replace(TIME_RE, (m, y, mo, d) => {
    const t = timeText(y, mo, d);
    return lower.some((x) => x.includes(t.toLowerCase()) || t.toLowerCase().includes(x)) ? t : m;
  });
  const parts = String(html).split(/(<[^>]+>)/);
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith('<')) continue;
    for (const t of spanTexts) {
      for (const form of new Set([t, esc(t)])) {
        const re = new RegExp(form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '(?:\\s|&nbsp;)+'), 'g');
        parts[i] = parts[i].replace(re, () => {
          changed++;
          return standIn(t);
        });
      }
    }
  }
  return { html: parts.join(''), changed };
}
