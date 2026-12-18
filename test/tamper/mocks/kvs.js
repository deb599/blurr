import { F } from './state.js';
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
export const kvs = {
  get: async (k) => clone(F.kv.get(k)),
  set: async (k, v) => { F.kv.set(k, clone(v)); },
  delete: async (k) => { F.kv.delete(k); },
  getSecret: async (k) => clone(F.secret.get(k)),
  setSecret: async (k, v) => { F.secret.set(k, clone(v)); },
  deleteSecret: async (k) => { F.secret.delete(k); },
};
