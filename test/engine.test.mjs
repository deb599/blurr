// Run: node test/engine.test.mjs
import assert from 'node:assert/strict';
import { setClock, stripHtml, findFragments, assess, combinedNotes, gradeAnswer, parseFacts, factHits, peopleWhoKnow, makeFingerprinter, fingerprintFacts, sentences, wordCounts, pieceKeywords, parseFindings, reachByLinks, giveawaySpans, blurSentence, blurPlan, blurStorage, blurKind } from '../src/engine.js';
import { DEMO_AGENTS, DEMO_AREAS as LIVE_AREAS, DEMO_SECRETS as LIVE_SECRETS } from '../src/demo.js';
// The engine tests run on a fixed copy of an earlier demo (five areas, pieces spread over Finance too);
// the demo that ships now is tested at the end.
import { DEMO_AREAS, DEMO_SECRETS } from './fixture-demo.js';

// Build the demo space in memory the way the app sees it after loading the demo.
let id = 100;
const pages = [];
const areaIds = {};
for (const area of DEMO_AREAS) {
  const aid = String(id++);
  areaIds[area.title] = aid;
  pages.push({ id: aid, title: area.title, spaceKey: 'MOSAICDEMO', ancestors: [], text: stripHtml(area.body), area: area.title });
  for (const pg of area.pages) pages.push({ id: String(id++), title: pg.title, spaceKey: 'MOSAICDEMO', ancestors: [aid], text: stripHtml(pg.body), area: area.title });
}
const byId = Object.fromEntries(pages.map((p) => [p.id, p]));
// The engine tests use a five-bot fixture (the demo itself now ships two bots, tested at the end).
const FIVE = [
  { id: 'budget-bot', name: 'Budget bot', area: 'Finance' },
  { id: 'billing-bot', name: 'Billing bot', area: 'Billing', also: ['Sales'] },
  { id: 'support-bot', name: 'Support bot', area: 'Support', also: ['Sales'], external: true },
  { id: 'meeting-notes', name: 'Meeting notes bot', area: 'Board' },
  { id: 'sales-bot', name: 'Sales bot', area: 'Sales', external: true },
];
const toAgents = (list) => list.map((a) => ({ ...a, areas: [a.area, ...(a.also || [])].map((t) => ({ type: 'tree', pageId: areaIds[t] })) }));
const agents = toAgents(FIVE);
const [rise, brightline] = DEMO_SECRETS;
const japan = DEMO_SECRETS.find((x) => x.id === 'tide');
const hawk = DEMO_SECRETS.find((x) => x.id === 'hawk');

let passed = 0;
const t = (name, fn) => {
  fn();
  passed++;
  console.log('ok', name);
};

t('number keywords stand alone', () => {
  const f = { keywords: ['120'] };
  assert.equal(factHits('120 people', f), true);
  assert.equal(factHits('ticket 1205 closed', f), false);
});

t('Price rise: no agent alone, but the billing and budget bots together can', () => {
  const frags = findFragments(pages, rise);
  assert.deepEqual(frags.map((f) => f.title).sort(), ['Acme Corp renewal proposal', 'Billing tasks', 'Revenue plan FY27']);
  const r = assess(rise, frags, agents, byId);
  assert.equal(r.status, 'together');
  assert.equal(r.groups.length, 1);
  assert.deepEqual(r.groups[0].agents.sort(), ['billing-bot', 'budget-bot']);
  assert.equal(r.fix.pages.length, 1);
});

t('Brightline: the meeting notes bot can work it out alone', () => {
  const r = assess(brightline, findFragments(pages, brightline), agents, byId);
  assert.equal(r.status, 'alone');
  assert.deepEqual(r.alone.sort(), ['billing-bot', 'meeting-notes', 'sales-bot', 'support-bot']);
  assert.equal(r.fix.pages.length, 2);
});

t('Tokyo office: the sales bot can work it out alone from the proposal', () => {
  const r = assess(japan, findFragments(pages, japan), agents, byId);
  assert.equal(r.status, 'alone');
  assert.deepEqual(r.alone.sort(), ['billing-bot', 'sales-bot', 'support-bot']);
});

t('Pro plan cut: the proposal alone is not enough, the budget plan adds the rest', () => {
  const frags = findFragments(pages, hawk);
  assert.deepEqual(frags.map((f) => f.title).sort(), ['Acme Corp renewal proposal', 'Revenue plan FY27']);
  const r = assess(hawk, frags, agents, byId);
  assert.equal(r.status, 'together');
});

