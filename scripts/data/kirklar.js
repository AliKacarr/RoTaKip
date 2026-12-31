'use strict';

// Tefekkür › Dinle › 40'lar: Bekir Develi kanalının üç serisi. scripts/import-kirklar.js bu tanımdan public/40lar.json
// dosyasını yazar.
//
//   key       tefekkur-core.js'teki `40lar` seriler anahtarlarıyla aynı sıradadır
//   baslik    serinin resmî adı; kanaldaki bölüm başlıklarında da ("… | 40 Hadis | #B18") böyle geçer
//   bolumler  videolar bölüm sırasıyla; [video kimliği, sade başlık, konu]. Oynatma listelerinde olmayan bölümler
//             (40 Hadise 36, 37, 38, 40; 40 Hadis 5, 11, 15) kanalın yüklemelerinden alınmıştır.
const KIRKLAR = Object.freeze([
  {
    key: '40-hadis',
    baslik: '40 Hadis',
    bolumler: [
      ['XJzteueLxCY', 'Hadislerin Efendimiz\'i (a.s.m.) Tanımadaki Rolü', 'Kırk hadis geleneği ve sünnetin hayatımızdaki yeri'],
      ['E81hVBaCmXM', 'Hadisleri Hayatımızın Bir Parçası Yapmak', 'Günlük işleri kulluk niyetiyle ibadete dönüştürmek'],
      ['e-4_URhew4g', 'Bir Hadisi Başkasına Aktarmanın Fazileti', 'Hadisleri öğrenmek, korumak ve paylaşmak'],
      ['-5dHxTcTO5k', 'Helal ve Haram Çizgisinde Şüpheli Alanlar', 'Şüpheli olandan kaçınmanın önemi'],
      ['N9SMkJcX91g', 'Mâlâyâni Ne Demektir?', 'Kişiyi ilgilendirmeyen işlerden uzak durmak'],
      ['j4k7rmrJZUk', 'Komşuluk ve Misafir Hukuku', 'Komşu hakkı ve misafire ikram'],
      ['NAXLBsh2pBM', 'Hadislerle Efendimiz\'in (a.s.m.) Nübüvveti', 'Nübüvvet binasının son kerpici'],
      ['y91SaHufz4Q', 'Hakikati Kabul Edenlerle Reddedenlerin Farkı', 'Kavmini uyaran elçi benzetmesi'],
      ['QSscGrfvwp4', 'Ateşe Atılmak mı, Işıktan Yararlanmak mı?', 'İnsanları ateşten koruyan kişi benzetmesi'],
      ['CmvT_hym03U', 'Efendimiz\'in (a.s.m.) Dünyaya Bakışı', 'Mal, ihtiyaç ve infak ahlakı'],
      ['4SdqbNKADII', 'Müslümanın Güvenilirliği Nasıl Anlaşılır?', 'Elinden ve dilinden emin olunan kimse'],
      ['K9fyFbSy4W8', 'Müslümanın Müslüman Üzerindeki Hakkı', 'Kardeşlik hukuku'],
      ['HXaZ_C6gmWU', 'Beslenmek de Bir Sorumluluk mu?', 'Yeme içmede ölçü ve bedenin hakkı'],
      ['cyrF_eBwPWU', 'Toplumsal İrşadın İncelikleri', 'Tebliğ ve davetin usulü'],
      ['vYCK04bC19I', 'Mü\'min Hasleti: Ülfet', 'Anlayışlı ve geniş gönüllü davranmak'],
      ['yA4_rbqTXRk', 'Mü\'minin Kıskançlığı', 'Hakikati koruma sorumluluğu'],
      ['E54PXCuJuug', 'Allah Duaya Nasıl İcabet Eder?', 'Duada samimiyet ve sıla-i rahim'],
      ['hIFlvFXWgUU', 'Gündelik İşler Nasıl İbadete Dönüşür?', 'Pişmanlık, rızık ve niyet']
    ]
  },
  {
    key: '40-hadise',
    baslik: '40 Hadise',
    bolumler: [
      ['p7Io3Xy7Az4', 'Dünyayı Değiştiren Hadiseler', 'Seriye giriş'],
      ['f5OHtPYm7tQ', 'Efendimiz\'in (a.s.m.) Dünyayı Teşrifi', ''],
      ['7k579A-fQC8', 'Efendimiz\'in (a.s.m.) Çobanlık Yapması', ''],
      ['rCZHpFi4d3g', 'Rahip Bahîrâ ile Karşılaşma', 'Efendimiz\'in (a.s.m.) Bahîrâ ile görüşmesi ve yaşananlar'],
      ['RRM9G-XZjjs', 'Hilfü\'l-Fudûl', 'Zulme karşı yapılan antlaşma'],
      ['5HdGA0F8FtQ', 'El-Emîn Lakabı Nasıl Verildi?', 'Düşmanlarının bile emin olduğu Peygamber (a.s.m.)'],
      ['QYm1vRhONqc', 'Hz. Hatice (r.a.) ile Evliliği 1', ''],
      ['ZFFzm3k-UVs', 'Hz. Hatice (r.a.) ile Evliliği 2', ''],
      ['idt6LP4G-Ws', 'Kâbe Hakemliği', 'Efendimiz\'in (a.s.m.) adaleti'],
      ['gL9ToDqZqMw', 'Efendimiz\'in (a.s.m.) Yalnızlığı', 'Tefekküre vesile olan yalnızlık'],
      ['8ygg5MpKuDQ', 'Tevhidi Arayan Dört Hanif', 'Putperestliğin ortasında hakikat arayışı'],
      ['cCMHgVia3rM', 'İlk Vahiy', '"Oku!" emriyle başlayan değişim'],
      ['Ds4O0rvQ8kc', 'Habeşistan\'a Hicret', 'Müslümanların ilk hicreti'],
      ['aeHW-J3xJ58', 'Boykot Günleri', 'Şi\'b-i Ebî Tâlib\'de üç yıl süren ambargo'],
      ['VeM0HR4zraQ', 'Vahyin Kesildiği Günler', 'En zor bekleyiş'],
      ['forNAwLmMg4', 'Taif Hadisesi', 'Kırılan kalpler ve yükselen dua'],
      ['lGBUuqhCZG4', 'Miraç', 'Efendimiz\'in (a.s.m.) kutlu yolculuğu'],
      ['xDy4SsJwivQ', 'O Söylediyse Doğrudur!', 'Hz. Ebu Bekir\'in (r.a.) sarsılmaz imanı'],
      ['RIeab7UvOL8', 'Akabe Biatları 1', 'Tarihi değiştiren biatlar'],
      ['_Nh-s6VPBvs', 'Akabe Biatları 2', 'Verilen sözler ve İslam devletine giden yol'],
      ['LLe-qtt7R84', 'Akabe Biatları 3', 'Sessiz ama sarsıcı bir değişim'],
      ['npFOl9Vp8mo', 'Hicrette Güvenilen Rehber', 'Yol gösteren müşrik: Abdullah bin Uraykıt'],
      ['GKUlXWguCSM', 'Kuba Mescidi\'nde İlk Cuma', 'İlk toplu hitap ve ilk devlet ilanı'],
      ['TQdWkquscME', 'Medine Sözleşmesi', 'Birlikte yaşama düzeninin bilinmeyen yönü'],
      ['EDOKyxwVJ5U', 'Ensar ve Muhacir Kardeşliği', 'Toplumun yeniden inşası'],
      ['va1QRHU-_HU', 'Seriyeler Neyi Değiştirdi?', 'On beş kişiyle başlayan devlet'],
      ['lDE5qslyIQ8', 'Münafıklığı Ölçmenin Bir Formülü Var mı?', 'Nifak zihniyeti ve onunla mücadele'],
      ['nx0Gfphv4uI', 'İki Gün Açılmayan Mektup', 'Abdullah bin Cahş (r.a.) ve ilk gizli görev'],
      ['mdWSUgO2ApY', 'Bedir\'e Giden Süreç', 'İstihbarat ve strateji'],
      ['fz9HLyRgqpU', 'Bedir Esirleri', 'Esirler hakkında verilen kararlar'],
      ['6GrLe_ChmPw', 'Cahiliye Geleneğini Yıkan Karar', 'Bedir ganimetlerinin paylaşımı ve ilk savaş hukuku'],
      ['f-MkuimGpmc', 'Medine Çarşısı\'nda Neler Yaşandı?', 'Bedir\'den sonra Benî Kaynuka\'nın meydan okuması'],
      ['H1nYowj6LuE', 'Medine\'nin Gizli Cepheleri', 'Bedir\'den sonra kurulan gizli ittifaklar'],
      ['cdKP4hk1JiA', 'Uhud\'un Kader Planı', 'Strateji ve görünmeyen ittifaklar'],
      ['qizCu9oZJhM', 'Benî Nadîr\'in Sonu', 'Recî\' ve Bi\'r-i Maûne faciaları, Medine\'nin gücü'],
      ['aNUv2_JPXUo', 'Kureyş Bedir Meydanından Neden Kaçtı?', 'Yayılan korku ve Efendimiz\'in (a.s.m.) kararlılığı'],
      ['H6y-xjR2Las', 'Hendek\'te İç İhanet', 'Benî Kureyza kuşatması'],
      ['n_I3I3PxIpQ', 'Hudeybiye Antlaşması', 'Sahabenin itaatte en çok zorlandığı an'],
      ['qyGQfEvR5co', 'Mekke\'nin Fethi', 'Hz. Bilâl\'in (r.a.) Kâbe\'deki ezanı'],
      ['MtJeufYH5ag', 'Veda Hutbesi', 'Sahabeyi gözyaşlarına boğan büyük veda']
    ]
  },
  {
    key: '40-oncu',
    baslik: '40 Öncü',
    bolumler: [
      ['ijnhdrm0dK0', 'Sahabi Kimdir? Neden 40 Öncü?', 'Seriye giriş'],
      ['kZNKHdok6Vo', 'Hz. Hatice (r.a.)', 'Hepimizin üzerinde onun hakkı var'],
      ['JlEBAuVPtC0', 'Hz. Ebu Bekir (r.a.)', 'Efendimiz\'in (a.s.m.) en sadık dostu'],
      ['EGpsjlj84DM', 'Hz. Ali (r.a.)', 'Hiçbir dünya nimetine tamah etmedi'],
      ['jCcIcaA5PL0', 'Hz. Talha bin Ubeydullah (r.a.)', '77 okla vurulan sahabi'],
      ['ajmOtGaiK6w', 'Hz. Abdurrahman bin Avf (r.a.)', 'Cennetle müjdelenen sahabi'],
      ['poQa78Xg6BU', 'Hz. Zeyd bin Hârise (r.a.)', 'Kur\'an\'da adı geçen tek sahabi'],
      ['U1TUTsdKVog', 'Hz. Osman (r.a.)', 'Meleklerin bile hayâ ettiği sahabi'],
      ['r1fcIcmlG6A', 'Hz. Zübeyr bin Avvâm (r.a.)', 'Tek başına bir ordu'],
      ['ZmcJneagHxE', 'Hz. Sa\'d bin Ebî Vakkâs (r.a.)', 'Tam bir İslam fedaisi'],
      ['B5IQOVyZYZ8', 'Hz. Ebu Ubeyde bin Cerrâh (r.a.)', 'Babasıyla bile savaştı'],
      ['G7jI0JC71LA', 'Hz. Hamza (r.a.)', 'Şehitlerin efendisi'],
      ['xPXRg5G4pnw', 'Hz. Saîd bin Zeyd (r.a.)', 'Tam bir iman eri'],
      ['pH4YemcGZVo', 'Hz. Habbâb bin Eret (r.a.)', 'İmanından hiç taviz vermedi'],
      ['0QrRODJqVNA', 'Hz. Bilâl (r.a.)', 'İslam\'ın sadası olmak ona nasip oldu'],
      ['ltMSVxJ5u2s', 'Hz. Mus\'ab bin Umeyr (r.a.)', 'Sarılacak kefeni bile olmadı'],
      ['qajpInCtTjc', 'Hz. Erkam bin Ebi\'l-Erkam (r.a.)', 'Evi İslam\'ın kalesi oldu'],
      ['t2ncIH9MGi8', 'Hz. Abdullah bin Mes\'ûd (r.a.)', 'Ebu Cehil\'i öldüren sahabi'],
      ['52q3_3r62Bs', 'Hz. Suheyb-i Rûmî (r.a.)', 'İmkânsızlıklar onu yıldırmadı'],
      ['4F1Mq3blZNI', 'Hz. Ammâr bin Yâsir (r.a.)', '"Seni azmışlar katledecek!"'],
      ['FdLp7Hz-1CU', 'Hz. Mikdâd bin Amr (r.a.)', 'İnancı için her çileye razıydı'],
      ['i3QrneBAoOs', 'Hz. Abdullah bin Cahş (r.a.)', 'Hayatı ve şehadeti bambaşka'],
      ['mdG1rUFWQpU', 'Hz. Fâtıma (r.a.)', 'Çile ve adanmışlık dolu bir ömür'],
      ['eyZBvqQoHJ0', 'Hz. Esmâ (r.a.)', 'İki kuşak sahibi'],
      ['ffJoVE5w8PU', 'Hz. Hafsa bint Ömer (r.a.)', 'Bir İslam hanımefendisi'],
      ['hU6McGdJJlg', 'Hz. Zeyd bin Hattâb (r.a.)', 'İslam halifesinin kardeşi'],
      ['zfZiy5ytlnk', 'Hz. Ümmü Seleme (r.a.)', 'En son vefat eden annemiz'],
      ['9GD_tbORR34', 'Hz. Abdullah ibn Ümmü Mektûm (r.a.)', 'Âmâ müezzin'],
      ['WO6swRBnOjQ', 'Hz. Abdullah bin Huzâfe es-Sehmî (r.a.)', 'Korkusuz bir elçi'],
      ['qaruTTAwyuE', 'Hz. Osman bin Maz\'ûn (r.a.)', 'İbadet ehli, derviş sahabi'],
      ['zinKq8UJuUA', 'Hz. Ubeyde bin Hâris (r.a.)', '"Evet, şehitsin ya Ubeyde"'],
      ['vzNF2h4BSQA', 'Hz. Ümmü Eymen (r.a.)', 'Cennetle müjdelenen vefalı bakıcı'],
      ['BGJxE_OfiMg', 'Hz. Sâlim bin Ubeyd (r.a.)', '"Kur\'an\'ı en güzel o okuyor"'],
      ['xGJzadiofvo', 'Hz. Ukkâşe bin Mihsan (r.a.)', '"En hayırlı süvari"'],
      ['n9vITDEmtn4', 'Hz. Safiyye bint Abdülmuttalib (r.a.)', 'Kahraman hanım sahabi'],
      ['_jo6cvjxqVg', 'Hz. Şifâ bint Abdullah (r.a.)', 'Âlim hanım sahabi'],
      ['iJBLaVkYC8o', 'Hz. Ebu Zer el-Gıfârî (r.a.)', 'Zühdün ve sadeliğin timsali'],
      ['_123Q4_yvyY', 'Hz. İyâd bin Ganem (r.a.)', 'Cesaret ve cömertlik timsali'],
      ['bHgUFDRjwZc', 'Hz. Şürahbîl bin Hasene (r.a.)', 'Cihadın en güzel örneği'],
      ['sYo4ILo2edk', 'Hz. Abdullah bin Amr bin Âs (r.a.)', 'İbadete adanan ömür'],
      ['TBuXSomEoKA', 'Hz. Ömer (r.a.)', 'İslam devletinin cesur halifesi']
    ]
  }
]);

module.exports = { KIRKLAR };
