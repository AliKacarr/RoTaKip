'use strict';

const fs = require('fs');
const path = require('path');
const { isSafeGroupId } = require('../../shared/group-id');
const { registerAndroidAppLinks } = require('./android-app-links');

function sendHtmlFile(res, publicPath, fileName) {
  res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
  res.sendFile(path.join(publicPath, fileName));
}

const SITE_ORIGIN = 'https://rotakip.net';

// app-shell.html tüm sekmeler için ortaktır; arama motorları ilk HTML'deki başlık/canonical/açıklamayı
// okuduğundan bunlar rota başına sunucuda yazılır (istemci shell-router.js sonradan aynı başlığı atar).
const SHELL_PAGE_META = Object.freeze({
  // Ana sayfa: Google (OAuth marka doğrulaması, arama sonucundaki site adı) uygulama adını burada arar,
  // bu yüzden başlık yalnızca "RoTaKip"tir. Tarayıcıda adres app-shell.html'deki ilk betikle /tesbihat,
  // girişli kişide /sayfam olur.
  '/': {
    title: 'RoTaKip',
    description: 'RoTaKip, kitap okuma gruplarının günlük okuma ve alışkanlıklarını birlikte takip ettiği platformdur. Tesbihat, Tefekkür, Videolar ve Kitaplık tek yerde.'
  },
  '/gruplar': {
    title: 'RoTaKip · Gruplar',
    description: 'RoTaKip ile okuma gruplarına katılın, okuma alışkanlıklarınızı ve grup ilerlemenizi takip edin.'
  },
  '/tesbihat': {
    title: 'RoTaKip · Tesbihat',
    description: 'Namaz vakitleri, günün ayeti ve vakit tesbihatlarına RoTaKip ile tek yerden ulaşın.'
  },
  '/tefekkur': {
    title: 'RoTaKip · Tefekkür',
    description: 'Ayet, hadis, dua, Risale-i Nur, Esmaül Hüsna, zikirmatik ve ilahilerle RoTaKip Tefekkür.'
  },
  '/videolar': {
    title: 'RoTaKip · Videolar',
    description: 'RoTaKip Videolar: sohbet, ders ve ilahi videolarını izleyin, kaydedin ve takip edin.'
  },
  '/sayfam': {
    title: 'RoTaKip · Sayfam',
    description: 'RoTaKip Sayfam: hesabınız, gruplarınız ve kaydettikleriniz tek yerde.'
  },
  '/kitaplik': {
    title: 'RoTaKip · Kitaplık',
    description: "RoTaKip Kitaplık: Kur'an-ı Kerim, Risale-i Nur ve makaleleri okuyun; uygulamada indirip internetsiz okuyun."
  }
});

