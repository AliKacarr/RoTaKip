// Kitabın ana ekran kısayolu (yalnız Android uygulaması): Tesbihat › Bildirimler › Kitap kısayolları ve Kitaplık'taki
// kitap paneli kullanır. İki pakette de vardır, ikinci kopya kendini atlar. Uygulama tarafı BookShortcut.java.
// İkon, listedeki kapağın (book-cover.*) kendisinden burada üretilir: ana ekranda listedekiyle aynı görünür, yeni kitap
// ya da kapak değişikliği için uygulama güncellemesi gerekmez.
(function () {
    'use strict';

    if (window.RoTaKipBookShortcut) return;

    const ICON_SIZE = 432; // Uyarlanabilir ikon tuvali: 108dp @ xxxhdpi, görünen alan ortadaki 72dp.
    // Kapağın tuvale göre yüksekliği: yuvarlak ikon kullanan telefonlarda da köşeleri kesilmeyen en büyük boy.
    const ICON_COVER_HEIGHT = 0.56;
    // Xiaomi/POCO ana ekranı bu tuvalin kenar payını kesmez, tamamını ikona sığdırır; kapak orada tuvalde büyük çizilir.
    const FULL_CANVAS_COVER_HEIGHT = 0.76;
    // Listedeki kapağın ölçüsü (features/tesbihat/tesbihat-settings.css .tesbihat-shortcut-tile): 200×320'nin 0,3'ü.
    const COVER_SCALE = 0.3;
    const COVER_WIDTH = 200 * COVER_SCALE;
    const COVER_HEIGHT = 320 * COVER_SCALE;
    const SVG_NS = 'http://www.w3.org/2000/svg';
    // Kitap gibi eklenir; `/kitaplik?kitap=tesbihat-simdi` adresini kabuk /tesbihat?vakit=simdi yapar (route-config.js).
    // Uygulamanın kendi Tesbihat kısayolu (`pin('tesbihat')`) ikonu uygulamaya gömülü olduğu için burada kullanılmaz.
    const TESBIHAT = Object.freeze({ slug: 'tesbihat-simdi', title: 'Tesbihat', kind: 'tesbihat' });
    let coverCssPromise = null;
    let supported = false;

    // Kitap kısayolunu bilmeyen eski derlemelerde (1.6.1 öncesi), başlatıcısı desteklemeyen telefonlarda ve web sitesinde false.
    async function isSupported() {
        if (!supported) {
            const status = await window.RoTaKipPrayerWidget?.status?.();
            supported = Boolean(status?.canPin && status.bookShortcut);
        }
        return supported;
    }

    // Yeni derlemeler ana ekran uygulamasına bakıp bildirir (WidgetCellAlignment.java); 1.6.1'de telefonun markasına bakılır.
    async function iconCoverHeight() {
        const bridge = window.RoTaKipPrayerWidget;
        const status = await bridge.status();
        const fullCanvas = status?.fullShortcutIcon
            ?? /xiaomi|redmi|poco/i.test((await bridge.health?.())?.manufacturer || '');
        return fullCanvas ? FULL_CANVAS_COVER_HEIGHT : ICON_COVER_HEIGHT;
    }

    async function dataUrl(url) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    }

    // Kapağın sayfadaki kuralları. Resme çevrilen SVG dışarıdan dosya alamadığı için yazı tipleri içine gömülür.
    function loadCoverCss() {
        if (!coverCssPromise) {
            const rules = Array.from(document.styleSheets).flatMap(sheet => {
                try {
                    return Array.from(sheet.cssRules);
                } catch (_error) {
                    return []; // Başka siteden gelen stil dosyası okunamaz.
                }
            });
            const css = new Set(rules.filter(rule => (rule instanceof CSSFontFaceRule
                ? rule.style.getPropertyValue('font-family').includes('RoTaKip Cover')
                : rule.selectorText?.startsWith('.library-cover'))).map(rule => rule.cssText));
            coverCssPromise = Promise.all(Array.from(css, async text => {
                const url = text.startsWith('@font-face') && text.match(/url\("?([^")]+)"?\)/)?.[1];
                return url ? text.replace(url, await dataUrl(url)) : text;
            })).then(parts => parts.join('\n')).catch(error => {
                coverCssPromise = null;
                throw error;
            });
        }
        return coverCssPromise;
    }

    // Beyaz zeminin ortasında listedeki kapak; tarayıcı aynı HTML ve CSS'i ikon boyunda çizer.
    async function drawIcon(book) {
        const viewSize = COVER_HEIGHT / await iconCoverHeight();
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('width', ICON_SIZE);
        svg.setAttribute('height', ICON_SIZE);
        svg.setAttribute('viewBox', `0 0 ${viewSize} ${viewSize}`);
        const frame = document.createElementNS(SVG_NS, 'foreignObject');
        frame.setAttribute('width', viewSize);
        frame.setAttribute('height', viewSize);
        const style = document.createElement('style');
        style.textContent = await loadCoverCss();
        const cover = window.RoTaKipBookCover.create(book, 'shortcut');
        cover.style.setProperty('--cover-scale', String(COVER_SCALE));
        cover.style.margin = `${(viewSize - COVER_HEIGHT) / 2}px ${(viewSize - COVER_WIDTH) / 2}px`;
        frame.append(style, cover);
        svg.append(frame);

        const image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = ICON_SIZE;
        canvas.height = ICON_SIZE;
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, ICON_SIZE, ICON_SIZE);
        context.drawImage(image, 0, 0);
        return canvas.toDataURL('image/png');
    }

    // Yazı tipleri liste ya da panel açıkken iner; dokununca ikon beklemeden hazırlanır.
    function preload() {
        loadCoverCss().catch(() => {});
    }

    // Telefonun "Ana ekrana ekle" penceresini açar; açıldıysa true. Eklenince onayı uygulama gösterir.
    async function pin(book) {
        // Kitaplık'taki Tesbihat kitabı da o anki vaktin tesbihatını açan kısayoldur.
        const target = book.kind === 'tesbihat' ? TESBIHAT : book;
        try {
            const icon = (await drawIcon(target)).split(',')[1];
            return await window.RoTaKipPrayerWidget.pin('kitap', { slug: target.slug, title: target.title, icon });
        } catch (error) {
            console.warn('Kısayol eklenemedi:', error);
            return false;
        }
    }

    window.RoTaKipBookShortcut = Object.freeze({ TESBIHAT, isSupported, preload, pin });
})();
