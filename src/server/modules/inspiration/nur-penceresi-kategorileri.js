'use strict';

// Nur Penceresi kategorilerinin elle verilen düzeni. Adlar ve alt başlıklar siteden gelir (scripts/import-nur-penceresi.js,
// `nur_penceresi_kategorileri`); burada yalnız kitapların sırası ve yazılışı ile konuların başlıkları vardır.
// Anahtar site adresinin son parçasıdır. Burada olmayan kitap sona, konu "Diğer konular"a düşer.

const KITAPLAR = Object.freeze({
  sozler: 'Sözler',
  mektubat: 'Mektubat',
  lemalar: 'Lem\'alar',
  sualar: 'Şualar',
  'mesnevi-i-nuriye': 'Mesnevî-i Nuriye',
  'isaratul-icaz': 'İşaratü\'l-İ\'caz',
  'barla-lahikasi': 'Barla Lâhikası',
  'kastamonu-lahikasi': 'Kastamonu Lâhikası',
  'emirdag-lahikasi': 'Emirdağ Lâhikası',
  'sikke-i-tasdik-i-gaybi': 'Sikke-i Tasdik-i Gaybî',
  'tarihce-i-hayat': 'Tarihçe-i Hayat',
  muhakemat: 'Muhakemat',
  munazarat: 'Münazarat',
  sunuhat: 'Sünuhat',
  'hutbe-i-samiye': 'Hutbe-i Şamiye',
  tuluat: 'Tulûat',
  suaat: 'Şuâât',
  rumuz: 'Rumuz',
  'hizmet-rehberi': 'Hizmet Rehberi',
  'asar-i-bediiye': 'Âsâr-ı Bediiyye',
  'divan-i-harb-i-orfi': 'Divan-ı Harb-i Örfî',
  'arapca-mesnevi-i-nuriye-tercumesi': 'Mesnevî-i Nuriye (Arapça Tercümesi)',
  'arapca-isaratul-icaz-tercumesi': 'İşaratü\'l-İ\'caz (Arapça Tercümesi)'
});

const DIGER_KONULAR = 'Diğer konular';

const KONU_GRUPLARI = Object.freeze([
  {
    ad: 'İman esasları',
    konular: [
      'iman', 'imanin-guzellikleri', 'allahin-varligi-ve-birligi', 'marifetullah', 'tevhid-vahdet-ehadiyet', 'esma-i-ilahiye',
      'ism-i-azam', 'kudret', 'rahmet', 'meleklere-iman', 'kutsal-kitaplar', 'peygamberler-peygamberimiz-asm',
      'peygamberligin-gerekliligi-delilleri', 'mucizeler', 'mirac', 'kader', 'kufur-ve-isyan', 'gayb'
    ]
  },
  {
    ad: 'Ölüm ve ahiret',
    konular: ['ahirete-iman-hasir-dirilis', 'olum', 'kabir-hayati', 'kiyamet', 'cennet-cehennem', 'beka', 'ruhlar', 'mehdi-mesih-sufyan-deccal']
  },
  {
    ad: 'İbadet ve mübarek günler',
    konular: [
      'ibadet', 'namaz', 'tahiyyat-salli-barik', 'ramazan-i-serif-ve-oruc', 'hacc', 'zekat', 'dua-beddua', 'zikir',
      'salavat', 'besmele', 'sunnet-i-seniyye', 'takva', 'haramlar-gunahlar', 'faiz-riba', 'tesettur', 'kadir-gecesi',
      'berat-kandili', 'regaib-kandili', 'mevlid-kandili'
    ]
  },
  {
    ad: 'Ahlak ve nefis terbiyesi',
    konular: [
      'ihlas', 'riya-gosteris', 'sabir', 'sukur', 'nimet', 'iktisat-israf', 'hirs', 'kardeslik', 'dusmanlik-haset', 'giybet',
      'dogruluk-yalan', 'adalet', 'ask-sevgi-muhabbet', 'acz-fakr-sefkat-tefekkur', 'umit', 'yeis-ucb-gurur-su-i-zan', 'tembellik',
      'gayret-himmet-calismak-faaliyet', 'nefis', 'nisyan-unutma-ulfet', 'ene-benlik', 'vesvese', 'seytan', 'terbiye',
      'duygular-huy-karakter', 'akil-kalp-latifeler', 'cerbeze', 'ehil-olma-ehliyet'
    ]
  },
  {
    ad: 'İnsan ve hayat',
    konular: [
      'insan', 'hayat', 'dunya', 'rizik', 'genclik', 'ihtiyarlar', 'hastalik-bela-musibetler', 'deprem', 'anne-baba-hakki',
      'aile-kadin-evlilik-cocuk-egitimi', 'ruya', 'hayir-ser-tahrip-tamir'
    ]
  },
  {
    ad: 'Kâinat ve bilim',
    konular: [
      'yaratilis', 'tabiat', 'tesaduf', 'sebepler', 'zerre', 'gokyuzu-yildizlar', 'alemler', 'varlik-yokluk',
      'eserden-muessire-gecis', 'bilim-veteknoloji'
    ]
  },
  {
    ad: 'Kur\'an, hadis ve ilim',
    konular: [
      'kuran-i-kerim', 'kuran-ve-felsefenin-karsilastirilmasi', 'hadis-muhaddis', 'ilham-vahiy', 'ilim-alim-alim',
      'ictihad-mezhep-ve-mesrepler', 'tarikat-ve-tasavvuf', 'sahabeler', 'alevilik-sunnilik-siilik', 'fetret', 'medrese'
    ]
  },
  {
    ad: 'Risale-i Nur ve hizmet',
    konular: [
      'risale-i-nur', 'risale-i-nura-isaretler', 'bediuzzaman-said-nursi', 'nur-talebesi-talebeligi', 'hizmet-dustur-ve-metotlari',
      'teblig', 'mesveret', 'tesanud-teavun'
    ]
  },
  {
    ad: 'Toplum',
    konular: [
      'islamiyet-muslumanlik', 'diger-dinler', 'gayr-i-muslimlerle-hukukumuz', 'avrupa-terakki-ustunluk', 'hurriyet-mesrutiyet',
      'hukumet', 'siyaset', 'irkcilik', 'guncel-meseleler'
    ]
  },
  { ad: DIGER_KONULAR, konular: ['muhtelif'] }
]);

module.exports = { DIGER_KONULAR, KITAPLAR, KONU_GRUPLARI };
