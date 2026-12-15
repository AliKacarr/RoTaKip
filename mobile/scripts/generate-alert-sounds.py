"""Vakit uyarısı seslerini sentezler (PrayerAlerts.java SOUNDS).

Ses kayıtları yerine matematiksel olarak üretilir: telif sorunu yoktur ve yeniden üretilebilir.
Çıktı: mobile/android/app/src/main/res/raw/uyari_*.ogg (Vorbis, mono 22.05 kHz).
Kullanım (depo kökünden): python mobile/scripts/generate-alert-sounds.py  (numpy ve PATH'te ffmpeg gerekir)
Yeni ses eklenirse PrayerAlerts.java SOUNDS listesine de eklenmelidir.
"""
import os
import subprocess
import tempfile
import wave

import numpy as np

RATE = 22050
OUT_DIR = os.path.join(os.path.dirname(__file__), '..', 'android', 'app', 'src', 'main', 'res', 'raw')


def silence(seconds):
    return np.zeros(int(RATE * seconds))


def strike(freq, seconds, partials, decay):
    """Çan benzeri vuruş: kısmi frekanslar (oran, genlik, sönüm çarpanı) üstel sönümle toplanır."""
    t = np.arange(int(RATE * seconds)) / RATE
    wave_ = np.zeros_like(t)
    for ratio, amp, decay_mul in partials:
        wave_ += amp * np.sin(2 * np.pi * freq * ratio * t) * np.exp(-t * decay * decay_mul)
    attack = np.minimum(1.0, t / 0.004)
    return wave_ * attack


def mix(*parts):
    """(başlangıç saniyesi, dalga) çiftlerini üst üste koyar."""
    length = max(int(start * RATE) + len(part) for start, part in parts)
    out = np.zeros(length)
    for start, part in parts:
        begin = int(start * RATE)
        out[begin:begin + len(part)] += part
    return out


BELL = [(1.0, 1.0, 1.0), (2.0, 0.5, 1.6), (2.76, 0.35, 2.2), (5.4, 0.15, 3.5)]
SOFT = [(1.0, 1.0, 1.0), (2.0, 0.25, 1.8), (3.0, 0.08, 2.5)]


def ding_dong():
    return mix((0.0, strike(659.25, 1.6, BELL, 2.2)), (0.55, strike(523.25, 2.0, BELL, 2.0)))


def zil():
    hit = strike(880.0, 1.4, BELL, 2.6)
    return mix((0.0, hit), (0.7, hit), (1.4, strike(880.0, 1.8, BELL, 2.2)))


def masa_saati():
    t = np.arange(int(RATE * 0.075)) / RATE
    beep = np.sin(2 * np.pi * 2048 * t) * np.minimum(1.0, np.minimum(t, t[-1] - t) / 0.004)
    group = np.concatenate([beep, silence(0.06)] * 4)
    return np.concatenate([group, silence(0.45), group, silence(0.45), group])


def tatli_zil():
    notes = [1046.5, 1318.5, 1568.0, 2093.0]  # Do, Mi, Sol, Do
    return mix(*[(index * 0.16, 0.7 * strike(freq, 1.9, SOFT, 2.4)) for index, freq in enumerate(notes)])


SOUNDS = {
    'uyari_ding_dong': ding_dong,
    'uyari_zil': zil,
    'uyari_masa_saati': masa_saati,
    'uyari_tatli_zil': tatli_zil,
}


def write_ogg(name, samples):
    samples = samples / np.max(np.abs(samples)) * 0.7  # ~-3 dBFS
    fade = int(RATE * 0.03)
    samples[-fade:] *= np.linspace(1.0, 0.0, fade)
    pcm = (samples * 32767).astype('<i2')
    with tempfile.TemporaryDirectory() as tmp:
        wav_path = os.path.join(tmp, name + '.wav')
        with wave.open(wav_path, 'wb') as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(RATE)
            wav.writeframes(pcm.tobytes())
        out_path = os.path.abspath(os.path.join(OUT_DIR, name + '.ogg'))
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav_path, '-c:a', 'libvorbis', '-q:a', '4', out_path],
                       check=True)
        print(out_path, os.path.getsize(out_path), 'bayt')


if __name__ == '__main__':
    os.makedirs(OUT_DIR, exist_ok=True)
    for sound_name, build in SOUNDS.items():
        write_ogg(sound_name, build())
