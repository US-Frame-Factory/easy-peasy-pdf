import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { api, DocInfo, Hit } from './api';
import { formatRanges, parseRanges } from './ranges';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { emit } from '@tauri-apps/api/event';
import { initUpdates } from './updates';
import { FontName, isKind, Kind, KIND_NAMES, Markups, marksOf, measureText, pendingCount, Tool } from './markup';
import { AREA_FORMATS, AreaFormat, FORMATS, getScale, NumberFormat, parseLength, PRESETS, scaleLabel, setScale } from './measure';
import { DocState, Mode, Viewer } from './viewer';
import type { DocMarks, Markup, TextEditM } from './markup';
import { feedbackConfigured, flushOutbox, OfflineError, sendFeatureRequest } from './feedback';
import { initDisplay, paper, setPaper } from './display';
import { initPrint, openPrint } from './print';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- toasts ----------

function toast(msg: string, err = false, ms = 4000) {
  const t = document.createElement('div');
  t.className = err ? 'toast err' : 'toast';
  t.textContent = msg;
  $('toasts').appendChild(t);
  setTimeout(() => t.remove(), err ? ms * 2 : ms);
}

// ---------- documents & panes ----------
//
// `docs` are the open files; `tabs` are what the tab bar shows. A file can have several
// tabs (Duplicate tab): they share the file's markups, edits, undo history and saves, and
// each has its own view. The window shows one or two panes (split screen); each pane has
// its own viewer and its own view state (zoom, scroll, mode, selection) per tab.

const docs: DocInfo[] = [];

interface Tab {
  key: number;
  info: DocInfo;
  /** Tab group id, if the tab is in a group. */
  group?: string;
}
const tabs: Tab[] = [];
let tabSeq = 0;
const newTab = (info: DocInfo): Tab => ({ key: ++tabSeq, info });
const tabsOf = (info: DocInfo) => tabs.filter((t) => t.info === info);

const marks = new Markups({
  toast: (m, err) => toast(m, err),
  changed: (info) => {
    broadcastMarks(info);
    renderTabs();
    updateToolbar();
  },
  toolChanged: () => {
    updateToolbar();
    renderProps();
  },
  needScale: (info, page) => askScale(info, page, 'Set the drawing scale before measuring.'),
  calibrated: (info, page, len) => askCalibration(info, page, len),
  selectionChanged: () => {
    updateToolbar();
    renderProps();
  },
});

class Pane {
  el: HTMLDivElement;
  head: HTMLDivElement;
  scroller: HTMLDivElement;
  viewer: Viewer;
  /** View state per tab (by tab key). */
  views = new Map<number, DocState>();
  current: DocState | null = null;
  tab: Tab | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'pane';
    this.head = document.createElement('div');
    this.head.className = 'pane-head';
    this.scroller = document.createElement('div');
    this.scroller.className = 'viewer';
    this.scroller.tabIndex = 0;
    const content = document.createElement('div');
    content.className = 'content';
    this.scroller.appendChild(content);
    this.el.append(this.head, this.scroller);
    this.el.addEventListener('pointerdown', () => setFocused(this), true);
    this.el.addEventListener('focusin', () => setFocused(this));
    const pane = this;
    this.viewer = new Viewer(this.scroller, content, {
      onPageChange() {
        pane.renderHead();
        if (pane === focused) updatePageBox();
      },
      onZoomChange: () => pane === focused && updateToolbar(),
      onSelectionChange: () => pane === focused && updateToolbar(),
      onOpenPage(page) {
        pane.viewer.setMode('scroll');
        pane.viewer.scrollToPage(page);
        updateToolbar();
      },
      onPageBuilt: (page, el) => marks.decorate(pane.viewer, page, el),
    });
    marks.attach(this.viewer, this.scroller);
  }

  stateFor(tab: Tab, like?: DocState | null): DocState {
    const info = tab.info;
    let s = this.views.get(tab.key);
    if (!s) {
      s = {
        info,
        mode: like?.mode ?? 'scroll',
        zoom: like?.zoom ?? 1,
        fit: like?.fit ?? true,
        thumb: like?.thumb ?? 220,
        scrollTop: like?.scrollTop ?? 0,
        scrollLeft: like?.scrollLeft ?? 0,
        selected: new Set(),
        anchor: null,
      };
      this.views.set(tab.key, s);
    }
    s.info = info;
    return s;
  }

  show(tab: Tab | null, like?: DocState | null) {
    const s = tab ? this.stateFor(tab, like) : null;
    // Showing nothing always clears the viewer (the last file may just have closed).
    if (this.current === s && s) return;
    this.tab = tab;
    this.current = s;
    this.viewer.show(s);
    this.renderHead();
  }

  renderHead() {
    const s = this.current;
    this.head.textContent = '';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = s && this.tab ? tabTitle(this.tab) : 'No file — click a tab to show it here';
    this.head.appendChild(name);
    if (s) {
      const p = this.viewer.currentPage();
      const lbl = s.info.labels?.[p];
      const pg = document.createElement('span');
      pg.className = 'muted';
      pg.textContent = `${lbl ? `${lbl} · ` : ''}p. ${p + 1} / ${s.info.pages.length}`;
      this.head.appendChild(pg);
    }
  }

  forget(tab: Tab) {
    this.views.delete(tab.key);
    if (!tabs.some((t) => t.info === tab.info)) this.viewer.forget(tab.info.id);
  }

  destroy() {
    marks.detach(this.viewer);
    this.viewer.destroy();
    this.el.remove();
  }
}

const panesEl = $('panes');
let panes: Pane[] = [];
let focused: Pane;
let splitDir: 'v' | 'h' = 'v'; // v = side by side, h = top / bottom

function addPane(): Pane {
  const p = new Pane();
  panes.push(p);
  if (panes.length > 1) {
    const div = document.createElement('div');
    div.className = 'divider';
    setupDivider(div);
    panesEl.append(div);
  }
  panesEl.append(p.el);
  return p;
}

focused = addPane();
const active = () => focused.current;
const viewer = () => focused.viewer;

function setFocused(p: Pane) {
  if (focused === p) return;
  focused = p;
  for (const q of panes) q.el.classList.toggle('focused', q === p);
  renderTabs();
  updateToolbar();
  if (searchOpen()) runSearch(true);
}

function setSplit(mode: 'off' | 'v' | 'h') {
  if (mode === 'off') {
    for (const p of panes.slice()) if (p !== focused) p.destroy();
    panes = [focused];
    panesEl.querySelectorAll('.divider').forEach((d) => d.remove());
    focused.el.style.flex = '';
  } else {
    splitDir = mode;
    if (panes.length === 1) {
      const first = focused;
      const second = addPane();
      // Start the new pane on the same file and page, like Bluebeam.
      second.show(first.tab, first.current);
      if (first.current) {
        const page = first.viewer.currentPage();
        requestAnimationFrame(() => second.viewer.scrollToPage(page));
      }
      setFocused(second);
    }
  }
  panesEl.className = panes.length > 1 ? `split-${splitDir}` : '';
  for (const p of panes) {
    p.el.classList.toggle('focused', p === focused);
    p.renderHead();
  }
  renderTabs();
  updateToolbar();
}

function toggleSplit() {
  setSplit(panes.length > 1 ? 'off' : splitDir);
}

function setupDivider(div: HTMLDivElement) {
  div.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    div.setPointerCapture(e.pointerId);
    const rect = panesEl.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const f =
        splitDir === 'v' ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height;
      const k = Math.min(0.85, Math.max(0.15, f));
      panes[0].el.style.flex = `${k} 1 0`;
      panes[1].el.style.flex = `${1 - k} 1 0`;
    };
    const up = () => {
      div.removeEventListener('pointermove', move);
      div.removeEventListener('pointerup', up);
    };
    div.addEventListener('pointermove', move);
    div.addEventListener('pointerup', up);
  });
  div.addEventListener('dblclick', () => panes.forEach((p) => (p.el.style.flex = '')));
}

// ---------- toolbar ----------

const pageInput = $<HTMLInputElement>('page-input');

function updatePageBox() {
  const d = active();
  const page = viewer().currentPage();
  if (document.activeElement !== pageInput) pageInput.value = d ? String(page + 1) : '';
  const lbl = d?.info.labels?.[page];
  $('sheet-label').textContent = lbl ?? '';
  $('sheet-label').title = lbl ? `Sheet ${lbl}` : '';
  const sc = d ? getScale(d.info.path, page) : null;
  $('btn-scale').textContent = `Scale: ${sc ? scaleLabel(sc).replace(' (calibrated)', '*') : 'not set'}`;
  $('btn-scale').hidden = !d;
  $('btn-scale').title = sc ? `Page scale: ${scaleLabel(sc)} (click to change)` : 'Set the page scale (click)';
}

function updateToolbar() {
  const d = active();
  document.body.classList.toggle('has-docs', docs.length > 0);
  for (const b of $('view-modes').querySelectorAll<HTMLButtonElement>('button')) {
    b.classList.toggle('on', d?.mode === b.dataset.mode);
    b.disabled = !d;
  }
  const split = panes.length > 1 ? splitDir : 'off';
  for (const b of $('split-modes').querySelectorAll<HTMLButtonElement>('button')) {
    b.classList.toggle('on', b.dataset.split === split);
    b.disabled = !docs.length;
  }
  $('zoom-label').textContent = !d ? '' : d.mode === 'grid' ? `${Math.round(d.thumb)}px` : `${Math.round(d.zoom * 100)}%`;
  $('page-count').textContent = d ? `/ ${d.info.pages.length}` : '/ 0';
  const n = d?.selected.size ?? 0;
  $('extract-n').textContent = String(n);
  $('extract-n').hidden = n === 0;
  $('btn-extract').title = n > 0 ? `Extract the ${n} selected sheet${n === 1 ? '' : 's'} to a new PDF (Ctrl+E)` : 'Extract sheets to a new PDF (Ctrl+E)';
  for (const id of ['btn-zoom-out', 'btn-zoom-in', 'btn-fit', 'btn-extract']) $<HTMLButtonElement>(id).disabled = !d;
  for (const b of $('rail').querySelectorAll<HTMLButtonElement>('button[data-tool]')) {
    b.classList.toggle('on', b.dataset.tool === marks.tool);
    b.disabled = !d;
  }
  document.body.dataset.tool = marks.tool;
  const mk = d ? marksOf(d.info) : null;
  $<HTMLButtonElement>('btn-undo').disabled = !mk?.undo.length;
  $<HTMLButtonElement>('btn-redo').disabled = !mk?.redo.length;
  $<HTMLButtonElement>('btn-save').disabled = !d;
  $('btn-save').textContent = mk?.dirty && pendingCount(mk) ? `Save (${pendingCount(mk)})` : 'Save';
  $<HTMLButtonElement>('btn-scale').disabled = !d;
  for (const id of ['btn-rotate', 'btn-rename', 'btn-search']) $<HTMLButtonElement>(id).disabled = !d;
  pageInput.disabled = !d;
  updatePageBox();
}

// ---------- tabs ----------

