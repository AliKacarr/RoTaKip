const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const CleanCSS = require('clean-css');
const { minify } = require('terser');

const projectRoot = path.resolve(__dirname, '..');
const publicPath = path.join(projectRoot, 'public');
const clientSourcePath = path.join(projectRoot, 'src', 'client');
const legacyAssetFiles = ['index.min.css', 'index.min.js'];

const bundles = {
  // Sayfam: hesap, kişisel alışkanlıklar (Zinciri Kırma), gruplarım, kaydettiklerim. Ortak panel ve davet kodu paneli diğer paketlerde de var (kopya kendini atlar).
  sayfam: {
    sourceRoot: clientSourcePath,
    css: ['shared/bottom-sheet.css', 'shared/group-membership.css', 'features/sayfam/sayfam.css', 'features/sayfam/sayfam-streak.css', 'features/sayfam/sayfam-chain.css'],
    js: ['shared/bottom-sheet.js', 'shared/group-membership.js', 'features/sayfam/sayfam-summary.js', 'features/sayfam/sayfam-streak.js', 'features/sayfam/sayfam-chain-data.js', 'features/sayfam/sayfam-chain-shapes.js', 'features/sayfam/sayfam-chain.js', 'features/sayfam/sayfam-create-group.js', 'features/sayfam/sayfam.js']
  },
  'groups-directory': {
    sourceRoot: clientSourcePath,
    // Davet kodu paneli ortak alttan açılan paneli kullanır (ikisi de Okumalar bundle'ında da var; ikinci kopya kendini atlar).
    css: ['shared/bottom-sheet.css', 'shared/group-membership.css', 'features/sayfam/sayfam.css', 'features/group-directory/group-directory.css'],
    js: ['shared/bottom-sheet.js', 'shared/group-membership.js', 'features/sayfam/sayfam-create-group.js', 'features/group-directory/group-directory.js']
  },
  'access-logs': {
    sourceRoot: clientSourcePath,
    css: ['features/activity-logs/access-logs.css', 'features/activity-logs/log-skeleton.css'],
    js: ['features/activity-logs/log-skeleton.js', 'features/activity-logs/access-logs.js'],
    html: ['access-logs.html']
  },
  'login-logs': {
    sourceRoot: clientSourcePath,
    css: ['features/activity-logs/login-logs.css', 'features/activity-logs/log-skeleton.css'],
    js: ['features/activity-logs/log-skeleton.js', 'features/activity-logs/login-logs.js'],
    html: ['login-logs.html']
  },
  'site-activity-admin': {
    sourceRoot: clientSourcePath,
    css: ['features/site-activity-admin/site-activity-admin.css', 'features/site-activity-admin/admin-overview.css', 'features/activity-logs/log-skeleton.css'],
    js: ['features/activity-logs/log-skeleton.js', 'features/site-activity-admin/admin-overview.js', 'features/site-activity-admin/site-activity-admin.js'],
    html: ['admin.html']
  },
  shell: {
    sourceRoot: clientSourcePath,
    css: [
      'shell/base.css',
      'shared/cookies.css',
      'shared/share-modal.css',
      'shared/page-header.css',
      'shared/app-menu.css',
      'shared/mini-edge-tab.css',
      'shared/location-prompt.css',
      'shared/auth-gate.css',
      'shared/app-update.css',
      'shell/shell.css'
    ],
    // Hesap katmanı (account-store), kişisel verinin hesaba eşitlenmesi (account-sync) ve giriş kapısı (auth-gate) her sekmede gerekir.
    js: ['shared/native-app.js', 'shared/account-store.js', 'shared/account-sync.js', 'shared/auth-gate.js', 'shared/native-notifications.js', 'shared/app-update.js', 'shared/third-party.js', 'shared/cookies.js', 'shared/page-header.js', 'shared/app-menu.js', 'shared/mini-edge-tab.js', 'shared/location-prompt.js'],
    html: ['app-shell.html']
  },
  'group-common': {
    sourceRoot: clientSourcePath,
    css: [
      'features/groups/admin-modal.css'
    ],
    js: [
      'features/groups/league-config.js',
      'features/groups/reading-metrics.js',
      'features/groups/group-bootstrap.js',
      'shared/share-utils.js'
    ]
  },
  'group-ui': {
    sourceRoot: clientSourcePath,
    css: [],
    js: ['features/groups/admin-modal.js']
  },
  okumalar: {
    sourceRoot: clientSourcePath,
    // Sıra önemlidir: temel → ortak yardımcılar → çetele verisi → Bugün → bölüm yönetimi.
    css: [
      'shared/bottom-sheet.css',
      'shared/group-membership.css',
      'features/readings/okumalar-base.css',
      'features/readings/reading-reveal.css',
      'features/readings/okumalar-dialogs.css',
      'features/readings/reading-message-panels.css',
      'features/readings/okumalar-today.css',
      'features/readings/cetele.css',
      'shared/spark-labels.css',
      'features/readings/okumalar-announcements.css',
      'features/readings/okumalar-reminder.css',
      'features/daily-gift/daily-gift.css',
      // Footer yalnızca grup sayfasında gösterilir.
      'shared/footer.css'
    ],
    js: [
      'shared/bottom-sheet.js',
      'shared/group-membership.js',
      'shared/spark-labels.js',
      'features/readings/reading-reveal.js',
      'features/daily-gift/daily-gift.js',
      'features/readings/okumalar-core.js',
      'features/readings/reading-message-panels.js',
      'features/readings/cetele-store.js',
      'features/readings/cetele-settings.js',
      'features/readings/okumalar-celebration.js',
      'features/readings/okumalar-today.js',
      'features/readings/okumalar-announcements.js',
      'features/readings/okumalar-reminder.js',
      'features/readings/okumalar-tab.js'
    ]
  },
  management: {
    sourceRoot: clientSourcePath,
    css: ['features/readings/group-management.css'],
    js: ['features/readings/group-management.js', 'features/readings/hero-theme-settings.js', 'features/readings/okumalar-manage.js']
  },
  statistics: {
    sourceRoot: clientSourcePath,
    // Grup bölümü: Sıralama ve İstatistik; satır temeli okumalar-stats.css içindedir.
    css: [
      'features/readings/analytics/okumalar-stats.css',
      'features/readings/analytics/user-cards.css'
    ],
    js: [
      'features/readings/analytics/okumalar-stats.js',
      'features/readings/analytics/user-cards.js'
    ]
  },
  tesbihat: {
    sourceRoot: path.join(clientSourcePath, 'features', 'tesbihat'),
    css: ['../../shared/bottom-sheet.css', '../../shared/arabic-marks.css', 'tesbihat-base.css', 'tesbihat-home.css', 'tesbihat-daily.css', 'tesbihat-tools.css', 'tesbihat-tool-page.css', '../../shared/prayer-log.css', 'tesbihat-namaz.css', 'tesbihat-zikirmatik.css', 'tesbihat-kible.css', 'tesbihat-imsakiye.css', 'tesbihat-camiler.css', 'tesbihat-dini-gunler.css', 'tesbihat-kazalar.css', 'tesbihat-asri-serifler.css', 'location-picker.css', 'tesbihat-reader.css', 'tesbihat-settings.css', 'tesbihat-widgets.css', 'tesbihat-battery.css', '../../shared/share-studio.css'],
    // Günün Ayeti kartının paylaşım görseli ve penceresi Tefekkür ile ortaktır (shared/quote-card.js, share-studio.js).
    js: [
      '../../shared/quote-card.js',
      '../../shared/share-studio.js',
      '../../shared/bottom-sheet.js',
      // Arapça metnin durak ve hareke işaretleri Kitaplık ile ortaktır (shared/arabic-marks.js).
      '../../shared/arabic-marks.js',
      // 5te5 Namaz kaydı Kitaplık'taki Tesbihat kitabıyla ortaktır (shared/prayer-log.js).
      '../../shared/prayer-log.js',
      'tesbihat-utils.js',
      'tesbihat-store.js',
      'prayer-schedule.js',
      'tesbihat-home.js',
      'tesbihat-daily.js',
      'tesbihat-widgets.js',
      'location-picker.js',
      'tesbihat-reader.js',
      'tesbihat-settings.js',
      'tesbihat-health.js',
      'tesbihat-battery.js',
      'tesbihat-zikirmatik.js',
      'tesbihat-kible-math.js',
      'tesbihat-kible.js',
      'tesbihat-imsakiye.js',
      'tesbihat-camiler.js',
      'tesbihat-dini-gunler-data.js',
      'tesbihat-dini-gunler.js',
      'tesbihat-kazalar-data.js',
      'tesbihat-kazalar.js',
      'tesbihat-namaz.js',
      'tesbihat-asri-serifler.js',
      'tesbihat-tab.js'
    ]
  },
  videos: {
    sourceRoot: path.join(clientSourcePath, 'features', 'videos'),
    css: ['videos-base.css', 'videos-feed.css', 'videos-watch.css', 'videos-shorts.css', 'videos-library.css', 'videos-comments.css', 'videos-search.css'],
    // Sıra önemlidir: çekirdek → depo → oynatıcı → bölümler → sekme yönetimi.
    js: [
      'videos-core.js',
      'videos-store.js',
      'videos-emoji.js',
      'videos-player.js',
      'videos-comments.js',
      'videos-feed.js',
      'videos-watch.js',
      'videos-shorts.js',
      'videos-library.js',
      'videos-search.js',
      'videos-mini.js',
      'videos-pull-minimize.js',
      'videos-pull-refresh.js',
      'videos-tab.js'
    ]
  },
  tefekkur: {
    sourceRoot: path.join(clientSourcePath, 'features', 'tefekkur'),
    css: ['tefekkur-base.css', 'tefekkur-home.css', 'tefekkur-slider.css', 'tefekkur-radio.css', 'tefekkur-ilahi.css', 'tefekkur-kuran.css', 'tefekkur-seri.css', 'tefekkur-podcast.css', '../../shared/book-cover.css', 'tefekkur-risale.css', 'tefekkur-belgesel.css', 'tefekkur-iman.css', '../articles/book-glossary.css', 'tefekkur-pencere.css', 'tefekkur-canli.css', 'tefekkur-anlik.css', 'tefekkur-nur.css', '../../shared/share-studio.css'],
    js: [
      'tefekkur-core.js',
      '../../shared/quote-card.js',
      '../../shared/share-studio.js',
      'tefekkur-share.js',
      'tefekkur-slider-liste.js',
      'tefekkur-slider.js',
      'tefekkur-radio.js',
      'tefekkur-favorites.js',
      'tefekkur-ilahi-queue.js',
      'tefekkur-ilahi-player.js',
      'tefekkur-ilahi-bar.js',
      'tefekkur-ilahi.js',
      'tefekkur-kuran-progress.js',
      'tefekkur-kuran.js',
      'tefekkur-seri-progress.js',
      'tefekkur-seri-rows.js',
      'tefekkur-yayin.js',
      'tefekkur-podcast-player.js',
      'tefekkur-seri.js',
      '../../shared/book-cover.js',
      'tefekkur-risale.js',
      'tefekkur-belgesel.js',
      'tefekkur-iman.js',
      '../articles/book-glossary-data.js',
      '../articles/book-ibare.js',
      '../articles/book-glossary.js',
      'tefekkur-pencere.js',
      'tefekkur-canli.js',
      'tefekkur-anlik.js',
      'tefekkur-nur-progress.js',
      'tefekkur-nur-liste.js',
      'tefekkur-nur.js',
      'tefekkur-tab.js'
    ]
  },
  articles: {
    sourceRoot: clientSourcePath,
    css: [
      'shared/bottom-sheet.css', 'shared/arabic-marks.css', 'shared/book-cover.css', 'shared/prayer-log.css', 'features/articles/articles.css', 'features/articles/books.css', 'features/articles/book-kuran.css',
      'features/articles/book-tools.css', 'features/articles/book-view.css', 'features/articles/book-autoscroll.css', 'features/articles/book-icons.css', 'features/articles/book-drawer.css',
      'features/articles/book-selection.css', 'features/articles/book-collections.css', 'features/articles/book-saved.css', 'features/articles/book-menu.css', 'features/articles/book-shortcut-picker.css', 'features/articles/book-search.css', 'features/articles/book-glossary.css', 'features/articles/book-appearance.css', 'features/articles/book-media.css'
    ],
    js: [
      'shared/bottom-sheet.js', 'shared/arabic-marks.js', 'shared/book-cover.js', 'shared/book-shortcut.js', 'shared/prayer-log.js', 'shared/book-downloads.js', 'features/articles/book-offline.js',
      'features/articles/book-glossary-data.js', 'features/articles/book-ibare.js', 'features/articles/book-glossary.js',
      'features/articles/book-collections.js', 'features/articles/book-drawer.js', 'features/articles/book-selection.js',
      'features/articles/book-reading.js', 'features/articles/book-gestures.js', 'features/articles/book-pinch.js', 'features/articles/book-search-sheet.js',
      'features/articles/book-autoscroll.js', 'features/articles/book-view.js', 'features/articles/book-tools.js',
      'features/articles/book-appearance.js', 'features/articles/book-media.js', 'features/articles/book-risale-paragraphs.js', 'features/articles/book-risale.js',
      'features/articles/book-kuran.js', 'features/articles/book-evrad.js',
      'features/articles/book-saved.js', 'features/articles/book-menu.js', 'features/articles/book-shortcut-picker.js', 'features/articles/book-search.js', 'features/articles/book-search-bar.js', 'features/articles/books.js', 'features/articles/articles.js'
    ]
  }
};

