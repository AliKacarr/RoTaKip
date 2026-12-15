"""Vakit uyarısı için internetten alınan hazır sesleri indirir, keser, seviyesini eşitler ve OGG'ye çevirir.

Yalnız CC0 (kamu malı) kayıtlar kullanılır: atıf zorunlu değildir ama kaynaklar aşağıda kayıtlıdır.
Sentezlenen sesler (Ding dong, Çan, Tatlı zil, Masa saati) generate-alert-sounds.py'dedir.
Çıktı: mobile/android/app/src/main/res/raw/uyari_<anahtar>.ogg (Vorbis, mono).
Kullanım (depo kökünden): python mobile/scripts/import-alert-sounds.py  (PATH'te curl ve ffmpeg gerekir)
İndirilenler geçici klasörde önbelleğe alınır. Yeni ses eklenirse PrayerAlerts.java SOUNDS listesine de eklenmelidir.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

OUT_DIR = os.path.join(os.path.dirname(__file__), '..', 'android', 'app', 'src', 'main', 'res', 'raw')
CACHE_DIR = os.path.join(tempfile.gettempdir(), 'rotakip-alert-sounds')
TARGET_LUFS = -16.0  # sentezlenen seslerle aynı düzey
PEAK_LIMIT = -1.5    # dBTP

FREESOUND = 'https://cdn.freesound.org/previews/'
COMMONS = 'https://upload.wikimedia.org/wikipedia/commons/'

# anahtar: (kaynak adresi, sayfa, başlangıç sn, süre sn ya da None = sonuna kadar, sonda kısılma sn, uzun kayıt mı)
# Uzun kayıtlar (ezanlar) boyut için 22.05 kHz q2, kısa sesler 32 kHz q3 kodlanır.
SOUNDS = {
    # Ezan
    'ezan_mardin': (FREESOUND + '168/168652_207597-hq.mp3', 'https://freesound.org/s/168652/', 0, None, 2.0, True),
    'ezan_mardin_kisa': (FREESOUND + '168/168652_207597-hq.mp3', 'https://freesound.org/s/168652/', 0, 30.5, 1.5, True),
    'ezan_alanya': (FREESOUND + '677/677581_1934171-hq.mp3', 'https://freesound.org/s/677581/', 0, 66.7, 2.0, True),
    'ezan_uzun': (COMMONS + 'b/b0/Beautiful_adhan.ogg', 'https://commons.wikimedia.org/wiki/File:Beautiful_adhan.ogg',
                  0, None, 1.5, True),
    'ezan_kisa': (COMMONS + 'e/e7/Adhan.ogg', 'https://commons.wikimedia.org/wiki/File:Adhan.ogg', 0, None, 1.5, True),
    'ramazan_topu': (FREESOUND + '59/59276_169613-hq.mp3', 'https://freesound.org/s/59276/', 0, None, 1.5, False),
    # Enstrüman
    'ney': (FREESOUND + '440/440817_9068944-hq.mp3', 'https://freesound.org/s/440817/', 0, None, 2.0, False),
    'ney_2': (FREESOUND + '580/580759_13091829-hq.mp3', 'https://freesound.org/s/580759/', 0, None, 1.5, False),
    'ud_ney': (FREESOUND + '128/128355_2238068-hq.mp3', 'https://freesound.org/s/128355/', 0, None, 1.5, False),
    'kanun': (COMMONS + '7/73/Kanun_music_during_the_5th_anniversary_of_Wikimedia_Armenia.webm',
              'https://commons.wikimedia.org/wiki/File:Kanun_music_during_the_5th_anniversary_of_Wikimedia_Armenia.webm',
              2, 20, 2.5, False),
    'davul': (FREESOUND + '468/468506_4632789-hq.mp3', 'https://freesound.org/s/468506/', 0, None, 0.5, False),
    'asma_davul': (FREESOUND + '696/696749_8385093-hq.mp3', 'https://freesound.org/s/696749/', 0, None, 1.0, False),
    'muzik_kutusu': (FREESOUND + '338/338986_5106192-hq.mp3', 'https://freesound.org/s/338986/', 0, None, 1.0, False),
    'arp': (FREESOUND + '610/610703_7772719-hq.mp3', 'https://freesound.org/s/610703/', 0, None, 1.0, False),
    'tibet_kasesi': (FREESOUND + '271/271370_5159066-hq.mp3', 'https://freesound.org/s/271370/', 0, None, 1.0, False),
    'ahenk_canlari': (FREESOUND + '400/400809_4067257-hq.mp3', 'https://freesound.org/s/400809/', 0, None, 1.0, False),
    # Zil ve çan
    'resepsiyon_zili': (FREESOUND + '398/398281_2351866-hq.mp3', 'https://freesound.org/s/398281/', 0, None, 1.0, False),
    'el_zili': (FREESOUND + '116/116779_1550701-hq.mp3', 'https://freesound.org/s/116779/', 0, None, 0.5, False),
    'ruzgar_cani': (FREESOUND + '235/235463_3843719-hq.mp3', 'https://freesound.org/s/235463/', 0, None, 1.5, False),
    'cubuk_canlar': (FREESOUND + '271/271355_2367139-hq.mp3', 'https://freesound.org/s/271355/', 0, None, 2.0, False),
    'kucuk_can': (COMMONS + 'b/bd/Bienenkorbglocke.1133.Hz.ogg', 'https://commons.wikimedia.org/wiki/File:Bienenkorbglocke.1133.Hz.ogg',
                  0, 12, 3.0, False),
    'kapi_zili': (FREESOUND + '415/415763_6090639-hq.mp3', 'https://freesound.org/s/415763/', 0, None, 0.3, False),
    'yankili_zil': (FREESOUND + '161/161316_2840087-hq.mp3', 'https://freesound.org/s/161316/', 0, None, 0.8, False),
    # Doğa
    'kus_sesi': (FREESOUND + '519/519109_6142149-hq.mp3', 'https://freesound.org/s/519109/', 0, None, 0.8, False),
    'kus_sesi_2': (FREESOUND + '519/519105_6142149-hq.mp3', 'https://freesound.org/s/519105/', 0, None, 0.5, False),
    'bulbul': (FREESOUND + '365/365663_6142149-hq.mp3', 'https://freesound.org/s/365663/', 0, None, 0.5, False),
    'horoz': (FREESOUND + '200/200339_3159560-hq.mp3', 'https://freesound.org/s/200339/', 0, None, 0.5, False),
    # Alarm ve bildirim
    'calar_saat': (FREESOUND + '219/219244_4082826-hq.mp3', 'https://freesound.org/s/219244/', 0, None, 0.3, False),
    'calar_saat_2': (FREESOUND + '185/185708_2793459-hq.mp3', 'https://freesound.org/s/185708/', 0, None, 0.3, False),
    'mesaj': (FREESOUND + '328/328243_2213158-hq.mp3', 'https://freesound.org/s/328243/', 0, None, 0.3, False),
}


def download(url):
    os.makedirs(CACHE_DIR, exist_ok=True)
    name = re.sub(r'[^A-Za-z0-9._-]', '_', url.rsplit('/', 1)[-1])
    path = os.path.join(CACHE_DIR, name)
    if not os.path.exists(path):
        # Python'un sertifika deposu eski olabilir; indirme curl ile yapılır.
        subprocess.run(['curl', '-sSfL', '-A', 'RoTaKip alert sound import (https://rotakip.net)', '-o', path, url], check=True)
    return path


def trim_filter(start, duration, fade_out):
    # Baştaki sessizlik atılır; sonda kısılarak biter.
    parts = ['silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05', 'afade=t=in:d=0.01']
    if duration:
        parts.append(f'afade=t=out:st={max(0.0, duration - fade_out):.2f}:d={fade_out}')
    return parts


def measure(path, start, duration, filters):
    cmd = ['ffmpeg', '-hide_banner', '-nostats', '-ss', str(start), '-i', path]
    if duration:
        cmd += ['-t', str(duration)]
    cmd += ['-vn', '-ac', '1', '-af', ','.join(filters + ['loudnorm=print_format=json']), '-f', 'null', '-']
    out = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace', check=True).stderr
    data = json.loads(out[out.rindex('{'):out.rindex('}') + 1])
    return float(data['input_i']), float(data['input_tp'])


def build(key, spec):
    url, _page, start, duration, fade_out, long_form = spec
    source = download(url)
    filters = trim_filter(start, duration, fade_out)
    loudness, peak = measure(source, start, duration, filters)
    gain = min(TARGET_LUFS - loudness, PEAK_LIMIT - peak)
    out_path = os.path.abspath(os.path.join(OUT_DIR, f'uyari_{key}.ogg'))
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-ss', str(start), '-i', source]
    if duration:
        cmd += ['-t', str(duration)]
    tail = [] if duration else [f'areverse,afade=t=in:d={fade_out},areverse']
    cmd += ['-vn', '-map_metadata', '-1', '-ac', '1', '-ar', '22050' if long_form else '32000',
            '-af', ','.join(filters + tail + [f'volume={gain:.2f}dB']),
            '-c:a', 'libvorbis', '-q:a', '2' if long_form else '3', out_path]
    subprocess.run(cmd, check=True)
    print(f'{key:18} {loudness:6.1f} LUFS -> {gain:+5.1f} dB  {os.path.getsize(out_path):>8} bayt')


if __name__ == '__main__':
    os.makedirs(OUT_DIR, exist_ok=True)
    keys = sys.argv[1:] or list(SOUNDS)
    for sound_key in keys:
        build(sound_key, SOUNDS[sound_key])
