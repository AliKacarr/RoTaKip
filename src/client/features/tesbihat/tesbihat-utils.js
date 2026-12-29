(function () {
    const ns = window.RoTaKipTesbihat = window.RoTaKipTesbihat || {};
    const TIME_ZONE = 'Europe/Istanbul';
    const nowFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
    });

    ns.TIME_ZONE = TIME_ZONE;

    ns.VAKITS = Object.freeze([
        { key: 'sabah', label: 'Sabah' },
        { key: 'ogle', label: 'Öğle' },
        { key: 'ikindi', label: 'İkindi' },
        { key: 'aksam', label: 'Akşam' },
        { key: 'yatsi', label: 'Yatsı' }
    ]);

    ns.TUR_LABELS = Object.freeze({
        kisa: 'Türkçe Kısa Tesbihat',
        uzun: 'Türkçe Uzun Tesbihat',
        'arapca-kisa': 'Arapça Kısa Tesbihat',
        'arapca-uzun': 'Arapça Uzun Tesbihat'
    });

    // Tesbihat kutusuna dokununca tür seçimi olmadan doğrudan bu tesbihat açılır.
    ns.DEFAULT_TUR = 'kisa';

    // Okuyucudaki dil ve kısa/uzun düğmeleriyle yapılan son seçim hatırlanır; sonraki açılışlarda
    // (Tesbihat kutusu ya da tür belirtmeyen bağlantı) o dildeki ve uzunluktaki tesbihat açılır;
    // seçim yapılmamışsa Türkçe kısa tesbihat açılır.
    const LANGUAGE_STORAGE_KEY = 'rotakip:tesbihat-language';
    const LENGTH_STORAGE_KEY = 'rotakip:tesbihat-length';

    ns.preferredTur = function preferredTur() {
        const prefix = ns.readStorage(LANGUAGE_STORAGE_KEY) === 'ar' ? 'arapca-' : '';
        const length = ns.readStorage(LENGTH_STORAGE_KEY) === 'uzun' ? 'uzun' : 'kisa';
        return `${prefix}${length}`;
    };

    ns.rememberTur = function rememberTur(tur) {
        ns.writeStorage(LANGUAGE_STORAGE_KEY, tur.startsWith('arapca-') ? 'ar' : 'tr');
        ns.writeStorage(LENGTH_STORAGE_KEY, tur.endsWith('kisa') ? 'kisa' : 'uzun');
    };

    ns.findVakit = function findVakit(key) {
        return ns.VAKITS.find(vakit => vakit.key === key) || null;
    };

    ns.istanbulNow = function istanbulNow() {
        const parts = Object.fromEntries(
            nowFormatter.formatToParts(new Date()).map(part => [part.type, part.value])
        );
        return {
            dateKey: `${parts.year}-${parts.month}-${parts.day}`,
            seconds: Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second)
        };
    };

    ns.timeToSeconds = function timeToSeconds(value) {
        const [hours, minutes] = String(value || '').split(':').map(Number);
        if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
        return hours * 3600 + minutes * 60;
    };

    ns.formatLocation = function formatLocation(location) {
        if (!location) return '';
        return location.ilce === location.il ? location.il : `${location.ilce}, ${location.il}`;
    };

    ns.normalizeSearch = function normalizeSearch(value) {
        return String(value || '')
            .toLocaleLowerCase('tr-TR')
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .replace(/ı/g, 'i')
            .trim();
    };

    ns.fetchJson = async function fetchJson(url) {
        let response;
        try {
            response = await fetch(url, { headers: { Accept: 'application/json' } });
        } catch (error) {
            throw new Error(navigator.onLine === false
                ? 'İnternet bağlantısı yok.'
                : 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.', { cause: error });
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.success === false) {
            throw new Error(data.message || 'İstek tamamlanamadı');
        }
        return data;
    };

    ns.toast = function toast(message, tone = 'success') {
        document.querySelector('.share-toast')?.remove();
        const element = document.createElement('div');
        element.className = `share-toast share-${tone}`;
        element.setAttribute('role', 'status');
        element.textContent = message;
        document.body.appendChild(element);
        window.setTimeout(() => {
            element.classList.add('share-hide');
            window.setTimeout(() => element.remove(), 300);
        }, tone === 'error' ? 5000 : 3000);
    };

    // Onay penceresi sekme görünümünün dışında (body) açılır: sekme geçiş animasyonu
    // `position: fixed` öğelerin konumunu bozacağı için.
    // Onay düğmesi kırmızıdır (silme, sıfırlama); geri alınabilir işlerde `positive` ile yeşil olur.
    ns.confirmDialog = function confirmDialog({ title, message, confirmLabel, cancelLabel = 'İptal', positive = false }) {
        return new Promise(resolve => {
            const previousFocus = document.activeElement;
            const backdrop = document.createElement('div');
            backdrop.className = 'tesbihat-dialog-backdrop';
            backdrop.innerHTML = `
                <div class="tesbihat-dialog" role="alertdialog" aria-modal="true" aria-labelledby="tesbihatDialogTitle" aria-describedby="tesbihatDialogMessage">
                    <h2 id="tesbihatDialogTitle">${window.escapeHtml(title)}</h2>
                    <p id="tesbihatDialogMessage">${window.escapeHtml(message)}</p>
                    <div class="tesbihat-dialog-actions">
                        <button type="button" data-dialog-cancel>${window.escapeHtml(cancelLabel)}</button>
                        <button type="button" class="is-confirm${positive ? ' is-positive' : ''}" data-dialog-confirm>${window.escapeHtml(confirmLabel)}</button>
                    </div>
                </div>
            `;

            const [cancelButton, confirmButton] = backdrop.querySelectorAll('button');
            const close = result => {
                document.removeEventListener('keydown', onKeyDown, true);
                backdrop.remove();
                if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus({ preventScroll: true });
                resolve(result);
            };
            function onKeyDown(event) {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    close(false);
                    return;
                }
                if (event.key !== 'Tab') return;
                // Odak iki buton arasında kalır.
                const next = document.activeElement === cancelButton ? confirmButton : cancelButton;
                event.preventDefault();
                next.focus();
            }

            cancelButton.addEventListener('click', () => close(false));
            confirmButton.addEventListener('click', () => close(true));
            backdrop.addEventListener('click', event => {
                if (event.target === backdrop) close(false);
            });
            document.addEventListener('keydown', onKeyDown, true);
            document.body.appendChild(backdrop);
            cancelButton.focus({ preventScroll: true });
        });
    };

    // Titreşim API'si yalnızca Android tarayıcılarında etkilidir (iOS Safari desteklemez).
    ns.canVibrate = function canVibrate() {
        return typeof navigator.vibrate === 'function' && window.matchMedia('(pointer: coarse)').matches;
    };

    ns.prefersReducedMotion = function prefersReducedMotion() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    };

    // Araç pencereleri uygulamanın ortak alttan açılan panelidir (shared/bottom-sheet.js). `render(body, close)`
    // içeriği çizer; `icon` başlığın önüne aracın renginde konur (tesbihat-tool-page.css). Kapatma işlevini döndürür.
    ns.openSheet = function openSheet({ title, icon = '', className = '', render, onClose }) {
        const sheet = window.RoTaKipBottomSheet.open({
            title,
            className: `tesbihat-tool-sheet ${className}`.trim(),
            onClose
        });
        if (icon) sheet.element.querySelector('.rk-sheet-title')?.insertAdjacentHTML('afterbegin', `<i class="${icon}" aria-hidden="true"></i>`);
        render(sheet.body, sheet.close);
        return sheet.close;
    };

    ns.readStorage = function readStorage(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (_error) {
            return null;
        }
    };

    ns.writeStorage = function writeStorage(key, value) {
        try {
            window.localStorage.setItem(key, String(value));
        } catch (_error) {
            // Gizli sekme gibi depolamanın kapalı olduğu durumlarda tercih hatırlanmaz.
        }
    };

    // ---------- Kitaplık'taki Tesbihat kitabı ----------
    // Vakit kutuları, bildirimler, ana ekran kısayolu ve araç (hepsi /tesbihat?vakit=…) bu kitabı açar.
    // Kitapta vakit başına bir sayfa vardır, sıra ns.VAKITS ile aynıdır (Sabah 1 … Yatsı 5).
    // Uygulamada kitap kendiliğinden indirilir (offline-worker.js AUTO_DOWNLOADED_BOOKS); internet yokken
    // indirilmemişse (web sitesi, ilk açılış) metinleri cihazda duran sekme okuyucusu açılır.
    const BOOKS_CACHE_NAME = 'rotakip-books-v1'; // offline-worker.js
    const BOOKS_INDEX_KEY = '/__rotakip-books/index';

    ns.tesbihatBookPage = function tesbihatBookPage(vakitKey) {
        return ns.VAKITS.findIndex(vakit => vakit.key === vakitKey) + 1;
    };

    ns.tesbihatBookAvailable = async function tesbihatBookAvailable() {
        if (navigator.onLine !== false) return true;
        try {
            if (!('caches' in window) || !await window.caches.has(BOOKS_CACHE_NAME)) return false;
            const response = await (await window.caches.open(BOOKS_CACHE_NAME)).match(BOOKS_INDEX_KEY);
            const index = response ? await response.json() : null;
            return Boolean(index?.books?.tesbihat);
        } catch (_error) {
            return false;
        }
    };

    // Geçmiş kaydı Kitaplık'ın işaretini taşır: okuyucudaki geri oku Tesbihat'a döner (books.js `back`).
    // `rotakipTesbihatVakit`: etkinlik kaydı Kitaplık'a değil Tesbihat'a yazılır (shell-router.js, articles.js).
    ns.tesbihatBookTarget = function tesbihatBookTarget(vakitKey) {
        const page = ns.tesbihatBookPage(vakitKey);
        if (!page) return null;
        return {
            path: `/kitaplik?kitap=tesbihat&sayfa=${page}`,
            historyState: { rotakipArticles: true, rotakipTesbihatVakit: vakitKey }
        };
    };

    ns.openTesbihatBook = function openTesbihatBook(vakitKey) {
        const target = ns.tesbihatBookTarget(vakitKey);
        if (!target) return;
        if (typeof window.navigateRoTaKip === 'function') {
            window.navigateRoTaKip(target.path, { historyState: target.historyState });
        } else {
            window.location.assign(target.path);
        }
    };
})();
