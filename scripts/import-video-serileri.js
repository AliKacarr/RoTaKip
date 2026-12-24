'use strict';

// Tefekkür > İzle bölümlerinin sıralı video serilerini (Siyer, Dört Halife, Kırmızı Asa) YouTube oynatma listelerinden hazırlar.
//
//   node scripts/import-video-serileri.js            # oynatma listelerini okur, public/video-serileri.json yazar
//   node scripts/import-video-serileri.js --dry-run  # yalnız rapor verir, dosyaya yazmaz
//
// Gerekli ortam değişkeni: YOUTUBE_API_KEY (.env). Seriler sabit olduğundan veritabanı kullanılmaz; çıktı statik
// dosya olarak sunulur ve istemci `/video-serileri.json` adresinden okur (tefekkur-seri.js).
// Yeni seri eklemek için: SERILER'e bir satır, istemcide `ns.SECTIONS`a `kind: 'seri'` kaydı ve sunucudaki
// `TEFEKKUR_SECTIONS` izin listesine anahtar.

require('dotenv').config();

const fs = require('fs');
const path = require('path');

const { parseIsoDurationSeconds } = require('../src/server/shared/youtube-links');
const { fetchPlaylistItems, fetchVideoDetails } = require('./import-kuran-videolari');

const OUTPUT_FILE = path.join(__dirname, '..', 'public', 'video-serileri.json');
const PLAYABLE_PRIVACY = new Set(['public', 'unlisted']);

// `key` istemcideki `?bolum=` değeridir. `bolumler` YouTube başlıklarının sade hâlini ve videonun açıklamasından
// özetlenen konuyu verir (video kimliğiyle); burada olmayan video başlığı kendiliğinden sadeleştirilir.
// `tanitim: true` bölüm sayılmaz (numarası ve ilerlemeye katkısı yoktur); `etiket` satırda "Fragman" yerine yazar.
const SERILER = Object.freeze([
  {
    key: 'siyer',
    baslik: 'Siyer',
    playlistId: 'PL-LCj5c6etGVqRf4LBS3tuZRjJc-kDBE6',
    expected: 11,
    bolumler: {
      '9jO-19RhyCs': { baslik: 'İlk Vahiy ve İslam\'ın Doğuşu', konu: 'Peygamber Efendimiz\'in (a.s.m.) kutlu yolculuğu ve Mekke\'de ilk vahiy' },
      '84wbtzwrooE': { baslik: 'İslam\'ın En Zor Günleri', konu: 'Açıktan davet, ilk Müslümanlara yapılan zulümler ve Habeşistan\'a hicret' },
      '-JDnzlgqIC0': { baslik: 'Hz. Hamza ve Hz. Ömer\'in Müslüman Oluşu', konu: 'İnançların açıkça ilan edilmesi ve müşriklerin ambargosu' },
      'c5f3p3H_FuI': { baslik: 'Resûlullah\'ın En Zor Günü', konu: 'Taif\'te yaşananlar, Miraç mucizesi ve Akabe biatları' },
      'EJaXdI7wob4': { baslik: 'Ödül Avcıları Resûlullah\'ın Peşinde', konu: 'Medine\'ye hicret, muhacir ve ensar kardeşliği' },
      '0-4STSwIL9U': { baslik: 'Ebu Cehil\'in Son Sözü ve Bedir Savaşı', konu: 'Bedir Savaşı ve Kaynukaoğullarının Medine\'den sürülüşü' },
      'SsmjpWYuTZA': { baslik: 'Uhud Savaşı', konu: 'Uhud\'daki cesaret ve fedakârlık, Benî Nadîr\'in Medine\'den sürülüşü' },
      'FiXUZmp50ag': { baslik: 'Hendek Savaşı', konu: 'İfk Hadisesi ve Hendek Savaşı' },
      'emK0ikw_8rE': { baslik: 'Peygamberimizden Dünya Liderlerine Mektup', konu: 'Davet mektupları, Hudeybiye Antlaşması ve Hayber' },
      '0vCzJJyqSiY': { baslik: 'Mekke\'nin Fethi ve Halid bin Velid\'in Savaş Taktiği', konu: 'Mute Savaşı, Mekke\'nin fethi ve büyük af' },
      'U9W5x6lm--Y': { baslik: 'Medine\'de Hüzün Vakti', konu: 'Peygamber Efendimiz\'in (a.s.m.) son günleri ve vefatı' }
    }
  },
  {
    key: 'dort-halife',
    baslik: 'Dört Halife',
    playlistId: 'PL-LCj5c6etGWMg3gREQmadRA-xFYct7EQ',
    expected: 5,
    bolumler: {
      'IKCuqBY4M8Y': { baslik: 'Dört Halife Serisi Fragmanı', konu: 'Resûlullah\'tan (a.s.m.) sonra ümmeti neler bekliyordu?', tanitim: true },
      'VV3941coVn0': { baslik: 'Hz. Ebu Bekir\'in Hayatı', konu: 'Resûlullah\'ın (a.s.m.) ardından ümmeti ayakta tutan mücadelesi' },
      'TjM9wlLoitY': { baslik: 'Hz. Ömer\'in Hayatı', konu: 'Adaleti ve Kudüs\'ün fethi' },
      'gv_NoVNx_8k': { baslik: 'Hz. Osman\'ın Hayatı', konu: 'Kuşatma altındaki son günleri ve şehadeti' },
      '7_WwduW2VEw': { baslik: 'Hz. Ali\'nin Halifelik Döneminde Yaşananlar', konu: 'Cemel ve Sıffin olayları, sahabelerin fedakârlığı' }
    }
  },
  {
    key: 'kirmizi-asa',
    baslik: 'Kırmızı Asa',
    playlistId: 'PLD4cFlbKVT9eY5lDVETqE-W-IlTF98slg',
    expected: 8,
    bolumler: {
      'HDrNFzcN2qw': { baslik: 'Organik Bilim', konu: 'Kırmızı Asa serisinin tanıtımı', tanitim: true, etiket: 'Tanıtım' },
      'qU87-1e5Ekw': { baslik: 'Ateizmi Big Bang\'den Kurtarıyoruz!', konu: 'Allah\'ın varlığı tartışmalarındaki önemli bir hata ve Kırmızı Asa metodu' },
      'MaPdk4IYFOM': { baslik: 'Bilimin İçindeki Din ve Özgür Akıl', konu: 'Bilim gerçekten objektif mi? Natüralizm ve bilimsellik ilişkisi' },
      '0EVOvraUi7M': { baslik: 'Bilim Boşluk Doldurur mu?', konu: 'Bilim neyi açıklar? "Boşlukların Tanrısı" iddiası' },
      'fMmLwjSNOxM': { baslik: 'Evrende Düzen mi Var, Kaos mu?', konu: 'Düzenin ölçütleri, kuantum fiziği ve kaos teorisi' },
      '0xQ3DN3r7mU': { baslik: 'Hani İnançları Bilime Sokmayacaktık!', konu: 'Tesadüf iddiası ve doğa yasaları' },
      'c92bmeAHYjo': { baslik: 'Bilim Adamları Neden Ateist?', konu: 'Vahyin bakışına göre âlimlik ve cahillik' },
      'elqFdofqevI': { baslik: 'Natüralizm İşe Yarar mı?', konu: 'Final: "Bilimsel metodun doğruluğunu nereden biliyoruz?" sorusu' }
    }
  }
]);

