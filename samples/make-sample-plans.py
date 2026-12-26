"""A fictional 90-sheet plan set (36x24) with title blocks, for the tutorial video."""
import math, random, sys
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor

W, H = 2592, 1728
out = sys.argv[1]
ink = HexColor('#111111')
grey = HexColor('#777777')

disc = [('A', 'ARCHITECTURAL', 30), ('S', 'STRUCTURAL', 18), ('M', 'MECHANICAL', 14), ('E', 'ELECTRICAL', 14), ('P', 'PLUMBING', 14)]
titles = {
    'A': ['FIRST FLOOR PLAN', 'SECOND FLOOR PLAN', 'ROOF PLAN', 'REFLECTED CEILING PLAN', 'EXTERIOR ELEVATIONS', 'BUILDING SECTIONS', 'WALL SECTIONS', 'ENLARGED PLANS', 'DOOR SCHEDULE', 'INTERIOR ELEVATIONS'],
    'S': ['FOUNDATION PLAN', 'SECOND FLOOR FRAMING', 'ROOF FRAMING', 'TYPICAL DETAILS', 'SHEAR WALL PLAN', 'CONNECTION DETAILS'],
    'M': ['FIRST FLOOR HVAC', 'SECOND FLOOR HVAC', 'MECHANICAL SCHEDULES', 'MECHANICAL DETAILS'],
    'E': ['FIRST FLOOR LIGHTING', 'SECOND FLOOR LIGHTING', 'POWER PLAN', 'PANEL SCHEDULES'],
    'P': ['FIRST FLOOR PLUMBING', 'SECOND FLOOR PLUMBING', 'RISER DIAGRAMS', 'PLUMBING DETAILS'],
}
sheets = [('A-001', 'COVER SHEET & SHEET INDEX')]
for code, name, n in disc:
    t = titles[code]
    for i in range(n if code != 'A' else n - 1):
        num = f'{code}-{(i // 10 + 1)}{(i % 10 + 1):02d}' if code == 'A' else f'{code}-{(i // 9 + 1)}{(i % 9 + 1):02d}'
        sheets.append((num, t[i % len(t)] + ('' if i < len(t) else f' - AREA {chr(65 + i // len(t))}')))
sheets = sheets[:90]
# Make sure the sheets used on screen exist with clear names
fixed = {1: ('A-101', 'FIRST FLOOR PLAN'), 2: ('A-102', 'SECOND FLOOR PLAN'), 5: ('A-301', 'BUILDING SECTIONS')}
for k, v in fixed.items():
    sheets[k] = v
s201 = next(i for i, s in enumerate(sheets) if s[0].startswith('S-'))
sheets[s201 + 1] = ('S-201', 'SECOND FLOOR FRAMING')

c = canvas.Canvas(out, pagesize=(W, H))
c.setTitle('Riverside Community Center - sample set')

def titleblock(num, title):
    c.setStrokeColor(ink); c.setLineWidth(4); c.rect(36, 36, W - 72, H - 72)
    x0 = W - 36 - 300
    c.setLineWidth(2); c.line(x0, 36, x0, H - 36)
    c.setFillColor(ink)
    c.setFont('Helvetica-Bold', 26); c.drawString(x0 + 20, H - 90, 'SAMPLE ARCHITECTS')
    c.setFont('Helvetica', 13); c.drawString(x0 + 20, H - 112, '123 Example Street, Anytown')
    c.setFont('Helvetica', 12); c.drawString(x0 + 20, H - 170, 'PROJECT')
    c.setFont('Helvetica-Bold', 17); c.drawString(x0 + 20, H - 196, 'RIVERSIDE COMMUNITY CENTER')
    c.setFont('Helvetica', 13); c.drawString(x0 + 20, H - 216, 'SAMPLE SET - NOT FOR CONSTRUCTION')
    for k, (d, r) in enumerate([('01/15', 'ISSUED FOR PERMIT'), ('02/03', 'ADDENDUM 1')]):
        c.setFont('Helvetica', 12); c.drawString(x0 + 20, H - 280 - k * 20, f'{k + 1}   {d}   {r}')
    c.line(x0, 330, W - 36, 330); c.line(x0, 190, W - 36, 190)
    c.setFont('Helvetica', 12); c.drawString(x0 + 20, 300, 'DRAWING TITLE')
    c.setFont('Helvetica-Bold', 22)
    words = title.split(' '); line = ''; y = 268
    for w in words:
        if c.stringWidth(line + ' ' + w, 'Helvetica-Bold', 22) > 260:
            c.drawString(x0 + 20, y, line.strip()); y -= 26; line = ''
        line += ' ' + w
    c.drawString(x0 + 20, y, line.strip())
    c.setFont('Helvetica', 12); c.drawString(x0 + 20, 165, 'SHEET NUMBER')
    c.setFont('Helvetica-Bold', 64); c.drawString(x0 + 20, 80, num)

