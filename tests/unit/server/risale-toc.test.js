'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRisaleToc, displayTitle } = require('../../../scripts/risale-toc');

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

test('Risale fihristi: ana başlığı olmayan kitap olduğu gibi kalır', () => {
  assert.deepEqual(buildRisaleToc([], heads([1, 0, 'BİRİNCİ MEKTUP'])), []);
  assert.equal(displayTitle('İKİNCİ MAKSAT\'IN HÂTİMESİ'), 'İkinci Maksat\'ın Hâtimesi');
  assert.equal(displayTitle('Yirmi Üçüncü Söz'), 'Yirmi Üçüncü Söz');
});
