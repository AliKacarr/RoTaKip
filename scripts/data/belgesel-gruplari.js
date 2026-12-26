'use strict';

// Tefekkür › İzle › Yaratılış Mucizeleri (`?bolum=belgesel`): TRT Belgesel ve Feyyaz Tv kanallarının oynatma
// listelerinden elle seçilen videolar. Ölçüt süre değil konudur; kısa kesitler de alınır. Açıklamasında açık bilgi
// hatası olanlar alınmaz. scripts/import-belgeseller.js bu tanımdan public/belgeseller.json dosyasını yazar.
//
//   key       `?bolum=belgesel&mod=<key>`; tefekkur-core.js'teki `gruplar` anahtarlarıyla aynı sıradadır
//   kanal     sayfada yazan kanal adı; yoksa TRT Belgesel
//   listeler  grubun kaynağı olan oynatma listeleri; script burada olup `videolar` ya da `haric`te olmayanı bildirir
//   videolar  sayfadaki sırayla; `belgesel` birden çok belgeselin birleştiği grupta satırda "3. Video" yerine yazar
//   kapak     grup listesindeki resmin videosu; yoksa ilk videonunki kullanılır
//   haric     bilerek alınmayanlar (fragman, konu dışı, aynı içerik, hatalı bilgi)
const FEYYAZ_TV = 'Feyyaz Tv';

