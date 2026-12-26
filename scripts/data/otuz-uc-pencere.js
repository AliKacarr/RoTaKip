'use strict';

// Tefekkür › Oku › Kâinat Kitabı: Otuz Üçüncü Söz'ün pencereleri. scripts/import-otuz-uc-pencere.js bu tanımdan
// public/otuz-uc-pencere.json dosyasını yazar; metnin kendisi Kitaplık'taki Sözler'den gelir.
//
//   ad       pencerenin adı; ders videosunun başlığındaki addır ("1. Pencere - İhtiyaç Penceresi" → "İhtiyaç"), yalnız yazımı
//            düzeltildi. 31. pencerenin iki dersi ayrı ad taşır; pencereye metindeki adı verildi ("Şu pencere insan penceresidir")
//   dersler  pencerenin Mehmed Yıldız'ın listesindeki dersleri: `id` YouTube kimliği, `ad` dersin pencereninkinden ayrı adı

// "33. Söz 33 Pencere" oynatma listesi.
const DERS_LISTESI = 'PLIbMQVUKxl0TW13qlBk9xEl3bCdWksxPI';

// Kitaplık'taki Sözler'in Otuz Üçüncü Söz sayfaları (sonraki sayfada Lemaat başlar).
const SAYFALAR = Object.freeze([719, 758]);

const PENCERELER = Object.freeze([
  { ad: 'İhtiyaç', dersler: [{ id: 'PmCpeu9uhv8' }] },
  { ad: 'İmkân', dersler: [{ id: 'mj295h4LXww' }] },
  { ad: 'Terbiye', dersler: [{ id: '8Lf2TrAxfi4' }] },
  { ad: 'İstidat, İhtiyaç, Iztırarî', dersler: [{ id: 'fxWAGh3pY1Q' }] },
  { ad: 'Def\'î ve Âni Yaratma', dersler: [{ id: 'UGibzJKopYE' }] },
  { ad: '12 Âlem', dersler: [{ id: 'KZrvr7Ov3R4' }] },
  { ad: 'Marifetullah\'a Giden 4 Yol', dersler: [{ id: 'w6vz6NUc1XQ' }] },
  { ad: 'Enbiya, Evliya, Asfiya', dersler: [{ id: 'Fh7bo0drgTg' }] },
  { ad: 'İbadet', dersler: [{ id: 'oomThC6iowY' }] },
  { ad: 'Yardımlaşma', dersler: [{ id: 'gHDiRd1sJSs' }] },
  { ad: 'Vahdetteki Kolaylık', dersler: [{ id: '3KayFHl6Iqw' }] },
  { ad: 'Kalıp', dersler: [{ id: 'eY4CxpBNUbI' }] },
  { ad: 'Tesbih', dersler: [{ id: 'gFvxx1_UVlQ' }] },
  { ad: 'Melekût', dersler: [{ id: 'Jd2ZVQtHw0M' }] },
  { ad: 'Suret', dersler: [{ id: '3ayFqMhQcPg' }] },
  { ad: 'İnayet', dersler: [{ id: 'l5_2FYpRL28' }] },
  { ad: 'Bol ve Ucuz İcat', dersler: [{ id: '5L6GyKMzxf4' }] },
  { ad: 'Dülger', dersler: [{ id: 'PUJZb30Roe8' }] },
  { ad: 'İntak', dersler: [{ id: 'YANthklDGSc' }] },
  { ad: 'Teferruat', dersler: [{ id: 'qFSMkbSpdjE' }] },
  { ad: 'Güneş', dersler: [{ id: 'RfbjL7vFLZ4' }] },
  { ad: 'Arz', dersler: [{ id: 'O2mDOXC0_4Q' }] },
  { ad: 'Hayat', dersler: [{ id: '67RA2DCMuwg' }] },
  { ad: 'Ölüm', dersler: [{ id: 'sTW4KKChwNA' }] },
  { ad: 'Mümkün ve Vücub', dersler: [{ id: 'U9n6KP6k3s4' }] },
  { ad: 'Muhabbet ve Aşk', dersler: [{ id: '1OY4frYtsFo' }] },
  { ad: 'Tesirsiz Sebepler', dersler: [{ id: 'Z0jT1XsVWis' }] },
  { ad: 'Sima', dersler: [{ id: 'd6t6YyLWbGg' }] },
  { ad: 'Sarı Çiçek', dersler: [{ id: 'jr8z8DbCFRQ' }] },
  { ad: 'İmkân ve Hudûs', dersler: [{ id: 'mRxDlKclX6M', ad: 'Düzen ve Kaos' }, { id: '2v8TTUYFxKI', ad: 'İmkân ve Hudûs' }] },
  { ad: 'İnsan', dersler: [{ id: 'xAgDsBM4S1Y', ad: 'Zıddiyet, Ayniyet, Nakış' }, { id: 'mfb6-b0Gx6Y', ad: 'Ruh' }] },
  { ad: 'Hz. Muhammed (a.s.m.)', dersler: [{ id: 'Ic-GphGnoYc' }] },
  { ad: 'Kur\'an', dersler: [{ id: 'o1Hhlrfp0e8' }] }
]);

// Listede olup bir pencerenin dersi olmayan videolar.
const HARIC_DERSLER = Object.freeze({
  'G_Jlm8jX-X0': 'pencere dersi değil (Sebepler Perdedir)',
  '6gHJ6_w6p80': '10. pencerenin (Yardımlaşma) ikinci kaydı'
});

module.exports = { DERS_LISTESI, HARIC_DERSLER, PENCERELER, SAYFALAR };
