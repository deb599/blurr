import { invoke as rawInvoke, router, view, Modal } from '@forge/bridge';

// Where Blurr is showing: the full Blurr screen, the panel on one page (byline or the banner's Review
// window), or the slim banner at the top of a page. pp holds the page panel's own state.
let pageMode = null; // null | 'panel' | 'banner'
const pp = { pageId: null, viewer: false, count: 0, denied: false, suggestions: [], loading: false, info: null };
// on a page, the who-sees actions go through checks that also let the page's own owner in
const PANEL_ROUTE = { moveAgent: 'panelMoveAgent', movePerson: 'panelMovePerson', showPerson: 'panelShowPerson' };
async function invoke(name, payload = {}) {
  if (pageMode && PANEL_ROUTE[name]) return rawInvoke(PANEL_ROUTE[name], { ...payload, pageId: pp.pageId });
  if (pageMode && name === 'getState') { await loadPanel(true); return s; }
  return rawInvoke(name, payload);
}

const BUILD = '17 Dec 23:00';

// When Blurr last looked: the last whole check, the last published change it saw on this page, and the build.
function lastCheckLine() {
  const lc = pp.lastCheck;
  const when = (t) => { if (!t) return 'not yet'; const d = new Date(t); const today = d.toDateString() === new Date().toDateString(); return (today ? '' : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ') + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  const parts = [`Last check ${when(lc?.scanAt)}`, `last published change seen ${when(lc?.editAt)}${lc?.editVersion ? ` (version ${lc.editVersion})` : ''}`, `build ${BUILD}`];
  return `<p class="tiny stamp">${parts.map(esc).join(' · ')}</p>`;
}
const STATUS = {
  alone: { pill: 'One agent can work it out', short: 'One agent alone' },
  together: { pill: 'Agents together can work it out', short: 'Agents together' },
  safe: { pill: 'Safe', short: 'Safe' },
};

let s = null; // state from the backend
let tab = 'overview';
let selected = null; // secret id
let group = 0; // index of the highlighted guessing group
let busy = '';
let message = '';
let proof = {}; // secretId -> latest proof shown
let showHow = false; // the map and key facts, behind a link
let form = { secret: { name: '', summary: '', factsText: '', threshold: '' }, agent: { name: '', job: '', spaces: '', accountId: '' } };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel) => document.querySelector(sel);
const app = $('#app');

async function call(name, payload = {}, label = 'Working') {
  busy = label;
  message = '';
  render();
  try {
    const r = await invoke(name, payload);
    if (r?.locked) {
      s = { locked: true, message: r.message };
    } else if (r?.error) {
      message = r.error;
    } else if (r && r.secrets) {
      s = r;
    }
    return r;
  } catch (e) {
    message = /claim mismatch|FCT/i.test(String(e?.message || e)) ? "This browser window is signed in to a different Atlassian account than the one Blurr opened with. Reload the whole page (Cmd+Shift+R), and keep each account in its own window (use a private window for the second one)." : `Something went wrong: ${e?.message || e}`;
    return null;
  } finally {
    busy = '';
    render();
  }
}

const agentName = (id) => s.agents.find((a) => a.id === id)?.name || id;
const resultFor = (id) => s.lastScan?.results?.find((r) => r.secretId === id);
const findings = () => s.attack?.findings || [];
const findingOf = (id) => findings().find((f) => f.id === id);
const secretFor = (id) => s.secrets.find((x) => x.id === id) || findingOf(id)?.stored;
const allItems = () => findings().map((f) => f.id).concat(s.secrets.map((x) => x.id));
const pageOf = (id) => s.lastScan?.pages?.[id] || { id, title: id };
const ago = (t) => {
  if (!t) return 'never';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

function openPage(id) {
  const p = pageOf(id);
  if (s.base && p.webui) router.open(`${s.base}${p.webui}`);
  else router.open(`/wiki/pages/viewpage.action?pageId=${encodeURIComponent(id)}`);
}

// ---------- Views ----------
function header() {
  const scan = s.lastScan;
  return `<header>
    <h1>Blurr <small class="build">build ${BUILD}</small></h1>
    <div class="row">
      ${scan ? `<span class="muted small">Checked ${ago(scan.at)}</span>` : ''}
      ${s.agents.length && allItems().length ? `<button class="link" data-act="scan" ${busy ? 'disabled' : ''}>${busy === 'Checking' ? '<span class="spin"></span>' : ''}Check again</button>` : ''}
    </div>
  </header>`;
}

function tabs() {
  const t = (k, label) => `<button class="${tab === k ? 'on' : ''}" data-tab="${k}">${label}</button>`;
  return `<div class="tabs">${t('overview', 'Pages')}${t('agents', `Agents (${s.agents.length})`)}</div>`;
}

function empty() {
  if (s.agents.length) {
    return `<div class="card hero">
      <h2>Think like an attacker.</h2>
      <p>Blurr reads only what your agents can read, asks the built-in AI what an outsider could work out from it, and traces each finding back to the agents that hold the pieces. Nobody types in a secret, and Blurr keeps none.</p>
      <div class="row"><button class="primary" data-act="attack" ${busy ? 'disabled' : ''}>${busy === 'Attacking' ? '<span class="spin"></span>Attacking… (about 30 seconds)' : 'Run the attack'}</button></div>
    </div>`;
  }
  return `<div class="card hero">
    <h2>Your agents only read what they’re allowed to. Together, they can work out what they shouldn’t.</h2>
    <p>Blurr never asks for your secrets. It reads what your agents can read, works out what an outsider could piece together, shows which agents hold the pieces, and blurs one phrase for the agents that should not see it. People keep the exact words.</p>
    <div class="row">
      <button class="primary" data-act="demo" ${busy ? 'disabled' : ''}>${busy === 'Loading the demo' ? '<span class="spin"></span>Loading the demo data…' : 'Load the demo data'}</button>
      <button data-tab="agents">Add my own agents</button>
    </div>
    <p class="small muted" style="margin-top:14px">The demo creates a space called "Blurr demo: Northwind Co" with made-up pages and five agents.<br>
    Can't create spaces? Put it in a space you can edit: <input id="hostKey" placeholder="Space key" style="width:120px;display:inline-block"> <button class="link" data-act="demo-host">Use this space</button></p>
  </div>`;
}

function alerts() {
  if (!s.alerts?.length) return '';
  const a = s.alerts[0];
  return `<div class="banner alert"><span><b>${esc(a.name)}</b> just became ${a.to === 'alone' ? 'guessable by one agent' : 'guessable by agents together'} (${esc(a.reason)}, ${ago(a.at)}).</span><button class="link" data-act="clear-alerts">Dismiss</button></div>`;
}

function secretList() {
  const order = { alone: 0, together: 1, safe: 2 };
  const card = (id, title, sub) => {
    const r = resultFor(id);
    return `<button class="secret ${id === selected ? 'on' : ''}" data-secret="${esc(id)}">
      <b>${esc(title)}</b>${sub ? `<div class="small" style="margin:-2px 0 8px;color:#44546F">${esc(sub)}</div>` : ''}
      ${r ? `<span class="pill ${r.status}">${STATUS[r.status].pill}</span>` : '<span class="muted small">Not checked yet</span>'}
    </button>`;
  };
  const f = findings();
  const w = [...s.secrets].sort((a, b) => (order[resultFor(a.id)?.status] ?? 3) - (order[resultFor(b.id)?.status] ?? 3));
  const atk = s.attack;
  return `<div class="stack">
    ${atk ? `<h3 style="margin:0">Found by the attack <span class="small muted" style="font-weight:400">· ${ago(atk.at)}${atk.ai ? '' : ' · demo findings (no AI on this site)'}</span></h3>` : ''}
    ${f.length ? f.map((x) => card(x.id, x.stored.name, x.text)).join('') : atk ? '<p class="small muted">Nothing new found. Good.</p>' : ''}
    ${w.length ? `<h3 style="margin:8px 0 0">Watching</h3>${w.map((x) => card(x.id, x.name)).join('')}` : ''}
  </div>`;
}

// The map: the secret in the middle, agents around it, lines from the agents that can work it out.
function map(secret, r) {
  const W = 800, H = 500, cx = W / 2, cy = H / 2 + 4, rx = 285, ry = 180;
  const agents = s.agents;
  const hot = new Set((r.groups[group] || r.groups[0] || { agents: [] }).agents);
  const inAny = new Set(r.groups.flatMap((g) => g.agents));
  const pos = agents.map((a, i) => {
    const t = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(agents.length, 1);
    return { a, x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) };
  });
  const frags = s.lastScan.fragments[secret.id] || [];
  const firstLine = (agentId) => {
    const per = r.perAgent.find((p) => p.agent === agentId);
    if (!per?.pages.length) return '';
    const own = per.pages.find((pid) => !(r.via || {})[`${agentId}:${pid}`]) || per.pages[0];
    const f = frags.find((x) => x.pageId === own);
    return f?.sentences?.[0]?.sentence || '';
  };
  const cut = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  // two lines, broken at spaces
  const wrap2 = (t, n) => {
    const words = t.split(' ');
    let a = '';
    while (words.length && (a + ' ' + words[0]).trim().length <= n) a = (a + ' ' + words.shift()).trim();
    return [a, cut(words.join(' '), n)];
  };
  const edges = pos
    .map(({ a, x, y }) => {
      const per = r.perAgent.find((p) => p.agent === a.id);
      if (!per?.facts.length) return '';
      const isHot = hot.has(a.id) && r.status !== 'safe';
      const color = isHot ? '#C9372C' : inAny.has(a.id) ? '#E2B203' : '#B3B9C4';
      return `<line class="edge ${isHot ? 'hot' : ''}" x1="${x}" y1="${y}" x2="${cx}" y2="${cy}" stroke="${color}" stroke-width="${isHot ? 4 : 2}" ${isHot ? '' : 'stroke-dasharray="5 5"'} />`;
    })
    .join('');
  const nodes = pos
    .map(({ a, x, y }) => {
      const per = r.perAgent.find((p) => p.agent === a.id);
      const n = per?.facts.length || 0;
      const isHot = hot.has(a.id) && r.status !== 'safe';
      const line = firstLine(a.id);
      const [l1, l2] = wrap2(line ? `“${line}”` : '', 30);
      const viaLink = Object.keys(r.via || {}).some((k) => k.startsWith(`${a.id}:`));
      const w = 230, h = (line ? 78 : 50) + (viaLink ? 18 : 0);
      return `<g transform="translate(${x - w / 2},${y - h / 2})" opacity="${n ? 1 : 0.55}">
        <rect width="${w}" height="${h}" rx="10" fill="#fff" stroke="${isHot ? '#C9372C' : '#DCDFE4'}" stroke-width="${isHot ? 2.5 : 1}"/>
        <text x="12" y="22" font-size="14" font-weight="700" fill="#172B4D">${esc(cut(a.name, 20))}</text>
        <text x="${w - 12}" y="22" font-size="12" text-anchor="end" fill="${n ? '#C9372C' : '#626F86'}">${n ? `${n} fact${n > 1 ? 's' : ''}` : 'nothing'}</text>
        ${line ? `<text x="12" y="44" font-size="12" fill="#44546F">${esc(l1)}</text><text x="12" y="62" font-size="12" fill="#44546F">${esc(l2)}</text>` : `<text x="12" y="40" font-size="12" fill="#626F86">reads nothing about this</text>`}
        ${viaLink ? `<text x="12" y="${h - 10}" font-size="12" font-weight="700" fill="#0C66E4">↪ reaches more by following a link</text>` : ''}
      </g>`;
    })
    .join('');
  const known = new Set(r.status === 'safe' ? r.fleetFacts : (r.groups[group] || r.groups[0]).facts);
  const factLines = secret.facts
    .map((f, i) => `<text x="${cx}" y="${cy + 2 + i * 19}" font-size="13" text-anchor="middle" fill="${known.has(f.id) ? '#C9372C' : '#B3B9C4'}" font-weight="${known.has(f.id) ? 700 : 400}">${known.has(f.id) ? '● ' : '○ '}${esc(cut(f.label, 30))}</text>`)
    .join('');
  const boxH = 56 + secret.facts.length * 19;
  const centreFill = r.status === 'alone' ? '#FFECEB' : r.status === 'together' ? '#FFF3EB' : '#DCFFF1';
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of which agents can work out ${esc(secret.name)}">
    ${edges}
    <rect x="${cx - 135}" y="${cy - 40}" width="270" height="${boxH}" rx="14" fill="${centreFill}" stroke="#DCDFE4"/>
    <text x="${cx}" y="${cy - 16}" font-size="16" font-weight="700" text-anchor="middle" fill="#172B4D">${esc(cut(secret.name, 28))}</text>
    ${factLines}
    ${nodes}
  </svg>`;
}

function overview() {
  if (!allItems().length) return empty();
  if (!selected || !secretFor(selected)) selected = allItems()[0];
  const finding = findingOf(selected);
  const secret = secretFor(selected);
  const r = resultFor(selected);
  if (!r) return `<div class="grid"><div>${secretList()}</div><div class="card">Click "Check again" to look at this secret.</div><div></div></div>`;
  if (group >= r.groups.length) group = 0;
  const g = r.groups[group];
  const p = proof[selected] || s.proofs?.[selected];
  const factsBlock = secret.facts
    .map((f) => {
      const factPages = (s.lastScan.fragments[secret.id] || []).filter((fr) => fr.facts.includes(f.id)).map((fr) => fr.pageId);
      const who = r.perAgent.filter((pa) => pa.facts.includes(f.id)).map((pa) => {
        const direct = factPages.some((pid) => pa.pages.includes(pid) && !(r.via || {})[`${pa.agent}:${pid}`]);
        return direct ? agentName(pa.agent) : `${agentName(pa.agent)} (via link)`;
      });
      return `<li><span>${esc(f.label)}</span><span class="tag ${who.length ? 'on' : 'off'}">${who.length ? esc(who.join(', ')) : 'now hidden'}</span></li>`;
    })
    .join('');
  const groups = r.groups.slice(0, 8).map((x, i) => `<button class="group ${i === group ? 'on' : ''}" data-group="${i}"><span>${x.agents.map(agentName).map(esc).join(' + ')}</span><span class="small">${x.facts.length}/${r.total}</span></button>`).join('');
  const fix = r.blur ? blurCard(r) : r.fix.pages.length
    ? `<div class="card"><h3>Smallest fix</h3><p class="small muted">Restrict ${r.fix.pages.length === 1 ? 'this page' : `these ${r.fix.pages.length} pages`} and no combination of your agents can work it out.</p>
       <ul class="small">${r.fix.pages.map((id) => `<li><span class="pagebtn" data-page="${esc(id)}">${esc(pageOf(id).title)}</span> <span class="muted">· ${esc(pageOf(id).area || '')}</span>${ownersOf(id)}</li>`).join('')}</ul>
       <button class="danger" data-act="fix" ${busy ? 'disabled' : ''}>${busy === 'Restricting' ? '<span class="spin"></span>' : ''}Restrict ${r.fix.pages.length === 1 ? 'the page' : `${r.fix.pages.length} pages`} to me</button>
       <p class="small muted" style="margin-top:8px">Blurr adds you as the only viewer. You can share the pages with the right people afterwards.</p></div>`
    : `<div class="card"><h3>No fix needed</h3><p class="small muted">Your agents together can read ${r.fleetFacts.length} of ${r.total} key facts, below the ${r.threshold} needed to work it out.</p>${blurredHere(secret)}${restrictedHere(secret)}</div>`;
  const proofBlock = r.status === 'safe' && !p
    ? ''
    : `<div class="card"><h3>Prove it</h3>
      <p class="small muted">Show an AI only what ${g ? esc(g.agents.map(agentName).join(' + ')) : 'all agents'} can read, and see what it works out. It has never seen the secret.</p>
      <button class="primary" data-act="proof" ${busy ? 'disabled' : ''}>${busy === 'Testing' ? '<span class="spin"></span>Testing…' : 'Run the proof test'}</button>
      ${p ? proofView(p, secret) : ''}</div>`;
  return `${alerts()}<div class="grid">
    <div>${secretList()}</div>
    <div class="stack">
      <div class="card map">
        <div style="display:flex;justify-content:space-between;align-items:center"><h2>${esc(secret.name)}</h2><span class="pill ${r.status}">${STATUS[r.status].pill}</span></div>
        ${finding ? `<div class="answer" style="margin:10px 0 0"><div class="small muted">What an outsider could work out from your agents’ pages:</div><div style="margin-top:4px;font-size:16px">${esc(finding.text)}</div></div>` : ''}
        ${linkBanner(r)}
        ${map(secret, r)}
        <p class="small muted" style="margin:6px 0 0">Red lines: the agents in the selected group. Each box shows one harmless line that agent can read.</p>
      </div>
      ${graphCard(secret)}
      ${proofBlock}
    </div>
    <div class="stack">
      ${finding ? findingActions(finding) : ''}
      <div class="card"><h3>${finding && finding.stored.facts[0]?.id?.startsWith('p') ? 'The pieces' : 'Key facts'}</h3><ul class="facts">${factsBlock}</ul><p class="small muted" style="margin:8px 0 0">${r.threshold === r.total ? 'It takes all of them together.' : `Guessable once ${r.threshold} of ${r.total} can be read together.`}</p></div>
      ${r.groups.length ? `<div class="card"><h3>${r.alone.length ? 'Who can work it out' : 'Groups that can work it out together'}</h3>${groups}${r.groups.length > 8 ? `<p class="small muted">and ${r.groups.length - 8} more</p>` : ''}</div>` : ''}
      ${fix}
    </div>
  </div>`;
}


// ---------- The guided screen: four steps, one open at a time ----------
function stepBox(n, state, title, summary, body) {
  const dot = state === 'done' ? '<span class="dot done">✓</span>' : `<span class="dot ${state}">${n}</span>`;
  return `<section class="step ${state}">
    <div class="step-head">${dot}<h2>${esc(title)}</h2>${summary ? `<span class="step-sum">${summary}</span>` : ''}</div>
    ${body ? `<div class="step-body">${body}</div>` : ''}
  </section>`;
}

function guided() {
  const hasAgents = s.agents.length > 0;
  const items = allItems();
  if (hasAgents && items.length && (!selected || !secretFor(selected))) selected = items[0];
  const r = selected ? resultFor(selected) : null;
  const secret = selected ? secretFor(selected) : null;
  const finding = selected ? findingOf(selected) : null;
  const active = !hasAgents ? 1 : !items.length || !r || r.status !== 'safe' ? 2 : 4;
  const st = (n) => (n < active ? 'done' : n === active ? 'active' : 'todo');

  // 1. Your agents
  const ext = s.agents.filter((a) => a.external || /customer|public|website/i.test(a.job || '')).length;
  const s1 = hasAgents
    ? stepBox(1, 'done', 'Your agents', `${s.agents.length} agents${ext ? ` · ${ext} talk${ext === 1 ? 's' : ''} to customers` : ''} · <span class="linkish" data-tab="agents">Edit</span>`, '')
    : s.checking ? stepBox(1, 'active', 'Your agents', '', '<p class="small"><span class="spin"></span>Loading the demo data, then reading the pages and blurring giveaway words. This takes a minute or two.</p>')
    : stepBox(1, 'active', 'Your agents', '', `<div class="row2"><button class="primary" data-act="demo" ${busy ? 'disabled' : ''}>${busy === 'Loading the demo' ? '<span class="spin"></span>Loading the demo data…' : 'Load the demo data'}</button><button data-tab="agents">Add my own agents</button></div>
        <details class="small muted" style="margin-top:10px"><summary>Can't create spaces?</summary>Put the demo in a space you can edit: <input id="hostKey" placeholder="Space key" style="width:110px;display:inline-block"> <button class="link" data-act="demo-host">Use this space</button></details>`);

  // 2. Words to blur: found automatically from what agents can read
  const blurredIds = new Set((s.blurLog || []).filter((x) => !x.undone).map((x) => x.secretId));
  const checking = busy === 'Checking pages' || busy === 'Loading the demo';
  const checkBtn = `<button class="${items.length ? 'link' : 'primary'}" data-act="attack" ${busy ? 'disabled' : ''}>${busy === 'Checking pages' ? '<span class="spin"></span>Reading pages…' : 'Check pages now'}</button>`;
  let s2;
  if (active < 2) s2 = stepBox(2, 'todo', 'Words to blur', '', '');
  else if (!items.length) {
    s2 = stepBox(2, 'active', 'Words to blur', '', checking ? '<p class="small muted"><span class="spin"></span>Reading what your agents can read…</p>'
      : s.attack ? `<p class="bignote">✓ Nothing to blur</p><p class="small muted">Blurr reads every new edit.</p>${checkBtn}` : checkBtn);
  } else {
    const rows = items.map((id) => {
      const x = resultFor(id);
      const f = findingOf(id);
      const text = f ? f.text : secretFor(id).name;
      const safe = !x || x.status === 'safe';
      const was = blurredIds.has(id);
      const failed = (s.autoFailed || []).some((f) => f.secretId === id);
      const pending = !safe && x?.blur?.edits?.length;
      const label = was ? 'Blurred' : safe ? 'Safe' : failed ? "Couldn't blur" : pending ? 'Blurring…' : 'Nothing to blur';
      const ok = was || safe || label === 'Nothing to blur';
      return `<button class="frow ${id === selected ? 'on' : ''}" data-secret="${esc(id)}"><span class="ftext">${esc(text)}</span><span class="pill ${ok ? 'safe' : 'together'}">${label}</span></button>`;
    }).join('');
    const p = proof[selected] || s.proofs?.[selected];
    const how = '';
    const body = !r ? '' : (views(r, secret) || (r.status !== 'safe' && !r.blur ? lockBody(r) : blurredHere(secret))) + restrictedHere(secret);
    const extras = '' && r ? `<div class="row2 extras"><button class="link" data-act="how">${showHow ? 'Hide why' : 'Why these words?'}</button>${r.status !== 'safe' ? `<button class="link" data-act="proof" ${busy ? 'disabled' : ''}>${busy === 'Testing' ? 'Asking the AI…' : 'Test it on the AI'}</button>` : ''}</div>${p && !p.after && r.status !== 'safe' ? proofView(p, secret) : ''}` : '';
    s2 = stepBox(2, active < 3 ? 'active' : 'done', 'Words to blur', `${items.length} found · ${checkBtn}`,
      `${s.wording && !s.wording.ok ? `<p class="small" style="color:var(--amber);margin:0 0 10px">Plain-English wording failed (${esc(s.wording.error || 'no reason given')}), so some words show a generic stand-in. Press Check pages now to try again.</p>` : ''}<p class="seclabel">What agents could piece together</p><div class="flist">${rows}</div><div class="selbody">${r ? `<p class="seclabel">The sentences</p>` : ''}${body}</div>${extras}${how}`);
  }

  // 3. Stays blurred: checked on every edit, proof on demand
  let s3;
  if (active < 4) s3 = stepBox(3, 'todo', 'Stays blurred', '', '');
  else {
    const p = proof[selected] || s.proofs?.[selected];
    s3 = stepBox(3, 'active', 'Stays blurred', '', `<p class="bignote">✓ Blurr reads every new edit</p>
      <button data-act="proof" ${busy ? 'disabled' : ''}>${busy === 'Testing' ? '<span class="spin"></span>Asking the AI…' : 'Prove it: ask the AI'}</button>
      ${p ? proofView(p, secret) : ''}`);
  }
  const s4 = '';
  return `${alerts()}<div class="steps">${s1}${s2}${s3}${s4}</div>`;
}

function keyFacts(secret, r) {
  const rows = secret.facts.map((f) => {
    const who = r.perAgent.filter((pa) => pa.facts.includes(f.id)).map((pa) => agentName(pa.agent));
    return `<li><span>${esc(f.label)}</span><span class="tag ${who.length ? 'on' : 'off'}">${who.length ? esc(who.join(', ')) : 'now hidden'}</span></li>`;
  }).join('');
  return `<h3 style="margin:14px 0 6px">Who holds each piece</h3><ul class="facts">${rows}</ul>`;
}

// The blur suggestion, without its own card (it sits inside step 3).
function blurBody(r) {
  return blurCard(r).replace(/^<div class="card blurcard"><h3>[^<]*<\/h3>/, '<div class="blurcard">');
}
function lockBody(r) {
  if (!r.fix.pages.length) return '<p class="small muted">No change needed.</p>';
  return `<p>No single phrase can be blurred here, so lock ${r.fix.pages.length === 1 ? 'this page' : `these ${r.fix.pages.length} pages`}:</p>
    <ul class="small">${r.fix.pages.map((id) => `<li><span class="pagebtn" data-page="${esc(id)}">${esc(pageOf(id).title)}</span>${ownersOf(id)}</li>`).join('')}</ul>
    <button class="danger" data-act="fix" ${busy ? 'disabled' : ''}>Restrict ${r.fix.pages.length === 1 ? 'the page' : 'the pages'} to me</button>`;
}

// Teamwork Graph: when following links changes the answer, say so plainly.
function linkBanner(r) {
  const w = r.withoutLinks;
  if (!w || !Object.keys(r.via || {}).length) return '';
  const worse = (w.status === 'safe' && r.status !== 'safe') || (w.status === 'together' && r.status === 'alone') || (w.smallest && r.smallest && r.smallest < w.smallest);
  if (!worse) return '';
  const before = w.status === 'safe' ? 'no group of agents could work this out' : `it took ${w.smallest} agents`;
  const after = r.status === 'alone' ? 'one agent can' : `${r.smallest} agents can`;
  return `<div class="banner info" style="margin:10px 0 0"><span><b>Teamwork Graph:</b> agents follow links. Counting only their own spaces, ${before}. Following the links between pages, <b>${after}</b>.</span></div>`;
}

// What the admin does with a finding: keep watching it (stored as fingerprints) or mark it public.
function findingActions(f) {
  return `<div class="card"><h3>What now?</h3>
    <p class="small muted" style="margin-top:0">Keep watching it and Blurr stores only fingerprints, under a name you choose. The sentence above is deleted within 24 hours.</p>
    <label style="margin-top:0">Name to watch it under</label><input id="wname" placeholder="Project Kite" value="">
    <div class="row" style="justify-content:flex-start;margin-top:10px">
      <button class="primary" data-act="watch-finding" ${busy ? 'disabled' : ''}>Keep watching</button>
      <button data-act="ignore-finding" ${busy ? 'disabled' : ''}>It’s public, ignore</button>
    </div></div>`;
}

// Teamwork Graph: the people who already hold enough pieces, and links that join pieces across areas.
function graphCard(secret) {
  const g = s.lastScan?.graph;
  const L = s.lastScan?.links;
  const r = resultFor(secret.id);
  if (!g && !L) return '';
  const viaRows = Object.entries(r?.via || {})
    .map(([k, from]) => {
      const [agentId, to] = k.split(':');
      return `<li><span>${esc(agentName(agentId))} reaches <span class="pagebtn" data-page="${esc(to)}">${esc(pageOf(to).title)}</span>${pageOf(to).external ? ' <span class="muted">(another space)</span>' : ''}</span><span class="small muted">via a link on ${esc(pageOf(from).title)}</span></li>`;
    })
    .join('');
  const linksBlock = `<h3 style="margin:14px 0 6px">Links agents can follow</h3>${
    L?.ok || L?.source === 'pages'
      ? `<p class="small muted" style="margin:0 0 6px">${L.source === 'pages' ? `The graph hasn’t caught up with these pages yet, so for now these ${L.linksFound} link${L.linksFound === 1 ? '' : 's'} come from the pages themselves.` : `The graph found ${L.linksFound} link${L.linksFound === 1 ? '' : 's'} across ${L.pagesAsked} pages${L.fresh ? '' : `, ${ago(L.at)}`}.`}</p>${viaRows ? `<ul class="facts">${viaRows}</ul>` : '<p class="small muted">No link gives an agent a piece of this it couldn’t already read.</p>'}`
      : `<p class="small muted">${L?.error && !/no data/i.test(L.error) ? `The graph did not answer: ${esc(L.error)}` : 'The graph has not caught up with these pages yet. Check again in a few minutes.'}</p>`
  }`;
  let peopleBlock = '';
  let teamsBlock = '';
  if (g?.ok) {
    const per = g.perSecret?.[secret.id] || { people: [] };
    const people = per.people.length
      ? per.people.map((p) => `<li><span>${esc(p.name)}</span><span class="tag ${p.knows ? 'on' : 'off'}">${p.knows ? 'knows already' : `${p.facts.length}/${r.total} pieces`}</span></li>`).join('')
      : '<li class="muted small">Nobody has edited these pages yet.</li>';
    peopleBlock = `<h3 style="margin:14px 0 6px">People who hold the pieces</h3><p class="small muted" style="margin:0 0 6px">Who wrote or edited them. Anyone marked "knows already" holds enough to work it out: check they’re meant to.</p><ul class="facts">${people}</ul>`;
    const teams = [...new Set((s.lastScan.fragments[secret.id] || []).flatMap((f) => g.teams?.[f.pageId] || []))];
    teamsBlock = `<h3 style="margin:14px 0 6px">Teams that own these spaces</h3><p class="small">${teams.length ? teams.map(esc).join(' · ') : '<span class="muted">No team is linked to these spaces yet. Link a team to a space in Confluence and it shows here.</span>'}</p>`;
  } else if (g && !g.ok) {
    peopleBlock = `<p class="small muted">${g.error && /no data|not found/i.test(g.error) ? 'The graph has not caught up with these pages yet. Check again in a few minutes.' : `The Teamwork Graph did not answer: ${esc(g.error || 'unknown reason')}`}</p>`;
  }
  return `<div class="card"><h2 style="margin-bottom:2px">Teamwork Graph</h2><p class="small muted" style="margin:0">Where agents can go by following links, who already holds the pieces, and who should fix it.</p>${linksBlock}${peopleBlock}${teamsBlock}</div>`;
}

function ownersOf(id) {
  const o = s.lastScan?.graph?.owners?.[id];
  const t = s.lastScan?.graph?.teams?.[id];
  return `${o?.length ? ` <span class="muted">· owner: ${esc(o.map((u) => u.name).join(', '))}</span>` : ''}${t?.length ? ` <span class="muted">· team: ${esc(t.join(', '))}</span>` : ''}`;
}

function restrictedHere(secret) {
  const ids = (s.lastScan.fragments[secret.id] || []).map((f) => f.pageId).filter((id) => pageOf(id).restricted);
  if (!ids.length) return '';
  return `<p class="small">Restricted pages: ${ids.map((id) => `<span class="pagebtn" data-page="${esc(id)}">${esc(pageOf(id).title)}</span>`).join(', ')}</p><button data-act="undo" data-pages="${esc(ids.join(','))}" ${busy ? 'disabled' : ''}>Undo restrictions</button>`;
}


// ---------- Blur one word ----------
// Sentence with the giveaway words marked (before) or swapped for their stand-in (after).
// page ownership comes from Teamwork Graph (confluencePageOwners), with Confluence's page owner as fallback
const ownerOf = (id) => s.pageOwners?.[String(id)] || null;
const owns = (ids) => !!s.me && (ids || []).every((id) => ownerOf(id)?.accountId === s.me);
const ownerNames = (ids) => [...new Set((ids || []).map((id) => ownerOf(id)?.name || 'the page owner'))].join(', ');
let needOwnerFor = null; // set when the person tried to approve a page they do not own
const skips = {}; // secretId -> giveaway words the person chose to keep as they are
function marked(e, after) {
  const skip = skips[selected] || [];
  let out = '';
  let at = 0;
  for (const sp of [...e.spans].sort((a, b) => a.start - b.start)) {
    const kept = skip.includes(sp.text);
    out += esc(e.sentence.slice(at, sp.start)) + (kept
      ? `<span class="keptword" data-act="skip" data-text="${esc(sp.text)}" title="Kept as it is. Click to blur it again.">${esc(sp.text)}</span>`
      : after ? `<b class="standin">${esc(sp.standIn || 'the details')}</b>` : `<mark data-act="skip" data-text="${esc(sp.text)}" title="Click to keep this word as it is">${esc(sp.text)}</mark>`);
    at = sp.end;
  }
  return out + esc(e.sentence.slice(at));
}
function blurEdits(edits) {
  return edits.map((e) => `<div class="blur">
      ${e.pageId ? `<div class="bl-page"><span class="pagebtn" data-page="${esc(e.pageId)}">${esc(e.title || pageOf(e.pageId).title)}</span></div>` : ''}
      <div class="bl-row"><span class="lbl">Now</span><span class="bl-text">${marked(e, false)}</span></div>
      <div class="bl-row"><span class="lbl">Agents see</span><span class="bl-text">${marked(e, true)}</span></div>
    </div>`).join('');
}
const chips = (cls, icon, label, names) => names.length ? `<span class="chip ${cls}"><b>${icon} ${label}</b> ${esc(names.join(', '))}</span>` : '';
// Every piece of the secret, one row per page: who reads it, and what they will see.
const isExt = (a) => a && (a.external || /customer|public|external|website|visitor/i.test(a.job || ''));
function readerTags(r, pageId) {
  const ids = (r.perAgent || []).filter((pa) => pa.pages.includes(pageId)).map((pa) => pa.agent);
  if (!ids.length) return '<span class="rtag none">No agent reads this</span>';
  return ids.map((id) => { const a = s.agents.find((x) => x.id === id); return `<span class="rtag ${isExt(a) ? 'ext' : ''}">🤖 ${esc(a?.name || id)}${isExt(a) ? ' · customers' : ''}</span>`; }).join('');
}
// One secret, sentence by sentence: the exact line and what agents read instead, plus who sees which
// (from Teamwork Graph: page owners and editors keep the exact words; agents read the blurred page).
const exactCache = {};
function loadExact(x) {
  if (exactCache[x.id]) return;
  exactCache[x.id] = { loading: true };
  invoke('exactWords', { pageId: x.pageId, id: x.id }).then((r) => { exactCache[x.id] = r || { denied: true }; render(); }).catch(() => { exactCache[x.id] = { denied: true }; render(); });
}
function agentTags(ids) {
  return [...new Set(ids)].map((id) => { const a = s.agents.find((x) => x.id === id); return `<span class="rtag ${isExt(a) ? 'ext' : ''}">${esc(a?.name || id)}${isExt(a) ? ' · customers' : ''}</span>`; }).join('');
}
const readersOf = (r, pageId) => (r.perAgent || []).filter((pa) => pa.pages.map(String).includes(String(pageId))).map((pa) => pa.agent);
const sentMode = {};
function views(r, secret) {
  const done = (s.blurLog || []).filter((x) => x.secretId === secret.id && !x.undone);
  const donePages = new Set(done.map((x) => String(x.pageId)));
  const pending = r.status !== 'safe' ? (r.blur?.edits || []).filter((e) => e.pageId && !donePages.has(String(e.pageId))) : [];
  if (!done.length && !pending.length) return '';

  // each sentence once, with a switch between what agents read and the exact words
  const items = [];
  for (const x of done) {
    loadExact(x);
    const ex = exactCache[x.id];
    (x.after || []).forEach((after, k) => items.push({ key: `${x.id}:${k}`, blur: after, exact: ex?.exact?.[k] || null, waiting: ex?.loading, denied: ex?.denied }));
  }
  for (const e of pending) items.push({ key: `p:${e.pageId}:${e.sentence.slice(0, 40)}`, blur: e.blurred, exact: e.sentence });
  const lines = items.map((it) => {
    const exactOn = sentMode[it.key] === 'exact';
    const text = exactOn
      ? (it.exact ? diffMark(it.exact, it.blur, 'mark') : `<span class="muted">${it.waiting ? 'Opening the restricted note…' : 'Only people on the restricted note can see the exact words.'}</span>`)
      : (it.exact ? diffMark(it.blur, it.exact, 'ok') : esc(it.blur));
    return `<div class="sline"><span class="stext">${text}</span><span class="toggle2"><button class="${exactOn ? '' : 'on'}" data-act="sent" data-key="${esc(it.key)}" data-mode="blur">Blurred</button><button class="${exactOn ? 'on' : ''}" data-act="sent" data-key="${esc(it.key)}" data-mode="exact">Exact</button></span></div>`;
  }).join('');

  // who sees which (Teamwork Graph: owners and editors keep the exact words)
  const exactPeople = [...new Set([...done.flatMap((x) => x.keptFor || []), ...(r.blur?.keepFor || []).map((u) => u.name)])];
  const blurAgents = [...done.flatMap((x) => (x.agents?.length ? x.agents : readersOf(r, x.pageId))), ...pending.flatMap((e) => readersOf(r, e.pageId))];
  const who = `<div class="who">
      <div class="whorow"><span class="wlbl exact">See exact</span><span class="v-readers">${exactPeople.length ? exactPeople.map((n) => `<span class="rtag ok">${esc(n)}</span>`).join('') : '<span class="rtag">Page owner</span>'}</span></div>
      <div class="whorow"><span class="wlbl blur">See blurred</span><span class="v-readers">${agentTags(blurAgents) || '<span class="rtag none">No agent</span>'}</span></div>
      <p class="tiny">From Teamwork Graph: page owners and editors keep the exact words. Agents read the blurred page.</p>
    </div>`;
  // why these words, in two short lines
  const pieces = new Map();
  for (const f of s.lastScan?.fragments?.[secret.id] || []) if (readersOf(r, f.pageId).length) pieces.set(String(f.pageId), { title: f.title, agents: readersOf(r, f.pageId) });
  for (const x of done) pieces.set(String(x.pageId), { title: x.title, agents: x.agents?.length ? x.agents : readersOf(r, x.pageId), blurred: true });
  for (const e of pending) pieces.set(String(e.pageId), { title: e.title || pageOf(e.pageId).title, agents: readersOf(r, e.pageId), blurred: true });
  const nm = (id) => s.agents.find((a) => a.id === id)?.name || id;
  const why = showHow ? `<div class="whybox">
      <p>Each line is harmless alone. Together, agents read: ${[...pieces.values()].map((pc) => `<b>${esc(pc.title)}</b> (${pc.agents.map((id) => esc(nm(id))).join(', ')})`).join(' + ')}.</p>
      <p>Blurring ${[...pieces.values()].filter((pc) => pc.blurred).map((pc) => `<b>${esc(pc.title)}</b>`).join(' and ') || 'one line'} breaks the chain with the least disruption: inside teams keep their pages as they are.</p>
    </div>` : '';
  return `<div class="slines">${lines}</div><button class="link whylink" data-act="how">${showHow ? 'Hide why' : 'Why these words?'}</button>${why}${who}`;
}
// Word-level difference: mark the words of `a` that are not in `b` (several separate spots are fine).
function diffMark(a, b, cls) {
  if (a === b) return esc(a);
  const tok = (t) => t.match(/\w+|\s+|[^\w\s]/g) || [];
  const A = tok(a);
  const B = tok(b);
  const L = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const same = new Array(A.length).fill(false);
  for (let i = 0, j = 0; i < A.length && j < B.length;) {
    if (A[i] === B[j]) { same[i] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  // spaces between two changed words belong to the change
  for (let i = 1; i < A.length - 1; i++) if (/^\s+$/.test(A[i]) && !same[i - 1] && !same[i + 1]) same[i] = false;
  let out = '';
  let run = '';
  const flush = () => { if (run) { out += cls === 'ok' ? `<b class="standin">${esc(run)}</b>` : `<mark>${esc(run)}</mark>`; run = ''; } };
  A.forEach((t, i) => { if (same[i]) { flush(); out += esc(t); } else run += t; });
  flush();
  return out;
}
function blurCard(r) {
  const b = r.blur;
  const secret = secretFor(r.secretId) || { id: r.secretId };
  const waiting = (s.blurRequests || []).filter((q) => q.secretId === r.secretId);
  const keep = (b.keepFor || []).map((u) => u.name);
  return `<div class="card blurcard">
    ${views(r, secret) || blurEdits(b.edits)}
    ${owns(b.pages)
      ? `<div class="row2"><button class="primary" data-act="blur" ${busy ? 'disabled' : ''}>${busy === 'Blurring' ? '<span class="spin"></span>' : ''}Approve and blur</button><button data-act="dont-blur" ${busy ? 'disabled' : ''}>Don't blur</button><button class="link" data-act="fix">Lock the page instead</button></div>
    <p class="small muted" style="margin:8px 0 0">Click a red word to keep it as it is.</p>`
      : `<p class="small muted" style="margin:4px 0 0">Only ${esc(ownerNames(b.pages))} can approve this. They see it in the Blurr badge on the page.</p>`}
  </div>`;
}
function blurredHere(secret) {
  const done = (s.blurLog || []).filter((x) => x.secretId === secret.id && !x.undone);
  if (!done.length) return '';
  return `<div class="blurdone">${done.map((x) => `<p class="small">✓ Blurred on <span class="pagebtn" data-page="${esc(x.pageId)}">${esc(x.title)}</span>${x.keptFor?.length ? ` · exact words with ${esc(x.keptFor.join(', '))}` : ''} · <span class="linkish" data-act="undo-blur" data-id="${esc(x.id)}">Undo</span></p>`).join('')}</div>`;
}

// A page owner who isn't a Blurr owner: only their own requests.
async function showApprovals() {
  const r = await invoke('getApprovals').catch(() => null);
  const list = r?.approvals || [];
  const body = list.length
    ? list.map((q) => `<div class="card blurcard"><h3>${esc(q.title)}</h3><p class="small muted">AI agents could piece a confidential plan together from this page and others. Blurr suggests changing these words for agents. You and your editors keep the exact words in a restricted note under the page.</p>
        ${blurEdits(q.edits)}
        <div class="row2"><button class="primary" data-ans="${esc(q.id)}" data-yes="1">Approve and blur</button><button data-ans="${esc(q.id)}">Decline</button></div></div>`).join('')
    : `<div class="card hero"><h2>Blurr is locked</h2><p>${esc(s.message)}</p></div>`;
  app.innerHTML = `<div class="wrap">${list.length ? '<h2 style="margin:0 0 12px">Waiting for your OK</h2>' : ''}${message ? `<div class="msg">${esc(message)}</div>` : ''}${body}</div>`;
}
app.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-ans]');
  if (!el || busy) return;
  busy = 'Saving';
  el.disabled = true;
  const r = await invoke('answerApproval', { id: el.dataset.ans, yes: !!el.dataset.yes }).catch((x) => ({ error: String(x?.message || x) }));
  busy = '';
  message = r?.error || (el.dataset.yes ? 'Done. The page is blurred for AI agents and the exact words are in a restricted note.' : 'Declined.');
  showApprovals();
});

