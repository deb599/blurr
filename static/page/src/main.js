import { view } from '@forge/bridge';
import { createPanel } from './page.js';

view.getContext().then((ctx) => createPanel(document.getElementById('page'), ctx));
