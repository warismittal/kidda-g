# Kidda-G brand builder: playful logo, icons, sticker packs and built-in animated GIF pack.
import math, os
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'img')  # run from brand/ with cut-*.png + bagel.ttf beside it
os.makedirs(f'{OUT}/stickers', exist_ok=True); os.makedirs(f'{OUT}/gifs', exist_ok=True)
NAVY = (15, 42, 68)
BAGEL = 'bagel.ttf'

def clean(img, open_px=5, min_area=4000):
    a = img.getchannel('A').point(lambda v: 255 if v > 40 else 0)
    opened = a.filter(ImageFilter.MinFilter(open_px)).filter(ImageFilter.MaxFilter(open_px))
    out = img.copy(); out.putalpha(ImageChops.multiply(img.getchannel('A'), opened))
    return out.crop(out.getchannel('A').point(lambda v: 255 if v > 20 else 0).getbbox())

duck = Image.open('cut-isnet-general-use.png').convert('RGBA'); duck = clean(duck, 3)
hug = clean(Image.open('cut-hug.png').convert('RGBA'), 5)
squad = Image.open('cut-squad.png').convert('RGBA')
squad = clean(squad.crop((0, 0, squad.width, 1650)), 9)   # drop legs + power lines

def die_cut(img, border=24, shadow=True):
    pad = border + 26
    W, H = img.width + 2 * pad, img.height + 2 * pad
    base = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    a = Image.new('L', (W, H), 0); a.paste(img.getchannel('A').point(lambda v: 255 if v > 60 else 0), (pad, pad))
    g = a.filter(ImageFilter.MaxFilter(2 * border + 1)).filter(ImageFilter.GaussianBlur(4)).point(lambda v: 255 if v > 110 else 0).filter(ImageFilter.GaussianBlur(1.2))
    if shadow:
        sh = Image.new('RGBA', (W, H), NAVY + (0,)); sh.putalpha(g.filter(ImageFilter.GaussianBlur(11)).point(lambda v: int(v * .28)))
        base.alpha_composite(sh, (0, 9))
    w = Image.new('RGBA', (W, H), (255, 255, 255, 0)); w.putalpha(g); base.alpha_composite(w)
    edge = ImageChops.subtract(g, g.filter(ImageFilter.MinFilter(3))).point(lambda v: int(v * .18))
    ln = Image.new('RGBA', (W, H), (40, 90, 150, 0)); ln.putalpha(edge); base.alpha_composite(ln)
    base.alpha_composite(img, (pad, pad))
    return base.crop(base.getbbox())

def fit(img, w, h=None):
    h = h or w; s = min(w / img.width, h / img.height)
    return img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)