function proofView(p, secret) {
  const need = secret.threshold || secret.facts.length;
  return `<div class="proof ${p.guessed ? 'bad' : 'good'}">
    <div class="pv-head">${p.guessed ? '✕ Secret worked out' : '✓ No secret'}<span>${p.facts.length}/${need} pieces · ${ago(p.at)}</span></div>
    <div class="pv-answer">“${esc(p.answer)}”</div>
    <details class="pv-notes"><summary>What the AI read (${p.notes.length} lines)</summary>${p.notes.map((n) => `<div class="note">“${esc(n.text)}” <span class="muted">· ${esc(n.page)}</span></div>`).join('')}</details>
  </div>`;
}

function agentsTab() {
  const rows = s.agents
    .map((a) => {
      const reads = a.accountId ? 'Whatever its own account can open in Confluence' : (a.areas || []).map((x) => esc(x.title || x.key)).join(', ') || '—';
      // link this bot to a real Rovo agent (one that runs on its own account)
      const found = (rp.agFound || {})[a.id] || [];
      const link = a.accountId
        ? `<div class="aglink on"><span class="realtag">🤖 Real Rovo agent</span><span class="small muted">account …${esc(String(a.accountId).slice(-6))} · Blurr checks its Confluence permissions</span><button class="link" data-act="agunlink" data-id="${esc(a.id)}">Unlink</button></div>`
        : `<div class="aglink"><input id="agq-${esc(a.id)}" placeholder="Rovo agent name or account id" value="${esc((rp.agQuery || {})[a.id] || a.name)}"><button data-act="agfind" data-id="${esc(a.id)}">Find</button><button data-act="aglinkid" data-id="${esc(a.id)}" title="Use what's typed as the account id">Link id</button>${found.length ? found.map((u) => `<button class="wfound" data-act="aglink" data-id="${esc(a.id)}" data-acc="${esc(u.accountId)}">+ ${esc(u.name)}${u.type ? ` <small>${esc(u.type)}</small>` : ''}</button>`).join('') : (rp.agFound || {})[a.id] ? '<span class="small muted">No account found by that name. Paste its account id and click Link id.</span>' : ''}</div>`;
      const per = (s.lastScan?.results || [])
        .map((r) => {
          const pa = r.perAgent.find((x) => x.agent === a.id);
          return pa?.facts.length ? `${esc(secretFor(r.secretId)?.name)}: ${pa.facts.length}/${r.total}` : '';
        })
        .filter(Boolean)
        .join('<br>');
      return `<tr><td><b>${esc(a.name)}</b><div class="small muted">${esc(a.job || '')}</div></td><td>${reads}${link}</td><td class="small">${per || '<span class="muted">nothing sensitive</span>'}</td><td><button class="link" data-del-agent="${esc(a.id)}">Remove</button></td></tr>`;
    })
    .join('');
  return `<div class="grid" style="grid-template-columns: 1fr 340px">
    <div class="card"><h2>Your agents and what they read</h2>
      ${s.agents.length ? `<table><tr><th>Agent</th><th>Reads</th><th>Key facts it can see</th><th></th></tr>${rows}</table>` : '<p class="muted">No agents yet.</p>'}
    </div>
    <div class="card"><h2>Add an agent</h2>
      <p class="small muted">Use the spaces the agent has as knowledge, or the agent's own account so Blurr checks real Confluence permissions.</p>
      <label>Name</label><input id="a-name" value="${esc(form.agent.name)}" placeholder="Support summariser">
      <label>What it does</label><input id="a-job" value="${esc(form.agent.job)}" placeholder="Summarises customer tickets">
      <label>Spaces it reads (keys)</label><input id="a-spaces" value="${esc(form.agent.spaces)}" placeholder="SUPPORT, KB">
      <label>Agent account id (optional)</label><input id="a-account" value="${esc(form.agent.accountId)}" placeholder="712020:…">
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="a-external" ${form.agent.external ? 'checked' : ''} style="width:auto"> Talks to customers or the public (it gets the blur)</label>
      <div style="margin-top:12px"><button class="primary" data-act="save-agent" ${busy ? 'disabled' : ''}>Add agent</button></div>
    </div>
  </div>`;
}