def plan(seed, level=1):
    r = random.Random(seed)
    ox, oy, pw, ph = 240, 300, 1728, 1060
    cols = [ox + pw * k / 4 for k in range(5)]
    rows = [oy + ph * k / 2 for k in range(3)]
    c.setStrokeColor(grey); c.setLineWidth(1); c.setDash(18, 8)
    for k, x in enumerate(cols):
        c.line(x, oy - 120, x, oy + ph + 120)
    for y in rows:
        c.line(ox - 120, y, ox + pw + 120, y)
    c.setDash()
    c.setFillColor(ink); c.setStrokeColor(ink)
    for k, x in enumerate(cols):
        c.circle(x, oy + ph + 150, 26); c.setFont('Helvetica-Bold', 24); c.drawCentredString(x, oy + ph + 142, str(k + 1))
    for k, y in enumerate(rows):
        c.circle(ox - 150, y, 26); c.drawCentredString(ox - 150, y - 8, 'ABC'[k])
    # dimensions
    c.setLineWidth(1)
    yd = oy + ph + 80
    c.line(cols[0], yd, cols[-1], yd)
    for x in cols:
        c.line(x - 8, yd - 8, x + 8, yd + 8)
    c.setFont('Helvetica', 18)
    for a, b in zip(cols, cols[1:]):
        c.drawCentredString((a + b) / 2, yd + 8, "24'-0\"")
    # exterior walls
    c.setLineWidth(9); c.rect(ox, oy, pw, ph)
    c.setLineWidth(2); c.rect(ox + 14, oy + 14, pw - 28, ph - 28)
    # interior walls and rooms
    names = ['LOBBY', 'OFFICE', 'MEETING', 'STORAGE', 'MECH.', 'MULTIPURPOSE', 'RESTROOM', 'KITCHEN', 'CLASSROOM', 'LOUNGE']
    c.setLineWidth(5)
    xs = [ox] + sorted(r.sample(range(int(ox + 260), int(ox + pw - 260), 40), 3)) + [ox + pw]
    mid = oy + ph * (0.45 + r.random() * 0.1)
    c.line(ox, mid, ox + pw, mid)
    for x in xs[1:-1]:
        c.line(x, oy, x, oy + ph)
    rid = 100 * level + 1
    for (a, b) in zip(xs, xs[1:]):
        for (y0, y1) in [(oy, mid), (mid, oy + ph)]:
            nm = r.choice(names)
            c.setFont('Helvetica-Bold', 22); c.drawCentredString((a + b) / 2, (y0 + y1) / 2 + 6, nm)
            c.setFont('Helvetica', 16); c.drawCentredString((a + b) / 2, (y0 + y1) / 2 - 18, str(rid)); rid += 1
            # door
            dx = a + 40 + r.random() * max(10, (b - a - 140))
            c.setLineWidth(2); c.arc(dx, mid - 60, dx + 120, mid + 60, 0, 90) if y0 == oy else None
            c.setLineWidth(5)
    # furniture dots for richness
    c.setLineWidth(1.5)
    for k in range(int(18 + r.random() * 12)):
        x = ox + 60 + r.random() * (pw - 160); y = oy + 60 + r.random() * (ph - 160)
        c.rect(x, y, 60, 34)
    c.setFont('Helvetica-Bold', 26); c.drawString(ox - 120, oy - 190, '1   FLOOR PLAN')
    c.setFont('Helvetica', 16); c.drawString(ox - 80, oy - 214, "SCALE: 1/4\" = 1'-0\"")

def cover():
    c.setFont('Helvetica-Bold', 110); c.drawString(300, 1080, 'RIVERSIDE')
    c.drawString(300, 960, 'COMMUNITY CENTER')
    c.setFont('Helvetica', 34); c.drawString(304, 900, 'SAMPLE DRAWING SET - NOT FOR CONSTRUCTION')
    c.setFont('Helvetica-Bold', 24); c.drawString(304, 760, 'SHEET INDEX')
    c.setFont('Helvetica', 15)
    for k, (n, t) in enumerate(sheets):
        col, row = divmod(k, 30)
        c.drawString(304 + col * 560, 720 - row * 20, f'{n}   {t}')

def section(seed):
    r = random.Random(seed)
    ox, oy, pw = 260, 420, 1700
    c.setLineWidth(6); c.line(ox - 100, oy, ox + pw + 100, oy)
    for lv, h in enumerate([0, 420, 840]):
        c.setLineWidth(5); c.line(ox, oy + h, ox + pw, oy + h)
        c.setFont('Helvetica', 18); c.drawString(ox + pw + 30, oy + h + 6, ['FIRST FLOOR', 'SECOND FLOOR', 'ROOF'][lv])
    c.setLineWidth(8); c.line(ox, oy, ox, oy + 840); c.line(ox + pw, oy, ox + pw, oy + 840)
    c.setLineWidth(3)
    for k in range(1, 6):
        x = ox + pw * k / 6; c.line(x, oy, x, oy + 840)
    c.setLineWidth(4); c.line(ox - 60, oy + 840, ox + pw / 2, oy + 1060); c.line(ox + pw / 2, oy + 1060, ox + pw + 60, oy + 840)
    c.setFont('Helvetica-Bold', 26); c.drawString(ox - 100, oy - 120, '1   BUILDING SECTION')

for k, (num, title) in enumerate(sheets):
    titleblock(num, title)
    if k == 0:
        cover()
    elif 'SECTION' in title or 'ELEVATION' in title:
        section(k)
    else:
        plan(k, 2 if 'SECOND' in title else 1)
    c.showPage()
c.save()
print(len(sheets), 'sheets; S-201 at page', s201 + 2)
