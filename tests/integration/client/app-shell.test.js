const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const projectRoot = path.resolve(__dirname, '../../..');
const publicDir = path.join(projectRoot, 'public');
const clientDir = path.join(projectRoot, 'src', 'client');

function readPublic(relativePath) {
  return fs.readFileSync(path.join(publicDir, relativePath), 'utf8');
}

function readClient(relativePath) {
  return fs.readFileSync(path.join(clientDir, relativePath), 'utf8');
}

function readServer(relativePath) {
  return fs.readFileSync(path.join(projectRoot, 'src', 'server', relativePath), 'utf8');
}

function readMobile(relativePath) {
  return fs.readFileSync(path.join(projectRoot, 'mobile', relativePath), 'utf8');
}

function collectIds(content) {
  return Array.from(content.matchAll(/\bid=["']([^"']+)["']/g), match => match[1]);
}

function collectCssClasses(content) {
  return new Set(Array.from(
    content.matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/g),
    match => match[1]
  ));
}

function assertUniqueIds(files) {
  const ids = collectIds(files.map(readPublic).join('\n'));
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual([...new Set(duplicates)], [], `Yinelenen DOM id: ${duplicates.join(', ')}`);
}

test('istemci stilleri ortak responsive breakpoint setini kullanır', () => {
  const allowedBreakpoints = new Set([1023, 768, 480]);
  const violations = [];
  fs.readdirSync(clientDir, { recursive: true })
    .filter(fileName => fileName.endsWith('.css'))
    .forEach(fileName => {
      const styles = fs.readFileSync(path.join(clientDir, fileName), 'utf8');
      for (const match of styles.matchAll(/@media[^\n{]*\(\s*max-width\s*:\s*(\d+)px\s*\)/g)) {
        const breakpoint = Number(match[1]);
        if (!allowedBreakpoints.has(breakpoint)) {
          violations.push(`${fileName}: ${breakpoint}px`);
        }
      }
    });
  assert.deepEqual(violations, []);
});

test('shell tek navigasyonu taşır ve grup dizini yalnız görünüm içeriği sağlar', () => {
  const shell = readPublic('app-shell.html');
  const groupsFragment = readPublic('fragments/gruplar.html');
  const shellStyles = readClient('shell/shell.css');
  const indexStyles = readClient('features/group-directory/group-directory.css');
  const allClientStyles = fs.readdirSync(clientDir, { recursive: true })
    .filter(fileName => fileName.endsWith('.css'))
    .map(fileName => fs.readFileSync(path.join(clientDir, fileName), 'utf8'))
    .join('\n');
  const allPublicStyles = fs.readdirSync(publicDir, { recursive: true })
    .filter(fileName => fileName.endsWith('.css'))
    .map(fileName => fs.readFileSync(path.join(publicDir, fileName), 'utf8'))
    .join('\n');
  // Genel açıklama; rota başına açıklama sunucuda yazılır (page.routes.js SHELL_PAGE_META).
  assert.match(shell, /name="description" content="RoTaKip, kitap okuma gruplarının günlük okuma ve alışkanlıklarını birlikte takip ettiği platformdur[^"]*"/);
  assert.doesNotMatch(shell, /Namaz vakitleri ve tesbihat içeriklerine/);
  assert.match(shell, /id="appNavigation"/);
  assert.equal((shell.match(/<a[^>]+data-route=/g) || []).length, 5);
  assert.doesNotMatch(shell, /app-navigation-brand/);
  assert.match(shell, /data-route="sayfam"[\s\S]*?fa-regular fa-user[\s\S]*?<span>Sayfam<\/span>/);
  assert.match(shell, /data-route="library" href="\/kitaplik"[\s\S]*?<span>Kitaplık<\/span>/);
  assert.equal((shell.match(/class="app-navigation-icon"/g) || []).length, 5);
  assert.equal((shell.match(/app-navigation-icon-outline/g) || []).length, 5);
  assert.equal((shell.match(/app-navigation-icon-filled/g) || []).length, 5);
  assert.match(shell, /const selectedRoute = path === '\/sayfam' \|\| path === '\/gruplar' \|\| path\.startsWith\('\/grup\/'\)[\s\S]*?activeLink\.classList\.add\('is-active'\)[\s\S]*?navigation\.dataset\.activeRoute = selectedRoute[\s\S]*?new MutationObserver/);
  assert.match(shell, /data-route="tesbihat" href="\/tesbihat"[\s\S]*?<span>Tesbihat<\/span>/);
  assert.match(shell, /data-route="tefekkur" href="\/tefekkur"[\s\S]*?<span>Tefekkür<\/span>/);
  assert.match(shell, /data-route="tesbihat"[\s\S]*?data-route="tefekkur"[\s\S]*?data-route="videos"[\s\S]*?data-route="library"[\s\S]*?data-route="sayfam"/);
  assert.match(shell, /id="tabContent"/);
  assert.match(shell, /id="footerRoot" hidden/);
  assert.match(shell, /id="globalOverlayRoot"/);
  assert.doesNotMatch(shell, /id="groupCommonRoot"/);
  assert.match(shell, /id="scrollToTopBtn"[^>]*hidden/);
  assert.match(shell, /<body class="app-shell-body initial-tab-loading">/);
  assert.match(shell, /id="tabContent" class="tab-content is-initial-loading"[\s\S]*?id="initialTabLoader"[\s\S]*?route-loader-star[\s\S]*?>Ro<[\s\S]*?>Ta<[\s\S]*?>Kip</);
  assert.doesNotMatch(shell, /id="routeStatus"/);
  assert.doesNotMatch(shell, /initial-group-route-loading/);
  assert.match(groupsFragment, /class="main-container">\s*<!--[^>]*-->\s*<header class="app-page-header">\s*<button type="button" id="groupsBackButton" class="app-page-header-menu"[^>]*aria-label="Geri dön"[\s\S]*?fa-arrow-left[\s\S]*?<h2 class="app-page-header-title">Gruplar<\/h2>\s*<div class="app-page-header-actions">[\s\S]*?<\/header>/);
  assert.doesNotMatch(groupsFragment, /class="main-header"|class="header-(?:content|icon|title|subtitle)"/);
  assert.doesNotMatch(groupsFragment, /<!DOCTYPE|<html(?:\s|>)|<head(?:\s|>)|<body(?:\s|>)|id="appNavigation"|<script(?:\s|>)|class="site-footer"/i);
  assert.doesNotMatch(shell, /document\.documentElement\.classList\.add\('initial-group-route-loading'\)/);
  assert.match(shell, /shell\.min\.css\?v=/);
  assert.doesNotMatch(shell, /groups\.min\.(?:css|js)/);
  assert.doesNotMatch(shell, /class="tracker-table-shell"/);
  assert.doesNotMatch(shell, /class="videos"/);
  assert.doesNotMatch(indexStyles, /body\.index-navigation-body|\.app-navigation\s*\{/);
  assert.doesNotMatch(shellStyles, /:root\s*\{/);
  assert.doesNotMatch(indexStyles, /:root\s*\{/);
  assert.doesNotMatch(shellStyles, /--[a-zA-Z]|var\(--/);
  // Grup dizini kendi değişkenini tanımlamaz; yalnız shell'deki ortak panel ölçülerini (--panel-*) kullanabilir.
  assert.doesNotMatch(indexStyles, /--(?!panel-)[a-zA-Z]|var\(--(?!panel-)/);
  assert.doesNotMatch(indexStyles, /^\s*--panel-[\w-]+\s*:/m);
  assert.doesNotMatch(allClientStyles, /\b(?:\d*\.)?\d+rem\b/);
  assert.doesNotMatch(allPublicStyles, /\b(?:\d*\.)?\d+rem\b/);
  assert.match(shellStyles, /body\.app-shell-body\s*\{[^}]*padding-left:\s*100px/s);
  assert.match(indexStyles, /\.tab-view-groups \.main-container\s*\{[^}]*padding:\s*10px 20px/s);
  assert.match(indexStyles, /\.tab-view-groups \.main-container\s*\{[^}]*background:\s*#fcfdfe/s);
  assert.match(indexStyles, /\.groups-block\s*\{[^}]*border:\s*1px solid #e6ebf2/s);
  assert.match(indexStyles, /\.tab-view-groups,[\s\S]*?\.tab-view-groups \*[\s\S]*?box-sizing:\s*border-box/);
  assert.match(shellStyles, /\.app-navigation-item\.is-active\s*\{[^}]*background:\s*transparent/s);
  assert.match(shellStyles, /@media \(hover:\s*hover\) and \(pointer:\s*fine\)[\s\S]*?\.app-navigation-item\.is-active:hover[\s\S]*?background:\s*rgba\(17, 17, 17, 0\.06\)/);
  assert.doesNotMatch(shellStyles, /\.app-navigation-icon(?:\s|\.[^{])*\{[^}]*transform:/s);
  assert.doesNotMatch(shellStyles, /\.app-navigation-item\.is-active \.app-navigation-icon\s*\{[^}]*transform:/s);
  assert.doesNotMatch(shellStyles, /\.app-navigation-item\.is-active \.app-navigation-icon-outline\s*\{[^}]*transform:/s);
  assert.match(shellStyles, /\.app-navigation-icon i\s*\{[^}]*color:\s*currentColor/s);
  assert.match(shellStyles, /\.app-navigation-icon\s*\{[^}]*width:\s*1em;[^}]*height:\s*1em;[^}]*font-size:\s*32px/s);
  assert.match(shellStyles, /\.app-navigation-icon i\s*\{[^}]*position:\s*absolute;[^}]*opacity:\s*1;[^}]*transition:\s*opacity 160ms ease-out/s);
  assert.match(shellStyles, /\.app-navigation-icon \.app-navigation-icon-filled\s*\{[^}]*opacity:\s*0;/s);
  assert.match(shellStyles, /\.app-navigation:not\(\.icons-visible\) \.app-navigation-icon-outline\s*\{[^}]*opacity:\s*0;/);
  assert.match(shellStyles, /\.app-navigation\.icons-ready \.app-navigation-item\.is-active \.app-navigation-icon-outline\s*\{[^}]*opacity:\s*0[\s\S]*?\.app-navigation\.icons-ready \.app-navigation-item\.is-active \.app-navigation-icon-filled\s*\{[^}]*opacity:\s*1/s);
  assert.match(shellStyles, /\.app-navigation-item\.is-active \.app-navigation-icon-outline\s*\{[^}]*color:\s*#48505f;/);
  assert.match(shellStyles, /\[data-route="tesbihat"\]\.is-active \.app-navigation-icon-filled\s*\{[^}]*color:\s*#1e3a5f;/);
  assert.match(shellStyles, /\[data-route="tefekkur"\]\.is-active \.app-navigation-icon-filled\s*\{[^}]*color:\s*#ff6b33;/);
  assert.match(shellStyles, /\[data-route="videos"\]\.is-active \.app-navigation-icon-filled\s*\{[^}]*color:\s*#dc2626;/);
  assert.match(shellStyles, /\[data-route="library"\]\.is-active \.app-navigation-icon-filled\s*\{[^}]*color:\s*#1a9948;/);
  assert.match(shellStyles, /\[data-route="sayfam"\]\.is-active \.app-navigation-icon-filled\s*\{[^}]*color:\s*#2563eb;/);
  assert.doesNotMatch(shellStyles, /\.app-navigation-item:hover,\s*\n\.app-navigation-item:focus-visible/);
  assert.match(shellStyles, /\.app-navigation-item\s*\{[^}]*-webkit-tap-highlight-color:\s*transparent/s);
  assert.match(shellStyles, /\.app-navigation-item\s*\{[^}]*box-sizing:\s*border-box/s);
  assert.match(shellStyles, /#footerRoot\s*\{[^}]*margin-top:\s*auto/s);
  assert.match(shellStyles, /\.app-shell-container\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*1080px/s);
  assert.match(shellStyles, /\.initial-tab-loader\s*\{[^}]*position:\s*fixed;[^}]*inset:\s*0;[^}]*z-index:\s*8999;[^}]*min-height:\s*100vh;[^}]*background:\s*#fff;/s);
  assert.match(shellStyles, /body\.initial-tab-loading\s*\{[^}]*overflow:\s*hidden/s);
  assert.doesNotMatch(shellStyles, /html\.initial-group-route-loading/);
  assert.match(shellStyles, /\.app-navigation\s*\{[^}]*z-index:\s*9000/s);
  assert.match(shellStyles, /\.app-navigation\s*\{[^}]*z-index:\s*9000[\s\S]*?\.initial-tab-loader\s*\{[^}]*z-index:\s*8999/s);
  assert.match(shellStyles, /\.tab-view\.visible\s*\{[^}]*tab-view-enter/s);
  assert.match(shellStyles, /@media \(max-width:\s*1023px\)[\s\S]*?body\.app-shell-body\s*\{[^}]*padding-bottom:\s*calc\(80px \+ env\(safe-area-inset-bottom, 0px\)\)/s);
  assert.match(shellStyles, /@media \(max-width:\s*1023px\)[\s\S]*?\.app-navigation\s*\{[^}]*inset:\s*auto 0 -1px 0;[^}]*height:\s*calc\(81px \+ env\(safe-area-inset-bottom, 0px\)\);[^}]*padding:\s*0 0 env\(safe-area-inset-bottom, 0px\);[^}]*background:\s*#fff;[^}]*border-top:\s*0;[^}]*backdrop-filter:\s*none;/s);
  assert.match(shellStyles, /@media \(max-width:\s*1023px\)[\s\S]*?\.app-navigation-items\s*\{[^}]*gap:\s*0;[^}]*overflow:\s*hidden;/s);
  assert.match(shellStyles, /@media \(max-width:\s*1023px\)[\s\S]*?\.app-navigation-item\s*\{[^}]*min-height:\s*80px;[^}]*flex:\s*1 1 20%;[^}]*font-size:\s*15px;/s);
  assert.match(shellStyles, /@media \(max-width:\s*1023px\)[\s\S]*?\.app-navigation-icon\s*\{[^}]*font-size:\s*36px;/s);
  assert.match(shellStyles, /\.app-navigation-item\.is-tap-feedback::before\s*\{[^}]*app-navigation-tap-fade 560ms ease-in-out both/s);
  assert.match(shellStyles, /\.app-navigation-item::before\s*\{[^}]*inset:\s*0 -10px;[^}]*border-radius:\s*16px \/ 50%;[^}]*background:\s*#c4c4c4/s);
  assert.match(shellStyles, /@media \(max-width:\s*768px\)[\s\S]*?\.app-navigation-item::before\s*\{[^}]*inset:\s*0 -8px;[^}]*border-radius:\s*12px \/ 50%;/s);
  assert.match(shellStyles, /\.app-navigation-item:first-child\s*\{[^}]*border-radius:\s*0 20px 20px 0 \/ 0 44px 44px 0/s);
  assert.match(shellStyles, /\.app-navigation-item:last-child\s*\{[^}]*border-radius:\s*20px 0 0 20px \/ 44px 0 0 44px/s);
  assert.match(shellStyles, /\.app-navigation-icon\s*\{[^}]*display:\s*flex;[^}]*width:\s*1em;[^}]*height:\s*1em;[^}]*line-height:\s*1/s);
  assert.match(shellStyles, /@keyframes app-navigation-tap-fade[\s\S]*?0%[^}]*opacity:\s*0[\s\S]*?42%[^}]*opacity:\s*1[\s\S]*?100%[^}]*opacity:\s*0/s);
  assert.doesNotMatch(shellStyles, /@keyframes app-navigation-tap-fade[\s\S]*?opacity:\s*0\.35/s);
  assert.doesNotMatch(shellStyles, /@keyframes app-navigation-tap-fade[\s\S]*?background-color:/s);
  assert.doesNotMatch(shellStyles, /\.app-navigation-item::before\s*\{[^}]*gradient/s);
  assert.doesNotMatch(shellStyles, /app-navigation-tap[^}]*clip-path|@keyframes app-navigation-tap[^}]*clip-path/s);
  assert.doesNotMatch(shellStyles, /\.app-navigation-item\.is-active\s*\{[^}]*transform:/s);
  assert.match(shellStyles, /body\.app-shell-body \.cookie-consent-banner\s*\{[^}]*right:\s*auto;[^}]*bottom:\s*calc\(80px \+ env\(safe-area-inset-bottom, 0px\) \+ 18px\);[^}]*left:\s*18px;[^}]*margin-inline:\s*0;/s);
});

test('Okuma mesaj paneli stilleri kendi bileşen dosyasında kalır', () => {
  const shellStyles = readClient('shell/shell.css');
  const panelStyles = readClient('features/readings/reading-message-panels.css');

  assert.doesNotMatch(shellStyles, /\.reading-message-panels\b/);
  assert.match(panelStyles, /\.reading-message-panels-content\s*\{[^}]*padding:\s*0 20px 20px;[^}]*box-sizing:\s*border-box;/s);
  assert.match(panelStyles, /\.reading-message-panels:not\(:has\(> \.reading-message-panels-content > \*\)\)\s*\{[^}]*display:\s*none;/s);
});

test('ilk dört sekme ve ortak alanlar mobilde taşmadan kompakt düzene geçer', () => {
  const base = readClient('shell/base.css');
  const shell = readClient('shell/shell.css');
  const tefekkurHome = readClient('features/tefekkur/tefekkur-home.css');
  const tefekkurSlider = readClient('features/tefekkur/tefekkur-slider.css');
  const videosBase = readClient('features/videos/videos-base.css');
  const videosFeed = readClient('features/videos/videos-feed.css');
  const articles = readClient('features/articles/articles.css');
  const footer = readClient('shared/footer.css');
  const footerHtml = readPublic('fragments/footer.html');
  const cookies = readClient('shared/cookies.css');

  assert.match(base, /@media \(max-width:\s*768px\)[\s\S]*?body\.app-shell-body > \.app-shell-container[\s\S]*?box-sizing:\s*border-box;[\s\S]*?overflow-x:\s*clip;/);
  assert.match(shell, /@media \(max-width:\s*768px\)[\s\S]*?min-height:\s*58px;[\s\S]*?font-size:\s*11px;[\s\S]*?font-size:\s*clamp\(20px, 5\.8vw, 24px\)/);
  assert.match(shell, /@media \(max-width:\s*768px\)[\s\S]*?\.app-navigation\s*\{[^}]*height:\s*calc\(59px \+ env\(safe-area-inset-bottom, 0px\)\)/);
  assert.match(tefekkurHome, /@media \(max-width:\s*768px\)[\s\S]*?\.tefekkur-section-row\s*\{[^}]*min-height:\s*68px;/);
  assert.match(tefekkurSlider, /@media \(max-width:\s*768px\)[\s\S]*?\.tefekkur-slider-action\s*\{[^}]*min-height:\s*56px;/);
  assert.match(videosBase, /@media \(max-width:\s*768px\)[\s\S]*?\.videos-sections\s*\{[^}]*padding:\s*0 14px;/);
  assert.match(videosFeed, /@media \(max-width:\s*768px\)[\s\S]*?\.videos-feed\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(articles, /\.articles-category-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/s);
  assert.match(articles, /\.articles-container\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(footer, /\.footer-container\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0, 1\.15fr\) minmax\(0, 0\.85fr\);[^}]*"social app"[^}]*"corporate corporate";/s);
  assert.match(footer, /\.footer-section\.kurumsal h4\s*\{[^}]*display:\s*none;[\s\S]*?\.footer-section\.kurumsal ul\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*nowrap;[\s\S]*?\.footer-section\.kurumsal ul li \+ li::before\s*\{[^}]*content:\s*"•";/);
  assert.match(footer, /@media \(max-width:\s*768px\)[\s\S]*?\.footer-container\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[\s\S]*?\.footer-section\s*\{[^}]*min-width:\s*0;/);
  assert.match(footer, /@media \(max-width:\s*768px\)[\s\S]*?\.footer-section\.social-media\s*\{[^}]*order:\s*1;[\s\S]*?\.footer-section\.app-download\s*\{[^}]*order:\s*2;/);
  assert.match(footer, /\.footer-section\.app-download\s*\{[^}]*--app-download-content-width:\s*320px;[^}]*grid-area:\s*app;/);
  assert.match(footer, /\.social-link\s*\{[^}]*grid-template-columns:\s*44px minmax\(0, 1fr\) auto;[\s\S]*?\.social-link-action\s*\{[^}]*padding:\s*12px 22px;[\s\S]*?\.footer-section\.app-download \.social-contact-link\s*\{[^}]*width:\s*min\(100%, var\(--app-download-content-width\)\);[^}]*min-height:\s*42px;/);
  assert.match(footer, /\.footer-section\.app-download \.app-download-row\s*\{[^}]*width:\s*min\(100%, var\(--app-download-content-width\)\);[^}]*align-items:\s*center;[^}]*height:\s*84px;[^}]*margin:\s*5px auto 0;[\s\S]*?\.footer-section\.app-download \.app-icon-container\s*\{[^}]*height:\s*100%;[^}]*aspect-ratio:\s*1;[\s\S]*?\.footer-section\.app-download \.app-icon\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;/);
  assert.match(footer, /\.footer-section\.app-download \.app-buttons\s*\{[^}]*min-width:\s*0;[^}]*flex:\s*1 1 auto;[\s\S]*?\.footer-section\.app-download \.app-btn\s*\{[^}]*width:\s*100%;[^}]*box-sizing:\s*border-box;/);
  assert.doesNotMatch(footer, /\.footer-section\.social-media \.social-link:hover\s*\{[^}]*transform:/);
  assert.match(footer, /\.social-link-instagram \.social-link-action:hover\s*\{[^}]*background:\s*#007dcc;[^}]*transform:\s*translateY\(-1px\);[\s\S]*?\.social-link-youtube \.social-link-action:hover\s*\{[^}]*background:\s*#d90000;[^}]*transform:\s*translateY\(-1px\);[\s\S]*?\.social-link-spotify \.social-link-action:hover\s*\{[^}]*background:\s*#169c46;[^}]*transform:\s*translateY\(-1px\);/);
  assert.match(footer, /\.footer-section\.app-download \.app-btn:hover\s*\{[^}]*background:\s*#1f56ad;[^}]*transform:\s*translateY\(-1px\);/);
  assert.doesNotMatch(footer, /\.footer-section\.app-download \.app-icon-container:hover/);
  assert.doesNotMatch(footer, /\.footer-section\.app-download \.app-icon-container\s*\{[^}]*display:\s*none;/);
  assert.equal((footerHtml.match(/<h4>/g) || []).length, 3);
  assert.match(footerHtml, /class="social-contact-link" href="mailto:alikacardev@gmail\.com"[\s\S]*?İletişime Geç/);
  assert.match(footerHtml, /social-link-youtube[\s\S]*?social-brand-icon[\s\S]*?fab fa-youtube/);
  assert.match(footer, /\.social-link-youtube \.social-brand-icon\s*\{[^}]*color:\s*#ff0000;[^}]*background:\s*transparent;/);
  assert.match(footer, /\.social-link-instagram \.social-brand-icon i\s*\{[^}]*font-size:\s*32px;/);
  assert.match(footer, /\.social-link-spotify \.social-brand-icon\s*\{[^}]*color:\s*#1DB954;[^}]*background:\s*transparent;/);
  assert.match(footer, /\.footer-section\.app-download \.social-contact-link\s*\{[^}]*color:\s*#fff;[^}]*background:\s*#0095f6;[\s\S]*?\.footer-section\.app-download \.social-contact-link i\s*\{[^}]*display:\s*inline-flex;[^}]*align-items:\s*center;[^}]*color:\s*#fff;/);
  assert.doesNotMatch(footer, /@media \(min-width:\s*769px\)/);
  assert.doesNotMatch(footerHtml, /wa\.me|>Bize Ulaşın</);
  assert.match(cookies, /@media \(max-width:\s*768px\)[\s\S]*?\.cookie-consent-banner\s*\{[^}]*max-height:\s*calc\(100dvh - 96px - env\(safe-area-inset-bottom, 0px\)\);[^}]*overflow-y:\s*auto;/);
  assert.match(cookies, /@media \(max-width:\s*768px\)[\s\S]*?\.cookie-button\s*\{[^}]*min-height:\s*36px;[^}]*flex:\s*1 1 0;[^}]*font-size:\s*14px;/);
  assert.match(shell, /@media \(max-width:\s*768px\)[\s\S]*?\.route-loader-star\s*\{[^}]*font-size:\s*30px;[\s\S]*?\.route-loader-line\s*\{[^}]*width:\s*27px;[\s\S]*?\.route-loader-line span\s*\{[^}]*font-size:\s*16px;/);
});