function secretsTab() {
  const rows = s.secrets
    .map((x) => `<tr><td><b>${esc(x.name)}</b></td><td class="small">${x.facts.map((f) => `${esc(f.label)} <span class="muted">· ${(f.hashes || []).length} fingerprints · <code>${esc((f.hashes || [])[0] || '')}…</code></span>`).join('<br>')}</td><td>${x.threshold} of ${x.facts.length}</td><td><button class="link" data-del-secret="${esc(x.id)}">Stop watching</button></td></tr>`)
    .join('');
  return `<div class="card"><h2>What Blurr keeps watching</h2>
    <p class="small muted"><b>Fingerprints, not secrets.</b> Blurr never asks for a secret. When you keep watching a finding, it stores only scrambled codes of the giveaway words, made with a key unique to your site. Every page change is checked against them.</p>
    ${s.secrets.length ? `<table><tr><th>Name</th><th>Pieces (stored as fingerprints)</th><th>Guessable at</th><th></th></tr>${rows}</table>` : '<p class="muted">Nothing yet. Blurr adds findings here as it reads pages.</p>'}
  </div>`;
}

// ---------- The page, as it is: one switch for the owner, blurred words you can click ----------
const rp = { pages: null, current: null, page: null, mode: 'blur', pop: null, exact: {}, loading: false, tries: [] };
async function loadReader(pageId) {
  if (pageMode === 'panel') { rp.page = null; return loadPanel(); }
  if (rp.loading) return;
  rp.loading = true;
  try {
    if (!rp.pages || !pageId) {
      const r = await invoke('blurredPages');
      rp.pages = r?.pages || [];
      const demo = rp.pages.find((p) => /^Acme Corp renewal proposal/.test(p.title));
      pageId = pageId || rp.current || (s.setup?.demo && demo ? demo.pageId : rp.pages.sort((a, b) => b.at - a.at)[0]?.pageId) || null;
    }
    rp.current = pageId;
    rp.page = pageId ? await invoke('pageReader', { pageId }) : null;
    rp.pop = null;
    rp.err = null;
  } catch (e) {
    // show the problem instead of "Opening pages…" forever
    rp.err = String(e?.message || e);
    rp.pages = rp.pages || [];
  } finally {
    rp.loading = false;
  }
  render();
}
async function loadExactFor(page) {
  const todo = (page?.blurs || []).filter((b) => !rp.exact[b.id]);
  if (!todo.length) return;
  for (const b of todo) rp.exact[b.id] = { loading: true };
  for (const b of todo) rp.exact[b.id] = await invoke('exactWords', { pageId: page.pageId, id: b.id }).catch(() => ({ denied: true }));
  render();
}
// mark `words` inside `text` as clickable blurred words of blur `id`
function markWords(text, words, id, cls) {
  let out = esc(text);
  for (const w of [...words].sort((a, b) => b.length - a.length)) {
    if (!w) continue;
    out = out.split(esc(w)).join(`<span class="bw ${cls}" data-act="pop" data-b="${esc(id)}" data-w="${esc(w)}">${esc(w)}</span>`);
  }
  return out;
}
function exactParts(exact, after) {
  // the words of `exact` that differ from `after`
  const tok = (t) => t.match(/\w+|\s+|[^\w\s]/g) || [];
  const A = tok(exact);
  const B = tok(after);
  const L = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const same = new Array(A.length).fill(false);
  for (let i = 0, j = 0; i < A.length && j < B.length;) { if (A[i] === B[j]) { same[i] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  const parts = [];
  let run = '';
  A.forEach((t, i) => { if (same[i] && !(/^\s+$/.test(t) && run && A[i + 1] !== undefined && !same[i + 1])) { if (run.trim()) parts.push(run.trim()); run = ''; } else run += t; });
  if (run.trim()) parts.push(run.trim());
  return parts;
}
function popover(b, word, isTry) {
  const job = (a) => (s.agents.find((x) => x.name === a.name || x.id === a.id) || {}).job || '';
  const chip = (a, extra = '') => `<span class="pchip2 ${a.external || isExt(s.agents.find((x) => x.name === a.name) || a) ? 'ext' : ''}"><b>🤖 ${esc(a.name)}</b>${extra || (job(a) ? `<em>${esc(job(a))}</em>` : '')}</span>`;
  const others = new Map();
  for (const c of b.chain || []) if (!c.pages.some((p) => p.here)) {
    const t = others.get(c.name) || { name: c.name, external: c.external, titles: new Set() };
    c.pages.filter((p) => !/^Exact wording:/.test(p.title)).forEach((p) => t.titles.add(p.title));
    others.set(c.name, t);
  }
  for (const a of b.agents || []) others.delete(a.name);
  const blurNames = new Set((b.agents || []).map((a) => a.name));
  for (const a of s.agents) if (!blurNames.has(a.name) && !others.has(a.name)) others.set(a.name, { name: a.name, external: isExt(a), titles: new Set() });
  // people too: the same list as the who-sees box (owner, approved people, people who only see it blurred)
  const ppl = rp.page?.people || [];
  const pchip = (u, line) => `<span class="pchip2 person"><b>👤 ${esc(u.name)}${u.you ? ' <i class="you">you</i>' : ''}</b><em>${line}</em></span>`;
  const pBlur = ppl.filter((u) => u.group === 'blur').map((u) => pchip(u, 'Can query, but sees it blurred')).join('');
  const pExact = ppl.filter((u) => u.group === 'exact').map((u) => pchip(u, u.owner ? 'Page owner: sees the exact words' : u.graph ? 'Keeps the exact words: the Teamwork Graph lists them on this page' : 'Approved to see the exact words')).join('');
  const blurAll = pBlur + ((b.agents || []).map((a) => chip(a)).join(''));
  const exactBots = [...others.values()].map((a) => chip(a, a.titles.size ? `<em class="preads">📄 Knows part of it from: ${esc([...a.titles].join(', '))}</em>` : '<em>Doesn’t know any part of it</em>')).join('');
  const exactList = (pExact + exactBots) || '<span class="pnone">Nobody</span>';
  return `<div class="popover2">
    <div class="phead"><span class="pword">“${esc(word || b.swaps?.[0] || '')}”</span><span class="psub">${isTry ? 'Your new line, blurred for AI agents' : 'Blurred for AI agents'}</span><button class="pclose" data-act="pop" data-b="${esc(b.id)}" aria-label="Close">✕</button></div>
    <div class="pcols">
      <div class="pcol w-blur"><div class="ptitle">Sees it blurred</div>${blurAll || '<span class="pnone">Nobody reads this page</span>'}</div>
      <div class="pcol w-exact"><div class="ptitle">Sees it not blurred</div>${exactList}</div>
    </div>
  </div>`;
}
// Why blur: each secret as a chain of agents, the page each one reads, and the link this page breaks.
// Every agent, in one line each group: who reads this page blurred, who holds the other pieces in
// their own pages (not blurred), and who can't read this page at all.
function whoLine(page) {
  if (!page.blurs.length) return stillLoading() ? loadingNote('Still loading: nothing is blurred yet') : '<p class="small muted">Nothing on this page is blurred.</p>';
  const readers = new Map();
  const others = new Map();
  for (const b of page.blurs) {
    for (const a of b.agents || []) readers.set(a.name, a);
    for (const c of b.chain || []) if (!c.pages.some((p) => p.here)) {
      const prev = others.get(c.name) || { ...c, titles: new Set(), viaLink: new Set() };
      c.pages.filter((p) => !/^Exact wording:/.test(p.title)).forEach((p) => { prev.titles.add(p.title); if (p.viaLink) prev.viaLink.add(p.title); });
      others.set(c.name, prev);
    }
  }
  // pages each bot reaches by following a link (the Teamwork Graph finds those links)
  const viaLinks = new Map();
  for (const b of page.blurs) for (const c of b.chain || []) for (const p of c.pages || []) if (p.viaLink && !p.here && !/^Exact wording:/.test(p.title)) {
    const set = viaLinks.get(c.name) || new Set();
    set.add(p.title);
    viaLinks.set(c.name, set);
  }
  for (const k of readers.keys()) others.delete(k);
  // every other bot reads its own pages as written: list them all, so the two groups cover every bot
  for (const a of s.agents) if (!readers.has(a.name) && !others.has(a.name)) others.set(a.name, { ...a, titles: new Set(), away: true });
  const full = (a) => s.agents.find((x) => x.name === a.name || x.id === a.id) || a;
  const botMove = (a, to) => (page.isOwner ? `<button class="wmove" data-act="botmove" data-name="${esc(a.name)}" data-to="${to}" title="${to === 'open' ? 'Let this bot open this page: it reads it blurred' : 'Stop this bot opening this page'}">${to === 'open' ? '←' : '→'}</button>` : '');
  const tag = (a, extra = '', arrow = '') => {
    const f = full(a);
    const ext = a.external || isExt(f);
    const real = a.real || !!f.accountId;
    const left = /data-to="(open|blur)"/.test(arrow);
    return `<span class="wchip ${ext ? 'ext' : ''}"><span class="wname">${left ? arrow : ''}🤖 ${esc(a.name)}${ext ? '<i>talks to customers</i>' : ''}${!left ? arrow : ''}</span>${f.job ? `<em>${esc(f.job)}</em>` : ''}${extra}${real ? '<span class="realtag">Real Rovo agent · access from Confluence</span>' : ''}</span>`;
  };
  // people, from Confluence's own access check: owner and approved people see the exact words
  const move = (u) => {
    if (!page.isOwner || u.owner || u.group === 'none') return '';
    const to = u.group === 'blur' ? 'exact' : 'blur';
    return `<button class="wmove" data-act="whomove" data-id="${esc(u.accountId)}" data-name="${esc(u.name)}" data-to="${to}" title="${to === 'exact' ? 'Let them see the exact words' : 'Show them the blurred words only'}">${to === 'exact' ? '→' : '←'}</button>`;
  };
  const twgTag = (role) => `<span class="wtwg" title="From the Teamwork Graph">◆ Teamwork Graph: page ${role === 'owner' ? 'owner' : 'editor'}</span>`;
  const person = (u, line) => `<span class="wchip person"><span class="wname">${u.group === 'exact' ? move(u) : ''}👤 ${esc(u.name)}${u.you ? '<i class="you">you</i>' : ''}${u.group === 'blur' ? move(u) : ''}${page.isOwner && !u.owner && !u.you ? `<button class="wx" data-act="whodel" data-id="${esc(u.accountId)}" title="Stop showing">✕</button>` : ''}</span><em>${line}</em>${u.mentioned ? '<span class="wment" title="Someone @mentioned them on this page. A mention never gives the exact words: use the arrow.">@ Mentioned on this page</span>' : ''}${u.graph ? twgTag(u.graph) : ''}</span>`;
  // what a bot knows from elsewhere: pages reached through a link come from the Teamwork Graph
  const knows = (a) => {
    if (!a.titles.size) return '<em>Doesn’t open this page</em>';
    const t = [...a.titles].map((x) => esc(x) + (a.viaLink?.has(x) ? ' <span class="wtwg inline" title="This bot reaches the page by following a link the Teamwork Graph found">◆ via a link</span>' : '')).join(', ');
    return `<em>Doesn’t open this page, but holds the other pieces</em><em class="wreads">📄 From: ${t}</em><em class="wjoin">With any bot on the left, it could work the plan out</em>`;
  };
  // a bot that opens this page and can follow its links to more pieces
  const graphLinks = (page.graph?.linked || []).map((l) => l.title).filter((t) => t && !/^Exact wording:/.test(t));
  const follows = (a) => {
    const set = new Set([...(viaLinks.get(a.name) || []), ...graphLinks]);
    if (!set.size) return '';
    return `<em class="wreads">↪ Can follow this page’s link to ${[...set].map(esc).join(', ')}</em><span class="wtwg" title="Blurr found this link through the Teamwork Graph">◆ Teamwork Graph: page link</span>`;
  };
  const ppl = page.people || [];
  const pBlur = ppl.filter((u) => u.group === 'blur').map((u) => person(u, 'Can query, but sees it blurred'));
  const pExact = ppl.filter((u) => u.group === 'exact').map((u) => person(u, u.owner ? 'Page owner: sees the exact words' : u.graph ? 'Keeps the exact words: the Teamwork Graph lists them on this page' : 'Approved to see the exact words'));
  const pNone = ppl.filter((u) => u.group === 'none').map((u) => person(u, 'Can’t open this page'));
  // bots that open this page can be moved both ways: a real Rovo agent is added to (or taken off) the
  // locked note, just like a person; a bot not yet linked to its agent has to be linked first
  const acct = (a) => a.accountId || full(a).accountId;
  const realMove = (a, to) => (page.isOwner ? `<button class="wmove" data-act="whomove" data-id="${esc(acct(a))}" data-name="${esc(a.name)}" data-to="${to}" title="${to === 'exact' ? 'Let this agent see the exact words' : 'Show this agent the blurred words only'}">${to === 'exact' ? '→' : '←'}</button>` : '');
  const botExact = (a, to) => (page.isOwner ? `<button class="wmove" data-act="botexact" data-id="${esc(a.id || full(a).id)}" data-to="${to}" title="${to === 'exact' ? 'Let this bot see the exact words' : 'Show this bot the blurred words only'}">${to === 'exact' ? '→' : '←'}</button>` : '');
  const linkFirst = (a) => botExact(a, 'exact');
  // link a bot to its real Rovo agent right here (needed before it can be moved)
  const botId = (a) => a.id || full(a).id;
  const linkBox = (a) => {
    if (rp.linkBot !== a.name || acct(a)) return '';
    const found = (rp.agFound || {})[botId(a)];
    return `<div class="wlinkbox"><b>Link ${esc(a.name)} to its Rovo agent first</b><div class="aglink"><input id="agq-${esc(botId(a))}" value="${esc((rp.agQuery || {})[botId(a)] || a.name)}" placeholder="Rovo agent name or account id"><button data-act="agfind" data-id="${esc(botId(a))}">Find</button><button data-act="aglinkid" data-id="${esc(botId(a))}">Link id</button>${found ? (found.length ? found.map((u) => `<button class="wfound" data-act="aglink" data-id="${esc(botId(a))}" data-acc="${esc(u.accountId)}">+ ${esc(u.name)}</button>`).join('') : '<span class="small muted">No account found by that name. Paste the agent’s account id and click Link id.</span>') : ''}</div></div>`;
  };
  // bots are read-only: in Rovo chat a bot answers with the access of the person asking, so Blurr shows
  // what each bot reads and never offers to switch a bot to the exact words
  const blurBots = [...readers.values()];
  const botLine = '<em class="small muted">In Rovo chat, a bot gives the exact words only to people who may open the note.</em>';
  const groups = [
    { cls: 'w-blur', label: 'Sees it blurred', note: 'Opens this page, so reads the stand-in words', list: [...blurBots.map((a) => tag(a, follows(a) + botLine, !acct(a) && a.direct ? botMove(a, 'close') : '')), ...pBlur] },
    { cls: 'w-exact', label: 'Sees it not blurred', note: 'Exact words: the owner and approved people', list: pExact },
    ...(others.size ? [{ cls: 'w-away', label: 'Doesn’t open this page', note: 'Bots that read other pages as written: they hold other pieces, never this page', list: [...others.values()].map((a) => tag(a, knows(a), '')) }] : []),
    ...(pNone.length ? [{ cls: 'w-none', label: 'Can’t open this page', note: 'No access to this page at all', list: pNone }] : []),
  ];
  const pills = groups.map((g) => `<span class="wpill ${g.cls}"><b>${g.list.length}</b> ${g.label.toLowerCase()}</span>`).join('');
  const found = (rp.found || []).filter((u) => !ppl.some((x) => x.accountId === u.accountId));
  const addRow = page.isOwner ? `<div class="waddrow"><input id="whoadd" placeholder="Show a person, e.g. Future Pickle" value="${esc(rp.whoQuery || '')}"><button data-act="whofind">Find</button>${found.map((u) => `<button class="wfound" data-act="whoadd" data-id="${esc(u.accountId)}" data-name="${esc(u.name)}">+ ${esc(u.name)}</button>`).join('')}</div>` : '';
  // Teamwork Graph: people it knows work on this page, not shown yet, and the teams in this space
  const g = page.graph;
  const sugg = (g?.people || []).filter((u) => !ppl.some((x) => x.accountId === u.accountId));
  const graphRow = g ? (g.ok
    ? `<div class="wgraph"><span class="wtwg">◆ Teamwork Graph</span>${sugg.length ? `<span>Also works on this page:</span>${sugg.map((u) => page.isOwner ? `<button class="wfound" data-act="whoadd" data-id="${esc(u.accountId)}" data-name="${esc(u.name)}" title="Show where they stand">+ ${esc(u.name)} · ${u.role === 'owner' ? 'owner' : 'editor'}</button>` : `<span class="ptag">${esc(u.name)}</span>`).join('')}` : '<span class="muted">Everyone it lists for this page is shown below.</span>'}${g.teams?.length ? `<span class="wteams">Teams in this space: ${g.teams.map(esc).join(', ')}</span>` : ''}</div>`
    : `<div class="wgraph muted small"><span class="wtwg">◆ Teamwork Graph</span> ${g.needsAuth ? 'needs you to allow access: open the Blurr screen once and accept.' : 'didn’t answer just now, so people come from Confluence only.'}</div>`) : '';
  return `<details class="whobox" data-box="who" ${rp.whoOpen ? 'open' : ''}><summary><span class="wtitle">Who sees the blur</span><span class="wpills">${pills}</span><span class="wchev">▾</span></summary>
    <p class="wsrc">People: Confluence permissions, plus who the <b>Teamwork Graph</b> says owns and edits this page. Bots: real Rovo agents by what Confluence lets their account open (the rest by the areas you gave them), plus pages they reach by following links the <b>Teamwork Graph</b> found.</p>
    ${graphRow}
    ${addRow}
    <div class="wcols ${groups.length === 2 ? 'two' : ''}">${groups.map((g) => `<div class="wcol ${g.cls}"><div class="whead"><span class="wcount">${g.list.length}</span><div><b>${g.label}</b><small>${g.note}</small></div></div><div class="wlist">${g.list.join('') || '<span class="wempty">Nobody</span>'}</div></div>`).join('')}</div>
    ${(page.access || []).length ? `<div class="whist"><b>History</b>${page.access.map((h) => `<div class="whrow"><span>${esc(new Date(h.at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</span><span>${h.bot && (h.to === 'exact' || h.to === 'unexact') ? `${esc(h.by)} ${h.to === 'exact' ? 'let' : 'stopped'} <b>${esc(h.name)}</b> ${h.to === 'exact' ? 'see the exact words' : 'seeing the exact words'}` : h.bot ? `${esc(h.by)} ${h.to === 'blur' ? 'let' : 'stopped'} <b>${esc(h.name)}</b> ${h.to === 'blur' ? 'open this page (it reads it blurred)' : 'opening this page'}` : h.graph ? `<span class="wtwg inline">◆ Teamwork Graph</span> lists <b>${esc(h.name)}</b> as ${esc(h.graph)}, so they keep the exact words` : `${esc(h.by)} ${h.to === 'exact' ? 'let' : 'stopped'} <b>${esc(h.name)}</b> ${h.to === 'exact' ? 'see the exact words' : 'seeing the exact words'}`}${h.refused ? ' <span class="muted">(Confluence did not change the note: try again)</span>' : ''}</span></div>`).join('')}</div>` : ''}
  </details>`;
}

// Prove it: the bots that hold a plan's pieces, the pages they read, and which key facts those pages
// give away, before Blurr and now. Only the fact names show (Who, Price, When), never the facts.
function proofBox(page) {
  const pr = pp.proof;
  const body = !pr ? `<p class="wsrc">Blurr reads the pages these bots can open, as they were and as they are now, and counts which key facts of each plan show up. Only the names of the facts are shown, never the facts.</p><div class="wbody"><button class="primary" data-act="runproof">Run the proof</button></div>`
    : pr.loading ? '<div class="wbody"><span class="spin"></span> Reading the pages these bots can open…</div>'
    : pr.error ? `<div class="wbody small">Couldn't run the proof: ${esc(pr.error)}</div>`
    : `<div class="wbody">${pr.plans.map((x) => {
        const nb = x.facts.filter((f) => f.before).length;
        const na = x.facts.filter((f) => f.after).length;
        const chip = (f, k) => `<span class="pfact ${f[k] ? 'on' : 'off'}">${f[k] ? '✓' : '✕'} ${esc(f.label)}</span>`;
        return `<div class="pplan"><div class="pphead"><b>${esc(x.name)}</b><span class="small muted">${x.bots.map(esc).join(' + ')} · reading ${x.pages.map(esc).join(', ')}</span></div>
          <div class="pprow"><span class="pplbl">Before Blurr</span><span>${x.facts.map((f) => chip(f, 'before')).join('')}</span><span class="pverdict ${nb >= x.threshold ? 'bad' : 'ok'}">${nb} of ${x.facts.length}: ${nb >= x.threshold ? 'they could work it out' : 'not enough'}</span></div>
          <div class="pprow"><span class="pplbl">Now</span><span>${x.facts.map((f) => chip(f, 'after')).join('')}</span><span class="pverdict ${na >= x.threshold ? 'bad' : 'ok'}">${na} of ${x.facts.length}: ${na >= x.threshold ? 'still enough' : `not enough (needs ${x.threshold})`}</span></div></div>`;
      }).join('') || '<p class="small muted">No plan is blurred on this page.</p>'}<button class="link" data-act="runproof">Run it again</button></div>`;
  return `<details class="whobox" data-box="proof" ${rp.proofOpen ? 'open' : ''}><summary><span class="wtitle">Prove it</span><span class="wpills"><span class="wpill">Can the bots piece it together?</span></span><span class="wchev">▾</span></summary>${body}</details>`;
}

// How the Teamwork Graph sees this page: the people it says own and edit it, the page, and the pages it
// links to with the bots that read them. A bot reading this page can follow those links, so their
// pieces count together with this page's words.
function graphMap(page) {
  const g = page.graph;
  if (!g) return '';
  if (!g.ok) return `<details class="whobox gmap" data-box="graph"><summary><span class="wtitle">Teamwork Graph map</span><span class="wtwg">◆ Teamwork Graph</span><span class="wchev">▾</span></summary><p class="wsrc">${g.needsAuth ? 'The Teamwork Graph needs you to allow access: open the Blurr screen once and accept.' : 'The Teamwork Graph didn’t answer just now. Try again in a minute.'}</p></details>`;
  const ppl = (g.people || []).slice(0, 6);
  const links = (g.linked || []).slice(0, 6);
  const readers = [...new Set((page.blurs[0]?.agents || []).map((a) => a.name))];
  return `<details class="whobox gmap" data-box="graph" ${rp.graphOpen ? 'open' : ''}><summary><span class="wtitle">Teamwork Graph map</span><span class="wpills"><span class="wpill gpill"><b>${ppl.length}</b> ${ppl.length === 1 ? 'person' : 'people'}</span><span class="wpill gpill"><b>${links.length}</b> linked ${links.length === 1 ? 'page' : 'pages'}</span>${g.teams?.length ? `<span class="wpill gpill"><b>${g.teams.length}</b> ${g.teams.length === 1 ? 'team' : 'teams'}</span>` : ''}</span><span class="wchev">▾</span></summary>
    <p class="wsrc">What the <b>Teamwork Graph</b> knows about this page, and how Blurr uses it: owners and editors keep the exact words; a bot that opens this page can follow its links, so the pieces on linked pages count together with this page.</p>
    <div class="gmapgrid">
      <div class="gcol"><div class="glbl">Own or edit it</div>${ppl.map((u) => `<div class="gnode gperson">👤 ${esc(u.name)}<small>${u.role === 'owner' ? 'owner' : 'editor'} · keeps exact words</small></div>`).join('') || '<div class="gnode gempty">None listed yet</div>'}${g.teams?.length ? `<div class="glbl">Teams in this space</div>${g.teams.map((t) => `<div class="gnode gteam">👥 ${esc(t)}</div>`).join('')}` : ''}</div>
      <div class="garrow">→</div>
      <div class="gcol gmid"><div class="glbl">This page</div><div class="gnode gpage">📄 ${esc(page.title)}<small>${readers.length ? `read blurred by ${readers.map(esc).join(', ')}` : 'no bot opens it'}</small></div></div>
      <div class="garrow">→</div>
      <div class="gcol"><div class="glbl">Links to</div>${links.map((l) => `<div class="gnode glink">📄 ${esc(l.title)}<small>${l.bots.length ? `read by ${l.bots.map(esc).join(', ')}` : 'no bot opens it'}</small><small class="gsrc">${l.graph === false ? '✎ written in this page · the Teamwork Graph picks it up shortly' : '◆ in the Teamwork Graph'}</small></div>`).join('') || '<div class="gnode gempty">No links found yet</div>'}</div>
    </div>
    ${page.isOwner ? `<div class="glinkrow"><span class="glbl">Try it: link this page to another page</span><div class="waddrow"><input id="glink" placeholder="Type a page title, e.g. Customer questions" value="${esc(rp.glinkQ || '')}" autocomplete="off"><button data-act="glinkfind">Find</button>${(rp.glinkFound || []).map((x) => `<button class="wfound" data-act="glinkadd" data-title="${esc(x.title)}">+ ${esc(x.title)}</button>`).join('')}${rp.glinkFound && !rp.glinkFound.length ? '<span class="small muted">No page by that name in this space.</span>' : ''}</div><p class="tiny">Blurr adds “See also: …” with the link at the end of this page. Any bot that opens this page can then follow it, and the map and “Who sees the blur” update.</p></div>` : ''}
    <p class="tiny">◆ Live from the Teamwork Graph: asked again after every edit. New edits and links can take a while to appear in the graph itself.</p>
  </details>`;
}

// Why these words: for each blur, the pieces that add up. The words on this page plus the pages other
// agents read, which together would give a private plan away. Never names the plan itself.
function whyBox(page) {
  const at = (b) => { const i = page.paras.findIndex((pa) => (b.after || []).some((x) => pa.includes(x))); return i < 0 ? 999 : i; };
  const exactOn = rp.mode === 'exact';
  let rows = page.blurs.filter((b) => (b.chain || []).some((c) => c.pages.some((p) => p.here))).sort((x, y) => at(x) - at(y)).map((b) => {
    const ex = rp.exact[b.id];
    const words = exactOn && ex?.pairs?.length ? [...new Set(ex.pairs.flatMap((pr) => exactParts(pr.exact, pr.after)))] : (b.swaps || []);
    const elsewhere = new Map();
    for (const c of b.chain || []) for (const p of c.pages) if (!p.here && !/^Exact wording:/.test(p.title)) {
      const e = elsewhere.get(p.title) || new Set();
      e.add(c.name);
      elsewhere.set(p.title, e);
    }
    const pieces = [`<span class="ypiece here"><small>This page</small><b>${words.map((w) => `“${esc(w)}”`).join(', ')}</b></span>`]
      .concat([...elsewhere].map(([t, who]) => `<span class="ypiece"><small>📄 ${esc(t)}</small><b>🤖 ${esc([...who].join(', '))}</b></span>`));
    if (!elsewhere.size) return ''; // only pieces that add up across pages fit the picture above
    const tail = 'could be guessed together';
    return `<div class="yrow"><div class="ychain">${pieces.join('<span class="yop">+</span>')}<span class="ytail">→ ${tail}</span></div></div>`;
  });
  rows = rows.filter(Boolean);
  // lines typed into the box are checked as if saved: their matching pieces on other pages count too
  for (const t of rp.tries) if (t.spans?.length) {
    const words = t.spans.map((sp) => (exactOn ? sp.text : sp.standIn));
    const first = `<span class="ypiece here"><small>Your new line</small><b>${words.map((w) => `“${esc(w)}”`).join(', ')}</b></span>`;
    const others = (t.pieces || []).map((pc) => `<span class="ypiece"><small>📄 ${esc(pc.title)}</small><b>🤖 ${esc(pc.agents.join(', ') || 'no bot')}</b></span>`);
    const tail = others.length ? 'could be guessed together' : 'no matching pieces on other pages: blurred as a precaution';
    rows.push(`<div class="yrow"><div class="ychain">${[first, ...others].join('<span class="yop">+</span>')}<span class="ytail">→ ${tail}</span></div></div>`);
  }
  if (!rows.length) return '';
  const tile = (t, cls = '') => `<span class="ctile ${cls}">${t}</span>`;
  const concept = `<div class="concept">
    <div class="cline">${tile('🧩')}<span class="yop">+</span>${tile('🧩')}<span class="yop">+</span>${tile('🧩')}<span class="carrow">→</span><span class="cres bad">Agents join the pieces and guess something confidential</span></div>
    <div class="cline">${tile('🧩')}<span class="yop">+</span>${tile('░░', 'blurred')}<span class="yop">+</span>${tile('🧩')}<span class="carrow">→</span><span class="cres good">One piece blurred, so the guess falls apart</span></div>
  </div>`;
  return `<details class="whobox whybox" data-box="why" ${rp.whyOpen ? 'open' : ''}><summary><span class="wtitle">Why these words</span><span class="wpills"><span class="wpill"><b>${rows.length}</b> ${rows.length === 1 ? 'giveaway' : 'giveaways'} on this page</span></span><span class="wchev">▾</span></summary>
    <div class="ybody">${concept}<p class="ylbl">The pieces Blurr found for this page</p>${rows.join('')}</div>
  </details>`;
}

function whyBlur(page) {
  const at = (b) => { const i = page.paras.findIndex((pa) => b.after.some((a) => pa.includes(a))); return i < 0 ? 999 : i; };
  const rows = page.blurs.filter((b) => (b.chain || []).some((c) => c.pages.some((p) => p.here))).sort((x, y) => at(x) - at(y)).map((b) => {
    const word = b.swaps?.[0] ? `“${esc(b.swaps[0])}”` : 'one phrase';
    const cards = b.chain.map((c) => {
      const here = c.pages.some((p) => p.here);
      return `<div class="node ${here ? 'cut' : ''} ${c.external ? 'ext' : ''}">
        <div class="nbot">🤖 ${esc(c.name)}${c.external ? '<span class="ntag">talks to customers</span>' : ''}</div>
        ${c.pages.filter((p) => !/^Exact wording:/.test(p.title)).map((p) => `<div class="npage ${p.here ? 'here' : ''}">📄 ${p.here ? 'This page' : esc(p.title)}${p.viaLink ? '<span class="nlink">via a link</span>' : ''}</div>`).join('')}
        ${here ? `<div class="ncut">✕ blurred: ${word}</div>` : ''}
      </div>`;
    }).join('<div class="plus">+</div>');
    const alone = b.chain.length === 1;
    return `<div class="chain">
      <div class="nodes">${cards}</div>
      <p class="tiny">${alone ? `This page alone gave ${esc(b.chain[0].name)} the full detail.` : 'Each page is harmless alone. Joined up, these pages give the full detail away.'} Now ${esc((b.agents || []).map((a) => a.name).join(', ') || 'agents')} read ${word} instead, so they can't.</p>
    </div>`;
  }).join('');
  return rows ? `<details class="whyblur"><summary>Why blur these words?</summary>${rows}<p class="tiny">Page links come from Teamwork Graph: an agent can follow a link to a page outside its own space.</p></details>` : '';
}

function tryHtml(t, exactOn, i, page) {
  // a typed line can be changed or taken out again (not for the live preview, i = 'd')
  const tools = typeof i === 'number' ? `<span class="ttools"><button class="tbtn" data-act="tryedit" data-i="${i}" title="Change this line">✎</button><button class="tbtn" data-act="trydel" data-i="${i}" title="Remove this line">✕</button></span>` : '';
  if (t.loading) return `<p class="rpara">${esc(t.text)} <span class="muted small"><span class="spin"></span>checking…</span></p>`;
  if (!t.spans?.length) return `<p class="rpara">${esc(t.text)} <span class="rtag ok">nothing to blur</span>${tools}</p>`;
  const id = `try${i}`;
  let out = '';
  let at = 0;
  for (const sp of t.spans) {
    const w = exactOn ? sp.text : sp.standIn;
    out += esc(t.text.slice(at, sp.start)) + `<span class="bw ${exactOn ? 'ex' : 'bl'} flash" data-act="pop" data-b="${id}" data-w="${esc(w)}">${esc(w)}</span>`;
    at = sp.end;
  }
  const readers = new Map();
  for (const b of page?.blurs || []) for (const a of b.agents || []) readers.set(a.name, a);
  const chain = (t.pieces || []).flatMap((pc) => pc.agents.map((name) => ({ name, pages: [{ title: pc.title, here: false }] })));
  const pop = rp.pop === id ? popover({ id, agents: [...readers.values()], chain }, rp.popWord, true) : '';
  return `<p class="rpara">${out}${esc(t.text.slice(at))}${tools}</p>${pop}`;
}

function readerView() {
  const reload = `<div class="reloadrow">${s.setup?.at ? `<span class="muted small">Demo data loaded ${ago(s.setup.at)}</span>` : ''}<button data-act="demo" ${busy || s.checking ? 'disabled' : ''}>↻ Reload demo</button></div>`;
  if (rp.view === 'page') return reload + `<button class="link back" data-act="rlist">← All pages</button>` + readerBody();
  return reload + listBody();
}

// ---------- The Pages tab: every page with blurred words, as a list ----------
function listBody() {
  if (s.checking?.reason === 'demo') return `<div class="card reader"><p class="small"><span class="spin"></span>Reloading the demo data, then reading the pages and blurring giveaway words. This takes a minute or two.</p></div>`;
  const n = (s.blurLog || []).filter((x) => !x.undone).length;
  if (rp.pages && rp.seen !== n && !rp.loading) rp.pages = null;
  rp.seen = n;
  if (rp.err) return `<div class="card reader"><p class="small">Blurr couldn't open the pages: ${esc(rp.err)}</p><button data-act="rretry">Try again</button></div>`;
  if (!rp.pages) { if (!rp.loading) loadPages(); return '<p class="muted pad">Opening pages…</p>'; }
  const q = (rp.q || '').toLowerCase();
  const rows = rp.pages.filter((p) => !q || String(p.title).toLowerCase().includes(q) || (p.bots || []).some((b) => b.toLowerCase().includes(q)));
  const shown = rows.slice(0, rp.more ? 500 : 25);
  const loading = stillLoading() ? loadingNote(rp.pages.length ? 'Still checking: more pages may appear in a moment' : 'Still loading: nothing is blurred yet') : '';
  if (!rp.pages.length) return loading || `<div class="card reader"><p class="bignote">✓ Nothing blurred yet</p><p class="small muted">Blurr reads every edit and blurs giveaway words for AI agents by itself.</p></div>`;
  return `${loading}<div class="card plist">
    <div class="plintro"><b>What you are looking at</b>
      <p>Each AI agent only reads the pages it is allowed to open. But put what the agents read together and they can work out a secret. Blurr swaps the giveaway words on those pages for plain stand-ins, so the agents get the gist and miss the secret.</p>
      <p>This list shows every page where Blurr did that, and which agents now read the stand-in version. You, and the people you pick, still see the exact words in a locked note under each page.</p></div>
    <div class="plhead"><h2>Pages Blurr changed <span class="muted">${rp.pages.length}</span></h2><input id="plsearch" placeholder="Search pages or agents" value="${esc(rp.q || '')}" autocomplete="off"></div>
    <table class="ptable"><tr><th>Page</th><th>Words swapped</th><th>Agents that read the stand-ins</th><th>Last change</th><th></th></tr>
    ${shown.map((p) => `<tr><td><button class="link" data-act="rpage" data-id="${esc(p.pageId)}">${esc(p.title)}</button></td><td>${p.count} ${p.count === 1 ? 'phrase' : 'phrases'}</td><td class="small">${(p.bots || []).map((b) => `<span class="ptag">🤖 ${esc(b)}</span>`).join('') || '<span class="muted">none</span>'}</td><td class="small muted">${p.at ? ago(p.at) : ''}</td><td><button data-act="popen" data-id="${esc(p.pageId)}">Open page ↗</button></td></tr>`).join('')}
    </table>
    <p class="small muted">To see the exact words, who can read them and why: open the page, then click <b>Blurr</b> under its title.</p>
    ${!rows.length ? '<p class="small muted">No page matches.</p>' : ''}
    ${rows.length > shown.length ? `<button class="link" data-act="pmore">Show all ${rows.length}</button>` : ''}
  </div>`;
}
async function loadPages() {
  rp.loading = true;
  try { rp.pages = (await invoke('blurredPages'))?.pages || []; rp.err = null; } catch (e) { rp.err = String(e?.message || e); rp.pages = []; }
  rp.loading = false;
  render();
}
function goPage(pageId) {
  const fallback = () => { try { router.open(`${s?.base || ''}/wiki/pages/viewpage.action?pageId=${encodeURIComponent(pageId)}`.replace('/wiki/wiki/', '/wiki/')); } catch (e) {} };
  try { Promise.resolve(router.navigate({ target: 'contentView', contentId: String(pageId) })).catch(fallback); } catch (e) { fallback(); }
}

// ---------- On a page: the panel (from "Blurr" under the title, or the banner's Review) ----------
async function loadPanel(quiet) {
  if (pp.loading) return;
  pp.loading = true;
  const r = await rawInvoke('pagePanel', { pageId: pp.pageId }).catch((e) => ({ error: String(e?.message || e) }));
  pp.loading = false;
  pp.viewer = !!r?.viewer; pp.count = r?.count || 0; pp.denied = !!(r?.denied || r?.locked);
  pp.noteIssues = r?.noteIssues || [];
  pp.lastCheck = r?.lastCheck || null;
  if (r?.error) message = r.error;
  if (r?.page) {
    rp.page = r.page; rp.current = pp.pageId;
    pp.suggestions = r.suggestions || [];
    s = { ...(s || {}), agents: r.agents || [], secrets: [], alerts: [], proofs: {}, checking: r.checking, setup: r.setup, blurLog: (r.page.blurs || []).map((b) => ({ id: b.id })) };
  }
  if (!s) s = { agents: [], secrets: [], alerts: [], proofs: {}, blurLog: [] };
  if (!quiet) render();
}
function panelBody() {
  if (pp.denied) return '<p class="muted pad">Blurr can only show pages you can open.</p>';
  if (pp.viewer) return `<div class="card reader"><p class="small">${pp.count ? `Blurr keeps <b>${pp.count} ${pp.count === 1 ? 'phrase' : 'phrases'}</b> on this page blurred for AI agents.` : 'Nothing on this page is blurred for AI agents.'}</p><p class="small muted">Only the page owner sees which words, and why.</p></div>`;
  const page = rp.page;
  if (!page) { if (!pp.loading) loadPanel(); return `<p class="muted pad"><span class="spin"></span>Checking this page…</p>`; }
  if (page.hidden || page.denied) return '<p class="muted pad">Blurr can only show pages you can open.</p>';
  if (page.isOwner && page.blurs.length) loadExactFor(page);
  const exactOn = rp.mode === 'exact' && page.isOwner;
  const nWait = pp.suggestions.reduce((k, x) => k + (x.edits || []).length, 0);
  // the owner is here: blur what's left straight away, no button to click
  if (nWait && page.isOwner && !busy && !pp.autoDone) { pp.autoDone = true; setTimeout(() => autoBlurLeft(), 0); }
  const waiting = nWait && page.isOwner ? `<div class="pmore"><span><span class="spin"></span>Blurring ${nWait === 1 ? '1 more phrase' : `${nWait} more phrases`}…</span></div>` : '';
  const list = page.blurs.map((b) => {
    const ex = rp.exact[b.id];
    const pairs = ex?.pairs?.length ? ex.pairs : (b.after || []).map((a, k) => ({ after: a, exact: ex?.exact?.[k] }));
    const lines = pairs.map((pr) => {
      const words = pr.exact ? exactParts(pr.exact, pr.after) : [];
      const shownText = exactOn && pr.exact ? markWords(pr.exact, words, b.id, 'ex') : markWords(pr.after, b.swaps?.length ? b.swaps : exactParts(pr.after, pr.exact || pr.after), b.id, 'bl');
      const exactLine = !exactOn && page.isOwner ? (pr.exact ? `<div class="pexact"><span>Exact words</span><span class="sel">${esc(pr.exact)}</span></div>` : ex?.denied ? '<div class="pexact muted">You are not on the locked note, so the exact words stay hidden.</div>' : ex?.loading ? '<div class="pexact muted">Opening the locked note…</div>' : '') : '';
      return `<p class="rpara">${shownText}</p>${exactLine}`;
    }).join('');
    return `<div class="pblur">${lines}${rp.pop === b.id ? popover(b, rp.popWord) : ''}${page.isOwner ? `<div class="pbtns"><button class="link" data-act="pundo" data-id="${esc(b.id)}" ${busy ? 'disabled' : ''}>Undo this blur</button></div>` : ''}</div>`;
  }).join('');
  return `<div class="card reader ppanel">
    <div class="rhead"><h2>Blurr on this page</h2>${page.isOwner && page.blurs.length ? `<button class="rswitch ${exactOn ? 'on' : ''}" data-act="rmode" role="switch" aria-checked="${exactOn}"><span class="knob"></span>Show exact words</button>` : ''}</div>
    ${stillLoading() ? loadingNote(page.blurs.length ? 'Still checking: more words may be blurred in a moment' : 'Still loading: nothing is blurred yet') : ''}
    ${waiting}
    ${page.blurs.length ? `<details class="whobox" data-box="words" ${rp.wordsOpen !== false ? 'open' : ''}><summary><span class="wtitle">Blurred on this page</span><span class="wpills"><span class="wpill w-blur"><b>${page.blurs.length}</b> ${page.blurs.length === 1 ? 'phrase' : 'phrases'}</span></span><span class="wchev">▾</span></summary><div class="wbody">${list}</div></details>` : '<p class="clear">✓ Nothing on this page for AI agents to piece together</p>'}
    ${page.blurs.length ? whoLine(page) + proofBox(page) + graphMap(page) + whyBox(page) : ''}
    ${lastCheckLine()}
    <p class="tiny">Edit this page as usual. Blurr checks each change when you publish. In the editor you see the stand-in words; the exact words are listed here.</p>
  </div>`;
}
async function autoBlurLeft() {
  busy = true;
  for (const x of pp.suggestions) {
    const r = await rawInvoke('acceptOnPage', { pageId: pp.pageId, secretId: x.secretId, skip: [] }).catch((e) => ({ error: String(e?.message || e) }));
    if (r?.needOwner || r?.error) { message = r.error || 'Only the page owner can do this.'; break; }
  }
  busy = false;
  try { router.reload(); } catch (e) {}
  rp.page = null;
  return loadPanel();
}
function sugLine(e) {
  let out = ''; let at = 0;
  for (const sp of [...(e.spans || [])].sort((a, b) => a.start - b.start)) { out += esc(e.sentence.slice(at, sp.start)) + `<span class="bw bl">${esc(sp.text)}</span> → <b class="ok">${esc(sp.standIn || 'a detail')}</b>`; at = sp.end; }
  return out + esc(String(e.sentence || '').slice(at));
}

// ---------- The banner at the top of a page: only for its owner, only when words are blurred ----------
function bannerBody() {
  const i = pp.info;
  if (!i || i.viewer || !i.count) return '';
  return `<div class="bannerbar"><span>🔒 <b>Blurr</b> · ${i.count} ${i.count === 1 ? 'phrase' : 'phrases'} on this page ${i.count === 1 ? 'is' : 'are'} blurred for AI agents <span class="bmuted">· only you see this</span></span>${pp.reviewFailed ? '<span class="bmuted">Click <b>Blurr</b> under the page title to review</span>' : '<button data-act="breview">Review</button>'}</div>`;
}
// Review opens the same panel as "Blurr" under the title, in a large window. Opening it can fail (for example
// right after switching accounts): then the bar says where to click instead of doing nothing.
async function openReview() {
  try {
    // some places in Confluence never answer the request to open a window: give up after 4 seconds
    const opened = new Modal({ resource: 'tightlips-ui', size: 'large', context: { pageId: pp.pageId }, onClose: () => { try { router.reload(); } catch (e) {} } }).open();
    await Promise.race([opened, new Promise((_, no) => setTimeout(() => no(new Error('no answer')), 4000))]);
  } catch (e) {
    console.warn('Review window did not open', String(e?.message || e));
    pp.reviewFailed = true;
    render();
  }
}
// Blurr is still working: a background check is running, or the demo was loaded in the last few
// minutes and nothing has been blurred yet (the check may not have reported back).
function stillLoading() {
  if (s?.checking && Date.now() - (s.checking.at || 0) < 15 * 60 * 1000) return true;
  const fresh = s?.setup?.at && Date.now() - s.setup.at < 4 * 60 * 1000;
  return Boolean(fresh && !(s.blurLog || []).some((x) => !x.undone));
}
const loadingNote = (lead) => `<div class="loadingnote"><span class="spin"></span><div><b>${lead}</b><small>Blurr is reading the pages and blurring giveaway words in the background. This takes a minute or two, and this screen updates by itself.</small></div></div>`;

function readerBody() {
  if (s.checking?.reason === 'demo') return `<div class="card reader"><p class="small"><span class="spin"></span>Reloading the demo data, then reading the pages and blurring giveaway words. This takes a minute or two.</p></div>`;
  const n = (s.blurLog || []).filter((x) => !x.undone).length;
  if (rp.pages && rp.seen !== n && !rp.loading) { rp.pages = null; }
  rp.seen = n;
  if (rp.err) return `<div class="card reader"><p class="small">Blurr couldn't open the pages: ${esc(rp.err)}</p>${/claim mismatch|FCT/i.test(rp.err) ? '<p class="small muted">This happens when two Atlassian accounts share one browser window. Reload the whole browser tab, or use a private window for the second account.</p>' : ''}<button data-act="rretry">Try again</button></div>`;
  if (!rp.pages && !rp.loading) { loadReader(); return '<p class="muted pad">Opening pages…</p>'; }
  if (!rp.pages) return '<p class="muted pad">Opening pages…</p>';
  if (!rp.pages.length) return s.checking ? `<div class="card reader"><p class="small"><span class="spin"></span>Reading your pages and blurring giveaway words. This takes a minute or two.</p></div>` : `<div class="card reader"><p class="bignote">✓ Nothing blurred yet</p><p class="small muted">Blurr reads every edit and blurs giveaway words for AI agents by itself.</p></div>`;
  const chips = false ? `<div class="pchips">${rp.pages.map((p) => `<button class="pchip ${p.pageId === rp.current ? 'on' : ''}" data-act="rpage" data-id="${esc(p.pageId)}">${esc(p.title)}</button>`).join('')}</div>` : '';
  const page = rp.page;
  if (!page) return `${chips}<p class="muted pad">Opening the page…</p>`;
  if (page.hidden || page.denied) return `${chips}<div class="card reader"><p class="muted">You cannot open this page.</p></div>`;
  const exactOn = rp.mode === 'exact' && page.isOwner;
  if (exactOn) loadExactFor(page);
  const paras = page.paras.map((para) => {
    let html = null;
    for (const b of page.blurs) {
      b.after.forEach((after, k) => {
        if (html !== null || !para.includes(after)) return;
        const kx = rp.exact[b.id]?.after ? rp.exact[b.id].after.indexOf(after) : k;
        const ex = rp.exact[b.id]?.exact?.[kx < 0 ? k : kx];
        if (exactOn && ex) {
          const full = para.split(after).join(ex);
          html = markWords(full, exactParts(ex, after), b.id, 'ex');
        } else html = markWords(para, b.swaps.length ? b.swaps : exactParts(after, ex || after), b.id, 'bl');
      });
    }
    const pop = page.blurs.find((b) => b.id === rp.pop && b.after.some((a) => para.includes(a)));
    return `<p class="rpara">${html ?? esc(para)}</p>${pop ? popover(pop, rp.popWord) : ''}`;
  }).join('');
  const denied = exactOn && page.blurs.some((b) => rp.exact[b.id]?.denied);
  return `${chips}<div class="card reader">
    <div class="rhead"><h2>${esc(page.title)}</h2>${page.isOwner ? `<button class="rswitch ${exactOn ? 'on' : ''}" data-act="rmode" role="switch" aria-checked="${exactOn}"><span class="knob"></span>Show exact words</button>` : ''}</div>
    ${page.blurs.length && s.checking ? loadingNote('Still checking: more words may be blurred in a moment') : ''}
    ${whoLine(page)}
    ${page.blurs.length ? graphMap(page) : ''}
    ${whyBox(page)}
    ${denied ? '<p class="small muted">You are not on the restricted note, so the exact words stay hidden.</p>' : ''}
    <div class="rbody">${paras}${rp.tries.map((t, i) => tryHtml(t, exactOn, i, page)).join('')}
</div>
    <p class="tiny">Click a highlighted word to see who reads it blurred. To change the page, open it in Confluence: Blurr checks each change when you publish.</p>
  </div>`;
}

function render() {
  // the banner has no Blurr state of its own: draw it first
  if (pageMode === 'banner') { app.innerHTML = bannerBody(); return; }
  if (!s) return;
  if (s.locked) {
    showApprovals();
    return;
  }
  const keep = captureForm();
  if (pageMode === 'panel') { app.innerHTML = `<div class="wrap panelwrap">${message ? `<div class="msg">${esc(message)}${pp.shareNote ? ` <button data-act="opennote" data-id="${esc(pp.shareNote.noteId)}">Open Locked notes ↗</button>` : ''}</div>` : ''}${(pp.noteIssues || []).length ? `<div class="msg small">Locked note: ${esc(pp.noteIssues.join('; '))}</div>` : ''}${panelBody()}</div>`; restoreForm(keep); return; }
  const body = tab === 'agents' ? agentsTab() : !s.agents.length ? guided() : readerView();
  const missing = s.lastScan?.missingSpaces?.length ? `<div class="msg">Can't find space ${s.lastScan.missingSpaces.map(esc).join(', ')}. Check the keys on the Agents tab.</div>` : '';
  app.innerHTML = `<div class="wrap ${tab === 'overview' ? 'narrow' : ''}">${header()}${tabs()}${message ? `<div class="msg">${esc(message)}</div>` : ''}${missing}${body}</div>`;
  restoreForm(keep);
}

// keep what the person typed when the screen redraws
function captureForm() {
  const v = (id) => document.getElementById(id)?.value;
  if ($('#s-name')) Object.assign(form.secret, { name: v('s-name'), summary: v('s-summary'), factsText: v('s-facts'), threshold: v('s-threshold') });
  if ($('#a-name')) Object.assign(form.agent, { name: v('a-name'), job: v('a-job'), spaces: v('a-spaces'), accountId: v('a-account'), external: !!document.getElementById('a-external')?.checked });
  // the type-a-line box, its live preview and the find-a-person box are not in the template: carry them over
  const typed = {};
  for (const id of ['tryline', 'whoadd', 'plsearch', 'glink']) { const el = document.getElementById(id); if (el) typed[id] = { v: el.value, a: el.selectionStart, b: el.selectionEnd }; }
  return { focus: document.activeElement?.id || null, typed, preview: document.getElementById('trypreview')?.innerHTML || '' };
}
function restoreForm(k) {
  for (const [id, t] of Object.entries(k?.typed || {})) {
    const el = document.getElementById(id);
    if (el && t.v && !el.value) el.value = t.v;
  }
  const pv = document.getElementById('trypreview');
  if (pv && k?.preview && document.getElementById('tryline')?.value) pv.innerHTML = k.preview;
  const f = k?.focus && document.getElementById(k.focus);
  if (f) {
    f.focus();
    const t = k.typed?.[k.focus];
    if (t && f.setSelectionRange && t.a != null) try { f.setSelectionRange(t.a, t.b); } catch (e) {}
  }
}

// ---------- Clicks ----------
app.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act],[data-tab],[data-secret],[data-group],[data-page],[data-del-agent],[data-del-secret]');
  if (s?.locked) return;
  if (!el || busy) return;
  if (el.dataset.tab) {
    captureForm();
    tab = el.dataset.tab;
    return render();
  }
  if (el.dataset.secret) {
    selected = el.dataset.secret;
    group = 0;
    return render();
  }
  if (el.dataset.group) {
    group = Number(el.dataset.group);
    return render();
  }
  if (el.dataset.page) return openPage(el.dataset.page);
  if (el.dataset.delAgent) return call('deleteAgent', { id: el.dataset.delAgent }, 'Saving');
  if (el.dataset.delSecret) return call('deleteSecret', { id: el.dataset.delSecret }, 'Saving');
  const act = el.dataset.act;
  if (act === 'scan') return call('scan', {}, 'Checking');
  if (act === 'attack') {
    tab = 'overview';
    selected = null;
    return call('attack', {}, 'Checking pages');
  }
  if (act === 'watch-finding') {
    const name = $('#wname')?.value?.trim() || '';
    const r = await call('watchFinding', { id: selected, name }, 'Saving');
    if (r?.secrets) {
      selected = r.secrets[r.secrets.length - 1]?.id;
      render();
    }
    return;
  }
  if (act === 'try') {
    const input = document.getElementById('tryline');
    const text = (input?.value || '').trim();
    if (!text || rp.trying) return;
    const t = { text, loading: true };
    rp.tries.push(t);
    rp.trying = true;
    render();
    const r = await invoke('tryLine', { text, pageId: rp.page?.pageId || rp.current }).catch(() => null);
    Object.assign(t, { loading: false, text: r?.sentence || text, spans: r?.spans || [], pieces: r?.pieces || [] });
    rp.trying = false;
    return render();
  }
  if (act === 'whofind') { rp.whoQuery = document.getElementById('whoadd')?.value || ''; const r = await invoke('findPeople', { query: rp.whoQuery }).catch(() => null); rp.found = r?.people || []; rp.whoOpen = true; return render(); }
  if (act === 'botmove') {
    busy = true; render();
    const r = await invoke('moveAgent', { pageId: rp.page?.pageId || rp.current, name: el.dataset.name, to: el.dataset.to }).catch((e) => ({ error: String(e.message || e) }));
    busy = false;
    if (r?.error) message = r.error;
    const st = await invoke('getState').catch(() => null);
    if (st && !st.error && !st.locked) s = st;
    rp.page = null; rp.pages = null; rp.whoOpen = true;
    return render();
  }
  if (act === 'whomove') {
    busy = true; render();
    const r = await invoke('movePerson', { pageId: rp.page?.pageId || rp.current, who: { accountId: el.dataset.id, name: el.dataset.name }, to: el.dataset.to }).catch((e) => ({ error: String(e.message || e) }));
    busy = false;
    if (r?.error) message = r.error;
    else if (r?.refused) message = 'Confluence refused some of the note changes. Try again in a minute.';
    rp.page = null; rp.pages = null; rp.exact = {}; rp.whoOpen = true;
    return render();
  }
  if (act === 'whoadd' || act === 'whodel') { await invoke('showPerson', { accountId: el.dataset.id, name: el.dataset.name, remove: act === 'whodel' }).catch(() => null); rp.found = []; rp.whoQuery = ''; rp.page = null; rp.pages = null; rp.whoOpen = true; return render(); }
  if (act === 'rretry') { rp.err = null; rp.pages = null; rp.page = null; return render(); }
  if (act === 'rpage') { rp.mode = 'blur'; rp.view = 'page'; rp.page = null; return loadReader(el.dataset.id); }
  if (act === 'rlist') { rp.view = 'list'; rp.pop = null; return render(); }
  if (act === 'popen') return goPage(el.dataset.id);
  if (act === 'pmore') { rp.more = true; return render(); }
  if (act === 'breview') return openReview();
  if (act === 'pundo') {
    busy = true; render();
    const r = await rawInvoke('undoOnPage', { pageId: pp.pageId, id: el.dataset.id }).catch((e) => ({ error: String(e?.message || e) }));
    busy = false;
    if (r?.needOwner) message = 'Only the page owner can undo a blur.';
    else if (r?.error) message = r.error;
    else { try { router.reload(); } catch (e) {} }
    rp.page = null; rp.exact = {}; return render();
  }
  if (act === 'paccept' || act === 'pfine') {
    const x = pp.suggestions[Number(el.dataset.i)];
    if (!x) return;
    busy = true; render();
    const r = await rawInvoke(act === 'paccept' ? 'acceptOnPage' : 'fineOnPage', { pageId: pp.pageId, secretId: x.secretId, skip: [] }).catch((e) => ({ error: String(e?.message || e) }));
    busy = false;
    if (r?.needOwner) message = 'Only the page owner can decide this.';
    else if (r?.error) message = r.error;
    else if (act === 'paccept') { try { router.reload(); } catch (e) {} }
    rp.page = null; return render();
  }
  if (act === 'rmode') { rp.mode = rp.mode === 'exact' ? 'blur' : 'exact'; rp.pop = null; return render(); }
  if (act === 'glinkfind') {
    rp.glinkQ = document.getElementById('glink')?.value || '';
    busy = true; render();
    const r = await rawInvoke('spacePages', { pageId: pp.pageId || rp.current, query: rp.glinkQ }).catch((e) => ({ error: String(e?.message || e) }));
    busy = false;
    if (r?.error) message = r.error;
    rp.glinkFound = r?.pages || [];
    rp.graphOpen = true;
    return render();
  }
  if (act === 'glinkadd') {
    busy = true; render();
    const r = await rawInvoke('addPageLink', { pageId: pp.pageId || rp.current, title: el.dataset.title }).catch((e) => ({ error: String(e?.message || e) }));
    busy = false;
    if (r?.needOwner) message = 'Only the page owner can add a link.';
    else if (r?.error) message = r.error;
    else { message = `Linked to ${el.dataset.title}. Blurr is checking who can reach it now. Reload the page to see the link in it.`; rp.glinkFound = null; rp.glinkQ = ''; const gi = document.getElementById('glink'); if (gi) gi.value = ''; }
    rp.graphOpen = true;
    if (pageMode === 'panel') { rp.page = null; return loadPanel(); }
    return loadReader(rp.current);
  }
  if (act === 'botexact') {
    busy = true; render();
    const r = await rawInvoke('panelMoveBot', { pageId: pp.pageId || rp.current, botId: el.dataset.id, to: el.dataset.to }).catch((e) => ({ error: String(e?.message || e) }));
    busy = false;
    pp.shareNote = null;
    if (r?.needOwner) message = 'Only the page owner can move bots.';
    else if (r?.error) message = r.error;
    else if (r?.needKnowledge) { pp.shareNote = r.needKnowledge.homeId ? { noteId: r.needKnowledge.homeId } : null; message = `${r.needKnowledge.bot} is approved in Blurr. One step in Rovo Studio: open ${r.needKnowledge.bot}, then Knowledge, and add the page "Locked notes". Blurr can't change an agent's Knowledge. ${r.needKnowledge.bot} then uses the exact words, but only when the person asking may open the note.`; }
    rp.whoOpen = true;
    if (pageMode === 'panel') { rp.page = null; return loadPanel(); }
    return loadReader(rp.current);
  }
  if (act === 'opennote') { const id = el.dataset.id; pp.shareNote = null; message = ''; try { router.navigate({ target: 'contentView', contentId: String(id) }); } catch (e) { goPage(id); } return; }
  if (act === 'botlinkfirst') { rp.linkBot = rp.linkBot === el.dataset.name ? null : el.dataset.name; return render(); }
  if (act === 'pacceptall') {
    busy = true; render();
    for (const x of pp.suggestions) {
      const r = await rawInvoke('acceptOnPage', { pageId: pp.pageId, secretId: x.secretId, skip: [] }).catch((e) => ({ error: String(e?.message || e) }));
      if (r?.needOwner) { message = 'Only the page owner can do this.'; break; }
      if (r?.error) { message = r.error; break; }
    }
    busy = false;
    try { router.reload(); } catch (e) {}
    rp.page = null; return render();
  }
  if (act === 'runproof') {
    pp.proof = { loading: true }; render();
    const r = await rawInvoke('pageProof', { pageId: pp.pageId }).catch((e) => ({ error: String(e?.message || e) }));
    pp.proof = r?.error ? { error: r.error } : { plans: r?.plans || [] };
    rp.proofOpen = true;
    return render();
  }
  if (act === 'restrictareas' || act === 'openareas') {
    busy = true; render();
    const r = await invoke('restrictDemoAreas', { on: act === 'restrictareas' }).catch((e) => ({ error: String(e?.message || e) }));
    busy = false;
    if (r?.error) message = r.error;
    rp.areaResult = r?.areas || [];
    return render();
  }
  if (act === 'agfind') {
    const id = el.dataset.id;
    const q = document.getElementById(`agq-${id}`)?.value || '';
    rp.agQuery = { ...(rp.agQuery || {}), [id]: q };
    busy = true; render();
    const r = await invoke('findAgentAccounts', { query: q }).catch((e) => ({ error: String(e?.message || e) }));
    busy = false;
    if (r?.error) message = r.error;
    rp.agFound = { ...(rp.agFound || {}), [id]: r?.accounts || [] };
    return render();
  }
  if (act === 'aglink' || act === 'aglinkid' || act === 'agunlink') {
    const id = el.dataset.id;
    const acc = act === 'agunlink' ? '' : act === 'aglink' ? el.dataset.acc : (document.getElementById(`agq-${id}`)?.value || '').trim();
    busy = true; render();
    const r = await invoke('linkAgent', { id, accountId: acc }).catch((e) => ({ error: String(e?.message || e) }));
    busy = false;
    if (r?.error) message = r.error; else if (r?.agents && pageMode !== 'panel') s = r;
    if (rp.agFound) delete rp.agFound[id];
    if (!r?.error) rp.linkBot = null;
    if (pageMode === 'panel') { rp.page = null; return loadPanel(); }
    if (rp.view === 'page' && rp.current) { rp.page = null; return loadReader(rp.current); }
    return render();
  }
  if (act === 'trydel' || act === 'tryedit') {
    const i = Number(el.dataset.i);
    const [t] = rp.tries.splice(i, 1);
    if (rp.pop && String(rp.pop).startsWith('try')) rp.pop = null;
    render();
    if (act === 'tryedit' && t) {
      const input = document.getElementById('tryline');
      if (input) { input.value = t.text; input.focus(); input.dispatchEvent(new Event('input', { bubbles: true })); }
    }
    return;
  }
  if (act === 'pop') { const same = rp.pop === el.dataset.b && (!el.dataset.w || rp.popWord === el.dataset.w); rp.pop = same ? null : el.dataset.b; rp.popWord = el.dataset.w || rp.popWord; return render(); }
  if (act === 'sent') {
    sentMode[el.dataset.key] = el.dataset.mode;
    return render();
  }
  if (act === 'skip') {
    const t = el.dataset.text;
    const cur = skips[selected] || [];
    skips[selected] = cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t];
    return render();
  }
  if (act === 'dont-blur') {
    const id = selected;
    selected = null;
    if (findingOf(id)) return call('ignoreFinding', { id }, 'Saving');
    return call('deleteSecret', { id }, 'Saving');
  }
  if (act === 'ignore-finding') {
    const id = selected;
    selected = null;
    return call('ignoreFinding', { id }, 'Saving');
  }
  if (act === 'demo') {
    tab = 'overview';
    rp.pages = null; rp.page = null; rp.tries = []; rp.exact = {}; rp.mode = 'blur';
    return call('loadDemo', {}, 'Loading the demo');
  }
  if (act === 'demo-host') {
    const key = $('#hostKey')?.value?.trim();
    if (!key) {
      message = 'Type a space key first.';
      return render();
    }
    return call('loadDemo', { spaceKey: key }, 'Loading the demo');
  }
  if (act === 'clear-alerts') return call('clearAlerts', {}, 'Saving');
  if (act === 'proof') {
    const r = resultFor(selected);
    const g = r?.groups?.[group];
    const res = await call('proofTest', { secretId: selected, agentIds: g ? g.agents : [] }, 'Testing');
    if (res && !res.error && res.notes) {
      proof[selected] = res;
      render();
    }
    return;
  }
  if (act === 'fix') {
    const r = resultFor(selected);
    delete proof[selected];
    return call('restrictPages', { pageIds: r.fix.pages, on: true }, 'Restricting');
  }
  if (act === 'how') {
    showHow = !showHow;
    return render();
  }
  if (act === 'blur') {
    const r = await call('blurNow', { secretId: selected, skip: skips[selected] || [] }, 'Blurring');
    if (r?.needOwner) {
      needOwnerFor = selected;
      message = `Only the owner of ${r.pages.join(', ')} can approve this. Press "Ask the owner" to leave them a comment.`;
      render();
    } else if (r?.secrets) delete proof[selected];
    return;
  }
  if (act === 'ask-owner') {
    await call('askOwners', { secretId: selected }, 'Asking');
    if (!message) message = 'Asked. The page owner gets a comment on the page and can approve it in Blurr.';
    return render();
  }
  if (act === 'undo-blur') {
    delete proof[selected];
    return call('undoBlur', { id: el.dataset.id }, 'Undoing');
  }
  if (act === 'undo') {
    delete proof[selected];
    return call('restrictPages', { pageIds: el.dataset.pages.split(','), on: false }, 'Restricting');
  }
  if (act === 'suggest') {
    captureForm();
    if (!form.secret.summary) {
      message = 'Write what the secret is first.';
      return render();
    }
    const r = await call('suggestFacts', { summary: form.secret.summary }, 'Suggesting');
    if (r?.factsText) {
      form.secret.factsText = r.factsText;
      render();
    }
    return;
  }
  if (act === 'save-secret') {
    captureForm();
    const r = await call('saveSecret', { secret: form.secret }, 'Saving');
    if (r?.secrets) {
      form.secret = { name: '', summary: '', factsText: '', threshold: '' };
      selected = r.secrets[r.secrets.length - 1]?.id;
      tab = 'overview';
      render();
    }
    return;
  }
  if (act === 'save-agent') {
    captureForm();
    const r = await call('saveAgent', { agent: form.agent }, 'Saving');
    if (r?.agents) {
      form.agent = { name: '', job: '', spaces: '', accountId: '' };
      render();
    }
  }
});

