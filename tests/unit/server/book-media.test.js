'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { MEDIA_BOOKS, QURAN_BOOKS, buildSureUnits, buildUnits, createBookMediaService } = require('../../../src/server/modules/books/book-media.service');

const publicPath = path.join(__dirname, '../../../public');

test('bölümler ses kaydı ve ders videolarıyla adlarından eşleşir', () => {
  const units = buildUnits({
    toc: [
      { level: 1, title: 'Birinci Söz', page: 6, block: 0 },
      { level: 2, title: 'Birinci Nokta', page: 7, block: 2 },
      { level: 1, title: 'On Beşinci Şua', page: 9, block: 3 },
      { level: 1, title: 'Lemaat', page: 9, block: 5 },
      { level: 1, title: 'Fihrist', page: 20, block: 0 }
    ],
    audioItems: [
      { videoId: 'a', baslik: 'Birinci Söz', sureSaniye: 100 },
      { videoId: 'b', baslik: 'Birinci Söz', sureSaniye: 50 },
      { videoId: 'c', baslik: 'On Birinci Söz', sureSaniye: 70 },
      { videoId: 'd', baslik: 'Fihrist', sureSaniye: 70 }
    ],
    categories: [
      { anahtar: 'kitap.x.on-besinci-sua', ad: 'On Beşinci Şuâ ve El-Hüccetü\'z-Zehra', sayi: 4 },
      { anahtar: 'kitap.x.lemeat', ad: 'Lemeât', sayi: 2 }
    ]
  });
  assert.deepEqual(units, [
    { title: 'Birinci Söz', page: 6, block: 0, audio: { seconds: 150, ids: ['a', 'b'] } },
    { title: 'On Beşinci Şua', page: 9, block: 3, video: { key: 'kitap.x.on-besinci-sua', count: 4 } },
    { title: 'Lemaat', page: 9, block: 5, video: { key: 'kitap.x.lemeat', count: 2 } }
  ]);
});

test('videolar alınamazsa ses bağlantıları kalır; desteklenmeyen kitapta bağlantı yoktur', async t => {
  t.mock.method(console, 'warn', () => {});
  const service = createBookMediaService({
    getBook: async slug => ({ slug, toc: [{ level: 1, title: 'Birinci Söz', page: 6, block: 0 }] }),
    listNurSections: async () => { throw new Error('bağlantı yok'); },
    publicPath
  });
  const media = await service.getBookMedia('sozler');
  assert.equal(media.series, 'risale-sozler');
  assert.equal(media.units[0].audio.ids.length, 1);
  assert.equal(media.units[0].video, undefined);
  assert.equal(MEDIA_BOOKS.includes('muhakemat'), false);
  assert.equal(await service.getBookMedia('muhakemat'), null);
});

test('sureler her okuyucunun kaydıyla numarasından eşleşir; cüz listeleri karışmaz', () => {
  const units = buildSureUnits({
    toc: [{ index: 1, title: 'Fâtiha', page: 1 }, { index: 2, title: 'Bakara', page: 2 }],
    lists: {
      sure: { tur: 'sure', items: [{ no: 1, videoId: 'a', sureSaniye: 57 }] },
      'sure-alafasy': { tur: 'sure', items: [{ no: 1, videoId: 'b', sureSaniye: 48 }] },
      cuz: { tur: 'cuz', items: [{ no: 2, videoId: 'c', sureSaniye: 900 }] }
    }
  });
  assert.deepEqual(units, [{ title: 'Fâtiha', sure: 1, audio: { ids: ['a', 'b'], lists: { sure: 57, 'sure-alafasy': 48 } } }]);
});

test("Kur'an ve Mealli Kur'an'da 114 surenin hepsi bütün okuyuculardan dinlenir", async () => {
  const service = createBookMediaService({
    getBook: async slug => ({ slug, toc: Array.from({ length: 114 }, (_, order) => ({ index: order + 1, title: `Sure ${order + 1}`, page: 1 })) }),
    listNurSections: async () => { throw new Error('istenmemeli'); },
    publicPath
  });
  for (const slug of QURAN_BOOKS) {
    const media = await service.getBookMedia(slug);
    assert.equal(media.series, 'kuran');
    assert.equal(media.units.length, 114);
    assert.ok(media.units.every(({ audio }) => audio.ids.length === Object.keys(audio.lists).length && audio.lists.sure > 0));
  }
});
