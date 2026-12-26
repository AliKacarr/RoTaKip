'use strict';

// Tefekkür › Anlık Tefekkür (`?bolum=anlik-tefekkur`): iki dakikayı aşmayan, yatay çekilmiş yaratılış videoları
// (Feyyaz Tv'nin "Saniyelik Tefekkürler" listesi ve esma dersleri, Yaratılış Mucizeleri'nin kısaları; ikisi TRT
// Belgesel'den). Kişi her gün sıradakini görür. İlk iki hafta en çarpıcı ve çoğu bir dakikalık videolardır; benzer konular arka arkaya gelmez.
// Yeni video sona eklenir ki yolun ortasındakiler onu kaçırmasın. Videonun altında konusuna uyan ayet durur.
//
//   key      adresteki `mod` değeri; kişinin kaldığı yer de bununla saklanır, değiştirilmez
//   baslik   videonun YouTube'daki başlığı (yazımı düzeltilmiş, gerekirse kısaltılmış ya da yeniden yazılmış)
//   ayet     [sure, ilk ayet, son ayet?]; metin ve meal Kitaplık'taki Kur'an-ı Kerim'den gelir. Videoda ya da
//            açıklamasında ayet geçiyorsa o kullanılır (`gunes-tutulmasi`, `kelebek`)
const OYNATMA_LISTESI = 'PLICVK1myUrS7vWySJdwNI0vAT2bfs-Hw0';