function renderTabs() {
  publishPaths();
  const bar = $('tabs');
  bar.textContent = '';
  const cur = focused.tab;
  const elsewhere = new Set(panes.filter((p) => p !== focused && p.tab).map((p) => p.tab!.key));
  let prevGroup: string | undefined;
  for (const tab of tabs) {
    const d = tab.info;
    const g = tab.group ? groupById(tab.group) : undefined;
    if (g && tab.group !== prevGroup) bar.appendChild(groupChip(g));
    prevGroup = tab.group;
    // A collapsed group hides its tabs, except the one being viewed.
    if (g?.collapsed && tab !== cur) continue;
    const t = document.createElement('div');
    t.className = tab === cur ? 'tab on' : elsewhere.has(tab.key) ? 'tab other' : 'tab';
    if (g) {
      t.classList.add('grouped');
      t.style.setProperty('--g', GROUP_COLORS[g.color]);
    }
    const copies = tabsOf(d).length;
    t.title = copies > 1 ? `${d.path}\nOpen in ${copies} tabs: markups and edits show in all of them` : d.path;
    const name = document.createElement('span');
    name.className = 'name';
    const dirty = !!(d.marks?.dirty && pendingCount(d.marks));
    name.textContent = dirty ? `● ${tabTitle(tab)}` : tabTitle(tab);
    if (dirty) t.title += '\nUnsaved markups (Ctrl+S to save)';
    const x = document.createElement('button');
    x.className = 'x';
    x.textContent = '×';
    x.title = 'Close (Ctrl+W)';
    x.onclick = (e) => {
      e.stopPropagation();
      requestCloseTab(tab);
    };
    t.onmousedown = (e) => {
      if (e.button === 1) {
        e.preventDefault();
        requestCloseTab(tab);
      }
    };
    t.onclick = () => {
      if (tabDragged) return;
      activate(tab);
    };
    t.oncontextmenu = (e) => {
      e.preventDefault();
      openTabMenu(tab, e.clientX, e.clientY);
    };
    t.onpointerdown = (e) => e.button === 0 && !(e.target as Element).closest('.x') && startTabDrag(e, t, tab);
    t.append(name, x);
    bar.appendChild(t);
    if (tab === cur) requestAnimationFrame(() => t.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }
}

// Drag a tab sideways to change the order of the open files.
let tabDragged = false;
function startTabDrag(e: PointerEvent, tab: HTMLElement, d: Tab) {
  const bar = $('tabs');
  const x0 = e.clientX;
  let dragging = false;
  let target = -1;
  tabDragged = false;
  const tabEls = () => [...bar.querySelectorAll<HTMLElement>('.tab')];
  let last: PointerEvent = e;
  const move = (ev: PointerEvent) => {
    last = ev;
    if (dragging) ev.preventDefault();
    if (dragging) document.body.classList.toggle('tab-detach', detaching(ev));
    if (!dragging) {
      if (Math.abs(ev.clientX - x0) < 6 && Math.abs(ev.clientY - e.clientY) < 6) return;
      dragging = true;
      tab.setPointerCapture(ev.pointerId);
      tab.classList.add('dragging');
      document.body.classList.add('tab-dragging');
      window.getSelection()?.removeAllRanges();
    }
    tab.style.transform = `translateX(${ev.clientX - x0}px)`;
    // Insertion point: before the first tab whose middle is right of the pointer.
    const list = tabEls();
    target = list.length;
    for (let i = 0; i < list.length; i++) {
      const r = list[i].getBoundingClientRect();
      if (list[i] !== tab && ev.clientX < r.left + r.width / 2) {
        target = i;
        break;
      }
    }
    list.forEach((el, i) => {
      el.classList.toggle('drop-before', el !== tab && i === target);
      el.classList.toggle('drop-after', el !== tab && target === list.length && i === list.length - 1);
    });
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    document.body.classList.remove('tab-dragging');
    document.body.classList.remove('tab-detach');
    if (!dragging) return;
    tabDragged = true;
    setTimeout(() => (tabDragged = false), 0);
    if (detaching(last)) {
      tab.style.transform = '';
      void moveToWindow(d, last.screenX, last.screenY);
      return;
    }
    const from = tabs.indexOf(d);
    let to = target < 0 ? from : target;
    if (to > from) to--;
    if (from >= 0 && to !== from) {
      tabs.splice(from, 1);
      tabs.splice(to, 0, d);
      afterMove(d);
    }
    renderTabs();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

/** Dragged well away from the tab bar (or out of the window): the tab goes to a window. */
function detaching(ev: PointerEvent): boolean {
  const r = $('tabs').getBoundingClientRect();
  const out = ev.clientX < 0 || ev.clientY < 0 || ev.clientX > innerWidth || ev.clientY > innerHeight;
  return out || ev.clientY > r.bottom + 70 || ev.clientY < r.top - 40;
}

/** Moves the active tab left (-1) or right (+1). */
function moveTab(dir: number) {
  const d = focused.tab;
  if (!d) return;
  const i = tabs.indexOf(d);
  const j = Math.max(0, Math.min(tabs.length - 1, i + dir));
  if (i < 0 || i === j) return;
  tabs.splice(i, 1);
  tabs.splice(j, 0, d);
  afterMove(d);
  renderTabs();
}

/** Tab label: the file name, numbered when the file is open in more than one tab. */
function tabTitle(tab: Tab): string {
  const same = tabsOf(tab.info);
  return same.length > 1 ? `${tab.info.name} (${same.indexOf(tab) + 1})` : tab.info.name;
}

/** A tab of this file: the focused pane's, else the first one. */
function tabFor(info: DocInfo): Tab | null {
  if (focused.tab?.info === info) return focused.tab;
  return tabs.find((t) => t.info === info) ?? null;
}

/** Opens another tab of the same file, right after it, at the same page and zoom. */
function duplicateTab(tab: Tab) {
  const copy = newTab(tab.info);
  copy.group = tab.group;
  tabs.splice(tabs.indexOf(tab) + 1, 0, copy);
  const from = panes.find((p) => p.tab === tab);
  const like = from?.current ?? null;
  const page = from ? from.viewer.currentPage() : 0;
  activate(copy, like);
  requestAnimationFrame(() => viewer().scrollToPage(page));
  toast('Opened another tab of this file: markups and edits show in both.', false, 3500);
}

const tabMenu = document.createElement('div');
tabMenu.className = 'menu tab-menu';
tabMenu.hidden = true;
document.body.appendChild(tabMenu);
window.addEventListener('pointerdown', (e) => {
  if (!tabMenu.hidden && !tabMenu.contains(e.target as Node)) tabMenu.hidden = true;
});
window.addEventListener('blur', () => (tabMenu.hidden = true));

function openTabMenu(tab: Tab, x: number, y: number) {
  tabMenu.textContent = '';
  const item = (label: string, run: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => {
      tabMenu.hidden = true;
      run();
    };
    tabMenu.appendChild(b);
  };
  item('Add tab to new group', () => newGroup([tab]));
  for (const g of openGroups()) {
    if (g.id !== tab.group) item(`Add to group “${g.name}”`, () => addToGroup(tab, g));
  }
  if (tab.group) item('Remove from group', () => removeFromGroup(tab));
  menuSep(tabMenu);
  item('Duplicate tab (Ctrl+Shift+D)', () => duplicateTab(tab));
  if (tabs.length > 1) item('Move to new window', () => void moveToWindow(tab, window.screenX + 60, window.screenY + 60, true));
  item('Close tab (Ctrl+W)', () => requestCloseTab(tab));
  const others = tabs.filter((t) => t !== tab);
  if (others.length) item('Close other tabs', () => void closeTabs(others));
  placeMenu(tabMenu, x, y);
}

function menuSep(menu: HTMLElement) {
  const hr = document.createElement('div');
  hr.className = 'menu-sep';
  menu.appendChild(hr);
}

function placeMenu(menu: HTMLElement, x: number, y: number) {
  menu.hidden = false;
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
}

// ---------- tab groups ----------
//
// Like Chrome: a named, coloured group of tabs (e.g. a job's Arch, Structural and Specs).
// Click the group's label to collapse / expand it. Groups are remembered (in
// localStorage, by file path), so "Close group" closes its files and the Groups menu
// opens them all again later, even after a restart.

const GROUP_COLORS = {
  grey: '#5f6368',
  blue: '#1a73e8',
  red: '#d93025',
  yellow: '#e8a400',
  green: '#188038',
  pink: '#d01884',
  purple: '#9334e6',
  cyan: '#007b83',
  orange: '#e8710a',
} as const;
type GroupColor = keyof typeof GROUP_COLORS;

interface Group {
  id: string;
  name: string;
  color: GroupColor;
  collapsed: boolean;
  /** Files of the group, in tab order (kept while the group is closed). */
  paths: string[];
}

const GROUPS_KEY = 'qfp.groups';
let groups: Group[] = [];
try {
  const raw = JSON.parse(localStorage.getItem(GROUPS_KEY) || '[]');
  if (Array.isArray(raw)) {
    groups = raw
      .filter((g) => g && typeof g.id === 'string' && Array.isArray(g.paths))
      .map((g) => ({
        id: g.id,
        name: String(g.name ?? 'Group'),
        color: (g.color in GROUP_COLORS ? g.color : 'blue') as GroupColor,
        collapsed: false,
        paths: g.paths.filter((x: unknown) => typeof x === 'string'),
      }));
  }
} catch {
  /* no saved groups */
}

function saveGroups() {
  try {
    localStorage.setItem(GROUPS_KEY, JSON.stringify(groups.map(({ id, name, color, paths }) => ({ id, name, color, paths }))));
  } catch {
    /* storage unavailable: groups last for this session */
  }
}

const groupById = (id: string) => groups.find((g) => g.id === id);
const groupTabs = (g: Group) => tabs.filter((t) => t.group === g.id);
const openGroups = () => groups.filter((g) => groupTabs(g).length > 0);
/** True while "Close group" closes its tabs (the group keeps its files). */
let closingGroup = false;

/** Records a group's files from its open tabs; a group whose last tab was closed or removed is dropped. */
function syncGroup(g: Group | undefined) {
  if (!g || closingGroup) return;
  const open = groupTabs(g);
  if (open.length) {
    g.paths = [...new Set(open.map((t) => t.info.path))];
  } else {
    groups = groups.filter((x) => x !== g);
  }
  saveGroups();
  renderGroupsMenu();
}

/** Keeps each group's tabs next to each other (in the order the group first appears). */
function normalizeTabs() {
  const out: Tab[] = [];
  const done = new Set<string>();
  for (const t of tabs) {
    if (!t.group) out.push(t);
    else if (!done.has(t.group)) {
      done.add(t.group);
      out.push(...tabs.filter((x) => x.group === t.group));
    }
  }
  tabs.splice(0, tabs.length, ...out);
}

/** After a tab was moved: dropped inside a group it joins it, moved out of its group it leaves. */
function afterMove(t: Tab) {
  const i = tabs.indexOf(t);
  const prev = tabs[i - 1]?.group;
  const next = tabs[i + 1]?.group;
  const old = t.group;
  if (prev && prev === next) t.group = prev;
  else if (t.group && prev !== t.group && next !== t.group) t.group = undefined;
  normalizeTabs();
  if (old !== t.group) {
    syncGroup(old ? groupById(old) : undefined);
    syncGroup(t.group ? groupById(t.group) : undefined);
  }
}

function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 2] : '';
}

/** Puts tabs in a new group (named after their folder, e.g. the job) and lets the user rename it. */
function newGroup(list: Tab[]) {
  if (!list.length) return;
  const used = new Set(groups.map((g) => g.color));
  const color = (Object.keys(GROUP_COLORS) as GroupColor[]).find((c) => c !== 'grey' && !used.has(c)) ?? 'blue';
  let name = folderName(list[0].info.path) || `Group ${groups.length + 1}`;
  if (groups.some((g) => g.name === name)) name = `${name} ${groups.length + 1}`;
  const g: Group = { id: `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, color, collapsed: false, paths: [] };
  groups.push(g);
  const first = tabs.indexOf(list[0]);
  for (const t of list) t.group = g.id;
  // The group sits where its first tab was.
  const rest = tabs.filter((t) => !list.includes(t));
  rest.splice(Math.min(first, rest.length), 0, ...list);
  tabs.splice(0, tabs.length, ...rest);
  normalizeTabs();
  syncGroup(g);
  renderTabs();
  const chip = $('tabs').querySelector<HTMLElement>(`.tab-group[data-g="${g.id}"]`);
  if (chip) {
    const r = chip.getBoundingClientRect();
    openGroupMenu(g, r.left, r.bottom + 4, true);
  }
}

function addToGroup(t: Tab, g: Group) {
  const old = t.group ? groupById(t.group) : undefined;
  t.group = g.id;
  // Move it to the end of the group.
  tabs.splice(tabs.indexOf(t), 1);
  const members = groupTabs(g);
  tabs.splice(members.length ? tabs.indexOf(members[members.length - 1]) + 1 : tabs.length, 0, t);
  g.collapsed = false;
  syncGroup(old);
  syncGroup(g);
  renderTabs();
}

function removeFromGroup(t: Tab) {
  const g = t.group ? groupById(t.group) : undefined;
  if (!g) return;
  // It goes just after the group.
  const members = groupTabs(g);
  tabs.splice(tabs.indexOf(t), 1);
  t.group = undefined;
  const last = members.filter((x) => x !== t).pop();
  tabs.splice(last ? tabs.indexOf(last) + 1 : tabs.length, 0, t);
  syncGroup(g);
  renderTabs();
}

function ungroup(g: Group) {
  for (const t of groupTabs(g)) t.group = undefined;
  groups = groups.filter((x) => x !== g);
  saveGroups();
  renderGroupsMenu();
  renderTabs();
}

function setCollapsed(g: Group, collapsed: boolean) {
  g.collapsed = collapsed;
  const cur = focused.tab;
  if (collapsed && cur?.group === g.id) {
    // Like Chrome: switch to the nearest tab outside the group.
    const i = tabs.indexOf(cur);
    const outside = tabs.filter((t) => t.group !== g.id && !(t.group && groupById(t.group)?.collapsed));
    const pick = outside.sort((a, b) => Math.abs(tabs.indexOf(a) - i) - Math.abs(tabs.indexOf(b) - i))[0];
    if (pick) return activate(pick);
  }
  renderTabs();
}

/** Closes all the group's tabs; the group stays in the Groups menu to open again. */
async function closeGroup(g: Group) {
  const list = groupTabs(g);
  g.paths = [...new Set(list.map((t) => t.info.path))];
  saveGroups();
  closingGroup = true;
  try {
    for (const t of list) if (tabs.includes(t) && !(await requestCloseTab(t))) break;
  } finally {
    closingGroup = false;
  }
  g.collapsed = false;
  renderTabs();
  renderGroupsMenu();
  if (!groupTabs(g).length) toast(`Closed “${g.name}”. Open it again from the Groups menu.`, false, 3500);
}

/** Forgets a group (its open tabs stay open, ungrouped). */
function deleteGroup(g: Group) {
  ungroup(g);
}

/** Opens (or shows) a group's files as its tabs. */
async function openGroup(g: Group) {
  const open = groupTabs(g);
  if (open.length) {
    g.collapsed = false;
    activate(open[0]);
    return;
  }
  const elsewhere = await inOtherWindows(g.paths);
  if (elsewhere.size) toast(`${[...elsewhere.keys()].map(fileName).join(', ')} ${elsewhere.size > 1 ? 'are' : 'is'} open in another window, so ${elsewhere.size > 1 ? 'they stay' : 'it stays'} there.`, true);
  const loaded = await loadDocs(g.paths.filter((p) => !elsewhere.has(p)));
  const list: Tab[] = [];
  for (const d of loaded) {
    if (!d) continue;
    if (!docs.includes(d)) docs.push(d);
    // A file already open in an ungrouped tab moves into the group; one open in another
    // group gets its own tab here (the tabs share its markups).
    const loose = tabs.find((t) => t.info === d && !t.group && !list.includes(t));
    const t = loose ?? newTab(d);
    if (loose) tabs.splice(tabs.indexOf(loose), 1);
    t.group = g.id;
    list.push(t);
  }
  if (!list.length) return toast(`None of the files in “${g.name}” could be opened.`, true);
  g.collapsed = false;
  tabs.push(...list);
  renderTabs();
  updateToolbar();
  activate(list[0]);
  renderGroupsMenu();
}

/** Opens files into a group. */
async function openIntoGroup(g: Group) {
  const sel = await openDialog({ multiple: true, filters: [{ name: 'PDF', extensions: ['pdf', 'PDF'] }] });
  if (!sel) return;
  const loaded = await loadDocs(Array.isArray(sel) ? sel : [sel]);
  let first: Tab | null = null;
  for (const d of loaded) {
    if (!d) continue;
    if (!docs.includes(d)) docs.push(d);
    let t = groupTabs(g).find((x) => x.info === d) ?? null;
    if (!t) {
      const ungrouped = tabs.find((x) => x.info === d && !x.group);
      t = ungrouped ?? newTab(d);
      if (!ungrouped) tabs.push(t);
      addToGroup(t, g);
    }
    first ??= t;
  }
  updateToolbar();
  if (first) activate(first);
}

function groupChip(g: Group): HTMLElement {
  const chip = document.createElement('div');
  chip.className = g.collapsed ? 'tab-group collapsed' : 'tab-group';
  chip.dataset.g = g.id;
  chip.style.setProperty('--g', GROUP_COLORS[g.color]);
  const n = groupTabs(g).length;
  chip.textContent = g.collapsed ? `${g.name} · ${n}` : g.name;
  chip.title = `${g.name}: ${n} tab${n === 1 ? '' : 's'}. Click to ${g.collapsed ? 'expand' : 'collapse'}; right-click for options.`;
  chip.onclick = () => setCollapsed(g, !g.collapsed);
  chip.oncontextmenu = (e) => {
    e.preventDefault();
    openGroupMenu(g, e.clientX, e.clientY);
  };
  return chip;
}

function openGroupMenu(g: Group, x: number, y: number, rename = false) {
  tabMenu.textContent = '';
  const name = document.createElement('input');
  name.type = 'text';
  name.className = 'group-name';
  name.value = g.name;
  name.placeholder = 'Group name (e.g. job name)';
  name.setAttribute('aria-label', 'Group name');
  const commit = () => {
    const v = name.value.trim();
    if (v && v !== g.name) {
      g.name = v;
      saveGroups();
      renderTabs();
      renderGroupsMenu();
    }
  };
  name.addEventListener('input', () => {
    const v = name.value.trim();
    if (v) {
      g.name = v;
      saveGroups();
      renderTabs();
    }
  });
  name.addEventListener('change', commit);
  name.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Escape') {
      commit();
      tabMenu.hidden = true;
    }
  });
  tabMenu.appendChild(name);
  const sw = document.createElement('div');
  sw.className = 'group-colors';
  for (const c of Object.keys(GROUP_COLORS) as GroupColor[]) {
    const b = document.createElement('button');
    b.className = c === g.color ? 'gsw on' : 'gsw';
    b.style.background = GROUP_COLORS[c];
    b.title = c;
    b.setAttribute('aria-label', `Colour ${c}`);
    b.onclick = () => {
      g.color = c;
      saveGroups();
      renderTabs();
      renderGroupsMenu();
      for (const o of sw.children) o.classList.toggle('on', o === b);
    };
    sw.appendChild(b);
  }
  tabMenu.appendChild(sw);
  menuSep(tabMenu);
  const item = (label: string, run: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => {
      tabMenu.hidden = true;
      run();
    };
    tabMenu.appendChild(b);
  };
  item(g.collapsed ? 'Expand group' : 'Collapse group', () => setCollapsed(g, !g.collapsed));
  item('Open PDFs into this group…', () => void openIntoGroup(g));
  item('Ungroup', () => ungroup(g));
  item('Close group (keep it in Groups)', () => void closeGroup(g));
  placeMenu(tabMenu, x, y);
  if (rename) {
    name.focus();
    name.select();
  }
}

// Groups menu (toolbar): every remembered group, open or closed.
const groupsBtn = $<HTMLButtonElement>('btn-groups');
const groupsMenu = $('groups-menu');

function renderGroupsMenu() {
  groupsMenu.textContent = '';
  const h = document.createElement('div');
  h.className = 'menu-h';
  h.textContent = 'Tab groups';
  groupsMenu.appendChild(h);
  if (!groups.length) {
    const p = document.createElement('p');
    p.className = 'muted groups-empty';
    p.textContent = 'Right-click a tab → Add tab to new group to keep a job’s plan sets together (Arch, Structural, Specs…). Groups are remembered, so you can close one and open it again later.';
    groupsMenu.appendChild(p);
  }
  for (const g of groups) {
    const row = document.createElement('div');
    row.className = 'group-row';
    const open = groupTabs(g).length > 0;
    const b = document.createElement('button');
    b.className = 'group-open';
    const dot = document.createElement('span');
    dot.className = 'gdot';
    dot.style.background = GROUP_COLORS[g.color];
    const label = document.createElement('span');
    label.className = 'gname';
    label.textContent = g.name;
    const meta = document.createElement('span');
    meta.className = 'muted';
    meta.textContent = `${g.paths.length} file${g.paths.length === 1 ? '' : 's'}${open ? ' · open' : ''}`;
    b.append(dot, label, meta);
    b.title = g.paths.join('\n');
    b.onclick = () => {
      groupsMenu.hidden = true;
      void openGroup(g);
    };
    const x = document.createElement('button');
    x.className = 'x';
    x.textContent = '×';
    x.title = open ? 'Forget this group (its tabs stay open)' : 'Forget this group';
    x.onclick = (e) => {
      e.stopPropagation();
      deleteGroup(g);
    };
    row.append(b, x);
    groupsMenu.appendChild(row);
  }
  const loose = tabs.filter((t) => !t.group);
  if (loose.length > 1) {
    const all = document.createElement('button');
    all.textContent = `Group the ${loose.length} ungrouped tabs`;
    all.onclick = () => {
      groupsMenu.hidden = true;
      newGroup(loose);
    };
    groupsMenu.appendChild(all);
  }
}

groupsBtn.onclick = (e) => {
  e.stopPropagation();
  renderGroupsMenu();
  groupsMenu.hidden = !groupsMenu.hidden;
};
window.addEventListener('pointerdown', (e) => {
  if (!groupsMenu.hidden && !groupsMenu.contains(e.target as Node) && e.target !== groupsBtn && !groupsBtn.contains(e.target as Node)) groupsMenu.hidden = true;
});

/** Show a tab in the focused pane. */
function activate(d: Tab | null, like?: DocState | null) {
  const g = d?.group ? groupById(d.group) : undefined;
  if (g?.collapsed) g.collapsed = false;
  if (focused.tab !== d) focused.show(d, like);
  const pg = d ? pendingPage.get(d.key) : undefined;
  if (d && pg !== undefined) {
    pendingPage.delete(d.key);
    requestAnimationFrame(() => viewer().scrollToPage(pg));
  }
  renderTabs();
  updateToolbar();
  if (searchOpen()) runSearch(true);
  focused.scroller.focus({ preventScroll: true });
}

/** Closes one tab; the file itself closes with its last tab. */
function closeTab(tab: Tab) {
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  tabs.splice(i, 1);
  const d = tab.info;
  if (!tabs.some((t) => t.info === d)) {
    const k = docs.indexOf(d);
    if (k >= 0) docs.splice(k, 1);
    api.closeDoc(d.id).catch(() => {});
  }
  const next = tabs[Math.min(i, tabs.length - 1)] ?? null;
  for (const p of panes) {
    const showing = p.tab === tab;
    p.forget(tab);
    if (showing) {
      p.current = null;
      p.tab = null;
      p.viewer.doc = null; // don't save scroll of a closed tab
      p.show(next);
    }
  }
  if (tab.group) syncGroup(groupById(tab.group));
  renderTabs();
  updateToolbar();
  if (searchOpen()) runSearch();
}

const opening = new Set<string>();

async function openPaths(paths: string[]) {
  let pdfs = paths.filter((p) => /\.pdf$/i.test(p));
  if (paths.length && !pdfs.length) toast('Only PDF files can be opened.', true);
  // A file open in another window is shown there (a file lives in one window).
  const elsewhere = await inOtherWindows(pdfs);
  if (elsewhere.size) {
    pdfs = pdfs.filter((p) => !elsewhere.has(p));
    const [path, label] = [...elsewhere][0];
    if (!pdfs.length) return void api.focusPath(label, path);
    toast(`${fileName(path)}${elsewhere.size > 1 ? ` and ${elsewhere.size - 1} more` : ''} ${elsewhere.size > 1 ? 'are' : 'is'} open in another window.`, false, 4000);
  }
  const alreadyOpen = pdfs.length === 1 && docs.some((d) => d.path.toLowerCase() === pdfs[0].toLowerCase());
  const results = await loadDocs(pdfs);
  let first: Tab | null = null;
  for (const d of results) {
    if (!d) continue;
    let tab = tabFor(d);
    if (!docs.includes(d)) docs.push(d);
    if (!tab) tabs.push((tab = newTab(d)));
    first ??= tab;
  }
  renderTabs();
  updateToolbar();
  if (first) activate(first);
  if (alreadyOpen) toast('That file is already open. To view it in another tab too, right-click its tab → Duplicate tab (Ctrl+Shift+D).', false, 5000);
}

/** Opens files (in parallel), reusing ones already open; results in the order given. */
function loadDocs(paths: string[]): Promise<(DocInfo | null)[]> {
  const pdfs = paths.filter((p) => /\.pdf$/i.test(p));
  return Promise.all(
    pdfs.map(async (path): Promise<DocInfo | null> => {
      const norm = path.toLowerCase();
      const existing = docs.find((d) => d.path.toLowerCase() === norm);
      if (existing) return existing;
      if (opening.has(norm)) return null;
      opening.add(norm);
      try {
        const info = await api.openDoc(path);
        const dup = docs.find((d) => d.path === info.path);
        if (dup) return dup;
        if (!info.pages.length) throw new Error('the PDF has no pages');
        info.labels = new Array(info.pages.length).fill(null);
        refreshLabels(info);
        return info;
      } catch (e) {
        toast(`Could not open ${path.split(/[\\/]/).pop()}: ${e}`, true);
        return null;
      } finally {
        opening.delete(norm);
      }
    }),
  );
}

async function openWithDialog() {
  const sel = await openDialog({ multiple: true, filters: [{ name: 'PDF', extensions: ['pdf', 'PDF'] }] });
  if (!sel) return;
  openPaths(Array.isArray(sel) ? sel : [sel]);
}

// ---------- sheet names ----------

const labelTimers = new Map<number, number>();

async function refreshLabels(info: DocInfo) {
  try {
    info.labels = await api.labels(info.id);
  } catch {
    return;
  }
  for (const p of panes) {
    if (p.current?.info === info) {
      p.viewer.refreshLabels();
      p.renderHead();
    }
  }
  if (active()?.info === info) updatePageBox();
}

// Throttled, but never drops the last update: a progress event that arrives
// while a refresh is pending schedules one more after it.
const labelsDirty = new Set<number>();
function scheduleLabels(info: DocInfo) {
  if (labelTimers.has(info.id)) {
    labelsDirty.add(info.id);
    return;
  }
  labelTimers.set(
    info.id,
    window.setTimeout(async () => {
      await refreshLabels(info);
      labelTimers.delete(info.id);
      if (labelsDirty.delete(info.id)) scheduleLabels(info);
    }, 300),
  );
}

const indexing = new Map<number, { done: number; total: number }>();

listen<{ doc: number; done: number; total: number }>('index-progress', (e) => {
  indexing.set(e.payload.doc, { done: e.payload.done, total: e.payload.total });
  const info = docs.find((d) => d.id === e.payload.doc);
  if (info) scheduleLabels(info);
  if (!searchOpen()) return;
  clearTimeout(progressTimer);
  progressTimer = window.setTimeout(() => runSearch(true), 250);
});

/** "62" → page 62; "S-208" / "s208" / "SD-1" → the page whose sheet name matches. */
function findPage(d: DocInfo, text: string): number | null {
  const t = text.trim();
  if (/^\d+$/.test(t)) {
    const n = parseInt(t, 10);
    return n >= 1 && n <= d.pages.length ? n - 1 : null;
  }
  const norm = (s: string) => s.toLowerCase().replace(/[\s\-_.]/g, '');
  const q = norm(t);
  if (!q) return null;
  const labels = d.labels ?? [];
  let i = labels.findIndex((l) => l && norm(l) === q);
  if (i < 0) i = labels.findIndex((l) => l && norm(l).startsWith(q));
  if (i < 0) i = labels.findIndex((l) => l && norm(l).includes(q));
  return i >= 0 ? i : null;
}

// ---------- search ----------

const searchPanel = $('search-panel');
const searchInput = $<HTMLInputElement>('search-input');
const searchResults = $('search-results');
const searchStatus = $('search-status');
let hits: Hit[] = [];
let curHit = -1;
let searchTimer = 0;
let progressTimer = 0;
let lastQuery = '';
const MAX_ROWS = 1500;

const searchOpen = () => !searchPanel.hidden;
const scopeAll = () => (document.querySelector<HTMLInputElement>('input[name=scope]:checked')?.value ?? 'doc') === 'all';

function toggleSearch(show = !searchOpen()) {
  searchPanel.hidden = !show;
  $('btn-search').classList.toggle('on', show);
  if (show) {
    searchInput.focus();
    searchInput.select();
    runSearch();
  } else {
    for (const p of panes) p.viewer.setSearch('', new Set());
    focused.scroller.focus();
  }
}

async function runSearch(keepCurrent = false) {
  const q = searchInput.value.trim();
  const cur = active();
  const scope = scopeAll() ? docs.map((d) => d.id) : cur ? [cur.info.id] : [];
  const res = await api.search(q, scope);
  if (searchInput.value.trim() !== q) return; // a newer query is on its way
  const changed = q !== lastQuery;
  lastQuery = q;
  hits = res.hits;
  if (!keepCurrent || changed) curHit = -1;
  const indexing = res.indexed < res.total ? ` · indexing ${res.indexed}/${res.total} pages…` : '';
  if (!q) searchStatus.textContent = res.total ? `Type to search ${res.total} pages${indexing}` : 'Open a PDF to search';
  else searchStatus.textContent = `${hits.length}${res.truncated ? '+' : ''} result${hits.length === 1 ? '' : 's'}${indexing}`;
  renderResults();
  pushHighlights();
}

function pushHighlights() {
  for (const p of panes) {
    const id = p.current?.info.id;
    p.viewer.setSearch(lastQuery, new Set(hits.filter((h) => h.doc === id).map((h) => h.page)));
  }
}

function renderResults() {
  searchResults.textContent = '';
  const frag = document.createDocumentFragment();
  let lastDoc = -1;
  const multi = new Set(hits.map((h) => h.doc)).size > 1 || scopeAll();
  hits.slice(0, MAX_ROWS).forEach((h, i) => {
    const info = docs.find((d) => d.id === h.doc);
    if (multi && h.doc !== lastDoc) {
      lastDoc = h.doc;
      const f = document.createElement('div');
      f.className = 'res-file';
      f.textContent = info?.name ?? '?';
      frag.appendChild(f);
    }
    const r = document.createElement('div');
    r.className = i === curHit ? 'res on' : 'res';
    r.dataset.i = String(i);
    const pg = document.createElement('span');
    pg.className = 'pg';
    const lbl = info?.labels?.[h.page];
    pg.textContent = lbl ? `${lbl} · p. ${h.page + 1}` : `p. ${h.page + 1}`;
    const m = document.createElement('mark');
    m.textContent = h.hit;
    r.append(pg, h.before, m, h.after);
    frag.appendChild(r);
  });
  if (hits.length > MAX_ROWS) {
    const more = document.createElement('div');
    more.className = 'res muted';
    more.textContent = `Showing the first ${MAX_ROWS} results — refine the search to see more.`;
    frag.appendChild(more);
  }
  searchResults.appendChild(frag);
}

function gotoHit(i: number) {
  if (!hits.length) return;
  curHit = ((i % hits.length) + hits.length) % hits.length;
  const h = hits[curHit];
  const d = docs.find((x) => x.id === h.doc);
  if (!d) return;
  if (active()?.info !== d) {
    focused.show(tabFor(d));
    renderTabs();
  }
  pushHighlights();
  // Index of this hit among hits on the same page = which match to emphasize.
  let index = 0;
  for (let k = curHit - 1; k >= 0 && hits[k].doc === h.doc && hits[k].page === h.page; k--) index++;
  viewer().jumpTo(h.page, index);
  for (const el of searchResults.querySelectorAll('.res.on')) el.classList.remove('on');
  const row = searchResults.querySelector<HTMLElement>(`.res[data-i="${curHit}"]`);
  row?.classList.add('on');
  row?.scrollIntoView({ block: 'nearest' });
  updateToolbar();
}

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => runSearch(), 120);
});
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    gotoHit(e.shiftKey ? curHit - 1 : curHit + 1);
  } else if (e.key === 'Escape') {
    toggleSearch(false);
  }
});
for (const r of document.querySelectorAll<HTMLInputElement>('input[name=scope]')) r.addEventListener('change', () => runSearch());
searchResults.addEventListener('click', (e) => {
  const r = (e.target as HTMLElement).closest('.res') as HTMLElement | null;
  if (r?.dataset.i) gotoHit(Number(r.dataset.i));
});

// ---------- extract ----------

const dlg = $<HTMLDialogElement>('extract-dialog');
const rangeInput = $<HTMLInputElement>('extract-range');
const extractErr = $('extract-error');

initPrint({ active, currentPage: () => viewer().currentPage(), toast });
$('btn-print').onclick = () => openPrint();

function openExtract() {
  const d = active();
  if (!d) return;
  $('extract-doc').textContent = `${d.info.name} — ${d.info.pages.length} pages`;
  const sel = [...d.selected].sort((a, b) => a - b);
  rangeInput.value = sel.length ? formatRanges(sel) : String(viewer().currentPage() + 1);
  extractErr.textContent = '';
  dlg.showModal();
  rangeInput.focus();
  rangeInput.select();
}

$('extract-go').addEventListener('click', async (e) => {
  e.preventDefault();
  const d = active();
  if (!d) return;
  let pages: number[];
  try {
    pages = parseRanges(rangeInput.value, d.info.pages.length);
  } catch (err) {
    extractErr.textContent = String(err instanceof Error ? err.message : err);
    return;
  }
  const base = d.info.name.replace(/\.pdf$/i, '');
  const label = formatRanges(pages).replace(/,\s*/g, '_').replace(/\s/g, '');
  const dir = d.info.path.slice(0, Math.max(d.info.path.lastIndexOf('/'), d.info.path.lastIndexOf('\\')) + 1);
  const dest = await saveDialog({
    defaultPath: `${dir}${base} (p${label}).pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (!dest) return;
  const target = /\.pdf$/i.test(dest) ? dest : `${dest}.pdf`;
  dlg.close();
  toast(`Extracting ${pages.length} page${pages.length === 1 ? '' : 's'}…`, false, 1500);
  try {
    const n = await api.extract(d.info.id, pages, target);
    toast(`Saved ${n} page${n === 1 ? '' : 's'} to ${target}`);
  } catch (err) {
    toast(`Extract failed: ${err}`, true);
  }
});
rangeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    $('extract-go').click();
  }
});