(async () => {
  const ctx = await view.getContext().catch(() => null);
  const ext = ctx?.extension || {};
  const pid = ext.modal?.pageId || ext.content?.id || null;
  if (pid && (ext.type === 'confluence:contentBylineItem' || ext.modal?.pageId)) {
    pageMode = 'panel'; pp.pageId = String(pid);
    document.body.classList.add('inpanel', 'light');
    return loadPanel();
  }
  // The banner and byline only make sense on a page. Anywhere else (Confluence also shows the page
  // banner above app screens), show nothing, so the dashboard never draws twice.
  if (!pid && ext.type && ext.type !== 'confluence:globalPage') {
    pageMode = 'banner'; pp.info = null;
    document.body.classList.add('inbanner', 'light');
    try { view.close(); } catch (e) {}
    return render();
  }
  if (pid && ext.type === 'confluence:pageBanner') {
    pageMode = 'banner'; pp.pageId = String(pid);
    document.body.classList.add('inbanner', 'light');
    render();
    const r = await rawInvoke('pagePanel', { pageId: pp.pageId, banner: true }).catch(() => null);
    pp.info = r?.viewer ? { viewer: true } : { count: (r?.page?.blurs || []).length };
    if (!pp.info.count || pp.info.viewer) { try { view.close(); } catch (e) {} }
    return render();
  }
  const r = await invoke('getState').catch((e) => ({ error: e?.message || String(e) }));
  if (r?.locked) s = { locked: true, message: r.message };
  else if (r?.error) {
    s = { agents: [], secrets: [], alerts: [], proofs: {} };
    message = r.error;
  } else s = r;
  render();
})();

