'use strict';

// Tefekkür › İzle › İmanın Şartları: altı esas; her biri Sözler Köşkü'nün o konudaki bölümüyle açılır, Feyyaz Tv'nin
// kısa videolarıyla sürer. scripts/import-iman-sartlari.js bu tanımdan public/iman-sartlari.json dosyasını yazar.
//
//   key          tefekkur-core.js'teki `iman-sartlari` sartlar anahtarlarıyla aynı sıradadır
//   listeler     esasın kaynağı olan oynatma listeleri; script burada olup `videolar`da olmayanı bildirir
//   videolar     sayfadaki sırayla
//   haricBaslik  başlığı buna uyanlar bilerek alınmadı
const GIRIS_LISTESI = 'PLJ60Fn6GQhvw';

const IMAN_SARTLARI = Object.freeze([
  {
    key: 'allah',
    baslik: 'Allah\'a İman',
    listeler: ['PLICVK1myUrS4K5dycaECxrg0ArIuj4Y1L'],
    videolar: {
      'NZMoh16XAxw': { baslik: 'Ölmeden Önce Son 10 Saniye: Allah\'ın İspatı', konu: 'Evrendeki düzen, yaratılıştaki hikmet ve insanın fıtratı üzerinden Allah\'ın varlığının delilleri' },
      'eXNcpvQ7PPg': { baslik: 'İntizam Delili' },
      'PsksdsFFDZ4': { baslik: 'Hâkimiyet Delili' },
      'YZyZTgAGD00': { baslik: 'Azamet ve Kibriya Delili' },
      '6JtK978xW20': { baslik: 'Suretlerin Farklılığı' },
      'nNsX8pekryA': { baslik: 'Yardımlaşma Delili' },
      'i80EkdqPkr4': { baslik: 'Âlemdeki Tasarruf Delili' },
      'uMO9NayEYFw': { baslik: 'Yaratılıştaki Benzerlikler' },
      'aajWN7cwl74': { baslik: 'Rızıktaki Tevhid Mühürleri' },
      '7o2GCkv8CAI': { baslik: 'Âlemdeki Denge' },
      'RiTLdITzRy4': { baslik: 'Kâinatın Muhteşem Düzeni' },
      'P7zWNLFU-SY': { baslik: 'Tevhid Aklın Yoludur' }
    }
  },
  {
    key: 'melekler',
    baslik: 'Meleklere İman',
    listeler: ['PLICVK1myUrS7cG3XtjfJQuvXVeH7EzFz4'],
    videolar: {
      'n4nhMQRdIEA': { baslik: 'İslam\'a Göre Uzaylılar Var mı? Meleklerin İspatı', konu: 'İslam\'ın melekler hakkındaki açıklamaları ve aklî deliller' },
      'mBFFi43gMJo': { baslik: 'Semavat Hayat Sahibi Mahluklarla Doludur' },
      'UjaJx8fObFk': { baslik: 'Kâinat Kitabı Okunmak İçin Yazılmıştır' },
      'acRAGQ4NdmU': { baslik: 'Hayatın Mahiyeti ve Meleklerin Varlığı' },
      's87Sz8CEqDo': { baslik: 'Bütün Dinler Melekleri Kabul Eder' },
      '_eKrn4BJGvs': { baslik: 'İspata Karşı İnkârın Kıymeti Yoktur' },
      'R-zYuomxliU': { baslik: 'Bir Meleğin Varlığı Bütün Meleklere İşaret Eder' },
      'jWowMWByFF0': { baslik: 'Allah\'ı İspat Eden Deliller Melekleri de İspat Eder' },
      'GQxyhEnSloM': { baslik: 'Melekler Tesbih Eden Varlıkların Temsilcileridir' },
      'DftvRcZ650Q': { baslik: 'Görmemek Olmamaya Delil Değildir' },
      'ITyD9TXvCNg': { baslik: 'Peygamberliğin Delilleri Melekleri de İspat Eder' },
      '4MDq0SN4vjs': { baslik: 'Kur\'an\'ın Delilleri Melekleri de İspat Eder' },
      'Eq8FNl2Ep0c': { baslik: 'Her Ölenin Ruhunu Azrail mi Alıyor?' },
      'IU06-ZC3uqg': { baslik: 'Meleklerin Tesir Gücü Var mı?' },
      'i3FX2fXLt1s': { baslik: 'Melekler Kaç Gruba Ayrılır? Büyük Melekler Hangileridir?' },
      '5K7jLCZBVZg': { baslik: 'Allah Melekleri Niçin Yaratmıştır?', konu: 'Meleklerin görevleri' }
    }
  },
  {
    key: 'kitaplar',
    baslik: 'Kitaplara İman',
    listeler: ['PLICVK1myUrS74ir9VM9SxeCokH_8K85gh'],
    // 24 bölümlük alt dizi alınsaydı bu esas ötekilerin toplamı kadar yer tutardı.
    haricBaslik: /Bilimsel Mucizeleri/,
    videolar: {
      'jyoCC5XcBiE': { baslik: 'Kur\'an\'ın 29 Ayrı Mucizesi', konu: 'Bilimsel gerçekler, tarihî keşifler, geleceğe dair haberler ve matematiksel uyum' },
      'DcR7NEo53D8': { baslik: 'Kur\'an\'ın Ezberlenmesi Mucizedir' },
      'WDlZkJwcqBg': { baslik: 'Kur\'an Sürekli Okunduğu Hâlde Usandırmaz' },
      'xqymhuFgDk0': { baslik: 'Ünlü Arap Edebiyatçılarının Kur\'an Hakkındaki Görüşleri' },
      'cNC7WdVa70U': { baslik: 'Kur\'an İnsanlık Tarihinde Eşsiz Bir İnkılap Yapmıştır' },
      'SENOC3GItUc': { baslik: 'Dünyaca Ünlü İsimlerin Kur\'an Hakkındaki Görüşleri', konu: 'İlim, fikir ve siyaset adamlarının sözleri' },
      'kqE95hT6Bb8': { baslik: 'Kur\'an\'ın Benzeri Yazılabilir mi?' },
      'MVP3bo9L5-U': { baslik: 'Kur\'an\'da Hata ve Çelişki Yoktur' },
      '3e7FB2yJ870': { baslik: 'Kur\'an Hz. Muhammed\'in (a.s.m.) Sözleri Olamaz' },
      '4HXAq0NeNdI': { baslik: 'Kur\'an Hiçbir İnsanın Sözüne Benzemez' },
      '8Y2tyCm1TCA': { baslik: 'Dünya\'nın En Alçak Yeri ve Bizans\'ın Zaferi', konu: 'Kur\'an\'ın gaybî haberleri' },
      '1SJqRNyYg9A': { baslik: 'Haman ve Eski Mısır Yazıtları', konu: 'Kur\'an\'ın gaybî haberleri' },
      'tdKTO-ip3cY': { baslik: 'Firavun\'un Boğulması', konu: 'Kur\'an\'ın gaybî haberleri' },
      'nAYm7imth0U': { baslik: 'Firavun\'a Gelen Musibetler', konu: 'Kur\'an\'ın gaybî haberleri' },
      'bxSAzTAiBf0': { baslik: 'Nuh Tufanı', konu: 'Kur\'an\'ın gaybî haberleri' },
      'ZjlGJHvyyVY': { baslik: 'Âd Kavmi\'nin Şehri İrem ve Kalıntıları', konu: 'Kur\'an\'ın gaybî haberleri' },
      'VM_4HEwCu4s': { baslik: 'Mekke\'nin Fethi', konu: 'Kur\'an\'ın gaybî haberleri' },
      'I5QzIJ06cFc': { baslik: 'Sebe Halkı ve Arim Seli', konu: 'Kur\'an\'ın gaybî haberleri' },
      'IMdi2lK1nvk': { baslik: 'Ebu Leheb\'in Küfür Üzere Ölmesi', konu: 'Kur\'an\'ın gaybî haberleri' },
      'fvUPSxzwBy8': { baslik: 'Peygamberimizin (a.s.m.) Korunacağının Bildirilmesi', konu: 'Kur\'an\'ın gaybî haberleri' },
      'Rymoe4jFSGs': { baslik: 'Kur\'an\'ın Korunması', konu: 'Kur\'an\'ın gaybî haberleri' }
    }
  },
  {
    key: 'peygamberler',
    baslik: 'Peygamberlere İman',
    listeler: ['PLICVK1myUrS5yl44jx2Tx3WG9Fk5mbFpU'],
    videolar: {
      'FSlvCqRU5y0': { baslik: 'Tarihin En Etkili 100 İnsanı', konu: 'Peygamberimizin (a.s.m.) gelecekten haberleri, Tevrat ve İncil\'deki müjdeler' },
      'RvNi8a66SvU': { baslik: 'Bu Videoyu İzleyen Deist Olamaz', konu: 'Allah\'ı kabul edip peygamberleri inkâr etmek mümkün mü?' },
      'NzyA8JtohuQ': { baslik: 'Peygamber Olmayan Kimse Peygamberi Taklit Edebilir mi?' },
      'TlH_QsX5JJ8': { baslik: 'Yabancı Filozofların Hz. Muhammed (a.s.m.) Hakkındaki Sözleri' },
      'kQ-psvpzhQA': { baslik: 'İnanç ve Âdetleri Değiştirmesi' },
      '1FWxdd8U5XE': { baslik: 'Güzel Ahlakının Kaynağı Doğruluktur' },
      'RtKN7NL9EFw': { baslik: 'Güzel Sıfatların Tamamında Zirvededir' },
      'bR7LyJDIFpM': { baslik: 'Güzel Ahlak ile Kötü Ahlak Bir Arada Bulunmaz' },
      'TBbT07nQXSg': { baslik: 'Davasındaki Metanet ve Sebat' },
      'EaLmoYrnBh0': { baslik: 'İlminin İlahî Bir İhsan Olması' },
      'mJ0nFwLlmC8': { baslik: 'Getirdiği Hukuk Sisteminin Mükemmelliği' },
      'LzMEwWqZ5RU': { baslik: 'Kur\'an\'ın Delilleri Peygamberliğini de Tasdik Eder' },
      'J9MfCFB92eA': { baslik: 'Ölü Bir Ağacın Dallarında Meyve Olur mu?' },
      'JHswOU0EFcw': { baslik: 'Mucizeleri Peygamberliğine Delildir' },
      'sPLOSD9cutk': { baslik: 'Kısa Zamanda Büyük Bir Devlet Kurması' },
      'GdjYa2vv3vQ': { baslik: 'Gönüllerde Yaptığı Fetih' },
      'IUqS-FU6Y6M': { baslik: 'Dinin Bütün Emir ve Yasaklarına Uyması' },
      'p_ZzMxGBCNo': { baslik: 'Sözlerinin Hâlâ Akıllarda ve Ruhlarda Hükmetmesi' },
      'hK-qpNca0AY': { baslik: 'Ay\'ın Yarılması Mucizesi' }
    }
  },
  {
    key: 'ahiret',
    baslik: 'Ahirete İman',
    listeler: ['PLICVK1myUrS6H7D--mMd8xdMER3B9vTlE'],
    videolar: {
      'YdP4PLog-bA': { baslik: 'Ölümden Sonra Dirilişin Aklen İspatı', konu: 'Yaratılışın sırlarından Allah\'ın sonsuz kudretine, şefkatine ve adaletine uzanan deliller' },
      '_CP0qlfmj1s': { baslik: 'Saltanat Delili' },
      'RPVHGnKRjl4': { baslik: 'Merhamet Delili' },
      'Hu128MdxmNg': { baslik: 'İzzet Delili' },
      '49GfPxNaUww': { baslik: 'Hikmet Delili' },
      'hCkh_vgA0As': { baslik: 'Adalet Delili' },
      'WemutKE_qdU': { baslik: 'Cömertlik Delili' },
      'HdSeLR3sWfs': { baslik: 'Güzellik ve Kemal Delili' },
      'pUmnwSHMB7A': { baslik: 'Dualara İcabet Delili' },
      'L9P8qmJ5jQs': { baslik: 'Haşmet ve Celal Delili' },
      'wtKQpsHdbe8': { baslik: 'Muhafaza Delili' }
    }
  },
  {
    key: 'kader',
    baslik: 'Kadere İman',
    listeler: ['PLICVK1myUrS4Ns9mr-e6jtNfTaR5tMfVC'],
    videolar: {
      'tzZ3tzjHM2k': { baslik: 'Kader Hakkında En Çok Sorulan Sorular', konu: 'İlahî ilim, insan iradesi ve sorumluluk arasındaki ilişki' },
      'J4ihO7FQB9s': { baslik: 'Kadere İmanın Önemi' },
      'rCUtd1p1Lrw': { baslik: 'Kader Hakkında Konuşmak Doğru mu?' },
      'qXOEb5K9mGM': { baslik: 'Kader, Kaza ve Cüz-i İrade Nedir?' },
      'YQn9hGXq39E': { baslik: 'Kadere İman, İmanın Şartı mıdır?' },
      '3OCiTa_I6_s': { baslik: 'Kaderi Neden Anlayamıyoruz?', konu: 'Allah\'ın ezelî oluşu' },
      'ifut6JzRzmk': { baslik: 'İnsan Kaderin Mahkûmu mudur? 1. Bölüm' },
      'NJuXi0h_2X0': { baslik: 'İnsan Kaderin Mahkûmu mudur? 2. Bölüm' },
      '8cKvPJvZD9I': { baslik: 'İnsan Kaderin Mahkûmu mudur? 3. Bölüm' },
      'EfisfR3ySfE': { baslik: 'İnsan Kaderin Mahkûmu mudur? 4. Bölüm' },
      'O5NGj7WORJE': { baslik: 'İnsan Kaderin Mahkûmu mudur? 5. Bölüm' },
      'B_db_hsqhhk': { baslik: 'İnsan Kaderin Mahkûmu mudur? 6. Bölüm' },
      'Gp6XKa6zVg4': { baslik: 'İnsan Kaderin Mahkûmu mudur?' },
      'Q8SE8qKBB3c': { baslik: 'Cüz-i İrade Nedir?' },
      'HUI2Lbx4tSw': { baslik: 'İyiliğin Allah\'tan, Kötülüğün Kuldan Olması Ne Demektir?' },
      'kOjTmw2W2hc': { baslik: 'Kader Değişir mi?' },
      '2FcPKXiFZeE': { baslik: 'Evlilik Kader midir?' },
      'buF1hwgxfis': { baslik: 'Katil Öldürmeseydi Yine Ölecek miydi?' },
      'lVSmdlp1UWo': { baslik: 'Sonumuz Belliyse Neden Dünyaya Geliyoruz?' },
      'xfgPNk6s3NY': { baslik: 'Kalplerin Mühürlenmesi Ne Demektir?' }
    }
  }
]);

module.exports = { GIRIS_LISTESI, IMAN_SARTLARI };