// ---------- combine ----------

interface CombineRow {
  path: string;
  name: string;
  pages: number;
  range: string;
  unsaved: boolean;
}

const combineDlg = $<HTMLDialogElement>('combine-dialog');
const combineList = $('combine-list');
const combineErr = $('combine-error');
let combineRows: CombineRow[] = [];

const fileName = (path: string) => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
const dirOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);

function rowFor(d: DocInfo): CombineRow {
  return { path: d.path, name: d.name, pages: d.pages.length, range: '', unsaved: unsavedCount(d) > 0 };
}

function openCombine() {
  combineRows = docs.map(rowFor);
  combineErr.textContent = '';
  renderCombine();
  combineDlg.showModal();
  if (!combineRows.length) $('combine-add').focus();
}

/** Pages chosen in a row (0-based), or null for the whole file. Throws on a bad range. */
function rowPages(r: CombineRow): number[] | null {
  return r.range.trim() ? parseRanges(r.range, r.pages) : null;
}

function renderCombine() {
  combineList.textContent = '';
  let total = 0;
  let bad = false;
  if (!combineRows.length) {
    const e = document.createElement('div');
    e.className = 'combine-empty';
    e.textContent = 'No files yet. Click “Add PDFs…” to choose the files to join.';
    combineList.appendChild(e);
  }
  combineRows.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'combine-row';
    row.setAttribute('role', 'listitem');
    let count = r.pages;
    try {
      count = rowPages(r)?.length ?? r.pages;
    } catch {
      row.classList.add('bad');
      bad = true;
    }
    total += count;
    const n = Object.assign(document.createElement('span'), { className: 'n', textContent: `${i + 1}` });
    const file = document.createElement('div');
    file.className = 'file';
    file.title = r.path;
    file.append(Object.assign(document.createElement('b'), { textContent: r.name }));
    if (r.unsaved) file.append(Object.assign(document.createElement('small'), { textContent: 'Has unsaved markups: save first to include them' }));
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = `all ${r.pages}`;
    input.value = r.range;
    input.spellcheck = false;
    input.setAttribute('aria-label', `Pages of ${r.name}`);
    input.addEventListener('input', () => {
      r.range = input.value;
      // Re-render without losing the caret: update count and error state only.
      let c = r.pages;
      let ok = true;
      try {
        c = rowPages(r)?.length ?? r.pages;
      } catch {
        ok = false;
      }
      row.classList.toggle('bad', !ok);
      cnt.textContent = ok ? `${c} pg` : '?';
      updateCombineTotal();
    });
    input.addEventListener('keydown', (e) => e.stopPropagation());
    const cnt = Object.assign(document.createElement('span'), { className: 'count', textContent: row.classList.contains('bad') ? '?' : `${count} pg` });
    const acts = document.createElement('div');
    acts.className = 'acts';
    const btn = (label: string, path: string, disabled: boolean, fn: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ib';
      b.title = label;
      b.setAttribute('aria-label', `${label}: ${r.name}`);
      b.disabled = disabled;
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
      b.onclick = () => {
        fn();
        renderCombine();
      };
      return b;
    };
    const swap = (j: number) => ([combineRows[i], combineRows[j]] = [combineRows[j], combineRows[i]]);
    acts.append(
      btn('Move up', 'M12 19V5M6 11l6-6 6 6', i === 0, () => swap(i - 1)),
      btn('Move down', 'M12 5v14M6 13l6 6 6-6', i === combineRows.length - 1, () => swap(i + 1)),
      btn('Remove', 'M6 6l12 12M18 6L6 18', false, () => combineRows.splice(i, 1)),
    );
    row.append(n, file, input, cnt, acts);
    combineList.appendChild(row);
  });
  updateCombineTotal(total, bad);
}

