"""Tesbihat kısayolunun ikonlarını üretir: Kitaplık'taki yeşil Tesbihat kapağının aynısı.

Kapak yeniden çizilmez; sitenin kendi dosyalarını (src/client/shared/book-cover.js ve .css) Chrome çizer. Kapak
tasarımı değişirse betik yeniden çalıştırılır. Ölçüler shared/book-shortcut.js ile aynıdır (siteden eklenen kısayollar).

Çıktılar (android/app/src/main/res/):
- drawable-nodpi/tesbihat_shortcut_icon.png: beyaz yuvarlak köşeli zemin üstünde kapak. Eski 1x1 aracın
  (TesbihatShortcutProvider) ve Android 8 öncesi kısayolun ikonu (mipmap-nodpi/ic_shortcut_tesbihat.png ile aynı).
- drawable-nodpi/tesbihat_shortcut_foreground.png: uyarlanabilir ikonun (mipmap-anydpi-v26/ic_shortcut_tesbihat.xml)
  ön planı, saydam 108dp tuval ortasında yalnız kapak; zemini beyaz renktir ve şeklini başlatıcı verir.

Gerekenler: Pillow ve Google Chrome (başka yerdeyse CHROME ortam değişkeni).
    python mobile/scripts/generate-tesbihat-shortcut-icon.py
"""
import os
import pathlib
import shutil
import subprocess
import tempfile

from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parents[2]
SHARED = ROOT / 'src' / 'client' / 'shared'
RES = ROOT / 'mobile' / 'android' / 'app' / 'src' / 'main' / 'res'
OUT = RES / 'drawable-nodpi' / 'tesbihat_shortcut_icon.png'
OUT_LEGACY = RES / 'mipmap-nodpi' / 'ic_shortcut_tesbihat.png'
OUT_FOREGROUND = RES / 'drawable-nodpi' / 'tesbihat_shortcut_foreground.png'

OUT_SIZE = 288     # ~96dp @ xxxhdpi; araç ImageView'u bunu küçülterek gösterir
FG_SIZE = 432      # uyarlanabilir ikon tuvali: 108dp @ xxxhdpi (görünen alan ortadaki 72dp)
FG_COVER_HEIGHT = 0.56           # book-shortcut.js ICON_COVER_HEIGHT
COVER_SCALE = 0.3                # book-shortcut.js COVER_SCALE
WINDOW = 600       # Chrome penceresi (CSS pikseli); kapak ortasındadır
PIXELS = 8         # CSS pikseli başına çizilen piksel; sonda küçültülür (kenar yumuşatma)


def find_chrome():
    candidates = [
        os.environ.get('CHROME'), shutil.which('google-chrome'), shutil.which('chrome'),
        r'C:\Program Files\Google\Chrome\Application\chrome.exe',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ]
    for path in candidates:
        if path and os.path.exists(path):
            return path
    raise SystemExit('Google Chrome bulunamadı; CHROME ortam değişkenine yolunu yazın.')


def draw_cover():
    css = (SHARED / 'book-cover.css').read_text(encoding='utf-8')
    css = css.replace("url('/fonts/", f"url('{(ROOT / 'public' / 'fonts').as_uri()}/")
    script = (SHARED / 'book-cover.js').read_text(encoding='utf-8')
    html = f"""<!DOCTYPE html><html lang="tr"><meta charset="utf-8"><style>{css}
html, body {{ margin: 0; background: transparent; }}
body {{ display: grid; place-items: center; width: {WINDOW}px; height: {WINDOW}px; overflow: hidden; }}
.library-cover {{ --cover-scale: {COVER_SCALE}; }}</style><body><script>{script}
document.body.append(window.RoTaKipBookCover.create({{ title: 'Tesbihat', kind: 'tesbihat' }}, 'shortcut'));
</script></body></html>"""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        page = pathlib.Path(folder, 'cover.html')
        page.write_text(html, encoding='utf-8')
        shot = pathlib.Path(folder, 'cover.png')
        subprocess.run([
            find_chrome(), '--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
            '--default-background-color=00000000', f'--user-data-dir={pathlib.Path(folder, "profile")}',
            f'--force-device-scale-factor={PIXELS}', f'--window-size={WINDOW},{WINDOW}',
            '--virtual-time-budget=3000', f'--screenshot={shot}', page.as_uri(),
        ], check=True, timeout=60, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with Image.open(shot) as image:
            return image.convert('RGBA')


def center_crop(image, size):
    middle = WINDOW * PIXELS / 2
    half = size * PIXELS / 2
    return image.crop(tuple(round(value) for value in (middle - half, middle - half, middle + half, middle + half)))


def save(image, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, optimize=True)
    print('Yazıldı:', path)


def main():
    drawn = draw_cover()
    canvas = 320 * COVER_SCALE / FG_COVER_HEIGHT
    save(center_crop(drawn, canvas).resize((FG_SIZE, FG_SIZE), Image.LANCZOS), OUT_FOREGROUND)

    # Eski ikon, uyarlanabilir ikonun görünen 72dp'lik ortasıyla aynıdır.
    cover = center_crop(drawn, canvas * 72 / 108)
    tile = Image.new('RGBA', cover.size, (0, 0, 0, 0))
    side = cover.size[0]
    ImageDraw.Draw(tile).rounded_rectangle([0, 0, side - 1, side - 1], radius=int(side * 0.22), fill=(255, 255, 255, 255))
    tile.alpha_composite(cover)
    tile = tile.resize((OUT_SIZE, OUT_SIZE), Image.LANCZOS)
    save(tile, OUT)
    save(tile, OUT_LEGACY)


if __name__ == '__main__':
    main()
