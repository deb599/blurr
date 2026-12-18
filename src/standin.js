// The vague phrase that replaces giveaway words. No Node-only imports, so the page UI can use it too.

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december';
const DATE_RE = new RegExp(`\\b(\\d{1,2}(st|nd|rd|th)?\\s+(${MONTHS})|(${MONTHS})\\s+\\d{1,2}(st|nd|rd|th)?|q[1-4]|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\\d{4}-\\d{2}-\\d{2}|(${MONTHS}))\\b`, 'i');

// What kind of words they are, so the stand-in reads naturally.
export function blurKind(text) {
  const t = String(text).toLowerCase();
  if (DATE_RE.test(t) || /\b(today|tomorrow|yesterday|next (week|month)|this month|last month|next (quarter|year)|in (a|an|a few|\w+) (days?|weeks?|months?)|(end|start) of (the )?(week|month|quarter|year)|tonight)\b/.test(t)) return 'date';
  if (/[$€£¥]|\b\d+(\.\d+)?\s?(m|k|bn|million|billion)\b/.test(t)) return 'money';
  if (/%|\bper ?cent\b|\bpc\b/.test(t)) return 'amount';
  if (/\d/.test(t)) return 'number';
  if (/\b(go(es|ing)? (up|down)|went (up|down)|rises?|rising|rose|increases?|increasing|increased|hikes?|cuts?|cutting|drops?|dropping|dropped|raises?|raised|reduc\w+|decreas\w+|higher|lower|cheaper|dearer)\b/.test(t)) return 'change';
  return 'words';
}
export const STAND_IN = { date: 'the set date', money: 'the agreed amount', amount: 'the set amount', number: 'the set number', change: 'change', words: 'the details' };
// The vague phrase that replaces the giveaway words: "going up" reads "changing", "price rise" reads "price change".
export function standInFor(text) {
  const kind = blurKind(text);
  if (kind === 'words') return wordsStandIn(String(text).trim());
  if (kind !== 'change') return STAND_IN[kind];
  return String(text).replace(/\b(going|go|goes|went) (up|down)\b/i, (m, v) => ({ going: 'changing', go: 'change', goes: 'changes', went: 'changed' }[v.toLowerCase()])).replace(/\b(rises|increases|hikes|cuts|drops|raises|reduces|decreases)\b/i, 'changes').replace(/\b(rose|increased|dropped|raised|reduced|decreased)\b/i, 'changed').replace(/\b(rising|increasing|cutting|dropping|reducing|decreasing)\b/i, 'changing').replace(/\b(rise|increase|hike|cut|drop|raise|reduction|decrease)\b/i, 'change').replace(/\b(higher|lower|cheaper|dearer)\b/i, 'different');
}


// Last resort when the AI wording is unavailable: a generic phrase of the same shape.
const ROLES = /\b(lawyers?|solicitors?|attorneys?|advisers?|advisors?|bankers?|auditors?|consultants?|investors?|buyers?|regulators?)\b/i;
function wordsStandIn(t) {
  if (/^(buying|acquiring|buy|acquire|merging with)$/i.test(t)) return 'working with';
  if (/\b(before|until)\b.*\b(goes live|launch\w*|changes?|starts?)\b/i.test(t)) return 'soon';
  if (ROLES.test(t)) return /s\b/i.test(t.match(ROLES)[0]) ? 'Advisers' : 'An adviser';
  if (/^(deal|acquisition|merger|buyout|takeover|purchase)$/i.test(t)) return 'agreement';
  if (/\b(deal|acquisition|merger|buyout|takeover|purchase)\b/i.test(t)) return 'the project';
  if (/\b(layoffs?|redundanc(y|ies)|job cuts?|restructur\w*)\b/i.test(t)) return 'the changes';
  if (/\b(flights?|trip|travel|visit)\b/i.test(t)) return 'travel';
  if (/\b(launch|release|product)\b/i.test(t)) return 'the release';
  if (/\b(tokyo|japan|osaka|london|singapore|sydney|berlin|paris|new york|india|china|europe)\b/i.test(t)) return 'another city';
  if (/^[A-Z][\w-]*(\s+[A-Z][\w-]*)*$/.test(t)) return 'another company';
  return 'the details';
}