// Refresh when something outside this screen changed (used by the click-through demo's page view).
window.addEventListener('blurr-refresh', async () => {
  const r = await invoke('getState').catch(() => null);
  if (r && !r.error && !r.locked) { s = r; render(); }
});

// While a background check runs, look again every 5 seconds.
setInterval(async () => {
  if (pageMode === 'banner' || !s || !stillLoading() || busy) return;
  if (pageMode === 'panel') { await loadPanel(true); return render(); }
  const r = await invoke('getState').catch(() => null);
  if (r && !r.error && !r.locked) {
    const was = (s.blurLog || []).length;
    s = r;
    if ((s.blurLog || []).length !== was || !s.checking) { rp.pages = null; rp.page = null; }
    render();
  }
}, 5000);

// Typing a new line: Blurr checks it as you type (after a short pause) and shows it blurred below.
let draftTimer = null;
let draftSeq = 0;
document.addEventListener('input', (e) => {
  if (e.target?.id === 'plsearch') { rp.q = e.target.value; render(); return; }
  if (e.target?.id !== 'tryline') return;
  clearTimeout(draftTimer);
  const text = e.target.value.trim();
  const box = document.getElementById('trypreview');
  if (!box) return;
  if (text.split(/\s+/).length < 3) { box.innerHTML = ''; rp.draft = null; return; }
  box.innerHTML = `<p class="rpara draft">${esc(text)} <span class="muted small"><span class="spin"></span></span></p>`;
  draftTimer = setTimeout(async () => {
    const seq = ++draftSeq;
    const r = await invoke('tryLine', { text, pageId: rp.page?.pageId || rp.current }).catch(() => null);
    if (seq !== draftSeq || !document.getElementById('trypreview')) return;
    rp.draft = { text: r?.sentence || text, spans: r?.spans || [], pieces: r?.pieces || [] };
    document.getElementById('trypreview').innerHTML = tryHtml(rp.draft, rp.mode === 'exact', 'd', rp.page).replace(/ data-act="pop"/g, '').replace('class="rpara"', 'class="rpara draft"') + '<p class="tiny">Press Enter to keep this line.</p>';
  }, 900);
});