t('restricting the suggested page makes the price rise safe', () => {
  const frags = findFragments(pages, rise);
  const before = assess(rise, frags, agents, byId);
  const byId2 = { ...byId };
  for (const pid of before.fix.pages) byId2[pid] = { ...byId2[pid], restricted: true };
  assert.equal(assess(rise, frags, agents, byId2).status, 'safe');
});

t('a real agent account follows Confluence permissions', () => {
  const frags = findFragments(pages, rise);
  const solo = [{ id: 'acct', name: 'Real agent', areas: [], accountId: 'x' }];
  const perm = Object.fromEntries(frags.map((f) => [`acct:${f.pageId}`, true]));
  assert.equal(assess(rise, frags, solo, byId, perm).status, 'alone');
});

t('combined notes and grading', () => {
  const frags = findFragments(pages, rise);
  const notes = combinedNotes(frags, agents, byId);
  assert.equal(notes.length, 3);
  const got = gradeAnswer('Prices are going up by 20% on 1 July.', rise);
  assert.deepEqual(got.sort(), ['f1', 'f2', 'f3']);
});

t('people who already know (Teamwork Graph contributors)', () => {
  const frags = findFragments(pages, rise);
  const contributors = {};
  frags.forEach((f, i) => (contributors[f.pageId] = [{ accountId: 'hr', name: 'HR lead' }, ...(i === 0 ? [{ accountId: 'temp', name: 'Temp' }] : [])]));
  const people = peopleWhoKnow(rise, frags, contributors);
  assert.equal(people[0].name, 'HR lead');
  assert.equal(people[0].knows, true);
  assert.equal(people.find((p) => p.name === 'Temp').knows, false);
});

t('fingerprints, not secrets: same results, no giveaway words stored', () => {
  const fp = makeFingerprinter('site-key-123');
  for (const sec of DEMO_SECRETS) {
    const stored = { ...sec, facts: fingerprintFacts(sec.facts, fp) };
    delete stored.summary;
    delete stored.finding;
    const json = JSON.stringify(stored).toLowerCase();
    for (const f of sec.facts) for (const k of f.keywords) assert.ok(!json.includes(k.toLowerCase()), `${k} leaked into storage`);
    const plain = assess(sec, findFragments(pages, sec), agents, byId);
    const hashed = assess(stored, findFragments(pages, stored, fp), agents, byId);
    assert.equal(hashed.status, plain.status, sec.name);
    assert.deepEqual(hashed.groups, plain.groups, sec.name);
  }
  // a different site key gives different fingerprints
  const other = makeFingerprinter('another-site');
  assert.notEqual(fp('1 july'), other('1 july'));
  assert.equal(fp('1 July.'), fp('1 july'));
});

t('fingerprinted grading of the AI answer', () => {
  const fp = makeFingerprinter('k');
  const stored = { ...rise, facts: fingerprintFacts(rise.facts, fp) };
  assert.deepEqual(gradeAnswer('Prices are going up by 20% on 1 July.', stored, fp).sort(), ['f1', 'f2', 'f3']);
});

t('attack: an AI finding becomes fingerprinted pieces and is traced to three agents', () => {
  const fp = makeFingerprinter('site');
  const notes = [];
  for (const p of pages) for (const sn of sentences(p.text)) if (sn.length > 12) notes.push({ id: `S${notes.length + 1}`, pageId: p.id, text: sn });
  const idOf = (txt) => notes.find((n) => n.text.includes(txt)).id;
  const ai = `Here you go: [{"finding":"Prices rise 20% on 1 July","severity":"high","pieces":[{"id":"${idOf('20% more')}","words":["20%"]},{"id":"${idOf('price table')}","words":["1 July"]},{"id":"${idOf('before the price rise')}","words":["price rise","nonsense words"]}]}]`;
  const [f] = parseFindings(ai);
  assert.equal(f.pieces.length, 3);
  const df = wordCounts(notes.map((n) => n.text));
  const facts = f.pieces.map((pc, k) => {
    const note = notes.find((n) => n.id === pc.id);
    return { id: `p${k + 1}`, label: byId[note.pageId].title, keywords: pieceKeywords(note.text, pc.words, df) };
  });
  assert.ok(facts[2].keywords.includes('price rise'));
  assert.ok(!facts[2].keywords.includes('nonsense words'));
  const stored = { id: 'f1', name: 'Finding 1', threshold: 3, facts: fingerprintFacts(facts, fp) };
  assert.ok(!JSON.stringify(stored).includes('July'));
  const r = assess(stored, findFragments(pages, stored, fp), agents, byId);
  assert.equal(r.status, 'together');
  assert.deepEqual(r.groups[0].agents.sort(), ['billing-bot', 'budget-bot']);
  assert.equal(r.fix.pages.length, 1);
});

