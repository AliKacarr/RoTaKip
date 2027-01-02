'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRisaleToc, displayTitle, readTocRows } = require('../../../scripts/risale-toc');
const edits = require('../../../scripts/data/risale-toc-edits.json');
const READY_TOCS = ['sozler', 'mektubat', 'lemalar', 'sualar', 'muhakemat', 'iman-ve-kufur-muvazeneleri', 'tarihce-i-hayat',
  'mesnevi-i-nuriye', 'isaratul-icaz', 'asa-yi-musa', 'sikke-i-tasdik-i-gaybi']
  .map(slug => [slug, require(`../../../scripts/data/risale-toc/${slug}.json`)]);

const heads = (...items) => items.map(([page, block, text]) => ({ page, block, text }));
const outline = toc => toc.map(entry => '  '.repeat(entry.level - 1) + entry.title);

test('Risale fihristi: aralık kayıtları yerine kademeli başlıklar gelir', () => {
  const toc = [
    { level: 1, title: 'Yirmi Üçüncü Söz', page: 334, block: 0 },
    { level: 2, title: '1–3. Nokta', page: 334 },
    { level: 2, title: '1–2. Nükte', page: 343 },
    { level: 1, title: 'Yirmi Dördüncü Söz', page: 356, block: 0 }
  ];
  const result = buildRisaleToc(toc, heads(
    [334, 0, 'Yirmi Üçüncü Söz'], [334, 3, 'BİRİNCİ MEBHAS'], [334, 5, 'BİRİNCİ NOKTA'], [335, 1, 'İKİNCİ NOKTA'],
    [343, 0, 'İKİNCİ MEBHAS'], [343, 2, 'BİRİNCİ NÜKTE'], [352, 0, 'HÂTİME'], [356, 0, 'Yirmi Dördüncü Söz']
  ));
  assert.deepEqual(outline(result), [
    'Yirmi Üçüncü Söz', '  Birinci Mebhas', '    Birinci Nokta', '    İkinci Nokta',
    '  İkinci Mebhas', '    Birinci Nükte', '  Hâtime', 'Yirmi Dördüncü Söz'
  ]);
  assert.deepEqual(result[2], { level: 3, title: 'Birinci Nokta', page: 334, block: 5 });
});

test('Risale fihristi: elle yazılmış ad uzun başlığın yerine geçer, başlıksız kayıt korunur', () => {
  const toc = [
    { level: 1, title: 'Onuncu Söz', page: 53, block: 0 },
    { level: 2, title: 'Mukaddime', page: 53 },
    { level: 2, title: 'Birinci Zeyl', page: 102 },
    { level: 1, title: 'Yirminci Söz', page: 262, block: 0 },
    { level: 2, title: 'İkinci Makam Birinci Lem\'a', page: 270 }
  ];
  const result = buildRisaleToc(toc, heads(
    [102, 0, 'ONUNCU SÖZ\'ÜN MÜHİM BİR ZEYLİ VE LÂHİKASININ BİRİNCİ PARÇASI'],
    [262, 2, 'BİRİNCİ MAKAM'], [263, 1, 'BİRİNCİ NÜKTE'], [270, 0, 'YİRMİNCİ SÖZ\'ÜN İKİNCİ MAKAMI'],
    [271, 1, 'BİRİNCİ LEM\'A']
  ));
  assert.deepEqual(outline(result), [
    'Onuncu Söz', '  Mukaddime', '  Birinci Zeyl',
    'Yirminci Söz', '  Birinci Makam', '    Birinci Nükte', '  İkinci Makam', '    Birinci Lem\'a'
  ]);
});

test('Risale fihristi: elle doğrulanmış düzeltmeler ana başlıkları ve düz yazıdaki başlıkları ekler', () => {
  const toc = [
    { level: 1, title: 'Birinci Makale', page: 11 },
    { level: 1, title: 'İkinci Makale', page: 73 }
  ];
  const pages = heads([11, 2, 'BİRİNCİ MAKSAT'], [71, 1, 'İKİNCİ MAKALE'], [71, 3, 'BİRİNCİ MESELE'],
    [140, 1, 'BİRİNCİ MAKSAT'], [140, 3, 'BİRİNCİ MESELE'], [140, 5, 'PRENS BISMARCK'], [141, 0, 'BİRİNCİ KISIM']);
  const result = buildRisaleToc(toc, pages, {
    remove: [[73, 'İkinci Makale']],
    roots: [[71, 1, 'İkinci Makale'], [140, 0, 'Fihrist']],
    headings: [[11, 4, 'Mukaddime'], [71, 3, 'Sayfada zaten başlık olan yer']],
    titles: { '140/5': 'Prens Bismarck' },
    skip: ['141/0']
  });
  assert.deepEqual(outline(result), [
    'Birinci Makale', '  Birinci Maksat', '    Mukaddime',
    'İkinci Makale', '  Birinci Mesele',
    'Fihrist', '  Birinci Maksat', '  Birinci Mesele', '  Prens Bismarck'
  ]);
  assert.deepEqual(result[3], { level: 1, title: 'İkinci Makale', page: 71, block: 1 });
  assert.throws(() => buildRisaleToc(toc, pages, { remove: [[72, 'İkinci Makale']] }), /bulunamadı/);
});