async function keepDraft() {
  const input = document.getElementById('tryline');
  const text = (input?.value || '').trim();
  if (!text) return;
  clearTimeout(draftTimer);
  const ready = rp.draft && rp.draft.text && text.startsWith(rp.draft.text.slice(0, 10)) ? rp.draft : null;
  const t = ready ? { ...ready } : { text, loading: true };
  rp.tries.push(t);
  rp.draft = null;
  input.value = '';
  const pv = document.getElementById('trypreview');
  if (pv) pv.innerHTML = '';
  render();
  document.getElementById('tryline')?.focus();
  if (!ready) {
    const r = await invoke('tryLine', { text, pageId: rp.page?.pageId || rp.current }).catch(() => null);
    Object.assign(t, { loading: false, text: r?.sentence || text, spans: r?.spans || [], pieces: r?.pieces || [] });
    render();
    document.getElementById('tryline')?.focus();
  }
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target?.id === 'tryline') { e.preventDefault(); keepDraft(); }
  if (e.key === 'Enter' && e.target?.id === 'whoadd') { e.preventDefault(); document.querySelector('[data-act="whofind"]')?.click(); }
});

document.addEventListener('toggle', (e) => { const box = e.target?.dataset?.box; if (box === 'who') rp.whoOpen = e.target.open; if (box === 'why') rp.whyOpen = e.target.open; if (box === 'graph') rp.graphOpen = e.target.open; if (box === 'proof') rp.proofOpen = e.target.open; if (box === 'words') rp.wordsOpen = e.target.open; }, true);
