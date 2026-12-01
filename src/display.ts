// Display settings: the app's colour theme and how PDF pages are coloured
// (normal, inverted white-on-black, dark grey, warm paper). Both are remembered
// on this computer and applied as data attributes on <html>; the CSS does the rest.

export type Theme = 'system' | 'light' | 'dark' | 'warm' | 'contrast';
export type Paper = 'normal' | 'invert' | 'dim' | 'sepia';

const THEMES: [Theme, string][] = [
  ['system', 'Match Windows (light / dark)'],
  ['light', 'Light'],
  ['dark', 'Dark'],
  ['warm', 'Warm (easy on the eyes)'],
  ['contrast', 'High contrast'],
];

const PAPERS: [Paper, string][] = [
  ['normal', 'Normal'],
  ['invert', 'Inverted: white lines on black (Ctrl+I)'],
  ['dim', 'Dark grey: softer inverted'],
  ['sepia', 'Warm paper'],
];

const get = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const put = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* not saved; still applies for this session */
  }
};

export let theme: Theme = (THEMES.find(([t]) => t === get('qfp.theme'))?.[0] ?? 'system') as Theme;
export let paper: Paper = (PAPERS.find(([p]) => p === get('qfp.paper'))?.[0] ?? 'normal') as Paper;

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function apply() {
  const root = document.documentElement;
  root.dataset.theme = theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : theme;
  root.dataset.paper = paper;
  renderMenu();
}

export function setTheme(t: Theme) {
  theme = t;
  put('qfp.theme', t);
  apply();
}

export function setPaper(p: Paper) {
  paper = p;
  put('qfp.paper', p);
  apply();
}

function option(label: string, on: boolean, pick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = on ? 'opt on' : 'opt';
  b.setAttribute('role', 'menuitemradio');
  b.setAttribute('aria-checked', String(on));
  b.textContent = label;
  b.onclick = (e) => {
    e.stopPropagation();
    pick();
  };
  return b;
}

function renderMenu() {
  const themes = document.getElementById('theme-opts');
  const papers = document.getElementById('paper-opts');
  if (!themes || !papers) return;
  themes.replaceChildren(...THEMES.map(([t, label]) => option(label, t === theme, () => setTheme(t))));
  papers.replaceChildren(...PAPERS.map(([p, label]) => option(label, p === paper, () => setPaper(p))));
  document.getElementById('btn-display')?.classList.toggle('on', paper !== 'normal');
}

export function initDisplay() {
  darkQuery.addEventListener('change', () => theme === 'system' && apply());
  apply();
  const btn = document.getElementById('btn-display')!;
  const menu = document.getElementById('display-menu')!;
  btn.onclick = (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
  };
  menu.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => (menu.hidden = true));
  document.addEventListener('keydown', (e) => e.key === 'Escape' && (menu.hidden = true));
}
