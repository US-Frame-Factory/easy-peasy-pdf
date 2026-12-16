# Microsoft Store submission: Quick Fast PDF

Copy these into Partner Center (partner.microsoft.com → Apps and games → New product →
**EXE or MSI app**). Files referenced here are in this `store/` folder.

## 1. Product name
Quick Fast PDF

## 2. Packages (per release)

| Field | Value |
|---|---|
| Package URL | `https://www.quickfastpdf.com/downloads/0.10.0/QuickFastPDF-setup.exe` |
| Architecture | x64 |
| App type | EXE |
| Installer parameters (silent) | `/S` |
| Language | English (United States) |

- The Store needs a versioned link that doesn't redirect (GitHub release links redirect), so the
  installer is also hosted on the website: `site/public/downloads/<version>/QuickFastPDF-setup.exe`.
  For a new Store version, copy the new signed installer there, deploy, and update the URL.
- The installer is signed by **US Frame Factory** (Azure Artifact Signing) and installs per user,
  without admin rights. The app updates itself from GitHub releases.
- Installer return codes: leave the defaults.

## 3. Properties

| Field | Value |
|---|---|
| Category | Productivity |
| Subcategory | (none / Business) |
| Privacy policy URL | https://www.quickfastpdf.com/privacy |
| Website | https://www.quickfastpdf.com |
| Support contact | pdf@usframefactory.com |
| System requirements | Windows 10 version 1809 or later, or Windows 11; x64; 4 GB RAM recommended |
| Product declarations | Not designed for children; does not access, collect or transmit personal information except optional feature requests the user sends |

## 4. Age rating questionnaire
General tool, no user-generated content shared with others, no chat, no purchases, no
location. Expected rating: **3+ / Everyone**.

## 5. Pricing and availability
Free. All markets (or United States first if you prefer).

## 6. Store listing (English, United States)

### Short description (≤ 100 chars shown prominently)
Fast, free PDF viewer for big construction plan sets: jump to sheets, mark up, measure.

### Description
Quick Fast PDF is a free PDF viewer built for construction professionals and anyone who works with big drawing sets. It opens a 90-sheet, 30 MB plan set in a blink, and lets you move around it just as fast.

Jump straight to a sheet by typing its number (A-101, S-208…). Sheet numbers and titles are read from the title block, and you can rename pages with them in one step. Flip through a grid of every sheet, or split the window to compare a plan with its section.

Mark up with pen, highlighter, boxes, circles, text and callouts. Markups are saved as standard PDF annotations, so Bluebeam and Acrobat show them too, and digital signatures stay valid.

Measure from the drawing: pick the drawing scale or calibrate from a known dimension, then click two points. Lengths come out in feet-and-inches with fractions.

Light editing when you need it: fix a typo in the drawing's own text, rotate sheets, combine several PDFs into one set, pull sheets out into a new PDF, or copy a snapshot of any area into an email.

Easy on the eyes: dark, warm and high-contrast themes, and one keystroke (Ctrl+I) flips the drawing to white lines on black. Your markups keep their colours.

Search every open file at once, with every hit highlighted on the sheet.

Built to stay up: every sheet is drawn by its own background worker, so one odd page can't freeze or crash the app.

100% free, no account, no ads, no tracking. Your files never leave your computer.

Made by US Frame Factory, an on-demand manufacturer of cold-formed steel framing: https://usframefactory.com

### What's new in this version
Quick Fast PDF is now digitally signed by US Frame Factory.

### Product features (up to 20, one per line)
- Opens large plan sets in a fraction of a second
- Jump to any sheet by its sheet number
- Sheet names read from the title block; rename pages in one step
- Grid view of every sheet with sheet numbers
- Split screen: two sheets side by side
- Markups: pen, highlighter, rectangle, ellipse, text, callout
- Markups saved as standard PDF annotations (Bluebeam / Acrobat compatible)
- Measure with drawing scales or calibration, in feet and inches
- Edit the PDF's own text in place
- Rotate, extract and combine PDFs
- Snapshot any area to the clipboard
- Search across all open files
- Dark, warm and high-contrast themes; invert drawings with Ctrl+I
- Tabs for multiple files, drag to reorder
- Crash-resistant: one bad page never takes the app down
- Free, no account, no ads, no tracking

### Screenshots (PNG, 1400 × 900; first one is shown first)
1. `screenshots/1-markups-and-measure.png`: Mark up and measure right on the drawing
2. `screenshots/2-grid-of-sheets.png`: Every sheet at a glance, labelled by sheet number
3. `screenshots/3-split-screen.png`: Two sheets side by side
4. `screenshots/4-dark-mode-inverted.png`: Dark mode with the drawing inverted (Ctrl+I)

### Store logos
- 1:1 box art: `logos/boxart-1x1-1080.png` (1080 × 1080)
- 2:3 poster art: `logos/poster-2x3-720x1080.png` (720 × 1080)
- 1:1 app tile icon (if asked): `logos/logo-1x1-300.png` (300 × 300)

### Search terms (up to 7)
pdf viewer, construction, blueprint, plan sets, pdf markup, measure, drawings

### Copyright and trademark
© 2026 US Frame Factory

### Additional license terms
(leave empty: free to use)

## 7. Notes for certification (optional field)
Free PDF viewer. The installer (NSIS, per-user, signed by US Frame Factory) supports silent
install with /S. The app checks GitHub releases for updates and updates itself. No account or
sign-in needed. Test with any PDF (e.g. a multi-page drawing set).
