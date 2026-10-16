"""Cuts the wood UI pieces out of freefantasy.png + MediavelFree.png (UIBundleFree) for Arcane Worms.

Usage: python tools/extract-ui.py <folder with the two sheets> src/assets/ui
"""
import sys, os
from collections import Counter
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
F = Image.open(os.path.join(SRC, 'freefantasy.png')).convert('RGBA')
M = Image.open(os.path.join(SRC, 'MediavelFree.png')).convert('RGBA')
os.makedirs(OUT, exist_ok=True)
saved = []

def save(im, name):
    im.save(os.path.join(OUT, name + '.png'), optimize=True)
    saved.append((name, im.size))

def trim(im):
    bb = im.getbbox()
    return im.crop(bb) if bb else im

def blank_button(sheet, x, y, w, h):
    """Square button with its glyph erased (face colour = most common colour)"""
    b = sheet.crop((x, y, x + w, y + h))
    face = Counter(b.get_flattened_data() if hasattr(b, 'get_flattened_data') else b.getdata()).most_common(1)[0][0]
    px = b.load()
    for yy in range(2, 10):
        for xx in range(2, w - 2):
            px[xx, yy] = face
    # row 1 / column 1 inside the outline belong to the face too
    for xx in range(2, w - 2):
        px[xx, 1] = face
    for yy in range(1, 10):
        px[1, yy] = face
        px[w - 2, yy] = face
    return b

def pad_down(im, h=14):
    """Pressed buttons are one pixel shorter: same box, pushed down"""
    c = Image.new('RGBA', (im.width, h))
    c.paste(im, (0, h - im.height))
    return c

# ── Panels (frame without the chain) + chains ─────────────────────────────
def unchain(im, rows):
    px = im.load()
    for y in range(rows):
        for x in range(11, 61):
            px[x, y] = (0, 0, 0, 0)
    return im
save(unchain(F.crop((84, 67, 155, 160)).copy(), 3), 'panel')          # wooden frame, bone knobs
save(unchain(M.crop((3, 20, 74, 93)).copy(), 2), 'panel-studded')     # wooden frame, iron studs
chain = F.crop((84, 48, 155, 70)).copy()
px = chain.load()
for y in range(chain.height):           # keep only the chain (drop knobs / beam)
    for x in range(chain.width):
        if y >= 19 or x < 11 or x > 59:
            px[x, y] = (0, 0, 0, 0)
save(trim(chain), 'chain')
# Interior wood: mirrored tile (seamless both ways)
inner = F.crop((84 + 13, 67 + 14, 84 + 58, 67 + 82))
tile = Image.new('RGBA', (inner.width * 2, inner.height * 2))
tile.paste(inner, (0, 0))
tile.paste(inner.transpose(Image.FLIP_LEFT_RIGHT), (inner.width, 0))
tile.paste(inner.transpose(Image.FLIP_TOP_BOTTOM), (0, inner.height))
tile.paste(inner.transpose(Image.ROTATE_180), (inner.width, inner.height))
save(tile, 'wood')

# ── Dark recessed plate (blank version of the PLAY / LOAD / EXIT buttons) ─────
FACE, SHADOW = (92, 72, 60, 255), (55, 44, 36, 255)
W, H = 39, 13
plate = Image.new('RGBA', (W, H))
p = plate.load()
for y in range(H):
    for x in range(W):
        corner = (x in (0, W - 1)) and (y in (0, H - 1))
        if corner:
            continue
        if y >= 11 or (y == 10 and x in (0, W - 1)):
            p[x, y] = SHADOW
        else:
            p[x, y] = FACE
save(plate, 'plate')

# ── Square buttons (blank, normal / pressed) ──────────────────────────────
save(blank_button(M, 81, 17, 14, 14), 'btn-orange')
save(pad_down(blank_button(M, 97, 18, 14, 13)), 'btn-orange-down')
save(blank_button(M, 145, 17, 14, 14), 'btn-brown')
save(pad_down(blank_button(M, 161, 18, 14, 13)), 'btn-brown-down')
save(blank_button(F, 65, 177, 14, 14), 'btn-light')
save(pad_down(blank_button(F, 81, 178, 14, 13)), 'btn-light-down')
save(blank_button(F, 1, 177, 14, 14), 'btn-dark')
save(pad_down(blank_button(F, 17, 178, 14, 13)), 'btn-dark-down')
# Buttons with their glyph (toggles)
save(M.crop((113, 17, 127, 31)), 'btn-check')      # orange ✓
save(M.crop((177, 33, 191, 47)), 'btn-minus')      # brown −
save(M.crop((145, 33, 159, 47)), 'btn-x')          # brown ✕
save(M.crop((145, 49, 159, 63)), 'btn-help')       # brown ?

