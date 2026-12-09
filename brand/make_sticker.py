# Builds Kidda-G duck stickers: die-cut white border + soft shadow, 512x512 (WhatsApp/Telegram sticker size).
from PIL import Image, ImageFilter, ImageDraw, ImageFont, ImageChops
SIZE, MARGIN, BORDER = 512, 16, 14
duck = Image.open('cut-isnet-general-use.png').convert('RGBA')
duck = duck.crop(duck.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox())

def die_cut(img, border=BORDER):
    """Return RGBA image with a white sticker border and soft drop shadow (canvas grown to fit)."""
    pad = border + 24
    W, H = img.width + 2 * pad, img.height + 2 * pad
    base = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    a = Image.new('L', (W, H), 0); a.paste(img.getchannel('A').point(lambda v: 255 if v > 60 else 0), (pad, pad))
    grown = a.filter(ImageFilter.MaxFilter(2 * border + 1))
    grown = grown.filter(ImageFilter.GaussianBlur(3)).point(lambda v: 255 if v > 110 else 0).filter(ImageFilter.GaussianBlur(1.2))
    shadow = grown.filter(ImageFilter.GaussianBlur(10)).point(lambda v: int(v * .28))
    sh = Image.new('RGBA', (W, H), (15, 42, 68, 0)); sh.putalpha(shadow)
    base.alpha_composite(sh, (0, 8))
    white = Image.new('RGBA', (W, H), (255, 255, 255, 0)); white.putalpha(grown)
    base.alpha_composite(white)
    # faint outer line so the border reads on white backgrounds too
    edge = ImageChops.subtract(grown, grown.filter(ImageFilter.MinFilter(3))).point(lambda v: int(v * .18))
    ln = Image.new('RGBA', (W, H), (40, 90, 150, 0)); ln.putalpha(edge)
    base.alpha_composite(ln)
    base.alpha_composite(img, (pad, pad))
    return base.crop(base.getbbox())

def fit(img, box=SIZE - 2 * MARGIN):
    s = min(box / img.width, box / img.height)
    return img.resize((round(img.width * s), round(img.height * s)), Image.LANCZOS)

def canvas(img):
    c = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    c.alpha_composite(img, ((SIZE - img.width) // 2, (SIZE - img.height) // 2))
    return c

def text_sticker(text, size, fill, stroke=(255, 255, 255), sw=10, font='bagel.ttf', rotate=0):
    f = ImageFont.truetype(font, size)
    l, t, r, b = f.getbbox(text, stroke_width=sw)
    im = Image.new('RGBA', (r - l + 20, b - t + 20), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.text((10 - l + 4, 10 - t + 6), text, font=f, fill=(15, 42, 68, 70), stroke_width=sw, stroke_fill=(15, 42, 68, 70))  # soft shadow
    d.text((10 - l, 10 - t), text, font=f, fill=fill, stroke_width=sw, stroke_fill=stroke)
    return im.rotate(rotate, expand=True, resample=Image.BICUBIC) if rotate else im

def heart(size, color=(255, 79, 139)):
    s = size * 4
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    r = s // 4
    d.ellipse([0, 0, 2 * r, 2 * r], fill=color); d.ellipse([2 * r, 0, 4 * r, 2 * r], fill=color)
    d.polygon([(0, r + 6), (s, r + 6), (s // 2, s - 4)], fill=color)
    out = Image.new('RGBA', (s + 40, s + 40), (0, 0, 0, 0)); out.alpha_composite(im, (20, 20))
    w = out.getchannel('A').filter(ImageFilter.MaxFilter(25))
    bg = Image.new('RGBA', out.size, (255, 255, 255, 0)); bg.putalpha(w); bg.alpha_composite(out)
    return bg.resize((size + 10, size + 10), Image.LANCZOS)

SKY = (31, 139, 255)

# 1) the classic: just the duck
d1 = canvas(fit(die_cut(duck.resize((duck.width * 2, duck.height * 2), Image.LANCZOS), border=26)))
d1.save('kidda-duck-sticker.png'); d1.save('kidda-duck-sticker.webp', 'WEBP', quality=90, method=6)

# 2) "kidda?" — duck + bubbly text, tilted
def with_text(text, color, out, rot=-8, where='top', extra_heart=False):
    big = die_cut(duck.resize((duck.width * 2, duck.height * 2), Image.LANCZOS), border=26)
    big = fit(big, 350 if where == 'top' else 420)
    c = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    c.alpha_composite(big, ((SIZE - big.width) // 2 + (30 if where == 'top' else 0), SIZE - big.height - MARGIN + (0 if where == 'top' else -70)))
    t = text_sticker(text, 92, color, sw=8, rotate=rot)
    if t.width > SIZE - 2 * MARGIN: t = t.resize((SIZE - 2 * MARGIN, round(t.height * (SIZE - 2 * MARGIN) / t.width)), Image.LANCZOS)
    if where == 'top': c.alpha_composite(t, (MARGIN, MARGIN))
    else: c.alpha_composite(t, ((SIZE - t.width) // 2, SIZE - t.height - MARGIN))
    if extra_heart:
        h = heart(78); c.alpha_composite(h, (SIZE - h.width - 22, 40))
    c.save(out + '.png'); c.save(out + '.webp', 'WEBP', quality=90, method=6)
    return c

d2 = with_text('kidda?', SKY, 'kidda-duck-sticker-kidda', rot=-8, where='top')
d3 = with_text('for u', (255, 79, 139), 'kidda-duck-sticker-for-u', rot=6, where='bottom', extra_heart=True)

# preview sheet on light + dark + checker
sheet = Image.new('RGB', (3 * 540 + 20, 2 * 540 + 20), (255, 255, 255))
for col, st in enumerate([d1, d2, d3]):
    for row, bg in enumerate([(234, 245, 255), (20, 28, 40)]):
        tile = Image.new('RGBA', (512, 512), bg + (255,)); tile.alpha_composite(st)
        sheet.paste(tile.convert('RGB'), (20 + col * 540, 20 + row * 540))
sheet.save('preview.png')
import os
for f in sorted(os.listdir('.')):
    if f.startswith('kidda-duck'): print(f, os.path.getsize(f) // 1024, 'KB')