function readRequiredFiles(fileNames, sourceRoot = publicPath) {
  const filePaths = fileNames.map(fileName => path.join(sourceRoot, fileName));
  const missingFiles = filePaths
    .filter(filePath => !fs.existsSync(filePath))
    .map(filePath => path.relative(projectRoot, filePath));

  if (missingFiles.length > 0) {
    throw new Error(`Asset kaynak dosyaları eksik: ${missingFiles.join(', ')}`);
  }

  return filePaths
    .map(filePath => fs.readFileSync(filePath, 'utf8'))
    .join('\n');
}

// `url('/images/x.webp?inline')` → dosyanın kendisi (data URI). Yalnız ilk karede hazır olması gereken küçük resimler için.
function inlineImages(css) {
  return css.replace(/url\('\/(images\/[\w./-]+\.webp)\?inline'\)/g, (_match, filePath) => {
    const data = fs.readFileSync(path.join(publicPath, filePath)).toString('base64');
    return `url("data:image/webp;base64,${data}")`;
  });
}

function contentHash(content) {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
}

function updateHtmlAssetVersion(htmlFileName, assetFileName, version) {
  const htmlPath = path.join(publicPath, htmlFileName);
  if (!fs.existsSync(htmlPath)) return;

  const escapedAssetName = assetFileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const referencePattern = new RegExp(`${escapedAssetName}(?:\\?v=[a-f0-9]+)?`, 'g');
  const currentHtml = fs.readFileSync(htmlPath, 'utf8');
  const nextHtml = currentHtml.replace(referencePattern, `${assetFileName}?v=${version}`);

  if (nextHtml !== currentHtml) {
    fs.writeFileSync(htmlPath, nextHtml);
  }
}