# ── Bars ──────────────────────────────────────────────────────────────────
TROUGH = (35, 16, 7, 255)
drag = F.crop((5, 3, 73, 24)).copy()
dp = drag.load()
fill_rows = []
for y in range(12, 18):                  # rows 15..20 of the sheet
    fill_rows.append(dp[30, y])
    for x in range(13, 62):
        r, g, b, a = dp[x, y]
        if a and r > 80 and g < 30 and (r, g, b) != (94, 21, 20):
            dp[x, y] = TROUGH
save(drag, 'bar-dragon')
col = Image.new('RGBA', (1, len(fill_rows)))
for i, c in enumerate(fill_rows):
    col.putpixel((0, i), c)
save(col, 'bar-dragon-fill')

bar = M.crop((2, 98, 63, 110)).copy()
bp = bar.load()
TR2 = (54, 28, 32, 255)
fills = {(255, 113, 104), (254, 96, 86), (207, 30, 52), (196, 26, 47)}
for y in range(bar.height):
    for x in range(bar.width):
        if bp[x, y][:3] in fills:
            bp[x, y] = TR2
save(bar, 'bar')
mb = M.crop((2, 98, 63, 110)); xs = [x for x in range(mb.width) for y in range(mb.height) if mb.getpixel((x, y))[:3] in fills]
ys = [y for x in range(mb.width) for y in range(mb.height) if mb.getpixel((x, y))[:3] in fills]
print('bar fill box', min(xs), max(xs), min(ys), max(ys))
for name, colors in {
    'bar-fill-red': [(255, 113, 104), (254, 96, 86), (207, 30, 52), (196, 26, 47), (196, 26, 47), (196, 26, 47)],
    'bar-fill-gold': [(255, 240, 160), (255, 214, 92), (226, 150, 34), (210, 128, 26), (210, 128, 26), (210, 128, 26)],
    'bar-fill-green': [(196, 255, 150), (150, 236, 96), (62, 168, 56), (50, 146, 48), (50, 146, 48), (50, 146, 48)],
}.items():
    c = Image.new('RGBA', (1, 6))
    for i, rgb in enumerate(colors):
        c.putpixel((0, i), rgb + (255,))
    save(c, name)

# ── Plank sign, orbs, candles, swords, arrows ─────────────────────────────
save(F.crop((138, 2, 183, 31)), 'sign')
save(F.crop((96, 2, 128, 31)), 'sign-small')
save(F.crop((194, 2, 223, 30)), 'orb-fire')
save(F.crop((225, 2, 254, 30)), 'orb-ice')
for i, x in enumerate((178, 194, 210, 226)):
    save(F.crop((x, 229, x + 11, 252)), f'candle-{["blue", "red", "teal", "green"][i]}')
save(M.crop((211, 5, 222, 28)), 'candle')
save(M.crop((242, 1, 254, 30)), 'sword')
save(M.crop((210, 32, 222, 61)), 'dagger')
save(F.crop((136, 167, 153, 219)), 'arrow')

# ── Selection corners (beige, from the Medieval sheet) ──────────────────────
for name, (x, y) in {'tl': (148, 68), 'tr': (164, 68), 'bl': (148, 84), 'br': (164, 84)}.items():
    save(trim(M.crop((x - 2, y - 2, x + 12, y + 12))), f'corner-{name}')

# ── Small glyphs (Medieval sheet, 16 px grid), orange and cream ──────────────
names = [['plus', 'check', 'help'], ['home', 'x', 'sound'], ['minus', 'gear', 'mute'], ['gold', 'pause', 'play']]
for r, row in enumerate(names):
    for c, n in enumerate(row):
        g = trim(M.crop((208 + c * 16, 64 + r * 16, 224 + c * 16, 80 + r * 16)))
        cream = g.copy()
        cp = cream.load()
        for y in range(cream.height):
            for x in range(cream.width):
                if cp[x, y][3]:
                    cp[x, y] = (255, 243, 214, 255)
        save(cream, f'ico-{n}')
        if n == 'gold':
            gold = g.copy()
            gp = gold.load()
            for y in range(gold.height):
                for x in range(gold.width):
                    if gp[x, y][3]:
                        gp[x, y] = (255, 205, 72, 255)
            save(gold, 'ico-gold-yellow')

for n, s in saved:
    print(f'{n:22s} {s[0]}x{s[1]}')
