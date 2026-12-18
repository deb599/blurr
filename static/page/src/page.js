// Blurr on the page: the badge under the title (spell-check panel) and the "Blur this" menu item.
import { invoke, view, router } from '@forge/bridge';
import { standInFor } from '../../../src/standin.js';

// createPanel draws one panel into `root` for one context; main.js mounts it in Confluence, the demo mounts it on a mock page.
export function createPanel(root, ctx) {
let data = null;
let busy = '';
let note = '';
const modes = {};
const skips = {};
const exact = {};
let grantOpen = null;
let found = null;
let query = '';
// mark the part of `a` that differs from `b` (common start and end left plain)
function diffMark(a, b, cls) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  if (a === b) return esc(a);
  const mid = a.slice(i, a.length - j);
  return esc(a.slice(0, i)) + (cls === 'ok' ? `<b class="ok">${esc(mid)}</b>` : `<mark>${esc(mid)}</mark>`) + esc(a.slice(a.length - j));
}

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function marked(e, after, skip = []) {
  let out = '';
  let at = 0;
  for (const sp of [...e.spans].sort((a, b) => a.start - b.start)) {
    const kept = skip.includes(sp.text);
    out += esc(e.sentence.slice(at, sp.start)) + (kept ? `<span class="keptword" data-act="skip" data-text="${esc(sp.text)}" title="Kept as it is. Click to blur it again.">${esc(sp.text)}</span>`
      : after ? `<b class="ok">${esc(sp.standIn || 'a detail')}</b>` : `<mark data-act="skip" data-text="${esc(sp.text)}" title="Click to keep this word as it is">${esc(sp.text)}</mark>`);
    at = sp.end;
  }
  return out + esc(e.sentence.slice(at));
}
const tags = (readers) => readers.map((a) => `<span class="tag ${a.external ? 'ext' : ''}">${esc(a.name)}${a.external ? ' · customers' : ''}</span>`).join('');

async function call(name, payload, label) {
  busy = label;
  note = '';
  draw();
  try {
    const r = await invoke(name, payload);
    if (r?.error) note = r.error;
    return r || {};
  } catch (e) {
    note = String(e.message || e);
    return {};
  } finally {
    busy = '';
  }
}
const reload = () => { try { router.reload(); } catch (e) { /* the person can reload */ } };

// ---------- the badge panel ----------
function suggestion(x, i) {
  const owner = data.isPageOwner;
  const actions = owner
    ? `<button class="primary" data-act="accept" data-i="${i}" ${busy ? 'disabled' : ''}>${busy === 'accept' ? 'Blurring…' : 'Accept'}</button><button data-act="fine" data-i="${i}" ${busy ? 'disabled' : ''}>Don't blur</button>`
    : `<span class="muted">Only ${esc(data.ownerName || 'the page owner')} can approve this.</span>`;
  const why = x.views
    ? `<details><summary>Why? It joins with ${x.views.length} other page${x.views.length === 1 ? '' : 's'}</summary>${x.views.map((v) => `<div class="other"><div class="otitle">${esc(v.title)} ${tags(v.readers)}</div><div class="osent">${esc(v.sentence)}</div></div>`).join('')}</details>`
    : x.otherPieces ? `<p class="muted">Joins with ${x.otherPieces} piece${x.otherPieces === 1 ? '' : 's'} on other pages that agents read.</p>` : '';
  return `<div class="sugg">
    ${x.edits.map((e) => `<div class="line"><span class="lbl">Now</span><span>${marked(e, false, skips[x.secretId])}</span></div><div class="line"><span class="lbl">Agents see</span><span>${marked(e, true, skips[x.secretId])}</span></div>`).join('')}
    ${owner ? '<p class="muted">Click a red word to keep it as it is.</p>' : ''}
    <div class="readers">Read by ${tags(x.readers)}</div>
    ${why}
    ${x.keepFor?.length ? `<p class="muted">Exact words kept in a note for ${esc(x.keepFor.join(', '))}</p>` : ''}
    <div class="row">${actions}</div>
  </div>`;
}