function escapeHtmlAttribute(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

async function sendAppShell(res, publicPath, canonicalPath, meta) {
  res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
  let html;
  try {
    html = await fs.promises.readFile(path.join(publicPath, 'app-shell.html'), 'utf8');
  } catch (_error) {
    return res.status(500).send('Sayfa yüklenemedi');
  }
  let output = html.replace(
    /<link id="canonicalLink" rel="canonical" href="[^"]*">/,
    `<link id="canonicalLink" rel="canonical" href="${escapeHtmlAttribute(SITE_ORIGIN + canonicalPath)}">`
  );
  if (meta) {
    output = output
      .replace(/<title id="page-title">[^<]*<\/title>/, `<title id="page-title">${escapeHtmlAttribute(meta.title)}</title>`)
      .replace(
        /(<meta name="description" content=")[^"]*(">)/,
        (_match, open, close) => `${open}${escapeHtmlAttribute(meta.description)}${close}`
      );
  }
  res.type('html');
  return res.send(output);
}

function registerProtectedPageRoutes(app, { publicPath, requireSiteActivityAdmin }) {
  app.get('/admin.html', requireSiteActivityAdmin, (req, res) => {
    sendHtmlFile(res, publicPath, 'admin.html');
  });
}

const LEGACY_TEFEKKUR_TOOLS = new Set(['zikirmatik', 'kible', 'imsakiye', 'camiler']);

function appendQueryString(pathname, query) {
  const params = new URLSearchParams();
  Object.entries(query || {}).forEach(([key, rawValue]) => {
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    values.forEach(value => {
      if (value != null) params.append(key, String(value));
    });
  });
  const queryString = params.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
}

function registerDropboxImageProxy(app, imageProxyLimiter) {
  app.get('/api/dropbox-image', imageProxyLimiter, async (req, res) => {
    const source = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!source || source.length > 4096) {
      return res.status(400).json({ error: 'Geçerli bir Dropbox görsel URL’si gerekli' });
    }

    let sourceUrl;
    try {
      sourceUrl = new URL(source);
    } catch (_) {
      return res.status(400).json({ error: 'Dropbox görsel URL’si geçersiz' });
    }

    const isAllowedDropboxHost = hostname => {
      const normalized = String(hostname || '').toLowerCase();
      return normalized === 'dropbox.com'
        || normalized.endsWith('.dropbox.com')
        || normalized === 'dropboxusercontent.com'
        || normalized.endsWith('.dropboxusercontent.com');
    };

    if (sourceUrl.protocol !== 'https:' || !isAllowedDropboxHost(sourceUrl.hostname)) {
      return res.status(400).json({ error: 'Yalnızca Dropbox görsellerine izin verilir' });
    }
    if (sourceUrl.hostname === 'dropbox.com' || sourceUrl.hostname.endsWith('.dropbox.com')) {
      sourceUrl.searchParams.delete('dl');
      sourceUrl.searchParams.set('raw', '1');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
      const imageResponse = await fetch(sourceUrl, {
        redirect: 'follow',
        signal: controller.signal
      });
      if (!imageResponse.ok) {
        return res.status(502).json({ error: 'Dropbox görseli alınamadı' });
      }

      const finalUrl = new URL(imageResponse.url);
      if (!isAllowedDropboxHost(finalUrl.hostname)) {
        return res.status(502).json({ error: 'Dropbox görsel yönlendirmesi geçersiz' });
      }

      let contentType = String(imageResponse.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (contentType === 'application/octet-stream') {
        const inferredTypes = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.gif': 'image/gif',
          '.avif': 'image/avif'
        };
        contentType = inferredTypes[path.extname(sourceUrl.pathname).toLowerCase()] || contentType;
      }
      const allowedImageTypes = new Set([
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/gif',
        'image/avif'
      ]);
      if (!allowedImageTypes.has(contentType)) {
        return res.status(415).json({ error: 'Dropbox yanıtı desteklenen bir görsel değil' });
      }

      const maxImageBytes = 8 * 1024 * 1024;
      const declaredLength = Number(imageResponse.headers.get('content-length'));
      if (Number.isFinite(declaredLength) && declaredLength > maxImageBytes) {
        return res.status(413).json({ error: 'Dropbox görseli çok büyük' });
      }
      if (!imageResponse.body) {
        return res.status(502).json({ error: 'Dropbox görseli boş döndü' });
      }

      const reader = imageResponse.body.getReader();
      const chunks = [];
      let receivedBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        receivedBytes += value.byteLength;
        if (receivedBytes > maxImageBytes) {
          controller.abort();
          return res.status(413).json({ error: 'Dropbox görseli çok büyük' });
        }
        chunks.push(Buffer.from(value));
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(Buffer.concat(chunks, receivedBytes));
    } catch (error) {
      if (error?.name === 'AbortError') {
        return res.status(504).json({ error: 'Dropbox görsel isteği zaman aşımına uğradı' });
      }
      console.error('Dropbox görsel proxy hatası:', error.message);
      return res.status(502).json({ error: 'Dropbox görseli alınamadı' });
    } finally {
      clearTimeout(timeoutId);
    }
  });
}