def text_img(text, size, fill, sw=9, rot=0):
    f = ImageFont.truetype(BAGEL, size)
    l, t, r, b = f.getbbox(text, stroke_width=sw)
    im = Image.new('RGBA', (r - l + 24, b - t + 24), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.text((12 - l + 3, 12 - t + 6), text, font=f, fill=NAVY + (60,), stroke_width=sw, stroke_fill=NAVY + (60,))
    d.text((12 - l, 12 - t), text, font=f, fill=fill, stroke_width=sw, stroke_fill=(255, 255, 255))
    return im.rotate(rot, expand=True, resample=Image.BICUBIC) if rot else im

def save_sticker(img, name):
    c = Image.new('RGBA', (512, 512), (0, 0, 0, 0)); c.alpha_composite(img, ((512 - img.width) // 2, (512 - img.height) // 2))
    c.save(f'{OUT}/stickers/{name}.webp', 'WEBP', quality=88, method=6); return c

def compose(subject, text=None, color=None, where='top', rot=-7, size=88):
    c = Image.new('RGBA', (512, 512), (0, 0, 0, 0))
    if not text: return fit(subject, 480)
    s = fit(subject, 470, 350 if where in ('top', 'bottom') else 470)
    t = text_img(text, size, color, rot=rot)
    if t.width > 470: t = fit(t, 470, 200)
    if where == 'top':
        c.alpha_composite(s, ((512 - s.width) // 2 + 20, 512 - s.height - 14)); c.alpha_composite(t, (16, 16))
    else:
        c.alpha_composite(s, ((512 - s.width) // 2, 16)); c.alpha_composite(t, ((512 - t.width) // 2, 512 - t.height - 14))
    return c

SKY, PINK, SUN, MINT, GRAPE, ORANGE = (31, 139, 255), (255, 79, 139), (255, 196, 40), (32, 201, 151), (139, 92, 255), (255, 138, 61)
dd, hh, ss = die_cut(duck), die_cut(hug), die_cut(squad)

packs = {
  'duck': [('duck-hi', dd, None, None), ('duck-kidda', dd, 'kidda?', SKY), ('duck-for-u', dd, 'for u', PINK), ('duck-miss-u', dd, 'miss u', GRAPE)],
  'hug': [('hug', hh, None, None), ('hug-hug', hh, 'hug?', ORANGE), ('hug-lol', hh, 'lmaooo', SUN), ('hug-mine', hh, 'mine.', PINK)],
  'squad': [('squad', ss, None, None), ('squad-squad', ss, 'the squad', SKY), ('squad-vibe', ss, 'vibe check', MINT), ('squad-otw', ss, 'otw 😎'.replace(' 😎', ''), GRAPE)],
}
for pack, items in packs.items():
    for i, (name, subj, text, color) in enumerate(items):
        where = 'top' if i % 2 else 'bottom'
        save_sticker(compose(subj, text, color, where=where, rot=-7 if where == 'top' else 5), name)

# ---------------- animated GIF pack (animated WebP: real transparency) ----------------
def anim(name, frames, ms=60):
    frames[0].save(f'{OUT}/gifs/{name}.webp', 'WEBP', save_all=True, append_images=frames[1:], duration=ms, loop=0, quality=80, method=4)

def place(sub, scale=1.0, angle=0, dx=0, dy=0, size=320):
    s = fit(sub, int(size * .82 * scale))
    if angle: s = s.rotate(angle, expand=True, resample=Image.BICUBIC)
    c = Image.new('RGBA', (size, size), (0, 0, 0, 0)); c.alpha_composite(s, ((size - s.width) // 2 + dx, size - s.height - 8 + dy)); return c

N = 18
anim('duck-bounce', [place(dd, dy=-int(28 * abs(math.sin(math.pi * i / N))), scale=1 + .04 * math.sin(math.pi * i / N)) for i in range(N)])
anim('hug-squeeze', [place(hh, scale=1 + .06 * math.sin(2 * math.pi * i / N), angle=3 * math.sin(2 * math.pi * i / N)) for i in range(N)])
anim('squad-nod', [place(ss, angle=6 * math.sin(2 * math.pi * i / N), dy=-int(6 * abs(math.sin(2 * math.pi * i / N)))) for i in range(N)])

def hearts_frames():
    fr = []
    for i in range(24):
        c = place(dd, size=320)
        d = ImageDraw.Draw(c)
        for k in range(5):
            p = ((i + k * 5) % 24) / 24
            x = 40 + k * 55 + int(10 * math.sin(p * 6)); y = int(280 - p * 260); r = 10 + k % 3 * 3
            col = PINK + (int(255 * (1 - p)),)
            d.ellipse([x - r, y - r, x, y], fill=col); d.ellipse([x, y - r, x + r, y], fill=col); d.polygon([(x - r, y - r // 2), (x + r, y - r // 2), (x, y + r)], fill=col)
        fr.append(c)
    return fr
anim('duck-hearts', hearts_frames(), 70)

def text_wobble(text, color, subject):
    fr = []
    for i in range(N):
        c = place(subject, size=320, scale=.82)
        t = text_img(text, 58, color, sw=7, rot=6 * math.sin(2 * math.pi * i / N))
        t = fit(t, 300, 110) if t.width > 300 else t
        c.alpha_composite(t, ((320 - t.width) // 2, 4 + int(5 * math.sin(2 * math.pi * i / N))))
        fr.append(c)
    return fr
anim('kidda-wave', text_wobble('kidda?', SKY, dd))
anim('lol-shake', [place(hh, size=320, angle=5 * math.sin(4 * math.pi * i / N), dx=int(6 * math.sin(4 * math.pi * i / N))) for i in range(N)], 45)
anim('omw', text_wobble('omw!', GRAPE, ss))
anim('gm', text_wobble('gm ☀'.replace(' ☀', ''), SUN, dd))

# ---------------- playful logo ----------------
mark = die_cut(hug, border=26)
mark_s = fit(mark, 300)
mark_s.save(f'{OUT}/logo-mark.png')
fit(mark, 120).save(f'{OUT}/logo-mark-sm.png')

def icon(size=512):
    bg = Image.new('RGBA', (size, size)); d = ImageDraw.Draw(bg)
    for y in range(size):
        t = y / size; d.line([(0, y), (size, y)], fill=(int(110 + 145 * t), int(192 + 63 * t), 255, 255))
    m = Image.new('L', (size, size), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, size - 1, size - 1], int(size * .23), fill=255)
    # sparkles
    for (x, y, r, col) in [(.82, .16, .07, SUN), (.15, .2, .045, PINK), (.86, .62, .04, MINT)]:
        cx, cy, rr = x * size, y * size, r * size; k = rr * .3
        d.polygon([(cx, cy - rr), (cx + k, cy - k), (cx + rr, cy), (cx + k, cy + k), (cx, cy + rr), (cx - k, cy + k), (cx - rr, cy), (cx - k, cy - k)], fill=col)
    s = fit(die_cut(hug, border=30), int(size * .86))
    bg.alpha_composite(s, ((size - s.width) // 2 - int(size * .02), size - s.height - int(size * .02)))
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0)); out.paste(bg, (0, 0), m); return out
ic = icon(1024)
for n in (512, 192, 180): ic.resize((n, n), Image.LANCZOS).save(f'{OUT}/icon-{n}.png')
ic.resize((64, 64), Image.LANCZOS).save(f'{OUT}/favicon.png')

# multicolour bouncy wordmark (SVG, letters bob in a wave; respects reduced motion)
F = TTFont('bagel.ttf'); gs = F.getGlyphSet(); cmap = F.getBestCmap(); upm = F['head'].unitsPerEm; hm = F['hmtx']
cols = ['#1f8bff', '#ff4f8b', '#ffb21a', '#20c997', '#8b5cff', '#ff8a3d', '#1f8bff']
rots = [-6, 4, -3, 5, -5, 0, 6]
size = 64; sc = size / upm; x = 6; parts = []
for i, ch in enumerate('kidda-g'):
    g = cmap[ord(ch)]; pen = SVGPathPen(gs); gs[g].draw(TransformPen(pen, (sc, 0, 0, -sc, 0, 0)))
    adv = hm[g][0] * sc; d = pen.getCommands(); cx = adv / 2
    fill = cols[i]
    parts.append(f'''<g transform="translate({x:.1f} 66) rotate({rots[i]} {cx:.1f} -22)">
      <path d="{d}" fill="#0f2a44" fill-opacity=".14" transform="translate(3 5)"/>
      <path d="{d}" fill="{fill}" stroke="#fff" stroke-width="6" stroke-linejoin="round" paint-order="stroke"/></g>''')
    x += adv + 2
W = int(x + 8)
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} 92" height="72">
{''.join(parts)}
</svg>'''
open(f'{OUT}/wordmark.svg', 'w').write(svg)
# static PNG of the lockup for docs
print('done')