const BELGESEL_GRUPLARI = Object.freeze([
  {
    key: 'alemdeki-mucizeler',
    baslik: 'Âlemdeki Mucizeler',
    kanal: FEYYAZ_TV,
    kapak: 'nr7TgNKM7pE',
    listeler: ['PLICVK1myUrS6KEn7ZBC9jobnBrD7B6hOj'],
    videolar: {
      'nr7TgNKM7pE': { baslik: 'Güneş Sistemindeki Denge', konu: 'Güneş\'ten Neptün\'e gezegenler arasında bir yolculuk' },
      'OJ-86FR3rc0': { baslik: 'Güneş İnsana Sesleniyor' },
      'cEz6sNRBVz0': { baslik: 'Hızlı ve Güvenli', konu: 'Dünya\'nın Güneş etrafındaki sarsıntısız yolculuğu' },
      '_Ab6qSMQ39A': { baslik: 'Suyu Dökmeden', konu: 'Hızla dönen Dünya\'da denizlerin yerinde durması' },
      'Cr4i3pNHVGU': { baslik: 'Yağmurun Sahibi Kimdir?', konu: 'Yağmurda görünen isim ve sıfatlar' },
      'lkVsJh7_zSQ': { baslik: 'Yağmur Damlalarındaki Mucize', konu: 'Damlaların yere tane tane inişi' },
      'j5_e2_h9oBA': { baslik: 'Bulutlar İnsanların Yardımına Nasıl Koşuyor?' },
      'iyIIkFY5Kds': { baslik: 'Kar Tanelerinin Birbirine Benzememesi' },
      '44225xEsajw': { baslik: 'Yeryüzü Sofrasını Kim Kurdu?', konu: 'Her bahar kurulan sofra ve gelen rızıklar' },
      'lKovTD2RCOM': { baslik: 'Kâinattaki Bu Düzeni Kuran Kim?', konu: 'Bir tohumun çiçekle, türüyle ve kâinatla ilişkisi' },
      'mIlRXH2duFU': { baslik: 'Bakıp Göremediklerimiz' },
      '0OJjy18KLzs': { baslik: 'Bir Harf Kâtipsiz Olamaz', konu: 'Tek bir harften kâtibine giden yol' },
      '0qZkDKRtotU': { baslik: 'Bir Kitap Kâtipsiz Olamaz', konu: 'Sayfadaki mananın yazarını göstermesi' },
      '4V3Iv62WqEs': { baslik: 'Ayasofya Nasıl Vücut Buldu?', konu: 'Bir cami ile bir hücrenin karşılaştırılması' },
      'PFJWmxLwfmc': { baslik: 'Sebep ile Netice Arasındaki Uyumsuzluk', konu: 'Basit sebepler, harika neticeler' },
      'ss_2P9CK3RU': { baslik: 'Daktilo Başındaki Maymun', konu: 'Rastgele tuşlarla anlamlı bir kelime yazma ihtimali' }
    },
    haric: {
      '3NW_cTzcows': 'aynı içerik (8K sürümü alındı)',
      '8VmQali69oc': 'aynı içerik (Bir Kitap Kâtipsiz Olamaz)',
      'KsJKKS4Sh4k': 'hatalı bilgi (buharlaşma için gereken kömür bin kat fazla)',
      'V74IclPwTQA': 'hatalı bilgi (atmosfer "taştan daha sert")',
      'VPK93LIGjbs': 'hatalı bilgi (atmosfer "taştan daha sert")'
    }
  },
  {
    key: 'uzay',
    baslik: 'Uzayın Bilinmeyenleri',
    listeler: ['PL1NMKszIR_pR3_7Y_LkLu8060QUwXhoc2'],
    videolar: {
      'S4n_YR-xuAk': { baslik: 'Gök Bilimi', konu: 'Ay ve Güneş tutulmaları, gezegenlerin uzaklığı, ışık yılı ve Samanyolu' },
      '3aJ90Y3G7eM': { baslik: 'Evrenin Sırları', konu: 'Dünya\'nın oluşumu ve yaşının hesaplanması' },
      '7OcM719UOro': { baslik: 'Evreni Test Etmek', konu: 'Evrenin sınırları ve bilim insanlarının onu anlama çabası' },
      'SA2lbGp1NDU': { baslik: 'Bizi Bir Arada Tutan Kuvvet', konu: 'Kütle çekimi: Galileo, Newton, Einstein ve karanlık madde' },
      'VgoyV_ghAdo': { baslik: 'Zamanı Yakalamak', konu: 'Ay ve mevsimlerden atom saatlerine zamanın ölçülmesi' },
      'TMRq9HCoiXQ': { baslik: 'Yaşamak İçin Bir Evren', konu: 'İnsanın dünyadaki mücadelesi ve başka gezegen arayışı' },
      'blQnQqiUADs': { baslik: 'Gelecekte Yaşanabilecek Gök Cisimleri', konu: 'Hayat için suyun önemi ve su aranan uydularla gezegenler' },
      'xP8tNGplhoE': { baslik: 'Mars\'ta Hayat Var mı?', konu: 'Kızıl Gezegen\'in çölleri ve dağları' },
      'dvBerqIoBaI': { baslik: 'CERN\'de Deneyler Nasıl Yapılıyor?', konu: 'Maddenin yapısını araştıran atom deneyleri' },
      'SDa7VVJNEwk': { baslik: 'Dünya Kaç Yaşında?' },
      'E7HV59xoD54': { baslik: 'Mars\'taki Su İzleri' },
      'H7ImdElLh74': { baslik: 'Çekiç mi Önce Düşer, Tüy mü?', konu: 'Galileo\'nun sürtünmesiz ortamda düşme deneyi' },
      'Qq7siqnqg3A': { baslik: 'Atomların Çarpışması' },
      'vKL3ESUcF4c': { baslik: 'Maddelerin Yaşı Nasıl Hesaplanır?', konu: 'Radyokarbon ile tarihlendirme' },
      'GskKqsbdj1Y': { baslik: 'En Hassas Saat', konu: 'Atom saatleri' },
      'nAVmcI_OSvE': { baslik: 'Dünya\'ya En Çok Benzeyen Gezegenlerden Biri', konu: '40 ışık yılı uzaklıktaki TRAPPIST-1 e' }
    },
    haric: {
      'UnmVkVs5YMc': 'konu dışı (nükleer enerji)',
      '0fn6Gj60ZIM': 'konu dışı (yerleşik hayat)',
      'ERbKjAoCvu0': 'konu dışı (ampul)',
      'P2NfJEjQqrs': 'konu dışı (ampul)',
      'bgpHom6lALs': 'fragman'
    }
  },
  {
    key: 'evren-ve-dunya',
    baslik: 'Evren ve Dünya',
    listeler: ['PL1NMKszIR_pQpyBg-0ZpVBvfca_DSRip4', 'PL1NMKszIR_pT6t1HSmvDHX5mR9Pr35x7N'],
    videolar: {
      'fXV6A80WEkI': { baslik: 'Kusursuz Denge: Dünya', belgesel: 'Kusursuz Denge', konu: 'Oksijenle nefes arasındaki kusursuz denge, Güneş Sistemi, Dünya ve Ay' },
      '-9GxEflmaeQ': { baslik: 'Herkese Yetecek Kadar Oksijen Nasıl Oluşuyor?', belgesel: 'Kusursuz Denge' },
      'V2qMyy1cXUY': { baslik: 'Yeni Başlayanlar İçin Evren', belgesel: 'Yeni Başlayanlar İçin Evren', konu: 'Evrenin işleyişi, yıldızlar ve galaksiler' },
      'GGDrzwf5QNM': { baslik: 'Güneş\'in Sıkıştırma Gücü', belgesel: 'Yeni Başlayanlar İçin Evren', konu: 'Kütle çekiminin madde üzerindeki etkisi' },
      'ob7IsdzeHdY': { baslik: 'İnanılmaz Evren', belgesel: 'İnanılmaz Evren', konu: 'Teleskoplarla gökyüzü, Güneş Sistemi ve öte gezegenler' }
    },
    haric: { 'jnnWi6mX72E': 'fragman' }
  },
  {
    key: 'turlerin-izinde',
    baslik: 'Türlerin İzinde',
    listeler: [],
    videolar: {
      'H6xWot79kKs': { baslik: 'Yerköprü Şelalesi ve Sakaryabaşı', konu: 'Suların mücevherleri diatomlar: Mersin ve Eskişehir' },
      '1oYq1tWTFB4': { baslik: 'Gökpınar Gölü ve Şuğul Kanyonu', konu: 'Sivas\'ın göllerinde diatom arayışı' },
      'u_P3H2-Hqcs': { baslik: 'Aygır, Van ve Nemrut Gölleri', konu: 'Bitlis\'in krater göllerinde diatom arayışı' },
      'AQjAehKXtlQ': { baslik: 'Suluin Mağarası ve Kırkgöz', konu: 'Antalya\'nın su altı mağarasında diatom arayışı' },
      '6XfdWYNijHA': { baslik: 'Sultan Sazlığı ve Kapuzbaşı', konu: 'Kayseri\'nin sazlığında ve şelalesinde diatom arayışı' }
    }
  },
  {
    key: 'antarktika',
    baslik: 'Antarktika',
    listeler: ['PL1NMKszIR_pQWHRXFSXOPdCd015S7I-Y-', 'PL1NMKszIR_pSGJS8Y68rGpPdKpIM7ruQ1'],
    videolar: {
      'pUeLhNWkZsE': { baslik: 'Gezegenin Kara Kutusu: Antarktika', belgesel: 'Gezegenin Kara Kutusu', konu: 'Türk bilim insanlarının beyaz kıtaya yolculuğu' },
      '7ScZWbUsLdg': { baslik: 'Türk Bilim İnsanları Antarktika\'da', belgesel: 'Gezegenin Kara Kutusu' },
      'SgbKoVEe5bk': { baslik: 'Penguenlerin Zorlu Hayatı', belgesel: 'Antarktika\'nın Gözyaşları' },
      'tROmgCciN_U': { baslik: 'Yavrusunu Canlandırmaya Çalışan Baba Penguen', belgesel: 'Antarktika\'nın Gözyaşları' }
    },
    haric: { 'oOYmYbvxli4': 'fragman' }
  },
  {
    key: 'insandaki-mucizeler',
    baslik: 'İnsandaki Mucizeler',
    kanal: FEYYAZ_TV,
    kapak: 'OqvE_wvBhaY',
    listeler: ['PLICVK1myUrS5aqQhaHMPNO-lHQMiBdiHC'],
    videolar: {
      'OqvE_wvBhaY': { baslik: 'Yorulmayan Pompa: Kalp', konu: 'Ömür boyu durmadan çalışan kalp' },
      'nMecq7fP9VQ': { baslik: 'Mucize Sıvı: Kan', konu: 'Kanın damarlardaki yolculuğu ve vazifeleri' },
      '7ahpk4t7T14': { baslik: 'Alyuvar Hücresi', konu: 'Oksijen taşıyan hücrenin işine uygun yapısı' },
      'OghG4PbpN8M': { baslik: 'Hücredeki Muhteşem Kütüphane', konu: 'DNA\'da kayıtlı bilgi' },
      'hmuFIx3tKmY': { baslik: 'Yutma İşlemindeki Mucize', konu: 'Bir lokmanın nefes borusuna kaçmadan inmesi' },
      '3DaddKVi82U': { baslik: 'Vücut Elbisesi', konu: 'İnsanla birlikte büyüyen deri' },
      'AV99g7oiYVA': { baslik: 'İnsan Büyüdükçe Küçülmeyen Elbise' },
      'W8PQUSUnXlY': { baslik: 'Hiçbir Yüzün Birbirine Benzememesi' },
      '1_0EHBhO5VA': { baslik: 'Bu Yüzlerin Yaratıcısı Kim?', konu: 'Aynı malzemeden yaratılan farklı simalar' },
      'mrBNcnbFgIs': { baslik: 'Atomun Yapısındaki Muhteşem İntizam', konu: 'Elektron ve protonlar arasındaki hassas denge' },
      'Cf7bh2joiSs': { baslik: 'Vücuda Giren Atomlar Yollarını Nasıl Buluyor?' },
      '3D1DxO7Cm3w': { baslik: 'Atomlar mı Yaptı?' },
      'Zo-DNzhsVBI': { baslik: 'Organlarımızı Atomlar mı Yaptı?' },
      '9cSOdDXC3aw': { baslik: 'İskeletin Tesadüfen Bu Şekli Alma İhtimali', konu: '206 kemiğin doğru sırayla dizilmesi' }
    },
    haric: {
      'PxL-U9W1hpw': 'aynı içerik (İskeletin Tesadüfen Bu Şekli Alma İhtimali)',
      'nZyHQZLO9v4': 'hatalı bilgi (kulak kemiklerinin ihtimal hesabı)',
      'IAmQ-L1dGqI': 'hatalı bilgi (döllenmenin anlatımı)',
      '9RhaVLZ36Uw': 'tartışmalı hesap (proteinin tek seferde rastgele oluşması)'
    }
  },
  {
    key: 'hayvanlardaki-mucizeler',
    baslik: 'Hayvanlardaki Mucizeler',
    kanal: FEYYAZ_TV,
    kapak: 'MUV5pX15KQI',
    listeler: ['PLICVK1myUrS6YU-Ddnv0NYmuaWOebx4P-'],
    videolar: {
      'YLj0iVv04Do': { baslik: 'Devenin Yaratılışındaki Mükemmellik' },
      'MUV5pX15KQI': { baslik: 'Yunusların Yaratılışındaki Mükemmellik', konu: 'Yunusların vücut yapısı ve avlanması' },
      'Zg68yJ5hqyc': { baslik: 'Canlıların En Uzun Boylusu: Zürafa' },
      'Tq5of3M_90o': { baslik: 'Somon Balıklarının Göçü', konu: 'Okyanustan doğduğu akarsuya dönüş' },
      '4ZXFmOZeouY': { baslik: 'Altın Yağmur Kuşunun Göçü', konu: 'Alaska\'dan Hawaii\'ye hiç durmadan uçuş' },
      'hkk1_Z6Q-ZY': { baslik: 'Deniz Kırlangıcının Göçü', konu: 'Göç eden kuşların binlerce kilometrelik yolu' },
      '-vhnDlxXbn4': { baslik: 'Yarasa ve Leylekler Yönlerini Nasıl Buluyor?' },
      'QRVHaTfbl7I': { baslik: 'Petekler Neden Altıgendir?', konu: 'En az mumla en çok bal' },
      '2WULWz5f9H8': { baslik: 'Kusursuz Altıgenler', konu: 'Farklı uçlardan örülen peteğin birleşmesi' },
      'YDoOph0SBLo': { baslik: 'Arılar Hesap Uzmanı mıdır?', konu: 'Petek hücrelerinin açıları ve eğimi' },
      'BSjOHd7EVuI': { baslik: 'Bal Arılarının Dereceleri mi Var?', konu: 'Kovandaki sıcaklığın korunması' },
      '1DIk-oTlKoM': { baslik: 'Kovan Temizliğindeki Muhteşem Detay', konu: 'Temizlikçi arılar ve propolis' },
      'Jld2FMQddWc': { baslik: 'Amerikan Karıncalarının Beslenmesi', konu: 'Yapraklardan mantar yetiştiren karıncalar' },
      'gDCloVVqOk4': { baslik: 'Örümceğin Terbiyesi', konu: 'İpek iplik ve avlanma' },
      '7yFYgDJkOZc': { baslik: 'Sivrisinek Mucizesi', konu: 'Isı algısı ve iğnenin yapısı' },
      'ZH6dPW5f58w': { baslik: 'Hiçbir Sinek Birbirinin Aynısı Değildir' },
      'ExysAIwf1Yo': { baslik: 'Kamuflaj Mucizesi', konu: 'Bulunduğu yere benzeyen canlılar' },
      'TuAyv_AkwQs': { baslik: 'Yumurta Mucizesi', konu: 'Benzer yumurtalardan çıkan farklı canlılar' },
      'DUvz7C5sYec': { baslik: 'Denizlerin Altındaki Temizlikçiler' },
      'mdSAjHts798': { baslik: 'Muhteşem Avcı: Sümsük Kuşu' },
      '6o2F8AmweJ8': { baslik: 'Yalıçapkını İş Başında', konu: 'Suya dalarak balık avlayan kuş' }
    },
    haric: {
      'e38_a9sJpkA': 'aynı içerik (Kusursuz Altıgenler)',
      '0ZnSmSuSeK8': 'hatalı bilgi (arının ömründe aldığı yol)',
      'cYqChIfaUQk': 'hatalı bilgi (kutup ayısının hızı)',
      'utVt0QL8LB0': 'hatalı bilgi (yılan balığı, başlıkta deniz yılanı)'
    }
  },
  {
    key: 'yok-olmadan-kesfet',
    baslik: 'Yok Olmadan Keşfet',
    listeler: ['PL1NMKszIR_pSqloH3f1c_63R6exKcWNoI'],
    videolar: {
      'PAjMDboH71A': { baslik: 'Bozayı', konu: 'Sarıkamış ormanlarında bozayının izinde' },
      'jVCNcx1dcdo': { baslik: 'Vaşak', konu: 'Sarıkamış\'ın yükseklerinde yaşayan Kafkas vaşakları' },
      'AAvg1qExDH8': { baslik: 'Çengel Boynuzlu Dağ Keçisi', konu: 'Munzur Dağları\'nın zirvesinde şamua' },
      'orNc6VLCcTY': { baslik: 'Akrepler', konu: 'Harran\'ın akrepleri, kursaklı ceylan ve çöl kirpisi' },
      'vr91IOPWEYw': { baslik: 'Büyük Şehrin Küçük Sakinleri 1', konu: 'İstanbul\'da peygamber devesi, örümcek, yusufçuk ve kelebekler' },
      '2E0TgWE-cAw': { baslik: 'Büyük Şehrin Küçük Sakinleri 2', konu: 'Menekşe yer böceğinden karıncalara küçük canlılar' },
      'g-ZRPN--2A8': { baslik: 'Mikrobiyalitler ve İnci Kefali Göçü', konu: 'Van Gölü\'nün mikrobiyalitleri ve inci kefalinin yolculuğu' },
      'mbWjSL0QVoY': { baslik: 'Cilo ve Sat Dağları', konu: 'Hakkâri\'nin buzulları, vadileri ve sürüngenleri' },
      'j4rUnf80ws0': { baslik: 'Van Gölü Havzası', konu: 'Dik kuyruk ördekleri ve özgürlüğüne kavuşan kaya kartalı' },
      '09XuKYjdSxg': { baslik: 'Erdek Körfezi\'ndeki Pinalar', konu: 'Marmara\'nın pinaları ve deniz çayırları' },
      'o52NqFJSIGY': { baslik: 'Kuzey Kıbrıs\'ın Kuşları', konu: 'Yalnız Kıbrıs\'ta yaşayan ötleğen, kuyrukkakan ve ishak kuşu' },
      'R6fhgukr7Uc': { baslik: 'Deniz Kaplumbağaları', konu: 'Kıbrıs\'ın su altı canlıları ve kaplumbağa yuvaları' },
      'EWpyGzEPoR4': { baslik: 'Saros Körfezi', konu: 'Kendi kendini temizleyen körfezin mercanları ve deniz çayırları' },
      'GUQZsgWewAM': { baslik: 'İstanbul\'un Gizemli Küçük Canlıları', konu: 'Yusufçuk, kelebek, yılanımsı kertenkele ve kın kanatlılar' },
      'm6Y7tiTjw10': { baslik: 'Vaşağa Takılan Verici' },
      'Go-BA-gqqUo': { baslik: 'Bozayıyla Yakın Temas' },
      'Pwo7AqPE0Tc': { baslik: 'Küçük Akbabaya Takılan Verici' },
      'GGRZuSCF76c': { baslik: 'Akbabaya Zarar Vermeyen Kapan' },
      'pfTbrIJKKio': { baslik: 'Peygamber Devesi' },
      '8AtCNKFz4GM': { baslik: 'Takla Atan Böcek', konu: 'Kın kanatlılardan taklacı böcekler' },
      'AslAedFBxcQ': { baslik: 'Kelebeklerin Yaşam Döngüsü' },
      'Z_yfK_QMqfo': { baslik: 'Örümceklerin Faydaları' },
      'FC-WiQLaI2o': { baslik: 'Kaya Kartalı' },
      'bHmq_ooigD0': { baslik: 'Kara Leylek' },
      'CTDwck1IX5s': { baslik: 'Anadolu Sıvacısı', konu: 'Türkiye\'nin en özel kuşlarından biri' },
      'W8gIRkROvag': { baslik: 'Boynunda Okla Göç Eden Leylek', konu: 'Leyleklerin göç ettiği eskiden nasıl anlaşıldı?' },
      'LjDFJEXwyKk': { baslik: 'İstanbul\'un Papağanları' },
      'SQptDV_XM0Y': { baslik: 'Anadolu Körfaresi', konu: 'Kanser olmamasıyla bilinen canlı' },
      'FEWqlfXuXoE': { baslik: 'Oklu Kirpi Ok Atar mı?' },
      '7gbp8huFSgU': { baslik: 'Türkiye\'deki Tek Bukalemun Türü' },
      'bXhHoGBoLn0': { baslik: 'Kuyruklu Kurbağalar', konu: 'Ardahan Posof\'ta semender' },
      'lCcmq-jeDoo': { baslik: 'Yılan Zehri', konu: 'Tedavide kullanılan zehrin özellikleri' },
      'uml0O3O5NMs': { baslik: 'Akrep Sokmasında Ne Yapılmalı?' },
      'n16ey7yv_XQ': { baslik: 'Bodrum\'da Gece Dalışı', konu: 'Denizin gece görülen canlıları' }
    },
    haric: {
      'rw0zZVzy60I': 'konu dışı (Kasım ayının adı)',
      'rtlx5iwdApE': 'aynı içerik (Anadolu körfaresi)'
    }
  },
  {
    key: 'deniz',
    baslik: 'Denizin Derinlikleri',
    listeler: [
      'PL1NMKszIR_pQ--23roh3fntkREvpALxV0', 'PL1NMKszIR_pRhw9iLfY8mFfTQLHMxh1ri', 'PL1NMKszIR_pRqOqY9lpXE-N-Eh2Yu7Y9J'
    ],
    videolar: {
      'm3v9Qz77vq4': { baslik: 'Vatozların Dünyası', belgesel: 'Derindeki Gözler', konu: 'Boyu dört metreyi bulan dev vatozlar ve 11 vatoz türü' },
      'iXDnqXkwEgE': { baslik: 'Derinlerdeki Hayat', belgesel: 'Derinlerdeki Hayat', konu: 'Kaş\'ın derinliklerinde Akdeniz\'in sıra dışı canlıları' },
      'NAmd4GrAukc': { baslik: 'Gizlenme Ustası Vatozlar', belgesel: 'Vatozların Kamera Arkası' },
      'etz2g00j2O4': { baslik: 'Vatozları Görüntülemek', belgesel: 'Vatozların Kamera Arkası' },
      '2QEW0RsQFlI': { baslik: 'Vatozları Yakından Tanıyalım', belgesel: 'Derindeki Gözler' },
      '3rBJYkO4NXg': { baslik: 'Kazık Kuyruk Nasıl Gizleniyor?', belgesel: 'Derindeki Gözler' },
      'HVrH5K6YOZQ': { baslik: 'Deniz Altındaki Hayattan Görüntüler', belgesel: 'Derindeki Gözler' },
      '5mYSM-mOwsw': { baslik: 'Deniz Canlıları Geceye Nasıl Hazırlanıyor?', belgesel: 'Derindeki Gözler' },
      'tMYkEebZH8g': { baslik: 'Yengecin Balık Tuzağı', belgesel: 'Derindeki Gözler' },
      'lZu5PpsQefA': { baslik: 'Denizde Uçan Kırlangıç', belgesel: 'Derindeki Gözler' },
      'sukfmWVzjxU': { baslik: 'Barbunyanın Yalnızlığı', belgesel: 'Derindeki Gözler' },
      '7z81d6IkW3M': { baslik: 'Çıyanların Ziyafeti', belgesel: 'Derindeki Gözler' },
      'OHHRkoSyxF4': { baslik: 'Yıldız Kayması Gibi: Külah Balığı', belgesel: 'Derindeki Gözler' },
      'ueh54GgVaBI': { baslik: 'Denizde Bozulan Denge', belgesel: 'Derindeki Gözler' },
      'XWNcx83-Cu0': { baslik: 'Bitkiye Benzeyen Hayvan: Halkalı Solucan', belgesel: 'Mavi Tutku' },
      'kzBcpKQmlLk': { baslik: 'Deniz Tavşanı', belgesel: 'Mavi Tutku' },
      'cvCHqmJxDG4': { baslik: 'Deniz Yıldızı Süs Eşyası Değildir', belgesel: 'Mavi Tutku' }
    },
    haric: {
      '4Tu-BlUamZE': 'fragman',
      'NaxcCoDxO58': 'konu dışı (yapay resif)',
      'k1wbeneee5E': 'konu dışı (yapay resif)',
      'gED-CXLFD0o': 'konu dışı (batık vapur)',
      '8IjNF6w05w4': 'konu dışı (batık uçak)',
      'QpF-gjnYh5s': 'konu dışı (su altı müzesi)'
    }
  },
  {
    key: 'leylekler',
    baslik: 'Leylekler',
    kapak: 'OfkZKcCQSno',
    listeler: ['PL1NMKszIR_pQ9e3f5FE-NXdGmss841VFg'],
    videolar: {
      'TT8M_vvoAho': { baslik: 'Çatımızdaki Misafirler 1' },
      'gPehOmV6huc': { baslik: 'Çatımızdaki Misafirler 2' },
      'GWMOk4ZMWy4': { baslik: 'Beyaz Leyleklerin Özellikleri' },
      'nGmlnr1DgLU': { baslik: 'Leyleklerin Yuva Kurması' },
      'OfkZKcCQSno': { baslik: 'Anne Leyleğin Fedakârlıkları' },
      'HFc7Qv8fz34': { baslik: 'Anne Leyleğin Yavrularına Sevgisi' },
      'xHpSPAZCP3s': { baslik: 'Leyleklerin Yön Bulması' },
      'UTV2gWwpfrE': { baslik: 'Göç Rotası Nasıl Belirleniyor?' },
      'RI90ABk9e4M': { baslik: 'Leyleklerin Uçuşu' },
      'BtLemmxnYjQ': { baslik: 'Leylekler Nasıl Enerji Tasarrufu Yapıyor?' },
      '6cnmCt3SSy8': { baslik: 'Yavru Leyleklerin İlk Uçuşu' },
      'x8cXUht0ZZA': { baslik: 'İlk Defa Yağmur Gören Leylek' },
      'it_2CrYnrBk': { baslik: 'Leyleklerin Titizliği' },
      'sEpgo0FkbEI': { baslik: 'Yumurtaları Yuvadan Kim Atıyor?' },
      'VSXB1kPf3W4': { baslik: 'Komşu Yuvadan Malzeme Alan Leylek' },
      'JNxYYcLjP9Y': { baslik: 'Eşini Bekleyen Leylek' },
      'wnpxHpzp6hM': { baslik: 'Leyleklerin Kavuşma Anı' },
      'YUzPzikzKDA': { baslik: 'Köy Halkının Leyleklere Verdiği Önem' },
      'XHplpK1ip4s': { baslik: 'Leyleklerin Nesli Neden Azalıyor?' }
    }
  },
  {
    key: 'afrika',
    baslik: 'Afrika\'nın Canlıları',
    kapak: 'ASVHnc_jCug',
    listeler: ['PL1NMKszIR_pTgGej5DMSg54n3QxKq1xrG'],
    videolar: {
      'kMyi504ySlQ': { baslik: 'Göz Göze', konu: 'Yabancı Hayatı Keşfet, 1. bölüm' },
      'qnIYfV9tDpY': { baslik: 'Nakuru\'nun Kayıp Flamingoları', konu: 'Yabancı Hayatı Keşfet, 2. bölüm' },
      'hniQDlW98RE': { baslik: 'Dağ Gorillerinin İzinde' },
      '7jTXIIYaqag': { baslik: 'Dağ Gorillerine Yakından Bakış' },
      'fAS1ERmxkVY': { baslik: 'Nakuru Gölü\'nün Hayvanları' },
      'F_2-7-6g2tg': { baslik: 'Leopar, Babun ve Gergedanlar' },
      'eak7T7bX1XI': { baslik: 'Goriller Nasıl İletişim Kuruyor?' },
      'de4hDedLdnM': { baslik: 'Dağ Gorillerinin Keşfi' },
      'OnWMrJA6Fpg': { baslik: 'Erkek Gorillerin Bir Günü' },
      'VyhpBEfAQ_g': { baslik: 'Yavrularını Doyuran Anne Çita' },
      'ASVHnc_jCug': { baslik: 'Afrika\'nın En Güçlü Kedisi' },
      '4b3ZihxOWJc': { baslik: 'Siyah ve Beyaz Gergedan' },
      '3Ef_dpP8rxs': { baslik: 'Burnunun Ucunu Görmekte Zorlanan Hayvan' },
      'Dzxm33x5O3k': { baslik: 'En Uzun Kara Memelisi' },
      '6KbgNaA4ss4': { baslik: 'Fillerin Şaşırtan Akrabası' },
      'nueSVu50pbw': { baslik: 'Kuş Cenneti: Nakuru Gölü' },
      'f1kRFrT_rno': { baslik: 'Nakuru\'nun Flamingoları Neden Göç Ediyor?' },
      'T4fuwIX5pDA': { baslik: 'Yaralı Ceylan ve Çakal' }
    },
    haric: {
      '6fO5VwyrJlg': 'konu dışı (gemi)',
      'reTnAnMmeR4': 'konu dışı (çiftleşme)',
      '0792Lu6gx6g': 'fragman',
      'pvEFStZ-NNo': 'fragman',
      'Y-6yr5Nfd2g': 'fragman',
      'aMAgo9Ew3fA': 'fragman',
      'rMIeUmVqnwc': 'fragman',
      '7F-s8Q6CG74': 'fragman',
      '6Ot7NxiqN68': 'fragman',
      'Ajr3dFN4LjU': 'fragman',
      '865tN1_Kvr0': 'fragman',
      'M7ZS8KRVdvA': 'fragman',
      'c1MmjiOw-XA': 'fragman'
    }
  },
  {
    key: 'yaban-hayvanlari',
    baslik: 'Anadolu\'nun Yaban Hayvanları',
    listeler: [
      'PL1NMKszIR_pRZx62VjhtZioK0UqZexSUW', 'PL1NMKszIR_pQ3ciVU0LNpIpThoivmCYt3',
      'PL1NMKszIR_pRXFeGE-A7LPUgmMGRLr44U', 'PL1NMKszIR_pT7WqeSYcKt3RIDx1DMkqP6'
    ],
    videolar: {
      'UwANtQSs58U': { baslik: 'Kurt', belgesel: 'Kurt', konu: 'Anadolu kurtlarının hayatı, avlanması ve insanla ilişkisi' },
      'F5NNEExZXjQ': { baslik: 'Ormanın Sırrı: Karakulak', belgesel: 'Karakulak', konu: 'Türkiye\'nin en az bilinen yaban kedilerinden biri' },
      'OvQMxNzO7nE': { baslik: 'Kurt Yavruları', belgesel: 'Kurt' },
      '9TKbo-V0HL4': { baslik: 'Kurt ile Kuzgunun İş Birliği', belgesel: 'Kurt' },
      'wZU3mJcYVE0': { baslik: 'Sürüyü Koruyan Köpeklerin Bir Gecesi', belgesel: 'Kurt' },
      'mj2JYOhqfj8': { baslik: 'Kurtlardan Kurtulan Sürü', belgesel: 'Kurt' },
      'a8kQA4HrqXc': { baslik: 'Kış Uykusundan Uyanan Ayı Yavruları', belgesel: 'Ayı ve İnsan' },
      'nSCfYNlAIfs': { baslik: 'Ayıyı Yakından Görenler', belgesel: 'Ayı ve İnsan' },
      'X_eb1cxdsHA': { baslik: 'Tilki, Karlar İçindeki Fareyi Nasıl Avlıyor?', belgesel: 'Kızıl Tilki' },
      'pgrSDM3FOGM': { baslik: 'Kamerayı Fark Eden Tilkiler', belgesel: 'Kızıl Tilki' },
      'TN3qLdgx9dM': { baslik: 'Sincabın Doğaya Katkısı', belgesel: 'Demir Ormanı', konu: 'Doğadaki dengeden bir örnek' },
      'LfwzDFpNlhQ': { baslik: 'Yavrularını Doyuran Ala Doğan', belgesel: 'Demir Ormanı' },
      'MjV8bOc2FwE': { baslik: 'Göz Açıp Kapayıncaya Kadar Yer Değiştiren Kuşlar', belgesel: 'Demir Ormanı' },
      'Lw94Nw_NkuM': { baslik: 'Temiz Su Arayan Su Samuru', belgesel: 'Demir Ormanı' }
    },
    haric: { 'suZPF7Q9qPc': 'konu dışı (köy hayatı)' }
  },
  {
    key: 'bukalemun',
    baslik: 'Bukalemun',
    listeler: ['PL1NMKszIR_pRFLnJIuoWikc_TES4Mx24H'],
    videolar: {
      '3EbBiaLqWcM': { baslik: 'Türkiye\'nin Bukalemunu' },
      'cs3aCw9nFE4': { baslik: 'Bukalemun Hangi Renklere Dönüşebilir?' },
      'fE4gfdnF79c': { baslik: 'Bukalemun Ölü Deriden Nasıl Arınıyor?' },
      'prcUFK_L7K4': { baslik: 'Bukalemunun Su Arayışı' },
      '75i7pDzGaS4': { baslik: 'Bukalemun, Kaplumbağa ve Sinek' },
      'k7eElYsa4Z0': { baslik: 'Yağmur Altındaki Bukalemun' },
      'paJUdFvN7CE': { baslik: 'Bahçeye Girmeye Çalışan Bukalemun' },
      'QWQaVGElRxw': { baslik: 'Sınırını Koruyan Bukalemun' },
      '-sDPb2JnQAk': { baslik: 'Bukalemun ile Köpeğin Karşılaşması' }
    }
  },
  {
    key: 'sincaplar',
    baslik: 'Sincaplar',
    listeler: ['PL1NMKszIR_pQS_eQjhYziUD5wFkGNAKI7'],
    videolar: {
      'AR-ZFxdnrew': { baslik: 'Ağaçlarda Geçen Yaşam' },
      '429tQ4QvY0w': { baslik: 'Sincabın Kış Hazırlığı' },
      'hxyjR5exTJI': { baslik: 'Sincaplar Su İhtiyacını Nasıl Karşılıyor?' },
      'rdHGOa6vKEc': { baslik: 'Sincapların Unutkanlığı' },
      'j8M_4coCgCU': { baslik: 'Fındıkları Çalınan Sincap' },
      'NahTayYeiVY': { baslik: 'Uyuyamayan Sincap' }
    }
  },
  {
    key: 'karda-hayat',
    baslik: 'Karda Hayat',
    listeler: ['PL1NMKszIR_pT-Dxy7hlAP37sAQZ4WuFWz', 'PL1NMKszIR_pRWoC1fDRV02OJUe3ZiINFe'],
    videolar: {
      'Jt3oWPcK_2k': { baslik: 'Anadolu\'da Kış Yaşamı 1', belgesel: 'Anadolu\'da Kış Yaşamı', konu: 'Sündiken Dağları\'nda kuzgun, çakal, tilki, akbaba ve kurtlar' },
      'nImHUuxTWmQ': { baslik: 'Anadolu\'da Kış Yaşamı 2', belgesel: 'Anadolu\'da Kış Yaşamı', konu: 'Kızıl geyiklerin kışa hazırlığı' },
      'b0Yln0r33O4': { baslik: 'Anadolu\'da Kış Yaşamı 3', belgesel: 'Anadolu\'da Kış Yaşamı', konu: 'Beyaz gelincik, su samuru ve tilkiler' },
      'x7OkPF8H-Ig': { baslik: 'Kızıl Geyik', belgesel: 'Kar Üstünde Yaşam', konu: 'Kızıl geyikler, akbabalar ve ağaçkakanlar' },
      'wKB9HnGYfuw': { baslik: 'Kışın Yaban Hayvanları', belgesel: 'Kar Üstünde Yaşam', konu: 'Ağaçkakan, yeşilbaşlı yaban ördeği ve leş kargası' },
      'xSmAUe4jiXk': { baslik: 'Köpeklerden Kaçan Kızıl Geyikler', belgesel: 'Kar Üstünde Yaşam' },
      '1WkWo2z3KP8': { baslik: 'Boynuzu Kırık Geyik', belgesel: 'Kar Üstünde Yaşam' }
    },
    haric: { 'fiJNnRrwyEY': 'fragman', '7PN3-5NTIgE': 'fragman' }
  },
  {
    key: 'suyun-izinde',
    baslik: 'Suyun İzinde',
    listeler: ['PL1NMKszIR_pQc2auiWdZ2cMXSQah3tfqF'],
    videolar: {
      'HrnMh9UwqYA': { baslik: 'Nallıhan Kuş Cenneti', belgesel: 'Suyun İzinde', konu: 'Balıkçıllar, karabatak, ak kuyruklu kartal ve kızıl geyik' },
      'B9CnrNEJ-7I': { baslik: 'Yıldız Dağları', belgesel: 'Suyun İzinde', konu: 'Dere kuşu, arı şahini, kara leylek ve ağaçkakanlar' },
      'wbl8EadpLn8': { baslik: 'Yılan Görünümlü Kertenkele', belgesel: 'Suyun İzinde', konu: 'Halk arasında "kör yılan" denen oluklu kertenkele' },
      '24GYw94Ik5c': { baslik: 'Tuz Gölü', belgesel: 'Tuzdan Kaleler', konu: 'Gölün flamingoları, kuşları ve göldeki doğal gaz depolama projesi' }
    }
  },
  {
    key: 'kucuk-akbaba',
    baslik: 'Küçük Akbaba',
    listeler: ['PL1NMKszIR_pQ612pLS_nGd37Zgy99JKh_'],
    videolar: {
      'UM1OiAgdpH4': { baslik: 'Tabiatın Çöpçüsü Küçük Akbaba', konu: 'Türkiye\'de üreyip Afrika\'da kışlayan tek akbabanın yuva hayatı' },
      'pUoxkKx3XyA': { baslik: 'Mısır Akbabası' },
      'd_aJjuNpYeM': { baslik: 'Karadağ\'ın Canlıları' }
    }
  },
  {
    key: 'bitkilerdeki-mucizeler',
    baslik: 'Bitkilerdeki Mucizeler',
    kanal: FEYYAZ_TV,
    kapak: 'DJuDX8ivXv4',
    listeler: ['PLICVK1myUrS5WaFM9PiKTXXhBvIE9YRm-'],
    videolar: {
      'DJuDX8ivXv4': { baslik: 'Tohum Mucizesi' },
      '_Bt8hZdM3k4': { baslik: 'Ağaçların Köklerindeki Faaliyet', konu: 'Suyun en üst dallara kadar taşınması' },
      'Ohcpq9W7mkE': { baslik: 'Mantar ile Ağaç Arasındaki Yardımlaşma', konu: 'Mantarın köke besin hazırlaması' },
      'bcM5dFi3ZGs': { baslik: 'Hava Tahmini Yapan Bitki', konu: 'Lupin tohumunun çimleneceği zamanı bulması' },
      'Zz6khBAlVrs': { baslik: 'Çiçekler Nasıl Haberleşiyor?', konu: 'Aynı türün çiçeklerinin birlikte açması' },
      'ko4FBV_pO_g': { baslik: 'Bu Çiçek Konuşuyor' },
      'DpGLItBFffo': { baslik: 'Hücre Zarındaki Hikmetli Faaliyet', konu: 'Bitkinin topraktan alacağını seçmesi' },
      'Y1zM21TXTcc': { baslik: 'Akılları Hayrete Düşüren Avcı', konu: 'Avlanan bir bitki' }
    }
  },
  {
    key: 'ari-orkideleri',
    baslik: 'Arı Orkideleri',
    listeler: [],
    videolar: {
      'X8n2VkRsoMc': { baslik: 'Arı Orkideleri 1' },
      'liAJc7yvFxE': { baslik: 'Arı Orkideleri 2' },
      'GqjUmnZCSxk': { baslik: 'Arı Orkidelerinin Gizemli Dünyası' },
      'CLaxNthjB_0': { baslik: 'Arıya Benzeyen Çiçek' },
      'UCmcfXjWXPc': { baslik: 'Çiçeklerin Desen ve Renklerinin Anlamı' },
      '572yxs_XV3Y': { baslik: 'Çiçekli Bitkilerin En Özeli' },
      'bYm88eJwYZg': { baslik: 'Orkide Çeşitleri' },
      'qzpej_HtwQA': { baslik: 'Arıların Orkide Savaşı' }
    }
  }
]);

module.exports = { BELGESEL_GRUPLARI };