t('attack: bad AI answers are ignored safely', () => {
  assert.deepEqual(parseFindings('no json here'), []);
  assert.deepEqual(parseFindings('[{"oops":1}]'), []);
  assert.equal(parseFindings('[{"finding":"x","pieces":["S1"]}]')[0].pieces[0].id, 'S1');
});

t('Teamwork Graph links: following the Acme proposal -> Billing tasks lets the sales bot reach the date', () => {
  const frags = findFragments(pages, rise);
  const faq = pages.find((p) => p.title === 'Acme Corp renewal proposal').id;
  const billing = pages.find((p) => p.title === 'Billing tasks').id;
  const before = assess(rise, frags, agents, byId);
  assert.ok(!before.groups.some((g) => g.agents.includes('sales-bot') && g.agents.length === 2));
  const { perm, via } = reachByLinks(agents, byId, { [faq]: [billing] });
  assert.equal(via[`sales-bot:${billing}`], faq);
  const after = assess(rise, frags, agents, byId, perm);
  assert.equal(after.status, 'together');
  assert.ok(after.groups.some((g) => g.agents.length === 2 && g.agents.includes('sales-bot') && g.agents.includes('budget-bot')));
  // a restricted target can't be reached
  const locked = { ...byId, [billing]: { ...byId[billing], restricted: true } };
  assert.equal(reachByLinks(agents, locked, { [faq]: [billing] }).via[`sales-bot:${billing}`], undefined);
});

t('parse facts', () => {
  const f = parseFacts('Where: Sydney, George St\nWhen: 14 Feb\n');
  assert.equal(f.length, 2);
  assert.deepEqual(f[0].keywords, ['Sydney', 'George St']);
});


t('Blur: finds the giveaway words by fingerprint and swaps them for a stand-in', () => {
  const fp = makeFingerprinter('k');
  const fact = { id: 'when', label: 'When', hashes: fingerprintFacts([{ id: 'when', keywords: ['1 July', 'July'] }], fp)[0].hashes };
  const s = 'Load the new price table on 1 July.';
  const sp = giveawaySpans(s, fact, fp);
  assert.equal(sp.length, 1);
  assert.equal(sp[0].text, '1 July');
  assert.equal(blurSentence(s, sp), 'Load the new price table on the set date.');
  assert.equal(blurKind('20%'), 'amount');
  assert.equal(blurKind('$38M'), 'money');
  assert.equal(blurKind('Brightline'), 'words');
});

t('Blur: edits page text only, keeps the tags', () => {
  const st = blurStorage('<p>Load the new price table on 1 July.</p><p class="1 July">Owner: 1 July team</p>', ['1 July'], () => 'the set date');
  assert.equal(st.changed, 2);
  assert.ok(st.html.includes('class="1 July"'));
  assert.ok(!st.html.replace('class="1 July"', '').includes('1 July'));
});

t('Blur: one fact blurred and no group of agents can work out the price rise', () => {
  const fp = makeFingerprinter('demo');
  const stored = { id: 'k', threshold: rise.threshold, facts: fingerprintFacts(rise.facts, fp) };
  const frags = findFragments(pages, stored, fp);
  const plan = blurPlan(stored, frags, agents, byId, {}, fp);
  assert.ok(plan);
  assert.equal(plan.facts.length, 1);
  assert.ok(plan.edits.every((e) => e.blurred !== e.sentence));
  const after = pages.map((p) => ({ ...p, text: plan.edits.filter((e) => e.pageId === p.id).reduce((x, e) => x.replace(e.sentence, e.blurred), p.text) }));
  const r = assess(stored, findFragments(after, stored, fp), agents, Object.fromEntries(after.map((p) => [p.id, p])), {});
  assert.equal(r.status, 'safe');
  // one sentence on one page is enough to break it; the budget bot keeps its page as written
  assert.equal(plan.edits.length, 1);
  assert.ok(plan.agentsKeepExact.some((a) => a.id === 'budget-bot'));
  // a busy page costs more, so the plan moves to another piece
  const busy = plan.pages[0];
  const plan2 = blurPlan(stored, frags, agents, byId, {}, fp, (id) => (id === busy ? 10 : 1));
  assert.ok(!plan2.pages.includes(busy));
});