function updateCombineTotal(total?: number, bad?: boolean) {
  if (total === undefined) {
    total = 0;
    bad = false;
    for (const r of combineRows) {
      try {
        total += rowPages(r)?.length ?? r.pages;
      } catch {
        bad = true;
      }
    }
  }
  const files = combineRows.length;
  $('combine-total').textContent = files ? `${files} file${files === 1 ? '' : 's'}, ${total} page${total === 1 ? '' : 's'}${bad ? ' (fix the highlighted page list)' : ''}` : '';
  $<HTMLButtonElement>('combine-go').disabled = files === 0;
}

$('combine-add').onclick = async () => {
  const sel = await openDialog({ multiple: true, filters: [{ name: 'PDF', extensions: ['pdf', 'PDF'] }] });
  if (!sel) return;
  const paths = (Array.isArray(sel) ? sel : [sel]).filter((p) => /\.pdf$/i.test(p));
  for (const path of paths) {
    const open = docs.find((d) => d.path.toLowerCase() === path.toLowerCase());
    if (open) {
      combineRows.push(rowFor(open));
      continue;
    }
    try {
      // Just to count its pages; it is not added as a tab.
      const info = await api.openDoc(path);
      combineRows.push({ path: info.path, name: info.name, pages: info.pages.length, range: '', unsaved: false });
      api.closeDoc(info.id).catch(() => {});
    } catch (err) {
      combineErr.textContent = `${fileName(path)}: ${err}`;
    }
  }
  renderCombine();
};

