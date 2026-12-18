# Quick Fast PDF

*(Formerly Easy Peasy PDF. Updating from it installs Quick Fast PDF, which then removes the old copy and keeps your settings.)*

A minimal, fast, crash-resistant desktop PDF viewer for big construction plan sets, with the
everyday markup and measuring tools, plus in-place edits of the drawing's own text.

Made by [US Frame Factory](https://usframefactory.com/), an on-demand manufacturer of cold-formed steel framing.
Website and download: [quickfastpdf.com](https://www.quickfastpdf.com).

## What it does

- **Opens huge, heavy vector plan PDFs fast** – pages are rendered as 512 px tiles, only for
  what's on screen, by a pool of separate render processes.
- **Never takes the window down** – PDFium runs in worker processes (the same exe started with
  `--render-worker`). If a worker crashes or hangs on a bad page (>120 s), it's killed and
  restarted, the job is retried once, and only that tile shows an error.
- **Combine PDFs** – the toolbar button next to Extract: lists the open files (add more with
  "Add PDFs…"), reorder them, optionally pick pages per file (e.g. `1-3, 7`), and save one new
  PDF. Sheet names (page labels) from the sources are kept; the result opens in a new tab.
- **Tabs** – open several files at once: multi-select in the Open dialog, drag-and-drop onto the
  window, or "Open with" / double-click a `.pdf` (a second launch adds tabs to the running window).
- **Views** – continuous scroll, two-up, thumbnail grid.
- **Split screen** – Ctrl+H (or Ctrl+2) splits the window side by side; Ctrl+Shift+H flips to
  top / bottom. Each pane shows any open file (click a tab to put it in the focused pane), with its
  own zoom and position; drag the divider to resize, F6 switches panes.
- **Sheet names** – the grid shows each sheet's number (e.g. `S-208 · 62`), and the page box takes
  a sheet number (`S-208`, `sd7a`) as well as a page number. Names come from the PDF's bookmarks or
  page labels when it has them, otherwise from the title block text (read in the background).
- **Zoom & pan** – the wheel scrolls; Ctrl+wheel or touchpad pinch zooms around the cursor; drag
  with the left mouse button (or middle button, in any view) to pan. Ctrl + / Ctrl − / Ctrl 0
  (fit width), Ctrl 1 (100 %).
- **Deep search** – every page's text is indexed in the background after a file opens. Search the
  current file or all open files; the results list shows file, page and a snippet; hits are
  highlighted on the sheet; click a result (or Enter / F3) to jump to it.
- **Extract sheets** – pick pages in the Grid view (click, Ctrl+click, Shift+click, Ctrl+A) or type a
  range like `1-3, 7`, then **Save As…**. The new PDF is made by copying the original pages, so the
  sheets stay vector (not images).

- **Rename sheets** – reads each sheet's number and title from its title block ("DWG TITLE",
  "SHEET TITLE", "Drawing Title" …, including two-line titles) and, after you check and edit them
  in a table, saves them into the PDF as page labels (`S-5A - FIRST FLOOR ANCHOR SCREW & HOLDOWN
  LOCATION PLAN`). Bluebeam shows page labels in its thumbnails; this app shows them in the grid,
  page box and search results.
- **Rotate pages** – this page, the pages selected in Grid, or all pages, clockwise or counter-
  clockwise; saved into the PDF.
- **Select text** – drag a box around text, Ctrl+C copies it.
- **Snapshot** – drag a box to copy that area (with any markups) to the clipboard as an image.
- **Themes and PDF colours** – the half-circle button on the toolbar: app theme (match Windows,
  light, dark, warm, high contrast) and PDF colours (normal, inverted white-on-black, dark grey,
  warm paper). Ctrl+I toggles inverted. Only the drawing is recoloured; markups keep their colours.
- **Tabs** – open files are tabs along the top of the window; drag them to reorder.
- **Edit text** – change the drawing's own text (not a markup on top): pick the Edit text tool (D),
  click a line of text, type, Enter (Esc cancels; clear it to delete the text). The change is
  previewed and written into the PDF on Save. In the file, only the instruction that drew that
  text is replaced; everything else on the sheet stays exactly as it was (tested pixel-identical
  outside the edit). The new text keeps the original font if it has every character you typed
  (fonts are often embedded with only the letters used on the sheet); otherwise the closest
  standard font (Helvetica / Times / Courier, bold / italic to match) at the same position, size,
  angle and colour. Text inside grouped blocks (some title blocks / symbols) and hidden OCR text
  can't be edited.
- **Markups** – pen, highlighter, rectangle, ellipse, text box and callout (arrow + text), from the
  tool rail on the left (one-key shortcuts: V pan, X select text, G snapshot, D edit text, P pen, H highlight,
  R rectangle, E ellipse, T text, C callout, M measure, A area, K calibrate). The properties bar shows the
  style of the current tool or selected markup: colour swatches + colour picker, line width,
  font (Helvetica / Times / Courier), bold / italic / underline, text size, opacity. Pan tool: click a markup to select,
  drag to move, Delete to remove, double-click a text box to edit. Ctrl+Z / Ctrl+Y undo / redo.
- **Measure** – set the page scale from presets (1/8" = 1'-0", 1" = 20', …) or calibrate by
  clicking both ends of a known dimension (the calibration panel doesn't block panning / zooming,
  so you can double-check the line); then click two points (or drag) to measure. Number formats: 148.1in, 148⅛in,
  12.34ft, 12⅜ft, 12'4.1", 12'4⅛". Shift keeps lines at 0/45/90°. Scales are remembered per file.
- **Area** – click the corners of a room or region; click the first corner again, double-click or
  press Enter to close it (Backspace removes the last corner, Esc cancels). The shape is shaded and
  labelled with its area using the page scale: sq ft (whole or 0.1), sq in, sq yd, m² or acres.
- **Several windows** – drag a tab down off the tab bar (or out of the window) to open it in its
  own window, e.g. on a second monitor; drop it on another window to move it there. Right-click a
  tab → Move to new window does the same. Its unsaved markups and undo history go with it. The same
  file can be open in several windows (Duplicate tab, then drag the copy out): every markup change
  shows up live in the other windows, and saving in one reloads the file in all of them.
- **Tab groups** – like Chrome: right-click a tab → Add tab to new group (named after the file's
  folder, usually the job), then add the job's other sets (Arch, Structural, Specs…). Right-click
  the group's label to rename it, pick a colour, open more PDFs into it, ungroup or close it; click
  the label to collapse / expand it. Drag a tab into or out of a group. Groups are remembered: the
  Groups button in the toolbar lists them, so a closed group (or one from yesterday) opens again
  with one click.
- **Same file in several tabs** – right-click a tab → Duplicate tab (Ctrl+Shift+D) to open the
  file again in its own tab, e.g. the floor plan and a detail sheet of one set side by side in
  tabs. Each tab keeps its own page and zoom; markups, text edits, undo and Save are shared, so a
  change in one tab shows in the other. Closing a tab only closes the file with its last tab.
- **Print** – the printer button or Ctrl+P: all pages, the current page, selected pages or a
  range, with unsaved markups drawn in. Standard quality suits letter / tabloid; High is for
  large-format plots. Paper orientation follows the sheets; paper size, printer and copies are
  picked in the system print window.
- **Save** – Ctrl+S writes the markups into the PDF as standard annotations (Square, Circle, Ink,
  FreeText, Line, Polygon) that Bluebeam and Acrobat show and can edit; Ctrl+Shift+S saves a copy. It's an
  *incremental* save: the original bytes are kept and only the new annotations and their pages are
  appended, so stamped/digitally-signed sets keep a valid signature. You're asked before closing
  with unsaved markups.

- **Request a feature** – the lightbulb at the bottom of the tool rail opens a box to describe a
  feature (plus optional name / email); it's emailed to pdf@usframefactory.com. If the PC is
  offline it's kept and sent on a later start. See *Feature requests (email)* below.

### Keyboard

| Keys | Action |
| --- | --- |
| Ctrl+O | Open PDFs |
| Ctrl+H or Ctrl+2 / Ctrl+Shift+H / F6 | Split on/off / flip orientation / switch pane |
| Ctrl+G | Go to page or sheet number |
| Ctrl+S / Ctrl+Shift+S | Save markups into the PDF / Save As |
| Ctrl+Z / Ctrl+Y, Delete | Undo / redo, delete selected markup |
| Esc / hold Space | Finish or cancel, back to Pan / pan with any tool |
| Ctrl+C | Copy selected text |
| Ctrl+W / Ctrl+Tab | Close tab / next tab |
| Ctrl+Shift+PgUp / PgDn, or drag a tab | Move the tab left / right |
| Ctrl+I | Invert PDF colours (white on black) |
| Ctrl+F, Enter / Shift+Enter, F3 | Search, next / previous hit |
| Ctrl+E | Extract sheets |
| Ctrl + / − / 0 / 1 | Zoom in / out / fit width / 100 % |
| Ctrl+A, Esc (Grid) | Select all / clear selection |

## Download (Windows)

Latest installer: **[QuickFastPDF-setup.exe](https://github.com/US-Frame-Factory/easy-peasy-pdf/releases/latest/download/QuickFastPDF-setup.exe)**
(installs for the current user, no admin needed, registers "Open with" for `.pdf`).
An `.msi` for per-machine installs is on the [Releases](https://github.com/US-Frame-Factory/easy-peasy-pdf/releases) page.

## Updates

The app checks for a new version a few seconds after it starts (and every 4 hours), and shows an
**Update & restart** bar when one is out. Click the version number at the top right to check by hand.

Updates are published from GitHub Releases and are signed: the app only installs packages signed
with the project's update key (its public half is in `src-tauri/tauri.conf.json`).

**To ship a new version:** Actions → *Windows build* → *Run workflow*. Optionally type a version
(e.g. `0.2.0`; empty = `<major>.<minor>.<run number>` from tauri.conf.json) and release notes. The workflow builds the installers and
publishes a release; installed copies offer the update within a few hours (or on next start).

**One-time setup:** add the private update key as repository secrets
(*Settings → Secrets and variables → Actions*): `TAURI_SIGNING_PRIVATE_KEY` (the key file's
contents) and, if the key has one, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Without the secret the
workflow still publishes installers, but those releases can't be delivered as in-app updates.
Keep a backup of the key: if it's lost, installed copies can't verify new updates and everyone must
reinstall once from a build with a new key.

## Feature requests (email)

Requests from the lightbulb button are emailed to **pdf@usframefactory.com** by a small Vercel
function in [`feedback-api/`](feedback-api/api/feature-request.js), using
[Resend](https://resend.com) to send the email. No keys are inside the app; the app only knows
the function's URL. The function checks the input, limits each computer to a few requests per
10 minutes, and sets Reply-To to the requester's email when they give one.

One-time setup:

1. **Resend:** sign up (free tier: 3,000 emails/month) and create an API key. To send *from* an
   `@usframefactory.com` address, add the domain in Resend and add the DNS records it shows.
   Without that, sign up to Resend *as pdf@usframefactory.com*: its test sender can deliver only
   to the account's own address, which is all this needs.
2. **Vercel:** *Add New → Project*, import this repo, set **Root Directory** to `feedback-api`
   (framework: Other) and deploy. Under *Settings → Environment Variables* add
   `RESEND_API_KEY` (the key), `FEEDBACK_TO` = `pdf@usframefactory.com`, and (once the domain is
   verified) `FEEDBACK_FROM` = `Quick Fast PDF <feedback@usframefactory.com>`; then redeploy.
3. The app sends to `https://easy-peasy-pdf-feedback-api.vercel.app/api/feature-request`
   (`DEFAULT_ENDPOINT` in `src/feedback.ts`). To point it elsewhere without a code change, set the
   GitHub Actions variable `FEEDBACK_URL`; the next release build uses it.
   (The app is allowed to talk to `*.vercel.app`; a custom domain needs adding to the CSP in
   `tauri.conf.json`.)

Local builds read the URL from `VITE_FEEDBACK_URL`. Without it the button still opens but says
sending isn't set up.

## Website

quickfastpdf.com lives in [`site/`](site/README.md) (Astro, deployed on Vercel).

## Windows code signing

Releases are signed with **Azure Artifact Signing** (formerly Trusted Signing) as
**US Frame Factory**, which removes the "Windows protected your PC" warning. Account
`usframefactory-signing` (East US), certificate profile `quickfastpdf` (change with the
`AZURE_SIGNING_PROFILE` repo variable). The release workflow signs when these repo secrets
exist: `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID` (an App Registration with the
*Artifact Signing Certificate Profile Signer* role on the signing account). Tauri runs
`artifact-signing-cli` on every .exe/.msi it builds, and the workflow checks the signatures
before publishing.

## Development

Prerequisites: Node 20+, Rust (stable), and the
[Tauri 2 system dependencies](https://v2.tauri.app/start/prerequisites/) for your OS
(on Windows: WebView2 – preinstalled on Windows 10/11 – and the MSVC build tools).

```sh
npm install
npm run fetch-pdfium      # downloads the pinned PDFium build into src-tauri/pdfium/
npx tauri dev             # run the app with hot reload
npx tauri build           # release build + installers (src-tauri/target/release/bundle/)
```

PDFium comes from [bblanchon/pdfium-binaries](https://github.com/bblanchon/pdfium-binaries),
pinned in `scripts/fetch-pdfium.mjs` (`chromium/8125`, the API version `pdfium-render`'s
`pdfium_latest` feature targets). The binary is git-ignored and bundled as a Tauri resource. At
runtime the app looks for it in `resource_dir/pdfium/`, next to the exe, then `src-tauri/pdfium/`.

### Headless benchmark

```sh
src-tauri/target/release/quick-fast-pdf --bench path/to/plans.pdf [workers]
```

Runs the real pool + worker processes and prints open time, first-page tile times, deep-zoom
tile time, placeholder/thumbnail time for every page, text indexing, find, extract, and a
crash-recovery check. `EPP_WORKERS=n` overrides the worker count in the app
(default: CPU cores − 1, between 1 and 4).

## How it's built

- **Tauri 2** (Rust) + plain TypeScript + Vite, no UI framework.
- **PDFium** via [`pdfium-render`](https://crates.io/crates/pdfium-render) (BSD/Apache licensed).
- `src-tauri/src/worker.rs` – render worker process: line-delimited JSON requests on stdin; framed
  responses on stdout (`u32` header length, JSON header, `u32` body length, body). Keeps LRUs of
  ~6 open documents and ~6 loaded pages.
- `src-tauri/src/pool.rs` – worker pool and job queues: interactive (info/find/extract) first, then
  tiles LIFO (newest = on screen; capped at 64, older ones fail as "stale" and the viewer re-asks
  if they're still visible), then background text indexing (never on all workers at once).
  A watchdog kills workers that run a job for more than 120 s.
- `src-tauri/src/lib.rs` – Tauri commands, the in-memory search index, and the async `tile:` URI
  scheme (`{doc}/{page}/{scale_milli}/{tx}/{ty}` → uncompressed 32-bit BMP, which PDFium's BGRA
  output maps onto with no encoding cost).
- `src-tauri/src/pdfwrite.rs` – writes markups as annotations with their own appearance streams in
  a minimal incremental update (lopdf); `annotate.rs` runs it in a separate `--save-markups`
  process (PDFium incremental save as fallback).
- `src-tauri/src/textedit.rs` – in-place text edits: PDFium finds the text object; its drawing
  instruction is located in the decoded page content (lopdf), removed (or made invisible if later
  text continues from it), and the new text is drawn at the same matrix; only the page dictionary
  and one new content stream are appended.
- `src/markup.ts`, `src/measure.ts` – tools, SVG overlay per page, undo, scales and formats.
- `src/viewer.ts` – virtualized layout. Only pages near the viewport are in the DOM and only
  visible tiles are requested. Each page has a one-tile low-res placeholder (also the grid
  thumbnail); the render scale is zoom × devicePixelRatio rounded up to √2 steps (max 16 px/pt).
  Tiles are positioned in % of the page so the old layer stretches while a new zoom level loads.

Debug aid: Ctrl+Shift+Alt+K kills a render worker so you can watch the app recover.
