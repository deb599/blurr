import { F } from './state.js';
export class Queue { constructor(o) { this.key = o.key; } async push(ev) { F.queue.push(ev); } }
