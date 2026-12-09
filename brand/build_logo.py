# Kidda-G logo: a speech bubble with a winking face ("kidda?" = "how's it going?") + clean wordmark.
import os, subprocess
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
OUT = os.environ.get('OUT', '.')
NAVY, SKY1, SKY2, BLUE = '#0f2a44', '#1a74e0', '#4fb3ff', '#1f8bff'

BUBBLE = 'M42 8H86A34 34 0 0 1 120 42V70A34 34 0 0 1 86 104H48L22 122L27 97A34 34 0 0 1 8 70V42A34 34 0 0 1 42 8Z'
def face(c):
    return (f'<circle cx="45" cy="50" r="8.5" fill="{c}"/>'
            f'<path d="M72 53Q82.5 41 93 53" fill="none" stroke="{c}" stroke-width="8.5" stroke-linecap="round"/>'
            f'<path d="M39 69Q64 93 89 69" fill="none" stroke="{c}" stroke-width="8.5" stroke-linecap="round"/>')

def mark(variant='color', bg=None, size=128):
    defs = f'<defs><linearGradient id="kgB" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{SKY2}"/><stop offset="1" stop-color="{SKY1}"/></linearGradient></defs>'
    bub_fill, face_c = ('url(#kgB)', '#fff') if variant == 'color' else ('#fff', SKY1) if variant == 'white' else (NAVY, '#fff')
    inner = f'<path d="{BUBBLE}" fill="{bub_fill}"/>{face(face_c)}'
    if bg:  # app icon: square gradient background, bubble scaled into the safe area
        defs = f'<defs><linearGradient id="kgI" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{SKY2}"/><stop offset="1" stop-color="{SKY1}"/></linearGradient></defs>'
        return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="{size}" height="{size}">{defs}<rect width="128" height="128" fill="url(#kgI)"/><g transform="translate(20 22) scale(.69)"><path d="{BUBBLE}" fill="#fff"/>{face(SKY1)}</g></svg>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="{size}" height="{size}">{defs}{inner}</svg>'

F = TTFont('bricolage800.ttf'); gs = F.getGlyphSet(); cmap = F.getBestCmap(); upm = F['head'].unitsPerEm; hm = F['hmtx']
def text_paths(s, size, track=-0.02):
    sc = size / upm; x = 0; out = []
    for ch in s:
        g = cmap[ord(ch)]; pen = SVGPathPen(gs); gs[g].draw(TransformPen(pen, (sc, 0, 0, -sc, x, 0)))
        out.append((ch, pen.getCommands())); x += hm[g][0] * sc + track * size
    return out, x - track * size

def wordmark(color=NAVY, accent=BLUE, with_mark=True, height=64):
    size = 72
    parts, w = text_paths('kidda-g', size)
    letters = ''.join(f'<path d="{d}" fill="{accent if ch == "-" else color}"/>' for ch, d in parts)
    if with_mark:
        m = f'<g transform="translate(0 2) scale(.66)"><defs><linearGradient id="kgW" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{SKY2}"/><stop offset="1" stop-color="{SKY1}"/></linearGradient></defs><path d="{BUBBLE}" fill="url(#kgW)"/>{face("#fff")}</g>'
        ox = 98
    else:
        m, ox = '', 0
    W = int(ox + w + 4)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} 90" height="{height}">{m}<g transform="translate({ox} 66)">{letters}</g></svg>'

files = {
  'logo-mark.svg': mark('color'), 'logo-mark-white.svg': mark('white'), 'logo-mark-navy.svg': mark('navy'),
  'icon-app.svg': mark(bg=True), 'wordmark.svg': wordmark(with_mark=False), 'logo.svg': wordmark(),
  'logo-white.svg': wordmark(color='#ffffff', accent=SKY2),
}
for n, s in files.items(): open(os.path.join(OUT, n), 'w').write(s)
for n, src in [('icon-512.png', 'icon-app.svg'), ('icon-192.png', 'icon-app.svg'), ('icon-180.png', 'icon-app.svg')]:
    px = n.split('-')[1].split('.')[0]
    subprocess.run(['rsvg-convert', '-w', px, '-h', px, os.path.join(OUT, src), '-o', os.path.join(OUT, n)], check=True)
subprocess.run(['rsvg-convert', '-w', '64', '-h', '64', os.path.join(OUT, 'logo-mark.svg'), '-o', os.path.join(OUT, 'favicon.png')], check=True)
print('ok')
