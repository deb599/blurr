import { F } from './state.js';
export const route = (strs, ...vals) => strs.reduce((a, s, i) => a + s + (i < vals.length ? encodeURIComponent(String(vals[i])) : ''), '');
const C = () => F.conf || (F.conf = { spaces: [], pages: new Map(), next: 1000 });
const resp = (status, body) => ({ ok: status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
const canRead = (pg, who) => !pg.readers || !pg.readers.length || (who && pg.readers.includes(who));
const appShutOut = (pg) => F.appLockedOut && pg.readers && pg.readers.length && !pg.readers.includes('app-blurr');
function pageOut(pg, withBody) { return { id: pg.id, title: pg.title, spaceId: pg.spaceId, parentId: pg.parentId, ownerId: pg.ownerId, authorId: pg.ownerId, status: 'current', version: { number: pg.version }, _links: { webui: `/pages/${pg.id}` }, ...(withBody ? { body: { storage: { value: pg.body } } } : {}) }; }
async function handle(asUser, path, opts) {
  const c = C(); const u = new URL(path, 'https://x.atlassian.net'); const p = u.pathname; const q = u.searchParams; const m = (opts.method || 'GET').toUpperCase();
  const body = opts.body ? JSON.parse(opts.body) : null; const who = asUser ? F.user : null; let r;
  F.calls = (F.calls || []); F.calls.push({ who: asUser ? F.user : 'app', m, p });
  if (p === '/wiki/api/v2/spaces' ) { const s = c.spaces.find((x) => x.key === q.get('keys')); return resp(200, { results: s ? [s] : [] }); }
  if ((r = p.match(/^\/wiki\/api\/v2\/spaces\/(\d+)$/))) return resp(200, c.spaces.find((s) => s.id === r[1]));
  if ((r = p.match(/^\/wiki\/api\/v2\/spaces\/(\d+)\/pages$/))) return resp(200, { results: [...c.pages.values()].filter((pg) => pg.spaceId === r[1] && (!asUser || canRead(pg, who))).map((pg) => pageOut(pg, q.get('body-format'))), _links: {} });
  if (p === '/wiki/rest/api/space' && m === 'POST') { const s = { id: String(c.next++), key: body.key, name: body.name }; c.spaces.push(s); return resp(200, s); }
  if (p === '/wiki/rest/api/content' && m === 'POST') {
    if (true) return resp(400, { message: 'restrictions not allowed' });
    const users = body.restrictions?.read?.restrictions?.user || [];
    const pg = { id: String(c.next++), title: body.title, spaceId: c.spaces.find((x) => x.key === body.space.key)?.id, parentId: body.ancestors?.[0]?.id || null, ownerId: F.user, body: body.body.storage.value, firstBody: body.body.storage.value, version: 1, history: [body.body.storage.value], readers: F.v1IgnoresRestrictions ? null : users.map((u) => u.accountId), bornLocked: !F.v1IgnoresRestrictions && users.length > 0 };
    c.pages.set(pg.id, pg); return resp(200, { id: pg.id });
  }
  if (p === '/wiki/api/v2/pages' && m === 'POST') {
    if ([...c.pages.values()].some((pg) => pg.spaceId === body.spaceId && pg.title === body.title)) return resp(409, { message: 'A page with this title already exists' });
    const pg = { id: String(c.next++), title: body.title, spaceId: body.spaceId, parentId: body.parentId || null, ownerId: F.user, body: body.body.value, firstBody: body.body.value, version: 1, history: [body.body.value], readers: null };
    c.pages.set(pg.id, pg); return resp(200, pageOut(pg));
  }
  if (p === '/wiki/api/v2/pages' && m === 'GET') { const pg = [...c.pages.values()].find((x) => x.spaceId === q.get('space-id') && x.title === q.get('title')); return resp(200, { results: pg ? [pageOut(pg)] : [] }); }
  if ((r = p.match(/^\/wiki\/api\/v2\/pages\/(\d+)$/)) || (r = p.match(/^\/wiki\/api\/v2\/pages\/(\d+)\?/))) {
    const pg = c.pages.get(r[1]); if (!pg) return resp(404, { message: 'not found' });
    if ((asUser && !canRead(pg, who)) || (!asUser && appShutOut(pg))) return resp(404, { message: 'not found' });
    if (m === 'GET' && q.get('version')) { const v = Number(q.get('version')); if (!pg.history[v - 1]) return resp(404, { message: 'no version' }); return resp(200, { ...pageOut(pg), version: { number: v }, body: { storage: { value: pg.history[v - 1] } } }); }
    if (m === 'GET') return resp(200, pageOut(pg, q.get('body-format')));
    if (m === 'DELETE') { c.pages.delete(pg.id); return resp(204); }
    if (m === 'PUT' && (F.noEdit || []).includes(pg.id)) return resp(404, { message: 'Not Found' });
    // like Confluence: a page with a read lock and no named editors can't be edited by anyone
    if (m === 'PUT' && F.strictEdit && pg.readers && pg.readers.length && !(pg.editors || []).includes(asUser ? F.user : 'app-blurr')) return resp(404, { message: 'Not Found' }); if (m === 'PUT') { if (body.version.number !== pg.version + 1) return resp(409, { message: 'Version must be incremented' }); if (body.parentId) pg.parentId = String(body.parentId); if (body.title && body.title !== pg.title) { if ([...c.pages.values()].some((x) => x !== pg && x.spaceId === pg.spaceId && x.title === body.title)) return resp(400, { message: 'A page with this title already exists' }); pg.title = body.title; } pg.version++; pg.body = body.body.value; pg.history.push(pg.body); pg.lastBy = asUser ? who : 'app'; F.edits = (F.edits || 0) + 1; return resp(200, pageOut(pg)); }
  }
  if ((r = p.match(/^\/wiki\/rest\/api\/content\/(\d+)\/restriction\/byOperation\/read$/)) && !asUser && appShutOut(c.pages.get(r[1]))) return resp(404, { message: 'not found' });
  if ((r = p.match(/^\/wiki\/rest\/api\/content\/(\d+)\/restriction\/byOperation\/read$/))) { const pg = c.pages.get(r[1]); return resp(200, { restrictions: { user: { results: (pg?.readers || []).map((a) => ({ accountId: a, displayName: (F.names || {})[a] || a })) }, group: { results: [] } } }); }
  if ((r = p.match(/^\/wiki\/rest\/api\/content\/(\d+)\/restriction$/)) && m === 'PUT') { const pg = c.pages.get(r[1]); if (F.bulkFails) return resp(403, {}); const ud = (body || []).find((o) => o.operation === 'update'); if (ud) pg.editors = (ud.restrictions?.user || []).map((u) => u.accountId); const rd = (body || []).find((o) => o.operation === 'read'); pg.readers = (rd?.restrictions?.user || []).map((u) => u.accountId); return resp(200, {}); }
  if ((r = p.match(/^\/wiki\/rest\/api\/content\/(\d+)\/restriction\/byOperation\/read\/user$/)) && m === 'PUT' && F.rejectReader && q.get('accountId') === F.rejectReader) return resp(400, { message: 'cannot add this user' });
  if ((r = p.match(/^\/wiki\/rest\/api\/content\/(\d+)\/restriction\/byOperation\/read\/user$/))) { const pg = c.pages.get(r[1]); const a = q.get('accountId'); if (m === 'PUT' && F.appLockedOut && a === 'app-blurr') return resp(400, { message: 'cannot add app' }); if (m === 'PUT' && F.restrictFails) return resp(403, { message: 'Cannot restrict' }); if (m === 'PUT') { pg.readers = [...new Set([...(pg.readers || []), a])]; } else pg.readers = (pg.readers || []).filter((x) => x !== a); return resp(200, {}); }
  if ((r = p.match(/^\/wiki\/rest\/api\/content\/(\d+)\/restriction\/byOperation\/update\/user$/)) && m === 'PUT') { const pg = c.pages.get(r[1]); if (!pg) return resp(404, {}); pg.editors = [...new Set([...(pg.editors || []), q.get('accountId')])]; return resp(200, {}); }
  if ((r = p.match(/^\/wiki\/rest\/api\/content\/(\d+)\/permission\/check$/))) { const pg = c.pages.get(r[1]); return resp(200, { hasPermission: canRead(pg, body.subject.identifier) }); }
  if ((r = p.match(/^\/wiki\/rest\/api\/content\/(\d+)\/version\/(\d+)$/)) && m === 'DELETE') { const pg = c.pages.get(r[1]); const v = Number(r[2]); if (F.versionDeleteFails || v >= pg.version) return resp(403, { message: 'not allowed' }); pg.history.splice(v - 1, 1); pg.version--; return resp(204); }
  if ((r = p.match(/^\/wiki\/rest\/api\/content\/(\d+)\/version$/))) { const pg = c.pages.get(r[1]); const v = body.params.versionNumber; pg.body = pg.history[v - 1]; pg.version++; pg.history.push(pg.body); return resp(200, {}); }
  if (p === '/wiki/rest/api/user/current') return resp(200, { accountId: asUser ? F.user : 'app-blurr', operations: asUser && (F.appAdmins || []).includes(F.user) ? [{ operation: 'administer', targetType: 'application' }] : [] });
  if (p === '/wiki/rest/api/user') { const id = q.get('accountId'); return resp(200, { accountId: id, displayName: (F.names || {})[id] || id, accountType: (F.appAccounts || []).includes(id) ? 'app' : 'atlassian' }); }
  if (p.startsWith('/wiki/rest/api/user/memberof')) return resp(200, { results: q.get('accountId') === 'acc-owner' ? [{ name: 'site-admins' }] : ((F.groupsFor || {})[q.get('accountId')] || []).map((name) => ({ name })) });
  if (p.startsWith('/wiki/rest/api/search/user')) return resp(200, { results: [] });
  if (p === '/wiki/api/v2/footer-comments') return resp(200, { id: '1' });
  return resp(404, { message: `fake: no route ${m} ${p}` });
}
const caller = (asUser) => ({ requestConfluence: (path, opts = {}) => handle(asUser, path, opts), requestTeamworkGraph: async (query, vars, name) => {
  // a tiny fake Teamwork Graph: F.graph = { owners: [{accountId, name}], contributors: [...] }
  if (!F.graph) throw new Error('graph not in fake');
  const pick = /pageOwners/.test(name) ? 'owners' : /pageContributors/.test(name) ? 'contributors' : null;
  const field = /pageOwners/.test(name) ? 'confluencePageOwners' : /pageContributors/.test(name) ? 'confluencePageContributors' : /pageLinks/.test(name) ? 'confluencePageLinkedConfluencePages' : 'atlassianTeamsBySpace';
  const nodes = pick ? F.graph[pick] || [] : [];
  return { status: 200, json: async () => ({ data: { [field]: { edges: nodes.map((n) => ({ node: n })) } } }) };
} });
export default { asApp: () => caller(false), asUser: () => caller(true) };
