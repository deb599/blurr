import { F } from './state.js';
export async function list() { return { models: [{ model: 'fake', status: 'active', class: 'sonnet' }] }; }
const rule = (t) => (/\d{1,2}\s+[A-Z][a-z]+|\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/.test(t) ? 'the set date' : /%/.test(t) ? 'a set amount' : /\$/.test(t) ? 'an agreed amount' : 'the change');
export async function chat({ messages }) {
  const sys = messages[0].content, user = messages[1].content;
  F.llmLog.push({ sys, user });
  let out = '[]';
  if (/JSON list of strings, one per phrase/.test(sys)) {
    const phrases = [...user.matchAll(/^\d+\. (.+)$/gm)].map((m) => m[1]);
    out = JSON.stringify(phrases.map((p) => (F.llm === 'unchanged' ? p : rule(p))));
  } else if (/numbered notes/.test(sys)) out = typeof F.attackReply === 'function' ? F.attackReply(user) : F.attackReply || '[]';
  return { choices: [{ message: { content: out } }] };
}