const TEFEKKURLER = Object.freeze([
  { key: 'an-be-an-yaratilis', videoId: '1A-vkQQPTYc', baslik: 'An Be An Yaratılış', ayet: [29, 19] },
  { key: 'kuslarin-dansi', videoId: 'HG_iPolai5w', baslik: 'Uyum İçindeki Kuşların Gökyüzündeki Dansı', ayet: [24, 41] },
  { key: 'balina-uykusu', videoId: 'w9UXJoZe-_8', baslik: 'Balina Suda Nasıl Uyur?', ayet: [11, 6] },
  { key: 'kar-taneleri', videoId: '8vFO8H3wt9s', baslik: 'Kar Taneleri Nasıl Yaratılıyor?', ayet: [15, 21] },
  { key: 'dna-ansiklopedi', videoId: '7lLUhcvqq1U', baslik: 'DNA ve Ana Britannica', ayet: [31, 27] },
  { key: 'dag-kecisi', videoId: 'Bsmrox6DQX0', baslik: 'Bir Dağ Keçisi Yavrusu Dağcılık Eğitimi Almış mıdır?', ayet: [20, 50] },
  { key: 'kelebek', videoId: '5SHcHiyrdE8', baslik: '1 Dakikada Tırtıldan Kelebeğe Dönüşüm', ayet: [32, 7] },
  { key: 'dev-yildiz', videoId: '9iXXCvniuJw', baslik: 'Dünyadan Yedi Desilyon Kez Büyük Olan Yıldız Allah’ı Azîm İsmiyle Tesbih Eder', ayet: [56, 75, 76] },
  { key: 'anne-karnindaki-bebek', videoId: 'jXqf9EDhXqE', baslik: 'Anne Karnındaki Bebek Allah’ın Selâm İsmine Âyinedir', ayet: [77, 20, 23] },
  { key: 'battaniye-ahtapotu', videoId: 'i4A8oQc-6So', baslik: 'Battaniye Ahtapotunun Mucizevi Özellikleri', ayet: [59, 24] },
  { key: 'gunes-tutulmasi', videoId: 'z5LosGN1qKc', baslik: 'Güneş Tutulmasına Hiç Bu Gözle Baktınız mı?', ayet: [28, 71] },
  { key: 'arilarin-dogumu', videoId: 'n2gPdFEGIs8', baslik: 'Arılar Nasıl Dünyaya Gelir?', ayet: [16, 68, 69] },
  { key: 'hicbir-yuz', videoId: 'W8PQUSUnXlY', baslik: 'Hiçbir Yüzün Birbirine Benzememesi', ayet: [3, 6] },
  { key: 'sincap', videoId: 'TN3qLdgx9dM', baslik: 'Yiyecek Arayan Sincabın Doğaya Katkısı', ayet: [6, 59] },
  { key: 'suyu-dokmeden', videoId: '_Ab6qSMQ39A', baslik: 'Suyu Dökmeden', ayet: [35, 41] },
  { key: 'kuslarin-temizligi', videoId: 'BaJRj6mHsDU', baslik: 'Kuşlar Kendilerini Nasıl Temizliyor?', ayet: [62, 1] },
  { key: 'bulutlar', videoId: 'j5_e2_h9oBA', baslik: 'Bulutlar İnsanların Yardımına Nasıl Koşuyor?', ayet: [25, 48, 49] },
  { key: 'tohum-ve-yumurta', videoId: 'RSOLHsWRWxM', baslik: 'Çekirdek, Tohum ve Yumurtalarda el-Hafîz İsmi', ayet: [6, 95] },
  { key: 'seffaf-yilan-baligi', videoId: 'XRSxAbowY54', baslik: 'Daha Önce Hiç Şeffaf Yılan Balığı Gördünüz mü?', ayet: [24, 45] },
  { key: 'kulak-kemikleri', videoId: 'nZyHQZLO9v4', baslik: 'Kulak Kemiklerinin Tesadüfen Dizilme İhtimali', ayet: [67, 23] },
  { key: 'mukit-bitkiler', videoId: '_qJTllhSv6M', baslik: 'El-Mukît İsminin Bitkilerdeki Tecellisi', ayet: [32, 27] },
  { key: 'gunes-sobasi', videoId: '_Zbppuy1H88', baslik: 'Güneş Sobasını Söndürmeden Yakan Kim?', ayet: [78, 13] },
  { key: 'yarasa-ve-leylek', videoId: '-vhnDlxXbn4', baslik: 'Yarasa ve Leylekler Yönlerini Nasıl Buluyor?', ayet: [16, 79] },
  { key: 'elma-ve-bal', videoId: 'C8uXk2u1n04', baslik: 'Elmayı Ağaçtan, Balı Arıdan mı Sandın?', ayet: [16, 53] },
  { key: 'insan-hafizasi', videoId: 'hQ-sukshXE4', baslik: 'Mercimek Kadar Yerde Bir Ömrün Hafızası', ayet: [51, 20, 21] },
  { key: 'gemiler', videoId: '4CV-lzcYvMU', baslik: 'Gemilerin Suyun Üstünde Durması Allah’ın Râfi İsminin Tecellisidir', ayet: [31, 31] },
  { key: 'orumcegin-terbiyesi', videoId: 'gDCloVVqOk4', baslik: 'Örümceğin Terbiyesi', ayet: [45, 36] },
  { key: 'cicek-desenleri', videoId: 'UCmcfXjWXPc', baslik: 'Çiçeklerin Desen ve Renklerinin Anlamı', ayet: [26, 7] },
  { key: 'daglar', videoId: 'azfIMuO5j-A', baslik: 'Yüksek Bir Dağa Baktığınızda Allah’ı Hangi İsmiyle Hatırlıyorsunuz?', ayet: [88, 17, 20] },
  { key: 'mukit-kuslar', videoId: 'g_v1fL0oC7A', baslik: 'El-Mukît İsminin Kuşlardaki Tecellisi', ayet: [67, 19] },
  { key: 'kuculmeyen-elbise', videoId: 'AV99g7oiYVA', baslik: 'İnsan Büyüdükçe Küçülmeyen Elbise', ayet: [82, 6, 8] },
  { key: 'dikenli-bitkiler', videoId: 'LXwipUPLkzA', baslik: 'Dikenli Bitkiler Allah’ın el-Hafîz İsminin Tecellisine Mazhardır', ayet: [15, 19] },
  { key: 'rahman-baliklar', videoId: 'wWSVXZUR91I', baslik: 'Rahmân İsminin Balıklardaki Tecellileri', ayet: [55, 29] },
  { key: 'karincalarin-beslenmesi', videoId: 'Jld2FMQddWc', baslik: 'Amerikan Karıncalarının Beslenmesi', ayet: [6, 38] },
  { key: 'kainatin-temizligi', videoId: 'jhUFwJbPpCQ', baslik: 'Kâinatın Temizliği Düzenli Bir Şekilde Yapılıyor', ayet: [67, 3] },
  { key: 'fareler', videoId: 'fqfeUpvdaJc', baslik: 'Adl İsminin Tecellisi Olmasa Fareler Dünyayı İstila Ederdi', ayet: [54, 49] },
  { key: 'rahman-bitkiler', videoId: '7Spcw1fkzko', baslik: 'Rahmân İsminin Bitkilerdeki Tecellileri', ayet: [30, 50] },
  { key: 'korunan-hayvanlar', videoId: 'TuZPifr4QOM', baslik: 'Düşmanlardan Kurtulmakla Allah’ın es-Selâm İsmine Âyine Olan Hayvanlar', ayet: [59, 23] },
  { key: 'oksijen-dengesi', videoId: 'VTUAaFd4ABo', baslik: 'Atmosferdeki Oksijen Dengesini Sağlayan Kim?', ayet: [55, 7] },
  { key: 'mukit-bocekler', videoId: 'JA68KB_6Mgc', baslik: 'El-Mukît İsminin Böceklerdeki Tecellisi', ayet: [51, 58] },
  { key: 'balik-yumurtalari', videoId: 'cflUzTLzcPU', baslik: 'Balık Yumurtalarının Hepsi Balık Olsaydı Ne Olurdu?', ayet: [13, 8] },
  { key: 'agaclarin-elbisesi', videoId: '9T82Zrl04jQ', baslik: 'Bir Terzi Bir Ağaca veya Bir Hayvana Kaç Günde Elbise Dikebilir?', ayet: [16, 13] },
  { key: 'semender-ve-kurbaga', videoId: '69dqeOugSH0', baslik: 'Semender ile Kurbağa ve Allah’ın İki İsminin Tecellisi', ayet: [42, 29] },
  { key: 'koruyan-sistemler', videoId: 'kWOC_2oh-3E', baslik: 'Bedeni ve Dünyayı Koruyan Sistemler', ayet: [21, 32] },
  { key: 'rahman-bocekler', videoId: 'svGQkVPg-As', baslik: 'Rahmân İsminin Böceklerdeki Tecellisi', ayet: [45, 4] },
  { key: 'alemdeki-paklik', videoId: 'BdHKLY58Y8Y', baslik: 'Bu Âlem Sarayındaki Paklık ve Temizlik', ayet: [51, 48] },
  { key: 'koruyan-cihazlar', videoId: 'ltMnfNMNWQs', baslik: 'Mahluklara Kendini Korumak İçin Verilen Cihazlar', ayet: [87, 1, 5] },
  { key: 'mukit-hayvanlar', videoId: 'gB-exBeqYng', baslik: 'El-Mukît İsminin Diğer Hayvanlardaki Tecellisi', ayet: [29, 60] },
  { key: 'mikroplar', videoId: 'vHznJ2-yHi4', baslik: 'Dünyayı İstila Edebilecek Mikroplar', ayet: [10, 61] },
  { key: 'sinekler', videoId: 'ZH6dPW5f58w', baslik: 'Hiçbir Sinek Birbirinin Aynısı Değildir', ayet: [22, 73] }
]);

module.exports = { OYNATMA_LISTESI, TEFEKKURLER };