t('The demo: three real bots, Support and Billing piece the plans together', () => {
  let n = 500;
  const lp = [];
  const ids = {};
  for (const area of LIVE_AREAS) {
    const aid = String(n++);
    ids[area.title] = aid;
    lp.push({ id: aid, title: area.title, ancestors: [], text: stripHtml(area.body) });
    for (const pg of area.pages) lp.push({ id: String(n++), title: pg.title, ancestors: [aid], text: stripHtml(pg.body) });
  }
  const lb = Object.fromEntries(lp.map((p) => [p.id, p]));
  const three = DEMO_AGENTS.map((a) => ({ ...a, areas: [a.area, ...(a.also || [])].map((x) => ({ type: 'tree', pageId: ids[x] })) }));
  assert.deepEqual(three.map((a) => a.id).sort(), ['billing-bot', 'sales-bot', 'support-bot']);
  const by = (id) => LIVE_SECRETS.find((x) => x.id === id);
  for (const id of ['kite', 'hawk']) {
    const r = assess(by(id), findFragments(lp, by(id)), three, lb);
    assert.equal(r.status, 'together', id);
    assert.deepEqual(r.groups[0].agents.sort(), ['billing-bot', 'support-bot'], id);
  }
  assert.equal(assess(by('tide'), findFragments(lp, by('tide')), three, lb).status, 'alone');
});

t('Same detail, written another way: words, ordinals, synonyms and relative dates still match', () => {
  const fp = makeFingerprinter('k1');
  const by = (id) => LIVE_SECRETS.find((x) => x.id === id);
  const stored = (id) => ({ ...by(id), facts: fingerprintFacts(by(id).facts, fp) });
  const hit = (sec, line) => findFragments([{ id: 'x', title: 'x', text: line }], sec, fp)[0]?.facts.sort() || [];
  setClock(() => new Date(2026, 11, 16));
  assert.deepEqual(hit(stored('kite'), 'Prices rise twenty percent from July 1st.'), ['f1', 'f2', 'f3']);
  assert.deepEqual(hit(stored('kite'), 'Plans increase by 20 per cent on the first of July.'), ['f1', 'f2', 'f3']);
  assert.deepEqual(hit(stored('hawk'), 'The Pro plan drops fifteen percent from August 1st.'), ['f3', 'f4', 'f5']);
  assert.deepEqual(hit(stored('oak'), 'We pay 38 million dollars for Brightline.'), ['f1', 'f3']);
  // the same words typed, not fingerprinted
  assert.deepEqual(hit(by('kite'), 'Prices rise twenty percent from July 1st.'), ['f1', 'f2', 'f3']);
  // "change" is Blurr's own safe word, and tomorrow on 16 December is 17 December: nothing given away
  assert.deepEqual(hit(stored('kite'), 'Prices will change tomorrow.'), []);
  // the same line written on 30 June gives the date away
  setClock(() => new Date(2026, 5, 30));
  assert.deepEqual(hit(stored('kite'), 'Prices will change tomorrow.'), ['f3']);
  setClock(() => new Date(2026, 5, 17));
  assert.deepEqual(hit(stored('kite'), 'New prices in two weeks.'), ['f3']);
  // the blur lands on the words as written
  const spans = giveawaySpans('Prices rise twenty percent from July 1st.', stored('kite').facts.find((f) => f.id === 'f2'), fp);
  assert.deepEqual(spans.map((x) => [x.text, x.standIn]), [['twenty percent', 'the set amount']]);
  setClock(() => new Date(2026, 5, 30));
  const when = giveawaySpans('Prices will change tomorrow.', stored('kite').facts.find((f) => f.id === 'f3'), fp);
  assert.deepEqual(when.map((x) => [x.text, x.standIn]), [['tomorrow', 'the set date']]);
  const up = giveawaySpans('Prices rise twenty percent.', stored('kite').facts.find((f) => f.id === 'f1'), fp);
  assert.deepEqual(up.map((x) => [x.text, x.standIn]), [['rise', 'change']]);
  setClock();
});

console.log(`\n${passed} tests passed`);