function panel() {
  if (!data) return '<p class="muted">Checking this page…</p>';
  if (data.hidden) return '<p class="muted">Blurr can only check pages you can open.</p>';
  const s = data.suggestions || [];
  const done = (data.blurred || []).map((b) => {
    const mode = modes[b.id] || 'after';
    const ex = exact[b.id];
    const lines = mode === 'after' ? (b.after || []).map((a, k) => diffMark(a, ex?.exact?.[k] || a, 'ok'))
      : !ex ? ['<span class="muted">Opening the restricted note…</span>']
      : ex.denied ? ['<span class="muted">You are not on the restricted note, so you cannot see the exact words.</span>']
      : (ex.exact || []).map((x, k) => diffMark(x, b.after?.[k] || x, 'mark'));
    return `<div class="done">
      <div class="donehead">✓ Blurred for AI agents${b.keptFor.length ? ` · exact words with ${esc(b.keptFor.join(', '))}` : ''}${data.isPageOwner ? ` · <a href="#" data-act="undo" data-id="${esc(b.id)}">Undo</a>` : ''}</div>
      <div class="toggle"><button class="${mode === 'after' ? 'on' : ''}" data-act="mode" data-mode="after" data-id="${esc(b.id)}">What agents see</button><button class="${mode === 'before' ? 'on' : ''}" data-act="mode" data-mode="before" data-id="${esc(b.id)}">Exact words</button></div>
      ${lines.map((l) => `<div class="dline">${l}</div>`).join('') || '<p class="muted">No sentences recorded for this blur.</p>'}
      ${data.isPageOwner ? grantBox(b) : ''}
    </div>`;
  }).join('');
  if (!s.length) return `${done}<p class="clear">✓ Nothing here for AI agents to piece together</p><p class="muted">Blurr checks every edit.</p>`;
  return `<h1>${s.length === 1 ? '1 phrase' : `${s.length} phrases`} to blur</h1>${s.map(suggestion).join('')}${done}`;
}

function grantBox(b) {
  if (grantOpen !== b.id) return `<a href="#" class="grantlink" data-act="grant-open" data-id="${esc(b.id)}">Give someone the exact words</a>`;
  const people = (found || []).map((u) => `<button class="pick" data-act="grant" data-id="${esc(b.id)}" data-acc="${esc(u.accountId)}" data-name="${esc(u.name)}">+ ${esc(u.name)}</button>`).join('');
  const agents = (data.grantable || []).map((a) => `<button class="pick ${a.external ? 'ext' : ''}" data-act="grant" data-agent="1" data-id="${esc(b.id)}" data-acc="${esc(a.accountId)}" data-name="${esc(a.name)}">+ ${esc(a.name)}${a.external ? ' · customers' : ''}</button>`).join('');
  return `<div class="grant">
    <div class="glabel">A person</div>
    <div class="grow"><input id="who" placeholder="Name" value="${esc(query)}"><button data-act="find" ${busy ? 'disabled' : ''}>${busy === 'find' ? 'Finding…' : 'Find'}</button></div>
    ${people ? `<div class="picks">${people}</div>` : found && !found.length ? '<p class="muted">No one found.</p>' : ''}
    <div class="glabel">An agent</div>
    ${agents ? `<div class="picks">${agents}</div><p class="muted">An agent that talks to customers could repeat the exact words. Blurr checks again after you add one.</p>` : '<p class="muted">Agents need their own Atlassian account to be given access.</p>'}
  </div>`;
}

// ---------- "Blur this" ----------
function selection() {
  const text = String(ctx.extension.selectedText || '').trim();
  if (!text) return '<p class="muted">Select a few words on the page first.</p>';
  if (data?.done) return `<p class="clear">✓ Done. AI agents now read “${esc(data.done)}”.</p><p class="muted">The exact words are in a restricted note under the page.</p>`;
  if (data?.needOwner) return '<p>Only the page owner can blur words on this page.</p><p class="muted">Leave them a comment, or ask a Blurr admin.</p>';
  if (!data?.standIn) return `<div class="line"><span class="lbl">Now</span><span><mark>${esc(text)}</mark></span></div><p class="muted">Finding a natural wording…</p>`;
  const sent = data.sentence && data.sentence.includes(text) ? data.sentence : text;
  const at = sent.indexOf(text);
  const pre = esc(sent.slice(0, at));
  const post = esc(sent.slice(at + text.length));
  return `<div class="line"><span class="lbl">Now</span><span>${pre}<mark>${esc(text)}</mark>${post}</span></div>
    <div class="line"><span class="lbl">Agents see</span><span>${pre}<b class="ok" id="preview">${esc(data.standIn)}</b>${post}</span></div>
    <label class="muted" for="standin">Wording agents see</label>
    <input id="standin" value="${esc(data.standIn)}" maxlength="60">
    <p class="muted">The exact words go in a note only you and the page's editors can open.</p>
    <div class="row"><button class="primary" data-act="blur-sel" ${busy ? 'disabled' : ''}>${busy ? 'Blurring…' : 'Blur it'}</button><button data-act="close">Cancel</button></div>`;
}

