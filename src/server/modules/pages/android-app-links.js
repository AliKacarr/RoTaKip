'use strict';

// Android App Links: https://rotakip.net/.well-known/assetlinks.json
// Android, uygulamanın AndroidManifest'indeki autoVerify'lı intent-filter'ı (rotakip.net/katil/…, /videolar …)
// bu dosyayla doğrular; doğrulanınca o linkler tarayıcı yerine uygulamada açılır (uygulama kurulu değilse site).
// Parmak izleri imza sertifikalarının SHA-256'sıdır:
//  - Play uygulama imzası: Play'den kurulan uygulama bununla imzalıdır (Play Console › Uygulama bütünlüğü).
//  - Upload anahtarı: yerelde imzalanan release APK'ları (android/keystore.properties).
// Dosya yönlendirmesiz, HTTPS üzerinden ve application/json olarak sunulmalıdır.
const ANDROID_PACKAGE_NAME = 'net.rotakip.app';

const ANDROID_SIGNING_CERT_SHA256 = Object.freeze([
  // Google Play uygulama imzası (CN=Android, O=Google Inc.)
  'F2:DD:31:41:F9:61:C6:FC:60:F4:D7:0C:9A:01:A1:0C:3A:43:A5:BC:F4:F3:95:03:C9:BE:6B:B9:2F:65:42:D4',
  // Upload anahtarı (CN=RoTaKip)
  '0A:CF:08:0E:70:C4:AA:3F:3A:2C:D8:2A:A1:31:54:19:6E:42:28:56:F9:14:20:A8:9C:84:96:89:73:A0:15:E2'
]);

function buildAssetLinks() {
  return [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: ANDROID_PACKAGE_NAME,
      sha256_cert_fingerprints: [...ANDROID_SIGNING_CERT_SHA256]
    }
  }];
}

function registerAndroidAppLinks(app) {
  app.get('/.well-known/assetlinks.json', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type('application/json');
    return res.send(JSON.stringify(buildAssetLinks()));
  });
}

module.exports = {
  ANDROID_PACKAGE_NAME,
  buildAssetLinks,
  registerAndroidAppLinks
};
