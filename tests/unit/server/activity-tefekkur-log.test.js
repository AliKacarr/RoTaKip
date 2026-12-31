'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { SiteActivityLog } = require('../../../src/server/modules/activity/activity.models');
const { createActivityService } = require('../../../src/server/modules/activity/activity.service');

const ACTION = 'tefekkur_bölüm_görüntüleme';
const request = { ip: '203.0.113.7', headers: { 'user-agent': 'test' }, socket: {} };

// Veritabanına bağlanmadan: aynı dakika sorgusu ve kayıt işlemi geçici olarak taklit edilir.
async function withFakeLog(existing, run, dependencies = {}) {
  const saved = [];
  const queries = [];
  const originalFindOne = SiteActivityLog.findOne;
  const originalSave = SiteActivityLog.prototype.save;
  SiteActivityLog.findOne = query => {
    queries.push(query);
    return { select() { return this; }, lean: async () => (existing ? { _id: 'var' } : null) };
  };
  SiteActivityLog.prototype.save = async function save() {
    saved.push(this.toObject());
    return this;
  };
  try {
    const { logSiteActivity } = createActivityService({ getSessionAccount: async () => null, ...dependencies });
    await run(logSiteActivity);
  } finally {
    SiteActivityLog.findOne = originalFindOne;
    SiteActivityLog.prototype.save = originalSave;
  }
  return { saved, queries };
}

test('tefekkür bölüm kaydı görünüm, bölüm ve okuma biçimini saklar', async () => {
  const { saved } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action: ACTION, req: request, view: 'slider', section: 'risale', mode: 'resim' });
    await logSiteActivity({ action: ACTION, req: request, view: 'radio', section: 'kuran-radyo', mode: null });
    await logSiteActivity({ action: ACTION, req: request, view: 'ilahi', section: 'ilahi', mode: null });
    await logSiteActivity({ action: ACTION, req: request, view: 'seri', section: 'siyer', mode: 'dort-halife' });
    await logSiteActivity({ action: ACTION, req: request, view: 'seri', section: 'riyazus-salihin', mode: null });
    await logSiteActivity({ action: ACTION, req: request, view: 'seri', section: 'kirmizi-asa', mode: null });
    await logSiteActivity({ action: ACTION, req: request, view: 'seri', section: 'podcast', mode: null });
    await logSiteActivity({ action: ACTION, req: request, view: 'seri', section: '40lar', mode: '40-oncu' });
    await logSiteActivity({ action: ACTION, req: request, view: 'seri', section: 'asr-i-saadet', mode: 'canli' });
    await logSiteActivity({ action: ACTION, req: request, view: 'risale', section: 'risale-dinle', mode: null });
    await logSiteActivity({ action: ACTION, req: request, view: 'seri', section: 'risale-dinle', mode: 'sozler' });
    await logSiteActivity({ action: ACTION, req: request, view: 'belgesel', section: 'belgesel', mode: null });
    await logSiteActivity({ action: ACTION, req: request, view: 'seri', section: 'belgesel', mode: 'deniz' });
    await logSiteActivity({ action: ACTION, req: request, view: 'pencere', section: 'kainat-kitabi', mode: '12' });
    await logSiteActivity({ action: ACTION, req: request, view: 'seri', section: 'kainat-kitabi', mode: 'dersler' });
    await logSiteActivity({ action: ACTION, req: request, view: 'iman', section: 'iman-sartlari', mode: null });
    await logSiteActivity({ action: ACTION, req: request, view: 'seri', section: 'iman-sartlari', mode: 'ahiret' });
    await logSiteActivity({ action: ACTION, req: request, view: 'canli', section: 'mekke-medine', mode: 'medine' });
    await logSiteActivity({ action: ACTION, req: request, view: 'nur-liste', section: 'nur-penceresi', mode: 'kitap.sozler' });
    await logSiteActivity({ action: ACTION, req: request, view: 'anlik', section: 'anlik-tefekkur', mode: null });
  });
  assert.equal(saved.length, 20);
  assert.deepEqual(
    saved.map(({ action, view, section, mode }) => ({ action, view, section, mode })),
    [
      { action: ACTION, view: 'slider', section: 'risale', mode: 'resim' },
      { action: ACTION, view: 'radio', section: 'kuran-radyo', mode: undefined },
      { action: ACTION, view: 'ilahi', section: 'ilahi', mode: undefined },
      { action: ACTION, view: 'seri', section: 'siyer', mode: 'dort-halife' },
      { action: ACTION, view: 'seri', section: 'riyazus-salihin', mode: undefined },
      { action: ACTION, view: 'seri', section: 'kirmizi-asa', mode: undefined },
      { action: ACTION, view: 'seri', section: 'podcast', mode: undefined },
      { action: ACTION, view: 'seri', section: '40lar', mode: '40-oncu' },
      { action: ACTION, view: 'seri', section: 'asr-i-saadet', mode: 'canli' },
      { action: ACTION, view: 'risale', section: 'risale-dinle', mode: undefined },
      { action: ACTION, view: 'seri', section: 'risale-dinle', mode: 'sozler' },
      { action: ACTION, view: 'belgesel', section: 'belgesel', mode: undefined },
      { action: ACTION, view: 'seri', section: 'belgesel', mode: 'deniz' },
      { action: ACTION, view: 'pencere', section: 'kainat-kitabi', mode: undefined },
      { action: ACTION, view: 'seri', section: 'kainat-kitabi', mode: 'dersler' },
      { action: ACTION, view: 'iman', section: 'iman-sartlari', mode: undefined },
      { action: ACTION, view: 'seri', section: 'iman-sartlari', mode: 'ahiret' },
      { action: ACTION, view: 'canli', section: 'mekke-medine', mode: 'medine' },
      { action: ACTION, view: 'nur-liste', section: 'nur-penceresi', mode: undefined },
      { action: ACTION, view: 'anlik', section: 'anlik-tefekkur', mode: undefined }
    ]
  );
  assert.equal(saved[0].ipAddress, '203.0.113.7');
});

