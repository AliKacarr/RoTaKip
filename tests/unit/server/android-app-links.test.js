'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { ANDROID_PACKAGE_NAME, buildAssetLinks } = require('../../../src/server/modules/pages/android-app-links');

const root = path.join(__dirname, '../../..');
const manifest = fs.readFileSync(path.join(root, 'mobile/android/app/src/main/AndroidManifest.xml'), 'utf8');
const capacitorConfig = JSON.parse(fs.readFileSync(path.join(root, 'mobile/capacitor.config.json'), 'utf8'));

test('assetlinks.json uygulamanın paket adını ve SHA-256 parmak izlerini verir', () => {
  const [statement] = buildAssetLinks();
  assert.deepEqual(statement.relation, ['delegate_permission/common.handle_all_urls']);
  assert.equal(statement.target.namespace, 'android_app');
  assert.equal(statement.target.package_name, ANDROID_PACKAGE_NAME);
  assert.equal(ANDROID_PACKAGE_NAME, capacitorConfig.appId);
  assert.ok(statement.target.sha256_cert_fingerprints.length >= 1);
  for (const fingerprint of statement.target.sha256_cert_fingerprints) {
    assert.match(fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  }
});

test('Android manifest rotakip.net linklerini doğrulamalı (autoVerify) olarak MainActivity\'de açar', () => {
  const filter = manifest.match(/<intent-filter android:autoVerify="true">([\s\S]*?)<\/intent-filter>/);
  assert.ok(filter, 'autoVerify intent-filter yok');
  const body = filter[1];
  assert.match(body, /android\.intent\.action\.VIEW/);
  assert.match(body, /android\.intent\.category\.BROWSABLE/);
  assert.match(body, /android:scheme="https"/);
  assert.match(body, /android:host="rotakip\.net"/);
  assert.match(body, /android:pathPrefix="\/katil\/"/);
  for (const page of ['/videolar', '/kitaplik', '/tefekkur', '/tesbihat']) {
    assert.ok(body.includes(`android:path="${page}"`), `${page} uygulamada açılmıyor`);
  }
});
