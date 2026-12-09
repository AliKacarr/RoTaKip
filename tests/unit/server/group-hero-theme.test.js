'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  DEFAULT_HERO_THEME,
  HERO_COLOR_THEMES,
  HERO_UPLOADED_THEME,
  VALID_HERO_THEMES,
  heroPictureKey,
  isValidHeroTheme,
  normalizeHeroTheme
} = require('../../../src/server/modules/groups/group-settings');

const projectRoot = path.join(__dirname, '..', '..', '..');

test('kapak teması: bilinmeyen değer varsayılan grup resmine döner', () => {
  assert.equal(DEFAULT_HERO_THEME, 'gorsel');
  assert.equal(normalizeHeroTheme('zumrut'), 'zumrut');
  assert.equal(normalizeHeroTheme('url(javascript:alert(1))'), 'gorsel');
  assert.equal(normalizeHeroTheme(undefined), 'gorsel');
  assert.ok(VALID_HERO_THEMES.has('gece'));
});

test('kapak teması: hazır fotoğraflar ve yüklenen kapak kabul edilir', () => {
  assert.equal(HERO_UPLOADED_THEME, 'yuklenen');
  assert.ok(isValidHeroTheme('yuklenen'));
  assert.equal(heroPictureKey('resim:deniz-3'), 'deniz-3');
  assert.equal(normalizeHeroTheme('resim:deniz-3'), 'resim:deniz-3');
  ['resim:../x-1', 'resim:deniz', 'resim:deniz-3.webp', 'resim:Deniz-3', 'resim:deniz-123'].forEach(value => {
    assert.equal(heroPictureKey(value), null, value);
    assert.equal(normalizeHeroTheme(value), 'gorsel', value);
  });
});

test('kapak teması: özel renk yalnız renk:#rrggbb biçiminde kabul edilir', () => {
  assert.ok(isValidHeroTheme('renk:#4e54c8'));
  assert.ok(isValidHeroTheme('renk:#00ff7f'));
  for (const bad of ['renk:#fff', 'renk:4e54c8', 'renk:#4E54C8', 'renk:#4e54c8;x', 'renk:#gggggg', 'renk:', '#4e54c8']) {
    assert.equal(isValidHeroTheme(bad), false, bad);
  }
  assert.equal(normalizeHeroTheme('renk:#123456'), 'renk:#123456');
});

test('kapak renkleri istemcideki liste ile aynıdır, hazır fotoğraflar diskte vardır', () => {
  const bootstrap = fs.readFileSync(path.join(projectRoot, 'src/client/features/groups/group-bootstrap.js'), 'utf8');
  const colorBlock = bootstrap.slice(bootstrap.indexOf('const HERO_COLORS'), bootstrap.indexOf('const HERO_PICTURE_GROUPS'));
  const clientColors = Array.from(colorBlock.matchAll(/\['([a-z-]+)', '/g), match => match[1]);
  assert.deepEqual(clientColors, [...HERO_COLOR_THEMES]);

  const pictureBlock = bootstrap.slice(bootstrap.indexOf('const HERO_PICTURE_GROUPS'), bootstrap.indexOf('const HERO_PICTURE_KEYS'));
  const groups = Array.from(pictureBlock.matchAll(/\['([a-z]+)', '[^']+', (\d+)\]/g), match => [match[1], Number(match[2])]);
  assert.ok(groups.length > 0);
  groups.forEach(([key, count]) => {
    for (let index = 1; index <= count; index += 1) {
      const file = path.join(projectRoot, 'public/images/share-backgrounds', `${key}-${index}.webp`);
      assert.ok(fs.existsSync(file), file);
      assert.ok(fs.existsSync(file.replace(/\.webp$/, '-thumb.webp')), file);
    }
  });
});