async function buildBundle(bundleName, config, manifest) {
  const cssSource = inlineImages(readRequiredFiles(config.css, config.sourceRoot));
  if (cssSource) {
    const cssResult = new CleanCSS().minify(cssSource);
    if (cssResult.errors.length > 0) {
      throw new Error(`${bundleName} CSS minify hatası: ${cssResult.errors.join(', ')}`);
    }

    const cssFileName = `${bundleName}.min.css`;
    fs.writeFileSync(path.join(publicPath, cssFileName), cssResult.styles);
    const cssVersion = contentHash(cssResult.styles);
    manifest[cssFileName] = `${cssFileName}?v=${cssVersion}`;
    (config.html || []).forEach(htmlFileName => updateHtmlAssetVersion(htmlFileName, cssFileName, cssVersion));
  }

  const jsSource = readRequiredFiles(config.js, config.sourceRoot);
  if (jsSource) {
    const jsResult = await minify(jsSource, {
      compress: {
        pure_funcs: ['console.log', 'console.debug', 'console.info']
      },
      mangle: true
    });
    if (!jsResult.code) {
      throw new Error(`${bundleName} JS minify çıktısı boş`);
    }

    const jsFileName = `${bundleName}.min.js`;
    fs.writeFileSync(path.join(publicPath, jsFileName), jsResult.code);
    const jsVersion = contentHash(jsResult.code);
    manifest[jsFileName] = `${jsFileName}?v=${jsVersion}`;
    (config.html || []).forEach(htmlFileName => updateHtmlAssetVersion(htmlFileName, jsFileName, jsVersion));
  }
}

async function buildAssets() {
  legacyAssetFiles.forEach(fileName => {
    fs.rmSync(path.join(publicPath, fileName), { force: true });
  });
  const manifest = {};
  for (const [bundleName, config] of Object.entries(bundles)) {
    await buildBundle(bundleName, config, manifest);
  }
  fs.writeFileSync(
    path.join(publicPath, 'assets-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );
  console.log('Frontend asset paketleri oluşturuldu.');
}

buildAssets().catch(error => {
  console.error('Asset build hatası:', error);
  process.exitCode = 1;
});