// "Uhud Savaşı - Yapay Zeka Görselli Siyer Serisi - EY RESUL - Bölüm 7" → "Uhud Savaşı": seri adı, bölüm numarası
// ve tanıtım parçaları atılır. Geriye bir şey kalmazsa başlık olduğu gibi döner.
const NOISE_PATTERN = /yapay zek[aâ]|ey resul|serisi|b[oö]l[uü]m/i;

function cleanSeriesTitle(rawTitle) {
  const title = String(rawTitle || '').trim();
  const parts = title.split(/\s+[-–|]\s+/).map(part => part.trim()).filter(Boolean);
  return parts.filter(part => !NOISE_PATTERN.test(part)).join(' - ') || title;
}

// Oynatma listesi + video ayrıntıları → serinin bölümleri. Numara, tanıtımlar dışında listedeki sıradır; oynatılamayan
// video atlansa da sonrakilerin numarası kaymaz.
function buildEpisodes(playlistItems, details, bolumler = {}) {
  const items = [];
  const skipped = [];
  const untitled = [];
  let no = 0;
  playlistItems.forEach(entry => {
    const videoId = entry.contentDetails?.videoId;
    if (!videoId) return;
    const edited = Object.hasOwn(bolumler, videoId) ? bolumler[videoId] : null;
    const tanitim = edited?.tanitim === true;
    if (!tanitim) no += 1;
    const video = details.get(videoId);
    const rawTitle = entry.snippet?.title;
    const sureSaniye = parseIsoDurationSeconds(video?.contentDetails?.duration);
    const playable = video
      && video.status?.embeddable === true
      && PLAYABLE_PRIVACY.has(video.status?.privacyStatus)
      && sureSaniye > 0;
    if (!playable) {
      skipped.push(rawTitle || videoId);
      return;
    }
    if (!edited) untitled.push(rawTitle || videoId);
    items.push({
      no: tanitim ? 0 : no,
      videoId,
      baslik: edited?.baslik || cleanSeriesTitle(rawTitle),
      konu: edited?.konu || '',
      sureSaniye,
      ...(tanitim ? { tanitim: true } : {}),
      ...(tanitim && edited.etiket ? { etiket: edited.etiket } : {})
    });
  });
  return { items, skipped, untitled };
}

async function buildSeries(series, apiKey) {
  const playlistItems = await fetchPlaylistItems(series.playlistId, apiKey);
  const videoIds = playlistItems.map(item => item.contentDetails?.videoId).filter(Boolean);
  const details = await fetchVideoDetails(videoIds, apiKey);
  const { items, skipped, untitled } = buildEpisodes(playlistItems, details, series.bolumler);
  const kanalAdi = String(playlistItems[0]?.snippet?.videoOwnerChannelTitle || playlistItems[0]?.snippet?.channelTitle || '').trim();
  return { built: { baslik: series.baslik, kanalAdi, oynatmaListesi: series.playlistId, items }, skipped, untitled };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY tanımlı değil (.env).');

  const results = await Promise.all(SERILER.map(series => buildSeries(series, apiKey)));
  const seriler = {};
  results.forEach(({ built, skipped, untitled }, index) => {
    const { key, expected } = SERILER[index];
    seriler[key] = built;
    console.log(`${key}: ${built.items.length}/${expected} video (${built.kanalAdi})`);
    skipped.forEach(text => console.warn(`  Oynatılamıyor, atlandı: ${text}`));
    untitled.forEach(text => console.warn(`  Elle yazılmış başlığı yok, sadeleştirildi: ${text}`));
    if (built.items.length !== expected) console.warn(`  Uyarı: ${expected} video bekleniyordu.`);
  });

  if (dryRun) {
    console.log('Dry run: dosyaya yazılmadı.');
    return;
  }
  const output = { guncelleme: new Date().toISOString().slice(0, 10), seriler };
  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(`Yazıldı: ${path.relative(process.cwd(), OUTPUT_FILE)}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Beklenmeyen hata:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildEpisodes, cleanSeriesTitle };
