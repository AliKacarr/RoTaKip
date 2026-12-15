'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { isWidgetTextType, splitTextSource } = require('../../../src/server/modules/inspiration/inspiration.service');

test('araç metni: sondaki parantez kaynak olarak ayrılır', () => {
  assert.deepEqual(
    splitTextSource('Kur’ân yıldızlarına perde çekilmez. (Mektubat, On Altıncı Mektup, Üçüncü Nokta)'),
    { text: 'Kur’ân yıldızlarına perde çekilmez.', source: 'Mektubat, On Altıncı Mektup, Üçüncü Nokta' }
  );
});

test('araç metni: metnin içindeki parantezlere dokunulmaz, iç içe kaynak bütün kalır', () => {
  assert.deepEqual(
    splitTextSource('Enes’ten (ra) rivayet edildiğine göre Hz. Peygamber (sav) buyurdu. (Buhârî, Îmân (ek), 38).'),
    { text: 'Enes’ten (ra) rivayet edildiğine göre Hz. Peygamber (sav) buyurdu.', source: 'Buhârî, Îmân (ek), 38' }
  );
});

test('araç metni: hadis kaynaklarındaki numara önekleri atılır', () => {
  assert.equal(
    splitTextSource('Müminler bir bina gibidir. (B2446 Buhârî, Mezâlim, 5; M6585 Müslim, Birr, 65)').source,
    'Buhârî, Mezâlim, 5; Müslim, Birr, 65'
  );
});

test('araç metni: kaynak yoksa ya da metin yalnız paranteze ibaretse metin olduğu gibi kalır', () => {
  assert.deepEqual(splitTextSource('Kaynaksız söz.'), { text: 'Kaynaksız söz.', source: '' });
  assert.deepEqual(splitTextSource('(Yalnız parantez)'), { text: '(Yalnız parantez)', source: '' });
  assert.deepEqual(splitTextSource('Dengesiz paren)'), { text: 'Dengesiz paren)', source: '' });
});

test('araç metni: yalnız ayet, hadis ve vecize türleri geçerlidir', () => {
  assert.equal(isWidgetTextType('ayet'), true);
  assert.equal(isWidgetTextType('vecize'), true);
  assert.equal(isWidgetTextType('dua'), false);
  assert.equal(isWidgetTextType(['ayet']), false);
});