test('Risale fihristi düzeltmeleri: kayıtlar sıralı, tekrarsız ve adlıdır', () => {
  for (const [slug, { roots = [], headings = [] }] of Object.entries(edits)) {
    for (const list of [roots, headings]) {
      const places = list.map(([page, block]) => page * 1000 + (block || 0));
      assert.deepEqual(places, [...new Set(places)].sort((a, b) => a - b), slug);
      for (const [page, block, title] of list) {
        assert.ok(Number.isInteger(page) && (block === null || Number.isInteger(block)), slug + ' ' + title);
        assert.ok(title && title === title.trim() && title.length <= 90, slug + ' ' + title);
      }
    }
  }
});

test('Risale fihristi: ana başlığı olmayan kitap olduğu gibi kalır', () => {
  assert.deepEqual(buildRisaleToc([], heads([1, 0, 'BİRİNCİ MEKTUP'])), []);
  assert.equal(displayTitle('İKİNCİ MAKSAT\'IN HÂTİMESİ'), 'İkinci Maksat\'ın Hâtimesi');
  assert.equal(displayTitle('Yirmi Üçüncü Söz'), 'Yirmi Üçüncü Söz');
  assert.equal(displayTitle("YEDİNCİ ŞUÂ (ÂYETÜ'L-KÜBRA)"), "Yedinci Şuâ (Âyetü'l-kübra)");
  assert.equal(displayTitle("1950'DEN SONRA"), "1950'den Sonra");
});

test('Hazır fihrist dosyası: satırlar kayda çevrilir, yeri tutmayan kayıt aktarımı durdurur', () => {
  const pages = [{ index: 6, blocks: [{}, {}] }, { index: 9, blocks: [{}] }];
  assert.deepEqual(readTocRows([[1, 'Birinci Söz', 6], [2, 'Birinci Sır', 6, 1], [1, 'İkinci Söz', 9, 0]], pages), [
    { level: 1, title: 'Birinci Söz', page: 6 },
    { level: 2, title: 'Birinci Sır', page: 6, block: 1 },
    { level: 1, title: 'İkinci Söz', page: 9, block: 0 }
  ]);
  assert.throws(() => readTocRows([[1, 'Birinci Söz', 6, 2]], pages), /yeri metinde yok/);
  assert.throws(() => readTocRows([[1, 'Birinci Söz', 7]], pages), /yeri metinde yok/);
  assert.throws(() => readTocRows([[1, 'İkinci Söz', 9, 0], [1, 'Birinci Söz', 6, 0]], pages), /sırası bozuk/);
  assert.throws(() => readTocRows([[1, 'Birinci Söz', 6, 0], [3, 'Birinci Nokta', 6, 1]], pages), /kademe atlanmış/);
});

test('Hazır Risale fihristleri: iç içe başlıklar yerinde, adlar kitabın yazımıyla', () => {
  const expected = {
    sozler: [37, 'Birinci Söz › On Dördüncü Lem\'anın İkinci Makamı › Birinci Sır', 'Onuncu Söz (Haşir Bahsi) › On İki Hakikat › Altıncı Hakikat › Birinci Esas'],
    mektubat: [39, 'Yirminci Mektup › İkinci Makam › Dördüncü Kelime › Birinci Fıkra', 'Dua'],
    lemalar: [36, 'On Dördüncü Lem\'a › İkinci Makam › Birinci Sır', 'Yirmi Üçüncü Lem\'a › Hâtime › Birinci Sual'],
    sualar: [18, 'Yedinci Şua › Âyetü\'l-Kübra › Birinci Bab (Berahin-i Uluhiyet) › Üçüncü Mertebe (Küre-i Arz)', 'Birinci Şua › İkinci Sual › Yirmi Beşinci Âyet'],
    muhakemat: [7, 'Üçüncü Makale (Unsuru\'l-Akîde) › İkinci Maksat › Birinci Meslek'],
    'iman-ve-kufur-muvazeneleri': [37, 'On Yedinci Söz › Zeyl › Kalbime Bu İki Levha Hutur Etti › İkinci Levha'],
    'tarihce-i-hayat': [14, 'Dördüncü Kısım: Kastamonu Hayatı › Âyetü\'l-Kübra › Birinci Mertebe (Semavat)'],
    'mesnevi-i-nuriye': [17, 'Onuncu Risale › On Dördüncü Reşha › Üçüncü Katre › Birinci Nokta'],
    'isaratul-icaz': [8, 'Sure-i Bakara › 9-10. Âyetlerin Tefsiri', 'Sure-i Bakara › 4. Âyetin Tefsiri › Delail-i Haşr › Onuncu Bürhan'],
    'asa-yi-musa': [4, 'İkinci Kısım (Hüccetullahi\'l-Bâliğa Risalesi) › Birinci Hüccet-i İmaniye (Âyetü\'l-Kübra) › Birinci Bab (Berahin-i Uluhiyet)'],
    'sikke-i-tasdik-i-gaybi': [11, 'Birinci Şuâ › İkinci Sual › Yirmi Dördüncü Âyet ve Âyetler › İhtar › Beşinci Nokta › Birincisi']
  };
  for (const [slug, rows] of READY_TOCS) {
    const path = [];
    const paths = rows.map(([level, title]) => {
      path.splice(level - 1, path.length, title);
      return path.join(' › ');
    });
    const [rootCount, ...samples] = expected[slug];
    assert.equal(rows.filter(([level]) => level === 1).length, rootCount, slug);
    for (const sample of samples) assert.ok(paths.includes(sample), slug + ' ' + sample);
    for (const [, title] of rows) assert.doesNotMatch(title, /[’“”]|:$|Mes'ele|Suâl|Esâs|Fâide|(?:^|\s)(?:On|Yirmi|Otuz)(?:bir|iki|üç|dör|beş|altı|yedi|sekiz|dokuz)/);
  }
});