$('combine-go').addEventListener('click', async (e) => {
  e.preventDefault();
  if (!combineRows.length) return;
  let parts: { path: string; pages?: number[] }[];
  try {
    parts = combineRows.map((r) => {
      try {
        const pages = rowPages(r);
        return pages ? { path: r.path, pages } : { path: r.path };
      } catch (err) {
        throw new Error(`${r.name}: ${err instanceof Error ? err.message : err}`);
      }
    });
  } catch (err) {
    combineErr.textContent = String(err instanceof Error ? err.message : err);
    return;
  }
  const first = combineRows[0];
  const dest = await saveDialog({
    defaultPath: `${dirOf(first.path)}Combined - ${first.name.replace(/\.pdf$/i, '')}${combineRows.length > 1 ? ` + ${combineRows.length - 1} more` : ''}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (!dest) return;
  const target = /\.pdf$/i.test(dest) ? dest : `${dest}.pdf`;
  const openAfter = $<HTMLInputElement>('combine-open').checked;
  combineDlg.close();
  toast(`Combining ${parts.length} file${parts.length === 1 ? '' : 's'}…`, false, 2000);
  try {
    const n = await api.combine(parts, target);
    toast(`Saved ${n} pages to ${fileName(target)}`);
    if (openAfter) await openPaths([target]);
  } catch (err) {
    toast(`Combine failed: ${err}`, true);
  }
});

// ---------- toolbar wiring ----------

$('btn-open').onclick = openWithDialog;
$('btn-open-big').onclick = openWithDialog;
$('btn-zoom-in').onclick = () => viewer().zoomBy(1.25);
$('btn-zoom-out').onclick = () => viewer().zoomBy(0.8);
$('btn-fit').onclick = () => viewer().fitWidth();
$('btn-search').onclick = () => toggleSearch();
$('btn-extract').onclick = openExtract;
$('btn-combine').onclick = openCombine;
for (const b of $('view-modes').querySelectorAll<HTMLButtonElement>('button')) {
  b.onclick = () => {
    viewer().setMode(b.dataset.mode as Mode);
    updateToolbar();
    focused.scroller.focus();
  };
}
for (const b of $('split-modes').querySelectorAll<HTMLButtonElement>('button')) {
  b.onclick = () => setSplit(b.dataset.split as 'off' | 'v' | 'h');
}
pageInput.addEventListener('keydown', (e) => {
  const d = active();
  if (e.key !== 'Enter' || !d) return;
  const p = findPage(d.info, pageInput.value);
  if (p === null) {
    const ix = indexing.get(d.info.id);
    const busy = !ix || ix.done < ix.total;
    toast(
      busy
        ? `Still reading sheet names (${ix?.done ?? 0}/${d.info.pages.length}) — try "${pageInput.value.trim()}" again in a moment`
        : `No page or sheet "${pageInput.value.trim()}"`,
      !busy,
      2500,
    );
    return;
  }
  viewer().scrollToPage(p);
  focused.scroller.focus();
});
pageInput.addEventListener('focus', () => pageInput.select());
pageInput.addEventListener('blur', () => updatePageBox());

// ---------- markups: save, close guard ----------

const unsavedCount = (d: DocInfo) => (d.marks?.dirty ? pendingCount(d.marks) : 0);

interface SaveOpts {
  saveAs?: boolean;
  /** New page labels ("Rename sheets"). */
  labels?: string[];
  /** [page, quarter turns clockwise] */
  rotate?: [number, number][];
}

/** Writes markups (and page names / rotation) into the PDF (or a copy) and reloads it in place. */
async function saveDoc(d: DocInfo, opts: SaveOpts | boolean = {}): Promise<boolean> {
  const o: SaveOpts = typeof opts === 'boolean' ? { saveAs: opts } : opts;
  const saveAs = !!o.saveAs;
  marks.commitEdit();
  marks.commitTextEdit();
  const mk = marksOf(d);
  if (!pendingCount(mk) && !saveAs && !o.labels && !o.rotate) {
    toast('No new markups to save.');
    return true;
  }
  let dest: string | undefined;
  if (saveAs) {
    const picked = await saveDialog({
      defaultPath: d.path.replace(/\.pdf$/i, '') + ' (marked up).pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (!picked) return false;
    dest = /\.pdf$/i.test(picked) ? picked : `${picked}.pdf`;
  }
  const payload = mk.markups.map((m) => ({ ...m, text: m.kind === 'measure' || m.kind === 'area' ? measureText(m) : m.text }));
  const edits = mk.edits.map((e) => ({ page: e.page, index: e.index, orig: e.orig, text: e.text }));
  const what = [
    payload.length ? `${payload.length} markup${payload.length === 1 ? '' : 's'}` : '',
    edits.length ? `${edits.length} text edit${edits.length === 1 ? '' : 's'}` : '',
    o.labels ? 'sheet names' : '',
    o.rotate ? `rotation of ${o.rotate.length} page${o.rotate.length === 1 ? '' : 's'}` : '',
  ]
    .filter(Boolean)
    .join(' + ');
  toast(`Saving ${what}…`, false, 1500);
  try {
    const written = await api.saveMarkups(d.id, payload, dest, o.labels, o.rotate, edits.length ? edits : undefined);
    const info = await api.openDoc(written);
    info.labels = d.labels?.length === info.pages.length ? d.labels : new Array(info.pages.length).fill(null);
    marks.clearSaved(d);
    replaceDoc(d, info);
    scheduleLabels(info);
    // Other windows with this file reload it (their copies of the markups were just saved).
    void emit('doc-saved', { from: thisWindow.label, path: d.path, written });
    toast(`Saved ${what} into ${info.name}`);
    return true;
  } catch (err) {
    toast(`Save failed: ${err}`, true);
    return false;
  }
}

/** Swap a document for its re-opened (saved) version, keeping each pane's view. */
function replaceDoc(old: DocInfo, info: DocInfo) {
  const i = docs.indexOf(old);
  if (i >= 0) docs[i] = info;
  else docs.push(info);
  let mine = tabsOf(old);
  if (!mine.length) tabs.push(...(mine = [newTab(info)]));
  for (const t of mine) t.info = info;
  for (const p of panes) {
    for (const t of mine) {
      const v = p.views.get(t.key);
      if (v) v.info = info;
    }
    const st = p.tab && mine.includes(p.tab) ? p.current : null;
    if (st) {
      // Keep where the user was looking (the state only holds it after a tab switch).
      st.scrollTop = p.scroller.scrollTop;
      st.scrollLeft = p.scroller.scrollLeft;
      const tab = p.tab;
      p.current = null;
      p.viewer.doc = null; // keep the saved scroll position in `st`
      p.show(tab, st);
    }
  }
  api.closeDoc(old.id).catch(() => {});
  for (const gid of new Set(mine.map((t) => t.group).filter(Boolean))) syncGroup(groupById(gid!));
  renderTabs();
  updateToolbar();
  renderProps();
  if (searchOpen()) runSearch(true);
}

const unsavedDlg = $<HTMLDialogElement>('unsaved-dialog');

function askUnsaved(text: string): Promise<'save' | 'discard' | 'cancel'> {
  $('unsaved-text').textContent = text;
  unsavedDlg.returnValue = 'cancel';
  unsavedDlg.showModal();
  return new Promise((resolve) => {
    unsavedDlg.addEventListener('close', () => resolve((unsavedDlg.returnValue || 'cancel') as 'save' | 'discard' | 'cancel'), { once: true });
  });
}

/** Closes a tab, asking about unsaved markups when it is the file's last tab. Resolves false if cancelled. */
async function requestCloseTab(tab: Tab): Promise<boolean> {
  const d = tab.info;
  // No question when another window still has the file (and its markups).
  const n = tabsOf(d).length === 1 && !(await api.windowWithPath(d.path).catch(() => null)) ? unsavedCount(d) : 0;
  if (n) {
    const r = await askUnsaved(`${d.name} has ${n} unsaved markup${n === 1 ? '' : 's'}. Save them into the PDF?`);
    if (r === 'cancel') return false;
    if (r === 'save' && !(await saveDoc(d))) return false;
    // after a save the tab holds the re-opened file
  }
  closeTab(tab);
  return true;
}

async function closeTabs(list: Tab[]) {
  for (const t of list) if (tabs.includes(t) && !(await requestCloseTab(t))) return;
}

getCurrentWindow()
  .onCloseRequested(async (e) => {
    const dirty: DocInfo[] = [];
    for (const d of docs) if (unsavedCount(d) > 0 && !(await api.windowWithPath(d.path).catch(() => null))) dirty.push(d);
    if (!dirty.length) return;
    e.preventDefault();
    const total = dirty.reduce((n, d) => n + unsavedCount(d), 0);
    const r = await askUnsaved(
      `${total} unsaved markup${total === 1 ? '' : 's'} in ${dirty.map((d) => d.name).join(', ')}. Save before closing?`,
    );
    if (r === 'cancel') return;
    if (r === 'save') {
      for (const d of dirty) if (!(await saveDoc(d))) return;
    }
    await getCurrentWindow().destroy();
  })
  .catch(() => {});

// ---------- page scale & calibration ----------

const scaleDlg = $<HTMLDialogElement>('scale-dialog');
const scaleSel = $<HTMLSelectElement>('scale-preset');
for (const p of PRESETS) scaleSel.add(new Option(p.label, String(p.inPerPt)));

function askScale(info: DocInfo, page: number, note = ''): Promise<number | null> {
  const cur = getScale(info.path, page);
  $('scale-info').textContent = `${note ? note + ' ' : ''}Page ${page + 1}${info.labels?.[page] ? ` (${info.labels[page]})` : ''} — current: ${cur ? scaleLabel(cur) : 'not set'}.`;
  const idx = cur ? PRESETS.findIndex((p) => Math.abs(p.inPerPt - cur) / cur < 0.001) : PRESETS.findIndex((p) => p.label.startsWith('1/8"'));
  scaleSel.selectedIndex = Math.max(0, idx);
  scaleDlg.returnValue = 'cancel';
  scaleDlg.showModal();
  return new Promise((resolve) => {
    scaleDlg.addEventListener(
      'close',
      () => {
        const v = scaleDlg.returnValue;
        if (v === 'ok') {
          const s = Number(scaleSel.value);
          const all = (document.querySelector<HTMLInputElement>('input[name=scale-apply]:checked')?.value ?? 'all') === 'all';
          setScale(info.path, all ? 'all' : page, s);
          updatePageBox();
          resolve(s);
        } else {
          if (v === 'calibrate') {
            marks.setTool('calibrate');
            toast('Calibrate: click both ends of a dimension you know (Shift keeps it straight).');
          }
          resolve(null);
        }
      },
      { once: true },
    );
  });
}

// Calibration: a floating panel (not a modal) so you can still pan / zoom to check the line.
const calibPanel = $('calib-panel');
const calibInput = $<HTMLInputElement>('calib-length');
let calibPending: { info: DocInfo; page: number; len: number } | null = null;

function askCalibration(info: DocInfo, page: number, len: number) {
  const first = calibPanel.hidden;
  calibPending = { info, page, len };
  $('calib-error').textContent = '';
  calibPanel.hidden = false;
  if (first) {
    calibInput.value = '';
    calibInput.focus();
  }
}

function closeCalibration(applied: boolean) {
  calibPanel.hidden = true;
  calibPending = null;
  marks.clearCalib();
  if (!applied && marks.tool === 'calibrate') marks.setTool('pan');
}

function applyCalibration() {
  const c = calibPending;
  if (!c) return closeCalibration(false);
  const inches = parseLength(calibInput.value);
  if (!inches || inches <= 0) {
    $('calib-error').textContent = 'Type a length, e.g. 17\'6 1/2" or 210" or 5.3m';
    return;
  }
  const all = (document.querySelector<HTMLInputElement>('input[name=calib-apply]:checked')?.value ?? 'all') === 'all';
  const s = inches / c.len;
  setScale(c.info.path, all ? 'all' : c.page, s);
  closeCalibration(true);
  marks.setTool('measure');
  updatePageBox();
  toast(`Scale set: ${scaleLabel(s)}. Measure tool is on.`);
}

$('calib-ok').onclick = applyCalibration;
$('calib-cancel').onclick = () => closeCalibration(false);
calibInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') applyCalibration();
  else if (e.key === 'Escape') closeCalibration(false);
});

$('btn-scale').onclick = () => {
  const d = active();
  if (d) askScale(d.info, viewer().currentPage());
};

// ---------- properties bar (style of the current tool or selected markup) ----------

const SWATCHES = ['#ff0000', '#ff7a00', '#ffe600', '#00a650', '#0050ff', '#9b30ff', '#ff00c8', '#000000', '#ffffff'];
const SHOW: Record<Kind, string[]> = {
  pen: ['color', 'width', 'opacity'],
  highlight: ['color', 'width', 'opacity'],
  rect: ['color', 'width', 'opacity'],
  ellipse: ['color', 'width', 'opacity'],
  text: ['color', 'textColor', 'width', 'font', 'size', 'opacity'],
  callout: ['color', 'textColor', 'width', 'font', 'size', 'opacity'],
  measure: ['color', 'textColor', 'width', 'font', 'size', 'opacity', 'format'],
  area: ['color', 'textColor', 'width', 'font', 'size', 'opacity', 'areaFormat'],
};
const HINTS: Record<string, string> = {
  'select-text': 'Drag a box around text, then Ctrl+C to copy',
  snapshot: 'Drag a box to copy that area (with markups) as an image',
  area: 'Click each corner · click the first corner, double-click or press Enter to close · Backspace undoes a corner · Shift = 0/45/90°',
  calibrate: 'Click both ends of a dimension you know, then type its length',
  'edit-text': "Click a line of the drawing's own text to change it · Enter keeps it, Esc cancels · clear it to delete · written into the PDF on Save",
};
const fmtSel = $<HTMLSelectElement>('p-format');
for (const f of FORMATS) fmtSel.add(new Option(f.example, f.id));
const areaFmtSel = $<HTMLSelectElement>('p-areaFormat');
for (const f of AREA_FORMATS) areaFmtSel.add(new Option(f.example, f.id));

for (const box of document.querySelectorAll<HTMLElement>('#props .swatches')) {
  const key = box.dataset.for as 'color' | 'textColor';
  for (const c of SWATCHES) {
    const b = document.createElement('button');
    b.className = 'sw';
    b.style.background = c;
    b.dataset.c = c;
    b.title = c;
    b.onclick = () => {
      marks.setStyle({ [key]: c });
      renderProps();
    };
    box.appendChild(b);
  }
}

function renderProps() {
  const cur = marks.currentStyle();
  const bar = $('props');
  const tool = marks.tool;
  $('props-title').textContent = cur ? `${KIND_NAMES[cur.kind]}${marks.selected ? ' (selected)' : ''}` : TOOL_NAMES[tool] ?? '';
  document.body.classList.toggle('props-open', !!cur);
  bar.hidden = !cur;
  const show = new Set(cur ? SHOW[cur.kind] : []);
  for (const g of bar.querySelectorAll<HTMLElement>('.pgroup')) g.hidden = !show.has(g.dataset.p!);
  $<HTMLButtonElement>('p-delete').hidden = !marks.selected;
  if (!cur) return;
  const s = cur.style;
  const setV = (id: string, v: string | number) => {
    const el = $<HTMLInputElement>(id);
    if (document.activeElement !== el) el.value = String(v);
  };
  setV('p-color', s.color);
  setV('p-textColor', s.textColor);
  setV('p-width', s.width);
  setV('p-width-n', s.width);
  setV('p-size', s.size);
  setV('p-opacity', Math.round(s.opacity * 100));
  $('p-opacity-v').textContent = `${Math.round(s.opacity * 100)}%`;
  $<HTMLSelectElement>('p-font').value = s.font;
  fmtSel.value = s.format;
  areaFmtSel.value = s.areaFormat ?? 'sqft';
  $('p-bold').classList.toggle('on', s.bold);
  $('p-italic').classList.toggle('on', s.italic);
  $('p-underline').classList.toggle('on', s.underline);
  for (const sw of bar.querySelectorAll<HTMLElement>('.sw')) {
    const key = (sw.parentElement as HTMLElement).dataset.for as 'color' | 'textColor';
    sw.classList.toggle('on', s[key].toLowerCase() === sw.dataset.c);
  }
}

const propInput = (id: string, ev: 'input' | 'change', apply: (v: string) => void) => {
  const el = $<HTMLInputElement>(id);
  el.addEventListener(ev, () => {
    apply(el.value);
    renderProps();
  });
  el.addEventListener('keydown', (e) => e.stopPropagation());
};
propInput('p-color', 'input', (v) => marks.setStyle({ color: v }));
propInput('p-textColor', 'input', (v) => marks.setStyle({ textColor: v }));
propInput('p-width', 'input', (v) => marks.setStyle({ width: Number(v) }));
propInput('p-width-n', 'change', (v) => Number(v) >= 0 && marks.setStyle({ width: Number(v) }));
propInput('p-size', 'change', (v) => Number(v) >= 4 && marks.setStyle({ size: Number(v) }));
propInput('p-opacity', 'input', (v) => marks.setStyle({ opacity: Number(v) / 100 }));
propInput('p-font', 'change', (v) => marks.setStyle({ font: v as FontName }));
propInput('p-format', 'change', (v) => marks.setStyle({ format: v as NumberFormat }));
propInput('p-areaFormat', 'change', (v) => marks.setStyle({ areaFormat: v as AreaFormat }));
for (const k of ['bold', 'italic', 'underline'] as const) {
  $(`p-${k}`).onclick = () => {
    const cur = marks.currentStyle();
    if (cur) marks.setStyle({ [k]: !cur.style[k] });
    renderProps();
  };
}
$('p-delete').onclick = () => marks.deleteSelected();

// ---------- tool rail ----------

const hinted = new Set<string>();
const TOOL_NAMES: Record<string, string> = {};
for (const b of $('rail').querySelectorAll<HTMLButtonElement>('button[data-tool]')) {
  TOOL_NAMES[b.dataset.tool!] = b.dataset.name ?? b.querySelector('span')?.textContent ?? '';
  b.onclick = () => selectTool(b.dataset.tool as Tool);
}
TOOL_NAMES['select-text'] = 'Select text';
TOOL_NAMES['edit-text'] = 'Edit PDF text';

function selectTool(t: Tool) {
  if (!active()) return;
  if (t !== 'calibrate' && !calibPanel.hidden) closeCalibration(false);
  marks.setTool(t);
  // How to use the tool, once per session (instead of a permanent hint bar).
  if (HINTS[t] && !hinted.has(t)) {
    hinted.add(t);
    toast(HINTS[t], false, 6000);
  }
  if ((isKind(marks.tool) || t === 'calibrate' || t === 'edit-text') && active()?.mode === 'grid') viewer().setMode('scroll');
  renderProps();
  focused.scroller.focus({ preventScroll: true });
}

$('btn-undo').onclick = () => active() && marks.undo(active()!.info);
$('btn-redo').onclick = () => active() && marks.redo(active()!.info);
$('btn-save').onclick = () => active() && saveDoc(active()!.info);

// ---------- rotate ----------

initDisplay();
const rotateMenu = $('rotate-menu');
$('btn-rotate').onclick = (e) => {
  e.stopPropagation();
  const d = active();
  if (!d) return;
  for (const b of rotateMenu.querySelectorAll<HTMLButtonElement>('.needs-sel')) b.hidden = !(d.mode === 'grid' && d.selected.size);
  rotateMenu.hidden = !rotateMenu.hidden;
};
document.addEventListener('click', () => (rotateMenu.hidden = true));
for (const b of rotateMenu.querySelectorAll<HTMLButtonElement>('button[data-rot]')) {
  b.onclick = async () => {
    rotateMenu.hidden = true;
    const d = active();
    if (!d) return;
    const [which, t] = b.dataset.rot!.split(':');
    const turns = Number(t);
    const pages =
      which === 'all'
        ? d.info.pages.map((_, i) => i)
        : which === 'sel'
          ? [...d.selected].sort((a, b) => a - b)
          : [viewer().currentPage()];
    if (!pages.length) return;
    await saveDoc(d.info, { rotate: pages.map((p) => [p, turns] as [number, number]) });
  };
}

// ---------- rename sheets ----------

const renameDlg = $<HTMLDialogElement>('rename-dialog');
const renameBody = $('rename-table').querySelector('tbody')!;
let renameRows: { num: HTMLInputElement; title: HTMLInputElement; out: HTMLElement; touched: boolean }[] = [];
let renameTimer = 0;

function renameName(i: number): string {
  const r = renameRows[i];
  const n = r.num.value.trim();
  const t = r.title.value.trim();
  const f = $<HTMLSelectElement>('rename-format').value;
  if (f === 'n') return n || t;
  if (f === 't') return t || n;
  return n && t ? `${n} - ${t}` : n || t;
}

function renameRefresh() {
  renameRows.forEach((r, i) => (r.out.textContent = renameName(i) || `(page ${i + 1})`));
}

async function renameFill(d: DocInfo) {
  try {
    const info = await api.sheetInfo(d.id);
    info.numbers.forEach((n, i) => {
      const r = renameRows[i];
      if (!r || r.touched) return;
      if (n && !r.num.value) r.num.value = n;
      const t = info.titles[i];
      if (t && !r.title.value) r.title.value = t;
    });
    renameRefresh();
    const busy = info.indexed < info.total;
    const found = info.numbers.filter(Boolean).length;
    $('rename-status').textContent = busy
      ? `Reading title blocks… ${info.indexed}/${info.total}`
      : `Found ${found} of ${info.total} sheet numbers. Fill in any blanks.`;
    if (busy && renameDlg.open) renameTimer = window.setTimeout(() => renameFill(d), 500);
  } catch (e) {
    $('rename-status').textContent = `Couldn't read sheet names: ${e}`;
  }
}

function openRename() {
  const d = active();
  if (!d) return;
  clearTimeout(renameTimer);
  renameBody.textContent = '';
  renameRows = d.info.pages.map((_, i) => {
    const tr = document.createElement('tr');
    const pg = document.createElement('td');
    pg.textContent = String(i + 1);
    pg.className = 'pg';
    const mk = (cls: string) => {
      const td = document.createElement('td');
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = cls;
      inp.spellcheck = false;
      td.appendChild(inp);
      tr.appendChild(td);
      return inp;
    };
    tr.appendChild(pg);
    const num = mk('num');
    const title = mk('title');
    const out = document.createElement('td');
    out.className = 'out';
    tr.appendChild(out);
    renameBody.appendChild(tr);
    const row = { num, title, out, touched: false };
    for (const inp of [num, title]) {
      inp.addEventListener('input', () => {
        row.touched = true;
        renameRefresh();
      });
      inp.addEventListener('focus', () => viewer().scrollToPage(i));
    }
    return row;
  });
  $('rename-error').textContent = '';
  renameDlg.returnValue = 'cancel';
  renameDlg.showModal();
  renameFill(d.info);
}

$('rename-format').addEventListener('change', renameRefresh);
$('btn-rename').onclick = openRename;
renameDlg.addEventListener('close', () => clearTimeout(renameTimer));
$('rename-go').addEventListener('click', async (e) => {
  e.preventDefault();
  const d = active();
  if (!d) return;
  const labels = renameRows.map((_, i) => renameName(i));
  if (!labels.some(Boolean)) {
    $('rename-error').textContent = 'No names to apply.';
    return;
  }
  renameDlg.close();
  await saveDoc(d.info, { labels });
});

// ---------- keyboard ----------

const TOOL_KEYS: Record<string, Tool> = {};
for (const b of $('rail').querySelectorAll<HTMLButtonElement>('button[data-tool]')) {
  if (b.dataset.key) TOOL_KEYS[b.dataset.key.toLowerCase()] = b.dataset.tool as Tool;
}

window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
  const d = active();
  if (mod && key === 'o') {
    e.preventDefault();
    openWithDialog();
  } else if (mod && key === 's') {
    e.preventDefault();
    if (d) saveDoc(d.info, e.shiftKey);
  } else if (mod && (key === 'z' || key === 'y') && !inField) {
    e.preventDefault();
    if (d) (key === 'y' || e.shiftKey ? marks.redo : marks.undo).call(marks, d.info);
  } else if (mod && key === 'c' && !inField && marks.textSel) {
    e.preventDefault();
    marks.copySelection();
  } else if (!inField && marks.drawingArea() && (e.key === 'Enter' || e.key === 'Backspace')) {
    e.preventDefault();
    if (e.key === 'Enter') void marks.finishArea();
    else marks.removeAreaPoint();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && !inField && marks.selected) {
    e.preventDefault();
    marks.deleteSelected();
  } else if (e.key === ' ' && !inField) {
    // Hold Space to pan with any tool.
    e.preventDefault();
    marks.spaceDown = true;
    document.body.classList.add('space-pan');
  } else if (mod && key === 'w') {
    e.preventDefault();
    if (focused.tab) requestCloseTab(focused.tab);
  } else if (mod && key === 'i' && !e.shiftKey) {
    e.preventDefault();
    setPaper(paper === 'invert' ? 'normal' : 'invert');
    toast(paper === 'invert' ? 'PDFs inverted: white on black (Ctrl+I to undo)' : 'PDFs back to normal colors');
  } else if (mod && e.shiftKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
    e.preventDefault();
    moveTab(e.key === 'PageUp' ? -1 : 1);
  } else if (mod && e.key === 'Tab') {
    e.preventDefault();
    const t = focused.tab;
    if (tabs.length && t) activate(tabs[(tabs.indexOf(t) + (e.shiftKey ? tabs.length - 1 : 1)) % tabs.length]);
  } else if (mod && key === 'h' && e.shiftKey) {
    // Flip the split between side by side and top / bottom.
    e.preventDefault();
    setSplit(splitDir === 'v' ? 'h' : 'v');
  } else if (mod && (key === 'h' || e.key === '2')) {
    e.preventDefault();
    if (docs.length) toggleSplit();
  } else if (e.key === 'F6' && panes.length > 1) {
    e.preventDefault();
    const next = panes[(panes.indexOf(focused) + 1) % panes.length];
    setFocused(next);
    next.scroller.focus();
  } else if (mod && key === 'f') {
    e.preventDefault();
    toggleSearch(true);
  } else if (mod && key === 'p') {
    e.preventDefault();
    openPrint();
  } else if (mod && e.shiftKey && key === 'd') {
    e.preventDefault();
    if (focused.tab) duplicateTab(focused.tab);
  } else if (mod && key === 'e') {
    e.preventDefault();
    openExtract();
  } else if (mod && key === 'g') {
    e.preventDefault();
    pageInput.focus();
  } else if (mod && (e.key === '=' || e.key === '+')) {
    e.preventDefault();
    viewer().zoomBy(1.25);
  } else if (mod && e.key === '-') {
    e.preventDefault();
    viewer().zoomBy(0.8);
  } else if (mod && e.key === '0') {
    e.preventDefault();
    viewer().fitWidth();
  } else if (mod && e.key === '1') {
    e.preventDefault();
    viewer().setZoom(1);
  } else if (mod && key === 'a' && !inField && d?.mode === 'grid') {
    e.preventDefault();
    viewer().selectAll();
  } else if (!mod && !e.altKey && !inField && TOOL_KEYS[key] && d) {
    e.preventDefault();
    selectTool(TOOL_KEYS[key]);
  } else if (e.key === 'F3') {
    e.preventDefault();
    gotoHit(e.shiftKey ? curHit - 1 : curHit + 1);
  } else if (e.key === 'Escape' && !inField) {
    if (d?.mode === 'grid' && d.selected.size) {
      d.selected.clear();
      viewer().refreshSelection();
    } else {
      if (!calibPanel.hidden) closeCalibration(false);
      else marks.escape();
    }
  } else if (mod && e.shiftKey && e.altKey && key === 'k') {
    // Hidden: kill a render worker to demonstrate crash recovery.
    api.crashAWorker();
    toast('Killed a render worker (it will be restarted).');
  }
});