test('tefekkür bölüm kaydı bilinmeyen değerleri ve ana listeyi kaydetmez', async () => {
  const { saved } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action: ACTION, req: request, view: 'home', section: 'ayet' });
    await logSiteActivity({ action: ACTION, req: request, view: 'slider', section: '<script>' });
    await logSiteActivity({ action: ACTION, req: request, view: 'slider' });
    await logSiteActivity({ action: ACTION, req: request, view: 'bilinmeyen', section: 'ayet' });
  });
  assert.equal(saved.length, 0);
});

test('geçersiz okuma biçimi atılır, kayıt bölümle birlikte yazılır', async () => {
  const { saved } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action: ACTION, req: request, view: 'slider', section: 'esma', mode: 'rastgele' });
  });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].section, 'esma');
  assert.equal(saved[0].mode, undefined);
});

test('aynı dakikadaki aynı bölüm kaydı tekrarlanmaz ve sorgu bölümü içerir', async () => {
  const { saved, queries } = await withFakeLog(true, async logSiteActivity => {
    await logSiteActivity({ action: ACTION, req: request, view: 'slider', section: 'ayet' });
  });
  assert.equal(saved.length, 0);
  assert.equal(queries[0].section, 'ayet');
  assert.equal(queries[0].view, 'slider');
});

test('sekme açılışı kayıtları bölüm ayrıntısı taşımaz', async () => {
  const { saved } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action: 'tesbihat_görüntüleme', req: request, view: 'home', section: 'ayet', mode: 'metin' });
    await logSiteActivity({ action: 'tefekkur_görüntüleme', req: request, view: 'slider', section: 'ayet' });
  });
  assert.equal(saved.length, 2);
  saved.forEach(entry => {
    assert.equal(entry.section, undefined);
    assert.equal(entry.mode, undefined);
  });
  assert.equal(saved[0].view, undefined);
  assert.equal(saved[1].view, undefined);
});

const TESBIHAT_ACTION = 'tesbihat_bölüm_görüntüleme';

test('tesbihat bölüm kaydı aracı, ayarları ve vakti saklar; ana ekranı ve bilinmeyen görünümü kaydetmez', async () => {
  const { saved } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action: TESBIHAT_ACTION, req: request, view: 'kible' });
    await logSiteActivity({ action: TESBIHAT_ACTION, req: request, view: 'settings' });
    await logSiteActivity({ action: TESBIHAT_ACTION, req: request, view: 'reader', vakit: 'sabah', tur: 'kisa' });
    await logSiteActivity({ action: TESBIHAT_ACTION, req: request, view: 'home' });
    await logSiteActivity({ action: TESBIHAT_ACTION, req: request, view: '<script>' });
    await logSiteActivity({ action: TESBIHAT_ACTION, req: request });
  });
  assert.deepEqual(saved.map(({ view, vakit, tur }) => [view, vakit, tur]), [
    ['kible', undefined, undefined], ['settings', undefined, undefined], ['reader', 'sabah', 'kisa']
  ]);
});

