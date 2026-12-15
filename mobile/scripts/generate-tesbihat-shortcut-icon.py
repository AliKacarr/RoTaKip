"""Tesbihat kısayolu (1x1 ana ekran aracı) ikonunu üretir.

Çıktı: android/app/src/main/res/drawable-nodpi/tesbihat_shortcut_icon.png (beyaz yuvarlak köşeli zemin
üstünde altın süslemeli bordo kitap, ortada "Tesbihat"). Yazı, sitenin paylaşım fontlarından Playfair Display
Bold (OFL, public/fonts/share/) ile çizilir.

Gerekenler: Pillow, fonttools ve brotli (woff2 → ttf için).
    python mobile/scripts/generate-tesbihat-shortcut-icon.py
"""
import io
import os

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FONT = os.path.join(ROOT, 'public', 'fonts', 'share', 'playfair-display-latin-700.woff2')
OUT = os.path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'res', 'drawable-nodpi', 'tesbihat_shortcut_icon.png')

S = 1024           # çizim boyutu; sonda küçültülür (kenar yumuşatma)
OUT_SIZE = 288     # ~96dp @ xxxhdpi; araç ImageView'u bunu küçülterek gösterir

GOLD = (222, 178, 92)
GOLD_LIGHT = (246, 214, 140)
GOLD_DARK = (150, 106, 40)
RED_TOP = (128, 26, 22)
RED_BOTTOM = (78, 12, 10)
SPINE = (60, 8, 7)
PAGE = (240, 228, 200)


def load_font(size):
    font = TTFont(FONT)
    font.flavor = None
    data = io.BytesIO()
    font.save(data)
    data.seek(0)
    return ImageFont.truetype(data, size)


def vertical_gradient(size, top, bottom):
    w, h = size
    img = Image.new('RGB', size, top)
    px = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(1, h - 1)
        px.line([(0, y), (w, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)))
    return img


def corner_ornament(draw, cx, cy, sx, sy, r):
    # Köşe süsü: köşeye yaslı çeyrek yay + yaprak + nokta. sx/sy köşenin iç yönünü verir (+1/-1).
    def p(x, y):
        return (cx + sx * x, cy + sy * y)
    w = max(4, r // 9)
    box = [min(p(-r, -r)[0], p(r, r)[0]), min(p(-r, -r)[1], p(r, r)[1]),
           max(p(-r, -r)[0], p(r, r)[0]), max(p(-r, -r)[1], p(r, r)[1])]
    start = {(1, 1): 0, (-1, 1): 90, (-1, -1): 180, (1, -1): 270}[(sx, sy)]
    draw.arc(box, start, start + 90, fill=GOLD, width=w)
    leaf = [p(r * 0.18, r * 0.18), p(r * 0.62, r * 0.32), p(r * 0.18, r * 0.18), p(r * 0.32, r * 0.62)]
    draw.polygon([leaf[0], leaf[1], p(r * 0.55, r * 0.55), leaf[3]], fill=GOLD)
    d = r * 0.12
    c = p(r * 0.78, r * 0.78)
    draw.ellipse([c[0] - d, c[1] - d, c[0] + d, c[1] + d], fill=GOLD_LIGHT)


def main():
    tile = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    td = ImageDraw.Draw(tile)
    td.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=(255, 255, 255, 255))

    # Kitap: dikey, hafif sağa kayık; sağ ve altta sayfa kenarları görünür.
    bx0, by0, bx1, by1 = 232, 112, 780, 900
    shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([bx0 + 14, by0 + 22, bx1 + 30, by1 + 34], radius=26, fill=(0, 0, 0, 110))
    tile.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(22)))

    td.rounded_rectangle([bx0 + 20, by0 + 12, bx1 + 18, by1 + 16], radius=20, fill=PAGE + (255,))
    for i in range(4):
        y = by1 + 4 + i * 3
        td.line([(bx0 + 40, y), (bx1 + 6, y)], fill=(200, 184, 150, 255), width=1)
        x = bx1 + 4 + i * 3
        td.line([(x, by0 + 30), (x, by1 - 6)], fill=(200, 184, 150, 255), width=1)

    cover = vertical_gradient((bx1 - bx0, by1 - by0), RED_TOP, RED_BOTTOM).convert('RGBA')
    mask = Image.new('L', cover.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, cover.size[0] - 1, cover.size[1] - 1], radius=22, fill=255)
    tile.paste(cover, (bx0, by0), mask)

    # Sırt: solda koyu şerit ve iki altın bant.
    td.rounded_rectangle([bx0, by0, bx0 + 54, by1], radius=22, fill=SPINE + (255,))
    td.rectangle([bx0 + 30, by0, bx0 + 54, by1], fill=SPINE + (255,))
    td.line([(bx0 + 56, by0 + 4), (bx0 + 56, by1 - 4)], fill=GOLD_DARK + (255,), width=5)
    for y in (by0 + 90, by1 - 90):
        td.line([(bx0 + 6, y), (bx0 + 50, y)], fill=GOLD + (255,), width=8)

    # Çift altın çerçeve.
    fx0, fy0, fx1, fy1 = bx0 + 92, by0 + 44, bx1 - 40, by1 - 44
    td.rectangle([fx0, fy0, fx1, fy1], outline=GOLD + (255,), width=10)
    td.rectangle([fx0 + 26, fy0 + 26, fx1 - 26, fy1 - 26], outline=GOLD_DARK + (255,), width=4)

    r = 92
    corner_ornament(td, fx0, fy0, 1, 1, r)
    corner_ornament(td, fx1, fy0, -1, 1, r)
    corner_ornament(td, fx0, fy1, 1, -1, r)
    corner_ornament(td, fx1, fy1, -1, -1, r)

    # Orta madalyon ve yazı.
    cx = (fx0 + fx1) / 2
    cy = (fy0 + fy1) / 2
    mw, mh = (fx1 - fx0) / 2 - 18, 96
    td.rounded_rectangle([cx - mw, cy - mh, cx + mw, cy + mh], radius=mh, fill=(96, 14, 12, 255),
                         outline=GOLD + (255,), width=8)
    for dy in (-mh - 40, mh + 40):
        y = cy + dy
        td.polygon([(cx, y - 22), (cx + 22, y), (cx, y + 22), (cx - 22, y)], fill=GOLD + (255,))
        td.line([(cx - 120, y), (cx - 34, y)], fill=GOLD + (255,), width=5)
        td.line([(cx + 34, y), (cx + 120, y)], fill=GOLD + (255,), width=5)

    text = 'Tesbihat'
    size = 120
    font = load_font(size)
    while td.textlength(text, font=font) > mw * 2 - 56:
        size -= 4
        font = load_font(size)
    td.text((cx + 3, cy + 5), text, font=font, fill=(40, 4, 4, 200), anchor='mm')
    td.text((cx, cy), text, font=font, fill=GOLD_LIGHT + (255,), anchor='mm')

    # Kapakta hafif parlaklık.
    gloss = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(gloss).polygon([(bx0 + 60, by0), (bx0 + 300, by0), (bx0 + 60, by0 + 420)], fill=(255, 255, 255, 22))
    tile.alpha_composite(gloss)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tile.resize((OUT_SIZE, OUT_SIZE), Image.LANCZOS).save(OUT, optimize=True)
    print('Yazıldı:', OUT)


if __name__ == '__main__':
    main()