function registerPublicPageRoutes(app, { publicPath, imageProxyLimiter }) {
  // Android App Links doğrulama dosyası (statik sunucu noktalı klasörleri vermez).
  registerAndroidAppLinks(app);

  // Yönlendirme yok: kök adres 200 ile shell'i ("RoTaKip" başlığıyla) döndürür.
  app.get('/', (req, res) => {
    return sendAppShell(res, publicPath, '/', SHELL_PAGE_META['/']);
  });

  app.get('/gruplar', (req, res) => {
    return sendAppShell(res, publicPath, '/gruplar', SHELL_PAGE_META['/gruplar']);
  });

  app.get('/env.js', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
    res.type('application/javascript');
    const appId = process.env.ONESIGNAL_APP_ID || '';
    const siteActivityAdminGroupId = process.env.SITE_ACTIVITY_ADMIN_GROUP_ID || 'catikati23';
    res.send([
      `window.ONESIGNAL_APP_ID = ${JSON.stringify(appId)};`,
      `window.SITE_ACTIVITY_ADMIN_GROUP_ID = ${JSON.stringify(siteActivityAdminGroupId)};`
    ].join('\n'));
  });

  registerDropboxImageProxy(app, imageProxyLimiter);

  app.get('/group/:groupId', (req, res) => {
    if (!isSafeGroupId(req.params.groupId)) return res.status(404).send('Not found');
    const target = `/grup/${encodeURIComponent(req.params.groupId)}/`;
    return res.redirect(302, appendQueryString(target, req.query));
  });

  app.get('/grup/:groupId/', (req, res) => {
    if (!isSafeGroupId(req.params.groupId)) return res.status(404).send('Not found');
    return sendAppShell(res, publicPath, `/grup/${encodeURIComponent(req.params.groupId)}/`, null);
  });

  // Grup davet linki: Sayfam açılır ve kodla katılma paneli gelir (girişsizse önce giriş kapısı).
  app.get('/katil/:code', (req, res) => {
    const code = String(req.params.code || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
    return res.redirect(302, code ? `/sayfam?katil=${encodeURIComponent(code)}` : '/sayfam');
  });

  // Eski Makaleler adresi (paylaşılmış linkler): sorgu korunarak Kitaplık'a kalıcı yönlendirilir.
  app.get('/makaleler', (req, res) => {
    return res.redirect(301, appendQueryString('/kitaplik', req.query));
  });

  // Tesbihat › Araçlar eskiden Tefekkür'deydi: /tefekkur?bolum=zikirmatik → /tesbihat?arac=zikirmatik (ana ekran araçları,
  // eski uygulama sürümleri). Kabuk da aynı yönlendirmeyi yapar (public/app/route-config.js legacyRedirectPath).
  app.get('/tefekkur', (req, res, next) => {
    const section = typeof req.query.bolum === 'string' ? req.query.bolum : '';
    if (!LEGACY_TEFEKKUR_TOOLS.has(section)) return next();
    return res.redirect(301, `/tesbihat?arac=${section}`);
  });

  app.get(['/tesbihat', '/videolar', '/tefekkur', '/kitaplik', '/sayfam'], (req, res) => {
    const pagePath = req.path.replace(/\/+$/, '').toLowerCase();
    return sendAppShell(res, publicPath, pagePath, SHELL_PAGE_META[pagePath]);
  });

  app.get(['/groupid=:groupId', '/grupid=:groupId'], (req, res) => {
    if (!isSafeGroupId(req.params.groupId)) return res.status(404).send('Not found');
    const target = `/grup/${encodeURIComponent(req.params.groupId)}/`;
    return res.redirect(302, appendQueryString(target, req.query));
  });
}

module.exports = {
  registerProtectedPageRoutes,
  registerPublicPageRoutes
};