test('Tesbihat fragmentindeki her görünüm kaydedilebilir ve panelde okunur adı vardır', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = file => fs.readFileSync(path.join(__dirname, '../../..', file), 'utf8');
  const admin = read('src/client/features/site-activity-admin/site-activity-admin.js');
  const views = Array.from(read('public/fragments/tesbihat.html').matchAll(/data-view="([^"]+)"/g), match => match[1])
    .filter(view => view !== 'home' && view !== 'tool')
    // 5te5 Namaz bir görünüm değil, alttan açılan paneldir; açılışını kendisi kaydeder.
    .concat('namaz');
  assert.match(read('src/client/features/tesbihat/tesbihat-namaz.js'), /ns\.logView\('namaz'\)/);
  const { saved } = await withFakeLog(false, async logSiteActivity => {
    for (const view of views) await logSiteActivity({ action: TESBIHAT_ACTION, req: request, view });
  });
  assert.deepEqual(saved.map(entry => entry.view), views);
  views.forEach(view => assert.ok(admin.includes(`case '${view}':`), view));
});

test('izinli her eylemin yönetici panelinde süzgeci ve okunur metni vardır', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { ALLOWED_SITE_ACTIONS } = require('../../../src/server/modules/activity/activity.service');
  const read = file => fs.readFileSync(path.join(__dirname, '../../..', file), 'utf8');
  const admin = read('src/client/features/site-activity-admin/site-activity-admin.js');
  const options = Array.from(read('public/admin.html').matchAll(/<option value="([^"]+)"/g), match => match[1]);
  assert.deepEqual([...options].sort(), [...ALLOWED_SITE_ACTIONS].sort());
  ALLOWED_SITE_ACTIONS.forEach(action => assert.ok(admin.includes(`case '${action}':`), action));
});

const ARTICLE_ACTION = 'makaleler_kategori_görüntüleme';

test('makale kategori kaydı görünüm ve kategori slug\'ını saklar', async () => {
  const { saved } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action: ARTICLE_ACTION, req: request, view: 'category', section: 'kader' });
  });
  assert.equal(saved.length, 1);
  assert.deepEqual(
    { action: saved[0].action, view: saved[0].view, section: saved[0].section },
    { action: ARTICLE_ACTION, view: 'category', section: 'kader' }
  );
  assert.equal(saved[0].ipAddress, '203.0.113.7');
});

test('makale kategori kaydı bilinmeyen değerleri ve kategori listesini kaydetmez', async () => {
  const { saved } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action: ARTICLE_ACTION, req: request, view: 'home', section: 'kader' });
    await logSiteActivity({ action: ARTICLE_ACTION, req: request, view: 'category', section: '<script>' });
    await logSiteActivity({ action: ARTICLE_ACTION, req: request, view: 'category' });
    await logSiteActivity({ action: ARTICLE_ACTION, req: request, view: 'category', section: 'ayet' });
  });
  assert.equal(saved.length, 0);
});

test('makale kategori kaydı aynı dakikada tekrarlanmaz', async () => {
  const { saved, queries } = await withFakeLog(true, async logSiteActivity => {
    await logSiteActivity({ action: ARTICLE_ACTION, req: request, view: 'category', section: 'evrim' });
  });
  assert.equal(saved.length, 0);
  assert.equal(queries[0].section, 'evrim');
});

test('makale kategori slug listesi fragmentteki kategori kartlarıyla birebir aynıdır', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { ARTICLE_CATEGORY_SLUGS } = require('../../../src/server/modules/activity/activity.service');
  const fragment = fs.readFileSync(path.join(__dirname, '../../../public/fragments/library.html'), 'utf8');
  const slugs = Array.from(fragment.matchAll(/data-slug="([^"]+)"/g), match => match[1]);
  assert.deepEqual([...slugs].sort(), [...ARTICLE_CATEGORY_SLUGS].sort());
});