window.addEventListener('keyup', (e) => {
  if (e.key === ' ') {
    marks.spaceDown = false;
    document.body.classList.remove('space-pan');
  }
});
window.addEventListener('blur', () => {
  marks.spaceDown = false;
  document.body.classList.remove('space-pan');
});

// Block the webview's own pinch/ctrl+wheel page zoom everywhere (the viewer handles it).
window.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false });

// ---------- windows: drag a tab out into its own window ----------
//
// A tab dragged out takes the file's unsaved markups and undo with it. If the file is
// open in several windows, every markup change is broadcast and applied in the others,
// and a save reloads the file everywhere. Each window tells the backend which files it
// has; opening (from Explorer or Open) a file another window has switches to that window.

const thisWindow = getCurrentWebviewWindow();
const isMainWindow = thisWindow.label === 'main';
/** Page to show when a tab that came from another window is first activated. */
const pendingPage = new Map<number, number>();
let publishedPaths = '';

function publishPaths() {
  const paths = [...new Set(docs.map((d) => d.path))];
  const key = paths.join('\n');
  if (key === publishedPaths) return;
  publishedPaths = key;
  api.setWindowPaths(paths).catch(() => {});
}

/** Paths (of `paths`) that another window has open -> that window's label. */
async function inOtherWindows(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const mine = new Set(docs.map((d) => d.path.toLowerCase()));
  await Promise.all(
    paths
      .filter((p) => !mine.has(p.toLowerCase()))
      .map(async (p) => {
        const label = await api.windowWithPath(p).catch(() => null);
        if (label) out.set(p, label);
      }),
  );
  return out;
}

