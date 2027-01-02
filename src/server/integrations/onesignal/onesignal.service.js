'use strict';

const crypto = require('crypto');
const https = require('https');

const IDEMPOTENCY_NAMESPACE = Buffer.from('5b0f3c0e7d1a4c5e9a2f6e8d4b7c1a90', 'hex');

// Aynı gönderim adı her sunucu kopyasında aynı UUID'yi (v5) üretir. OneSignal aynı anahtarla gelen
// isteklerden yalnız ilkini gönderir (30 gün); metinler farklı olsa da ikinci bildirim çıkmaz.
function createIdempotencyKey(name) {
  const bytes = crypto.createHash('sha1')
    .update(IDEMPOTENCY_NAMESPACE)
    .update(String(name))
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

async function sendOneSignalNotification(message, source = 'vecize', sendName = '') {
  if (process.env.NODE_ENV === 'development') {
    console.info('OneSignal bildirimi development ortamında gönderilmedi.');
    return;
  }

  try {
    // Kaynağa göre başlık belirle
    let heading = 'Bir Söz';

    if (source === 'vecize') heading = 'Bir Söz';
    else if (source === 'ayet') heading = 'Bir Ayet';
    else if (source === 'hadis') heading = 'Bir Hadis';
    else if (source === 'dua') heading = 'Bir Dua';
    else if (source === 'hatırlatma') heading = 'Bir Hatırlatma';

    const payload = JSON.stringify({
      app_id: process.env.ONESIGNAL_APP_ID,
      included_segments: ['All'],
      headings: { en: heading, tr: heading },
      contents: { en: message, tr: message },
      ...(sendName ? { idempotency_key: createIdempotencyKey(sendName) } : {})
    });

    const options = {
      hostname: 'api.onesignal.com',
      path: '/notifications',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Authorization': `Basic ${process.env.ONESIGNAL_API_KEY}`,
        'Content-Length': Buffer.byteLength(payload)
      }
    };

    await new Promise((resolve, reject) => {
      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            if (res.headers?.['idempotent-replayed'] === 'true') {
              console.log('Bildirim daha önce gönderilmiş, yinelenmedi', data);
            } else {
              console.log('Bildirim gönderildi ✅', data);
            }
            resolve();
          } else {
            console.error('Bildirim gönderme hatası ❌', res.statusCode, data);
            reject(new Error(`OneSignal error: ${res.statusCode}`));
          }
        });
      });
      req.on('error', reject);
      req.write(payload);
      req.end();
    });
    return true;
  } catch (err) {
    console.error('Bildirim gönderme hatası ❌', err.message || err);
    return false;
  }
}


module.exports = {
  createIdempotencyKey,
  sendOneSignalNotification
};
