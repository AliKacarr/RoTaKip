// Paylaşım görseli penceresi ("Paylaşım Tasarla"): ayet, hadis, dua, Risale-i Nur ve Esmaül Hüsna kartları
// paylaşılmadan önce önizlenir ve ayarlanır. Çizimi quote-card.js yapar. Tefekkür ve Tesbihat paketlerinde
// yer alır, ikinci kopya kendini atlar.
//   Üst çubuk: kapat, kopyala, Vurgu (seçilen kelimeler kalın ve renkli).
//   Araçlar: Boyut menüsü (Dikey/Kare/Yatay/Otomatik; resimde Orijinal), Yazı (Türkçe ve Arapça ayrı yazı
//   tipi ve boyut, hizalama, çerçeve, bölüm adı), Karartma (resim arka planlarında).
//   Arka plan: Renkler (temalar + "Renk Seç" ile eklenen renkler) ve Görseller (Galerim, sahneler, zeminler);
//   "Tümünü Gör" hepsini tek sayfada açar.
// Seçimler `rotakip:share-studio` anahtarında, Galerim fotoğrafları IndexedDB'de (`rotakip-share-studio`)
// saklanır; vurgular yalnız sayfa açıkken kart başına hatırlanır.
(function () {
    if (window.RoTaKipShareStudio) return;

    const STORAGE_KEY = 'rotakip:share-studio';
    const SCALE_MIN = 0.6;
    const SCALE_MAX = 1.6;
    const SCALE_STEP = 0.05;
    const DIM_MAX = 0.85;
    const MAX_CUSTOM_COLORS = 12;
    const DEFAULTS = Object.freeze({
        format: 'dikey',
        imageFormat: 'orijinal',
        font: 'poppins',
        scale: 1,
        bold: false,
        arabicFont: 'uthman',
        arabicScale: 1,
        arabicBold: false,
        align: 'center',
        decor: true,
        showLabel: true,
        background: 'scene:gece',
        imageBackground: 'blur',
        colors: [],
        dim: 0.2,
        backgroundTab: 'colors'
    });
    const TEXT_FORMATS = ['dikey', 'kare', 'yatay', 'otomatik'];
    const IMAGE_FORMATS = ['orijinal', 'dikey', 'kare', 'yatay'];
    const FORMAT_ICONS = { otomatik: 'fa-solid fa-arrows-up-down', orijinal: 'fa-regular fa-image' };
    const TITLE_ARTICLES = new Set(['el', 'er', 'es', 'ez', 'en', 'et', 'ed', 'zu', 'zul', 've', 'vel', 'l']);
    const SACRED_ROOTS = ['allah', 'rabb', 'resul', 'peygamber', 'kuran'];
    // Pencerenin vurgu rengi açan bölümün rengidir (tefekkur-base.css `--section-color` ile aynı tutulur).
    const SECTION_COLORS = Object.freeze({
        ayet: '#0f8a5f',
        hadis: '#b98a3e',
        dua: '#e0457b',
        risale: '#c4452d',
        esma: '#0e8196'
    });
    const DEFAULT_COLOR = '#2b67c4';

    // Kart başına vurgulanan kelimeler (sayfa açık kaldıkça).
    const highlightMemory = new Map();
    const sceneThumbnails = new Map();

    function card() {
        return window.RoTaKipQuoteCard;
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[char]));
    }

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    // ---------- Ayarlar ----------

    function readSettings() {
        let stored = {};
        try {
            stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}') || {};
        } catch (_error) {
            stored = {};
        }
        const quote = card();
        const settings = { ...DEFAULTS, colors: [] };
        if (TEXT_FORMATS.includes(stored.format)) settings.format = stored.format;
        if (IMAGE_FORMATS.includes(stored.imageFormat)) settings.imageFormat = stored.imageFormat;
        if (Object.hasOwn(quote.FONTS, stored.font)) settings.font = stored.font;
        if (Object.hasOwn(quote.ARABIC_FONTS, stored.arabicFont)) settings.arabicFont = stored.arabicFont;
        ['scale', 'arabicScale'].forEach(key => {
            const value = Number(stored[key]);
            if (Number.isFinite(value)) settings[key] = clamp(value, SCALE_MIN, SCALE_MAX);
        });
        if (stored.align === 'left' || stored.align === 'center') settings.align = stored.align;
        ['bold', 'arabicBold'].forEach(key => {
            if (typeof stored[key] === 'boolean') settings[key] = stored[key];
        });
        if (typeof stored.decor === 'boolean') settings.decor = stored.decor;
        if (typeof stored.showLabel === 'boolean') settings.showLabel = stored.showLabel;
        if (Array.isArray(stored.colors)) settings.colors = stored.colors.filter(quote.isSafeColor).slice(0, MAX_CUSTOM_COLORS);
        if (typeof stored.background === 'string' && quote.parseBackground(stored.background).type !== 'blur') settings.background = stored.background;
        if (typeof stored.imageBackground === 'string') settings.imageBackground = stored.imageBackground;
        const dim = Number(stored.dim);
        if (Number.isFinite(dim)) settings.dim = clamp(dim, 0, DIM_MAX);
        if (stored.backgroundTab === 'images' || stored.backgroundTab === 'colors') settings.backgroundTab = stored.backgroundTab;
        return settings;
    }

    function writeSettings(settings) {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
        } catch (_error) {
            // Depolama kapalıysa seçimler yalnız bu pencere için geçerli olur.
        }
    }

    // ---------- Galerim (IndexedDB) ----------

    const gallery = (function () {
        const DB_NAME = 'rotakip-share-studio';
        const STORE = 'photos';
        const MAX_PHOTOS = 12;
        const MAX_SIDE = 2000;
        let dbPromise = null;
        let entries = null;
        const sources = new Map();

        function openDb() {
            if (!dbPromise) {
                dbPromise = new Promise((resolve, reject) => {
                    if (!window.indexedDB) {
                        reject(new Error('IndexedDB yok'));
                        return;
                    }
                    const request = window.indexedDB.open(DB_NAME, 1);
                    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => reject(request.error);
                }).catch(error => {
                    console.warn('Galerim açılamadı; fotoğraflar yalnız bu oturumda tutulur:', error);
                    return null;
                });
            }
            return dbPromise;
        }

        function run(mode, action) {
            return openDb().then(db => {
                if (!db) return null;
                return new Promise((resolve, reject) => {
                    const transaction = db.transaction(STORE, mode);
                    const result = action(transaction.objectStore(STORE));
                    transaction.oncomplete = () => resolve(result?.result ?? null);
                    transaction.onerror = () => reject(transaction.error);
                });
            });
        }

        async function list() {
            if (entries) return entries;
            let stored = [];
            try {
                stored = (await run('readonly', store => store.getAll())) || [];
            } catch (error) {
                console.warn('Galerim okunamadı:', error);
            }
            entries = stored
                .filter(entry => entry?.id && entry.blob instanceof Blob)
                .sort((a, b) => b.createdAt - a.createdAt)
                .map(entry => ({ ...entry, url: URL.createObjectURL(entry.blob) }));
            return entries;
        }

        function decode(url) {
            return new Promise((resolve, reject) => {
                const image = new Image();
                image.onload = () => resolve(image);
                image.onerror = () => reject(new Error('Fotoğraf açılamadı'));
                image.src = url;
            });
        }

        // Fotoğraf en uzun kenarı MAX_SIDE olacak şekilde küçültülüp JPEG olarak saklanır.
        async function add(file) {
            const url = URL.createObjectURL(file);
            let image;
            try {
                image = await decode(url);
            } finally {
                URL.revokeObjectURL(url);
            }
            const ratio = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
            canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
            const blob = await card().toBlob(canvas, 'image/jpeg', 0.9);
            const entry = { id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, blob, createdAt: Date.now() };
            const photos = await list();
            try {
                await run('readwrite', store => store.put(entry));
            } catch (error) {
                console.warn('Fotoğraf Galerim\'e kaydedilemedi:', error);
            }
            const stored = { ...entry, url: URL.createObjectURL(blob) };
            photos.unshift(stored);
            sources.set(entry.id, Promise.resolve(canvas));
            while (photos.length > MAX_PHOTOS) await remove(photos[photos.length - 1].id);
            return stored;
        }

        async function remove(id) {
            const photos = await list();
            const index = photos.findIndex(entry => entry.id === id);
            if (index >= 0) {
                URL.revokeObjectURL(photos[index].url);
                photos.splice(index, 1);
            }
            sources.delete(id);
            try {
                await run('readwrite', store => store.delete(id));
            } catch (error) {
                console.warn('Fotoğraf silinemedi:', error);
            }
        }

        async function source(id) {
            if (!sources.has(id)) {
                const entry = (await list()).find(item => item.id === id);
                if (!entry) return null;
                sources.set(id, decode(entry.url).catch(error => {
                    sources.delete(id);
                    throw error;
                }));
            }
            return sources.get(id);
        }

        return { list, add, remove, source, has: async id => (await list()).some(entry => entry.id === id) };
    })();

    // ---------- Yardımcılar ----------

    function composeText(item) {
        return [item.arabic, item.title, item.text, item.caption ? `— ${item.caption}` : ''].filter(Boolean).join('\n');
    }

    async function copyText(text) {
        if (navigator.clipboard?.writeText && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return;
        }
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        if (!copied) throw new Error('Kopyalama desteklenmiyor');
    }

    function fallbackToast(message, tone = 'success') {
        document.querySelector('.share-toast')?.remove();
        const element = document.createElement('div');
        element.className = `share-toast share-${tone}`;
        element.setAttribute('role', 'status');
        element.textContent = message;
        document.body.appendChild(element);
        window.setTimeout(() => element.remove(), tone === 'error' ? 4000 : 2200);
    }

    function isAppleMobile() {
        return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    function isTouchDevice() {
        return window.matchMedia('(pointer: coarse)').matches;
    }

    function canShareFile(file) {
        if (typeof navigator.share !== 'function' || !file) return false;
        return typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] });
    }

    function saveFile(file) {
        if (typeof window.rotakipSaveBlob === 'function') {
            window.rotakipSaveBlob(file, file.name);
            return;
        }
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = file.name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function originalFile(item, name) {
        const response = await fetch(item.image);
        if (!response.ok) throw new Error('Görsel indirilemedi.');
        const blob = await response.blob();
        const extension = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
        return new File([blob], item.name || `${name}.${extension}`, { type: blob.type || 'image/jpeg' });
    }

    async function shareFile(filePromise, toast) {
        let file;
        try {
            file = await filePromise;
        } catch (error) {
            console.warn('Paylaşım görseli hazırlanamadı:', error);
            toast('Görsel hazırlanamadı', 'error');
            return;
        }
        if (canShareFile(file)) {
            try {
                await navigator.share({ files: [file] });
                return;
            } catch (error) {
                if (error?.name === 'AbortError') return;
                console.warn('Paylaşım menüsü açılamadı:', error);
            }
        }
        saveFile(file);
        toast('Paylaşım menüsü açılamadığı için görsel indirildi');
    }

    function shareOriginal(item, toast = fallbackToast) {
        return shareFile(originalFile(item, 'tefekkur'), toast);
    }

    function baseName(fileName) {
        return String(fileName || 'rotakip').replace(/\.[a-z0-9]+$/i, '') || 'rotakip';
    }

    // Türkçe harfler ve şapkalar sadeleştirilir: "Kuddûs." → "kuddus"
    function fold(value) {
        return String(value || '')
            .toLocaleLowerCase('tr-TR')
            .replace(/ı/g, 'i')
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9]/g, '');
    }

    function highlightKey(item) {
        return item.key || `t:${item.title || ''}:${String(item.text || '').slice(0, 80)}`;
    }

    // Otomatik vurgu: başlıktaki isim (ör. El-Kuddûs → "Kuddûs.") ve Allah, Rab, Resul, Peygamber, Kur'an.
    function autoHighlights(item) {
        const roots = String(item.title || '').split(/[\s\-'’]+/).map(fold).filter(word => word.length >= 3 && !TITLE_ARTICLES.has(word));
        return card().tokenize(item.text).filter(word => {
            const folded = fold(word.text);
            if (!folded) return false;
            return roots.some(root => folded.startsWith(root)) || SACRED_ROOTS.some(root => folded.startsWith(root));
        }).map(word => word.index);
    }

    function hexToHsl(hex) {
        const value = Number.parseInt(String(hex).slice(1), 16);
        const r = ((value >> 16) & 255) / 255;
        const g = ((value >> 8) & 255) / 255;
        const b = (value & 255) / 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const l = (max + min) / 2;
        if (max === min) return { h: 0, s: 0, l: Math.round(l * 100) };
        const d = max - min;
        const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        let h;
        if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        return { h: Math.round(h * 60), s: Math.round(s * 100), l: Math.round(l * 100) };
    }

    function hslToHex({ h, s, l }) {
        const sat = s / 100;
        const light = l / 100;
        const a = sat * Math.min(light, 1 - light);
        const channel = n => {
            const k = (n + h / 30) % 12;
            const color = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
            return Math.round(color * 255).toString(16).padStart(2, '0');
        };
        return `#${channel(0)}${channel(8)}${channel(4)}`;
    }

    function sceneThumbnail(key) {
        if (!sceneThumbnails.has(key)) sceneThumbnails.set(key, card().sceneThumbnail(key, 72, 96).toDataURL('image/jpeg', 0.85));
        return sceneThumbnails.get(key);
    }

    const CHECK = '<i class="fa-solid fa-check share-studio-check" aria-hidden="true"></i>';

    // ---------- Pencere ----------

    // item: { key?, arabic?, title?, text?, caption? } ya da { image, name? }; label: bölüm adı; fileName: dosya adı;
    // section: bölüm anahtarı (ayet, hadis, dua, risale, esma) — pencerenin rengini belirler.
    function open({ item, label = '', fileName = 'rotakip.png', section = '', toast = fallbackToast } = {}) {
        if (!item || !card()) return null;
        const quote = card();
        const isImage = Boolean(item.image);
        const hasText = !isImage && Boolean(item.text);
        const settings = readSettings();
        // Arka plan şeridi, seçili arka planın türüyle açılır.
        settings.backgroundTab = quote.isImageBackground(settings[isImage ? 'imageBackground' : 'background']) ? 'images' : 'colors';
        const memoryKey = highlightKey(item);
        if (hasText && !highlightMemory.has(memoryKey)) highlightMemory.set(memoryKey, item.title ? autoHighlights(item) : []);
        const previousFocus = document.activeElement;

        const view = {
            closed: false,
            result: null,
            filePromise: null,
            scheduled: false,
            rendering: false,
            dirty: false,
            sheet: null,
            menu: null,
            viewer: null,
            textLanguage: 'tr'
        };

        const formatKey = isImage ? 'imageFormat' : 'format';
        const backgroundKey = isImage ? 'imageBackground' : 'background';

        const backdrop = document.createElement('div');
        backdrop.className = 'share-studio-backdrop';
        backdrop.style.setProperty('--ss-accent', Object.hasOwn(SECTION_COLORS, section) ? SECTION_COLORS[section] : DEFAULT_COLOR);
        backdrop.innerHTML = `
            <div class="share-studio" role="dialog" aria-modal="true" aria-labelledby="shareStudioTitle" tabindex="-1">
                <header class="share-studio-header">
                    <button type="button" class="share-studio-icon-button" data-studio-close aria-label="Kapat"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                    <h2 id="shareStudioTitle">Paylaşım Tasarla${label ? `<span class="share-studio-badge">${escapeHtml(label)}</span>` : ''}</h2>
                    <button type="button" class="share-studio-icon-button" data-studio-action="copy" aria-label="Görseli kopyala" title="Kopyala"><i class="fa-regular fa-copy" aria-hidden="true"></i></button>
                    ${hasText ? '<button type="button" class="share-studio-pill-button" data-studio-open="highlight"><i class="fa-solid fa-highlighter" aria-hidden="true"></i><span>Vurgu</span></button>' : ''}
                </header>
                <div class="share-studio-main">
                    <div class="share-studio-stage">
                        <div class="share-studio-preview is-empty" data-studio-preview aria-busy="true">
                            <div class="share-studio-frame" data-studio-frame>
                                <button type="button" class="share-studio-expand" data-studio-expand aria-label="Önizlemeyi tam ekran aç"><i class="fa-solid fa-up-right-and-down-left-from-center" aria-hidden="true"></i></button>
                            </div>
                        </div>
                        <p class="share-studio-note" data-studio-note hidden></p>
                    </div>
                    <div class="share-studio-controls">
                        <div class="share-studio-tools">
                            <button type="button" class="share-studio-tool" data-studio-tool="format" aria-haspopup="menu" aria-expanded="false">
                                <span class="share-studio-tool-icon" data-studio-format-icon></span>
                                <span class="share-studio-tool-label"><span data-studio-format-label></span><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></span>
                            </button>
                            ${isImage ? '' : `
                            <button type="button" class="share-studio-tool" data-studio-open="text" aria-haspopup="dialog">
                                <span class="share-studio-tool-icon"><i class="fa-solid fa-font" aria-hidden="true"></i></span>
                                <span class="share-studio-tool-label">Yazı</span>
                            </button>`}
                            <button type="button" class="share-studio-tool" data-studio-tool="dim" aria-pressed="false">
                                <span class="share-studio-tool-icon"><i class="fa-solid fa-circle-half-stroke" aria-hidden="true"></i></span>
                                <span class="share-studio-tool-label">Karartma</span>
                            </button>
                        </div>
                        <div class="share-studio-background" data-studio-background-area>
                            <div class="share-studio-segment" role="tablist" aria-label="Arka plan türü">
                                <button type="button" role="tab" data-studio-background-tab="colors"><i class="fa-solid fa-palette" aria-hidden="true"></i><span>Renkler</span></button>
                                <button type="button" role="tab" data-studio-background-tab="images"><i class="fa-regular fa-image" aria-hidden="true"></i><span>Görseller</span></button>
                            </div>
                            <div class="share-studio-strip" data-studio-strip></div>
                        </div>
                        <div class="share-studio-actions">
                            <button type="button" class="share-studio-action" data-studio-action="save"><i class="fa-solid fa-download" aria-hidden="true"></i><span>${isTouchDevice() ? 'Galeriye kaydet' : 'İndir'}</span></button>
                            <button type="button" class="share-studio-action is-primary" data-studio-action="share"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i><span>Paylaş</span></button>
                        </div>
                    </div>
                </div>
            </div>`;
        const dialog = backdrop.querySelector('.share-studio');
        const preview = backdrop.querySelector('[data-studio-preview]');
        const frame = backdrop.querySelector('[data-studio-frame]');
        const note = backdrop.querySelector('[data-studio-note]');
        const strip = backdrop.querySelector('[data-studio-strip]');

        function highlights() {
            return highlightMemory.get(memoryKey) || [];
        }

        // Küçük resimler gelene kadar parıldayan yer tutucu görünür, gelince yumuşakça belirir (load olayı kabarmaz → yakalama).
        const settleImage = event => {
            if (event.target instanceof HTMLImageElement) event.target.closest('.is-pending')?.classList.remove('is-pending');
        };
        backdrop.addEventListener('load', settleImage, true);
        backdrop.addEventListener('error', settleImage, true);

        // Tam boy fotoğraf seçilmeden önce (üzerine gelince/dokununca) indirilmeye başlar; seçim anında önizleme daha çabuk hazır olur.
        const warmed = new Set();
        const warmPicture = event => {
            const key = event.target.closest?.('[data-background^="picture:"]')?.dataset.background.slice(8);
            const picture = key && quote.PICTURES[key];
            if (!picture || warmed.has(key)) return;
            warmed.add(key);
            new Image().src = picture.src;
        };
        backdrop.addEventListener('pointerover', warmPicture);
        backdrop.addEventListener('pointerdown', warmPicture);

        async function resolveOptions() {
            const background = settings[backgroundKey];
            const parsed = quote.parseBackground(background);
            let photo = null;
            if (parsed.type === 'photo') photo = await gallery.source(parsed.key).catch(() => null);
            return {
                format: settings[formatKey],
                font: settings.font,
                scale: settings.scale,
                bold: settings.bold,
                arabicFont: settings.arabicFont,
                arabicScale: settings.arabicScale,
                arabicBold: settings.arabicBold,
                align: settings.align,
                decor: settings.decor,
                showLabel: settings.showLabel,
                background: photo || parsed.type !== 'photo' ? background : DEFAULTS[backgroundKey],
                dim: settings.dim,
                photo,
                highlights: highlights()
            };
        }

        // ---- Arka plan şeritleri ----

        function selectedBackground() {
            const parsed = quote.parseBackground(settings[backgroundKey]);
            return parsed.key ? `${parsed.type}:${parsed.key}` : parsed.type;
        }

        function tile(attributes, className, inner, labelText) {
            const selected = attributes['data-background'] === selectedBackground();
            const attrs = Object.entries(attributes).map(([name, value]) => `${name}="${escapeHtml(value)}"`).join(' ');
            return `<button type="button" class="${className}${selected ? ' is-selected' : ''}" ${attrs} aria-pressed="${selected}" aria-label="${escapeHtml(labelText)}" title="${escapeHtml(labelText)}">${inner}${CHECK}</button>`;
        }

        function colorTiles({ removable = false } = {}) {
            const add = '<button type="button" class="share-studio-color is-add" data-studio-open="color" aria-label="Renk ekle" title="Renk ekle"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>';
            const customs = settings.colors.map(color => {
                const button = tile({ 'data-background': `color:${color}`, style: `background: ${color}` }, 'share-studio-color', '', 'Eklediğiniz renk');
                return removable ? `<span class="share-studio-removable">${button}<button type="button" class="share-studio-remove" data-studio-remove-color="${color}" aria-label="Rengi sil"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></span>` : button;
            }).join('');
            const themes = Object.entries(quote.THEMES).map(([key, theme]) => tile(
                { 'data-background': `theme:${key}`, style: `background: linear-gradient(160deg, ${theme.colors[0]}, ${theme.colors[1]})` },
                'share-studio-color', '', theme.label
            )).join('');
            return add + customs + themes;
        }

        function photoTiles(photos, { removable = false } = {}) {
            return photos.map(photo => {
                const button = tile({ 'data-background': `photo:${photo.id}`, style: `background-image: url('${photo.url}')` }, 'share-studio-picture', '', 'Galerimdeki fotoğraf');
                return removable ? `<span class="share-studio-removable">${button}<button type="button" class="share-studio-remove" data-studio-remove-photo="${photo.id}" aria-label="Fotoğrafı Galerim'den sil"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></span>` : button;
            }).join('');
        }

        function blurTile() {
            return isImage ? tile({ 'data-background': 'blur' }, 'share-studio-picture is-blur', '<i class="fa-solid fa-droplet" aria-hidden="true"></i><span class="share-studio-picture-name">Bulanık</span>', 'Resmin bulanık hali') : '';
        }

        function sceneTiles(group) {
            return Object.entries(quote.SCENES).filter(([, scene]) => scene.group === group).map(([key, scene]) => tile(
                { 'data-background': `scene:${key}` },
                'share-studio-picture is-pending',
                `<img src="${sceneThumbnail(key)}" alt="" aria-hidden="true"><span class="share-studio-picture-name">${escapeHtml(scene.label)}</span>`,
                scene.label
            )).join('');
        }

        // Hazır fotoğraflar küçük önizlemeleriyle ve yalnız göründüklerinde yüklenir; açık zeminlerin adı yazılır.
        function pictureTiles(keys) {
            return keys.map(key => {
                const picture = quote.PICTURES[key];
                const name = picture.group === 'zemin' ? `<span class="share-studio-picture-name">${escapeHtml(picture.label)}</span>` : '';
                return tile(
                    { 'data-background': `picture:${key}` },
                    'share-studio-picture is-pending',
                    `<img src="${picture.thumb || picture.src}" alt="" aria-hidden="true" loading="lazy" decoding="async">${name}`,
                    picture.label
                );
            }).join('');
        }

        function groupPictureKeys(group) {
            return Object.keys(quote.PICTURES).filter(key => quote.PICTURES[key].group === group);
        }

        // Şerit: İslami çizimler, her fotoğraf grubundan ilk ikisi, diğer çizimler ve açık zeminler; seçili görsel
        // şeritte yoksa başa eklenir. Hepsi "Tümünü Gör"de kategorilere ayrılmış olarak durur.
        function stripImageTiles() {
            const keys = quote.PICTURE_GROUPS.filter(group => group.key !== 'zemin').flatMap(group => groupPictureKeys(group.key).slice(0, 2));
            const selected = quote.parseBackground(settings[backgroundKey]);
            const extra = selected.type === 'picture' && !keys.includes(selected.key) ? pictureTiles([selected.key]) : '';
            return blurTile() + extra + sceneTiles('islami') + pictureTiles(keys) + sceneTiles('cizim') + pictureTiles(groupPictureKeys('zemin'));
        }

        function allImageSections() {
            const section = (title, content) => (content ? `<h4 class="share-studio-group-label">${escapeHtml(title)}</h4><div class="share-studio-grid">${content}</div>` : '');
            return [
                isImage ? section('Bu resim', blurTile()) : '',
                section('İslami', sceneTiles('islami')),
                ...quote.PICTURE_GROUPS.filter(group => group.key !== 'zemin').map(group => section(group.label, pictureTiles(groupPictureKeys(group.key)))),
                section('Çizimler', sceneTiles('cizim')),
                section('Açık zeminler', pictureTiles(groupPictureKeys('zemin')))
            ].join('');
        }

        const PHOTO_INPUT = `
            <label class="share-studio-picture is-add" title="Galeriden fotoğraf ekle">
                <input type="file" accept="image/*" data-studio-photo-input aria-label="Galeriden fotoğraf ekle">
                <i class="fa-solid fa-plus" aria-hidden="true"></i>
            </label>`;

        // Görseller bir kerede değil, sırayla (solma + hafif büyüme) belirir. Efekt yalnız görseller ilk
        // göründüğünde oynar; seçim yapınca şerit/sayfa yeniden çizilir ama efekt tekrarlanmaz.
        const TILE_STAGGER_MAX = 14;
        let stripShownTab = null;

        function staggerTiles(lists) {
            lists.forEach(list => Array.from(list.children).forEach((child, index) => {
                child.style.setProperty('--tile-index', String(Math.min(index, TILE_STAGGER_MAX)));
            }));
        }

        async function renderStrip() {
            const tab = settings.backgroundTab;
            backdrop.querySelectorAll('[data-studio-background-tab]').forEach(button => {
                const active = button.dataset.studioBackgroundTab === tab;
                button.classList.toggle('is-active', active);
                button.setAttribute('aria-selected', String(active));
            });
            if (tab === 'colors') {
                stripShownTab = 'colors';
                strip.className = 'share-studio-strip is-colors';
                strip.innerHTML = colorTiles();
            } else {
                const photos = await gallery.list();
                if (view.closed || settings.backgroundTab !== 'images') return;
                const entering = stripShownTab !== 'images';
                stripShownTab = 'images';
                strip.className = `share-studio-strip is-images${entering ? ' is-entering' : ''}`;
                strip.innerHTML = `
                    <button type="button" class="share-studio-picture is-all" data-studio-open="backgrounds"><i class="fa-regular fa-images" aria-hidden="true"></i><span>Tümünü Gör</span></button>
                    ${PHOTO_INPUT}${photoTiles(photos)}${stripImageTiles()}`;
                if (entering) staggerTiles([strip]);
            }
            strip.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }

        // ---- Görünümü ayarlarla eşitle ----

        function formatShape(key) {
            return FORMAT_ICONS[key]
                ? `<span class="share-studio-shape is-icon"><i class="${FORMAT_ICONS[key]}" aria-hidden="true"></i></span>`
                : `<span class="share-studio-shape" data-shape="${key}"></span>`;
        }

        function syncControls() {
            const format = settings[formatKey];
            backdrop.querySelector('[data-studio-format-icon]').innerHTML = formatShape(format);
            backdrop.querySelector('[data-studio-format-label]').textContent = quote.FORMATS[format].label;
            const imageBackground = quote.isImageBackground(settings[backgroundKey]);
            const dimTool = backdrop.querySelector('[data-studio-tool="dim"]');
            dimTool.classList.toggle('is-disabled', !imageBackground);
            dimTool.setAttribute('aria-disabled', String(!imageBackground));
            // Orijinal boyuttaki resimde arka plan görünmez.
            backdrop.querySelector('[data-studio-background-area]').hidden = isImage && format === 'orijinal';
            dimTool.hidden = isImage && format === 'orijinal';
        }

        // ---- Çizim ----

        function showNote(result) {
            let message = '';
            if (result.overflow) message = 'Metin bu boyuta sığmıyor. Otomatik boyutu seçebilir ya da yazıyı küçültebilirsiniz.';
            else if (!isImage && result.fit < 0.99) message = `Metin sığsın diye yazı %${Math.round(result.fit * 100)} boyutuna küçültüldü.`;
            note.textContent = message;
            note.hidden = !message;
        }

        // Paylaşım dosyası çizimden hemen sonra boşta hazırlanır: iOS Safari dokunuştan sonra uzun süren
        // işler bitene kadar paylaşım menüsünü açmaya izin vermez.
        function prepareFile() {
            if (view.filePromise) return view.filePromise;
            const result = view.result;
            if (!result) return Promise.reject(new Error('Görsel hazır değil'));
            const name = baseName(fileName);
            if (result.original) {
                view.filePromise = originalFile(item, name)
                    .catch(() => quote.toFile(result.canvas, `${name}.png`, 'image/png'));
            } else {
                const type = result.imageBackground ? 'image/jpeg' : 'image/png';
                view.filePromise = quote.toFile(result.canvas, `${name}.${type === 'image/jpeg' ? 'jpg' : 'png'}`, type);
            }
            view.filePromise.catch(() => {
                if (view.result === result) view.filePromise = null;
            });
            return view.filePromise;
        }

        async function runRender() {
            view.rendering = true;
            view.dirty = false;
            preview.classList.add('is-busy');
            preview.setAttribute('aria-busy', 'true');
            try {
                const result = await quote.draw(item, label, await resolveOptions());
                if (view.closed) return;
                view.result = result;
                view.filePromise = null;
                result.canvas.classList.add('share-studio-canvas');
                result.canvas.setAttribute('role', 'img');
                result.canvas.setAttribute('aria-label', 'Paylaşılacak görselin önizlemesi');
                // Çerçeve görselin oranını alır; tam ekran düğmesi görselin köşesinde durur.
                // Yumuşak belirme yalnız ilk çizimde; sonraki değişikliklerde yeni önizleme göz kırpmadan yerine oturur.
                if (preview.classList.contains('is-empty')) result.canvas.classList.add('is-first');
                frame.querySelector('canvas')?.remove();
                frame.prepend(result.canvas);
                frame.style.setProperty('--ratio', String(result.canvas.width / result.canvas.height));
                preview.classList.remove('is-empty');
                showNote(result);
                const prepare = () => {
                    if (!view.closed && view.result === result) prepareFile().catch(() => {});
                };
                if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(prepare, { timeout: 600 });
                else window.setTimeout(prepare, 120);
            } catch (error) {
                console.warn('Paylaşım görseli çizilemedi:', error);
                if (view.closed) return;
                note.textContent = 'Görsel oluşturulamadı. Başka bir arka plan deneyin.';
                note.hidden = false;
            } finally {
                view.rendering = false;
                preview.classList.remove('is-busy');
                preview.setAttribute('aria-busy', 'false');
                if (view.dirty && !view.closed) requestRender();
            }
        }

        function requestRender() {
            if (view.rendering) {
                view.dirty = true;
                return;
            }
            if (view.scheduled) return;
            view.scheduled = true;
            window.requestAnimationFrame(() => {
                view.scheduled = false;
                if (!view.closed) runRender();
            });
        }

        function update(changes, { persist = true, strip: refreshStrip = false } = {}) {
            Object.assign(settings, changes);
            if (persist) writeSettings(settings);
            syncControls();
            if (refreshStrip || 'backgroundTab' in changes || backgroundKey in changes) renderStrip();
            refreshSheet();
            requestRender();
        }

        function selectBackground(value) {
            update({ [backgroundKey]: value });
        }

        // ---- Alt sayfalar ----

        function closeSheet() {
            if (!view.sheet) return;
            const { element, returnFocus } = view.sheet;
            view.sheet = null;
            element.remove();
            dialog.classList.remove('has-sheet');
            returnFocus?.focus?.({ preventScroll: true });
        }

        // Pencerenin içinde alttan açılan sayfa; ön izleme üstte görünür kalır, değişiklikler anında uygulanır.
        function openSheet(name, { title, subtitle = '', headerAction = '', footer = '', render }) {
            closeSheet();
            closeMenu();
            const element = document.createElement('section');
            element.className = `share-studio-sheet is-${name}`;
            element.setAttribute('role', 'dialog');
            element.setAttribute('aria-label', title);
            element.innerHTML = `
                <span class="share-studio-sheet-handle" aria-hidden="true"></span>
                <div class="share-studio-sheet-header">
                    <div>
                        <h3>${escapeHtml(title)}</h3>
                        ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
                    </div>
                    ${headerAction}
                </div>
                <div class="share-studio-sheet-body"></div>
                ${footer ? `<div class="share-studio-sheet-footer">${footer}</div>` : ''}`;
            view.sheet = { name, element, render, returnFocus: document.activeElement };
            dialog.appendChild(element);
            dialog.classList.add('has-sheet');
            enableSheetDrag(element);
            render(element.querySelector('.share-studio-sheet-body'), element);
            (element.querySelector('[data-autofocus]') || element.querySelector('button, input'))?.focus({ preventScroll: true });
        }

        // Sayfa tutamacından ya da başlığından aşağı çekilince parmağı izler; yeterince çekilirse veya hızlı bırakılırsa kapanır.
        function enableSheetDrag(element) {
            let drag = null;
            const release = () => {
                element.style.transition = 'transform 0.2s ease-out';
                element.style.transform = '';
            };
            element.addEventListener('pointerdown', event => {
                if (event.button > 0 || !event.target.closest('.share-studio-sheet-handle, .share-studio-sheet-header') || event.target.closest('button, a, input')) return;
                drag = { id: event.pointerId, startY: event.clientY, lastY: event.clientY, lastTime: event.timeStamp, velocity: 0, offset: 0 };
                element.style.animation = 'none';
                element.style.transition = 'none';
                element.setPointerCapture?.(event.pointerId);
            });
            element.addEventListener('pointermove', event => {
                if (!drag || event.pointerId !== drag.id) return;
                drag.offset = Math.max(0, event.clientY - drag.startY);
                const elapsed = Math.max(1, event.timeStamp - drag.lastTime);
                drag.velocity = (event.clientY - drag.lastY) / elapsed;
                drag.lastY = event.clientY;
                drag.lastTime = event.timeStamp;
                element.style.transform = `translateY(${drag.offset}px)`;
            });
            const finish = event => {
                if (!drag || event.pointerId !== drag.id) return;
                const { offset, velocity } = drag;
                drag = null;
                if (offset > element.offsetHeight * 0.3 || (offset > 30 && velocity > 0.6)) {
                    element.style.transition = 'transform 0.2s ease-in';
                    element.style.transform = 'translateY(100%)';
                    window.setTimeout(() => {
                        if (view.sheet?.element === element) closeSheet();
                    }, 200);
                } else {
                    release();
                }
            };
            element.addEventListener('pointerup', finish);
            element.addEventListener('pointercancel', event => {
                if (drag && event.pointerId === drag.id) {
                    drag = null;
                    release();
                }
            });
        }

        function refreshSheet() {
            if (!view.sheet?.refresh) return;
            view.sheet.refresh();
        }

        // Yazı: Türkçe ve Arapça için ayrı yazı tipi ve boyut; Türkçede hizalama, çerçeve ve bölüm adı.
        function openTextSheet() {
            const hasArabic = Boolean(item.arabic);
            if (!hasArabic) view.textLanguage = 'tr';
            const sample = String(item.text || item.title || '').split(/\s+/).slice(0, 10).join(' ');
            const arabicSample = String(item.arabic || '');
            openSheet('text', {
                title: 'Yazı',
                subtitle: hasArabic ? 'Yazı tipi ve boyut — Türkçe ve Arapça ayrı ayrı' : 'Yazı tipi, boyut ve düzen',
                headerAction: '<button type="button" class="share-studio-link" data-studio-text-reset>Sıfırla</button>',
                footer: '<button type="button" class="share-studio-done" data-studio-sheet-done>Tamam</button>',
                render(body, element) {
                    element.querySelector('[data-studio-text-reset]').addEventListener('click', () => {
                        const keys = view.textLanguage === 'ar' ? ['arabicFont', 'arabicScale', 'arabicBold'] : ['font', 'scale', 'bold', 'align', 'decor', 'showLabel'];
                        update(Object.fromEntries(keys.map(key => [key, DEFAULTS[key]])));
                    });
                    const draw = () => {
                        const arabic = view.textLanguage === 'ar';
                        const scaleKey = arabic ? 'arabicScale' : 'scale';
                        const boldKey = arabic ? 'arabicBold' : 'bold';
                        const bold = settings[boldKey];
                        const sampleWeight = arabic ? `-webkit-text-stroke: ${bold ? '0.9px' : '0'} currentColor` : `font-weight: ${bold ? 700 : 400}`;
                        const family = arabic ? quote.arabicFamily(settings.arabicFont) : quote.fontFamily(settings.font);
                        const fontCards = arabic
                            ? Object.entries(quote.ARABIC_FONTS).map(([key, font]) => `
                                <button type="button" class="share-studio-font-card${settings.arabicFont === key ? ' is-selected' : ''}" data-studio-arabic-font="${key}" aria-pressed="${settings.arabicFont === key}">
                                    <span class="share-studio-font-name">${escapeHtml(font.label)} <small>${escapeHtml(font.note)}</small></span>
                                    <span class="share-studio-font-sample is-arabic" lang="ar" dir="rtl" style="font-family: ${escapeHtml(quote.arabicFamily(key))}">${escapeHtml(arabicSample.slice(0, 40))}</span>
                                    ${CHECK}
                                </button>`).join('')
                            : Object.entries(quote.FONT_GROUPS).map(([group, groupLabel]) => `
                                <h4 class="share-studio-group-label">${escapeHtml(groupLabel)}</h4>
                                ${Object.entries(quote.FONTS).filter(([, font]) => font.group === group).map(([key, font]) => `
                                    <button type="button" class="share-studio-font-card${settings.font === key ? ' is-selected' : ''}" data-studio-font="${key}" aria-pressed="${settings.font === key}">
                                        <span class="share-studio-font-name" style="font-family: ${escapeHtml(quote.fontFamily(key))}">${escapeHtml(font.label)}</span>
                                        <span class="share-studio-font-sample" style="font-family: ${escapeHtml(quote.fontFamily(key))}">${escapeHtml(sample.split(/\s+/).slice(0, 4).join(' '))}</span>
                                        ${CHECK}
                                    </button>`).join('')}`).join('');
                        body.innerHTML = `
                            ${hasArabic ? `
                            <div class="share-studio-segment is-compact" role="tablist" aria-label="Dil">
                                <button type="button" role="tab" data-studio-language="tr" class="${arabic ? '' : 'is-active'}" aria-selected="${!arabic}">Türkçe</button>
                                <button type="button" role="tab" data-studio-language="ar" class="${arabic ? 'is-active' : ''}" aria-selected="${arabic}">Arapça</button>
                            </div>` : ''}
                            <div class="share-studio-sample${arabic ? ' is-arabic' : ''}" ${arabic ? 'lang="ar" dir="rtl"' : ''} style="font-family: ${escapeHtml(family)}; font-size: ${Math.round((arabic ? 30 : 20) * settings[scaleKey])}px; ${sampleWeight}">${escapeHtml(arabic ? arabicSample : sample)}</div>
                            <div class="share-studio-size">
                                <div class="share-studio-size-head"><span id="shareStudioSizeLabel">Boyut</span><output>%${Math.round(settings[scaleKey] * 100)}</output></div>
                                <div class="share-studio-size-row">
                                    <button type="button" class="share-studio-size-step is-small" data-studio-size="-1" aria-label="Küçült">A</button>
                                    <input type="range" min="${SCALE_MIN}" max="${SCALE_MAX}" step="${SCALE_STEP}" value="${settings[scaleKey]}" data-studio-scale aria-labelledby="shareStudioSizeLabel">
                                    <button type="button" class="share-studio-size-step" data-studio-size="1" aria-label="Büyüt">A</button>
                                </div>
                            </div>
                            <div class="share-studio-segment is-compact" role="group" aria-label="Kalınlık">
                                <button type="button" data-studio-bold="false" class="${bold ? '' : 'is-active'}" aria-pressed="${!bold}">Normal</button>
                                <button type="button" data-studio-bold="true" class="${bold ? 'is-active' : ''}" aria-pressed="${bold}" style="font-weight: 800">Kalın</button>
                            </div>
                            ${arabic ? '' : `
                            <div class="share-studio-segment is-compact" aria-label="Hizalama">
                                <button type="button" data-studio-align="center" class="${settings.align === 'center' ? 'is-active' : ''}" aria-pressed="${settings.align === 'center'}"><i class="fa-solid fa-align-center" aria-hidden="true"></i><span>Ortala</span></button>
                                <button type="button" data-studio-align="left" class="${settings.align === 'left' ? 'is-active' : ''}" aria-pressed="${settings.align === 'left'}"><i class="fa-solid fa-align-left" aria-hidden="true"></i><span>Sola yasla</span></button>
                            </div>
                            <div class="share-studio-switches">
                                <label class="share-studio-switch"><input type="checkbox" data-studio-toggle="decor"${settings.decor ? ' checked' : ''}><span class="share-studio-switch-track" aria-hidden="true"></span><span>Çerçeve ve süsleme</span></label>
                                ${label ? `<label class="share-studio-switch"><input type="checkbox" data-studio-toggle="showLabel"${settings.showLabel ? ' checked' : ''}><span class="share-studio-switch-track" aria-hidden="true"></span><span>Bölüm adı (${escapeHtml(label)})</span></label>` : ''}
                            </div>`}
                            <div class="share-studio-font-list">${fontCards}</div>`;
                        const slider = body.querySelector('[data-studio-scale]');
                        slider.addEventListener('input', () => {
                            settings[scaleKey] = Number(slider.value);
                            body.querySelector('.share-studio-size output').textContent = `%${Math.round(settings[scaleKey] * 100)}`;
                            body.querySelector('.share-studio-sample').style.fontSize = `${Math.round((arabic ? 30 : 20) * settings[scaleKey])}px`;
                            requestRender();
                        });
                        slider.addEventListener('change', () => writeSettings(settings));
                        body.querySelectorAll('[data-studio-toggle]').forEach(input => {
                            input.addEventListener('change', () => update({ [input.dataset.studioToggle]: input.checked }));
                        });
                        if (arabic) Object.keys(quote.ARABIC_FONTS).forEach(key => quote.loadArabicFont(key));
                        else Object.keys(quote.FONTS).forEach(key => quote.loadFont(key));
                    };
                    view.sheet.refresh = () => {
                        const scroll = body.scrollTop;
                        draw();
                        body.scrollTop = scroll;
                    };
                    draw();
                    body.addEventListener('click', event => {
                        const language = event.target.closest('[data-studio-language]');
                        if (language) {
                            view.textLanguage = language.dataset.studioLanguage;
                            draw();
                            return;
                        }
                        const font = event.target.closest('[data-studio-font]');
                        if (font) {
                            update({ font: font.dataset.studioFont });
                            return;
                        }
                        const arabicFont = event.target.closest('[data-studio-arabic-font]');
                        if (arabicFont) {
                            update({ arabicFont: arabicFont.dataset.studioArabicFont });
                            return;
                        }
                        const weight = event.target.closest('[data-studio-bold]');
                        if (weight) {
                            update({ [view.textLanguage === 'ar' ? 'arabicBold' : 'bold']: weight.dataset.studioBold === 'true' });
                            return;
                        }
                        const align = event.target.closest('[data-studio-align]');
                        if (align) {
                            update({ align: align.dataset.studioAlign });
                            return;
                        }
                        const size = event.target.closest('[data-studio-size]');
                        if (size) {
                            const key = view.textLanguage === 'ar' ? 'arabicScale' : 'scale';
                            const next = Math.round((settings[key] + Number(size.dataset.studioSize) * SCALE_STEP) * 100) / 100;
                            update({ [key]: clamp(next, SCALE_MIN, SCALE_MAX) });
                        }
                    });
                }
            });
        }

        // Vurgu: metnin kelimelerine dokunulur; seçilenler görselde kalın ve vurgu renginde çizilir.
        function openHighlightSheet() {
            const words = quote.tokenize(item.text);
            openSheet('highlight', {
                title: 'Vurgu Seç',
                subtitle: 'Kelimelere dokun — seçtiklerin kalın ve renkli görünür.',
                footer: `
                    <button type="button" class="share-studio-link" data-studio-highlight="auto"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Otomatik</button>
                    <button type="button" class="share-studio-link" data-studio-highlight="clear"><i class="fa-solid fa-eraser" aria-hidden="true"></i> Temizle</button>
                    <button type="button" class="share-studio-done" data-studio-sheet-done>Tamam</button>`,
                render(body, element) {
                    const draw = () => {
                        const selected = new Set(highlights());
                        body.innerHTML = `<div class="share-studio-words">${words.map(word => `
                            <button type="button" class="share-studio-word${selected.has(word.index) ? ' is-selected' : ''}" data-studio-word="${word.index}" aria-pressed="${selected.has(word.index)}">${escapeHtml(word.text)}</button>`).join('')}</div>`;
                    };
                    const set = list => {
                        highlightMemory.set(memoryKey, list);
                        draw();
                        requestRender();
                    };
                    draw();
                    body.addEventListener('click', event => {
                        const word = event.target.closest('[data-studio-word]');
                        if (!word) return;
                        const index = Number(word.dataset.studioWord);
                        const selected = new Set(highlights());
                        if (selected.has(index)) selected.delete(index);
                        else selected.add(index);
                        set([...selected].sort((a, b) => a - b));
                    });
                    element.querySelector('[data-studio-highlight="auto"]').addEventListener('click', () => {
                        const auto = autoHighlights(item);
                        set(auto);
                        if (!auto.length) toast('Otomatik vurgulanacak kelime bulunamadı');
                    });
                    element.querySelector('[data-studio-highlight="clear"]').addEventListener('click', () => set([]));
                }
            });
        }

        // Renk Seç: ton, doygunluk ve açıklık kaydırıcıları; "Ekle" rengi Renkler listesine ekler ve seçer.
        function openColorSheet() {
            const current = quote.parseBackground(settings[backgroundKey]);
            const hsl = current.type === 'color' && current.key ? hexToHsl(current.key) : { h: 352, s: 60, l: 16 };
            openSheet('color', {
                title: 'Renk Seç',
                subtitle: 'Yazı rengi, seçtiğiniz tonun açık/koyu olmasına göre kendiliğinden uyarlanır.',
                footer: '<button type="button" class="share-studio-done" data-studio-color-add>Ekle</button>',
                render(body, element) {
                    body.innerHTML = `
                        <div class="share-studio-color-preview" data-studio-color-preview>Örnek yazı</div>
                        <div class="share-studio-hsl">
                            <input type="range" min="0" max="360" step="1" value="${hsl.h}" data-studio-hsl="h" aria-label="Renk tonu" class="is-hue">
                            <input type="range" min="0" max="100" step="1" value="${hsl.s}" data-studio-hsl="s" aria-label="Doygunluk">
                            <input type="range" min="4" max="96" step="1" value="${hsl.l}" data-studio-hsl="l" aria-label="Açıklık">
                        </div>`;
                    const previewBox = body.querySelector('[data-studio-color-preview]');
                    const inputs = Object.fromEntries(Array.from(body.querySelectorAll('[data-studio-hsl]')).map(input => [input.dataset.studioHsl, input]));
                    const value = () => ({ h: Number(inputs.h.value), s: Number(inputs.s.value), l: Number(inputs.l.value) });
                    const paint = () => {
                        const { h, s, l } = value();
                        const hex = hslToHex({ h, s, l });
                        const theme = quote.themeFromColor(hex);
                        previewBox.style.background = `linear-gradient(160deg, ${theme.colors[0]}, ${theme.colors[1]})`;
                        previewBox.style.color = theme.ink;
                        inputs.s.style.setProperty('--track', `linear-gradient(90deg, hsl(${h}, 0%, ${l}%), hsl(${h}, 100%, ${l}%))`);
                        inputs.l.style.setProperty('--track', `linear-gradient(90deg, #000, hsl(${h}, ${s}%, 50%), #fff)`);
                    };
                    Object.values(inputs).forEach(input => input.addEventListener('input', paint));
                    paint();
                    element.querySelector('[data-studio-color-add]').addEventListener('click', () => {
                        const hex = hslToHex(value());
                        const colors = [hex, ...settings.colors.filter(color => color !== hex)].slice(0, MAX_CUSTOM_COLORS);
                        closeSheet();
                        update({ colors, [backgroundKey]: `color:${hex}`, backgroundTab: 'colors' });
                    });
                }
            });
        }

        // Tümünü Gör: renkler, Galerim ve tüm görseller tek sayfada; eklenen renk ve fotoğraflar silinebilir.
        function openBackgroundsSheet() {
            openSheet('backgrounds', {
                title: 'Arka Plan',
                footer: '<button type="button" class="share-studio-done" data-studio-sheet-done>Tamam</button>',
                render(body) {
                    let entered = false;
                    const draw = async () => {
                        const photos = await gallery.list();
                        if (!view.sheet || view.sheet.name !== 'backgrounds') return;
                        const entering = !entered;
                        entered = true;
                        const scroll = body.scrollTop;
                        body.innerHTML = `
                            <h4 class="share-studio-group-label">Renkler</h4>
                            <div class="share-studio-grid is-colors">${colorTiles({ removable: true })}</div>
                            <h4 class="share-studio-group-label">Galerim</h4>
                            <label class="share-studio-gallery-add">
                                <input type="file" accept="image/*" data-studio-photo-input>
                                <i class="fa-regular fa-image" aria-hidden="true"></i><span>Galeriden ekle</span>
                            </label>
                            ${photos.length ? `<div class="share-studio-grid">${photoTiles(photos, { removable: true })}</div>` : '<p class="share-studio-empty">Eklediğiniz fotoğraflar burada saklanır; bir sonraki paylaşımda da kullanabilirsiniz.</p>'}
                            ${allImageSections()}`;
                        body.classList.toggle('is-entering', entering);
                        if (entering) staggerTiles(body.querySelectorAll('.share-studio-grid'));
                        body.scrollTop = scroll;
                    };
                    view.sheet.refresh = draw;
                    draw();
                }
            });
        }

        // Karartma: Yazı gibi alttan açılan sayfa; önizleme üstte görünür kalır, kaydırınca anında güncellenir.
        function openDimSheet() {
            openSheet('dim', {
                title: 'Karartma',
                subtitle: 'Görsel arka planı koyulaştırır; yazı daha okunaklı olur.',
                headerAction: '<button type="button" class="share-studio-link" data-studio-dim-reset>Sıfırla</button>',
                footer: '<button type="button" class="share-studio-done" data-studio-sheet-done>Tamam</button>',
                render(body, element) {
                    body.innerHTML = `
                        <div class="share-studio-size">
                            <div class="share-studio-size-head"><span id="shareStudioDimLabel">Karartma miktarı</span><output data-studio-dim-value></output></div>
                            <div class="share-studio-size-row">
                                <i class="fa-regular fa-sun share-studio-range-icon" aria-hidden="true"></i>
                                <input type="range" min="0" max="${DIM_MAX}" step="0.05" data-studio-dim aria-labelledby="shareStudioDimLabel">
                                <i class="fa-solid fa-moon share-studio-range-icon" aria-hidden="true"></i>
                            </div>
                        </div>`;
                    const input = body.querySelector('[data-studio-dim]');
                    const value = body.querySelector('[data-studio-dim-value]');
                    const paint = () => {
                        input.value = String(settings.dim);
                        value.textContent = `%${Math.round(settings.dim * 100)}`;
                    };
                    paint();
                    input.addEventListener('input', () => {
                        settings.dim = Number(input.value);
                        value.textContent = `%${Math.round(settings.dim * 100)}`;
                        requestRender();
                    });
                    input.addEventListener('change', () => writeSettings(settings));
                    element.querySelector('[data-studio-dim-reset]').addEventListener('click', () => {
                        update({ dim: DEFAULTS.dim });
                        paint();
                    });
                }
            });
        }

        const SHEETS = { text: openTextSheet, highlight: openHighlightSheet, color: openColorSheet, backgrounds: openBackgroundsSheet };

        // ---- Boyut menüsü ----

        function closeMenu() {
            if (!view.menu) return;
            view.menu.remove();
            view.menu = null;
            backdrop.querySelector('[data-studio-tool="format"]').setAttribute('aria-expanded', 'false');
        }

        function toggleMenu() {
            if (view.menu) {
                closeMenu();
                return;
            }
            const tool = backdrop.querySelector('[data-studio-tool="format"]');
            const menu = document.createElement('div');
            menu.className = 'share-studio-menu';
            menu.setAttribute('role', 'menu');
            menu.innerHTML = (isImage ? IMAGE_FORMATS : TEXT_FORMATS).map(key => {
                const format = quote.FORMATS[key];
                const active = settings[formatKey] === key;
                return `<button type="button" role="menuitemradio" aria-checked="${active}" class="${active ? 'is-selected' : ''}" data-studio-format="${key}">
                    ${formatShape(key)}<span>${escapeHtml(format.label)}</span><small>${escapeHtml(format.hint)}</small></button>`;
            }).join('');
            tool.parentElement.appendChild(menu);
            tool.setAttribute('aria-expanded', 'true');
            view.menu = menu;
            menu.querySelector('.is-selected, button')?.focus({ preventScroll: true });
        }

        // ---- Tam ekran önizleme ----

        function openViewer() {
            if (!view.result) return;
            const viewer = document.createElement('div');
            viewer.className = 'share-studio-viewer';
            viewer.setAttribute('role', 'dialog');
            viewer.setAttribute('aria-label', 'Tam ekran önizleme');
            const copy = document.createElement('canvas');
            copy.width = view.result.canvas.width;
            copy.height = view.result.canvas.height;
            copy.getContext('2d').drawImage(view.result.canvas, 0, 0);
            const close = document.createElement('button');
            close.type = 'button';
            close.className = 'share-studio-viewer-close';
            close.setAttribute('aria-label', 'Tam ekranı kapat');
            close.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
            viewer.append(copy, close);
            viewer.addEventListener('click', closeViewer);
            backdrop.appendChild(viewer);
            view.viewer = viewer;
            close.focus({ preventScroll: true });
        }

        function closeViewer() {
            if (!view.viewer) return;
            view.viewer.remove();
            view.viewer = null;
            backdrop.querySelector('[data-studio-expand]')?.focus({ preventScroll: true });
        }

        // ---- Eylemler ----

        async function waitForFile() {
            if (!view.result) await new Promise(resolve => window.setTimeout(resolve, 300));
            return prepareFile();
        }

        function shareImage() {
            return shareFile(waitForFile(), toast);
        }

        async function saveImage() {
            let file;
            try {
                file = await waitForFile();
            } catch (error) {
                console.warn('Görsel hazırlanamadı:', error);
                toast('Görsel oluşturulamadı', 'error');
                return;
            }
            // Uygulamada görsel doğrudan Resimler/RoTaKip klasörüne (galeri) yazılır.
            if (typeof window.rotakipSaveImageToGallery === 'function' && await window.rotakipSaveImageToGallery(file, file.name)) {
                toast('Görsel galeriye kaydedildi');
                return;
            }
            // iPhone/iPad'de Fotoğraflar'a kaydetmenin yolu paylaşım menüsündeki "Görüntüyü Kaydet"tir.
            if (isAppleMobile() && canShareFile(file)) {
                try {
                    await navigator.share({ files: [file] });
                    return;
                } catch (error) {
                    if (error?.name === 'AbortError') return;
                }
            }
            saveFile(file);
            if (!window.isNativeApp?.()) toast('Görsel indirildi');
        }

        async function copyImage() {
            const result = view.result;
            if (result && navigator.clipboard?.write && typeof window.ClipboardItem === 'function' && window.isSecureContext) {
                try {
                    // Safari, panoya yazmanın dokunuşla aynı anda başlamasını ister; içerik söz olarak verilir.
                    const png = quote.toBlob(result.canvas, 'image/png');
                    await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': png })]);
                    toast('Görsel panoya kopyalandı');
                    return;
                } catch (error) {
                    console.warn('Görsel panoya kopyalanamadı:', error);
                }
            }
            try {
                if (isImage) {
                    await copyText(new URL(item.image, window.location.href).href);
                    toast('Görsel kopyalanamadı; bağlantısı kopyalandı');
                } else {
                    await copyText(composeText(item));
                    toast('Görsel kopyalanamadı; metin kopyalandı');
                }
            } catch (_error) {
                toast('Kopyalanamadı', 'error');
            }
        }

        const ACTIONS = { share: shareImage, save: saveImage, copy: copyImage };

        async function addPhoto(file) {
            try {
                const entry = await gallery.add(file);
                if (view.closed) return;
                update({ [backgroundKey]: `photo:${entry.id}`, backgroundTab: 'images', dim: Math.max(settings.dim, 0.25) }, { strip: true });
            } catch (error) {
                console.warn('Fotoğraf açılamadı:', error);
                toast('Fotoğraf açılamadı', 'error');
            }
        }

        // ---- Olaylar ----

        function close() {
            if (view.closed) return;
            view.closed = true;
            document.removeEventListener('keydown', onKeyDown, true);
            backdrop.remove();
            if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus({ preventScroll: true });
        }

        function onKeyDown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                if (view.viewer) closeViewer();
                else if (view.menu) closeMenu();
                else if (view.sheet) closeSheet();
                else close();
                return;
            }
            // Arkadaki okuyucu kartı kaydırmasın (kaydırıcıların kendi ok tuşu davranışı sürer).
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.stopPropagation();
                return;
            }
            if (event.key !== 'Tab') return;
            const scope = view.viewer || view.sheet?.element || dialog;
            const focusable = Array.from(scope.querySelectorAll('button:not([disabled]), input:not([disabled])'))
                .filter(element => element.getClientRects().length > 0 && (scope !== dialog || !element.closest('.share-studio-sheet')));
            if (focusable.length === 0) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && (document.activeElement === first || !scope.contains(document.activeElement))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || !scope.contains(document.activeElement))) {
                event.preventDefault();
                first.focus();
            }
        }

        backdrop.addEventListener('click', event => {
            if (view.menu && !event.target.closest('.share-studio-menu, [data-studio-tool="format"]')) closeMenu();
            if (event.target === backdrop || event.target.closest('[data-studio-close]')) {
                close();
                return;
            }
            if (view.sheet && dialog.classList.contains('has-sheet') && !event.target.closest('.share-studio-sheet')
                && event.target.closest('.share-studio')) {
                // Sayfa açıkken dışına dokunmak sayfayı kapatır.
                closeSheet();
                return;
            }
            if (event.target.closest('[data-studio-sheet-done]')) {
                closeSheet();
                return;
            }
            const action = event.target.closest('[data-studio-action]');
            if (action) {
                ACTIONS[action.dataset.studioAction]?.();
                return;
            }
            const openTarget = event.target.closest('[data-studio-open]');
            if (openTarget) {
                SHEETS[openTarget.dataset.studioOpen]?.();
                return;
            }
            if (event.target.closest('[data-studio-expand]')) {
                openViewer();
                return;
            }
            const tool = event.target.closest('[data-studio-tool]');
            if (tool?.dataset.studioTool === 'format') {
                toggleMenu();
                return;
            }
            if (tool?.dataset.studioTool === 'dim') {
                if (tool.classList.contains('is-disabled')) {
                    toast('Karartma, arka plana görsel seçince kullanılır');
                    return;
                }
                openDimSheet();
                return;
            }
            const format = event.target.closest('[data-studio-format]');
            if (format) {
                closeMenu();
                update({ [formatKey]: format.dataset.studioFormat });
                backdrop.querySelector('[data-studio-tool="format"]').focus({ preventScroll: true });
                return;
            }
            const tab = event.target.closest('[data-studio-background-tab]');
            if (tab) {
                update({ backgroundTab: tab.dataset.studioBackgroundTab });
                return;
            }
            const removeColor = event.target.closest('[data-studio-remove-color]');
            if (removeColor) {
                const color = removeColor.dataset.studioRemoveColor;
                const changes = { colors: settings.colors.filter(entry => entry !== color) };
                if (settings[backgroundKey] === `color:${color}`) changes[backgroundKey] = DEFAULTS[backgroundKey];
                update(changes, { strip: true });
                return;
            }
            const removePhoto = event.target.closest('[data-studio-remove-photo]');
            if (removePhoto) {
                const id = removePhoto.dataset.studioRemovePhoto;
                gallery.remove(id).then(() => {
                    if (view.closed) return;
                    const changes = {};
                    if (settings[backgroundKey] === `photo:${id}`) changes[backgroundKey] = DEFAULTS[backgroundKey];
                    update(changes, { strip: true });
                });
                return;
            }
            const background = event.target.closest('button[data-background]');
            if (background) selectBackground(background.dataset.background);
        });

        backdrop.addEventListener('change', event => {
            const input = event.target.closest('[data-studio-photo-input]');
            if (!input) return;
            const file = input.files?.[0];
            input.value = '';
            if (file) addPhoto(file);
        });

        document.addEventListener('keydown', onKeyDown, true);
        // Kayıtlı fotoğraf Galerim'den silinmişse varsayılan arka plana dönülür.
        const startBackground = quote.parseBackground(settings[backgroundKey]);
        const ready = startBackground.type === 'photo'
            ? gallery.has(startBackground.key).then(exists => {
                if (!exists) settings[backgroundKey] = DEFAULTS[backgroundKey];
            })
            : Promise.resolve();
        syncControls();
        document.body.appendChild(backdrop);
        // Odak pencerenin kendisine verilir: Tab ile düğmelere geçilir, dokunmatikte odak halkası görünmez.
        dialog.focus({ preventScroll: true });
        ready.finally(() => {
            if (view.closed) return;
            syncControls();
            renderStrip();
            requestRender();
        });
        return close;
    }

    window.RoTaKipShareStudio = { open, shareOriginal };
})();