test('uygulama kabuğundaki yukarı çık butonunu yalnız shell stillendirir', () => {
  const shellStyles = readClient('shell/shell.css');
  const groupCommonStyles = readClient('features/groups/admin-modal.css');
  const groupBootstrap = readClient('features/groups/group-bootstrap.js');
  const scrollManager = readPublic('app/scroll-manager.js');
  const router = readPublic('app/shell-router.js');

  assert.match(shellStyles, /\.scroll-to-top-btn\s*\{/);
  assert.doesNotMatch(groupCommonStyles, /\.scroll-to-top-btn\b/);
  assert.doesNotMatch(groupBootstrap, /scrollToTopBtn/);
  assert.match(scrollManager, /setScrollToTopEnabled\(isEnabled\)[\s\S]*?routeEnabled = Boolean\(isEnabled\)/);
  assert.match(scrollManager, /enabled = routeEnabled \|\| extraEnabled/);
  assert.match(scrollManager, /shouldShow = enabled && \(extraShow \|\| window\.scrollY > 700 \|\| atBottom\)/);
  assert.match(scrollManager, /button\.hidden = !enabled/);
  // Rota dışı bölümler (Tefekkür > İlahi) düğmeyi bu olayla açar; rota değişimi bunu sıfırlamaz.
  assert.match(scrollManager, /rotakip:scroll-to-top-visibility/);
  assert.match(router, /setScrollToTopEnabled\(route\.requiresGroup\)/);
});

test('Sayfam sekmesi açık bırakılan gruba döner; gruptayken /sayfam açar; son grup arka planda hazırlanır', () => {
  const navigation = readPublic('app/navigation.js');
  const router = readPublic('app/shell-router.js');

  assert.match(navigation, /localStorage\.setItem\(key, value\)/);
  assert.match(navigation, /localStorage\.getItem\(key\)/);
  assert.doesNotMatch(navigation, /sessionStorage/);
  assert.match(navigation, /LAST_READING_PATH_KEY = 'rotakip:last-okumalar-path'/);
  assert.doesNotMatch(navigation, /export function (?:rememberGroup|getRememberedGroup)/);
  assert.doesNotMatch(navigation, /last-group-id|LEGACY_LAST_GROUP_KEY|legacyGroupId/);
  assert.match(navigation, /getRememberedReadingPath\(\)[\s\S]*?LAST_READING_PATH_KEY[\s\S]*?\|\| '\/gruplar'/);
  assert.doesNotMatch(navigation, /const okumalarPath/);
  assert.match(readPublic('app-shell.html'), /data-route="sayfam" href="\/sayfam"/);
  assert.match(router, /getRememberedReadingPath\(\)/);
  assert.match(navigation, /returnsToSayfam = link\.dataset\.route === 'sayfam' && nav\.dataset\.activeRoute !== 'sayfam';\s*const url = new URL\(returnsToSayfam \? sayfamTabPath\(\) : link\.href/);
  assert.match(router, /if \(route\.name === 'sayfam' \|\| route\.name === 'groups'\) rememberSayfamTabPath\(route\.path\);/);
  assert.match(router, /rememberReadingPath\(canonicalPath\(route\)\);\s*rememberSayfamTabPath\(canonicalPath\(route\)\);/);
  assert.match(router, /event\.detail\?\.switched && event\.detail\.previousId\) rememberSayfamTabPath\('\/sayfam'\)/);
  assert.match(navigation, /function initializeNavigationIcons\(nav[\s\S]*?app-navigation-icon-outline[\s\S]*?app-navigation-icon-filled[\s\S]*?document\.fonts\.load\('400 1em "Font Awesome 7 Free"'\)[\s\S]*?document\.fonts\.load\('900 1em "Font Awesome 7 Free"'\)[\s\S]*?icons-ready/);
  assert.match(navigation, /const outlineRevealed = Promise\.race\([\s\S]*?ICON_FONT_TIMEOUT_MS[\s\S]*?revealOutlineIcons\(nav\)[\s\S]*?Promise\.all\(\[\s*outlineRevealed,/);
  assert.match(router, /initializeNavigationIcons\(\);[\s\S]*?warmGroupRoute\(route\);\s*await Promise\.all/);
  assert.match(navigation, /function setNavigationSelection\(nav, selectedRoute\)[\s\S]*?nav\.dataset\.activeRoute === selectedRoute\) return;[\s\S]*?classList\.toggle\('is-active', active\)[\s\S]*?nav\.dataset\.activeRoute = selectedRoute/);
  assert.doesNotMatch(navigation.match(/function setNavigationSelection\(nav, selectedRoute\)[\s\S]*?\n}/)?.[0] || '', /fa-solid|fa-regular/);
  assert.match(navigation, /setNavigationSelection\(nav, route\.navigationName \|\| route\.name\)/);
  assert.match(navigation, /setNavigationSelection\(nav, link\.dataset\.route\);\s*onNavigate\(url\);/);
  assert.doesNotMatch(navigation, /group-legacy-viewport|leavesLegacyGroupViewport|pendingNavigationTimer/);
  assert.match(router, /schedulePrefetch[\s\S]*?resolveRoute\(getRememberedReadingPath\(\)\)/);
  assert.doesNotMatch(navigation, /updateNavigationSelection|deferSelectionUntilViewportPaint/);
  assert.doesNotMatch(navigation, /originClass|targetIndex|activeIndex|activeLink|is-tap-feedback-from-(?:left|right)/);
  assert.match(navigation, /classList\.add\('is-tap-feedback'\)/);
  assert.match(navigation, /tapFeedbackTimer = window\.setTimeout\(\(\) => link\.classList\.remove\('is-tap-feedback'\), 600\)/);
  assert.match(router, /route\.name === 'groups'\) rememberReadingPath\(canonicalPath\(route\)\)/);
  assert.doesNotMatch(router, /deferSelectionUntilViewportPaint|leavesLegacyGroupViewport/);
  assert.match(router, /if \(!groupContext\.canRead\)[\s\S]*?return;[\s\S]*?rememberReadingPath\(canonicalPath\(route\)\)/);
});

test('asset manifesti shell ve sekme paketlerini ayrı tutar', () => {
  const manifest = JSON.parse(readPublic('assets-manifest.json'));
  const buildAssets = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');
  [
    'shell.min.css', 'shell.min.js',
    'groups-directory.min.css', 'groups-directory.min.js',
    'access-logs.min.css', 'access-logs.min.js',
    'login-logs.min.css', 'login-logs.min.js',
    'site-activity-admin.min.css', 'site-activity-admin.min.js',
    'group-common.min.css', 'group-common.min.js',
    'group-ui.min.js',
    'okumalar.min.css', 'okumalar.min.js',
    'management.min.css', 'management.min.js',
    'statistics.min.css', 'statistics.min.js',
    'videos.min.css', 'videos.min.js',
    'tefekkur.min.css', 'tefekkur.min.js',
    'articles.min.css', 'articles.min.js'
  ].forEach(fileName => {
    assert.match(manifest[fileName], new RegExp(`^${fileName.replaceAll('.', '\\.')}\\?v=[a-f0-9]{12}$`));
  });
  assert.equal(manifest['index.min.css'], undefined);
  assert.equal(manifest['index.min.js'], undefined);
  assert.match(buildAssets, /legacyAssetFiles = \['index\.min\.css', 'index\.min\.js'\][\s\S]*?fs\.rmSync\(path\.join\(publicPath, fileName\), \{ force: true \}\)/);
  const groupCommonStart = buildAssets.indexOf("'group-common': {");
  const groupUiStart = buildAssets.indexOf("'group-ui': {");
  const okumalarStart = buildAssets.indexOf('  okumalar: {');
  const managementStart = buildAssets.indexOf('  management: {');
  const statisticsStart = buildAssets.indexOf('  statistics: {');
  const groupCommonBundle = buildAssets.slice(groupCommonStart, groupUiStart);
  const groupUiBundle = buildAssets.slice(groupUiStart, okumalarStart);
  const okumalarBundle = buildAssets.slice(okumalarStart, managementStart);
  const managementBundle = buildAssets.slice(managementStart, statisticsStart);
  assert.ok(groupCommonStart >= 0 && groupUiStart > groupCommonStart && okumalarStart > groupUiStart && managementStart > okumalarStart && statisticsStart > managementStart);
  assert.doesNotMatch(groupCommonBundle, /reading-journey|daily-gift|okumalar-/);
  assert.doesNotMatch(groupCommonBundle, /admin-modal\.js/);
  assert.match(groupCommonBundle, /'features\/groups\/league-config\.js',\s*'features\/groups\/reading-metrics\.js',\s*'features\/groups\/group-bootstrap\.js'/);
  assert.match(groupUiBundle, /admin-modal\.js/);
  assert.doesNotMatch(okumalarBundle, /reading-journey|league-info\.css/);
  assert.match(okumalarBundle, /'shared\/bottom-sheet\.css',\s*'shared\/group-membership\.css',\s*'features\/readings\/okumalar-base\.css'/);
  // Haftalık tablo kaldırıldı; ortak pencereler okumalar-dialogs.css'tedir.
  assert.doesNotMatch(okumalarBundle, /tracker-table|reading-edit-mode|weekly-table-image|cetele-card|cetele-summary|cetele-insights/);
  assert.match(okumalarBundle, /'features\/readings\/okumalar-dialogs\.css'/);
  assert.match(okumalarBundle, /okumalar-today\.css/);
  assert.match(okumalarBundle, /daily-gift\.css/);
  assert.match(okumalarBundle, /daily-gift\.js/);
  // Bölüm yöneticisi en sonda yüklenir; Ben ve kutlama ondan önce hazırdır.
  assert.match(okumalarBundle, /'shared\/bottom-sheet\.js'[\s\S]*?'features\/readings\/okumalar-core\.js'[\s\S]*?'features\/readings\/cetele-store\.js'[\s\S]*?'features\/readings\/okumalar-celebration\.js',\s*'features\/readings\/okumalar-today\.js',\s*'features\/readings\/okumalar-announcements\.js',\s*'features\/readings\/okumalar-reminder\.js',\s*'features\/readings\/okumalar-tab\.js'\s*\]/);
  assert.doesNotMatch(okumalarBundle, /group-management\.js/);
  assert.doesNotMatch(okumalarBundle, /group-management\.css/);
  assert.match(managementBundle, /group-management\.js/);
  assert.match(managementBundle, /group-management\.css/);
});

test('Okumalar haftalık ve analiz bileşenlerini birleştirir, Tesbihat namaz vakitleri ve okuyucu gösterir', () => {
  const groupHeaderFragment = readPublic('fragments/group-header.html');
  const okumalarFragment = readPublic('fragments/okumalar.html');
  const tesbihat = readPublic('fragments/tesbihat.html');
  const commonOverlays = readPublic('fragments/common-overlays.html');
  const adminModalStyles = readClient('features/groups/admin-modal.css');
  const adminModal = readClient('features/groups/admin-modal.js');
  const routes = readPublic('app/route-config.js');
  const router = readPublic('app/shell-router.js');

  assert.match(groupHeaderFragment, /id="secretAdminLogin"/);
  assert.doesNotMatch(groupHeaderFragment, /id="profileButton"/);
  assert.doesNotMatch(commonOverlays, /id="groupsAuthJoinGroupLink"/);
  assert.match(okumalarFragment, /id="okumalarGuestCta"[^>]*hidden[\s\S]*?id="okumalarGuestJoin">Gruba katıl[\s\S]*?RoTaKipInviteCode\?\.open\(\)[\s\S]*?Davet linkim var[\s\S]*?class="ok-card ok-ranking-card"/);
  // Grup sayfasındaki eski giriş/katılma/profil/davet pencereleri kalktı: kimlik hesaptadır (giriş kapısı, Sayfam).
  assert.doesNotMatch(commonOverlays, /groupsAuthLoginModal|groupsAuthJoinModal|groupsAuthForgotModal|welcomeInviteModal|profileModal|profileSettingsModal|privateGroupLogoutModal|userAvatarModal/);
  assert.doesNotMatch(adminModalStyles, /groups-auth-(login|join|forgot)|welcome-invite|private-group-logout/);
  assert.match(adminModal, /window\.openGroupJoin = function[\s\S]*?RoTaKipAuthGate\?\.open\(\)[\s\S]*?RoTaKipGroupMembership\?\.openJoin\(currentGroup\(\)\)/);
  assert.match(adminModal, /window\.showAdminInfoPanel = function[\s\S]*?navigate\('\/sayfam'\)/);
  assert.doesNotMatch(adminModal, /fetch\(|admin-login|update-user-via-invite|join-group-request/);
  assert.match(groupHeaderFragment, /<button type="button" onclick="window\.navigateRoTaKip\(window\.RoTaKipGroupBackPath\?\.\(\) \|\| '\/sayfam'\)" class="showGroups[ "]/);
  assert.doesNotMatch(groupHeaderFragment, /window\.location\.href='\/gruplar'/);
  assert.doesNotMatch(okumalarFragment, /id="secretAdminLogin"|id="profileButton"/);
  assert.doesNotMatch(commonOverlays, /class="league-info-bar"|id="authenticatedUserAreas"|id="dailyGiftModal"|id="dailyTasksModal"/);

  // Haftalık tablo ve düzenleme çubuğu yoktur; günlük kayıt Ben bölümündeki giriş kartından yapılır.
  assert.doesNotMatch(okumalarFragment, /tracker-table|readingEditModeBar|weekly-statistics-section|week-navigation|timelineScrollHint/);
  assert.match(okumalarFragment, /class="reading-message-panels"/);
  assert.match(okumalarFragment, /class="main-area ok-manage"/);
  assert.doesNotMatch(okumalarFragment, /settings-section|onesignal-customlink-container/);
  assert.doesNotMatch(okumalarFragment, /Günün Vecizeleri|home-tefekkur-window|quote-section-image/);
  assert.match(routes, /fragment:\s*\['\/fragments\/group-header\.html', '\/fragments\/okumalar\.html'\]/);

  // Bölüm sekmeleri ve sırası; Yönetim sekmesi varsayılan olarak gizlidir (yalnız yönetici).
  const sectionTabs = Array.from(okumalarFragment.matchAll(/class="okumalar-section-tab[^"]*" role="tab" id="[^"]+" data-bolum="([a-z]+)"/g), match => match[1]);
  assert.deepEqual(sectionTabs, ['ben', 'grup', 'yonetim']);
  assert.match(okumalarFragment, /id="okumalarTabYonetim"[^>]*hidden/);
  // Davet yalnız yöneticiler içindir: düğme yalnız yöneticiye görünür, panel üyede açılmaz.
  const okumalarTabSource = readClient('features/readings/okumalar-tab.js');
  assert.match(okumalarTabSource, /inviteButton\.hidden = !isAdmin\(\)/);
  assert.match(okumalarTabSource, /function openInviteSheet\(\) \{\s*if \(!isAdmin\(\)\) return;/);
  const sectionPanels = Array.from(okumalarFragment.matchAll(/class="okumalar-bolum" id="[^"]+" data-okumalar-bolum="([a-z]+)"[^>]*>/g), match => match[0]);
  assert.deepEqual(sectionPanels.map(panel => panel.match(/data-okumalar-bolum="([a-z]+)"/)[1]), sectionTabs);
  assert.doesNotMatch(sectionPanels[0], /hidden/);
  sectionPanels.slice(1).forEach(panel => assert.match(panel, /hidden>$/));
  // Ben kartları: günlük kayıt, Özetim ve altında kişi grafikleri (grup mesajları ve grubun bugünü Grup sekmesindedir).
  // Misafir için ayrı "giriş yap" kartı yoktur; giriş düğmesi kapaktadır.
  assert.match(okumalarFragment, /data-okumalar-bolum="ben"[\s\S]*?class="ok-today-col ok-today-main"[\s\S]*?id="okumalarEntry"[^>]*hidden[\s\S]*?class="ok-today-col ok-today-side"[\s\S]*?id="okumalarMine"[\s\S]*?id="okumalarMyStats" hidden>[\s\S]*?id="okumalarStatsPersonal"[\s\S]*?data-okumalar-bolum="grup"/);
  const todaySection = okumalarFragment.slice(okumalarFragment.indexOf('data-okumalar-bolum="ben"'), okumalarFragment.indexOf('data-okumalar-bolum="grup"'));
  assert.doesNotMatch(todaySection, /okumalarMessages|reading-message-panels/);
  assert.doesNotMatch(okumalarFragment, /okumalarGroupToday|ok-group-today/);
  assert.doesNotMatch(okumalarFragment, /okumalarCheckin|ok-checkin|okumalarTasks|okumalarProgress|okumalarLeague/);
  assert.doesNotMatch(okumalarFragment, /league-info-section|league-info-bar|authenticatedUserAreas|dailyGiftModal|dailyTasksModal|dailyGiftButton/);

  // Grup: önce Sıralama (Bugün/Bu ay/Geçmiş aylar/Toplam/Seri/En uzun seri), sonra Grup mesajları, en altta grup istatistiği (Grup/Kişi anahtarı yoktur).
  assert.match(okumalarFragment, /data-okumalar-bolum="grup"[\s\S]*?id="okumalarRanking" hidden>[\s\S]*?data-rank-mode="today"[\s\S]*?data-rank-mode="month"[\s\S]*?data-rank-mode="past"[\s\S]*?data-rank-mode="total"[\s\S]*?id="okumalarRankingMonth"[\s\S]*?id="okumalarRankingList"[\s\S]*?<details class="ok-card ok-messages" id="okumalarMessages" hidden>[\s\S]*?class="reading-message-panels"[\s\S]*?id="okumalarStats" hidden>[\s\S]*?id="okumalarStatsGroup"/);
  assert.doesNotMatch(okumalarFragment, /data-stats-scope|ok-stats-scope/);
  assert.doesNotMatch(okumalarFragment, /user-cards-section|monthly-calendar-section|stats-section|longest-series-section|readingStatsChart|leaderboard-sort-bar/);
  assert.doesNotMatch(okumalarFragment, /id="readingMessagesPlaceholder"|reading-message-placeholder|message-placeholder-/);
  assert.doesNotMatch(okumalarFragment, /Placeholder|placeholder-|reading-chart-placeholder|tracker-table-placeholder/);
  assert.doesNotMatch(okumalarFragment, /user-cards-message-panels/);
  const orderedSections = ['okumalarEntry', 'okumalarMyStats', 'okumalarRanking', 'okumalarMessages', 'okumalarStats', 'okumalarTrackingSettings', 'userManagementLists']
    .map(id => okumalarFragment.indexOf(`id="${id}"`));
  assert.ok(orderedSections.every((position, index) => position >= 0 && (index === 0 || position > orderedSections[index - 1])));
  assert.doesNotMatch(tesbihat, /ok-entry|ok-ranking|main-area|ok-stats-view/);
  assert.doesNotMatch(tesbihat, /section-heading|tesbihatHeroNextLabel|tesbihatHeroSky/);
  // Eski hero'daki takvim simgesi kalktı; İmsakiye aracının takvim simgesi Araçlar panelindedir.
  assert.doesNotMatch(tesbihat.slice(0, tesbihat.indexOf('class="tesbihat-tools"')), /fa-calendar/);
  assert.doesNotMatch(readClient('features/tesbihat/tesbihat-home.css'), /\.tesbihat-hero-dates\s*\{[^}]*border-top/s);
  const tesbihatViews = Array.from(tesbihat.matchAll(/class="tesbihat-view" data-view="([a-z]+)"/g), match => match[1]);
  assert.deepEqual(tesbihatViews, ['home', 'location', 'settings', 'health', 'reader']);
  assert.match(tesbihat, /data-view="home"[\s\S]*?class="app-page-header"[\s\S]*?<h2 class="app-page-header-title">Tesbihat<\/h2>[\s\S]*?id="tesbihatNamazButton"[\s\S]*?<\/header>\s*<div class="tesbihat-quick-actions">[\s\S]*?data-open-location[\s\S]*?data-current-location[\s\S]*?id="tesbihatNotificationButton"[\s\S]*?fa-bell[\s\S]*?id="tesbihatHero"[\s\S]*?id="tesbihatHeroCurrent"[\s\S]*?fa-location-dot[\s\S]*?id="tesbihatCurrentLocation"[\s\S]*?id="tesbihatCountdownLabel"[\s\S]*?id="tesbihatCountdownMain"[\s\S]*?id="tesbihatHijriDate"[\s\S]*?id="tesbihatTimes"/);
  assert.doesNotMatch(tesbihat, /tesbihat-list-heading/);
  const tesbihatHome = readClient('features/tesbihat/tesbihat-home.js');
  assert.match(tesbihatHome, /id = 'tesbihatNotificationPanel'[\s\S]*?onesignal-customlink-container[\s\S]*?document\.body\.appendChild\(notificationPanel\)/);
  assert.match(tesbihatHome, /window\.scheduleOneSignalLoad/);
  // Zil simgesi değişmez; bildirim durumu yalnız erişilebilir adına yansır.
  assert.match(tesbihatHome, /enabled \? 'Bildirimler \(açık\)' : 'Bildirimler \(kapalı\)'/);
  assert.match(tesbihatHome, /window\.addEventListener\('rotakip:push-state'/);
  assert.match(readPublic('push/onesignal-init.js'), /new CustomEvent\('rotakip:push-state', \{ detail: \{ enabled \} \}\)/);
  assert.doesNotMatch(readClient('features/tesbihat/tesbihat-home.css'), /tesbihat-list-heading::after|tesbihat-list-heading > i/);
  // Konum yalnız ana ekrandan değiştirilir: kartın üstündeki düğme ve karttaki ad.
  assert.match(tesbihat, /<button type="button" class="tesbihat-hero-location" data-open-location/);
  assert.doesNotMatch(tesbihat, /tesbihat-change-location/);
  assert.match(tesbihatHome, /closest\('\[data-open-location\]'\)\) ns\.navigate\(\{ view: 'location' \}\);/);
  assert.doesNotMatch(tesbihatHome, /notificationButton\.hidden = true/);
  assert.match(tesbihatHome, /countdownLabel\.textContent = 'Vaktin çıkmasına'/);
  // Bildirimler sayfasında yalnız bildirim bölümleri vardır. Ana ekran araçları Günün Ayeti kartının altında kapalı başlar.
  assert.doesNotMatch(readClient('features/tesbihat/tesbihat-settings.js'), /Ana ekran araçları|Kitap kısayolları|data-action="pin"/);
  assert.match(tesbihat, /id="tesbihatDaily"[\s\S]*?<\/section>\s*<!--[^>]*-->\s*<section id="tesbihatWidgets"[^>]*hidden><\/section>\s*<\/section>/);
  assert.match(readClient('features/tesbihat/tesbihat-widgets.js'), /data-action="panel" aria-expanded="false"[\s\S]*?Ana ekran araçları[\s\S]*?if \(!pin \|\| !root\.hidden\) return;/);
  // Günün makalesi: ana ekran kısayolu (?kitap=) ve gruptaki düğme (?makale=) aynı makaleyi açar. Kısayol eklenince indirme yalnız sorulur; onay olmadan başlamaz.
  assert.match(readClient('features/articles/articles.js'), /const DAILY_ARTICLE_KEY = 'gunun-makalesi';[\s\S]*?params\.get\('kitap'\) === DAILY_ARTICLE_KEY/);
  assert.match(readClient('features/readings/analytics/okumalar-stats.js'), /'\/kitaplik\?makale=gunun-makalesi'/);
  const shortcutPicker = readClient('features/articles/book-shortcut-picker.js');
  assert.match(shortcutPicker, /slug: 'gunun-makalesi'/);
  // Kısayolun ikonu listedeki kapaktan üretilir (Tesbihat dahil); Tesbihat kısayolu o anki vakti açar.
  assert.match(readClient('shared/book-shortcut.js'), /slug: 'tesbihat-simdi'[\s\S]*?async function drawIcon\(book\) \{[\s\S]*?window\.RoTaKipBookCover\.create\(book, 'shortcut'\)[\s\S]*?book\.kind === 'tesbihat' \? TESBIHAT : book/);
  assert.match(readClient('shared/book-shortcut.js'), /fullShortcutIcon\s*\?\? \/xiaomi\|redmi\|poco\/i[\s\S]*?COVER_HEIGHT \/ await iconCoverHeight\(\)/);
  assert.match(shortcutPicker, /\[\.\.\.others, shortcut\.TESBIHAT\]\.map\(tile\)/);
  // Kitaplık'taki kitap paneli: "Ana ekrana ekle" vardır, inen kitabı kaldırma satırı yoktur.
  assert.match(readClient('features/articles/book-menu.js'), /'Ana ekrana ekle'[\s\S]*?shortcut\.pin\(listed\)[\s\S]*?button\.hidden = !active && downloads\.has\(slug\);/);
  assert.doesNotMatch(readClient('features/articles/book-menu.js'), /Telefondan kaldır|downloads\.remove/);
  assert.match(readClient('features/articles/book-shortcut-picker.css'), /\.library-shortcut-tile \.library-cover \{\s*--cover-scale: 0\.3;/);
  assert.match(readPublic('app/route-config.js'), /get\('kitap'\) === 'tesbihat-simdi'\) return '\/tesbihat\?vakit=simdi'/);
  assert.match(readPublic('app-shell.html'), /get\('kitap'\) !== 'tesbihat-simdi'\) return;\s*window\.history\.replaceState\(window\.history\.state, '', '\/tesbihat\?vakit=simdi'\);/);
  assert.match(shortcutPicker, /accept\.addEventListener\('click', \(\) => \{\s*library\.hideSheet\(\);\s*downloads\.start\(/);
  assert.equal((shortcutPicker.match(/downloads\.start\(/g) || []).length, 1);
  // 5te5 Namaz: kayıt girişli hesaba eşitlenir; Kitaplık'taki Tesbihat kitabı da aynı kuralla işaretler.
  assert.match(readClient('shared/account-sync.js'), /'rotakip:namaz': \{ remote: 'namaz'/);
  assert.match(readServer('modules/accounts/account.models.js'), /\bnamaz: \d+ \* 1024/);
  assert.match(readClient('features/articles/books.js'), /createTesbihatTracker[\s\S]*createMarkButton|createMarkButton[\s\S]*createTesbihatTracker/);
  assert.match(readClient('features/tesbihat/tesbihat-reader.js'), /createTesbihatTracker[\s\S]*createMarkButton|createMarkButton[\s\S]*createTesbihatTracker/);
  assert.match(tesbihat, /data-view="location"[^>]*hidden[\s\S]*?id="tesbihatLocationSearch"[\s\S]*?id="tesbihatUseMyLocation"[\s\S]*?id="tesbihatLocationList"/);
  assert.doesNotMatch(tesbihat, /data-view="types"|tesbihatReaderSubtitle/);
  // Araçlardaki Tesbihat kutusu Kitaplık'taki Tesbihat kitabını o vaktin sayfasında açar; okuyucudaki geri oku Tesbihat'a döner.
  assert.match(readClient('features/tesbihat/tesbihat-tab.js'), /ns\.home\.openVakit\(vakit \|\| 'sabah'\)/);
  assert.match(readClient('features/tesbihat/tesbihat-home.js'), /if \(await ns\.tesbihatBookAvailable\(\)\) ns\.openTesbihatBook\(vakitKey\);\s*else ns\.navigate\(\{ view: 'reader', vakit: vakitKey, tur: ns\.preferredTur\(\) \}\);/);
  assert.match(readClient('features/tesbihat/tesbihat-utils.js'), /`\/kitaplik\?kitap=tesbihat&sayfa=\$\{page\}`,\s*historyState: \{ rotakipArticles: true, rotakipTesbihatVakit: vakitKey \}[\s\S]*?window\.navigateRoTaKip\(target\.path, \{ historyState: target\.historyState \}\)/);
  // Bildirim, kısayol ve araçtan gelen /tesbihat?vakit= de kitabı açar: kabuk, sekme göstermeden doğrudan kitaba gider.
  assert.match(readClient('features/tesbihat/tesbihat-tab.js'), /async bookTarget\(requested\) \{[\s\S]*?ns\.schedule\.refresh\(\);[\s\S]*?!await ns\.tesbihatBookAvailable\(\)\) return null;\s*return ns\.tesbihatBookTarget\(vakit\);/);
  assert.doesNotMatch(readClient('features/tesbihat/tesbihat-tab.js'), /rotakip:primary-content-ready/);
  const vakitRouter = readPublic('app/shell-router.js');
  assert.match(vakitRouter, /if \(route\.path === ROUTES\.tesbihat\.path && url\.searchParams\.has\('vakit'\)\) \{[\s\S]*?await resolveTesbihatBook\(url\);\s*if \(sequence !== navigationSequence\) return;\s*if \(book\) \{[\s\S]*?await navigate\(new URL\(book\.path, window\.location\.origin\), \{ historyState: book\.historyState \}\);\s*return;[\s\S]*?const leaving = /);
  assert.match(vakitRouter, /configureNavigation\(navigationRoute\(route\), target => navigate\(target\)\)/);
  // Uygulama kitap kısayoluyla sıfırdan açılınca geri tuşu Kitaplık'a döner; web sitesinde geçmişe dokunulmaz.
  assert.match(vakitRouter, /function placeLibraryUnderBook\(\) \{\s*if \(!isNativeApp\(\) \|\| history\.state !== null\) return;[\s\S]*?history\.replaceState\(\{\}, '', ROUTES\.library\.path\);\s*history\.pushState\(\{ rotakipArticles: true \}/);
  assert.match(readClient('features/tesbihat/tesbihat-utils.js'), /ns\.DEFAULT_TUR = 'kisa';/);
  assert.match(tesbihat, /data-view="reader"[^>]*hidden[\s\S]*?class="tesbihat-reader-bar"[\s\S]*?id="tesbihatResetCounters"[\s\S]*?id="tesbihatReaderContent"/);
  assert.match(readClient('features/tesbihat/tesbihat-reader.css'), /\.tesbihat-reader-bar\s*\{[^}]*position:\s*sticky;[^}]*top:\s*12px;/s);
  assert.match(readClient('features/tesbihat/tesbihat-reader.css'), /@media \(max-width:\s*768px\)\s*\{\s*\.tesbihat-page \.tesbihat-reader-bar\s*\{[^}]*top:\s*-1px;/s);
  const tesbihatReader = readClient('features/tesbihat/tesbihat-reader.js');
  assert.match(tesbihatReader, /resetButton\.addEventListener\('click'[\s\S]*?ns\.confirmDialog\(\{[\s\S]*?title: 'Sayaçları Sıfırla'[\s\S]*?confirmLabel: 'Sıfırla'/);
  assert.doesNotMatch(tesbihatReader, /scrollTo\(/);
  assert.doesNotMatch(tesbihatReader, /tesbihat-ring-reset/);
  // Eski vakit satırları kalktı; vakitler #tesbihatTimes panelindedir.
  assert.doesNotMatch(tesbihat + readClient('features/tesbihat/tesbihat-home.js') + readClient('features/tesbihat/tesbihat-home.css'), /tesbihat-prayer-|tesbihatPrayerList/);
  assert.doesNotMatch(tesbihat.slice(0, tesbihat.indexOf('tesbihat-tool-page')), /tesbihat-hero-art|<svg(?! class="tesbihat-namaz-dashes")/);
  assert.match(tesbihatReader, /matchMedia\('\(pointer: coarse\)'\)/);
  assert.match(readClient('features/tesbihat/tesbihat-utils.js'), /ns\.confirmDialog[\s\S]*?role="alertdialog"[\s\S]*?document\.body\.appendChild\(backdrop\)/);
  assert.doesNotMatch(tesbihat, /<select|tesbihat-preparation|çok yakında/);
  assert.doesNotMatch(commonOverlays, /readingEditModeBar/);
  ['tracker-table.js', 'tracker-table.css', 'tracker-table-mobile.css', 'reading-edit-mode.js', 'weekly-table-image.js']
    .forEach(fileName => assert.equal(fs.existsSync(path.join(clientDir, 'features', 'readings', fileName)), false, fileName));
  assert.doesNotMatch(router, /revealReadingAuthControls|showReadingEditModeBar|tracker-table|loadTrackerTable/);
  // Düzenleme kısıtı ve oturum zaman aşımı pencereleri tablo olmadan da çalışır.
  const core = readClient('features/readings/okumalar-core.js');
  assert.match(core, /window\.isReadingDateEditableForCurrentUser = function[\s\S]*?policy === 'today_yesterday'/);
  assert.match(core, /window\.showReadingEditRestrictionInfo = function[\s\S]*?window\.checkSessionTimeout = function/);
  assert.match(readClient('features/readings/okumalar-dialogs.css'), /\.reading-edit-restriction-panel\s*\{[\s\S]*?\.session-timeout-modal\s*\{/);
  assert.doesNotMatch(
    readClient('features/readings/analytics/user-cards.js'),
    /league-promotion-message|reading-streak-message|weak-link-message|everyone-read-message/
  );
  const messagePanels = readClient('features/readings/reading-message-panels.js');
  assert.match(messagePanels, /renderReadingMessagePanels/);
  assert.match(messagePanels, /reading-message-panel-pending[\s\S]*?revealPendingReadingMessagePanels[\s\S]*?reading-content-reveal/);
  assert.doesNotMatch(messagePanels, /observeReadingScrollReveal/);
  assert.match(messagePanels, /window\.ROTAKIP_LEAGUES/);
  assert.match(messagePanels, /confetti-overlay/);
  assert.match(messagePanels, /reading-streak-message/);
  assert.match(readClient('features/readings/reading-message-panels.css'), /kurdele\.webp/);
  assert.match(readClient('features/readings/reading-message-panels.css'), /dugum\.webp/);
  assert.doesNotMatch(readClient('features/readings/analytics/user-cards.css'), /league-promotion-message|weak-link-message/);
});

test('Tesbihat, Tefekkür ve Kitaplık ana sayfaları ortak sayfa başlığıyla açılır', () => {
  [
    ['fragments/tesbihat.html', 'Tesbihat'],
    ['fragments/tefekkur.html', 'Tefekkür'],
    ['fragments/library.html', 'Kitaplık']
  ].forEach(([file, title]) => {
    const content = readPublic(file);
    assert.equal((content.match(/class="app-page-header"/g) || []).length, 1, file);
    assert.match(content, new RegExp(`data-view="home"[^>]*>\\s*<header class="app-page-header">\\s*<button type="button" class="app-page-header-menu" data-app-menu-open[^>]*aria-controls="appMenu"[\\s\\S]*?fa-bars[\\s\\S]*?<h2 class="app-page-header-title">${title}</h2>\\s*<div class="app-page-header-actions">`), file);
  });
  // Sağdaki düğmeler: 5te5 Namaz, anlık tefekkür ve Kitaplık'ta Tefeül.
  // Üçünün de görünüp toplanan yazısı vardır; Tefeül'de düğmeye bir kez basılınca,
  // anlık tefekkürde günün hediyesi açılınca, 5te5 Namaz'da bir vakit işaretlenince (o gün) gösterilmez (shared/page-header.js).
  // 5te5 Namaz'ın kesik çizgili hapı küçülerek halkaya döner.
  assert.match(readPublic('fragments/tesbihat.html'), /<button type="button" id="tesbihatNamazButton"[^>]*data-header-hint="tesbihat-namaz"[^>]*aria-label="5te5 Namaz"[^>]*>\s*<svg class="tesbihat-namaz-dashes"[^>]*><rect data-header-dashes[^>]*pathLength="5"\/><\/svg>\s*<i class="tesbihat-namaz-ring" aria-hidden="true"><\/i>\s*<span class="app-page-header-action-label" aria-hidden="true">5te5 Namaz<\/span>\s*<\/button>/);
  assert.match(readPublic('fragments/tefekkur.html'), /id="tefekkurDailyButton" class="app-page-header-action" data-anlik-tefekkur data-header-hint="tefekkur-anlik"[\s\S]*?fa-solid fa-gift[\s\S]*?class="app-page-header-action-label" aria-hidden="true">Anlık tefekkür</);
  assert.match(readPublic('fragments/library.html'), /id="articlesTefeulButton" class="app-page-header-action" data-library-tefeul data-header-hint="library-tefeul"[\s\S]*?fa-solid fa-fan[\s\S]*?class="app-page-header-action-label" aria-hidden="true">Tefeül</);
  assert.match(readClient('features/tefekkur/tefekkur-tab.js'), /closest\('\[data-anlik-tefekkur\]'\)[\s\S]*?ns\.anlik\.open\(\)/);
  assert.match(readClient('shared/page-header.js'), /'rotakip:page-header-hints-used'[\s\S]*?HINT_VISIBLE_MS = 3000[\s\S]*?localStorage/);
  assert.match(readClient('shared/page-header.js'), /DAILY_HINTS = Object\.freeze\(\{\s*'tefekkur-anlik': isTodaysGiftOpened,\s*'tesbihat-namaz': isPrayerMarkedToday\s*\}\)/);
  assert.doesNotMatch(readClient('features/articles/articles.js'), /data-random-article|openRandomArticle/);

  // ☰ menüsü: global katmanlarda tek örnek, soldan kayan panel; footer bağlantılarını taşır.
  const overlays = readPublic('fragments/global-overlays.html');
  assert.match(overlays, /id="appMenu" class="app-menu" hidden[\s\S]*?data-app-menu-close[\s\S]*?role="dialog" aria-modal="true"[\s\S]*?Kısayollar[\s\S]*?Bizi takip edin[\s\S]*?Uygulamalarımız[\s\S]*?Kurumsal[\s\S]*?data-app-menu-cookies[\s\S]*?İletişime Geç/);
  assert.match(overlays, /href="\/tefekkur\?bolum=kaydedilenler" data-app-menu-route[\s\S]*?href="\/kitaplik\?kategori=kaydedilenler" data-app-menu-route/);
  const menuCss = readClient('shared/app-menu.css');
  assert.match(menuCss, /\.app-menu-panel\s*\{[^}]*transform:\s*translateX\(-104%\);/);
  assert.match(menuCss, /\.app-menu\.is-open \.app-menu-panel\s*\{[^}]*transform:\s*translateX\(0\);/);
  assert.match(readClient('shared/app-menu.js'), /\[data-app-menu-open\][\s\S]*?window\.navigateRoTaKip\(route\.getAttribute\('href'\)\)/);
  const buildScript = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');
  assert.match(buildScript, /shell: \{[\s\S]*?'shared\/app-menu\.css'[\s\S]*?'shared\/page-header\.js', 'shared\/app-menu\.js'/);
  const pageHeaderCss = readClient('shared/page-header.css');
  assert.match(pageHeaderCss, /\.app-page-header\s*\{[^}]*position:\s*sticky;[^}]*top:\s*-1px;/);
  assert.match(pageHeaderCss, /\.app-page-header-action\[hidden\]\s*\{[^}]*display:\s*none;/);
});

test('global fragmentler grup içeriği taşımaz', () => {
  const expectations = [
    ['fragments/tesbihat.html', 'class="tesbihat-page"'],
    ['fragments/videos.html', 'class="videos"'],
    ['fragments/tefekkur.html', 'class="tefekkur-page"'],
    ['fragments/library.html', 'class="articles"']
  ];
  expectations.forEach(([file, marker]) => {
    const content = readPublic(file);
    assert.match(content, new RegExp(marker));
    assert.doesNotMatch(content, /tracker-table-shell|user-cards-section|main-area/);
    assert.doesNotMatch(content, /scroll-fade-in/);
  });

  const tefekkur = readPublic('fragments/tefekkur.html');
  assert.deepEqual(
    Array.from(tefekkur.matchAll(/class="tefekkur-section-row" data-section="([^"]+)"/g), match => match[1]),
    [
      'kainat-kitabi', 'ayet', 'hadis', 'dua', 'risale', 'kaydedilenler',
      'kuran', 'kuran-radyo', 'risalet-radyo', 'asr-i-saadet', 'ilahi', 'podcast', '40lar', 'risale-dinle',
      'esma-izle', 'siyer', 'riyazus-salihin', 'kirmizi-asa', 'belgesel', 'iman-sartlari', 'nur-penceresi', 'mekke-medine'
    ]
  );
  assert.doesNotMatch(tefekkur, /<h3>Araçlar<\/h3>/);
  // Araçlar Tesbihat sekmesindedir (/tesbihat?arac=…) ve Tefekkür'den bağımsızdır: kendi sınıfları (tesbihat-*), ortak
  // stilleri (tesbihat-tool-page.css), Tesbihat'ın yardımcıları ve uygulamanın ortak alttan açılan paneli.
  const tesbihatTools = readPublic('fragments/tesbihat.html');
  assert.deepEqual(
    Array.from(tesbihatTools.matchAll(/class="tesbihat-tool" href="\/tesbihat\?arac=([^"]+)" data-tesbihat-tool="([^"]+)"/g), match => match[1] === match[2] && match[1]),
    ['zikirmatik', 'kible', 'camiler', 'imsakiye', 'dini-gunler', 'kazalar', 'asri-serifler']
  );
  // Tesbihat kutusu vaktin tesbihatını açar ve Zikirmatik'in yanındadır.
  assert.match(tesbihatTools, /data-tesbihat-tool="zikirmatik"[\s\S]*?<\/li>\s*<li><a class="tesbihat-tool" href="\/tesbihat\?vakit=simdi" data-tesbihat-current [\s\S]*?data-tesbihat-tool="kible"/);
  // Vakit paneli: altı vakit tek sırada.
  assert.deepEqual(
    Array.from(tesbihatTools.matchAll(/class="tesbihat-times-item" data-period="([^"]+)"/g), match => match[1]),
    ['imsak', 'gunes', 'ogle', 'ikindi', 'aksam', 'yatsi']
  );
  assert.match(readClient('features/tesbihat/tesbihat-home.css'), /\.tesbihat-times\s*\{[^}]*grid-template-columns:\s*repeat\(6, minmax\(0, 1fr\)\);/s);
  // Altındaki çekmece nafile, gece ve kerahat vakitlerini açar; içinde bulunulan vakit zemin/çerçeve almaz.
  assert.match(tesbihatTools, /id="tesbihatTimes"[\s\S]*?id="tesbihatTimesDrawer"[^>]*hidden>[\s\S]*?data-extra-time="israk"[\s\S]*?data-extra-time="seher"[\s\S]*?data-extra-time="kerahatAksam"[\s\S]*?id="tesbihatTimesToggle"[^>]*aria-expanded="false" aria-controls="tesbihatTimesMore"/);
  assert.doesNotMatch(readClient('features/tesbihat/tesbihat-home.css'), /\.tesbihat-times-item\.is-current[^{]*\{[^}]*(?:background|border)/s);
  assert.doesNotMatch(readClient('features/tesbihat/tesbihat-home.css'), /transition:[^;]*(?:grid-template-rows|height)/);
  assert.match(tesbihatTools, /id="tesbihatTimes"[\s\S]*?class="tesbihat-tools"[\s\S]*?>Camiler<small>[\s\S]*?id="tesbihatDaily"/);
  assert.match(tesbihatTools, /<div class="tesbihat-view tesbihat-tool-page" data-view="tool" hidden>/);
  assert.deepEqual(
    Array.from(tesbihatTools.matchAll(/class="tesbihat-tool-view" data-view="([^"]+)" data-section="\1"/g), match => match[1]),
    ['zikirmatik', 'kible', 'imsakiye', 'camiler', 'dini-gunler', 'kazalar', 'asri-serifler']
  );
  // Tefekkür'ün sınıfları ve ad alanı araçlarda geçmez (yalnız kullanıcı verisi korunsun diye eski kayıt anahtarları).
  ['zikirmatik', 'kible-math', 'kible', 'imsakiye', 'camiler', 'dini-gunler-data', 'dini-gunler', 'kazalar-data', 'kazalar', 'asri-serifler'].forEach(tool => {
    assert.doesNotMatch(readClient(`features/tesbihat/tesbihat-${tool}.js`).replace(/rotakip:tefekkur-[a-z-]+/g, ''), /tefekkur|RoTaKipTefekkur/);
  });
  ['zikirmatik', 'kible', 'imsakiye', 'camiler', 'dini-gunler', 'kazalar', 'asri-serifler', 'tool-page'].forEach(tool => {
    assert.doesNotMatch(readClient(`features/tesbihat/tesbihat-${tool}.css`), /\.tefekkur-/);
  });
  assert.doesNotMatch(tesbihatTools, /class="[^"]*tefekkur-/);
  assert.match(readClient('features/tesbihat/tesbihat-utils.js'), /ns\.openSheet = function openSheet[\s\S]*?window\.RoTaKipBottomSheet\.open\(/);
  assert.doesNotMatch(readClient('features/tefekkur/tefekkur-base.css'), /zikirmatik|kible|imsakiye|camiler|dini-gunler/);
  assert.match(readClient('features/tesbihat/tesbihat-tab.js'), /const TOOLS = Object\.freeze\(\['zikirmatik', 'kible', 'imsakiye', 'camiler', 'dini-gunler', 'kazalar', 'asri-serifler'\]\)/);
  // Eski /tefekkur?bolum=<araç> adresleri (ana ekran araçları, eski uygulama) hem kabukta hem sunucuda yönlendirilir.
  assert.match(readPublic('app/route-config.js'), /TESBIHAT_TOOLS = Object\.freeze\(\['zikirmatik', 'kible', 'imsakiye', 'camiler'\]\)[\s\S]*?export function legacyRedirectPath/);
  assert.match(readServer('modules/pages/page.routes.js'), /app\.get\('\/tefekkur'[\s\S]*?res\.redirect\(301, `\/tesbihat\?arac=\$\{section\}`\)/);
  assert.match(readMobile('android/app/src/main/java/net/rotakip/app/ZikirmatikWidgetRenderer.java'), /"\/tesbihat\?arac=zikirmatik"/);
  assert.doesNotMatch(tefekkur, /data-view="(zikirmatik|kible|imsakiye|camiler)"/);
  // Camiler: konum izni tanıtımı → durum → harita + liste; koordinat cami isteğine gitmez.
  assert.match(tesbihatTools, /id="tesbihatCamilerIntro"[\s\S]*?id="tesbihatCamilerStart"[\s\S]*?id="tesbihatCamilerStatus"[\s\S]*?id="tesbihatCamilerLive"[\s\S]*?id="tesbihatCamilerMap"[\s\S]*?id="tesbihatCamilerSearch"[\s\S]*?id="tesbihatCamilerList"/);
  // Tanıtım, durum ve canlı panellerinden yalnız biri görünür: `display` veren kurallar `hidden`ı ezmesin.
  assert.match(readClient('features/tesbihat/tesbihat-camiler.css'), /\.tesbihat-camiler-panel\[hidden\],\s*\.tesbihat-tool-page \.tesbihat-camiler-live\[hidden\],[\s\S]*?\{\s*display: none;/);
  assert.match(readClient('features/tesbihat/tesbihat-camiler.js'), /`\$\{MOSQUES_URL\}\?il=\$\{encodeURIComponent\(plate\)\}`/);
  assert.equal((tefekkur.match(/class="tefekkur-section-list"/g) || []).length, 1);
  assert.doesNotMatch(tefekkur, /tefekkur-home-hero|tefekkur-list-heading|data-section="vecize"/);
  assert.deepEqual(
    Array.from(tefekkur.matchAll(/class="tefekkur-view" data-view="([^"]+)"/g), match => match[1]),
    ['home', 'slider', 'radio', 'ilahi', 'kuran', 'risale', 'belgesel', 'iman', 'anlik', 'pencereler', 'pencere', 'seri', 'canli', 'nur', 'nur-liste']
  );
  // Kıble: tanıtım → durum → canlı pusula (kadran + dik tutuş şeridi + özet kartı); İmsakiye: ay çubuğu + yapışkan başlıklı tablo.
  assert.match(tesbihatTools, /id="tesbihatKibleIntro"[\s\S]*?id="tesbihatKibleStart"[\s\S]*?id="tesbihatKibleStatus"[\s\S]*?id="tesbihatKibleRetry"[\s\S]*?id="tesbihatKibleLive"[\s\S]*?id="tesbihatKibleDial"[\s\S]*?id="tesbihatKibleTapeStrip"[\s\S]*?id="tesbihatKibleSummary"/);
  // Başlıkta Bugüne dön ve il adı, konum düğmesinin solunda durur.
  assert.match(tesbihatTools, /id="tesbihatImsakiyeToday"[\s\S]*?id="tesbihatImsakiyePlace"[\s\S]*?id="tesbihatImsakiyeLocation"[\s\S]*?id="tesbihatImsakiyePrev"[\s\S]*?id="tesbihatImsakiyeMonth"[\s\S]*?id="tesbihatImsakiyeNext"[\s\S]*?class="tesbihat-imsakiye-table"[\s\S]*?id="tesbihatImsakiyeBody"/);
  assert.match(readClient('features/tesbihat/tesbihat-imsakiye.css'), /\.tesbihat-imsakiye-card\s*\{[^}]*overflow:\s*clip;/);
  assert.match(readClient('features/tesbihat/tesbihat-imsakiye.css'), /thead th\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;/);
  assert.match(readClient('features/tesbihat/tesbihat-imsakiye.js'), /\/api\/prayer-times\?locationId=\$\{encodeURIComponent\(locationId\)\}&month=\$\{monthKey\}/);
  assert.match(readPublic('offline-worker.js'), /prayerMonthUrl = \(locationId, month\) => `\/api\/prayer-times\?locationId=\$\{encodeURIComponent\(locationId\)\}&month=\$\{month\}`/);
  // Kazalar: vakitler, oruç ve eklenen kazalar ayrı başlıklarda; kayıt girişli hesaba eşitlenir.
  assert.match(tesbihatTools, /data-kaza-action="calculate"[\s\S]*?data-kaza-action="stats"[\s\S]*?id="tesbihatKazalarPrayers"[\s\S]*?id="tesbihatKazalarFast"[\s\S]*?id="tesbihatKazalarOthers"[\s\S]*?data-kaza-action="add"/);
  assert.match(readClient('shared/account-sync.js'), /'rotakip:kazalar': \{ remote: 'kazalar'/);
  assert.match(readServer('modules/accounts/account.models.js'), /\bkazalar: \d+ \* 1024/);
  // Aşr-ı Şerifler: sabit liste veriyle birebir aynı aşırları gösterir; ayet aralıkları eksiksiz ve sıralıdır.
  const asirData = JSON.parse(readPublic('asri-serifler.json'));
  assert.deepEqual(
    Array.from(tesbihatTools.matchAll(/href="\/tesbihat\?arac=asri-serifler&amp;asir=([^"]+)" data-asir="\1">\s*<span class="tesbihat-asir-name">([^<]+)<small>([^<]+)</g), match => match.slice(1)),
    asirData.passages.map(({ key, name, sureName, from, to }) => {
      const whole = ['yasin', 'amme'].includes(key);
      const range = whole ? `${to} ayet` : from === to ? `${from}. ayet` : `${from}–${to}. ayetler`;
      return [key, name, `${sureName} suresi, ${range}`];
    })
  );
  asirData.passages.forEach(({ key, from, to, ayat }) => {
    assert.deepEqual(ayat.map(ayah => ayah.n), Array.from({ length: to - from + 1 }, (_, index) => from + index), key);
    let linkedTo = 0;
    ayat.forEach(ayah => {
      assert.ok(ayah.ar && ayah.okunus, `${key} ${ayah.n}`);
      assert.ok(ayah.meal || ayah.n <= linkedTo, `${key} ${ayah.n} meal`);
      if (ayah.mealTo) linkedTo = ayah.mealTo;
    });
  });
  assert.match(tesbihatTools, /id="tesbihatAsirReader"[\s\S]*?data-asir-part="ar"[\s\S]*?data-asir-part="okunus"[\s\S]*?data-asir-part="meal"[\s\S]*?id="tesbihatAsirContent"/);
  assert.match(readPublic('offline-worker.js'), /'\/asri-serifler\.json'/);
  assert.match(readPublic('offline-worker.js'), /cacheIfMissing\(ARABIC_FONT\)/);
  // Kıble görünümünden çıkınca yön algılayıcısı bırakılır.
  assert.match(readClient('features/tesbihat/tesbihat-tab.js'), /TOOLS\.filter\(tool => tool !== route\.tool\)\.forEach\(tool => ns\[tool\]\?\.hide\?\.\(\)\)/);
  assert.match(readClient('features/tesbihat/tesbihat-kible.js'), /removeEventListener\(state\.sensor\.type, state\.sensor\.handler\)/);
  // Kur'an-ı Kerim: aynı sahne düzeni; Sureler/Cüzler sekmeleri, ilerleme, devam kartı ve arama listeden önce gelir.
  assert.match(tefekkur, /id="tefekkurKuranMenu"[\s\S]*?id="tefekkurKuranSlot"[\s\S]*?id="tefekkurKuranReciter"[\s\S]*?<span id="tefekkurKuranReciterName"><\/span>[\s\S]*?id="tefekkurKuranSave"[\s\S]*?id="tefekkurKuranPrev"[\s\S]*?id="tefekkurKuranToggle"[\s\S]*?id="tefekkurKuranNext"[\s\S]*?data-kuran-live>Canlı yayın<[\s\S]*?data-kuran-list="sure"[\s\S]*?data-kuran-list="cuz"[\s\S]*?data-kuran-saved[\s\S]*?id="tefekkurKuranProgress"[\s\S]*?id="tefekkurKuranResume"[\s\S]*?id="tefekkurKuranSearch"[\s\S]*?id="tefekkurKuranList"/);
  // Siyer, Riyazüs Salihin ve Kırmızı Asa: tek "seri" görünümü; oynatıcı, konu, kontroller ve ilerleme bölüm listesinden önce gelir.
  assert.match(tefekkur, /id="tefekkurSeriTitle"[\s\S]*?id="tefekkurSeriMenu"[\s\S]*?id="tefekkurSeriSlot"[\s\S]*?id="tefekkurSeriTrackTitle"[\s\S]*?id="tefekkurSeriTrackTopic"[\s\S]*?id="tefekkurSeriShare"[\s\S]*?id="tefekkurSeriPrev"[\s\S]*?id="tefekkurSeriToggle"[\s\S]*?id="tefekkurSeriNext"[\s\S]*?id="tefekkurSeriProgress"[\s\S]*?id="tefekkurSeriFollowUp"[^>]* hidden>[\s\S]*?id="tefekkurSeriSearch"[\s\S]*?id="tefekkurSeriList"[\s\S]*?id="tefekkurSeriNoResult"/);
  // İzle › Esmaül Hüsna aynı seri sayfasında açılır; okuma kartları (`esma`) ⋯ menüsündedir.
  assert.match(readClient('features/tefekkur/tefekkur-core.js'), /'esma-izle': \{ label: 'Esmaül Hüsna', kind: 'seri', tur: 'esma' \}/);
  assert.doesNotMatch(tefekkur, /data-opens=/);
  assert.match(readClient('features/tefekkur/tefekkur-seri.js'), /data-action="cards"[\s\S]*?İsimleri kartlardan oku/);
  // Podcast: aynı görünümde sarma çubuğu kontrollerden önce gelir ve yalnız podcast'te açılır.
  assert.match(tefekkur, /id="tefekkurSeriSlot"[\s\S]*?id="tefekkurSeriSeek"[^>]* hidden>[\s\S]*?type="range"[\s\S]*?id="tefekkurSeriShare"/);
  // Seri sekmeleri oynatıcının altında, ilerleme kartının üstündedir ve yalnız sekmeli bölümlerde (40'lar gibi) açılır.
  assert.match(tefekkur, /id="tefekkurSeriNext"[\s\S]*?<div id="tefekkurSeriTabs" class="tefekkur-ilahi-tabs" role="group" hidden><\/div>\s*<div id="tefekkurSeriProgress"/);
  // Dinle › Risale-i Nur: kitap listesi; kitabın bölümleri "seri" görünümünde açılır.
  assert.match(tefekkur, /data-view="risale"[\s\S]*?data-back[\s\S]*?id="tefekkurRisaleTitle">Risale-i Nur<[\s\S]*?id="tefekkurRisaleLive"[\s\S]*?id="tefekkurRisaleResume"[\s\S]*?id="tefekkurRisaleBooks"/);
  assert.match(readClient('features/tefekkur/tefekkur-core.js'), /siyer: \{\s*label: 'Siyer',\s*kind: 'seriler',\s*seriler: Object\.freeze\(\{ siyer: 'Peygamberimiz \(a\.s\.m\.\)', 'dort-halife': 'Dört Halife' \}\)\s*\},\s*'riyazus-salihin': \{ label: 'Riyazüs Salihin', kind: 'seri', tur: 'riyaz' \},\s*'kirmizi-asa': \{ label: 'Kırmızı Asa', kind: 'seri' \}/);
  // İzle › Yaratılış Mucizeleri: konu düğmeleri ve grup listesi; grubun videoları "seri" görünümünde açılır.
  assert.match(tefekkur, /data-view="belgesel"[\s\S]*?data-back[\s\S]*?id="tefekkurBelgeselTitle">Yaratılış Mucizeleri<[\s\S]*?id="tefekkurBelgeselResume"[^>]* hidden>[\s\S]*?id="tefekkurBelgeselFilters"[^>]*role="group"[\s\S]*?<ul id="tefekkurBelgeselGroups"/);
  // İzle › İmanın Şartları: önce şart seçilir; seçilen şartın videoları "seri" görünümünde açılır.
  assert.match(tefekkur, /data-view="iman"[\s\S]*?data-back[\s\S]*?id="tefekkurImanTitle">İmanın Şartları<[\s\S]*?id="tefekkurImanResume"[^>]* hidden><\/button>\s*<ul id="tefekkurImanTenets" class="tefekkur-risale-books"/);
  // İzle › Mekke ve Medine: oynatıcı, kontroller, hata satırı ve iki yayının listesi. Başka bir ses başlayınca yayın kapanır.
  assert.match(tefekkur, /id="tefekkurCanliTitle">Mekke ve Medine<[\s\S]*?id="tefekkurCanliSlot"[\s\S]*?id="tefekkurCanliShare"[\s\S]*?id="tefekkurCanliToggle"[\s\S]*?id="tefekkurCanliError"[^>]* hidden>[\s\S]*?<ul id="tefekkurCanliList"/);
  ['tefekkur/tefekkur-ilahi', 'tefekkur/tefekkur-kuran', 'tefekkur/tefekkur-radio', 'tefekkur/tefekkur-seri', 'tefekkur/tefekkur-nur-liste', 'videos/videos-watch'].forEach(file => {
    assert.match(readClient(`features/${file}.js`), /canli\?\.dispose\(\)/, file);
  });
  // İzle › Nur Penceresi: sağ üstteki düğme kaynak siteye götürür.
  assert.match(tefekkur, /id="tefekkurNurTitle">Nur Penceresi<\/h4>\s*<a id="tefekkurNurSite"[^>]*href="https:\/\/sorularlarisale\.com\/nurpenceresi" target="_blank" rel="noopener" data-header-hint="tefekkur-nur-site"[\s\S]*?class="app-page-header-action-label" aria-hidden="true">SorularlaRisale<\/span>/);
  // Nur Penceresi'nin listesi: bölüm kartları, altında bütün videolar.
  assert.match(tefekkur, /id="tefekkurNurSubsToggle"[^>]*aria-controls="tefekkurNurSubs"[\s\S]*?id="tefekkurNurFilter"[\s\S]*?<ul id="tefekkurNurSubs"[\s\S]*?id="tefekkurNurVideosTitle"[^>]*>Videolar<[\s\S]*?id="tefekkurNurList"/);
  // İlahi çaları: YouTube sahnesi kalıcı bir yer tutucuya oturur; kontroller sade ve sıralı kalır.
  assert.match(tefekkur, /id="tefekkurIlahiMenu"[\s\S]*?id="tefekkurIlahiSlot"[\s\S]*?id="tefekkurIlahiLike"[\s\S]*?id="tefekkurIlahiDislike"[\s\S]*?id="tefekkurIlahiShare"[\s\S]*?id="tefekkurIlahiPrev"[\s\S]*?id="tefekkurIlahiToggle"[\s\S]*?id="tefekkurIlahiNext"[\s\S]*?id="tefekkurIlahiList"/);
  const ilahiCss = readClient('features/tefekkur/tefekkur-ilahi.css');
  assert.match(ilahiCss, /\.tefekkur-ilahi-stage\s*\{[^}]*position:\s*fixed;/);
  // Çerçeve kuralı yalnız oynatıcıyı hedefler; `> div` olursa mini kontroller ve kalkan tam modda da görünür.
  assert.doesNotMatch(ilahiCss, /\.tefekkur-ilahi-frame\s*>\s*div/);
  // Mini oynatıcıda yalnız kapat ve oynat/duraklat düğmeleri bulunur.
  const playerSource = readClient('features/tefekkur/tefekkur-ilahi-player.js');
  assert.deepEqual(Array.from(playerSource.matchAll(/<button[^>]*data-mini="([^"]+)"/g), match => match[1]), ['close', 'toggle']);
  // Kaydet yıldızı Metin / Resim anahtarının, o da Rastgele/Liste düğmesinin solunda durur.
  assert.match(tefekkur, /id="tefekkurSliderTitle"[\s\S]*?id="tefekkurSliderSave"[\s\S]*?id="tefekkurSliderList"[\s\S]*?id="tefekkurSliderModes"[\s\S]*?id="tefekkurSliderChip"/);
  assert.match(tefekkur, /id="tefekkurSliderPrev"[\s\S]*?id="tefekkurSliderCounter"[\s\S]*?id="tefekkurSliderNext"[\s\S]*?id="tefekkurSliderCopy"[\s\S]*?Kopyala[\s\S]*?id="tefekkurSliderShare"[\s\S]*?Paylaş/);
  assert.doesNotMatch(tefekkur, /quote-section|home-tefekkur-window|scroll-fade-in/);
  assert.match(readClient('features/tefekkur/tefekkur-slider.css'), /\.tefekkur-slider-stage\s*\{[^}]*touch-action:\s*pan-y;/);
  assert.match(readClient('features/tefekkur/tefekkur-slider.css'), /\.tefekkur-slider-controls\s*\{[^}]*position:\s*sticky;[^}]*bottom:\s*var\(--tf-bottom-offset\);/);

  const articles = readPublic('fragments/library.html');
  assert.deepEqual(
    Array.from(articles.matchAll(/data-category="([^"]+)"/g), match => match[1]),
    [
      'Düşün',
      'Anla',
      'Kader',
      "Allah'ın Varlığının Delilleri",
      'Sen Kimsin',
      "İslam'da Adalet",
      'Hadisler',
      "Ahiretin Varlığının Delilleri",
      'Kâinat Rehberi',
      'Gayeli ve Planlı Yaratılış',
      'Temel Sorgulama',
      'Evrim',
      'Özgürlük Dini'
    ]
  );
  // Kaydedilenler kartı ızgaranın son hücresidir (Özgürlük Dini'nin sağı); kategori değildir.
  assert.match(articles, /data-category="Özgürlük Dini"[^>]*>[\s\S]*?<\/li>\s*<li><button[^>]*articles-saved-card[^>]*data-saved-articles[^>]*data-slug="kaydedilenler"/);
  assert.match(readClient('features/articles/articles.js'), /rotakip:articles:saved/);
  assert.doesNotMatch(readClient('features/articles/articles.js'), /setupCategories/);
  // Kategori listesi statik kartlardır; "Daha fazla yükle" düğmesi yoktur, kalan makaleler kaydırdıkça yüklenir.
  assert.match(articles, /class="articles-category-card"[^>]*data-slug="dusun"/);
  // Makale kategori kartları beyazdır, sol şerit ve ok vurgu rengini kullanır.
  const articlesCss = readClient('features/articles/articles.css');
  assert.doesNotMatch(articlesCss, /--cat-color|\.articles-category-card\[data-slug/);
  assert.match(articlesCss, /\.articles-category-card\s*\{[^}]*border-left:\s*8px solid var\(--articles-accent\);[^}]*background:\s*#ffffff;/s);
  assert.match(articlesCss, /\.articles-category-chevron\s*\{[^}]*color:\s*var\(--articles-accent\);/s);
  assert.doesNotMatch(articles, /loadMoreArticles|load-more|Daha Fazla Yükle|articles-bottom-bar/);
  assert.doesNotMatch(readClient('features/articles/articles.js'), /loadMoreArticles|load-more-btn/);
  assert.doesNotMatch(readClient('features/articles/articles.css'), /\.load-more-btn|\.category-btn/);
  assert.match(articles, /data-view="home"[\s\S]*?data-view="category"[\s\S]*?id="articlesContainer"[\s\S]*?id="articlesSentinel"/);
  assert.doesNotMatch(articles, /article-loading-image|article-loading-title|article-loading-text/);
  assert.doesNotMatch(readClient('features/articles/articles.js'), /loadingCard|article-loading-/);
  assert.doesNotMatch(readClient('features/articles/articles.js'), /article-loading-spinner/);
  assert.match(readClient('features/articles/articles.css'), /\.article-loading-image\s*\{[^}]*height:\s*175px;[^}]*article-loading/s);
  assert.match(readClient('features/articles/articles.css'), /\.article-image\s*\{[^}]*width:\s*152px;[^}]*height:\s*152px;[^}]*overflow:\s*hidden;/s);
  assert.match(readClient('features/articles/articles.css'), /\.article-image img\s*\{[^}]*height:\s*100%;[^}]*object-fit:\s*cover;/s);
});

test('Kitaplık araması makaleleri de kapsar; Makaleler panelinde ayrı arama kutusu yoktur', () => {
  const fragment = readPublic('fragments/library.html');
  const script = readClient('features/articles/articles.js');
  const search = readClient('features/articles/book-search.js');
  const styles = readClient('features/articles/articles.css');

  // Makaleler panelinde yalnız kategori kartları durur.
  assert.doesNotMatch(fragment, /articlesSearchInput|data-search-form|articles-search/);
  assert.doesNotMatch(styles, /\.articles-search/);
  assert.match(fragment, /data-library-search-open aria-label="Kitaplarda ara">[\s\S]*?<span>Kitaplarda ara \(metin, ayet, konu…\)<\/span>/);
  assert.match(fragment, /id="librarySearchInput"[^>]*placeholder="Ara \(metin, ayet, konu…\)"/);
  // Makaleler kitap aramasıyla aynı anda istenir ve "Aranacak kitaplar"da ayrı bir raftır.
  assert.match(script, /async searchArticles\(value, \{ signal \} = \{\}\) \{[\s\S]*?\/api\/articles\/search\?/);
  assert.match(script, /<mark class="articles-mark">/);
  assert.match(search, /Promise\.all\(\[fetchCounts\(text\), articlesRequest\]\)/);
  assert.match(search, /const ARTICLES = \{ slug: 'makaleler', title: 'Makaleler', kind: 'makale' \}/);
  assert.match(search, /\{ key: 'makaleler', title: 'Makaleler', match: book => book\.kind === ARTICLES\.kind \}/);
  assert.match(search, /library\.manager\.createArticleCard\(article, Math\.min\(index, 5\), article\.matches\)/);
});

test('Kitaplık araması: raflara göre kitap satırları, kitabın sonuçları ve paragraf önizlemesi', () => {
  const fragment = readPublic('fragments/library.html');
  const search = readClient('features/articles/book-search.js');
  const books = readClient('features/articles/books.js');
  const styles = readClient('features/articles/book-search.css');

  // Genel bakış yalnız kitap başına sayıları ister; kitabın sonuçları sayfalanır ve paragrafın tamamını taşır.
  assert.match(fragment, /data-view="book-search"[\s\S]*?class="library-search-overview"[\s\S]*?id="librarySearchResults" class="library-search-groups"[\s\S]*?class="library-search-detail" hidden>[\s\S]*?data-library-search-detail-back[\s\S]*?data-library-search-step="-1"[\s\S]*?class="library-search-detail-index"[\s\S]*?data-library-search-step="1"[\s\S]*?class="library-search-hits"/);
  assert.match(search, /params\.set\('limit', '0'\)/);
  assert.match(search, /params\.set\('books', current\.slug\);\s*params\.set\('full', '1'\)/);
  // Kitabın sonuçları geçmişe kayıt ekler (`&sonuc=`); önceki/sonraki kitap kaydın yerine geçer.
  assert.match(search, /pushState\(\{ \[HISTORY_MARKER\]: true, librarySearchDetail: true \}, '', searchUrl\(state\.query, slug\)\)/);
  assert.match(search, /function stepDetail\(slug\) \{[\s\S]*?replaceState/);
  assert.match(search, /&sonuc=\$\{encodeURIComponent\(target\)\}/);
  assert.match(books, /const top = this\.search\.show\(query, \{ focus: options\.focus \}\) \?\? this\.manager\.scrollMemory\.get\('book-search'\)/);
  // Önizleme paneli: Kitabı aç, kopyala, paylaş.
  assert.match(search, /className: 'library-search-preview-sheet'/);
  assert.match(search, /'Kitabı aç'[\s\S]*?RoTaKipBookSelection\?\.copy\(plain, toast\)[\s\S]*?RoTaKipBookSelection\?\.share\(plain, toast\)/);
  assert.match(styles, /\.library-search-group-head\[aria-expanded="false"\] > i:first-child \{[^}]*rotate\(-90deg\)/);
});

test('Kitaplık araması: sonuçtan açılan kitapta alttaki arama çubuğu sonuçlar arasında gezdirir', () => {
  const bar = readClient('features/articles/book-search-bar.js');
  const search = readClient('features/articles/book-search.js');
  const books = readClient('features/articles/books.js');
  const styles = readClient('features/articles/book-search.css');

  // Sonuç kitabı açılmadan çubuk o kitabın sonuçlarıyla başlar; okuyucu açılınca görünür, okuyucudan çıkınca kapanır.
  assert.match(search, /library\.searchBar\?\.start\(\{[\s\S]*?hits: hits\.slice\(\),[\s\S]*?\}\);\s*library\.openBook\(hit\.slug, hit\.position/);
  assert.match(books, /if \(opened && sequence === this\.sequence\) this\.searchBar\?\.opened\(route\.slug\);/);
  assert.match(books, /if \(name !== 'book-reader'\) this\.searchBar\?\.stop\(\);/);
  // Önceki/sonraki sonuç aynı kitapta kaydırılarak açılır; geçmişe kayıt eklenmez.
  assert.match(bar, /library\.goToSure\(position\.sure, position\.ayet\)\s*: library\.goToPage\(position\.page, position\.step - 1, position\.footnote\)/);
  assert.match(books, /goToSure\(sure, ayet\) \{[\s\S]*?return this\.openKuran\(\{ sure, ayet \}, sequence\)/);
  // Eşleşmeler DOM değiştirilmeden boyanır.
  assert.match(bar, /window\.CSS\.highlights\.set\(HIGHLIGHT_NAME, new window\.Highlight\(\.\.\.ranges\)\)/);
  assert.match(styles, /::highlight\(library-search\) \{/);
  assert.match(styles, /\.book-controls:has\(\.book-search-bar:not\(\[hidden\]\)\) \.book-shortcuts \{/);
});

test('Kitapta ara paneli klavye açılınca büyümez ve yukarı kaymaz, başlık ve Kapat düğmesi görünür kalır', () => {
  const styles = readClient('features/articles/book-tools.css');
  const fragment = readPublic('fragments/library.html');

  assert.match(fragment, /<header>\s*<strong id="libraryPickerTitle"><\/strong>\s*<button[^>]*data-reader-tool="close"/);
  // Arama paneli klavyeyle birlikte yukarı kaymaz: dış katman da panel de --keyboard-inset kullanmaz.
  assert.match(styles, /\.book-overlay\[data-mode="search"\]\s*\{[^}]*padding:\s*24px 0 0;/);
  assert.doesNotMatch(styles, /\.book-overlay\[data-mode="search"\][^{]*\{[^}]*--keyboard-inset/);
  assert.doesNotMatch(styles, /\.book-picker[^{]*\{[^}]*--keyboard-inset/);
  assert.doesNotMatch(styles, /\[data-keyboard-open\][^{]*\.book-picker[^{]*header\s*\{[^}]*display:\s*none/);
});

test('Kitaplık: Tefeül düğmesi ve sağındaki arama kutusu kitaplarda arama görünümünü açar', () => {
  const fragment = readPublic('fragments/library.html');
  const books = readClient('features/articles/books.js');
  const articles = readClient('features/articles/articles.js');
  const search = readClient('features/articles/book-search.js');
  const worker = readPublic('offline-worker.js');
  const buildScript = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');

  // Ana sayfa: üst çubukta fan ikonlu Tefeül düğmesi; başlığın altında arama kutusu, ardından Son Okunanlar.
  assert.match(fragment, /class="app-page-header"[\s\S]*?data-library-tefeul[\s\S]*?fa-solid fa-fan[\s\S]*?<\/header>\s*(?:<!--[\s\S]*?-->\s*)?<div class="library-tools">\s*<button[^>]*class="library-search-entry" data-library-search-open[\s\S]*?id="libraryRecent"/);
  assert.match(fragment, /data-view="book-search"[\s\S]*?data-back[\s\S]*?data-library-search-form[\s\S]*?name="q"[\s\S]*?data-library-search-books[\s\S]*?data-library-search-settings[\s\S]*?id="librarySearchResults"/);
  // Tefeül yalnız Risale-i Nur kitaplarından, sayfa sayısıyla tartılmış rastgele bir sayfa açar.
  assert.match(books, /pickTefeulPage\(books, random = Math\.random\(\)\) \{[\s\S]*?book\.kind === 'risale'/);
  assert.match(books, /openTefeul\(button\) \{[\s\S]*?this\.openBook\(target\.slug, \{ page: target\.page \}\)/);
  // `?arama=` adresi kitap görünümlerine devredilir; geri dönüşte ana sayfanın kaydırma yeri korunur.
  assert.match(articles, /books\.hasSearchRoute\(\)\)\) return \{ view: 'books' \}/);
  assert.match(articles, /\['article', 'book-reader', 'book-search'\]\.includes\(this\.currentView\)/);
  assert.match(books, /if \(search !== null && this\.search\) return this\.showSearch\(search, options\);/);
  // Sonuç kitabı o yerde açar; "geri dönülebilsin" kapalıysa arama kaydının yerine geçer.
  assert.match(search, /library\.openBook\(hit\.slug, hit\.position, \{ replace: !settings\.returnable \}\)/);
  // Aynı istek kısa süre yeniden sorulmaz (sorgu dizesine göre önbellek).
  assert.match(search, /const key = params\.toString\(\);\s+const cached = responses\.get\(key\);/);
  assert.match(search, /fetch\(`\/api\/books\/search\?\$\{key\}`/);
  // Arama sonuçları çevrimdışı işçide saklanmaz.
  assert.match(worker, /BOOK_API_PATTERN = \/\^\\\/api\\\/books\\\/\(\?!search\$\)/);
  assert.match(buildScript, /'features\/articles\/book-search\.js', 'features\/articles\/book-search-bar\.js', 'features\/articles\/books\.js'/);
  assert.match(buildScript, /'features\/articles\/book-search\.css'/);
});

test('Kitaplık: koleksiyon kartları, alttan paneller ve kaldığı yerden açılan okuma ekranı', () => {
  const fragment = readPublic('fragments/library.html');
  const books = readClient('features/articles/books.js');
  const articles = readClient('features/articles/articles.js');
  const styles = readClient('features/articles/books.css');
  const accountSync = readClient('shared/account-sync.js');
  const buildScript = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');

  // Ana sayfa: başlığın altında koleksiyon kartları; makale kategorileri Makaleler panelinde.
  assert.match(fragment, /class="app-page-header"[\s\S]*?id="libraryCollections"[\s\S]*?class="library-articles-panel" data-library-articles hidden>\s*<ul class="articles-category-grid">/);
  assert.match(books, /key: 'kuran'[\s\S]*?key: 'risale'[\s\S]*?key: 'makaleler'[\s\S]*?articles: true/);
  // Son okunan kitaplar (kaldığı yer kayıtlı olanlar, en yenisi başta; hep görünür) ve "Kütüphane" başlığı koleksiyonların üstündedir.
  assert.match(fragment, /id="libraryRecent" class="library-section" aria-labelledby="libraryRecentTitle">[\s\S]*?Son Okunan Kitaplar[\s\S]*?id="libraryRecentList"[\s\S]*?Kütüphane[\s\S]*?id="libraryCollections"/);
  assert.match(books, /renderRecent\(\) \{[\s\S]*?positions\[book\.slug\]\.at[\s\S]*?sort\(\(a, b\) => b\.at - a\.at\)[\s\S]*?if \(!recent\.length\) \{[\s\S]*?library-recent-empty[\s\S]*?dataset\.bookOpen = book\.slug/);
  // Paneller geçmişe bir kayıt ekler: tarayıcı/Android geri tuşu sayfadan çıkmaz, yalnız açık paneli kapatır.
  assert.match(books, /pushState\(\{ librarySheet: true \}/);
  assert.doesNotMatch(books, /addEventListener\('popstate'/);
  assert.match(books, /consumeSheetPopState\(\) \{[\s\S]*?hideSheet\(this\.openSheet, \{ passive: true, stepBack: true \}\)/);
  assert.match(books, /await paper\?\.covered;[\s\S]*?await this\.hideSheet\(\);[\s\S]*?this\.navigate\(target \|\| startRoute\(book\), \{ replace \}\);/);
  // Kart yüksekliği sabittir: bölüm kitap varken de yokken de aynı yeri kaplar.
  assert.match(styles, /\.library-recent-card \{[^}]*height: 116px;/);
  assert.doesNotMatch(books, /recentSection\.hidden/);
  assert.match(books, /if \(name === 'home'\) this\.renderRecent\(\);/);
  // Geniş ekranda kaydırma çubuğu yok: yazısız ok düğmeleri başlık satırındadır (kartların üstüne binmez), taşma varsa görünür,
  // uçtaki ok pasif olur; telefonda gizli.
  assert.match(fragment, /class="library-section-head">[\s\S]*?class="library-recent-arrows" hidden>[\s\S]*?class="library-recent-arrow is-prev" data-recent-scroll="-1" aria-label="Öncekiler">[\s\S]*?class="library-recent-arrow is-next" data-recent-scroll="1" aria-label="Sonrakiler">[\s\S]*?<ul id="libraryRecentList"/);
  assert.match(books, /updateRecentArrows\(\) \{[\s\S]*?this\.recentArrows\.hidden = max <= 2;[\s\S]*?this\.recentPrev\.disabled = [\s\S]*?this\.recentNext\.disabled = /);
  assert.match(books, /scrollRecent\(direction\) \{[\s\S]*?list\.scrollBy\(/);
  assert.match(styles, /@media \(max-width: 768px\) \{\s*\.library-recent-arrows \{\s*display: none;/);
  const drawer = readClient('features/articles/book-drawer.js');
  const drawerStyles = readClient('features/articles/book-drawer.css');
  const tools = readClient('features/articles/book-tools.js');
  assert.match(drawerStyles, /\.book-drawer-panel\s*\{[^}]*width: min\(86\.5vw, 430px\)/);
  assert.match(drawerStyles, /--keyboard-inset/);
  // Geri düğmesi üzerine gelince sola kaymaz.
  assert.doesNotMatch(readClient('features/articles/articles.css'), /\.articles-back:hover \{[^}]*translate/);
  // Son açılan makaleler de aynı listede: makale okuyucusu kaydeder (ilerlemesiyle), kart kaldığı yerden açar, hesaba eşitlenir.
  assert.match(articles, /RECENT_STORAGE_KEY = 'rotakip:articles:recent'/);
  assert.match(articles, /noteReading\(progress\) \{[\s\S]*?writeRecentArticle\(\{[\s\S]*?progress:/);
  assert.match(articles, /openRecentArticle\(key\) \{[\s\S]*?this\.pendingResume = \{ key, progress:/);
  assert.match(articles, /applyResume\(\) \{[\s\S]*?window\.scrollTo\(/);
  assert.match(books, /ARTICLE_RECENT_KEY = 'rotakip:articles:recent'/);
  assert.match(books, /dataset\.articleRecent = article\.key/);
  assert.match(books, /this\.manager\.openRecentArticle\(recentArticle\.dataset\.articleRecent\)/);
  assert.match(accountSync, /'rotakip:articles:recent': \{ remote: 'articles-recent'/);
  // Kapak yüzü sabit boyutta çizilip ölçeklenir; küçük büyük harf Türkçe büyütmeyle elle kurulur.
  assert.match(readClient('shared/book-cover.css'), /\.library-cover-face \{[\s\S]*?width: 200px;[\s\S]*?height: 320px;[\s\S]*?transform: scale\(var\(--cover-scale\)\);/);
  assert.match(readClient('shared/book-cover.js'), /toLocaleUpperCase\('tr'\)/);
  // Tefekkür › Dinle › Risale-i Nur aynı kapağı kullanır.
  assert.match(books, /window\.RoTaKipBookCover/);
  assert.match(readClient('features/tefekkur/tefekkur-risale.js'), /RoTaKipBookCover\.create\(\{[^}]*kind: 'risale' \}\)/);
  // Kitap sayfası yoktur: kitaba dokununca kaldığı yerden (yoksa baştan) okuma ekranı açılır.
  assert.doesNotMatch(fragment, /data-view="book"/);
  assert.match(books, /this\.navigate\(target \|\| startRoute\(book\), \{ replace \}\);/);
  assert.match(books, /goToPage\(page, block, footnote\) \{\s*const reader = this\.reader;\s*if \(!reader\.book\) return Promise\.resolve\(\);/);
  // Kur'an, Cevşen ve Tesbihat da Risale gibi dikey akan sayfalarla okunur.
  assert.match(books, /loadPageBatch\(book, from, count\) \{\s*return book\.kind === 'kuran' \? this\.loadKuranPages\(book, from, count\)/);
  assert.match(books, /goToMushafPage\(page\) \{\s*return this\.goToPage\(page, null\);/);
  assert.doesNotMatch(books, /openSure|openMushafPage|kuranNavigation|data-book-mushaf-page/);
  assert.match(books, /window\.RoTaKipBookRisale\.render\(block, layout, appendMixedText\)/);
  assert.match(books, /window\.RoTaKipBookRisale\.open\(this, footnote, appendMixedText\)/);
  assert.match(styles, /\.book-footnote::before\s*\{\s*content: '\(Hâşiye\)'/);
  assert.match(styles, /\.library-reader \.book-footnote\s*\{[^}]*text-decoration: underline/);
  assert.match(styles, /\.book-footnote-sheet\.rk-sheet\s*\{[^}]*transform: translateY\(-100%\)/);
  assert.match(drawer, /api\.go\(entry\.target\)/);
  assert.match(drawer, /aria-expanded/);
  assert.match(tools, /library\.goToPage\(here\.page, here\.step \? here\.step - 1 : null, here\.footnote\)/);
  assert.match(tools, /library\.goToMushafPage\(here\.page\)/);
  assert.match(accountSync, /'rotakip:books:marks': \{ remote: 'books-marks'/);
  assert.match(accountSync, /'rotakip:books:time': \{ remote: 'books-time'/);
  assert.match(accountSync, /'rotakip:books:favorites': \{ remote: 'books-favorites'/);
  assert.match(accountSync, /'rotakip:books:collections': \{ remote: 'books-collections'/);
  // Toplama adlı toplamalara girer, işaretten ayrı bir bayrakla gösterilir ve kitap menüsünde sekmesi vardır.
  const collections = readClient('features/articles/book-collections.js');
  assert.match(collections, /type: 'collection', collections: \[\.\.\.selected\]/);
  assert.match(collections, /Toplamaya ekle/);
  assert.match(readClient('features/articles/book-selection.js'), /className: 'is-collection'/);
  assert.match(readClient('features/articles/book-selection.js'), /className: 'is-note'/);
  assert.match(books, /const POSITIONS_KEY = 'rotakip:books:positions';/);
  assert.match(accountSync, /'rotakip:books:positions': \{ remote: 'books-positions'/);
  // Önceki sayfalar düğmesiz yüklenir: üst uç görünür olunca.
  assert.doesNotMatch(fragment + books, /data-book-previous|'Önceki sayfalar'\)/);
  assert.match(books, /else if \(entry\.target === top\) this\.loadPreviousPages\(\);/);

  // Koleksiyonlar ortak paneli kullanır, kitabın fihristi okuyucuya ait yan menüdedir.
  assert.doesNotMatch(fragment, /id="libraryBookSheet"/);
  assert.match(tools, /present\(drawer\);\s*drawer\.open\(\)/);
  assert.match(books, /this\.openLibrarySheet\(\{\s*title: collection\.title,[\s\S]*?className: 'library-collection-sheet',\s*onOpened: sheet => this\.fillCollectionSheet\(collection, sheet\)/);
  assert.match(styles, /\.library-collection-sheet\s*\{[^}]*height: min\(78dvh, 640px\);/);
  // Kitaplar gizliyken yerleşir, belirme ondan sonra başlar; yoksa kare atlar ve panel titrer gibi görünür.
  assert.match(books, /sheet\.reveal\(\(\) => sheet\.body\.replaceChildren\(books\.length/);
  assert.match(readClient('shared/bottom-sheet.js'), /reveal\(\(\) => options\.onOpened\(api\)\)/);
  // Panel animasyonu Android WebView'da takılmasın: dokunmatikte sayfa overflow ile kilitlenmez, zemin rengi canlandırılmaz.
  const sheetStyles = readClient('shared/bottom-sheet.css');
  assert.match(sheetStyles, /@media \(hover: hover\) and \(pointer: fine\)\s*\{\s*body\.rk-sheet-open\s*\{\s*overflow: hidden;/);
  assert.equal(sheetStyles.match(/body\.rk-sheet-open/g).length, 1);
  assert.doesNotMatch(sheetStyles, /transition:[^;]*background/);
  // Dokunulan kartın zemin geçişi panelle aynı anda çalışmaz; kapanış da yumuşak başlar.
  assert.match(readClient('features/articles/books.css'), /@media \(hover: hover\) \{\s*\.library-collection \{\s*transition: background-color[^}]*\}\s*\.library-collection:hover \{/);
  assert.match(sheetStyles, /--sheet-slide: 0\.32s cubic-bezier\(0\.4, 0, 0\.6, 1\)/);
  assert.match(books, /window\.RoTaKipBottomSheet\.open\(\{\s*\.\.\.options,\s*onClose: \(\) => this\.hideSheet\(sheet, \{ stepBack: true \}\)/);
  assert.match(tools, /library\.trackSheet\(sheet\)/);
  assert.match(books, /this\.articlesPanel\?\.addEventListener\('click', event => manager\.handlePageClick\(event\)\);/);
  assert.match(articles, /handlePageClick\(event\) \{/);

  // Okuma ekranı ayarları ve `?kitap=` yönlendirmesi.
  assert.match(fragment, /data-view="book-reader"[\s\S]*?data-book-toc[\s\S]*?data-book-settings[\s\S]*?data-reader-tool="tabs"[\s\S]*?id="libraryReaderSettings"[\s\S]*?data-book-theme="gece"[\s\S]*?data-book-translation[\s\S]*?id="libraryReaderBody"/);
  assert.match(fragment, /class="book-foot"[\s\S]*?data-reader-minutes[\s\S]*?class="book-jump"[\s\S]*?Hızlı lügat[\s\S]*?Renkli cümle/);
  // Kur'an ve Cevşen görünümü Aa menüsünde değil, Fihrist'in üstündeki düğmededir (book-view.js).
  assert.doesNotMatch(fragment, /data-book-(?:kuran|cevsen)-view/);
  assert.match(fragment, /class="book-shortcuts-start">\s*<div class="book-view" hidden>[\s\S]*?class="book-view-menu"[^>]*hidden><\/div>\s*<button[^>]*class="book-view-toggle"[\s\S]*?<\/div>\s*<button[^>]*data-book-toc[\s\S]*?Fihrist/);
  assert.match(books, /this\.viewSwitch\.show\(KURAN_VIEWS, view\);[\s\S]*?const views = evrad\.viewsOf\(book\);\s*if \(views\) this\.viewSwitch\.show\(views, evrad\.cevsenView\(this\.evrad, book\)\);/);
  assert.match(articles, /if \(books && \(params\.has\('kitap'\) \|\| books\.hasSavedRoute\(\) \|\| books\.hasSearchRoute\(\)\)\) return \{ view: 'books' \};/);
  // İşaretlerim / Toplamalarım: ☰ menüsü ve Sayfam kısayolları kitaplık ana sayfasında paneli açar.
  const savedLists = readClient('features/articles/book-saved.js');
  assert.match(savedLists, /ROUTES = \{ isaretlerim: 'marks', toplamalarim: 'collections', lugat: 'glossary' \}/);
  for (const html of [readPublic('fragments/global-overlays.html'), readPublic('fragments/sayfam.html')]) {
    assert.match(html, /href="\/kitaplik\?liste=isaretlerim"[\s\S]*?İşaretlerim[\s\S]*?href="\/kitaplik\?liste=toplamalarim"[\s\S]*?Toplamalarım[\s\S]*?href="\/kitaplik\?liste=lugat"[\s\S]*?Lügat/);
  }
  assert.match(articles, /if \(route\.view === 'books'\) return window\.RoTaKipLibraryBooks\.show\(this, options\);/);
  assert.doesNotMatch(books, /innerHTML/);
  assert.equal((fragment.match(/data-open-library-downloads/g) || []).length, 1);
  assert.match(fragment, /id="libraryCollections"[^>]*><\/div>\s*<!--[^>]*-->\s*<div class="library-home-actions">\s*<button[^>]*data-open-book-shortcuts aria-haspopup="dialog" hidden>[\s\S]*?Kitap kısayolları<\/span>\s*<\/button>\s*<button[^>]*data-open-library-downloads aria-haspopup="dialog" hidden/);
  // Düğme ilk karede kayıtlı duruma göre çizilir; indirmeler sonradan öğrenilince sayfa boyu değişmez.
  assert.match(books, /if \(downloads\.isSupported\(\)\) \{\s*this\.renderDownloadsButton\(\{ animate: false \}\);/);
  assert.match(books, /if \(!downloads\.data\(\)\.ready \|\| !this\.books\.length\) return this\.downloadsButtonState\.complete;/);
  assert.match(fragment, /<span data-downloads-label>Kitapları indir<\/span>\s*<\/button>/);
  assert.match(books, /openDownloads\(\) \{[\s\S]*?for \(const collection of COLLECTIONS\)[\s\S]*?actions\.dataset\.libraryDownload = collection\.key;[\s\S]*?this\.openLibrarySheet\(\{\s*title: this\.downloadsTitle\(\),[^}]*?content\s*\}\);/);
  assert.doesNotMatch(books, /libraryDownload'|data-book-download|data-book-remove|Kitaplar yükleniyor/);
  assert.match(buildScript, /'shared\/bottom-sheet\.css'[\s\S]*?'features\/articles\/books\.css'[\s\S]*?'features\/articles\/book-tools\.css'/);
  assert.match(buildScript, /'shared\/bottom-sheet\.js'[\s\S]*?'shared\/book-downloads\.js', 'features\/articles\/book-offline\.js'[\s\S]*?'features\/articles\/book-glossary-data\.js'[\s\S]*?'features\/articles\/book-glossary\.js'[\s\S]*?'features\/articles\/book-drawer\.js'[\s\S]*?'features\/articles\/book-selection\.js'[\s\S]*?'features\/articles\/book-reading\.js'[\s\S]*?'features\/articles\/book-tools\.js'[\s\S]*?'features\/articles\/books\.js', 'features\/articles\/articles\.js'/);

  const pageStyles = readClient('features/articles/book-kuran.css');
  assert.match(pageStyles, /\.library-mushaf-text \{[^}]*text-align-last: center;/);
  assert.match(pageStyles, /\.library-lafz \{\s*color: var\(--library-holy-color\);/);
  assert.match(buildScript, /'features\/articles\/books\.css', 'features\/articles\/book-kuran\.css'/);
  assert.match(buildScript, /'features\/articles\/book-kuran\.js', 'features\/articles\/book-evrad\.js'[\s\S]*?'features\/articles\/books\.js'/);
  // Tesbihat'ın Kısa/Uzun ve Türkçe/Arapça düğmeleri üst çubuğun alt satırındadır.
  assert.ok(!fragment.slice(fragment.indexOf('id="libraryReaderSettings"'), fragment.indexOf('class="library-tesbihat-control"')).includes('data-evrad'));
  assert.match(fragment, /data-book-toc[\s\S]*?<div class="library-tesbihat-control" hidden>[\s\S]*?data-evrad-length="kisa"[\s\S]*?data-evrad-length="uzun"[\s\S]*?data-evrad-language="tr"[\s\S]*?data-evrad-language="ar"[\s\S]*?<div class="articles-reader-actions">/);
  assert.match(styles, /:is\(\.app-navigation, #scrollToTopBtn\) \{\s*display: none;/);
  assert.match(readClient('features/articles/book-tools.css'), /\.book-foot\s*\{[^}]*position: fixed;/);
  const nativeApp = readClient('shared/native-app.js');
  assert.match(nativeApp, /tabContent\.querySelector\(':scope > \.tab-view-library \.library-reader'\)/);
  assert.match(nativeApp, /attributeFilter: \['hidden', 'data-theme', 'class', 'data-appearance', 'data-brightness'\]/);
  assert.equal((fragment.match(/data-book-theme=/g) || []).length, 11);
  assert.match(fragment, /id="libraryAppearance"[\s\S]*?data-script="latin"[\s\S]*?data-script="arabic"[\s\S]*?data-layout="spacing"[\s\S]*?data-layout="margin"[\s\S]*?data-layout="alignment"[\s\S]*?data-book-auto/);
});

test('Kitaplık panelinin geri dönüşü kabukta gezinme başlatmaz, sonraki geri tuşu normal çalışır', async () => {
  const routes = [];
  const events = new EventTarget();
  const window = {
    addEventListener: events.addEventListener.bind(events),
    location: new URL('https://example.test/kitaplik?kitap=sozler&sayfa=242'),
    history: { state: null, pushState() {}, back() {} },
    setTimeout, clearTimeout, requestAnimationFrame: setImmediate
  };
  // Uygulamada önce kabuk dinlemeye başlar, Kitaplık paketi daha sonra yüklenir.
  const registration = readPublic('app/shell-router.js').match(/window\.addEventListener\('popstate',[\s\S]*?^ {2}\}\);/m);
  assert.ok(registration);
  const context = vm.createContext({
    window, URL, activeLifecycle: null, isSameOkumalarView: () => false,
    navigate: url => routes.push(url.href)
  });
  vm.runInContext(registration[0], context);
  vm.runInContext(readClient('features/articles/book-appearance.js'), context);
  vm.runInContext(readClient('features/articles/book-kuran.js'), context);
  vm.runInContext(readClient('features/articles/book-evrad.js'), context);
  vm.runInContext(readClient('features/articles/books.js'), context);
  const books = window.RoTaKipLibraryBooks;
  books.manager = { currentView: 'book-reader' };
  books.readerBody = {
    isConnected: true, querySelector: () => null, getBoundingClientRect: () => ({ top: -4200 })
  };
  books.tools = { sheetClosed() {}, resetScroll() {} };
  const pop = () => events.dispatchEvent(new Event('popstate'));
  books.trackSheet({ close() {} });
  const closing = books.hideSheet();
  pop();
  assert.equal(books.swallowPop, false);
  await closing;
  books.trackSheet({ close() {} });
  pop();
  assert.equal(books.openSheet, null);
  assert.deepEqual(routes, []);
  window.location.search = '';
  pop();
  assert.deepEqual(routes, ['https://example.test/kitaplik']);
});

test('Android çubukları başlık, sayfa ve Görünüm panelini izler, çıkınca parlaklık sıfırlanır', () => {
  const calls = [];
  const classes = new Set();
  const reader = { hidden: false, dataset: { theme: 'sepya' }, classList: { contains: key => classes.has(key) } };
  let currentReader = reader;
  const tabs = { querySelector: () => currentReader };
  // Okuyucuya girip çıkarken ekranı örten kâğıt: boy değişene kadar durur, sonra kalkar.
  const papers = [];
  // Kâğıdın ekrana çizilmesi: çubuk ancak bundan sonra değişir.
  let paint = null;
  const body = { classList: reader.classList, appendChild: element => papers.push(element) };
  const createElement = () => {
    const element = {
      style: {}, setAttribute() {},
      animate: frames => {
        if (frames.at(-1).opacity === 1) return { finished: { then: done => { paint = done; } } };
        element.fading = true;
        return { finished: { then: done => done() } };
      },
      remove: () => { if (papers.includes(element)) papers.splice(papers.indexOf(element), 1); }
    };
    return element;
  };
  const listeners = {};
  const observers = new Map();
  class MutationObserver {
    constructor(callback) { this.callback = callback; }
    observe(target) { observers.set(target, this); }
    disconnect() {
      for (const [target, observer] of observers) if (observer === this) observers.delete(target);
    }
  }
  const SystemBarsTheme = { async setTheme(theme) { calls.push({ ...theme }); } };
  const timers = [];
  const palette = { '--book-surface': '#ffffff', '--library-reader-bg': '#f3e7cf', '--book-panel': '#f4f4f5' };
  vm.runInNewContext(readClient('shared/native-app.js'), {
    window: {
      Capacitor: { isNativePlatform: () => true, Plugins: { SystemBarsTheme } },
      addEventListener: (type, listener) => { listeners[type] = listener; }, removeEventListener: type => { delete listeners[type]; },
      requestAnimationFrame: callback => callback(), matchMedia: () => ({ matches: false }),
      setTimeout: callback => timers.push(callback), clearTimeout: id => { if (id) timers[id - 1] = null; }
    },
    document: { documentElement: { dataset: {} }, body, getElementById: () => tabs, createElement, addEventListener() {} },
    getComputedStyle: () => ({ getPropertyValue: key => palette[key] }),
    navigator: {}, MutationObserver, performance
  });
  const light = { dark: false, color: '#f4f4f9', statusColor: '#f4f4f9', brightness: 0, bookReader: false };
  const cream = { dark: false, color: '#f3e7cf', statusColor: '#ffffff', brightness: 0, bookReader: true };
  assert.deepEqual(calls, [cream]);
  classes.add('is-quiet');
  observers.get(reader).callback();
  // Kaydırma sırasındaki hızlı geçişlerde pencere zemini değiştirilmez; yalnız durulunca bir kez uygulanır.
  assert.deepEqual(calls, [cream]);
  timers.splice(0).forEach(callback => callback?.());
  assert.deepEqual(calls.at(-1), { ...cream, statusColor: cream.color });
  classes.delete('is-quiet');
  reader.dataset.appearance = 'open';
  reader.dataset.brightness = '64';
  observers.get(reader).callback();
  assert.deepEqual(calls.at(-1), { ...cream, color: '#f4f4f5', brightness: 64 });
  delete reader.dataset.appearance;
  palette['--book-surface'] = '#24262a';
  palette['--library-reader-bg'] = '#101010';
  classes.add('is-dark');
  reader.dataset.theme = 'siyah';
  observers.get(reader).callback();
  assert.deepEqual(calls.at(-1), { dark: true, color: '#101010', statusColor: '#24262a', brightness: 64, bookReader: true });
  assert.equal(papers.length, 0);
  reader.hidden = true;
  observers.get(reader).callback();
  assert.equal(papers.length, 1);
  assert.equal(papers[0].style.background, '#101010');
  assert.ok(!papers[0].fading);
  // Kâğıt çizilmeden çubuk geri getirilmez; önceki sayfa kaymış görünmesin.
  assert.equal(calls.length, 4);
  paint();
  assert.equal(calls.length, 5);
  assert.ok(!papers[0].fading);
  listeners.resize();
  assert.equal(papers.length, 0);
  currentReader = null;
  observers.get(tabs).callback();
  assert.equal(observers.has(reader), false);
  classes.add('videos-shorts-view');
  observers.get(body).callback();
  classes.delete('videos-shorts-view');
  observers.get(body).callback();
  assert.deepEqual(calls.slice(4), [light, { ...light, dark: true, color: '#3f3f3f', statusColor: '#3f3f3f' }, light]);
});

test('makaleler uygulama içinde okunur: ?makale=<slug> okuma görünümü, internetsiz paket', () => {
  const articles = readPublic('fragments/library.html');
  const script = readClient('features/articles/articles.js');
  const styles = readClient('features/articles/articles.css');
  const worker = readPublic('offline-worker.js');

  // Üçüncü görünüm: sabit çubuk (geri, yazı boyutu, kaydet, paylaş, ilerleme), kapak, başlık, metin, kaynak.
  assert.match(articles, /data-view="category"[\s\S]*?data-view="article"[\s\S]*?class="articles-reader-bar"[\s\S]*?data-back[\s\S]*?data-reader-font[\s\S]*?data-reader-save[\s\S]*?data-reader-share[\s\S]*?id="articlesReaderFontMenu"[\s\S]*?data-reader-font-step="-1"[\s\S]*?data-reader-font-step="1"[\s\S]*?id="articlesReaderProgress"/);
  assert.match(articles, /id="articlesReaderTitle"[\s\S]*?id="articlesReaderContent"[\s\S]*?id="articlesReaderSource"/);
  assert.doesNotMatch(articles, /articlesReaderMore/);
  assert.doesNotMatch(articles, /data-view="article"[\s\S]*?app-page-header/);

  // Kart tıklaması makaleyi başka sekmede açmaz; okuma görünümü sekme içinde açılır.
  assert.match(script, /readRoute\(\)[\s\S]*?get\('makale'\)/);
  assert.match(script, /\/api\/articles\/\$\{encodeURIComponent\(key\)\}/);
  assert.match(script, /const open = \(\) => \{\s*if \(readable\) this\.openArticle\(article\);/);
  // Metin HTML olarak değil, paragraf paragraf textContent ile çizilir.
  assert.match(script, /paragraph\.textContent = String\(text\)/);
  assert.doesNotMatch(script, /reader\.content\.innerHTML/);
  assert.match(script, /keepVisibleInTab: true/);

  assert.match(styles, /\.articles-reader-content p\s*\{[^}]*white-space:\s*pre-line;/);
  assert.match(styles, /\.articles-reader-bar\s*\{[^}]*position:\s*sticky;[^}]*top:\s*-1px;/);

  // Uygulama açılışında yalnız ön hazırlık yapılır. Tam metin paketi Kitaplık'tan istenir.
  assert.match(worker, /const ARTICLES_OFFLINE_URL = '\/api\/articles\/offline';/);
  assert.doesNotMatch(worker, /OFFLINE_DATA_URLS = \[[^\]]*ARTICLES_OFFLINE_URL/);
  assert.match(worker, /collection === 'makaleler' \? downloadArticles\(progress\)/);
  assert.match(worker, /handleArticleDetail\(request, articleDetail\[1\]\.toLowerCase\(\)\)/);
});

test('makaleler kategori sayfası hazır olunca efektle açılır; makaleler önceden hazırlanır ve kaydırdıkça yüklenir', () => {
  const script = readClient('features/articles/articles.js');
  const styles = readClient('features/articles/articles.css');

  // Sekme açılırken (arka planda ısıtılırken de) her kategorinin ilk makaleleri tek istekle alınır.
  assert.match(script, /this\.loadPreview\(\)\.catch[\s\S]*?this\.render\(this\.readRoute\(\), \{ animate: false \}\);[\s\S]*?this\.schedulePreparation\(\)/);
  assert.match(script, /\/api\/articles\/preview\?perCategory=\$\{PREVIEW_PER_CATEGORY\}/);
  assert.match(script, /async prepareContent\(\)[\s\S]*?connectionAllowsPreparation\(\)[\s\S]*?preloadImage/);
  // Kategori başlığı hemen açılır; makaleler hazır olana kadar container içinde üç noktalı yükleme animasyonu görünür.
  assert.match(script, /\brender\(route, options = \{\}\)[\s\S]*?this\.showCategoryLoading\(route\.category, options\);[\s\S]*?return this\.fillCategory\(route\.category, sequence\)/);
  assert.match(script, /showCategoryLoading\(category, options\)[\s\S]*?this\.container\.replaceChildren\(this\.createLoader\(\)\)[\s\S]*?this\.setView\('category', options\)/);
  assert.match(script, /async fillCategory\(category, sequence\)[\s\S]*?await this\.ensureCategory\(category\)[\s\S]*?await this\.waitForImages\(entry\.articles\)[\s\S]*?this\.showCategoryContent\(entry\)/);
  assert.doesNotMatch(script, /await this\.render\(/);
  assert.match(styles, /\.articles-loader\s*\{[^}]*animation:\s*articles-loader-in[^}]*0\.15s/s);
  assert.match(styles, /\.articles-loader span\s*\{[^}]*border-radius:\s*50%;[^}]*animation:\s*articles-loader-dot/s);
  // Makale sayısı başlığın sağında, parantez içinde ve yeşil değil nötr renkte yazar.
  assert.match(script, /\(\$\{total\} içerik\)/);
  // Kategori sayfasının açılışı etkinlik kaydına yazılır.
  assert.match(script, /action: 'makaleler_kategori_görüntüleme',\s*view: 'category',\s*section: slug/);
  assert.match(script, /if \(options\.log !== false\) logCategoryView\(/);
  assert.match(script, /log: false \}\)/);
  assert.match(styles, /\.articles-category-count\s*\{[^}]*color:\s*#6c757d;/s);
  assert.match(script, /classList\.add\('is-entering'\)/);
  assert.match(script, /prefersReducedMotion\(\)/);
  // Kalan makaleler IntersectionObserver ile sayfalı istenir.
  assert.match(script, /new IntersectionObserver[\s\S]*?this\.loadMore\(\)/);
  assert.match(script, /fetchPage\(category, entry\.articles\.length, PAGE_SIZE\)/);
  // Kategori URL'de saklanır ve sekme dönüşte görünmeden hazırlanır.
  assert.match(script, /\?kategori=\$\{encodeURIComponent/);
  assert.match(script, /prepareBeforeReveal: true/);
  assert.match(styles, /\.articles-view\.is-entering\s*\{[^}]*animation:\s*articles-view-enter[^}]*backwards/s);
  assert.match(styles, /\.article-card\.is-entering\s*\{[^}]*animation:[^}]*backwards;[^}]*animation-delay:\s*calc\(var\(--card-index, 0\) \* 70ms\)/s);
  assert.match(styles, /prefers-reduced-motion:\s*reduce[\s\S]*?\.article-card\.is-entering[\s\S]*?animation:\s*none;/);
});

test('global sekmeler ilk geçişten önce içerikleriyle birlikte arka planda hazırlanır', () => {
  const router = readPublic('app/shell-router.js');
  const articles = readClient('features/articles/articles.js');
  assert.match(router, /const backgroundViewRoot = document\.createElement\('div'\)/);
  assert.match(router, /function warmGlobalTab\(route\)[\s\S]*?backgroundViewRoot\.appendChild\(view\)[\s\S]*?await initGlobalTab\(route\)[\s\S]*?lifecycleCache\.set\(view, lifecycle\)/);
  assert.match(router, /function prepareGroupTab\(route\)[\s\S]*?resolveGroupContext\(route\.groupId\)[\s\S]*?getView\(route\)[\s\S]*?loadGroupData\(context\)/);
  assert.match(router, /target\.requiresGroup[\s\S]*?resolveRoute\(getRememberedReadingPath\(\)\)[\s\S]*?if \(!rememberedRoute\?\.groupId\) return;[\s\S]*?prepareGroupTab\(rememberedRoute\)/);
  assert.match(router, /function preloadOkumalarAssets\(\)[\s\S]*?OKUMALAR_BACKGROUND_ASSETS[\s\S]*?preloadBundle\(fileName, 'script'\)[\s\S]*?preloadBundle\(fileName, 'style'\)/);
  assert.match(router, /if \(!route\.requiresGroup && !isInitialNavigation && !hasReadyCachedView\(route\)\)[\s\S]*?await warmGlobalTab\(route\)/);
  assert.match(router, /const isFirstWarmActivation = warmedViews\.delete\(activeView\)/);
  // Arka planda başka bir adreste hazırlanan sekme ilk açılışta da yeniden senkronlanır (?bolum=... kaybolmaz).
  assert.match(router, /const warmUrl = currentUrlKey\(\);[\s\S]*?warmedUrls\.set\(view, warmUrl\)/);
  assert.match(router, /isFirstWarmActivation = warmedViews\.delete\(activeView\) && warmedUrls\.get\(activeView\) === currentUrlKey\(\)/);
  assert.match(articles, /this\.ready = this\.init\(\)/);
  assert.match(articles, /async init\(\)[\s\S]*?await window\.articlesManager\.ready/);
  // Sekmeler birer birer, kişi ekrana dokunmuyorken hazırlanır; ilk yerleşimleri de önceden ölçülür.
  assert.match(router, /for \(const name of order\) \{[\s\S]*?if \(sequence !== navigationSequence\) return;[\s\S]*?WARMUP_STEP_MAX_MS[\s\S]*?await waitForQuiet\(\)/);
  assert.match(router, /await waitForQuiet\(\);\s*measureBackgroundView\(view\)/);
});

test('sekme değişirken eski sayfa solar, yenisi görünmeden çizilip sonra belirir', () => {
  const router = readPublic('app/shell-router.js');
  // Dokunuşta eski sayfa başa sıçramaz: kaydırma ve sekmenin bırakılması solma bitince yapılır.
  assert.match(router, /if \(leaving\) \{\s*await leaving\.finished;\s*if \(sequence !== navigationSequence\) return;\s*releaseCurrentTab\(\);/);
  // Geri/ileri tuşunda tarayıcının geri yüklediği konum korunur: eski sayfa beklemeden kalkar.
  assert.match(router, /changesTab && !options\.fromPopState \? leaveActiveTab\(\) : null/);
  assert.match(router, /classList\.add\('is-staged'\);\s*await waitForSteadyFrames\(TAB_STEADY_FRAMES\)/);
  assert.match(readClient('shell/shell.css'), /\.tab-view\.is-staged:not\(\.visible\)\s*\{[^}]*opacity:\s*0\.01;[^}]*visibility:\s*visible;/);
});

test('grup dizini shell içinde önbellekte tutularak sekmeler arasında yeniden yüklenmez', () => {
  const router = readPublic('app/shell-router.js');
  const navigation = readPublic('app/navigation.js');
  const routes = readPublic('app/route-config.js');
  const directoryHtml = readPublic('fragments/gruplar.html');
  const directory = readClient('features/group-directory/group-directory.js');
  const directoryStyles = readClient('features/group-directory/group-directory.css');
  const managementStyles = readClient('features/readings/group-management.css');

  assert.match(routes, /name: 'groups',[\s\S]*?fragment: '\/fragments\/gruplar\.html'[\s\S]*?groups-directory\.min\.js[\s\S]*?groups-directory\.min\.css/);
  assert.doesNotMatch(router, /createGroupDirectoryView|new DOMParser\(\)/);
  assert.match(router, /const viewPromise = createFragmentView\(route\.fragment, route\.name\)/);
  assert.match(directoryHtml, /class="main-container"[\s\S]*?id="groupsList"/);
  // Aramanın altındaki satır grup davet linkiyle katılır; grup kurmak sağ alttaki yüzen düğmeyle açılır.
  assert.match(directoryHtml, /class="search-container"[\s\S]*?<button type="button" id="openCreateGroupBtn" class="groups-invite-row"[\s\S]*?fa-link[\s\S]*?<strong>Davet linkim var<\/strong>/);
  assert.match(directoryHtml, /<header class="app-page-header">[\s\S]*?id="groupsCompetitionsButton" class="app-page-header-action" data-header-hint="groups-competitions"[\s\S]*?fa-trophy[\s\S]*?>Yarışmalar<[\s\S]*?<\/header>/);
  assert.match(directoryHtml, /id="openGroupCreateFab" class="create-group-fab"[\s\S]*?Grup kur/);
  assert.doesNotMatch(directoryHtml.match(/<header class="app-page-header">[\s\S]*?<\/header>/)[0], /openCreateGroupBtn|openGroupCreate/);
  assert.match(directory, /openCreateGroupBtn\.addEventListener\('click', \(\) => this\.openInviteCodeSheet\(\)\)[\s\S]*?openGroupCreateFab\?\.addEventListener\('click', \(\) => this\.openCreateGroup\(\)\)/);
  // "Grup kur" Sayfam'daki ile aynı alttan açılan paneli kullanır; eski grup kurma penceresi yoktur.
  assert.match(directory, /openCreateGroup\(\) \{\s*window\.RoTaKipSayfamCreateGroup\?\.open\(\);/);
  assert.doesNotMatch(directoryHtml, /createGroupModal|groupsDirectoryReadyImagesModal|adminAvatarModal/);
  assert.match(fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8'), /'groups-directory'[\s\S]*?features\/sayfam\/sayfam\.css[\s\S]*?features\/sayfam\/sayfam-create-group\.js/);
  assert.match(directory, /openInviteCodeSheet\(\) \{\s*window\.RoTaKipInviteCode\?\.open\(\);/);
  const membership = readClient('shared/group-membership.js');
  assert.match(membership, /request\('GET', `\/api\/group-link\/\$\{encodeURIComponent\(code\)\}`\)[\s\S]*?request\('POST', '\/api\/group-link\/join', \{ code \}\)[\s\S]*?goToGroup\(result\.groupId\)/);
  assert.match(membership, /window\.RoTaKipInviteCode = \{ open: \(\) => openLinkCode\(\) \}/);
  assert.match(directoryStyles, /@media \(max-width:\s*768px\)\s*\{\s*\.create-group-fab\s*\{[^}]*bottom:\s*calc\(59px \+ env\(safe-area-inset-bottom, 0px\) \+ 14px\)/);
    assert.doesNotMatch(directoryHtml, /<!DOCTYPE|<html(?:\s|>)|<head(?:\s|>)|<body(?:\s|>)|id="appNavigation"|<script(?:\s|>)|class="site-footer"/i);
  assert.match(router, /activeView && activeView !== view\) activeView\.remove\(\)/);
  assert.match(router, /isPreparingGroupsFirstLoad = route\.name === 'groups' && !lifecycleCache\.has\(view\)[\s\S]*?classList\.toggle\('is-preparing-return', isPreparingGroupsFirstLoad\)[\s\S]*?tabContent\.appendChild\(view\)/);
  assert.match(router, /groups: window\.RoTaKipGroupsTab[\s\S]*?prepareBeforeReveal: false[\s\S]*?!view\?\.isConnected[\s\S]*?new MutationObserver[\s\S]*?view\.isConnected[\s\S]*?disableStyles\(\)/);
  assert.match(router, /async resume\(\)[\s\S]*?detachObserver\?\.disconnect\(\)[\s\S]*?link\.disabled = false[\s\S]*?await lifecycle\?\.resume\?\.\(\)/);
  assert.match(router, /const routeStyleLinks = await loadBundleStyles\(ROUTE_ASSETS\[route\.name\]\.styles\)[\s\S]*?route\.name === 'groups'[\s\S]*?link\.disabled = false[\s\S]*?await activateView\(route(?:, null, \{ keepVisible \})?\)/);
  // Videolar gibi kendi içinde gezinen sekmelerde görünüm gizlenip yeniden açılmaz (sekme girişi efekti oynamaz).
  assert.match(router, /keepVisible = !isInitialNavigation[\s\S]*?keepVisibleInTab === true;[\s\S]*?activateView\(route, null, \{ keepVisible \}\)/);
  assert.match(router, /if \(!options\.keepVisible\) view\.classList\.remove\('visible'\)/);
  assert.match(router, /if \(!keepVisible\) activeView\.classList\.add\('is-preparing-return'\)/);
  assert.match(readClient('features/videos/videos-tab.js'), /keepVisibleInTab: true/);
  assert.match(readClient('shell/shell.css'), /\.tab-view\.is-preparing-return\s*\{[^}]*visibility:\s*hidden/s);
  assert.match(router, /window\.navigateRoTaKip = \(path, \{ historyState \} = \{\}\) => \{\s*const url = new URL\(path, window\.location\.origin\);\s*if \(isSameOkumalarView\(url\)\) return window\.RoTaKipOkumalarSections\.navigate\(url\);\s*return navigate\(url, \{ historyState \}\);/);
  assert.match(router, /history\.pushState\(options\.historyState \|\| \{\}, ''/);
  // Aynı grubun Okumalar görünümünde yalnız ?bolum değişirse sekme yeniden kurulmaz (yükleyici gösterilmez).
  assert.match(router, /function isSameOkumalarView\(url\)[\s\S]*?activeRouteName !== 'okumalar'[\s\S]*?privateGroupAccess[\s\S]*?route\.groupId === mountedGroupId/);
  assert.match(router, /addEventListener\('popstate', event => \{[\s\S]*?if \(isSameOkumalarView\(url\)\) \{\s*window\.RoTaKipOkumalarSections\.syncFromUrl\(\);\s*return;\s*\}\s*navigate\(url, \{ fromPopState: true \}\);/);
  assert.match(router, /window\.refreshRoTaKipRoute = \(\) => navigate\(new URL\(window\.location\.href\), \{ fromPopState: true \}\)/);
  assert.match(navigation, /route\.navigationName \|\| route\.name/);
  assert.doesNotMatch(navigation, /missingGroup === 'true'/);
  assert.match(directory, /function navigateFromGroupDirectory\(path\)[\s\S]*?window\.navigateRoTaKip\(path\)/);
  assert.equal((directory.match(/navigateFromGroupDirectory\(`\/grup\//g) || []).length, 1);
  // Satırda düğme yoktur: satırın tamamı grubu açar; katılma seçenekleri grup sayfasındadır.
  assert.match(directory, /openGroup\(groupId\) \{\s*navigateFromGroupDirectory\(`\/grup\/\$\{encodeURIComponent\(groupId\)\}\/`\)/);
  assert.doesNotMatch(directory, /view-group-btn|login-group-btn|join-group-btn|getJoinButtonHtml|updateGroupButton/);
  assert.match(directory, /bandHtml\('Gruplarım', this\.unitSwitchHtml\(\)\)[\s\S]*?`Sıralama · \$\{/);
  // Sıralama: /api/groups/ranking, üye sayısı dilimi + birim (dakika/sayfa ayrı), sayfa başı 50 + "Daha fazla yükle".
  assert.match(directory, /fetch\(`\/api\/groups\/ranking\?\$\{params\}`\)/);
  assert.match(directory, /PAGE_SIZE: 50/);
  assert.match(directory, /getElementById\('groupsLoadMore'\)\?\.addEventListener\('click', \(\) => this\.loadRanking\(\)\)/);
  assert.match(directoryHtml, /id="groupsSizeFilters"[\s\S]*?data-size="4"[^>]*>4 kişilik<[\s\S]*?data-size="16"[\s\S]*?data-size="30"[\s\S]*?data-size="more"[^>]*>Daha fazla</);
  assert.match(directory, /data-unit="\$\{unit\}"/);
  assert.match(directory, /if \(row\.authority === 'admin'\) meta\.push\('Yönetici'\)/);
  assert.equal((directory.match(/amount: item\.monthStats\?\.total/g) || []).length, 2);
  assert.match(directoryStyles, /\.groups-row\s*\{[^}]*grid-template-columns:\s*30px 52px minmax\(0, 1fr\) auto/s);
  assert.match(directoryHtml, /id="groupsGuestGuide"[^>]*hidden[\s\S]*?Gruplara hoş geldiniz[\s\S]*?Gruba katıl[\s\S]*?Davet linkim var[\s\S]*?id="groupsGuestGuideAck"/);
  assert.match(directory, /closest\('\.groups-row\[data-group-id\]'\)[\s\S]*?this\.openGroup\(row\.dataset\.groupId\)/);
  assert.match(fs.readFileSync(path.join(projectRoot, 'src', 'server', 'modules', 'auth', 'auth.routes.js'), 'utf8'),/groupMonthStatsService[\s\S]*?getGroupMonthStats\(group\.groupId\)[\s\S]*?monthStats\s*\};/);
  assert.doesNotMatch(directoryHtml, /joinGroupModal|joinAvatarModal|✨/);
  assert.doesNotMatch(directory, /groups-directory-avatar-item/);
  assert.match(managementStyles, /\.group-image-actions \.ok-btn,/);
  assert.doesNotMatch(managementStyles, /^\.ready-images-btn/m);
  assert.doesNotMatch(managementStyles, /ready-images-modal|\.avatar-item\b/);
  assert.doesNotMatch(directoryStyles, /ready-images-modal|groups-directory-avatar-(?:grid|item)/);
  const directoryClassNames = collectCssClasses(directoryStyles);
  const managementClassNames = collectCssClasses(managementStyles);
  const sharedFeatureClassNames = [...directoryClassNames]
    .filter(className => managementClassNames.has(className))
    .sort();
  assert.deepEqual(sharedFeatureClassNames, []);
  const commonOverlayIds = new Set(collectIds(readPublic('fragments/common-overlays.html')));
  const sharedDirectoryOverlayIds = collectIds(directoryHtml)
    .filter(id => commonOverlayIds.has(id));
  assert.deepEqual(sharedDirectoryOverlayIds, []);
  assert.match(router, /function getViewCacheKey\(route\)[\s\S]*?route\.name === 'okumalar'[\s\S]*?return 'okumalar'/);
  assert.match(router, /const okumalarStyleLinks = new Set\(\)[\s\S]*?function setOkumalarStylesEnabled\(enabled\)[\s\S]*?link\.disabled = !okumalarStylesEnabled/);
  assert.match(router, /async function loadOkumalarStyles\(fileNames\)[\s\S]*?loadBundleStyles\(fileNames\)[\s\S]*?okumalarStyleLinks\.add\(link\)/);
  assert.match(router, /activeLifecycle = null;[\s\S]*?if \(route\.requiresGroup\) setOkumalarStylesEnabled\(true\);[\s\S]*?configureNavigation/);
  assert.match(router, /function waitForStyleApplication\(styleLinks\)[\s\S]*?requestAnimationFrame\(\(\) => window\.requestAnimationFrame\(resolve\)\)/);
  assert.match(router, /criticalStyleLinks[\s\S]*?await waitForStyleApplication\(criticalStyleLinks\)[\s\S]*?await activateView\(route, preparedView\)/);
  assert.match(router, /if \(!groupViewPrepared\)[\s\S]*?await activateView\(route(?:, null, \{ keepVisible \})?\);[\s\S]*?if \(sequence !== navigationSequence\) return;[\s\S]*?setOkumalarStylesEnabled\(false\)/);
  assert.doesNotMatch(router, /activeLifecycle = null;\s*setOkumalarStylesEnabled\(route\.requiresGroup\)/);
  // Davet karşılama formundaki Avatar Seç penceresi ortak shell stilini kullanır; yönetim CSS'i yüklenmez.
  assert.match(router, /const criticalStyles = \['group-common\.min\.css', \.\.\.ROUTE_ASSETS\[route\.name\]\.styles\][\s\S]*?loadOkumalarStyles\(criticalStyles\)/);
  assert.match(router, /loadAssetGroup[\s\S]*?loadOkumalarStyles\(assets\.styles\)/);
  assert.match(router, /function resetOkumalarViewForGroup\(nextGroupId\)[\s\S]*?RoTaKipCetele\?\.reset\(nextGroupId\)[\s\S]*?viewCache\.get\('okumalar'\)[\s\S]*?lifecycleCache\.delete\(okumalarView\)[\s\S]*?groupWarmups\.clear\(\)/);
  assert.match(router, /if \(route\.requiresGroup\) resetOkumalarViewForGroup\(route\.groupId\)/);
  assert.match(router, /const groupChanged = Boolean\(mountedGroupId && mountedGroupId !== route\.groupId\)[\s\S]*?resetRoTaKipGroupBootstrap\?\.\(route\.groupId\)/);
  assert.match(router, /window\.invalidateRoTaKipGroupCache = function[\s\S]*?invalidateGroupContext\(groupId\)[\s\S]*?groupWarmups\.clear\(\)[\s\S]*?leavesMountedGroup[\s\S]*?invalidateRoTaKipGroupCache\(mountedGroupId\)/);
  assert.match(router, /applyResolvedGroupContext\?\.\(context\)[\s\S]*?globalDataStore\.replaceData\(route\.groupId, data\)/);
  assert.doesNotMatch(router, /mountedGroupId && mountedGroupId !== route\.groupId\)[\s\S]{0,100}?window\.location\.assign/);
  assert.match(readClient('features/groups/group-bootstrap.js'), /window\.resetRoTaKipGroupBootstrap = function[\s\S]*?window\.rotakipGroupBootstrapPromise = null[\s\S]*?options\.preserveSession !== true[\s\S]*?LocalStorageManager\.logoutUser\(\)/);
  assert.match(readClient('features/groups/group-bootstrap.js'), /window\.applyResolvedGroupContext = function[\s\S]*?LocalStorageManager\.loginUser\([\s\S]*?LocalStorageManager\.logoutUser\(\)[\s\S]*?syncGroupManagementVisibility/);
  assert.match(readClient('features/groups/group-bootstrap.js'), /replaceData\(groupId, data\)[\s\S]*?this\.groupId = groupId[\s\S]*?this\._rebuildIndexes\(\)/);
  // Katılma istekleri hesaba bağlıdır (Sayfam); cihazdaki eski istek kayıtları yalnız temizlenir.
  assert.match(directory, /clearLegacyKeys\(\) \{[\s\S]*?'jointogroups'[\s\S]*?localStorage\.removeItem\(key\)/);
  assert.match(directory, /window\.RoTaKipGroupsTab = \{[\s\S]*?async init\(\) \{\s*await initializeGroupDirectory\(\);\s*openCreateFromUrl\(\);[\s\S]*?resume\(\)[\s\S]*?destroy\(\)/);
  assert.match(directory, /render\(\) \{\s*const list = document\.getElementById\('groupsList'\);\s*if \(!list\) return;/);
  assert.match(directory, /async refreshForResume\(\)[\s\S]*?resumeRefreshPromise[\s\S]*?MembershipStore\.refresh\(\)[\s\S]*?this\.loadRanking\(\{ reset: true \}\)/);
  assert.match(directory, /groupsPageInstance = new GroupsPage\(\)[\s\S]*?await groupsPageInstance\.ready/);
  assert.match(directory, /async resume\(\)\s*\{[\s\S]*?await groupsPageInstance\?\.refreshForResume\(\)/);
  assert.match(directory, /^\(\(\) => \{[\s\S]*?\}\)\(\);\s*$/);
  assert.doesNotMatch(router, /iframe|groupsDirectoryFrame|postMessage/);
  assert.doesNotMatch(directoryStyles, /groups-directory-embedded|\.app-navigation/);
  assert.match(directoryStyles, /\.tab-view-groups,[\s\S]*?\.tab-view-groups \*[\s\S]*?box-sizing:\s*border-box/);
  assert.match(readClient('shell/shell.css'), /\.tab-view-groups \.group-avatar-image\s*\{[^}]*width:\s*50px;[^}]*height:\s*50px;[^}]*object-fit:\s*cover;/s);
});

test('eski kişiye özel davet karşılaması (?quick-login&invite=) kaldırılmıştır', () => {
  const router = readPublic('app/shell-router.js');
  const bootstrap = readClient('features/groups/group-bootstrap.js');

  assert.doesNotMatch(router, /isInviteOnboarding|quick-login|inviteOnboarding/);
  assert.match(router, /async function initOkumalarTab\(\) \{\s*await loadOkumalarStyles/);
  assert.doesNotMatch(bootstrap, /getInviteParams|verify-invite|showWelcomeInviteModal|groupsAuthLoginModal|isPrivateGroupAccessModal/);
  // Gizli grup: girişsiz kişiye giriş kapısı, üye olmayan hesaba katılma paneli açılır.
  assert.match(bootstrap, /group\.visibility === 'private'[\s\S]*?RoTaKipGroupMembership\.openJoin[\s\S]*?RoTaKipAuthGate\?\.open\(\)/);
});

test('Videolar sekmesi akış, izleme, Shorts ve Hesabım bölümlerinden oluşur; modal kullanmaz', () => {
  const fragment = readPublic('fragments/videos.html');
  ['feed', 'watch', 'shorts', 'library'].forEach(view => {
    assert.match(fragment, new RegExp(`class="videos-view" data-view="${view}"`));
  });
  assert.match(fragment, /data-section="feed" href="\/videolar"[\s\S]*?data-section="shorts" href="\/videolar\?bolum=shorts"[\s\S]*?data-section="library" href="\/videolar\?bolum=hesabim"/);
  assert.doesNotMatch(fragment, /videoModal|videoFrame|video-modal/);
  assert.doesNotMatch(readClient('features/videos/videos-base.css'), /(^|\n)\s*iframe\s*\{/);

  const tab = readClient('features/videos/videos-tab.js');
  assert.match(tab, /window\.RoTaKipVideoTab = \{[\s\S]*?prepareBeforeReveal:\s*true,[\s\S]*?init,[\s\S]*?resume,[\s\S]*?destroy/);
  assert.match(tab, /params\.get\('izle'\)[\s\S]*?bolum === 'shorts'[\s\S]*?bolum === 'hesabim'/);
  assert.doesNotMatch(readClient('features/videos/videos-feed.js'), /scroll-fade-in|observeScrollFadeIn/);
});

test('Videolar yorumları izleme sayfasında ve Shorts eylemlerinde açılır', () => {
  const fragment = readPublic('fragments/videos.html');
  // Yorumlar izleme bilgisinin hemen altındadır; telefonda (display: contents) "Sıradaki"nin üstüne düşer.
  assert.match(fragment, /id="videosWatchActions"[\s\S]*?<section id="videosWatchComments" class="videos-comments-slot"[\s\S]*?<aside class="videos-watch-next"/);
  const buildScript = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');
  assert.match(buildScript, /'videos-player\.js',\s*'videos-comments\.js',\s*'videos-feed\.js'/);
  assert.match(buildScript, /'videos-library\.css', 'videos-comments\.css'/);
  const shorts = readClient('features/videos/videos-shorts.js');
  assert.match(shorts, /action\('like'[\s\S]*?data-action="short-comments"[\s\S]*?action\('save'/);
  assert.match(readClient('features/videos/videos-tab.js'), /action === 'short-comments'[\s\S]*?ns\.comments\.toggleShort/);
  const comments = readClient('features/videos/videos-comments.js');
  // Yazar anahtarı yalnız başlıkta gider; metinler kaçışlanır.
  assert.match(readClient('features/videos/videos-core.js'), /headers\['X-Comment-Token'\] = token/);
  assert.match(comments, /const text = ns\.escape\(comment\.text\)/);
  const css = readClient('features/videos/videos-comments.css');
  assert.match(css, /\.videos-comments-sheet\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*9100;/);
});

test('Videolar sekmesinde menü ve bölüm sekmeleri kaydırmaya göre gizlenir', () => {
  const base = readClient('features/videos/videos-base.css');
  assert.match(base, /\.videos\.is-chrome-hidden \.videos-sections\s*\{[^}]*opacity:\s*0;[^}]*transform:\s*translateY\(calc\(-100% - 2px\)\)/);
  // Yapışkan çubukta bulanıklaştırma yoktur (kaydırırken içindeki sekmeler titrerdi); çubuk kendi katmanındadır.
  const sectionsRule = base.match(/\n\.videos-sections\s*\{[^}]*\}/)[0];
  assert.doesNotMatch(sectionsRule, /backdrop-filter\s*:/);
  assert.match(sectionsRule, /will-change:\s*transform;/);
  // Alt menüdeki `-1px` taşma gibi: çubuk üst kenardan 1px taşar, üstünde akış görünmez.
  assert.match(base, /\.videos-sections\s*\{[^}]*position:\s*sticky;[^}]*top:\s*-1px;[^}]*height:\s*calc\(var\(--videos-sections-height\) \+ 1px\);[^}]*padding:\s*1px 4px 0;/);
  assert.match(base, /@media \(max-width:\s*1023px\)[\s\S]*?body\.videos-chrome-hidden \.app-navigation\s*\{[^}]*transform:\s*translateY/);
  assert.match(base, /prefers-reduced-motion:\s*reduce[\s\S]*?body\.videos-chrome-active \.app-navigation\s*\{\s*transition:\s*none;/);

  const tab = readClient('features/videos/videos-tab.js');
  assert.match(tab, /function onChromeScroll\(\)[\s\S]*?currentRoute\?\.view === 'shorts'[\s\S]*?setChromeHidden\(/);
  // Sekmeden ayrılırken menü eski haline döner.
  assert.match(tab, /function destroy\(\)[\s\S]*?setChromeEnabled\(false\)/);
  assert.match(readClient('features/videos/videos-watch.css'), /\.videos-watch-stage\s*\{[^}]*top:\s*var\(--videos-sticky-top\)/);
  // Kaydırma tutturması ilk çipi kenara yapıştırdığından çip satırında kullanılmaz.
  assert.doesNotMatch(readClient('features/videos/videos-feed.css'), /\.videos-chips\s*\{[^}]*scroll-snap-type/);
});

test('Videolar Hesabım görünümü: başlıksız, gizli kaydırma çubuklu, ⋯ menülü koleksiyonlar; sekmeler gizlenmez', () => {
  const fragment = readPublic('fragments/videos.html');
  assert.match(fragment, /data-section="library"[^>]*>Hesabım<\/a>/);
  const library = readClient('features/videos/videos-library.js');
  assert.doesNotMatch(library, /videos-library-header/);
  assert.match(library, /videos-collections">\s*<h2 class="videos-block-title">Kitaplık<\/h2>/);
  assert.match(library, /videos-collection-stack[\s\S]*?videos-collection-cover[\s\S]*?data-action="collection-menu"/);
  const css = readClient('features/videos/videos-library.css');
  assert.match(css, /\.videos-channel-row::-webkit-scrollbar\s*\{\s*display:\s*none;/);
  assert.match(css, /\.videos-library \.videos-shelf-row,\s*\.videos-channel-row\s*\{\s*scrollbar-width:\s*none;/);
  const tab = readClient('features/videos/videos-tab.js');
  assert.match(tab, /function onChromeScroll\(\)[\s\S]*?currentRoute\?\.view === 'library'[\s\S]*?setChromeHidden\(false\)/);
  assert.match(tab, /action === 'collection-clear'/);
  assert.match(readClient('features/videos/videos-store.js'), /clearList\(listName, type = ''\)/);
});

test('Video ve Shorts 5 saniye oynatılınca izlendi sayılır; ilerleme ve devam konumu bundan bağımsızdır', () => {
  const store = readClient('features/videos/videos-store.js');
  assert.match(store, /const WATCHED_SECONDS = 5;/);
  assert.match(store, /function isWatchedProgress\(position, duration\)[\s\S]*?Math\.min\(WATCHED_SECONDS, duration\)/);
  assert.doesNotMatch(store, /COMPLETED_RATIO|SHORTS_COMPLETED/);
  assert.match(store, /resumePosition\(id\)\s*\{\s*const entry = indexes\.history\.get\(id\);\s*if \(!entry \|\| !entry\.duration\) return 0;/);
  assert.match(readClient('features/videos/videos-shorts.js'), /currentTime\(\) >= ns\.store\.WATCHED_SECONDS/);
  assert.match(readClient('features/videos/videos-watch.js'), /currentTime\(\) >= ns\.store\.WATCHED_SECONDS/);
});

test('Shorts iframe\'i yatay (16:9) tutulur; YouTube\'un dikey Shorts arayüzü çerçeve dışında kalır', () => {
  const shorts = readClient('features/videos/videos-shorts.js');
  assert.match(shorts, /const frameWidth = videoHeight \* \(16 \/ 9\);[\s\S]*?width: `\$\{frameWidth\}px`,\s*height: `\$\{videoHeight\}px`/);
});

test('Shorts listesi temizlenirken oynatıcı katmanı DOM\'dan sökülmez (iframe yeniden yüklenip oynatıcı kopmasın)', () => {
  const shorts = readClient('features/videos/videos-shorts.js');
  assert.match(shorts, /clearSlides\(\) \{[\s\S]*?child !== this\.layer/);
  assert.doesNotMatch(shorts, /scroller\.replaceChildren\(\)/);
  assert.doesNotMatch(shorts, /scroller\.innerHTML\s*=/);
});

test('Videolar Shorts sağ üstteki yatay ⋯ menüsünden tam ekrana alınır ya da kanal önerilmez, Shorts dışında çıkılır', () => {
  assert.match(readPublic('fragments/videos.html'), /data-view="shorts"[\s\S]*?class="videos-shorts-more" data-action="shorts-more"[^>]*><i class="fa-solid fa-ellipsis"/);
  const tab = readClient('features/videos/videos-tab.js');
  assert.match(tab, /function syncShortsTheme\(\)[\s\S]*?if \(!inShorts\) exitFullscreen\(\);/);
  assert.match(tab, /function toggleFullscreen\(\)[\s\S]*?requestFullscreen\(\{ navigationUI: 'hide' \}\)/);
  assert.match(tab, /function openShortsMoreMenu\(button\)[\s\S]*?data-action="shorts-fullscreen"[\s\S]*?data-action="shorts-hide-channel"[\s\S]*?Bu kanalı önerme/);
  assert.match(readPublic('fragments/videos.html'), /class="videos-shorts-sound" data-action="shorts-sound"/);
  assert.match(tab, /action === 'shorts-sound'[\s\S]*?ns\.shorts\.toggleMute\(\)/);
  assert.match(tab, /function setShortsPaused\(paused\)[\s\S]*?if \(paused\) syncShortsSound\(\)/);
  assert.match(readClient('features/videos/videos-shorts.css'), /\.videos\.is-shorts-paused \.videos-shorts-sound\s*\{[^}]*display:\s*grid;/);
  assert.match(readClient('features/videos/videos-shorts.css'), /\.videos-shorts-sound\.is-pressed::after\s*\{[^}]*animation:\s*videos-shorts-sound-ripple/);
  assert.match(readClient('features/videos/videos-shorts.css'), /\n {2}\.videos-shorts-sound\s*\{[^}]*background:\s*transparent;/);
  assert.match(tab, /classList\.add\('is-pressed'\)/);
  assert.match(tab, /action === 'shorts-more'/);
  assert.match(tab, /action === 'shorts-fullscreen'/);
  assert.match(tab, /action === 'shorts-hide-channel'[\s\S]*?hideChannel\(channelId\)/);
  assert.match(tab, /function hideChannel\(channelId\)[\s\S]*?ns\.store\.setHidden\(channelId, true\)[\s\S]*?label: 'Geri al'/);
  assert.match(tab, /addEventListener\('fullscreenchange', syncFullscreenMenu\)/);
  assert.doesNotMatch(tab, /enterImmersive/);
  assert.match(readClient('features/videos/videos-shorts.css'), /\.videos-shorts-more,\s*\.videos-shorts-sound\s*\{[^}]*position:\s*absolute;[^}]*right:\s*12px;/);
});

test('Videolar hiçbir kanala abone olmadan açılır; abone olma Shorts, izleme ve kart menüsünden yapılır', () => {
  const store = readClient('features/videos/videos-store.js');
  const core = readClient('features/videos/videos-core.js');
  const tab = readClient('features/videos/videos-tab.js');
  // Varsayılan durumda abonelik ve önerilmeyen kanal yoktur; eski "takipten çıkarılanlar" listesi okunmaz.
  assert.match(store, /function emptyState\(\)[\s\S]*?subscribed: \[\], hidden: \[\]/);
  assert.doesNotMatch(store, /(state|raw)\.unfollowed/);
  assert.match(store, /setHidden\(channelId, hidden\)[\s\S]*?next && store\.isSubscribed\(channelId\)/);
  // İstekler önerilmeyenleri `exclude`, abonelikleri `include` olarak gönderir.
  assert.match(core, /params\.set\('exclude', filter\.exclude\)[\s\S]*?params\.set\('include', filter\.include\)/);
  // Shorts kanal satırında ve izleme sayfasında "Abone ol" düğmesi.
  assert.match(readClient('features/videos/videos-shorts.js'), /videos-short-channel-row[\s\S]*?ns\.subscribeButtonHtml\(video\.channelId, 'videos-subscribe-short'\)/);
  assert.match(readClient('features/videos/videos-watch.js'), /ns\.subscribeButtonHtml\(video\.channelId\)/);
  // Abone olunca düğme zil + aşağı ok olur; Shorts'ta abone olunan kanalda düğme gizlidir (yalnız basılan slaytta kalır).
  assert.match(core, /SUBSCRIBED_ICONS = '<i class="fa-regular fa-bell"/);
  // Shorts'ta abone olunca zil değil "Abone olundu" yazısı görünür.
  assert.match(core, /function subscribedContent\(short, labeled = false, plain = false\)[\s\S]*?short \? 'Abone olundu' : SUBSCRIBED_ICONS/);
  // Önerilmeyen kanalın videosu (beğenilenlerden ya da bağlantıyla) açılınca menüde "Bu kanalı öner" çıkar.
  assert.match(tab, /ns\.store\.isHidden\(video\.channelId\)\s*\?[^\n]*data-action="unhide-channel"[^\n]*Bu kanalı öner</);
  assert.match(tab, /video\?\.channelId && ns\.store\.isHidden\(video\.channelId\)[\s\S]*?data-action="unhide-channel"[^\n]*Bu kanalı öner</);
  assert.match(core, /\$\{short && subscribed \? ' hidden' : ''\}/);
  assert.match(core, /button\.hidden = subscribed && button\.dataset\.justSubscribed !== 'true'/);
  // Zile basınca onay kutusu açılır; kart menüsünde abone olunmayan kanal için "Bu kanalı önerme",
  // Shorts ⋯ menüsünde abone olunan kanal için "Abonelikten çık".
  assert.match(tab, /action === 'subscribe-toggle' && ns\.store\.isSubscribed\(channelId\)[\s\S]*?confirmUnsubscribe\(channelId\)/);
  assert.match(tab, /function openConfirm\(\{ title, text = '', okLabel, onConfirm \}\)[\s\S]*?data-confirm="cancel">İptal[\s\S]*?data-confirm="ok">\$\{ns\.escape\(okLabel\)\}/);
  assert.match(tab, /aboneliğinden çıkılsın mı\?`,\s*okLabel: 'Abonelikten çık'/);
  assert.match(tab, /data-action="hide-channel"[^\n]*Bu kanalı önerme/);
  assert.match(tab, /video\?\.channelId && !ns\.store\.isSubscribed\(video\.channelId\)[\s\S]*?shorts-hide-channel[\s\S]*?else if \(video\?\.channelId\)[\s\S]*?data-action="unsubscribe"[^\n]*Abonelikten çık/);
  assert.match(readClient('features/videos/videos-base.css'), /\.videos-confirm-backdrop\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*9600;/);
});

test('Videolar bölüm sekmeleri YouTube gibi düz metin ve kırmızı alt çizgilidir', () => {
  const fragment = readPublic('fragments/videos.html');
  assert.doesNotMatch(fragment.match(/<nav class="videos-sections"[\s\S]*?<\/nav>/)[0], /<i class=|<svg/);
  const base = readClient('features/videos/videos-base.css');
  assert.match(base, /\.videos-sections\s*\{[^}]*justify-content:\s*flex-start;[^}]*overflow-x:\s*auto;/);
  // Kırmızı çizgi her sekmede genişleyerek belirmez: nav içindeki tek gösterge sekmeler arasında kayar.
  assert.match(fragment.match(/<nav class="videos-sections"[\s\S]*?<\/nav>/)[0], /<span class="videos-section-indicator"/);
  assert.doesNotMatch(base, /\.videos-section-tab(?:\.is-active)?::after/);
  assert.match(base, /\.videos-section-indicator\s*\{[^}]*height:\s*2px;[^}]*border-radius:\s*3px;[^}]*background:\s*var\(--videos-accent\)[^}]*transform:\s*translateX\(var\(--indicator-x/);
  assert.match(base, /\.videos-section-indicator\.is-ready\s*\{[^}]*transition:\s*transform[^}]*width/);
  // Gösterge yeni sekmeye geçerken çizginin üstünden yükselen kırmızı ışıma (::before) oynar.
  assert.match(base, /\.videos-section-indicator\.is-rising::before\s*\{[^}]*animation:\s*videos-tab-rise/);
  assert.match(base, /@keyframes videos-tab-rise/);
  assert.match(readClient('features/videos/videos-tab.js'), /function placeIndicator\([\s\S]*?--indicator-x[\s\S]*?is-ready/);
  // Sekme açılışında (resume/activate) gösterge anında oturur; kayma ve ışıma yalnız sekme içi görünüm değişiminde oynar.
  assert.match(readClient('features/videos/videos-tab.js'), /render\(route, \{ animateIndicator: false \}\)/);
  // `is-rising` ışıma bitince kalkar; kalırsa görünüm DOM'a geri takılınca animasyon kendiliğinden yeniden başlar.
  assert.match(readClient('features/videos/videos-tab.js'), /animationName === 'videos-tab-rise'\) event\.currentTarget\.classList\.remove\('is-rising'\)/);
  // Açılış ışıması, görünümün yukarı kayma animasyonu bittikten sonra (kabuk açılışı tamamlanınca) bir kez oynar.
  assert.match(readClient('features/videos/videos-tab.js'), /function playEntryGlow\(\)[\s\S]*?getAnimations[\s\S]*?Promise\.allSettled\([\s\S]*?\.then\(run\)/);
  assert.match(readClient('features/videos/videos-tab.js'), /function onNavigationSettled\(\)[\s\S]*?activate\(\);\s*if \(entryGlowPending && active\)[\s\S]*?playEntryGlow\(\)/);
  assert.match(readClient('features/videos/videos-tab.js'), /syncSectionTabs\(\{ animate: animateIndicator && Boolean\(previous\) && changedView \}\)/);
  assert.doesNotMatch(base, /\.videos-section-tab\.is-active\s*\{[^}]*background:\s*var\(--videos-text\)/);
});

test('Video kartının alt satırı "▷ 466 B   4 ay önce" biçimindedir', () => {
  const feed = readClient('features/videos/videos-feed.js');
  assert.match(feed, /function statsHtml\(video\)[\s\S]*?videos-card-play[\s\S]*?formatViewsCompact\(video\.views\)[\s\S]*?videos-card-date/);
  assert.doesNotMatch(feed, /videos-card-stats">\$\{ns\.escape\(ns\.formatMeta/);
  assert.match(readClient('features/videos/videos-core.js'), /ns\.formatViewsCompact = function/);
  assert.match(readClient('features/videos/videos-feed.css'), /\.videos-card-stats\s*\{[^}]*display:\s*flex;[^}]*gap:\s*14px;/);
});

test('Videolar önizlemesinde ses düğmesi bulunur; altyazı yoktur', () => {
  const feed = readClient('features/videos/videos-feed.js');
  assert.match(feed, /data-action="preview-sound"/);
  assert.match(feed, /toggleSound\(\)[\s\S]*?this\.player\.unMute\(\)/);
  assert.match(readClient('features/videos/videos-tab.js'), /action === 'preview-sound'/);
  assert.match(readClient('features/videos/videos-feed.css'), /\.videos-preview-layer\.is-playing \.videos-preview-controls\s*\{\s*visibility:\s*visible;/);
  ['videos-feed.js', 'videos-tab.js', 'videos-player.js', 'videos-store.js'].forEach(file => {
    assert.doesNotMatch(readClient(`features/videos/${file}`), /[Cc]aptions/);
  });
});

test('Videolar araması: büyüteç Hesabım ile kanal seçimi arasında, sonuçlar ?ara= görünümünde', () => {
  const fragment = readPublic('fragments/videos.html');
  assert.match(fragment, /class="videos-view" data-view="search"[\s\S]*?id="videosSearch"[\s\S]*?id="videosSearchSentinel"/);
  const search = readClient('features/videos/videos-search.js');
  // Büyüteç JS ile eklenir (sekmeler düz metin kalır) ve kanal seçiminden önce durur.
  assert.match(search, /insertOpenButton\(\)[\s\S]*?videos-search-open[\s\S]*?nav\.insertBefore\(button, select\)/);
  assert.match(search, /const HISTORY_KEY = 'rotakip:videos:search-history'/);
  // Dokunmatik ekranda uzun basış onay sorar; fareyle × kaydı yerinde "Öneri kaldırıldı" yapar.
  assert.match(search, /text: 'Arama geçmişinden kaldırılsın mı\?',\s*okLabel: 'Kaldır'/);
  assert.match(search, /Öneri kaldırıldı/);
  assert.match(search, /Bunu mu demek istediniz/);
  assert.match(search, /document\.body\.appendChild\(element\)/);
  const tab = readClient('features/videos/videos-tab.js');
  assert.match(tab, /const searchRoute = ns\.readSearchRoute\(params\)/);
  assert.match(tab, /search: ns\.search/);
  const css = readClient('features/videos/videos-search.css');
  assert.match(css, /\.videos \.videos-search-open \+ \.videos-channel-select\s*\{\s*margin-left:\s*0;/);
  assert.match(css, /\.videos-search-panel\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*9200;/);
  const buildScript = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');
  assert.match(buildScript, /'videos-library\.js',\s*'videos-search\.js',/);
});

test('Videolar kanal seçimi bölüm sekmelerinin sonundaki açılır liste (combobox) ile yapılır', () => {
  const fragment = readPublic('fragments/videos.html');
  assert.doesNotMatch(fragment, /videosChips|videos-chips/);
  const feed = readClient('features/videos/videos-feed.js');
  assert.match(feed, /renderChannelTabs\(\)\s*\{[\s\S]*?class="videos-channel-select" role="combobox"/);
  assert.match(feed, /role="option"[\s\S]*?data-channel-filter/);
  assert.match(feed, /option\('', 'Tümü'/);
  assert.doesNotMatch(feed, /videos-channel-tab/);
  const tab = readClient('features/videos/videos-tab.js');
  // Kanal seçimi bölüm geçişi değil kanal süzgeci olarak ele alınır.
  assert.match(tab, /closest\('\.videos-section-tab\[data-section\], \[data-section-link\]'\)/);
  assert.match(readClient('features/videos/videos-base.css'), /\.videos \.videos-channel-select\s*\{[^}]*margin-left:\s*auto;/);
});

test('Videolar önizlemesinde sürüklenebilir ilerleme çubuğu ve kalan süre bulunur', () => {
  const feed = readClient('features/videos/videos-feed.js');
  assert.match(feed, /videos-preview-seek" role="slider"/);
  assert.match(feed, /bindSeek\(\)\s*\{[\s\S]*?setPointerCapture[\s\S]*?seekToRatio/);
  assert.match(feed, /showProgress\(ratio\)\s*\{[\s\S]*?formatDuration\(Math\.max\(0, duration - clamped \* duration\)\)/);
  assert.match(readClient('features/videos/videos-player.js'), /seek: seconds => ready && player\.seekTo\(/);
  const css = readClient('features/videos/videos-feed.css');
  assert.match(css, /\.videos \.videos-preview-button\s*\{[^}]*background:\s*rgba\(50,\s*50,\s*50,\s*0\.85\);[^}]*color:\s*#ffffff;/);
  assert.doesNotMatch(css, /is-faded/);
  assert.match(css, /\.videos-preview-seek\s*\{[^}]*touch-action:\s*none;/);
});

test('Videolar izleme sayfasından akışa dönünce video mini oynatıcıda sürer; Shorts tam ekrandır', () => {
  const tab = readClient('features/videos/videos-tab.js');
  assert.match(tab, /const minimize = changedView[\s\S]*?previous\?\.view === 'watch'[\s\S]*?ns\.watch\.canMinimize\(\)/);
  // Sekme içi geri/ileri destroy() → resume() yolundan geçer; izleme videosu destroy()'da durdurulmaz.
  assert.match(tab, /function destroy\(\)[\s\S]*?currentRoute\.view !== 'watch'\) sections\[currentRoute\.view\]\.leave\(\)/);
  const css = readClient('features/videos/videos-watch.css');
  assert.match(css, /\.videos\.has-mini-player \.videos-watch-stage\s*\{[^}]*position:\s*fixed;/);
  assert.match(css, /\.tab-view-videos\.visible\s*\{[^}]*transform:\s*none;[^}]*animation-fill-mode:\s*backwards;/);
  assert.match(readPublic('fragments/videos.html'), /data-mini="expand"[\s\S]*?data-mini="toggle"[\s\S]*?data-mini="close"/);
  const shorts = readClient('features/videos/videos-shorts.css');
  assert.match(shorts, /\.videos\[data-view="shorts"\]:not\(\.is-shorts-paused\) \.videos-sections\s*\{[^}]*opacity:\s*0;/);
  assert.match(readClient('features/videos/videos-shorts.js'), /ns\.tab\.setShortsPaused\(this\.userPaused\)/);
});

test('Ana paket ve hesap sorgusu açılışta erken başlar; hesap deposu erken isteği bir kez devralır', async () => {
  const shell = readPublic('app-shell.html');
  assert.match(shell, /<link rel="preload" as="script" href="\/shell\.min\.js\?v=[a-f0-9]+">/);
  assert.match(shell, /window\.__rotakipEarlyAccountRequest = \{ startedAt: Date\.now\(\), request \}/);

  const load = async early => {
    const calls = [];
    const respond = name => Promise.resolve({ ok: true, json: async () => ({ account: { _id: name }, groups: [] }) });
    const window = {
      __rotakipEarlyAccountRequest: early && { startedAt: Date.now() - early.age, request: respond('erken') },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      addEventListener() {},
      dispatchEvent() {}
    };
    vm.runInNewContext(readClient('shared/account-store.js'), {
      window, console, FormData, CustomEvent, fetch: url => { calls.push(url); return respond('yeni'); }
    });
    const first = (await window.RoTaKipAccount.ready).account._id;
    const second = (await window.RoTaKipAccount.refresh()).account._id;
    return { first, second, calls: calls.length };
  };
  assert.deepEqual(await load({ age: 0 }), { first: 'erken', second: 'yeni', calls: 1 });
  assert.deepEqual(await load({ age: 60000 }), { first: 'yeni', second: 'yeni', calls: 2 });
  assert.deepEqual(await load(null), { first: 'yeni', second: 'yeni', calls: 2 });
});

test('İzleme sayfasındaki video aşağı çekilince mini oynatıcıya küçülür, dokununca aynı yoldan büyür', () => {
  const pull = readClient('features/videos/videos-pull-minimize.js');
  const tab = readClient('features/videos/videos-tab.js');
  const css = readClient('features/videos/videos-watch.css');
  // iframe dokunuşları yutar: oynatıcı kaydırıcının içindedir ve üstünü örten bir katman yoktur.
  assert.match(readPublic('fragments/videos.html'), /class="videos-watch-pull">\s*<div class="videos-watch-pull-track">\s*<div id="videosWatchPlayer"/);
  assert.match(css, /\.can-pull \.videos-watch-pull\s*\{[^}]*overflow:\s*hidden scroll;/);
  assert.match(css, /\.can-pull \.videos-watch-player\s*\{[^}]*position:\s*sticky;/);
  // Yalnız dokunmatik telefonda açıktır; farenin tekerleği videoyu küçültmez.
  assert.match(pull, /PULL_QUERY = window\.matchMedia\('\(max-width: 768px\) and \(pointer: coarse\)'\)/);
  assert.match(pull, /addEventListener\('scrollend', onScrollEnd\)/);
  assert.match(pull, /function disarm\(\)[\s\S]*?scroller\.scrollTop = 0/);
  // Çekerken iki sayfa birlikte görünmez; büyürken izleme sayfası solmadan alttan yükselir (beyaz parlama olmaz).
  const constant = name => Number(pull.match(new RegExp(`const ${name} = ([\\d.]+);`))[1]);
  assert.ok(constant('FADE_END') <= constant('PEEK_START'));
  assert.match(pull, /function riseFrame\(progress\) \{\s*return \{ transform: [^}]*\}px\)` \};/);
  // Küçülünce videonun üstüne açıldığı görünüme dönülür (videodan videoya geçilmiş olsa da).
  assert.match(tab, /function watchOrigin\(replace\)[\s\S]*?depth: replace \? depth : depth \+ 1/);
  assert.match(tab, /function leaveWatch\(\)[\s\S]*?window\.history\.go\(-steps\)/);
  assert.match(tab, /const first = ns\.mini\.capture\(\);[\s\S]*?ns\.pullMinimize\.growFrom\(first\)/);
  assert.match(tab, /base: OUTSIDE_BASE[\s\S]*?if \(!ns\.pullMinimize\.growOutside\(open\)\) open\(\);/);
});

test('Bütün mini oynatıcılar sağ altta aynı köşede açılır', () => {
  const edge = readClient('shared/mini-edge-tab.css');
  assert.match(edge, /--mini-bottom:\s*calc\(var\(--mini-base\) \+ var\(--mini-margin\)\);/);
  const corner = /right:\s*var\(--mini-margin\);[^}]*bottom:\s*var\(--mini-bottom\);/;
  assert.match(edge.match(/\.mini-corner\s*\{[^}]*\}/)[0], corner);
  const videos = readClient('features/videos/videos-watch.css');
  const stages = [...videos.matchAll(/\.videos\.has-mini-player \.videos-watch-stage\s*\{[^}]*\}/g)].map(match => match[0]);
  assert.match(stages[0], corner);
  // Bölüm sayfasındaki tam boy oynatıcı, başka bir mini oynatıcının üstüne çıkmaz.
  const layer = (css, pattern) => Number(css.match(pattern)[1]);
  const ilahi = readClient('features/tefekkur/tefekkur-ilahi.css');
  assert.ok(layer(ilahi, /\.tefekkur-ilahi-stage\.is-full\s*\{[^}]*z-index:\s*(\d+)/) < layer(stages[0], /z-index:\s*(\d+)/));
  // Dar ekran kuralları yalnız boyutu değiştirir; yer ortak değerlerden gelir.
  stages.slice(1).forEach(rule => assert.doesNotMatch(rule, /\b(right|bottom):/));
  assert.match(readClient('features/tefekkur/tefekkur-ilahi-player.js'), /function defaultMiniPosition\(\)[\s\S]{0,120}edge\.defaultPosition\(width, height\)/);
});

test('Mini oynatıcı sürüklenir, Shorts sesi açık başlar ve durdurulunca kırmızı daireli çubukla sarılır', () => {
  const mini = readClient('features/videos/videos-mini.js');
  assert.match(mini, /ns\.mini = \{ init, sync, capture, shrinkFrom, viewSettled, park, unpark, isParked, holdPlace \}/);
  // Başka sekmeye geçilirken sahne görünüm sökülmeden `body`'deki yuvaya taşınır; iframe `moveBefore` ile yeniden yüklenmez.
  assert.match(mini, /dock\.className = 'videos has-mini-player videos-mini-dock'/);
  assert.match(mini, /function relocate\(parent, before\)[\s\S]*?parent\.moveBefore\(stage, before\)[\s\S]*?ns\.watch\.restorePlayback\(playback\)/);
  const videoTab = readClient('features/videos/videos-tab.js');
  assert.match(videoTab, /function destroy\(\)[\s\S]*?!== TAB_PATH\) keepMiniOutside\(\)/);
  assert.match(videoTab, /function onNavigationSettled\(\)[\s\S]*?if \(ns\.mini\.isParked\(\)\)/);
  assert.match(videoTab, /window\.RoTaKipVideoMini = \{/);
  // Tek ses kuralı: Tefekkür'de ilahi / Kur'an / seri / radyo başlayınca video mini oynatıcısı kapanır.
  ['ilahi', 'kuran', 'seri', 'radio'].forEach(name => {
    assert.match(readClient(`features/tefekkur/tefekkur-${name}.js`), /window\.RoTaKipVideoMini\?\.close\(\)/);
  });
  // Seri oynatıcısı da kurala dâhildir: diğer sesler başlayınca kapatılır.
  ['ilahi', 'kuran', 'radio'].forEach(name => {
    assert.match(readClient(`features/tefekkur/tefekkur-${name}.js`), /ns\.seri\?\.dispose\(\);/);
  });
  assert.match(readClient('features/videos/videos-watch.js'), /tefekkur\.seri\?\.dispose\(\);/);
  assert.match(readClient('features/videos/videos-watch.css'), /\.videos-mini-dock\s*\{[^}]*display:\s*contents;/);
  // Akıştan mini oynatıcıya geçerken oynatıcı bulunduğu yerden sağ alta küçülerek kayar (FLIP).
  assert.match(mini, /function playShrink\(first\)[\s\S]*?stage\.animate\([\s\S]*?translate\([\s\S]*?scale\(/);
  // Kabuk görünümü dönüşümlü hazırlarken (position: fixed o ataya göre konumlanır) ölçüm, görünüm oturana kadar ertelenir.
  assert.match(mini, /function shrinkFrom\(first\)[\s\S]*?viewSettled\(\)[\s\S]*?playShrink\(first\)/);
  assert.match(mini, /function viewSettled\(\)[\s\S]*?is-preparing-return[\s\S]*?getAnimations\(\)\.length === 0/);
  assert.match(readClient('features/videos/videos-tab.js'), /const first = on && !miniActive \? ns\.mini\.capture\(\) : null;[\s\S]*?ns\.mini\.shrinkFrom\(first\)/);
  assert.match(mini, /setPointerCapture[\s\S]*?stage\.classList\.add\('is-dragging'\)/);
  const watchCss = readClient('features/videos/videos-watch.css');
  assert.match(watchCss, /\.videos-mini-controls[\s\S]*?touch-action:\s*none;/);
  assert.doesNotMatch(watchCss, /videos-mini-enter/);
  const shorts = readClient('features/videos/videos-shorts.js');
  assert.match(shorts, /applySound\(player\)[\s\S]*?this\.userMuted/);
  // Çubuk durdurmayı beklemez: oynarken de dokunulan yere sarar ve kırmızı daireyi gösterir.
  assert.match(shorts, /pointerdown[\s\S]*?if \(!bar \|\| !this\.player\) return;/);
  assert.match(shorts, /thumb\.style\.left = `calc\(var\(--short-seek-inset, 0px\) \+ 6px \+ \(100% - 2 \* var\(--short-seek-inset, 0px\) - 12px\) \* \$\{clamped\}\)`/);
  const shortsCss = readClient('features/videos/videos-shorts.css');
  assert.match(shortsCss, /\.videos-short \.videos-short-seek\.is-scrubbing \.videos-short-seek-thumb\s*\{[^}]*display:\s*block;/);
  assert.match(shortsCss, /\.videos-short\.is-paused \.videos-short-seek-thumb/);
  // Videonun üstünde ayrı bir "Sesi aç" düğmemiz yoktur; sessiz başlayan Shorts'a dokunmak sesi açar.
  // (Masaüstü kontrol çubuğundaki `.videos-short-sound` ses düzeyi kapsayıcısı bundan ayrıdır.)
  assert.doesNotMatch(shortsCss + shorts, /<button[^>]*class="videos-short-sound"|\.videos-short-sound-button/);
  assert.match(shorts, /tap\(event\)\s*\{\s*const now = performance\.now\(\);\s*if \(now - \(this\.lastHoldEnd \|\| 0\) < 400\) return;[\s\S]*?this\.likeWithHeart\(point\)[\s\S]*?singleTap\(\)\s*\{\s*if \(this\.muted\) this\.toggleSound\(\);\s*else this\.togglePlay\(\);/);
  assert.match(readClient('features/videos/videos-tab.js'), /action === 'short-toggle'\) ns\.shorts\.tap\(event\)/);
  // Kaydetme bildirim verir (izleme, Shorts, akış kartı ve menü aynı eylemden geçer); beğeni bildirimi
  // gösterilmez. Bildirim kutusu içeriği kadar genişler.
  const tabSource = readClient('features/videos/videos-tab.js');
  assert.match(tabSource, /ns\.store\.toggleSave\(video\);\s*ns\.toast\(saved \? 'Kaydedilenlere eklendi' : 'Kaydedilenlerden çıkarıldı'\)/);
  assert.doesNotMatch(tabSource, /Beğendiğin videolara eklendi/);
  assert.match(readClient('features/videos/videos-base.css'), /\.videos-toast\s*\{[^}]*width:\s*max-content;/);
});

test('Shorts görünümünde alt menü koyu temaya geçer', () => {
  const tab = readClient('features/videos/videos-tab.js');
  assert.match(tab, /function syncShortsTheme\(\)[\s\S]*?const inShorts = enabled && currentRoute\?\.view === 'shorts';\s*document\.body\.classList\.toggle\('videos-shorts-view', inShorts\)/);
  assert.match(tab, /resetChrome\(\);[^]*?syncShortsTheme\(\);/);
  assert.match(readClient('features/videos/videos-shorts.css'), /body\.videos-shorts-view \.app-navigation\s*\{[^}]*background:\s*#0f0f0f;/);
});

test('Videolar önizlemesi oynatıcıyı önceden kurar, video oynar oynamaz gösterir ve süre sınırı koymaz', () => {
  const feed = readClient('features/videos/videos-feed.js');
  assert.match(feed, /enable\((?:scope = [^\n]*)?\)\s*\{[\s\S]*?ns\.idle\(\(\) => this\.prewarm\(\)/);
  assert.match(feed, /prewarm\(retry = true\)[\s\S]*?autoplay:\s*false/);
  assert.match(feed, /showPlaying\(\)\s*\{[\s\S]*?this\.reveal\(\);\s*\},/);
  assert.doesNotMatch(feed, /PREVIEW_TOUCH_REVEAL_DELAY_MS|PREVIEW_MAX_MS|revealTimer|stopTimer/);
  assert.match(feed, /PREVIEW_SCROLL_IDLE_MS = 150/);
});

test('Videolar sekmesi başka sekmedeyken ana akışı ve ilk küçük resimleri önceden hazırlar', () => {
  const tab = readClient('features/videos/videos-tab.js');
  const store = readClient('features/videos/videos-store.js');
  // Önce cihazdaki son yanıt çizilir, ardından sunucudan tazelenir.
  // Önbellek ve istek, abonelik + önerilmeyen kanal listelerine (feedFilter) göre ayrılır.
  assert.match(tab, /function loadHome\([\s\S]*?ns\.store\.feedFilter\(\)[\s\S]*?ns\.store\.readHomeCache\(filter\.key\)[\s\S]*?ns\.api\.home\(filter\)[\s\S]*?ns\.store\.writeHomeCache/);
  assert.match(tab, /function schedulePreparation\(\)[\s\S]*?connectionAllowsPreparation\(\)[\s\S]*?firstThumbnails[\s\S]*?firstPosters[\s\S]*?preloadImage/);
  // Isınmış sekmenin ilk gösterimi için kabuğun gezinme olayı dinlenir.
  assert.match(tab, /rotakip:primary-content-ready/);
  assert.match(store, /const HOME_CACHE_KEY = 'rotakip:videos:home-cache'/);
  // YouTube oynatıcı betiği yalnızca Videolar sekmesinde yüklenir.
  assert.match(readClient('features/videos/videos-player.js'), /loadExternalScriptOnce\(API_SRC\)/);
  assert.match(readClient('features/videos/videos-player.js'), /www\.youtube-nocookie\.com/);
});

test('Tefekkür bölümleri sekme içi URL ile açılır ve kaydırmalı okuyucu kullanır', () => {
  const tab = readClient('features/tefekkur/tefekkur-tab.js');
  const slider = readClient('features/tefekkur/tefekkur-slider.js');
  const core = readClient('features/tefekkur/tefekkur-core.js');
  assert.match(tab, /params\.get\('bolum'\)[\s\S]*?params\.get\('mod'\)/);
  assert.match(tab, /prepareBeforeReveal:\s*true/);
  assert.match(tab, /async resume\(\)\s*\{\s*await render\(readRoute\(\)\);/);
  assert.match(tab, /HISTORY_MARKER[\s\S]*?window\.history\.back\(\)/);
  assert.match(core, /risale:\s*\{[\s\S]*?kind:\s*'slides'[\s\S]*?defaultMode:\s*'metin'[\s\S]*?metin:[\s\S]*?resim:/);
  assert.match(tab, /\.tefekkur-slider-mode[\s\S]*?\{ replace: true \}/);
  assert.match(tab, /async function prepareContent\(\)[\s\S]*?connectionAllowsPreparation\(\)[\s\S]*?ns\.slider\.prefetch\(source\)[\s\S]*?ns\.radio\.preload\(\)/);
  assert.match(tab, /await render\(readRoute\(\)\);\s*schedulePreparation\(\);/);
  assert.match(tab, /action:\s*'tefekkur_bölüm_görüntüleme'[\s\S]*?section:\s*route\.bolum[\s\S]*?mode:\s*route\.mod/);
  assert.match(tab, /if \(route\.view !== 'home' && !sameNur && !backToList && !sameWindows\) logTefekkurView\(route\);/);
  assert.match(readClient('features/site-activity-admin/site-activity-admin.js'), /case 'tefekkur_bölüm_görüntüleme':[\s\S]*?formatTefekkurBolumEylem\(log\)/);
  assert.match(core, /esma:\s*\{[\s\S]*?source:\s*\{\s*type:\s*'esma'\s*\}[\s\S]*?chip:\s*'index'/);
  assert.match(slider, /addEventListener\('pointerdown'[\s\S]*?addEventListener\('pointermove'[\s\S]*?addEventListener\('pointerup'[\s\S]*?addEventListener\('pointercancel'/);
  assert.match(slider, /event\.key !== 'ArrowLeft' && event\.key !== 'ArrowRight'/);
  assert.match(slider, /const text = `\$\{index \+ 1\} \/ \$\{total\}`/);
  assert.match(slider, /if \(ready\) renderCounter\(state\.index\)/);
  assert.match(slider, /\/esmaulhusna\.json/);
  assert.match(slider, /\/api\/tefekkur\/images\/[\s\S]*?\/api\/tefekkur\/texts\//);

  const esma = JSON.parse(readPublic('esmaulhusna.json'));
  assert.equal(esma.length, 99);
  esma.forEach(entry => assert.match(entry.esmaulhusna_arabic, /[؀-ۿ]/));
});

test('sekme girişleri rota türüne uygun animasyon kullanır', () => {
  const shellStyles = readClient('shell/shell.css');
  const indexStyles = readClient('features/group-directory/group-directory.css');
  assert.match(shellStyles, /\.tab-view-okumalar\s*\{[^}]*transform:\s*none;[^}]*\}[\s\S]*?\.tab-view-okumalar\.visible\s*\{[^}]*okumalar-tab-view-fade 380ms ease-out forwards;/);
  assert.match(shellStyles, /@keyframes okumalar-tab-view-fade\s*\{[\s\S]*?from\s*\{\s*opacity:\s*0;\s*\}[\s\S]*?to\s*\{\s*opacity:\s*1;\s*\}/);
  assert.doesNotMatch(shellStyles, /@keyframes okumalar-tab-view-fade\s*\{[^}]*translateY/);
  assert.match(shellStyles, /\.tab-view-groups:not\(\.visible\)\s*\{[^}]*transform:\s*none;[^}]*animation:\s*none;[\s\S]*?\.tab-view-groups\.visible\s*\{[^}]*animation:\s*none;/);
  assert.match(shellStyles, /\.tab-view-videos:not\(\.visible\),[\s\S]*?\.tab-view-library:not\(\.visible\)\s*\{[^}]*opacity:\s*0;[^}]*visibility:\s*hidden;[^}]*transform:\s*none/);
  assert.match(shellStyles, /\.tab-view-videos\.visible,[\s\S]*?\.tab-view-library\.visible\s*\{[^}]*global-tab-view-enter 0\.34s cubic-bezier\(0\.33, 0, 0\.3, 1\) both/);
  assert.match(shellStyles, /\.tab-view-videos\.visible\.is-initial-route-reveal,[\s\S]*?\.tab-view-library\.visible\.is-initial-route-reveal\s*\{[^}]*animation-duration:\s*0\.9s/);
  assert.match(shellStyles, /@keyframes global-tab-view-enter\s*\{\s*from\s*\{\s*opacity:\s*0;\s*\}\s*to\s*\{\s*opacity:\s*1;\s*\}\s*\}/);
  assert.match(readPublic('app/shell-router.js'), /view\.classList\.remove\('is-initial-route-reveal', 'is-staged'\)[\s\S]*?activeView\.classList\.toggle\('is-initial-route-reveal', isInitialNavigation\)/);
  assert.match(indexStyles, /\.tab-view-groups:not\(\.visible\) \.app-page-header,[\s\S]*?\.groups-section\s*\{[^}]*opacity:\s*0;[^}]*transform:\s*none;[^}]*animation:\s*none;/);
  assert.match(indexStyles, /\.tab-view-groups\.visible \.app-page-header,[\s\S]*?\.groups-section\s*\{[^}]*groups-directory-section-enter 0\.7s cubic-bezier\(0\.22, 1, 0\.36, 1\) both;/);
  assert.match(indexStyles, /\.tab-view-groups\.visible \.actions-section\s*\{[^}]*animation-delay:\s*0\.06s;[\s\S]*?\.tab-view-groups\.visible \.groups-section\s*\{[^}]*animation-delay:\s*0\.12s;/);
  assert.match(indexStyles, /\.tab-view-groups\.visible\.is-initial-route-reveal \.app-page-header,[\s\S]*?animation-duration:\s*0\.9s;/);
  assert.match(indexStyles, /@keyframes groups-directory-section-enter\s*\{\s*from\s*\{\s*opacity:\s*0;\s*\}\s*to\s*\{\s*opacity:\s*1;\s*\}\s*\}/);
  assert.match(indexStyles, /prefers-reduced-motion:\s*reduce[\s\S]*?\.tab-view-groups\.visible \.groups-section\s*\{[^}]*animation:\s*none;/);
  assert.match(shellStyles, /prefers-reduced-motion:\s*reduce[\s\S]*?\.tab-view-videos\.visible,[\s\S]*?\.tab-view-library\.visible\s*\{\s*animation:\s*none;/);
  assert.doesNotMatch(readClient('features/articles/articles.js'), /renderArticlesWithTransition|translateY\(20px\)/);
});

test('Okumalar tüm grup bileşenlerini başlatır, Tesbihat yükleme animasyonu kullanmaz', () => {
  const router = readPublic('app/shell-router.js');
  const routeConfig = readPublic('app/route-config.js');
  const shellStyles = readClient('shell/shell.css');
  const commonStyles = readClient('shell/base.css');
  const userCardStyles = readClient('features/readings/analytics/user-cards.css');
  const messagePanelStyles = readClient('features/readings/reading-message-panels.css');
  const okumalarInit = router.match(/async function initOkumalarTab\(\)[\s\S]*?(?=async function initGlobalTab)/)?.[0] || '';
  assert.match(router, /function revealRouteContent/);
  assert.match(router, /view\.classList\.add\('visible'\);\s*footerRoot\.hidden = view\.dataset\.view !== 'okumalar';/);
  // Footer yalnızca grup sayfasında yüklenir: kabukla ve çevrimdışı sekmelerle birlikte inmez, stili `okumalar` paketindedir.
  assert.doesNotMatch(router.match(/async function ensureShellFragments\(\)[\s\S]*?\n\}/)[0], /footer/i);
  assert.doesNotMatch(readPublic('offline-worker.js'), /footer\.html/);
  const buildSource = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');
  assert.match(buildSource, /\n {2}okumalar: \{[\s\S]*?'shared\/footer\.css'[\s\S]*?\n {2}management: \{/);
  assert.equal((buildSource.match(/shared\/footer\.css/g) || []).length, 1);
  assert.doesNotMatch(router, /classList\.contains\('initial-group-route-loading'\)\) showStatus\(\)/);
  assert.match(router, /function routeUsesFullScreenLoader\(\)\s*\{\s*return false;\s*\}/);
  assert.doesNotMatch(router, /route\.name === 'tesbihat'[\s\S]*?showStatus/);
  assert.doesNotMatch(router, /function isGroupReadingTab|switchingBetweenGroupTabs/);
  assert.match(router, /if \(!revealAfterLifecycle && !activeView\.classList\.contains\('visible'\)\)[\s\S]*?await revealRouteContent\(activeView, !resumeBeforeReveal\)/);
  assert.doesNotMatch(router, /PLACEHOLDER_DELAY_MS|PLACEHOLDER_MIN_VISIBLE_MS|preparePlaceholderGate/);
  assert.match(router, /function hasReadyCachedView\(route\)[\s\S]*?lifecycleCache\.has\(view\)/);
  assert.match(router, /const cachedView = viewCache\.get\(cacheKey\)[\s\S]*?const view = await cachedView[\s\S]*?viewCache\.set\(cacheKey, view\)/);
  assert.match(router, /const useInitialTabLoader = hasInitialTabLoader\(\)[\s\S]*?let revealAfterLifecycle = useFullScreenLoader[\s\S]*?\|\| useInitialTabLoader[\s\S]*?\|\| useOkumalarTransitionLoader[\s\S]*?\|\| useGroupsTransitionLoader/);
  assert.match(router, /const useOkumalarTransitionLoader = !useInitialTabLoader[\s\S]*?const useGroupsTransitionLoader = !useInitialTabLoader/);
  assert.match(router, /useOkumalarTransitionLoader[\s\S]*?!isInitialNavigation[\s\S]*?route\.name === 'okumalar'/);
  assert.match(router, /useGroupsTransitionLoader = !useInitialTabLoader[\s\S]*?&& !isInitialNavigation[\s\S]*?route\.name === 'groups'/);
  assert.match(router, /useGroupsTransitionLoader \? 'Gruplar hazırlanıyor' : 'Okumalar hazırlanıyor'/);
  assert.match(router, /ROUTE_TRANSITION_MIN_VISIBLE_MS = 400[\s\S]*?waitBeforeFade[\s\S]*?await waitForNextPaint\(\)[\s\S]*?await fadeOutLoader\(loader\)/);
  assert.match(router, /loader\.dataset\.minimumVisibleMs[\s\S]*?minimumVisibleMs - elapsed[\s\S]*?minimumVisibleMs: targetWasReady \? 0 : ROUTE_TRANSITION_MIN_VISIBLE_MS/);
  assert.match(router, /function keepInitialTabLoaderVisible\(\)[\s\S]*?classList\.remove\('is-leaving', 'is-uncovering'\)[\s\S]*?async function hideInitialTabLoader\(expectedSequence = null\)[\s\S]*?expectedSequence !== navigationSequence[\s\S]*?await fadeOutLoader\(initialTabLoader\);\s*if \(isStale\(\)\) return false;\s*initialTabLoader\.remove\(\)/);
  // Yükleyici, içeriğin ilk karesi çizildikten sonra solar ve solma gerçekten bitince kaldırılır (sabit süreyle değil).
  assert.match(router, /async function fadeOutLoader\(loader\)[\s\S]*?classList\.add\('is-leaving'\)[\s\S]*?loader\.getAnimations\(\)[\s\S]*?transition\.finished/);
  assert.match(router, /await revealRouteContent\(view, true\);\s*await waitForSteadyFrames\(\);\s*return hideInitialTabLoader\(options\.sequence\)/);
  assert.match(router, /async function revealRouteAfterLoader\(view, options = \{\}\)[\s\S]*?hideInitialTabLoader\(options\.sequence\)[\s\S]*?options\.sequence !== navigationSequence[\s\S]*?await revealRouteContent\(view\)/);
  assert.match(router, /const sequence = \+\+navigationSequence;\s*keepInitialTabLoaderVisible\(\);\s*removeRouteTransitionLoader\(\)/);
  assert.match(router, /activatePrivateGroupView\(\{ reveal: !revealAfterLifecycle \}\)[\s\S]*?if \(revealAfterLifecycle\)[\s\S]*?await revealRouteAfterLoader\(activeView, \{ useInitialTabLoader, transitionLoader, sequence \}\)/);
  assert.match(router, /if \(revealAfterLifecycle\)\s*\{\s*await revealRouteAfterLoader\(activeView, \{ useInitialTabLoader, transitionLoader, sequence \}\);\s*\}/);
  assert.match(router, /runOkumalarBackgroundWork\(\{ animateRefresh: true \}\)/);
  assert.match(router, /const refreshOptions = options\.animateRefresh === true \? \{ animateRefresh: true \} : undefined;[\s\S]*?loadUserCards\(refreshOptions\)[\s\S]*?loadMonthlyCalendar\(refreshOptions\)[\s\S]*?renderLongestSeries\(refreshOptions\)[\s\S]*?loadReadingStats\(refreshOptions\)/);
  assert.match(router, /function replayReadingPrimarySectionReveal\(view\)[\s\S]*?\.reading-message-panels-content > \*[\s\S]*?window\.replayReadingContentReveal\?\.\(element\)/);
  assert.doesNotMatch(router, /\.ok-today \.ok-card:not\(\[hidden\]\)/);
  assert.match(router, /if \(revealAfterLifecycle\)[\s\S]*?await revealRouteAfterLoader[\s\S]*?revealPendingReadingMessagePanels\?\.\(activeView\)[\s\S]*?if \(route\.name === 'okumalar'\)[\s\S]*?replayReadingPrimarySectionReveal\(activeView\)/);
  assert.doesNotMatch(router, /is-refresh-revealing/);
  assert.match(readClient('features/readings/reading-reveal.css'), /\.reading-message-panels-content > \.reading-scroll-reveal:not\(\.is-revealed\)[^}]*translateY\(20px\)[\s\S]*?animation-name:\s*reading-viewport-reveal-compact/);
  assert.match(readClient('features/readings/reading-message-panels.js'), /panel\.classList\.add\('message-fade-in'\);[\s\S]*?!panel\.classList\.contains\('reading-scroll-reveal'\)[\s\S]*?panel\.classList\.add\('reading-content-reveal'\)/);
  assert.doesNotMatch(router, /Promise\.all\(\[revealPromise, hide(?:InitialTabLoader|RouteTransitionLoader)/);
  assert.doesNotMatch(router, /CACHED_ROUTE_STATUS_DELAY_MS|scheduleStatus|routeStatusShowTimer/);
  assert.match(router, /window\.waitForRoutePlaceholder\s*=\s*async function/);
  assert.doesNotMatch(router, /prepareRoutePlaceholders/);
  assert.match(router, /deferOkumalarResumeReveal[\s\S]*?lifecycleCache\.has\(activeView\)[\s\S]*?!warmedViews\.has\(activeView\)[\s\S]*?if \(!deferOkumalarResumeReveal && !revealAfterLifecycle\)/);
  assert.match(router, /if \(resumeBeforeReveal\)[\s\S]*?is-preparing-return[\s\S]*?await activeLifecycle\.resume\(\)[\s\S]*?revealRouteContent\(activeView, !resumeBeforeReveal\)[\s\S]*?classList\.remove\('is-preparing-return'\)/);
  assert.doesNotMatch(router, /is-restoring-position|tracker-table-layout/);
  assert.match(router, /activeLifecycle\?\.prepareBeforeReveal === true[\s\S]*?await activeLifecycle\.resume\(\)[\s\S]*?if \(!revealAfterLifecycle && !activeView\.classList\.contains\('visible'\)\)/);
  assert.match(router, /isReturningToOkumalar[\s\S]*?lifecycleCache\.has\(view\)[\s\S]*?classList\.toggle\('is-resuming', isReturningToOkumalar\)/);
  assert.match(shellStyles, /\.tab-view-okumalar\.is-resuming\.visible[\s\S]*?animation:\s*none[\s\S]*?\.reading-content-reveal[\s\S]*?transition:\s*none !important/);
  assert.doesNotMatch(shellStyles, /tracker-table-layout|week-navigation/);
  assert.match(shellStyles, /\.tab-view\.is-preparing-return\s*\{[^}]*visibility:\s*hidden/s);
  assert.doesNotMatch(router, /querySelectorAll\(['"]\.scroll-fade-in/);
  assert.match(commonStyles, /\.scroll-fade-in\s*\{[^}]*opacity:\s*1;[^}]*transform:\s*none;[^}]*transition:\s*none;/s);
  // Sıralama: yapışık "Senin sıran" paneli yoktur; kendi satırı listede vurgulanır.
  assert.doesNotMatch(userCardStyles, /ok-ranking-me\b/);
  assert.match(messagePanelStyles, /\.league-promotion-message,[\s\S]*?opacity:\s*1;[\s\S]*?transform:\s*none;/);
  assert.doesNotMatch(readClient('features/readings/analytics/user-cards.js'), /userCardScrollObserver|cardScrollObserver/);
  // İstatistik Chart.js kullanmaz; grafikler yalın SVG/CSS'tir.
  const stats = readClient('features/readings/analytics/okumalar-stats.js');
  assert.doesNotMatch(stats, /new Chart\(|ensureChartLibraries/);
  assert.doesNotMatch(readClient('shared/third-party.js') + readClient('features/groups/group-bootstrap.js'), /chart\.js|ensureChartLibraries/);
  ['stats-section', 'monthly', 'longest-series'].forEach(name => {
    assert.ok(!fs.existsSync(path.join(clientDir, 'features', 'readings', 'analytics', name + '.js')));
  });
  assert.match(stats, /<svg \$\{revealAttrs\('haftalik-grafik', source\.loading, 'ok-line'\)\}[\s\S]*?ok-line-path/);
  assert.doesNotMatch(okumalarInit, /window\.initializeHomeTefekkurWindow/);
  assert.doesNotMatch(router, /portalOkumalarOverlays|revealLeagueInfoBar|syncAuthenticatedUserAreas|initializeReadingJourney/);
  assert.match(okumalarInit, /await window\.initializeGroupPage\(\);[\s\S]*?window\.RoTaKipOkumalarSections\?\.init\(\);[\s\S]*?stageReadingPrimaryContent\(\);[\s\S]*?initializeOkumalarCore\(\)/);
  assert.match(okumalarInit, /resume\(\)[\s\S]*?window\.RoTaKipOkumalarSections\?\.syncFromUrl\(\)/);
  assert.match(router, /async function prepareReadingPrimaryContent\(\)[\s\S]*?renderReadingMessagePanels[\s\S]*?renderOkumalarToday/);
  assert.match(okumalarInit, /resume\(\)[\s\S]*?runOkumalarBackgroundWork\(\{ animateRefresh: true \}\)/);
  assert.match(okumalarInit, /prepareBeforeReveal:\s*true[\s\S]*?resume\(\)[\s\S]*?await prepareReadingPrimaryContent\(\)/);
  assert.doesNotMatch(okumalarInit, /captureTrackerTableScrollPosition/);
  assert.match(router, /function runOkumalarBackgroundWork\(options = \{\}\)[\s\S]*?window\.loadUserCards[\s\S]*?window\.loadMonthlyCalendar[\s\S]*?window\.renderLongestSeries[\s\S]*?window\.loadReadingStats/);
  assert.match(router, /OKUMALAR_BACKGROUND_ASSETS[\s\S]*?statistics:[\s\S]*?management:[\s\S]*?groupUi:/);
  assert.match(router, /loadAssetGroup[\s\S]*?Promise\.allSettled\(\[[\s\S]*?loadBundleStyles/);
  assert.match(router, /function revealReadingPrimaryContent\(\)[\s\S]*?messagePanels\.hidden = false/);
  assert.doesNotMatch(router, /function runOkumalarBackgroundWork\(options = \{\}\)[\s\S]*?\['okuma mesajları'/);
  assert.match(router, /Promise\.allSettled\(tasks\.map/);
  assert.match(okumalarInit, /await prepareReadingPrimaryContent\(\);\s*revealReadingPrimaryContent\(\);\s*const background = runOkumalarBackgroundWork\(\);[\s\S]*?await background\.waitForSection\(window\.RoTaKipOkumalarSections\?\.active\)/);
  // Açılan bölümün parçası (istatistik / yönetim) çizilince olay yayılır; bölüm iskeletten gerçek kartlara geçer.
  assert.match(router, /OKUMALAR_SECTION_PARTS[\s\S]*?ben: \['statistics'\][\s\S]*?yonetim: \['management'\]/);
  assert.match(router, /rotakip:okumalar-part-ready/);
  assert.match(router, /activeLifecycle\?\.readyForPrefetch[\s\S]*?schedulePrefetch\(route\)/);
  assert.match(okumalarInit, /monthShareModal/);
  assert.match(routeConfig, /tesbihat:\s*\{ scripts:\s*\['tesbihat\.min\.js'\], styles:\s*\['tesbihat\.min\.css'\] \}/);
  assert.match(router, /tesbihat:\s*window\.RoTaKipTesbihatTab/);
  const buildAssets = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');
  assert.match(buildAssets, /tesbihat:\s*\{[\s\S]*?css:\s*\['\.\.\/\.\.\/shared\/bottom-sheet\.css', '\.\.\/\.\.\/shared\/arabic-marks\.css', 'tesbihat-base\.css', 'tesbihat-home\.css', 'tesbihat-daily\.css', 'tesbihat-tools\.css', 'tesbihat-tool-page\.css', '\.\.\/\.\.\/shared\/prayer-log\.css', 'tesbihat-namaz\.css', 'tesbihat-zikirmatik\.css', 'tesbihat-kible\.css', 'tesbihat-imsakiye\.css', 'tesbihat-camiler\.css', 'tesbihat-dini-gunler\.css', 'tesbihat-kazalar\.css', 'tesbihat-asri-serifler\.css', 'location-picker\.css', 'tesbihat-reader\.css', 'tesbihat-settings\.css', 'tesbihat-widgets\.css', 'tesbihat-battery\.css', '\.\.\/\.\.\/shared\/share-studio\.css'\][\s\S]*?'\.\.\/\.\.\/shared\/quote-card\.js',\s*'\.\.\/\.\.\/shared\/share-studio\.js',\s*'\.\.\/\.\.\/shared\/bottom-sheet\.js',[\s\S]*?'\.\.\/\.\.\/shared\/arabic-marks\.js',[\s\S]*?'\.\.\/\.\.\/shared\/prayer-log\.js',\s*'tesbihat-utils\.js',\s*'tesbihat-store\.js',\s*'prayer-schedule\.js',\s*'tesbihat-home\.js',\s*'tesbihat-daily\.js',\s*'tesbihat-widgets\.js',\s*'location-picker\.js',\s*'tesbihat-reader\.js',\s*'tesbihat-settings\.js',\s*'tesbihat-health\.js',\s*'tesbihat-battery\.js',\s*'tesbihat-zikirmatik\.js',\s*'tesbihat-kible-math\.js',\s*'tesbihat-kible\.js',\s*'tesbihat-imsakiye\.js',\s*'tesbihat-camiler\.js',\s*'tesbihat-dini-gunler-data\.js',\s*'tesbihat-dini-gunler\.js',\s*'tesbihat-kazalar-data\.js',\s*'tesbihat-kazalar\.js',\s*'tesbihat-namaz\.js',\s*'tesbihat-asri-serifler\.js',\s*'tesbihat-tab\.js'/);
  assert.match(buildAssets, /'tefekkur-core\.js',\s*'\.\.\/\.\.\/shared\/quote-card\.js',\s*'\.\.\/\.\.\/shared\/share-studio\.js',\s*'tefekkur-share\.js'/);
  assert.match(buildAssets, /'tefekkur-ilahi\.css', 'tefekkur-kuran\.css', 'tefekkur-seri\.css', 'tefekkur-podcast\.css', '\.\.\/\.\.\/shared\/book-cover\.css', 'tefekkur-risale\.css', 'tefekkur-belgesel\.css', 'tefekkur-iman\.css', '\.\.\/articles\/book-glossary\.css', 'tefekkur-pencere\.css', 'tefekkur-canli\.css', 'tefekkur-anlik\.css', 'tefekkur-nur\.css', '\.\.\/\.\.\/shared\/share-studio\.css'\]/);
  // Paylaş düğmesi ayarlı görsel penceresini açar; pencere kendi çiziminden kopyalar, kaydeder ve paylaşır.
  assert.match(readClient('features/tefekkur/tefekkur-share.js'), /RoTaKipShareStudio\.open\(/);
  assert.match(readClient('features/tesbihat/tesbihat-daily.js'), /RoTaKipShareStudio\.open\(/);
  const shareStudio = readClient('shared/share-studio.js');
  for (const format of ['dikey', 'kare', 'yatay', 'otomatik', 'orijinal']) assert.match(shareStudio, new RegExp(`'${format}'`));
  assert.match(shareStudio, /data-studio-action="copy"[\s\S]*?data-studio-action="save"[\s\S]*?data-studio-action="share"/);
  // Hazır arka plan fotoğrafları: quote-card.js'teki her grup sayısı kadar görsel + önizleme vardır ve künyesi tutulur.
  const backgroundsDir = path.join(projectRoot, 'public', 'images', 'share-backgrounds');
  const pictureGroups = [...readClient('shared/quote-card.js').matchAll(/\{ key: '([a-z]+)', label: '[^']+', count: (\d+) \}/g)];
  assert.ok(pictureGroups.length >= 8);
  const credits = JSON.parse(fs.readFileSync(path.join(backgroundsDir, 'credits.json'), 'utf8'));
  for (const [, group, count] of pictureGroups) {
    for (let index = 1; index <= Number(count); index++) {
      for (const suffix of ['.webp', '-thumb.webp']) assert.ok(fs.existsSync(path.join(backgroundsDir, `${group}-${index}${suffix}`)), `${group}-${index}${suffix}`);
      assert.ok(credits.some(entry => entry.file === `${group}-${index}.webp` && entry.source), `${group}-${index} künyesi`);
    }
  }
  // Günün Ayeti kartı: araçların altında, Tefekkür metinlerinden tarihe göre seçilir.
  assert.match(readPublic('fragments/tesbihat.html'), /id="tesbihatTimes"[\s\S]*?id="tesbihatDaily"[\s\S]*?Günün Ayeti[\s\S]*?Günün Hadisi[\s\S]*?Günün Vecizesi[\s\S]*?data-daily-action="share"[\s\S]*?data-daily-action="copy"[\s\S]*?data-daily-action="download"[\s\S]*?data-daily-action="save"/);
  assert.match(readClient('features/tesbihat/tesbihat-daily.js'), /\/api\/tefekkur\/texts\/[\s\S]*?dayNumber\(dateKey\) % items\.length/);
  const tesbihatTab = readClient('features/tesbihat/tesbihat-tab.js');
  assert.match(tesbihatTab, /window\.RoTaKipTesbihatTab = \{\s*prepareBeforeReveal: true/);
  assert.match(tesbihatTab, /params\.has\('konum'\)[\s\S]*?view: 'reader', vakit, tur: Object\.hasOwn\(ns\.TUR_LABELS, tur\) \? tur : ns\.preferredTur\(\)/);
  assert.match(readClient('features/tesbihat/prayer-schedule.js'), /DEFAULT_LOCATION_ID = 9541;/);
  assert.doesNotMatch(readClient('shell/shell.css'), /tesbihat-preparation/);
  // Tesbihat'ta dış sarmalayıcı kaymaz; kayma görünümlerin kendisinde (tek katman).
  assert.match(readClient('shell/shell.css'), /\.tab-view-tesbihat\.visible\s*\{[^}]*transform:\s*none;[^}]*animation:\s*none;/);
  assert.match(readClient('features/tesbihat/tesbihat-base.css'), /\.tab-view-tesbihat\.visible \.tesbihat-page \.tesbihat-view:not\(\[hidden\]\)\s*\{[^}]*tesbihat-view-in 0\.34s cubic-bezier\(0\.33, 0, 0\.3, 1\) both/);
  assert.match(readClient('features/tesbihat/tesbihat-base.css'), /@keyframes tesbihat-view-in\s*\{\s*from\s*\{\s*opacity:\s*0;\s*\}\s*to\s*\{\s*opacity:\s*1;\s*\}\s*\}/);
  // Eski giriş noktaları korunur; hepsi tek çizimi zamanlar, bölüm gizliyken çizim ertelenir.
  assert.match(stats, /window\.loadReadingStats = scheduleRender;[\s\S]*?window\.loadMonthlyCalendar = scheduleRender;[\s\S]*?window\.renderLongestSeries = scheduleRender;[\s\S]*?window\.refreshMonthlyCalendarForUser = scheduleRender;/);
  assert.match(stats, /if \(!groupVisible && !ownVisible\) \{\s*state\.dirty = true;\s*return;/);
  assert.match(stats, /openOkumalarDaySheet\?\.\(date, \{ userId: view\.userId \}\)/);
  // Alışkanlık takvimi tek bileşendir: Bugün'de üye sabit, Grup'ta üye de seçilir; ikisinde de alışkanlık seçilir.
  assert.match(stats, /const habit = habitCalendarCard\(habitConfig\);[\s\S]*?bindHabitCalendar\(\(ctx\.split \|\| container\)\.querySelector\('\.ok-habit-calendar'\), habitConfig\)/);
  assert.match(stats, /const habit = habitCalendarCard\(groupHabitConfig\);[\s\S]*?bindHabitCalendar\(panel\.querySelector\('\.ok-habit-calendar'\), groupHabitConfig\)/);
  assert.match(stats, /const habitConfig = \{ view: ctx\.habit, pickUser: false, user, share: true/);
  assert.match(stats, /const groupHabitConfig = \{[\s\S]*?pickUser: true/);
  // Telefonda çizelge/takvim ve güç grafikleri geçişli tek karttadır; ilk görünümler çizelge ve günlüktür.
  assert.match(stats, /names: \{ cizelge: 'Çizelge', takvim: 'Takvim' \}[\s\S]*?names: \{ gunluk: 'Günlük', haftalik: 'Haftalık', yillik: 'Yıllık' \}/);
  assert.match(stats, /const charts = mobileQuery\.matches\s*\? \[chartSwitchMarkup\('kayit', switchChoices\.grup, records\), chartSwitchMarkup\('guc', switchChoices\.grup, powers\)\]/);
  assert.match(stats, /data-habit-pick="user"[\s\S]*?data-habit-pick="field"/);
  // Son 63 gün çetele deposundan, daha eski aylar /api/cetele'den ay ay alınır.
  assert.match(stats, /const CETELE_STORE_DAYS = 63;/);
  assert.match(stats, /\/api\/cetele\/\$\{encodeURIComponent\(groupId\)\}\?from=\$\{monthKey\}-01&to=\$\{monthEndKey\(monthKey\)\}/);
  assert.doesNotMatch(stats, /function calendarCard|data-month-step|ok-calendar-share/);
  assert.match(stats, /function canEditCalendar\(userId\)[\s\S]*?String\(userId\) === String\(me\.userId\) \|\| me\.userAuthority === 'admin'/);
  assert.doesNotMatch(stats, /isCeteleGroup/);
  // Eski tek kaynaklı yenileme: okuma değişince sıralama ve istatistik birlikte yenilenir.
  assert.match(readClient('features/readings/okumalar-core.js'), /function refreshViews\(\)[\s\S]*?renderReadingMessagePanels[\s\S]*?renderOkumalarToday[\s\S]*?loadUserCards\?\.\(\{ animateRefresh: true \}\)[\s\S]*?loadReadingStats\?\.\(\{ animateRefresh: true \}\)/);
  // Lig ve gün hesabının tek kaynağı reading-metrics.js'tir.
  const readingMetrics = readClient('features/groups/reading-metrics.js');
  assert.match(readingMetrics, /window\.RoTaKipReadingMetrics = Object\.freeze\(\{[\s\S]*?leagueFor[\s\S]*?leagueProgress[\s\S]*?badgesFor/);
  assert.doesNotMatch(router, /İçerik yükleniyor|Grup erişimi doğrulanıyor|Bölüm hazırlanıyor/);
  assert.doesNotMatch(readPublic('app-shell.html'), /<span>İçerik yükleniyor/);
  assert.match(readPublic('fragments/okumalar.html'), /class="reading-message-panels"[^>]*hidden/);
  assert.doesNotMatch(readPublic('fragments/okumalar.html'), /longest-series-loading|stats-loading/);
  assert.doesNotMatch(readPublic('fragments/okumalar.html'), /Placeholder|placeholder-|tracker-table-placeholder/);
  assert.ok(!fs.existsSync(path.join(clientDir, 'features', 'readings', 'statistics-layout.css')));
  assert.match(readClient('features/readings/reading-message-panels.js'), /container\.replaceChildren\(\)/);
  assert.doesNotMatch(readClient('features/readings/analytics/user-cards.js'), /userCardsPlaceholder/);
  assert.doesNotMatch(readClient('features/readings/analytics/user-cards.js'), /leagueInfoPlaceholder/);
  const readingRevealStyles = readClient('features/readings/reading-reveal.css');
  assert.match(readingRevealStyles, /\.reading-content-reveal\s*\{[^}]*reading-content-reveal 0\.6s ease-out both/);
  assert.match(readingRevealStyles, /\.reading-scroll-reveal:not\(\.is-revealed\)\s*\{[^}]*translateY\(50px\)/);
  assert.doesNotMatch(readingRevealStyles, /user-cards-title|leaderboard-sort-bar|user-stats-info-area|league-info-bar/);
  assert.match(readingRevealStyles, /@keyframes reading-content-reveal\s*\{[\s\S]*?from\s*\{[^}]*translateY\(20px\)/);
  assert.match(readClient('features/readings/reading-reveal.css'), /\.reading-scroll-reveal\.is-revealed\s*\{[^}]*reading-viewport-reveal 0\.6s ease-out both/s);
  assert.doesNotMatch(readClient('features/readings/reading-reveal.css'), /0\.7s/);
  assert.match(messagePanelStyles, /\.reading-message-panel-pending\s*\{[^}]*translateY\(20px\)/);
  assert.match(readingRevealStyles, /\.tab-view-okumalar\s*\{[^}]*--reading-auth-toggle-duration:\s*0\.8s/);
  const readingRevealManager = readClient('features/readings/reading-reveal.js');
  assert.match(readingRevealManager, /MAX_REVEAL_VISIBLE_PIXELS = 120[\s\S]*?getVisibleViewportBottom[\s\S]*?querySelector\('\.app-navigation'\)[\s\S]*?navigationRect\.top > 0[\s\S]*?navigationRect\.bottom >= viewportHeight - 1[\s\S]*?viewportBottom = getVisibleViewportBottom\(viewportHeight\)[\s\S]*?requiredHeight = Math\.min\([\s\S]*?\* 0\.1, MAX_REVEAL_VISIBLE_PIXELS\)/);
  assert.match(readingRevealManager, /!entry\.isIntersecting[\s\S]*?resetReveal\(entry\.target\)[\s\S]*?threshold:\s*0[\s\S]*?rootMargin:\s*'0px'[\s\S]*?observeReadingScrollReveal[\s\S]*?replayReadingContentReveal/);
  const ranking = readClient('features/readings/analytics/user-cards.js');
  assert.match(ranking, /window\.loadUserCards = scheduleRender;/);
  assert.match(ranking, /const DEFAULT_MODE = 'today'/);
  assert.doesNotMatch(ranking, /leaderboardSort|localStorage/);
  assert.doesNotMatch(ranking, /watchMyRow|okumalarRankingMe\b/);
  assert.match(readClient('features/readings/group-management.js'), /syncGroupManagementVisibility[\s\S]*?renderUserList\(\);\s*loadGroupSettings\(\);\s*window\.renderOkumalarManage\?\.\(\);/);
  assert.match(readClient('features/readings/group-management.js'), /if \(!document\.body\.classList\.contains\('app-shell-body'\)\)/);
  assert.match(readClient('features/groups/group-bootstrap.js'), /if \(!Object\.hasOwn\(window, 'initialAllData'\)\) window\.initialAllData = null;/);
  assert.doesNotMatch(readClient('features/groups/group-bootstrap.js'), /this\._rebuildIndexes\(\);\s*await this\._buildLongestStreaks\(\)/);
  assert.match(readClient('features/groups/group-bootstrap.js'), /ensureLongestStreaks\(\)[\s\S]*?longestStreaksPromise/);
  assert.doesNotMatch(stats, /waitForRoutePlaceholder/);
  assert.doesNotMatch(readClient('features/videos/videos-feed.js'), /waitForRoutePlaceholder/);
  assert.match(readClient('features/articles/articles.js'), /await this\.waitForImages\(entry\.articles\)/);
  assert.doesNotMatch(readClient('features/articles/articles.js'), /waitForRoutePlaceholder/);
  assert.doesNotMatch(readClient('features/tefekkur/tefekkur-slider.js'), /waitForRoutePlaceholder|loading-placeholder/);
  assert.doesNotMatch(readClient('shell/shell.css'), /tab-view[\s\S]*?scale\(0\.995\)/);
});

test('her route birleşiminde DOM kimlikleri benzersizdir', () => {
  const shared = ['app-shell.html', 'fragments/footer.html', 'fragments/global-overlays.html'];
  [
    [...shared, 'fragments/gruplar.html'],
    [...shared, 'fragments/common-overlays.html', 'fragments/group-header.html', 'fragments/okumalar.html'],
    [...shared, 'fragments/tesbihat.html'],
    [...shared, 'fragments/videos.html'],
    [...shared, 'fragments/tefekkur.html'],
    [...shared, 'fragments/library.html']
  ].forEach(assertUniqueIds);
});

test('grup pencereleri global sekmelerde yüklenmez', () => {
  const router = readPublic('app/shell-router.js');
  const shellSetup = router.match(/async function ensureShellFragments\(\)[\s\S]*?\n}/)?.[0] || '';
  const groupSetup = router.match(/async function ensureGroupCommon\([\s\S]*?\n}/)?.[0] || '';
  const globalOverlays = readPublic('fragments/global-overlays.html');
  const commonOverlays = readPublic('fragments/common-overlays.html');
  assert.match(shellSetup, /global-overlays\.html/);
  assert.doesNotMatch(shellSetup, /common-overlays\.html/);
  assert.match(groupSetup, /common-overlays\.html/);
  assert.match(router, /overlayRoot\.hidden = true/);
  assert.match(globalOverlays, /id="sharePanel"[\s\S]*?id="closeSharePanel"[\s\S]*?id="downloadImageBtn"/);
  assert.doesNotMatch(commonOverlays, /id="sharePanel"/);
  assert.doesNotMatch(commonOverlays, /id="scrollToTopBtn"/);
  assert.match(readClient('shared/share-modal.css'), /\.share-panel\s*\{/);
  assert.doesNotMatch(readClient('features/tefekkur/tefekkur-base.css'), /\.share-panel\s*\{/);
  assert.doesNotMatch(readClient('features/tefekkur/tefekkur-share.js'), /sharePanel|ensureHtml2Canvas/);
});

test('eski yüzen grup navigasyonu kaldırılmıştır', () => {
  const legacyFloatingNavigation = /createNavigationButtons|showAdminIndicator|admin-indicator|scroll-to-main-button|quotes-button|videos-button|articles-button/;
  const sources = [
    readClient('features/groups/admin-modal.js'),
    readClient('features/groups/admin-modal.css'),
    readClient('features/groups/group-bootstrap.js'),
    readClient('features/readings/group-management.js'),
    readPublic('app/shell-router.js')
  ];

  sources.forEach(source => assert.doesNotMatch(source, legacyFloatingNavigation));
  assert.match(
    readClient('features/readings/group-management.js'),
    /syncGroupManagementVisibility[\s\S]*?LocalStorageManager\.isAdmin\(\)[\s\S]*?managementRoot\.style\.display = isAdmin \? '' : 'none'/
  );
});

test('gizli grup okuma verilerini yüklemeden mevcut giriş panelini açar', () => {
  const router = readPublic('app/shell-router.js');
  const privateGroupBranch = router.match(/if \(!groupContext\.canRead\)[\s\S]*?\n\s*}/)?.[0] || '';

  assert.match(privateGroupBranch, /ensureGroupCommon/);
  assert.match(privateGroupBranch, /activatePrivateGroupView/);
  assert.match(privateGroupBranch, /initializeGroupUi/);
  assert.match(privateGroupBranch, /initializeGroupPage/);
  assert.doesNotMatch(privateGroupBranch, /loadGroupData|private-group-message/);
  assert.match(router, /if \(!groupContext\.canRead\)[\s\S]*?return;[\s\S]*?loadGroupData\(groupContext\)/);
});

test('Avatar seçici pencereleri tek ortak bileşendir ve üye özeti iki sütunludur', () => {
  const baseStyles = readClient('shell/base.css');
  const cardStyles = readClient('features/readings/analytics/user-cards.css');
  const overlays = readPublic('fragments/common-overlays.html');
  const directoryHtml = readPublic('fragments/gruplar.html');
  const avatarModalIds = [
    ...(overlays.match(/id="\w+" class="avatar-pick-modal"/g) || []),
    ...(directoryHtml.match(/id="\w+" class="avatar-pick-modal"/g) || [])
  ].map(match => match.match(/id="(\w+)"/)[1]).sort();
  assert.deepEqual(avatarModalIds, [
    'readyImagesModal'
  ]);
  assert.doesNotMatch(overlays + directoryHtml, /ready-images-modal|profile-avatar-modal|avatar-grid"/);
  // Shell her sayfada yüklüdür: pencere, hangi özellik paketi yüklenmiş olursa olsun gizli başlar ve aynı görünür.
  assert.match(baseStyles, /\.avatar-pick-modal\s*\{[^}]*display:\s*none;[^}]*position:\s*fixed;/s);
  assert.match(baseStyles, /\.avatar-pick-modal\.show\s*\{[^}]*display:\s*flex;/s);
  assert.match(baseStyles, /\.avatar-pick-item\s*\{[^}]*width:\s*var\(--avatar-pick-size, 80px\)/s);
  assert.match(baseStyles, /@media \(max-width: 768px\)\s*\{\s*\.avatar-pick-modal\s*\{[^}]*--avatar-pick-size:\s*68px/s);
  assert.doesNotMatch(cardStyles, /\.user-card\b/);
  assert.match(cardStyles, /\.ok-member-facts\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/s);
});

test('Ben bölümü oturuma bağlıdır; okuma alanı tek dokunuşla girilir ve çetele deposundan yazılır', () => {
  const today = readClient('features/readings/okumalar-today.js');
  const store = readClient('features/readings/cetele-store.js');
  const sections = readClient('features/readings/okumalar-tab.js');
  const bootstrap = readClient('features/groups/group-bootstrap.js');
  const dailyGift = readClient('features/daily-gift/daily-gift.js');
  const core = readClient('features/readings/okumalar-core.js');

  // Misafir için ayrı giriş kartı yoktur (giriş düğmesi kapaktadır); Bugün'de grup bugünü kartı da yoktur.
  assert.doesNotMatch(today, /is-guest|ok-checkin|data-action="login"/);
  assert.match(today, /if \(entry\) entry\.hidden = !user;\s*if \(mine\) mine\.hidden = !user;/);
  assert.doesNotMatch(today, /renderGroupToday|okumalarGroupToday/);
  assert.match(today, /window\.openOkumalarMemberEntry = /);
  // Okuma alanı diğer günlük alanlarla aynı hap düğmelerle tek kartta yazılır; ayrı sayı girişi yoktur.
  // Her alışkanlığın hapları aynı biçimdedir: önce olumlu, sonra olumsuz seçenekler (sayı ya da yazı).
  assert.match(today, /fields\.map\(field => [\s\S]*?numberFieldMarkup\(form, field, values\[field\.key\]\)/);
  assert.match(today, /function choiceChips\(field\)[\s\S]*?field\.positiveOptions[\s\S]*?field\.negativeOptions/);
  assert.match(today, /ct-chip-negative[\s\S]*?data-chip="\$\{index\}"/);
  assert.doesNotMatch(today, /zeroLabel|doneLabel/);
  assert.doesNotMatch(today, /data-main-input|data-step=|data-quick=|ok-main/);
  // Değişiklikler taslakta tutulur; "Kaydet" hepsini tek seferde yazar, "Temizle" tüm alanları boşaltır.
  assert.match(today, /function setNumberField\(form, field, value\) \{\s*if \(!canWrite\(form\.date\)\) return;\s*setDraft\(form, field, value\);/);
  assert.match(today, /function saveForm\(form\)[\s\S]*?missingRequired\(displayValues\(form, date\)\)[\s\S]*?cetele\(\)\.setValues\(form\.userId, date, changes\)[\s\S]*?celebrate\(form, before, date\)/);
  assert.match(today, /function clearForm\(form\)[\s\S]*?setDraft\(form, field, null\)/);
  assert.match(today, /ok-secondary-btn[\s\S]*?ok-save-btn/);
  assert.match(today, /function secondaryButtonState[\s\S]*?isDirty\(form\)[\s\S]*?action: 'discard'[\s\S]*?label: 'Geri al'[\s\S]*?action: 'clear'/);
  assert.match(today, /function discardDraft\(form\)[\s\S]*?form\.drafts\.delete\(form\.date\)/);
  assert.doesNotMatch(today, /cetele\(\)\.setValue\(/);
  // Form alanının zemini okuma durumuna göre renk değiştirmez.
  assert.doesNotMatch(readClient('features/readings/okumalar-today.css'), /\.ok-extras\.is-(read|missed)/);
  // Yazma yetkisi ve tarih politikası ortak kuraldan gelir; yalnız düzenlenebilen günler seçilebilir.
  assert.match(today, /function canWrite\(date\)[\s\S]*?checkSessionTimeout[\s\S]*?showReadingEditRestrictionInfo\?\.\('future'\)[\s\S]*?isEditable\(date\)/);
  assert.match(today, /function editableDays\(\)[\s\S]*?if \(isEditable\(date\)\) days\.push\(date\)/);
  // Yönetici bir üyeye dokunup onun gününü alttan açılan panelde doldurur.
  assert.match(today, /function openMemberEntry\(userId, date\)[\s\S]*?RoTaKipBottomSheet\.open/);
  assert.match(readClient('features/readings/analytics/user-cards.js'), /isAdmin\(\) && window\.openOkumalarMemberEntry[\s\S]*?data-action="entry"/);
  // Okuma alanının değeri globalDataStore'a hemen yansır; lig, seri ve sıralama oradan hesaplanır.
  assert.match(store, /function applyValue\(userId, date, fieldKey, value\)[\s\S]*?fieldKey === readField\(\)\.key[\s\S]*?applyReadingLocally\(userId, date, readingForValue/);
  assert.match(store, /function setValues\(userId, date, changes\)[\s\S]*?applyValue[\s\S]*?return flush\(String\(userId\), date\)/);
  assert.match(store, /function applyReadingLocally[\s\S]*?store\.applyLocalUpdate[\s\S]*?schedulePostToggleUiRefresh/);
  assert.match(store, /\/api\/cetele\/\$\{encodeURIComponent\(state\.groupId\)\}\/entry/);
  assert.match(core, /window\.schedulePostToggleUiRefresh = function[\s\S]*?refreshViews\(\)/);
  // Kutlama: lig atlama, seri eşiği ya da günün ilk okuması.
  assert.match(today, /nextLeague\.name !== previousLeague\.name[\s\S]*?MILESTONES\.includes\(after\.streak\)[\s\S]*?autoClose: 4000/);
  // Yönetim bölümü yalnız yöneticiye açılır; oturum değişince sekmeler yenilenir.
  assert.match(sections, /if \(requested === 'yonetim' && !isAdmin\(\)\) return DEFAULT_SECTION;/);
  assert.match(sections, /adminTab\.hidden = !isAdmin\(\)/);
  assert.match(sections, /addEventListener\('rotakip:auth-changed'/);
  assert.match(sections, /const LEGACY_SECTIONS = \{ bugun: 'ben', tablo: 'grup', istatistik: 'grup', siralama: 'grup' \};/);
  assert.match(bootstrap, /static loginUser[\s\S]*?dispatchEvent\(new Event\('rotakip:auth-changed'\)\)[\s\S]*?static logoutUser[\s\S]*?dispatchEvent\(new Event\('rotakip:auth-changed'\)\)/);
  assert.match(sections, /history\[options\.replace \? 'replaceState' : 'pushState'\]\(\{ rotakipOkumalarSection: target \}/);
  // Ben: Günün zikri (Zikirmatik'te seçili açılır) ve Günün esması; Grup: Günün videosu ve Günün makalesi.
  assert.match(today, /button\('zikir', 'fa-solid fa-bullseye', 'Günün zikri'[\s\S]*?button\('gift', 'fa-solid fa-star-and-crescent', 'Günün esması'/);
  assert.match(today, /'\/tesbihat\?arac=zikirmatik&zikir=gunun', \{ historyState: \{ rotakipTesbihat: true \} \}/);
  assert.match(readClient('features/readings/analytics/okumalar-stats.js'), /button\('video', 'fa-solid fa-circle-play', 'Günün videosu'\)\}\s*\$\{button\('article', 'fa-solid fa-feather', 'Günün makalesi'\)/);
  assert.match(readClient('features/tesbihat/tesbihat-tab.js'), /params\.get\('zikir'\) === 'gunun'\) return \{ view: 'tool', tool, daily: true, resolved: true \}/);
  // Günün görevleri cihazda gün bazında tutulur; esma alttan açılan panelde gösterilir.
  assert.match(dailyGift, /window\.RoTaKipDailyTasks = Object\.freeze\(\{[\s\S]*?localStorage\.setItem\(DAILY_TASKS_KEY, JSON\.stringify\(\{ \[today\]: todayTasks \}\)\)/);
  assert.match(dailyGift, /window\.openDailyGift = async function[\s\S]*?RoTaKipBottomSheet\.open/);
});

test('route çözücü kanonik grup ve global adresleri ayırır', async () => {
  const moduleUrl = pathToFileURL(path.join(publicDir, 'app', 'route-config.js')).href;
  const routes = await import(moduleUrl);
  assert.deepEqual(routes.resolveRoute('/grup/ornek-grup/'), {
    ...routes.ROUTES.okumalar,
    groupId: 'ornek-grup'
  });
  assert.equal(routes.groupRoutePath('ornek-grup'), '/grup/ornek-grup/');
  assert.equal(routes.groupRoutePath(null), '/gruplar');
  assert.equal(routes.resolveRoute('/gruplar').name, 'groups');
  assert.equal(routes.resolveRoute('/gruplar').navigationName, 'sayfam');
  assert.equal(routes.resolveRoute('/grup/ornek-grup/').navigationName, 'sayfam');
  assert.equal(routes.resolveRoute('/'), null);
  assert.equal(routes.resolveRoute('/tesbihat').name, 'tesbihat');
  assert.equal(routes.resolveRoute('/tesbihat').requiresGroup, false);
  assert.equal(routes.resolveRoute('/videolar').requiresGroup, false);
  assert.equal(routes.resolveRoute('/tefekkur').name, 'tefekkur');
  assert.equal(routes.resolveRoute('/kitaplik').name, 'library');
  assert.equal(routes.resolveRoute('/makaleler'), null);
  assert.equal(routes.resolveRoute('/bilinmeyen'), null);
});

test('sayfa başlığı grup rotasında grup adını, global rotalarda sekme adını kullanır', () => {
  const router = readPublic('app/shell-router.js');
  assert.match(router, /document\.title = groupSuffix \? `RoTaKip\$\{groupSuffix\}` : `RoTaKip · \$\{route\.title\}`/);
});

test('sunucu Okumalar ve bağımsız sekme adreslerini sunar', () => {
  const server = [
    path.join(projectRoot, 'src', 'server', 'app.js'),
    path.join(projectRoot, 'src', 'server', 'modules', 'pages', 'page.routes.js')
  ].map(filePath => fs.readFileSync(filePath, 'utf8')).join('\n');
  // Kök adres yönlendirmez: Google uygulama adını ("RoTaKip") ana sayfada arar.
  assert.match(server, /app\.get\('\/',[\s\S]*?sendAppShell\(res, publicPath, '\/', SHELL_PAGE_META\['\/'\]\)/);
  assert.match(server, /'\/': \{\s*title: 'RoTaKip',/);
  const shell = readPublic('app-shell.html');
  assert.match(shell, /"@type": "WebSite",\s*"name": "RoTaKip"/);
  assert.match(shell, /location\.pathname !== '\/'\) return;\s*let home = '\/tesbihat';[\s\S]*?window\.history\.replaceState\(window\.history\.state, '', `\$\{home\}/);
  assert.match(server, /app\.get\('\/gruplar',[\s\S]*?sendAppShell\(res, publicPath, '\/gruplar', SHELL_PAGE_META\['\/gruplar'\]\)/);
  assert.doesNotMatch(server, /gruplar-embedded/);
  assert.match(server, /app\.get\('\/grup\/:groupId\/', \(req, res\) =>/);
  assert.match(server, /app\.get\('\/group\/:groupId', \(req, res\) =>[\s\S]*?res\.redirect\(302, appendQueryString\(target, req\.query\)\)/);
  assert.doesNotMatch(server, /app\.get\('\/grup\/:groupId\/okumalar'/);
  assert.match(server, /app\.get\(\['\/tesbihat', '\/videolar', '\/tefekkur', '\/kitaplik', '\/sayfam'\]/);
  assert.match(server, /app\.get\('\/makaleler',[\s\S]*?res\.redirect\(301, appendQueryString\('\/kitaplik', req\.query\)\)/);
  assert.doesNotMatch(server, /sendHtmlFile\(res, '(?:index|groups)\.html'\)/);
  assert.doesNotMatch(server, /app\.get\('\/:groupId'/);
});

test('tüm bağımsız sayfalar güvenli alan destekli mobil viewport tanımlar', () => {
  const viewportPattern = /<meta\s+name="viewport"\s+content="width=device-width, initial-scale=1, viewport-fit=cover">/;
  [
    'app-shell.html',
    'admin.html',
    'login-logs.html',
    'access-logs.html',
    path.join('politikalar', 'hakkimizda.html'),
    path.join('politikalar', 'gizlilik-politikasi.html'),
    path.join('politikalar', 'cerez-politikasi.html')
  ].forEach(fileName => {
    const html = fs.readFileSync(path.join(projectRoot, 'public', fileName), 'utf8');
    assert.match(html, viewportPattern, `${fileName} viewport etiketi içermeli`);
  });
});

test('grup sayfası cihaz genişliğinde açılır, Bugün kartları telefonda tek sütuna geçer', () => {
  const shell = readPublic('app-shell.html');
  const router = readPublic('app/shell-router.js');
  const buildAssets = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');
  const todayStyles = readClient('features/readings/okumalar-today.css');
  const hero = readClient('features/groups/admin-modal.css');

  assert.match(shell, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/);
  assert.doesNotMatch(shell, /width=980|legacyGroupViewport|group-legacy-viewport|syncRoTaKipViewport/);
  assert.doesNotMatch(router, /syncRoTaKipViewport/);
  assert.doesNotMatch(buildAssets, /group-legacy-viewport/);
  assert.ok(!fs.existsSync(path.join(clientDir, 'shell', 'group-legacy-viewport.css')));
  assert.match(todayStyles, /@media \(max-width: 768px\)[\s\S]*?\.ok-today\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)[\s\S]*?\.ok-today \.ok-entry \{ order: 1; \}/);
  // Grup kapağı: üst çubuk (geri, bilgi, ⋮) resmin üzerindedir; sağ alttaki eylem yalnız yöneticide Davet et'tir
  // (misafirin Katılma İsteği / Giriş Yap düğmeleri Grup'ta sıralamanın üstündedir).
  assert.match(hero, /\.okumalar-hero\s*\{[^}]*min-height:\s*220px/);
  assert.match(hero, /\.okumalar-hero-cover\.has-image\s*\{[^}]*opacity/);
  const heroFragment = readPublic('fragments/group-header.html');
  assert.match(heroFragment, /<header class="okumalar-hero"[\s\S]*?class="okumalar-hero-bar"[\s\S]*?class="showGroups[\s\S]*?id="okumalarReminderButton"[^>]*hidden[\s\S]*?id="okumalarAnnouncementsButton"[^>]*hidden[\s\S]*?id="okumalarInfoButton"[\s\S]*?id="okumalarMoreButton"[\s\S]*?id="okumalarInviteButton"[^>]*hidden/);
  assert.doesNotMatch(heroFragment, /profileButton/);
});

test('yönetim sayfaları bağımsız paketlenir ve shell tarafından ön yüklenmez', () => {
  const routes = readPublic('app/route-config.js');
  const router = readPublic('app/shell-router.js');
  const standalonePages = [
    ['admin.html', 'site-activity-admin'],
    ['access-logs.html', 'access-logs'],
    ['login-logs.html', 'login-logs']
  ];

  standalonePages.forEach(([fileName, bundleName]) => {
    const html = readPublic(fileName);
    assert.match(html, new RegExp(`href="${bundleName}\\.min\\.css\\?v=[a-f0-9]{12}"`));
    assert.match(html, new RegExp(`src="${bundleName}\\.min\\.js\\?v=[a-f0-9]{12}"`));
    assert.doesNotMatch(html, /<script>(?:.|\n)*?<\/script>/);
    // İlk veriler gelene kadar yer tutucu görünür; sahte kayıt sayısı yazmaz, sayfalama düğmeleri kapalıdır.
    assert.doesNotMatch(html, /kayıt gösteriliyor/);
    assert.match(html, /id="prevPageBtn"[^>]*disabled[\s\S]*?id="nextPageBtn"[^>]*disabled/);
    const folder = bundleName === 'site-activity-admin' ? 'site-activity-admin' : 'activity-logs';
    assert.equal(readClient(`features/${folder}/${bundleName}.js`).match(/LogSkeleton\.clear\(\)/g)?.length, 2);
  });

  const adminHtml = readPublic('admin.html');
  const activityAdmin = readClient('features/site-activity-admin/site-activity-admin.js');
  assert.match(adminHtml, /<script src="\/env\.js"><\/script>[\s\S]*?site-activity-admin\.min\.js/);
  assert.match(adminHtml, /<option value="makaleler_görüntüleme">Kitaplık sekmesi görüntüleme<\/option>/);
  assert.match(adminHtml, /<option value="kitaplik_kitap_açma">Kitaplıkta kitap açma<\/option>/);
  assert.match(activityAdmin, /window\.SITE_ACTIVITY_ADMIN_GROUP_ID/);
  assert.match(activityAdmin, /case 'makaleler_görüntüleme':\s*return 'Kitaplık sekmesi açıldı'/);
  // Sekme açılışını kabuk kaydeder (arka planda hazırlanan sekme sayılmaz); Tesbihat'tan açılan kitap sekme değiştirmez.
  assert.match(activityAdmin, /default:\s*return 'Tesbihat sekmesi açıldı'/);
  assert.match(router, /tesbihat: 'tesbihat_görüntüleme'/);
  assert.match(router, /route\.name === 'library' && history\.state\?\.rotakipTesbihatVakit \? 'tesbihat' : route\.name/);
  assert.match(router, /if \(tabName === loggedTabName\) return;/);
  assert.match(readClient('features/tesbihat/tesbihat-tab.js'), /route\.view !== 'home' && !sameTool\) logTesbihatView\(route\)/);
  assert.match(activityAdmin, /case 'kitaplik_kitap_açma':\s*return escapeHtml\('Kitaplık: ' \+ \(log\.bookTitle/);
  assert.match(activityAdmin, /if \(log\.section === 'kaydedilenler'\) return 'Kitaplık: Kaydedilen makaleler açıldı';\s*return 'Kitaplık: '/);

  assert.doesNotMatch(routes, /access-logs|login-logs|site-activity-admin|admin\.html/);
  assert.doesNotMatch(router, /access-logs|login-logs|site-activity-admin|admin\.html/);
});

test('grup yönetimi satır listesi ve alttan açılan panellerle çalışır', () => {
  const css = readClient('features/readings/group-management.css');
  const okumalar = readPublic('fragments/okumalar.html');
  const manage = readClient('features/readings/okumalar-manage.js');
  const buildAssets = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');

  // Satırlar paneli açar; formlar group-management.js'in bildiği kimliklerle gizli kapsayıcıda durur.
  const panels = Array.from(okumalar.matchAll(/data-manage-panel="([a-z]+)"/g), match => match[1]);
  assert.deepEqual(panels, ['info', 'rules', 'requests', 'logs']);
  panels.forEach(name => assert.match(okumalar, new RegExp('data-manage-body="' + name + '"')));
  assert.match(okumalar, /class="ok-manage-panels" hidden>[\s\S]*?id="groupName"[\s\S]*?id="readingEditPolicySelect"[\s\S]*?id="joinRequestsList"/);
  // Üye eklemek yok: var olan hesap kullanıcı adıyla davet edilir ya da grup davet linki paylaşılır.
  assert.doesNotMatch(okumalar, /id="newUserForm"|id="userSelectForInvite"/);
  assert.match(okumalar, /data-member-invite>[\s\S]*?Üye davet et[\s\S]*?data-group-link>[\s\S]*?Davet linki/);
  assert.match(manage, /closest\('\[data-member-invite\]'\)\)[\s\S]*?openInviteMembers\(window\.groupid\)[\s\S]*?closest\('\[data-group-link\]'\)\)[\s\S]*?openGroupLink\(window\.groupid/);
  assert.match(okumalar, /class="ok-card ok-manage-members"[\s\S]*?id="userList"[\s\S]*?<details class="managed-user-section passive-user-section">[\s\S]*?id="passiveUserList"/);
  assert.doesNotMatch(okumalar, /class="top-section"|class="bottom-section|scroll-fade-in/);
  assert.match(manage, /RoTaKipBottomSheet\.open\(\{[\s\S]*?content: body,[\s\S]*?onClose:[\s\S]*?body\.parentElement === sheet\.body\) holder\(\)\?\.appendChild\(body\)/);
  assert.doesNotMatch(okumalar, /groupAmountTypeSelect|Okuma birimi/);
  assert.doesNotMatch(manage, /isCetele|groupAmountTypeSelect|tracking-mode-changed/);
  assert.match(buildAssets, /js: \['features\/readings\/group-management\.js', 'features\/readings\/hero-theme-settings\.js', 'features\/readings\/okumalar-manage\.js'\]/);
  assert.match(css, /\.main-area\s*\{[\s\S]*?max-width:\s*100%;[\s\S]*?overflow-x:\s*clip;/);
  assert.doesNotMatch(css, /#addUserAvatarModal/);
  assert.match(css, /\.managed-user-card-column\s*\{[^}]*display:\s*contents/);
});

test('gizli grupta oturumsuz istemci okuma verisini istemez', async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async url => {
    calls.push(String(url));
    if (String(url).startsWith('/api/group/')) {
      return new Response(JSON.stringify({ group: { groupId: 'gizli-test', visibility: 'private' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (String(url).startsWith('/api/auth/me/')) {
      return new Response(JSON.stringify({ error: 'Giriş gerekli' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    throw new Error(`Beklenmeyen istek: ${url}`);
  };

  try {
    const moduleUrl = `${pathToFileURL(path.join(publicDir, 'app', 'group-context.js')).href}?test=${Date.now()}`;
    const contextModule = await import(moduleUrl);
    const context = await contextModule.resolveGroupContext('gizli-test');
    assert.equal(context.canRead, false);
    await assert.rejects(contextModule.loadGroupData(context), error => error.code === 'PRIVATE_GROUP');
    assert.equal(calls.some(url => url.startsWith('/api/all-data/')), false);
  } finally {
    global.fetch = originalFetch;
  }
});

test('her grup tek günlük çetele kullanır: ilk alan okuma (lig) alanıdır, yönetici yeni alan ekler', () => {
  const fragment = readPublic('fragments/okumalar.html');
  const buildAssets = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');
  const sections = readClient('features/readings/okumalar-tab.js');
  const store = readClient('features/readings/cetele-store.js');
  const settings = readClient('features/readings/cetele-settings.js');
  const stats = readClient('features/readings/analytics/okumalar-stats.js');
  const bootstrap = readClient('features/groups/group-bootstrap.js');
  const readingRoutes = fs.readFileSync(path.join(projectRoot, 'src', 'server', 'modules', 'readings', 'reading.routes.js'), 'utf8');
  const allClient = ['features/readings/okumalar-today.js', 'features/readings/okumalar-tab.js', 'features/readings/cetele-store.js',
    'features/readings/cetele-settings.js', 'features/readings/okumalar-manage.js', 'features/groups/group-bootstrap.js',
    'features/readings/analytics/okumalar-stats.js'].map(readClient).join('\n');

  // Takip türü ayrımı yoktur.
  assert.doesNotMatch(allClient, /trackingMode|isCeteleGroup|setCurrentGroupTracking|tracking-mode-changed|update-group-tracking/);
  assert.doesNotMatch(bootstrap, /isCeteleGroup/);
  assert.doesNotMatch(readingRoutes, /trackingMode|CETELE_MODE/);
  ['cetele-card.js', 'cetele-summary.js', 'cetele-insights.js']
    .forEach(fileName => assert.equal(fs.existsSync(path.join(clientDir, 'features', 'readings', fileName)), false, fileName));

  // Yönetim'de günlük alanlar kartı; paketler.
  assert.match(fragment, /data-okumalar-bolum="yonetim"[^>]*>\s*<div class="ok-card ct-settings" id="okumalarTrackingSettings" hidden>/);
  assert.match(buildAssets, /'features\/readings\/okumalar-today\.css',\s*'features\/readings\/cetele\.css'/);
  assert.match(buildAssets, /'features\/readings\/cetele-store\.js',\s*'features\/readings\/cetele-settings\.js',\s*'features\/readings\/okumalar-celebration\.js'/);
  assert.match(sections, /section === 'grup'\) \{[\s\S]*?window\.renderOkumalarRanking\?\.\(\);[\s\S]*?if \(!isGuest\(\)\) \{\s*window\.renderOkumalarStats\?\.\(\);[\s\S]*?section === 'yonetim'\) \{\s*window\.renderOkumalarTrackingSettings\?\.\(\);\s*window\.renderOkumalarManage/);
  assert.match(sections, /addEventListener\('rotakip:cetele-config-changed'/);

  // İlk açık alan okuma alanıdır; yoksa başa "Kitap okuma" gelir (sunucuyla aynı kural).
  assert.match(store, /function derivedConfig\(\)[\s\S]*?const readRaw = isReadFieldCandidate\(firstActive\) \? firstActive : null;[\s\S]*?if \(!readRaw\) fields\.unshift\(defaultReadField\(\)\)/);
  assert.match(store, /label: 'Kitap okuma'/);
  assert.match(store, /function readField\(\) \{\s*return activeFields\(\)\[0\];/);
  // Okuma değeri okuma kayıtlarından okunur; eski okuma grubu geçmişi aynen görünür.
  // Sayı seçildiyse miktar, yazı seçeneği seçildiyse { done, choice } (okumadım → done: false).
  assert.match(store, /function readValueOf\(userId, date\)[\s\S]*?if \(reading\.status === 'okudum' && reading\.amount !== null\) return reading\.amount;[\s\S]*?done: reading\.status === 'okudum'/);
  // Otomatik kayıt: kısa bir beklemeyle günün değerleri PUT edilir; okuma alanı yalnız değiştiyse gönderilir.
  assert.match(store, /const SAVE_DELAY_MS = 700;/);
  assert.match(store, /if \(hasRead\) values\[field\.key\] = state\.pendingReads\.get\(key\);[\s\S]*?method: 'PUT'[\s\S]*?JSON\.stringify\(\{ userId, date, values \}\)/);
  assert.match(store, /READING_EDIT_DATE_RESTRICTED[\s\S]*?applyReadingLocally\(userId, date, state\.readSnapshots\.get\(key\)\)/);

  // Ayarlar: ilk alan kapatılamaz/taşınamaz, birimi sayfa ya da dakikadır; hazır alanlar (Kur'an, Cevşen…) eklenir.
  assert.match(settings, /PUT[\s\S]*?\/api\/cetele\/\$\{encodeURIComponent\(window\.groupid\)\}\/config[\s\S]*?JSON\.stringify\(\{ fields: draft\.fields \}\)/);
  assert.doesNotMatch(settings, /visibility|ceteleVisibility/);
  assert.match(settings, /const READ_UNITS = \[\['sayfa', 'sayfa'\], \['dakika', 'dakika'\]\];/);
  assert.match(settings, /key: 'kuran'[\s\S]*?key: 'cevsen'[\s\S]*?key: 'namaz'/);
  // Satırda düzenle ikonu vardır; alışkanlık silme ayrıntı panelindedir (okuma alışkanlığı silinemez).
  assert.match(settings, /ct-settings-field-edit[\s\S]*?fa-pen/);
  assert.doesNotMatch(settings, /data-remove=/);
  assert.match(settings, /\$\{isNew \|\| isRead \? '' : \x60[\s\S]*?data-action="delete-field"[\s\S]*?Alışkanlığı sil/);
  assert.match(settings, /deleteButton\?\.addEventListener\('click'[\s\S]*?commit\(\(\) => \{ field\.archived = true; \}, \{ inline: true \}\);[\s\S]*?sheet\.close\(\);/);
  // Her değişiklik hemen kaydedilir; ayrı "Değişiklikleri kaydet / Vazgeç" adımı yoktur.
  assert.match(settings, /function commit\(mutate, options = \{\}\)[\s\S]*?saveChain\.then\(\(\) => persist\(options\)\)/);
  assert.doesNotMatch(settings, /Değişiklikleri kaydet|data-action="reset"|isDirty/);
  assert.match(readClient('features/readings/okumalar-today.js'), /<div class="ok-entry-greeting">\s*<button type="button" class="ok-entry-avatar" data-action="open-profile"[\s\S]*?<p class="ok-entry-greeting-text"><strong>\$\{esc\(name\)\}<\/strong><button type="button" class="ok-entry-edit" data-action="open-profile"/);
  assert.match(readClient('features/readings/okumalar-today.js'), /class="ok-entry-streak" data-slot="streak">\$\{streakBadgeMarkup\(form\)\}/);
  assert.match(settings, /if \(index <= 0 \|\| target <= 0/);
  assert.match(settings, /setCurrentAmountType\?\.\(data\.group && data\.group\.amountType\)/);

  // Aylık alışkanlık toplamları kartı kaldırıldı; Grup/Kişi anahtarı da yok.
  assert.doesNotMatch(stats, /fieldTotalsCard/);
  assert.doesNotMatch(stats, /canViewAll/);
});

test('Sayfam sekmesi ve giriş kapısı: kişisel hesap katmanı her sekmede yüklenir, gezinme kapıdan geçer', async () => {
  const routes = await import(pathToFileURL(path.join(publicDir, 'app', 'route-config.js')).href);
  assert.equal(routes.resolveRoute('/sayfam').name, 'sayfam');
  assert.deepEqual(routes.ROUTE_ASSETS.sayfam, { scripts: ['sayfam.min.js'], styles: ['sayfam.min.css'] });

  // Hesap katmanı ve kapı shell paketindedir (native-app'ten hemen sonra).
  const build = fs.readFileSync(path.join(projectRoot, 'scripts', 'build-assets.js'), 'utf8');
  assert.match(build, /js: \['shared\/native-app\.js', 'shared\/account-store\.js', 'shared\/account-sync\.js', 'shared\/auth-gate\.js'/);
  assert.match(build, /'shared\/auth-gate\.css',\s*'shared\/app-update\.css',\s*'shell\/shell\.css'/);
  assert.match(build, /sayfam: \{[\s\S]*?'features\/sayfam\/sayfam\.js'\]/);

  // Her gezinme (ilk açılış hariç) kapıya sorulur; ilk açılışta kapı sayfa arkada hazırlanırken açılır.
  const router = readPublic('app/shell-router.js');
  assert.match(router, /async function navigate\(url, options = \{\}\) \{\s*const redirectedPath = legacyRedirectPath\(url\.pathname, url\.search\);[\s\S]*?\/\/[^\n]*\n\s*if \(activeView !== null && window\.RoTaKipAuthGate && await window\.RoTaKipAuthGate\.blocksNavigation\(url\)\)/);
  assert.match(router, /const gateCheck = window\.RoTaKipAuthGate\?\.checkCurrentPage\(\);\s*if \(expectsGate\) \{\s*await Promise\.race\(\[gateCheck,[\s\S]*?\}\s*await navigate\(new URL\(window\.location\.href\), \{ fromPopState: true \}\);/);
  assert.match(router, /sayfam: window\.RoTaKipSayfamTab/);

  // Paylaşılan tek içerik girişsiz açılır; kapı Android geri tuşuyla kapanmaz, uygulamayı küçültür.
  const gate = readClient('shared/auth-gate.js');
  assert.match(gate, /path === '\/kitaplik' && params\.has\('makale'\)/);
  assert.match(gate, /path === '\/videolar' && \(params\.has\('izle'\) \|\| \(params\.get\('bolum'\) === 'shorts' && params\.has\('v'\)\)\)/);
  assert.match(gate, /element\.dataset\.backMinimizes = 'true'/);
  // Girişten sonra varsayılan sekme Sayfam'dır; belirli bir adres ya da yarım kalan işlem varsa kişi yerinde kalır.
  assert.match(gate, /returnTo \|\| \(onDefaultPage && !actionLead \? SIGNED_IN_HOME : null\)/);
  assert.match(readPublic('app-shell.html'), /if \(!location\.search && window\.localStorage\.getItem\('rotakip:account'\)\) home = '\/sayfam';/);
  // Karşılama → giriş / hesap oluşturma görünümleri; formda geri düğmesi ve Esc (Android geri tuşu) karşılamaya döner.
  assert.match(gate, /data-show-view="register">Hesap oluştur<\/button>\s*<button[^>]*data-show-view="login">Zaten hesabım var<\/button>/);
  assert.match(gate, /class="auth-gate-back" aria-label="Geri" hidden/);
  assert.match(gate, /if \(isFormView\(\)\) goToView\('welcome'\);/);
  assert.match(gate, /if \(isFormView\(\) \|\| \(currentView === 'welcome' && \(guest \|\| actionLead\)\)\) delete gate\.dataset\.backMinimizes/);
  // Çıkışta Sayfam, kapı üstünü örtmeden boşalmaz; sayılar gelene kadar özet kutularının yeri ayrılır.
  assert.match(readClient('features/sayfam/sayfam.js'), /if \(!event\.detail\?\.account && window\.RoTaKipAuthGate\?\.afterCover\) window\.RoTaKipAuthGate\.afterCover\(render\);/);
  assert.match(readClient('features/sayfam/sayfam.js'), /else if \(summary\(\)\?\.isPending\(\)\) \{\s*items\.push\(\s*pendingItem\(/);
  // Grup bölümü: hareketsiz iskelet solarak çekilir, eksik toplamla sıralama gösterilmez, beklenen değerler yumuşakça açılır.
  assert.match(readClient('features/readings/okumalar-tab.js'), /if \(wasPending\) dismissSkeleton\(panel\);/);
  assert.match(readClient('features/readings/analytics/user-cards.js'), /list\.classList\.toggle\('is-waiting', waiting\);[\s\S]*?if \(waiting\) return;/);
  assert.match(readClient('features/readings/analytics/okumalar-stats.js'), /window\.drawWithReveal\(card\.parentElement, \(\) => card\.replaceWith\(next\)\)/);
  assert.match(readClient('shell/base.css'), /img\.rk-fade:not\(\.is-loaded\) \{\s*opacity: 0;/);
  // Kutular kendi renginde boş bekler, sayılar gelince içerik yumuşakça açılır.
  assert.match(readClient('features/sayfam/sayfam.js'), /window\.drawWithReveal\(page\(\), \(\) => \{\s*renderProfile\(current\);/);
  // Yer tutucular hiçbir sekmede hareketli gri değildir; resimler inince yalnız saydamlıkla açılır.
  [
    'shell/base.css', 'shared/share-studio.css', 'shared/group-membership.css', 'features/sayfam/sayfam.css',
    'features/group-directory/group-directory.css', 'features/readings/okumalar-base.css', 'features/tesbihat/tesbihat-daily.css',
    'features/tefekkur/tefekkur-nur.css', 'features/videos/videos-base.css', 'features/videos/videos-watch.css',
    'features/videos/videos-comments.css', 'features/videos/videos-search.css'
  ].forEach(file => assert.doesNotMatch(readClient(file), /shimmer|@keyframes videos-skeleton/, file));
  assert.match(readClient('features/videos/videos-core.js'), /ns\.fadeClass = src => window\.photoFadeClass\(src\);/);
  assert.match(readClient('features/videos/videos-feed.js'), /class="videos-card-thumb"[^>]*>\s*<img class="\$\{ns\.fadeClass\(ns\.thumbnailUrl\(video\.id\)\)\}"/);
  assert.match(readClient('features/sayfam/sayfam.js'), /class="sayfam-group-image sayfam-photo \$\{window\.photoFadeClass\(src\)\}"/);
  // Misafir modu (App Store 5.1.1(v)): hesapsız bölümler girişsiz gezilir, hesaba bağlı bölümler kapıyı açar.
  assert.match(gate, />Misafir olarak devam et<\/button>/);
  assert.match(gate, /const GUEST_KEY = 'rotakip:guest'/);
  assert.match(gate, /path === '\/sayfam' \|\| path === '\/gruplar' \|\| \/\^\\\/grup\\\/\/\.test/);
  assert.match(gate, /return isSharedContentUrl\(url\) \|\| \(isGuest\(\) && !isAccountUrl\(url\)\)/);
  assert.match(readPublic('app-shell.html'), /localStorage\.getItem\('rotakip:guest'\) === '1' && !accountPage/);
  // Çerez izni açılışta sorulmaz: kapıda isteğe bağlı, boş gelen tik vardır; kutu yalnız menüden açılır.
  assert.match(gate, /class="auth-gate-legal">[\s\S]*?\$\{COOKIE_POLICY_URL\}[^>]*>Çerez Politikası<\/a>/);
  assert.match(gate, /<input type="checkbox" data-gate-cookies>\s*<span>[^<]*\(İsteğe bağlı\)<\/span>/);
  const cookieConsent = readClient('shared/cookies.js');
  assert.match(cookieConsent, /'rotakip:auth-gate-entered', event => \{\s*if \(!event\.detail\?\.cookiesAccepted\) return;/);
  assert.doesNotMatch(cookieConsent, /style\.display = 'block'/);
  assert.match(readClient('shared/app-menu.js'), /function showCookiePreferences\(\)[\s\S]*?style\.display = 'block'/);
  // Kayıt bırakan işlemler misafirde giriş kapısını açar.
  assert.match(gate, /function requireAccount\(action\) \{\s*if \(!isSignedOut\(\)\) return true;/);
  assert.match(readClient('features/articles/articles.js'), /requireAccount\?\.\('Makale kaydetmek'\) === false\) return;/);
  assert.match(readClient('features/tefekkur/tefekkur-slider.js'), /requireAccount\?\.\('Tefekkürleri kaydetmek'\) === false\) return;/);
  assert.match(readClient('features/videos/videos-tab.js'), /ns\.signedInFor\('Kanallara abone olmak'\)/);
  assert.match(readClient('features/videos/videos-comments.js'), /onFocusIn\(event\) \{[\s\S]*?ns\.signedInFor\('Yorum yazmak'\)/);
  const nativeApp = readClient('shared/native-app.js');
  assert.match(nativeApp, /layer\?\.closest\('\[data-back-minimizes\]'\)[\s\S]*?minimizeApp\(\)/);
  // Kısayolla açılan kitabın altındaki sayfayı WebView `canGoBack` saymasa da geri tuşu ona döner.
  assert.match(nativeApp, /if \(canGoBack \|\| window\.history\.state\?\.rotakipArticles\) \{\s*window\.history\.back\(\);/);
  assert.match(nativeApp, /window\.rotakipGoogleSignIn = async function[\s\S]*?SocialLogin\.login\(\{ provider: 'google'/);
  assert.match(readClient('shared/auth-gate.css'), /\.auth-gate \{[^}]*z-index: 10040;/);

  // Sayfam: ortak başlık + ayarlar, hesabın grupları ve kaydettiklerim kısayolları.
  const sayfam = readPublic('fragments/sayfam.html');
  assert.equal((sayfam.match(/class="app-page-header"/g) || []).length, 1);
  assert.match(sayfam, /id="sayfamSettingsButton"[^>]*aria-label="Ayarlar"/);
  assert.match(sayfam, /id="sayfamGroupList"/);
  // Zinciri Kırma tek karttır: önce bireysel, sonra grup alışkanlıkları; giriş serisi paneli ayrı ad taşır.
  assert.match(sayfam, /id="sayfamPending"[\s\S]*?<\/section>\s*<section class="sayfam-card sayfam-habits"[\s\S]*?<i class="fa-solid fa-link" aria-hidden="true"><\/i> Zinciri Kırma<\/h3>\s*<section id="sayfamChain"[\s\S]*?>Bireysel alışkanlıklarım [\s\S]*?<\/section>\s*<section [^>]*aria-labelledby="sayfamGroupsTitle"[\s\S]*?>Grup alışkanlıklarım /);
  assert.match(readClient('features/sayfam/sayfam-streak.js'), /title: 'Giriş serisi'/);
  assert.match(fs.readFileSync(path.join(__dirname, '../../../scripts/build-assets.js'), 'utf8'), /'features\/sayfam\/sayfam-chain-data\.js', 'features\/sayfam\/sayfam-chain-shapes\.js', 'features\/sayfam\/sayfam-chain\.js'[^\]]*'features\/sayfam\/sayfam\.js'/);
  assert.match(sayfam, /href="\/gruplar" data-sayfam-route/);
  assert.match(sayfam, /href="\/tefekkur\?bolum=kaydedilenler" data-sayfam-route[\s\S]*?href="\/videolar\?bolum=hesabim" data-sayfam-route[\s\S]*?href="\/kitaplik\?kategori=kaydedilenler" data-sayfam-route/);
  assert.match(readClient('features/sayfam/sayfam.css'), /\.tab-view-sayfam \.app-page-header \{\s*--ph-accent: #1a71ff;/);
  // "Grup kur" Sayfam'dan ayrılmadan alttan açılan panelde kurulur.
  assert.match(readClient('features/sayfam/sayfam.js'), /RoTaKipSayfamCreateGroup\?\.open\(\)/);
  assert.match(readClient('features/sayfam/sayfam-create-group.js'), /fetch\('\/api\/groups', \{ method: 'POST'/);
});