const BOOK_ACTION = 'kitaplik_kitap_açma';

test('kitap açma kaydı kitap kimliğini ve katalogdaki başlığı saklar', async () => {
  const books = new Map([
    ['sozler', { slug: 'sozler', title: 'Sözler' }],
    ['mektubat', { slug: 'mektubat', title: 'Mektubat' }]
  ]);
  const { saved, queries } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action: BOOK_ACTION, req: request, section: 'sozler', bookTitle: 'İstemci başlığı' });
    await logSiteActivity({ action: BOOK_ACTION, req: request, section: 'mektubat' });
    await logSiteActivity({ action: BOOK_ACTION, req: request, section: 'bulunmayan-kitap' });
    await logSiteActivity({ action: BOOK_ACTION, req: request });
  }, { getBook: async slug => books.get(slug) });

  assert.deepEqual(saved.map(({ section, bookTitle }) => [section, bookTitle]), [
    ['sozler', 'Sözler'], ['mektubat', 'Mektubat']
  ]);
  assert.deepEqual(queries.map(query => query.section), ['sozler', 'mektubat']);
  assert.ok(queries.every(query => !Object.hasOwn(query, 'bookTitle')));
});

test('aynı dakikadaki aynı kitap açma kaydı tekrarlanmaz', async () => {
  const { saved, queries } = await withFakeLog(true, async logSiteActivity => {
    await logSiteActivity({ action: BOOK_ACTION, req: request, section: 'sozler' });
  }, { getBook: async slug => ({ slug, title: 'Sözler' }) });

  assert.equal(saved.length, 0);
  assert.equal(queries[0].action, BOOK_ACTION);
  assert.equal(queries[0].section, 'sozler');
});

test('makale açma kaydı makalenin kısa adını ve sunucudaki başlığını saklar', async () => {
  const action = 'kitaplik_makale_açma';
  const { saved, queries } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action, req: request, section: 'kader-nedir' });
    await logSiteActivity({ action, req: request, section: 'bulunmayan' });
    await logSiteActivity({ action, req: request });
  }, { getArticle: async key => (key === 'kader-nedir' ? { id: '1', slug: key, title: 'Kader Nedir?' } : null) });
  assert.deepEqual(saved.map(({ section, articleTitle }) => [section, articleTitle]), [['kader-nedir', 'Kader Nedir?']]);
  assert.ok(queries.every(query => !Object.hasOwn(query, 'articleTitle')));
});

const VIDEO_ACTION = 'videolar_bölüm_görüntüleme';

test('video bölüm kaydı yalnız bilinen bölümü saklar', async () => {
  const { saved } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action: VIDEO_ACTION, req: request, section: 'shorts', view: 'slider', mode: 'resim' });
    await logSiteActivity({ action: VIDEO_ACTION, req: request, section: 'hesabim' });
  });
  assert.deepEqual(
    saved.map(({ action, view, section, mode }) => ({ action, view, section, mode })),
    [
      { action: VIDEO_ACTION, view: undefined, section: 'shorts', mode: undefined },
      { action: VIDEO_ACTION, view: undefined, section: 'hesabim', mode: undefined }
    ]
  );
});

test('video bölüm kaydı bilinmeyen veya eksik bölümü kaydetmez', async () => {
  const { saved } = await withFakeLog(false, async logSiteActivity => {
    await logSiteActivity({ action: VIDEO_ACTION, req: request });
    await logSiteActivity({ action: VIDEO_ACTION, req: request, section: '<script>' });
    await logSiteActivity({ action: VIDEO_ACTION, req: request, section: 'ayet' });
  });
  assert.equal(saved.length, 0);
});

test('video bölüm listesi istemcideki bölüm adlarıyla birebir aynıdır', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { VIDEO_SECTIONS } = require('../../../src/server/modules/activity/activity.service');
  const source = fs.readFileSync(path.join(__dirname, '../../../src/client/features/videos/videos-tab.js'), 'utf8');
  const match = /const LOG_SECTIONS = \{([^}]+)\}/.exec(source);
  assert.ok(match, 'videos-tab.js LOG_SECTIONS tanımlamalı');
  const sections = Array.from(match[1].matchAll(/'([a-z]+)'/g), item => item[1]);
  assert.deepEqual([...new Set(sections)].sort(), [...VIDEO_SECTIONS].sort());
});