interface Handoff {
  files: {
    path: string;
    marks?: DocMarks;
    tabs: { page: number; mode: Mode; zoom: number; fit: boolean; thumb: number; active: boolean }[];
  }[];
}

/** Moves a tab to another window (the one under the screen point, else a new window
 *  there), with the file's unsaved markups and undo. If the file stays open here too,
 *  the windows keep each other up to date. */
async function moveToWindow(tab: Tab, screenX: number, screenY: number, newWindow = false) {
  marks.commitEdit();
  marks.commitTextEdit();
  marks.cancelDraft();
  const info = tab.info;
  const mine = [tab];
  const h: Handoff = {
    files: [
      {
        path: info.path,
        marks: info.marks,
        tabs: mine.map((t) => {
          const p = panes.find((x) => x.tab === t);
          const st = p?.views.get(t.key) ?? panes.map((x) => x.views.get(t.key)).find(Boolean);
          return {
            page: p ? p.viewer.currentPage() : 0,
            mode: st?.mode ?? 'scroll',
            zoom: st?.zoom ?? 1,
            fit: st?.fit ?? true,
            thumb: st?.thumb ?? 220,
            active: t === tab,
          };
        }),
      },
    ],
  };
  const payload = JSON.stringify(h);
  const dpr = window.devicePixelRatio || 1;
  const [x, y] = [screenX * dpr, screenY * dpr];
  try {
    const target = newWindow ? null : await api.windowAt(x, y);
    if (target) await api.sendTabs(target, payload);
    else {
      if (tabs.length === 1) {
        toast('This is the only tab in this window. Drag it onto another window to move it there.');
        return;
      }
      await api.tearOff(payload, x, y);
    }
  } catch (err) {
    toast(`Could not move the tab to another window: ${err}`, true);
    return;
  }
  // The other window has it now: close the tab here without asking about its markups.
  if (tabsOf(info).length === 1) {
    if (info.marks) info.marks = { markups: [], edits: [], undo: [], redo: [], dirty: false };
    if (marks.selected?.info === info) marks.selected = null;
  }
  closeTab(tab);
}

