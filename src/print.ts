// Printing: pages are rendered at print resolution (with unsaved markups drawn on top)
// into a hidden container that is the only thing visible to the print stylesheet, then
// the system print dialog is opened (paper, printer, copies are chosen there).

import type { DocInfo } from './api';
import { renderImage } from './markup';
import { formatRanges, parseRanges } from './ranges';

export interface PrintHost {
  active(): { info: DocInfo; selected: Set<number> } | null;
  currentPage(): number;
  toast(msg: string, err?: boolean): void;
}

/** Long edge in pixels: ~200 dpi on 17" paper, ~180 dpi on a 36" plot. */
const LONG_EDGE = { standard: 3400, high: 6600 } as const;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let host: PrintHost;
let busy = false;
let cancelled = false;
let urls: string[] = [];

function clearPrintRoot() {
  $('print-root').textContent = '';
  for (const u of urls) URL.revokeObjectURL(u);
  urls = [];
  $('print-page-style')?.remove();
}

export function initPrint(h: PrintHost) {
  host = h;
  const dlg = $<HTMLDialogElement>('print-dialog');
  const range = $<HTMLInputElement>('print-range');
  range.addEventListener('focus', () => {
    $('print-dialog').querySelector<HTMLInputElement>('input[value="range"]')!.checked = true;
  });
  range.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      $('print-go').click();
    }
  });
  $('print-go').addEventListener('click', (e) => {
    e.preventDefault();
    void run();
  });
  $('print-cancel').addEventListener('click', () => {
    cancelled = true;
  });
  dlg.addEventListener('close', () => {
    cancelled = true;
  });
  window.addEventListener('afterprint', clearPrintRoot);
}

export function openPrint() {
  const d = host.active();
  if (!d || busy) return;
  const n = d.info.pages.length;
  const cur = host.currentPage();
  const sel = [...d.selected].sort((a, b) => a - b);
  $('print-doc').textContent = `${d.info.name} (${n} page${n === 1 ? '' : 's'})`;
  $('print-current').textContent = `(${cur + 1})`;
  $('print-sel-row').hidden = sel.length === 0;
  $('print-sel').textContent = sel.length ? `(${formatRanges(sel)})` : '';
  const pending = (d.info.marks?.markups.length ?? 0) + (d.info.marks?.edits?.length ?? 0);
  $('print-marks-row').hidden = pending === 0;
  const pick = sel.length > 1 ? 'selected' : 'all';
  $('print-dialog').querySelector<HTMLInputElement>(`input[name="print-pages"][value="${pick}"]`)!.checked = true;
  $<HTMLInputElement>('print-range').value = '';
  $('print-status').textContent = '';
  $('print-error').textContent = '';
  $<HTMLButtonElement>('print-go').disabled = false;
  $<HTMLDialogElement>('print-dialog').showModal();
}

function chosenPages(info: DocInfo, selected: Set<number>): number[] {
  const mode = $('print-dialog').querySelector<HTMLInputElement>('input[name="print-pages"]:checked')?.value;
  const n = info.pages.length;
  switch (mode) {
    case 'current':
      return [host.currentPage()];
    case 'selected':
      return [...selected].sort((a, b) => a - b);
    case 'range':
      return parseRanges($<HTMLInputElement>('print-range').value, n);
    default:
      return Array.from({ length: n }, (_, i) => i);
  }
}

/** Turns a canvas a quarter turn (to fit a page of the other orientation). */
function rotated(c: HTMLCanvasElement): HTMLCanvasElement {
  const r = document.createElement('canvas');
  r.width = c.height;
  r.height = c.width;
  const ctx = r.getContext('2d')!;
  ctx.translate(r.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(c, 0, 0);
  return r;
}

const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('could not encode the page'))), 'image/png'));

async function run() {
  const d = host.active();
  if (!d || busy) return;
  const status = $('print-status');
  const errEl = $('print-error');
  errEl.textContent = '';
  let pages: number[];
  try {
    pages = chosenPages(d.info, d.selected);
  } catch (err) {
    errEl.textContent = String(err instanceof Error ? err.message : err);
    return;
  }
  if (!pages.length) {
    errEl.textContent = 'No pages to print.';
    return;
  }
  const info = d.info;
  const withMarks = !$('print-marks-row').hidden && $<HTMLInputElement>('print-marks').checked;
  const longEdge = LONG_EDGE[$<HTMLSelectElement>('print-quality').value as keyof typeof LONG_EDGE] ?? LONG_EDGE.standard;
  // Paper orientation follows most of the pages; the others are turned to fit.
  const landscape = pages.filter((p) => info.pages[p][0] > info.pages[p][1]).length * 2 >= pages.length;

  busy = true;
  cancelled = false;
  $<HTMLButtonElement>('print-go').disabled = true;
  clearPrintRoot();
  const root = $('print-root');
  const slots = pages.map(() => {
    const div = document.createElement('div');
    div.className = 'pp';
    root.appendChild(div);
    return div;
  });
  let done = 0;
  status.textContent = `Preparing page 1 of ${pages.length}…`;
  try {
    let next = 0;
    const worker = async () => {
      while (next < pages.length && !cancelled) {
        const i = next++;
        const p = pages[i];
        const [pw, ph] = info.pages[p];
        const scale = Math.min(longEdge / Math.max(pw, ph), 12);
        let canvas = await renderImage(info, p, scale, [0, 0, pw, ph], withMarks);
        if (pw > ph !== landscape && pw !== ph) canvas = rotated(canvas);
        const url = URL.createObjectURL(await toBlob(canvas));
        urls.push(url);
        const img = new Image();
        img.src = url;
        img.alt = `Page ${p + 1}`;
        await img.decode();
        slots[i].appendChild(img);
        done++;
        status.textContent = `Preparing page ${Math.min(done + 1, pages.length)} of ${pages.length}…`;
      }
    };
    await Promise.all([worker(), worker()]);
    if (cancelled) {
      clearPrintRoot();
      return;
    }
    const style = document.createElement('style');
    style.id = 'print-page-style';
    style.textContent = `@page { size: ${landscape ? 'landscape' : 'portrait'}; margin: 0.25in; }`;
    document.head.appendChild(style);
    status.textContent = '';
    $<HTMLDialogElement>('print-dialog').close();
    // Let the dialog close before the print window takes over.
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50)));
    window.print();
  } catch (err) {
    clearPrintRoot();
    errEl.textContent = `Could not prepare the pages: ${err}`;
    status.textContent = '';
  } finally {
    busy = false;
    $<HTMLButtonElement>('print-go').disabled = false;
  }
}
