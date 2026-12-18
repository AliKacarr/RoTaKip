# RoTaKip

RoTaKip, birlikte okuma alışkanlığı edinmek ve günlük rutinleri takip etmek için geliştirilmiş grup okuma uygulamasıdır. Kişisel hesabınızla gruplara katılabilir, okumaları ve alışkanlıkları kaydedebilir; Tefekkür, Tesbihat, Videolar ve Kitaplık bölümlerini kullanabilirsiniz.

🌐 [rotakip.net](https://rotakip.net/)
📱 [Google Play'de RoTaKip'i indir](https://play.google.com/store/apps/details?id=net.rotakip.app)

[![Canlı Uygulama](https://img.shields.io/badge/Canl%C4%B1%20Uygulama-rotakip.net-178258?style=for-the-badge)](https://rotakip.net/)
[![Node.js 22](https://img.shields.io/badge/Node.js-22.x-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express 5](https://img.shields.io/badge/Express-5-000000?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47A248?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Google Play'de indir](https://img.shields.io/badge/Google%20Play'de%20indir-RoTaKip-414141?style=for-the-badge&logo=googleplay&logoColor=white)](https://play.google.com/store/apps/details?id=net.rotakip.app)
[![Android](https://img.shields.io/badge/Android-Capacitor%208-3DDC84?style=for-the-badge&logo=android&logoColor=white)](https://capacitorjs.com/)

## Özellikler

- **Hesap ve gruplar:** Kullanıcı adı/e-posta ve parola ya da Google ile giriş; misafir kullanımı; herkese açık ve özel grupları keşfetme, grup kurma, davet bağlantısı ve katılma istekleri.
- **Okuma takibi:** Haftalık grup tablosu, günlük okuma ve alışkanlık çetelesi, hedefler, seriler, ligler, aylık takvim ve grup/kişisel istatistikler.
- **Tesbihat:** Namaz vakitleri, konum seçimi, vakit sonrası tesbihatlar ve sayaçlı okuyucu.
- **Tefekkür:** Ayet, hadis, dua, Risale-i Nur, Esmaül Hüsna, ilahiler, radyolar ve zikirmatik.
- **Videolar:** Video akışı, kanallar, Shorts, arama, yorumlar ve kişisel video kütüphanesi.
- **Kitaplık:** Kur'an-ı Kerim, Risale-i Nur ve makaleler; desteklenen içerikler uygulamada çevrimdışı da okunabilir.
- **Android uygulaması:** Canlı siteyi Capacitor ile açar; paylaşım, uygulama bağlantıları, ana ekran araçları ve çevrimdışı içerik desteği sunar.

## Ekran Görüntüleri

| Tesbihat | Tefekkür | Esmaül Hüsna |
|:---:|:---:|:---:|
| <img src="docs/assets/screenshots/1-tesbihat.jpg" width="220" alt="Tesbihat ekranı"> | <img src="docs/assets/screenshots/2-tefekkur.jpg" width="220" alt="Tefekkür ekranı"> | <img src="docs/assets/screenshots/3-esmaul-husna.jpg" width="220" alt="Esmaül Hüsna ekranı"> |

| Kitaplık | Sayfam | Grup okumaları |
|:---:|:---:|:---:|
| <img src="docs/assets/screenshots/4-kitaplık.jpg" width="220" alt="Kitaplık ekranı"> | <img src="docs/assets/screenshots/5-sayfam.jpg" width="220" alt="Sayfam ekranı"> | <img src="docs/assets/screenshots/6-grup.jpg" width="220" alt="Grup okumaları ekranı"> |

## Teknoloji ve Mimari

- **Sunucu:** Node.js 22, Express 5, MongoDB ve Mongoose.
- **Web istemcisi:** Vanilla JavaScript, HTML ve CSS; tarayıcıda çalışan ESM yönlendiricisi ve rotaya göre yüklenen özellik paketleri.
- **Android:** Capacitor 8.
- **Yapı:** Özellik modüllerine ayrılmış modüler monolit. Grup üyeleri ve okuma/çetele kayıtları grup başına ayrı koleksiyonlarda tutulur.
- **API:** İstemci ile sunucu `/api` altındaki HTTP uçları üzerinden haberleşir.

Uygulama rotaları: `/sayfam`, `/gruplar`, `/grup/:groupId/`, `/tesbihat`, `/tefekkur`, `/videolar` ve `/kitaplik`. İçerik rotaları misafir olarak kullanılabilir; hesap ve grup işlemleri giriş gerektirir.

Kaynak kodun yerleşimi, modül sınırları ve istemci paketleme düzeni için [mimari belgesine](docs/architecture.md) bakın.

## Gereksinimler

- Node.js **22.x** ve npm
- Yerel veya erişilebilir bir MongoDB sunucusu
- Gerekli ortam değişkenlerini içeren `.env` dosyası

## Yerel Kurulum

```bash
git clone https://github.com/AliKacarr/RoTaKip.git
cd RoTaKip
npm install
```

Kök dizindeki `.env.example` dosyasını `.env` adıyla kopyalayın. En az `MONGO_URI`, `DB_NAME` ve güvenli, uzun bir `SESSION_SECRET` değeri girin. Ardından geliştirme sunucusunu başlatın:

```bash
npm run dev
```

Uygulama varsayılan olarak <http://localhost:3000> adresinde açılır. Portu `PORT` ile değiştirebilirsiniz. `npm run dev`, istemci paketlerini oluşturur ve sunucuyu dosya değişikliklerini izleyerek başlatır.

Üretim başlatma komutu `npm start`'tır. Bu komut istemci paketlerini yeniden oluşturmaz; gerekirse önce `npm run build:assets` çalıştırın.

## Ortam Değişkenleri

`.env.example` güncel değişken listesidir. Sunucunun çalışması için temel olarak şu değerler gerekir:

| Değişken | Açıklama |
|---|---|
| `MONGO_URI` | MongoDB bağlantı adresi |
| `DB_NAME` | Kullanılacak veritabanı adı |
| `SESSION_SECRET` | Oturum çerezlerini imzalamak için gizli değer |

İsteğe bağlı entegrasyon ve ayarlar:

| Değişkenler | Kullanım |
|---|---|
| `PORT`, `NODE_ENV` | HTTP portu ve çalışma ortamı |
| `SITE_ACTIVITY_ADMIN_GROUP_ID` | Site etkinlik yönetim sayfalarına erişebilen grup (varsayılan: `catikati23`) |
| `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_REFRESH_TOKEN` | Grup görselleri ve kapak yüklemeleri için Dropbox |
| `ONESIGNAL_APP_ID`, `ONESIGNAL_API_KEY` | Push bildirimleri |
| `CLIENT_ID` veya `GOOGLE_CLIENT_ID` | Google ile giriş için OAuth istemci kimliği |
| `TEFEKKUR_KURAN_RADYO_URL`, `TEFEKKUR_RISALET_RADYO_URL` | Tefekkür bölümündeki canlı yayın adresleri |
| `YOUTUBE_API_KEY` | Video arama ve ilgili içe aktarma/bakım betikleri |

Bu entegrasyonların anahtarları olmadan temel sunucu çalışır; ilgili entegrasyon özellikleri kullanılamaz. Gizli değerleri Git'e eklemeyin.

## Geliştirme Komutları

| Komut | İşlev |
|---|---|
| `npm run dev` | İstemci paketlerini oluşturur ve izlemeli geliştirme sunucusunu başlatır |
| `npm start` | Sunucuyu başlatır |
| `npm run build:assets` | İstemci JavaScript/CSS paketlerini ve varlık manifestini üretir |
| `npm test` | `tests/` altındaki testleri Node.js test koşucusuyla çalıştırır |
| `npm run lint` | ESLint denetimini çalıştırır |

Minify edilmiş istemci paketleri ve `public/assets-manifest.json` build çıktısıdır. Kaynakları `src/client/` içinde düzenleyin ve build komutuyla yeniden üretin.

## Android Projesi

Android uygulamasını [Google Play'den indirebilirsiniz](https://play.google.com/store/apps/details?id=net.rotakip.app). Kaynak kodu `mobile/` klasöründedir; Capacitor uygulaması web istemcisini `https://rotakip.net/tesbihat` adresinden yükler. Android projesini Android Studio'da açmak için:

```bash
cd mobile
npm install
npm run sync
npm run open
```

Android derlemesi için Android Studio ve Android SDK gerekir. Mobil uygulamanın ayarları ve platforma özgü davranışları için [mimari belgesindeki Android bölümüne](docs/architecture.md#android-uygulamasi) bakın.

## Geliştirici

**Ali Kaçar**

[![Instagram](https://img.shields.io/badge/Instagram-E4405F?logo=instagram&logoColor=white)](https://www.instagram.com/alikacar23/)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-0077B5?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/alikacar23/)
[![GitHub](https://img.shields.io/badge/GitHub-181717?logo=github&logoColor=white)](https://github.com/AliKacarr)
[![YouTube](https://img.shields.io/badge/YouTube-FF0000?logo=youtube&logoColor=white)](https://www.youtube.com/@alikacardev)

[alikacardev@gmail.com](mailto:alikacardev@gmail.com)

---

## Lisans

Bu proje [MIT Lisansı](LICENSE.txt) ile lisanslanmıştır.