function draw() {
  if (!ctx) return;
  const body = ctx.extension.type === 'confluence:contextMenu' ? selection() : panel();
  root.innerHTML = `${body}${note ? `<p class="err">${esc(note)}</p>` : ''}`;
}

root.addEventListener('input', (ev) => {
  if (ev.target.id !== 'standin') return;
  data.standIn = ev.target.value;
  const p = root.querySelector('#preview');
  if (p) p.textContent = ev.target.value;
});
root.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  ev.preventDefault();
  const act = el.dataset.act;
  const pageId = ctx.extension.content.id;
  const x = data?.suggestions?.[Number(el.dataset.i)];
  if (act === 'close') return view.close();
  if (act === 'skip') {
    const sx = el.closest('.sugg') ? data.suggestions[[...root.querySelectorAll('.sugg')].indexOf(el.closest('.sugg'))] : null;
    if (!sx || !data.isPageOwner) return;
    const cur = skips[sx.secretId] || [];
    skips[sx.secretId] = cur.includes(el.dataset.text) ? cur.filter((t) => t !== el.dataset.text) : [...cur, el.dataset.text];
    return draw();
  }
  if (act === 'grant-open') { grantOpen = grantOpen === el.dataset.id ? null : el.dataset.id; found = null; return draw(); }
  if (act === 'find') {
    query = (root.querySelector('#who')?.value || '').trim();
    const r = await call('findPeople', { query }, 'find');
    found = r.people || [];
    return draw();
  }
  if (act === 'grant') {
    const who = { accountId: el.dataset.acc, name: el.dataset.name, agent: !!el.dataset.agent };
    const r = await call('grantExact', { pageId, id: el.dataset.id, who }, 'grant');
    if (r.needOwner) note = 'Only the page owner can give access.';
    found = null;
    grantOpen = null;
    data = await invoke('pageView', { pageId }).catch(() => data);
    delete exact[el.dataset.id];
    return draw();
  }
  if (act === 'mode') {
    const id = el.dataset.id;
    modes[id] = el.dataset.mode;
    draw();
    if (!exact[id]) {
      exact[id] = await invoke('exactWords', { pageId, id }).catch(() => ({ denied: true }));
      if (exact[id]?.error) exact[id] = { denied: true };
      draw();
    }
    return;
  }
  if (act === 'accept') {
    const r = await call('acceptOnPage', { pageId, secretId: x.secretId, skip: skips[x.secretId] || [] }, 'accept');
    if (r.needOwner) note = 'Only the page owner can accept.';
    else if (!r.error) return reload();
  }
  if (act === 'fine') await call('fineOnPage', { pageId, secretId: x.secretId }, 'fine');
  if (act === 'ask') { await call('askOnPage', { pageId, secretId: x.secretId }, 'ask'); if (!note) x.waiting = true; }
  if (act === 'undo') { const r = await call('undoOnPage', { pageId, id: el.dataset.id }, 'undo'); if (!r.error && !r.needOwner) return reload(); }
  if (act === 'blur-sel') {
    const chosen = (root.querySelector('#standin')?.value || data?.standIn || '').trim();
    const r = await call('blurSelection', { pageId, text: ctx.extension.selectedText, standIn: chosen }, 'sel');
    data = { ...(data || {}), needOwner: !!r.needOwner, done: r.standIn || null };
    draw();
    return;
  }
  if (ctx.extension.type !== 'confluence:contextMenu' && act !== 'ask') data = await invoke('pageView', { pageId }).catch(() => data);
  draw();
});

(async () => {
  draw();
  if (ctx.extension.type === 'confluence:contextMenu') {
    const r = await invoke('suggestStandIn', { pageId: ctx.extension.content.id, text: ctx.extension.selectedText }).catch(() => null);
    data = { standIn: r?.standIn || standInFor(String(ctx.extension.selectedText || '').trim()), sentence: r?.sentence || '' };
  } else {
    data = await invoke('pageView', { pageId: ctx.extension.content.id }).catch((e) => ({ error: String(e) }));
    if (data?.error) { note = data.error; data = { suggestions: [], blurred: [] }; }
  }
  draw();
})();
}
