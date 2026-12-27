'use strict';

// Kapak resminin baskın renginden, oynatma listesi kartının arkasındaki katlara verilecek yumuşak tonu bulur.
// YouTube'daki gibi: renk kapaktan gelir, parlaklık ve doygunluk ise kartlar birbirine uysun diye dar aralıkta tutulur.

const sharp = require('sharp');

const HUE_BINS = 24;
const LIGHTNESS = 50;
const MAX_SATURATION = 38;

function hueOf(r, g, b, max, chroma) {
  if (max === r) return (((g - b) / chroma) + 6) % 6 * 60;
  if (max === g) return ((b - r) / chroma + 2) * 60;
  return ((r - g) / chroma + 4) * 60;
}

// Ham RGB pikseller → `hsl(28 30% 50%)`. Canlı pikseller daha ağır basar; siyah, beyaz ve gri tona karışmaz.
function colorOfPixels(pixels) {
  const bins = Array.from({ length: HUE_BINS }, () => ({ weight: 0, x: 0, y: 0 }));
  let total = 0;
  for (let i = 0; i + 2 < pixels.length; i += 3) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    if (chroma < 12) continue;
    const hue = hueOf(r, g, b, max, chroma);
    const bin = bins[Math.floor(hue / (360 / HUE_BINS)) % HUE_BINS];
    const angle = hue * Math.PI / 180;
    bin.weight += chroma;
    bin.x += Math.cos(angle) * chroma;
    bin.y += Math.sin(angle) * chroma;
    total += chroma;
  }
  // Ton iki dilimin sınırına düşerse bölünmesin diye her dilim komşularıyla birlikte tartılır.
  const near = index => [-1, 0, 1].map(step => bins[(index + step + HUE_BINS) % HUE_BINS]);
  const sum = (index, key) => near(index).reduce((value, bin) => value + bin[key], 0);
  const best = bins.reduce((top, _bin, index) => (sum(index, 'weight') > sum(top, 'weight') ? index : top), 0);
  const hue = Math.round((Math.atan2(sum(best, 'y'), sum(best, 'x')) * 180 / Math.PI + 360) % 360) % 360;
  const averageChroma = total / (pixels.length / 3);
  const saturation = Math.round(Math.min(MAX_SATURATION, averageChroma));
  return `hsl(${hue} ${saturation}% ${LIGHTNESS}%)`;
}

async function fetchCoverColor(videoId) {
  const response = await fetch(`https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`);
  if (!response.ok) throw new Error(`Kapak alınamadı (${response.status}): ${videoId}`);
  const pixels = await sharp(Buffer.from(await response.arrayBuffer()))
    .resize(64, 36, { fit: 'fill' }).toColourspace('srgb').removeAlpha().raw().toBuffer();
  return colorOfPixels(pixels);
}

module.exports = { colorOfPixels, fetchCoverColor };