// ----- keeping windows that have the same file in step -----

let applyingRemote = false;

/** Tells other windows about this file's markups (they apply them if they have the file). */
function broadcastMarks(info: DocInfo) {
  if (applyingRemote) return;
  const mk = info.marks;
  if (!mk) return;
  void emit('marks-sync', { from: thisWindow.label, path: info.path, markups: mk.markups, edits: mk.edits, dirty: mk.dirty });
}

const docByPath = (path: string) => docs.find((d) => d.path.toLowerCase() === path.toLowerCase());

thisWindow.listen<{ from: string; path: string; markups: Markup[]; edits: TextEditM[]; dirty: boolean }>('marks-sync', (e) => {
  const m = e.payload;
  if (m.from === thisWindow.label) return;
  const d = docByPath(m.path);
  if (!d) return;
  applyingRemote = true;
  try {
    marks.applyRemote(d, m.markups, m.edits ?? [], m.dirty);
  } finally {
    applyingRemote = false;
  }
  renderTabs();
  updateToolbar();
}).catch(() => {});

thisWindow.listen<{ from: string; path: string; written: string }>('doc-saved', async (e) => {
  const m = e.payload;
  if (m.from === thisWindow.label) return;
  const d = docByPath(m.path);
  // Saved into the same file: reload it here. (A copy saved elsewhere leaves this file as it was.)
  if (!d || m.written.toLowerCase() !== m.path.toLowerCase()) return;
  try {
    const info = await api.openDoc(m.written);
    info.labels = d.labels?.length === info.pages.length ? d.labels : new Array(info.pages.length).fill(null);
    marks.clearSaved(d);
    replaceDoc(d, info);
    scheduleLabels(info);
  } catch (err) {
    toast(`Could not reload ${d.name} after it was saved in another window: ${err}`, true);
  }
}).catch(() => {});

/** Tabs handed over by another window. */
async function receiveTabs(h: Handoff) {
  let first: Tab | null = null;
  for (const f of h.files) {
    const [d] = await loadDocs([f.path]);
    if (!d) continue;
    if (!docs.includes(d)) docs.push(d);
    if (f.marks && (f.marks.markups.length || f.marks.edits?.length || f.marks.undo.length)) d.marks = f.marks;
    for (const v of f.tabs) {
      const t = newTab(d);
      tabs.push(t);
      const st = focused.stateFor(t);
      Object.assign(st, { mode: v.mode, zoom: v.zoom, fit: v.fit, thumb: v.thumb });
      pendingPage.set(t.key, v.page);
      if (v.active || !first) first = v.active ? t : (first ?? t);
    }
  }
  renderTabs();
  updateToolbar();
  if (first) activate(first);
}

thisWindow.listen<string>('receive-tabs', (e) => {
  try {
    void receiveTabs(JSON.parse(e.payload) as Handoff);
  } catch {
    /* ignore a malformed handoff */
  }
}).catch(() => {});

// Another window was asked to open a file this one has: show it.
thisWindow.listen<string>('focus-path', (e) => {
  const d = docs.find((x) => x.path.toLowerCase() === e.payload.toLowerCase());
  const t = d ? tabFor(d) : null;
  if (t) activate(t);
}).catch(() => {});

// ---------- drag & drop, "open with", second instance ----------

const overlay = $('drop-overlay');
getCurrentWebview()
  .onDragDropEvent((e) => {
    const p = e.payload;
    if (p.type === 'enter' || p.type === 'over') overlay.hidden = false;
    else if (p.type === 'leave') overlay.hidden = true;
    else if (p.type === 'drop') {
      overlay.hidden = true;
      openPaths(p.paths);
    }
  })
  .catch(() => {});

thisWindow.listen<string[]>('open-files', (e) => openPaths(e.payload)).catch(() => {});

// Update checks, start-up files and the feedback outbox belong to the main window.
if (isMainWindow) initUpdates(toast);
renderProps();

focused.el.classList.add('focused');
focused.renderHead();
updateToolbar();
if (isMainWindow) {
  api.initialFiles().then((files) => {
    if (files.length) openPaths(files);
  });
} else {
  api.takeHandoff().then((p) => {
    if (p) void receiveTabs(JSON.parse(p) as Handoff);
  });
}

// ---------- request a feature ----------

const featureDlg = $<HTMLDialogElement>('feature-dialog');
const featureText = $<HTMLTextAreaElement>('feature-text');
const featureName = $<HTMLInputElement>('feature-name');
const featureEmail = $<HTMLInputElement>('feature-email');
const featureErr = $('feature-error');
const featureSend = $<HTMLButtonElement>('feature-send');
const remembered = (k: string) => {
  try {
    return localStorage.getItem(k) ?? '';
  } catch {
    return '';
  }
};
const featureCount = () => ($('feature-count').textContent = `${featureText.value.length} / 5000`);
featureText.addEventListener('input', featureCount);
featureDlg.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') e.stopPropagation(); // typing must not trigger app shortcuts
});

// Only shown in builds that know where to send requests (FEEDBACK_URL).
$('btn-feature').hidden = !feedbackConfigured();
$('btn-feature').onclick = () => {
  featureErr.textContent = '';
  featureName.value ||= remembered('qfp.name');
  featureEmail.value ||= remembered('qfp.email');
  featureCount();
  featureDlg.showModal();
  featureText.focus();
};

featureSend.onclick = async (e) => {
  e.preventDefault();
  const text = featureText.value.trim();
  if (text.length < 3) {
    featureErr.textContent = 'Please describe the feature you would like.';
    return featureText.focus();
  }
  if (featureEmail.value.trim() && !featureEmail.checkValidity()) {
    featureErr.textContent = 'That email address doesn\'t look right (or leave it empty).';
    return featureEmail.focus();
  }
  if (!feedbackConfigured()) {
    featureErr.textContent = 'Sending requests isn\'t set up in this version yet.';
    return;
  }
  featureErr.textContent = '';
  featureSend.disabled = true;
  featureSend.textContent = 'Sending…';
  try {
    localStorage.setItem('qfp.name', featureName.value.trim());
    localStorage.setItem('qfp.email', featureEmail.value.trim());
  } catch {
    /* ignore */
  }
  try {
    await sendFeatureRequest(text, featureName.value, featureEmail.value);
    featureText.value = '';
    featureDlg.close();
    toast('Thanks! Your request was sent.');
  } catch (err) {
    if (err instanceof OfflineError) {
      featureText.value = '';
      featureDlg.close();
      toast("Couldn't reach the server right now: your request is saved and will be sent automatically next time Quick Fast PDF starts.");
    } else {
      featureErr.textContent = `Couldn't send it: ${err instanceof Error ? err.message : err}`;
    }
  } finally {
    featureSend.disabled = false;
    featureSend.textContent = 'Send';
  }
};

// Requests written while offline go out a little after start-up.
setTimeout(() => {
  if (!isMainWindow) return;
  flushOutbox().then((n) => n && toast(`Sent ${n} saved feature request${n === 1 ? '' : 's'}.`));
}, 12000);
