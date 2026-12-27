(function initializeSecurityUtils() {
    const entities = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    };

    window.escapeHtml = function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, character => entities[character]);
    };

    window.safeImageSrc = function safeImageSrc(value, fallback = '/images/default.png') {
        if (typeof value !== 'string' || !value.trim()) return fallback;
        try {
            const url = new URL(value.trim(), window.location.origin);
            const host = url.hostname.toLowerCase();
            const isSameOrigin = url.origin === window.location.origin;
            const isDropbox = url.protocol === 'https:' && (
                host === 'dropbox.com' || host.endsWith('.dropbox.com') ||
                host === 'dropboxusercontent.com' || host.endsWith('.dropboxusercontent.com')
            );
            return isSameOrigin || isDropbox ? url.href : fallback;
        } catch (_) {
            return fallback;
        }
    };

    // Profil fotoğrafları (Dropbox) parça parça çizilmesin: `rk-fade` sınıfı yüklenene kadar görseli gizler,
    // tamamen inince yumuşakça gösterir. Daha önce yüklenmiş adresler baştan `is-loaded` alır (yeniden çizimde titreme olmaz).
    const loadedPhotos = new Set();
    window.photoFadeClass = function photoFadeClass(src) {
        return loadedPhotos.has(src) ? 'rk-fade is-loaded' : 'rk-fade';
    };
    // Profil fotoğraflarının bronz halkası (CSS arka planı) baştan indirilir; halkanın içindeki fotoğraf ondan önce
    // görünmez: önce halka, sonra resim. Halka inemezse ya da gecikirse fotoğraf bekletilmez.
    const RING_SELECTOR = '.sayfam-avatar-ring, .ok-entry-avatar, .ok-rank-ring, .ok-guest-admin-ring';
    const RING_WAIT_MS = 3000;
    const ringImage = new Image();
    ringImage.fetchPriority = 'high';
    ringImage.src = '/images/daire.webp?v=2';
    let ringSettled = false;
    const ringReady = Promise.race([
        ringImage.decode().catch(() => {}),
        new Promise(resolve => { setTimeout(resolve, RING_WAIT_MS); })
    ]).then(() => { ringSettled = true; });

    document.addEventListener('load', event => {
        const image = event.target;
        if (!image || image.tagName !== 'IMG' || !image.classList.contains('rk-fade')) return;
        if (ringSettled || !image.closest(RING_SELECTOR)) showPhoto(image);
        else ringReady.then(() => showPhoto(image));
    }, true);

    function showPhoto(image) {
        loadedPhotos.add(image.getAttribute('src'));
        // Yumuşak açılış yalnız şimdi inen resimde oynar; önceden yüklenmiş adresler yeniden çizilirken baştan
        // `is-loaded` aldığı için titremez.
        if (image.classList.contains('is-loaded')) return;
        image.classList.add('is-loaded');
        // Arka planda hazırlanan sekmede inen resim, sekme açılınca efektsiz hazır durur.
        if (image.checkVisibility && !image.checkVisibility({ visibilityProperty: true })) return;
        fadeIn(image);
    }

    // Yalnız saydamlıkla açılış. CSS animasyonu değildir: liste o sırada yeniden çizilip öğe taşınırsa (keepImages)
    // açılış baştan başlamaz. `elapsed`: açılışın daha önce oynamış kısmı (ms).
    const FADE_IN_MS = 400;
    function fadeIn(element, { from = 0, elapsed = 0 } = {}) {
        if (typeof element.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const animation = element.animate([{ opacity: from }, { opacity: 1 }], { duration: FADE_IN_MS, easing: 'ease-out' });
        if (elapsed > 0) animation.currentTime = elapsed;
    }

    // Verisi beklenen kutular: `data-reveal="ad"` taşıyan kutu (ya da kabı) `is-pending` iken içeriği gizlidir; çizimden
    // sonra bekleme bittiyse içerik yumuşakça açılır. `data-reveal-from` varsa içerik değil kutunun kendisi o saydamlıktan
    // açılır. Açılış sürerken yeniden çizilirse kaldığı yerden devam eder.
    // Süre, açılışın ekrana ilk yansıdığı kareden işler (o ana kadar 0): art arda çizimler açılışın başını yutmaz.
    const revealStartedAt = new Map();
    window.drawWithReveal = function drawWithReveal(container, draw) {
        const boxes = () => [...container.querySelectorAll('[data-reveal]')];
        const isPending = box => Boolean(box.closest('.is-pending'));
        const waiting = new Set(boxes().filter(isPending).map(box => box.dataset.reveal));
        draw();
        boxes().filter(box => !isPending(box)).forEach(box => {
            const name = box.dataset.reveal;
            if (waiting.has(name)) {
                revealStartedAt.set(name, 0);
                requestAnimationFrame(() => revealStartedAt.set(name, performance.now()));
            }
            if (!revealStartedAt.has(name)) return;
            const startedAt = revealStartedAt.get(name);
            const elapsed = startedAt ? performance.now() - startedAt : 0;
            if (elapsed >= FADE_IN_MS) return;
            if (box.dataset.revealFrom) fadeIn(box, { from: Number(box.dataset.revealFrom), elapsed });
            else (box.children.length ? [...box.children] : [box]).forEach(element => fadeIn(element, { elapsed }));
        });
    };
    // Yedek resmi olmayan ya da yedeği de yüklenemeyen (internet yok) fotoğraf yükleniyor görünümünde takılı kalmasın.
    document.addEventListener('error', event => {
        const image = event.target;
        if (!image || image.tagName !== 'IMG' || !image.classList.contains('rk-fade')) return;
        if (!image.onerror || image.getAttribute('src') === '/images/default.png') image.classList.add('is-loaded');
    }, true);

    // Liste yeniden çizilirken resimler yanıp sönmesin: ekrandaki <img> öğeleri saklanır, yeni içerikte aynı adresi
    // isteyen yere geri konur. Kullanım: `const restore = keepImages(liste); …yeniden çiz…; restore();`
    // Adres `data-src` varsa odur (yüklenemeyip varsayılana düşen resim de tanınsın), yoksa `src`.
    const imageKey = image => image.dataset.src || image.getAttribute('src');
    window.keepImages = function keepImages(...containers) {
        const previous = new Map();
        const eachImage = callback => containers.forEach(container => container.querySelectorAll('img').forEach(callback));
        eachImage(image => {
            const key = imageKey(image);
            if (!key) return;
            if (!previous.has(key)) previous.set(key, []);
            previous.get(key).push(image);
        });
        return function restoreImages() {
            if (!previous.size) return;
            eachImage(image => {
                const existing = previous.get(imageKey(image))?.shift();
                if (!existing) return;
                existing.alt = image.alt;
                image.replaceWith(existing);
            });
        };
    };
    window.setHtmlKeepingImages = function setHtmlKeepingImages(container, html) {
        const restoreImages = window.keepImages(container);
        container.innerHTML = html;
        restoreImages();
    };
    // Sekme yeniden açılınca çağrılır. Yüklenemeyip varsayılana düşen `data-src`li resimler arka planda bir kez daha
    // denenir; ekrandaki varsayılan resim yerinde kalır, ancak asıl resim inerse onun yerine geçer.
    window.retryFailedImages = function retryFailedImages(container) {
        container?.querySelectorAll('img').forEach(image => {
            const src = image.dataset.src;
            if (src && image.getAttribute('src') !== src) {
                const probe = new Image();
                probe.onload = () => { if (image.dataset.src === src) image.src = src; };
                probe.src = src;
            } else if (image.matches('.rk-fade:not(.is-loaded)') && image.complete && image.naturalWidth > 0) {
                // Sekme sayfadan çıkarılmışken inen resmin olayı belgeye ulaşmaz; yükleniyor görünümünde kalmasın.
                image.dispatchEvent(new Event('load'));
            }
        });
    };

    // Avatar seçici pencereleri (profil, grup, kullanıcı, katılma): pencere hemen açılır, liste gelene kadar boş
    // kutular görünür; kutular sırayla belirir, her resim yüklendikçe kutusunda yumuşakça açılır.
    // Stiller shell/base.css içindeki `avatar-pick-*` sınıflarındadır.
    const AVATAR_PICKER_EAGER_COUNT = 12;
    let avatarBoxesShownAt = 0;
    // Resimli kutu, yerini aldığı boş kutunun belirme efektini kaldığı yerden sürdürür.
    const avatarBoxDelay = index => Math.min(index, AVATAR_PICKER_EAGER_COUNT) * 35 - (performance.now() - avatarBoxesShownAt);
    window.avatarPicker = {
        showSkeleton(grid, count = AVATAR_PICKER_EAGER_COUNT) {
            if (!grid) return;
            const placeholders = [];
            avatarBoxesShownAt = performance.now();
            for (let index = 0; index < count; index += 1) {
                const placeholder = document.createElement('div');
                placeholder.className = 'avatar-pick-skeleton';
                placeholder.setAttribute('aria-hidden', 'true');
                placeholder.style.animationDelay = `${avatarBoxDelay(index)}ms`;
                placeholders.push(placeholder);
            }
            grid.replaceChildren(...placeholders);
        },
        // `item` içindeki <img> yüklenene kadar kutu boş durur; hata olursa kutu kaldırılır.
        decorate(item, index = 0) {
            item.classList.add('avatar-pick-item');
            item.style.animationDelay = `${avatarBoxDelay(index)}ms`;
            const image = item.querySelector('img');
            const settle = () => item.classList.add('is-loaded');
            if (!image) {
                settle();
                return item;
            }
            image.decoding = 'async';
            image.loading = index < AVATAR_PICKER_EAGER_COUNT ? 'eager' : 'lazy';
            image.addEventListener('load', settle, { once: true });
            image.addEventListener('error', () => item.remove(), { once: true });
            if (image.complete && image.naturalWidth > 0) settle();
            return item;
        }
    };

    // Bütün avatar pencereleri arka plana tıklanınca ve ESC ile kapanır. Kapatma, pencerenin kendi
    // düğmesine tıklanarak yapılır; böylece her pencerenin kendi kapanış işi (durum sıfırlama vb.) çalışır.
    // Pencereye özel eski dinleyiciler önce davranıp kapattıysa `.show` kalmadığı için burada iki kez kapatılmaz.
    const closeAvatarPickModal = modal => {
        if (modal?.classList.contains('show')) modal.querySelector('.avatar-pick-close')?.click();
    };
    document.addEventListener('click', event => {
        if (event.target instanceof Element && event.target.classList.contains('avatar-pick-modal')) {
            closeAvatarPickModal(event.target);
        }
    });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        const openModals = document.querySelectorAll('.avatar-pick-modal.show');
        closeAvatarPickModal(openModals[openModals.length - 1]);
    });

    window.safeExternalUrl = function safeExternalUrl(value, fallback = '') {
        if (typeof value !== 'string' || !value.trim()) return fallback;
        try {
            const url = new URL(value.trim(), window.location.origin);
            return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : fallback;
        } catch (_) {
            return fallback;
        }
    };
})();

// Sekme modüllerinin grup çekirdeğini yüklemeden de ağır kütüphaneleri ihtiyaç
// anında çağırabilmesi için ortak script yükleyici.
window.rotakipExternalScriptLoads = window.rotakipExternalScriptLoads || new Map();
window.loadExternalScriptOnce = window.loadExternalScriptOnce || function loadExternalScriptOnce(src, isReady) {
    if (typeof isReady === 'function' && isReady()) return Promise.resolve();
    const loads = window.rotakipExternalScriptLoads;
    if (loads.has(src)) return loads.get(src);
    const promise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = resolve;
        script.onerror = () => {
            loads.delete(src);
            script.remove();
            reject(new Error(`Harici script yüklenemedi: ${src}`));
        };
        document.head.appendChild(script);
    });
    loads.set(src, promise);
    return promise;
};

window.ensureHtml2Canvas = window.ensureHtml2Canvas || async function ensureHtml2Canvas() {
    await window.loadExternalScriptOnce(
        'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
        () => typeof window.html2canvas !== 'undefined'
    );
    return window.html2canvas;
};

const deferredScriptLoads = new Map();

function loadDeferredScriptOnce(src, isReady) {
    if (typeof isReady === 'function' && isReady()) {
        return Promise.resolve();
    }
    if (deferredScriptLoads.has(src)) {
        return deferredScriptLoads.get(src);
    }

    const loadPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = resolve;
        script.onerror = () => {
            deferredScriptLoads.delete(src);
            script.remove();
            reject(new Error(`Ertelenmiş script yüklenemedi: ${src}`));
        };
        document.head.appendChild(script);
    });

    deferredScriptLoads.set(src, loadPromise);
    return loadPromise;
}

function runAfterPageLoadWhenIdle(task, timeout = 4000) {
    const runWhenIdle = () => {
        if ('requestIdleCallback' in window) {
            window.requestIdleCallback(() => task(), { timeout });
        } else {
            window.setTimeout(task, 1500);
        }
    };

    if (document.readyState === 'complete') {
        runWhenIdle();
    } else {
        window.addEventListener('load', runWhenIdle, { once: true });
    }
}

// Google Analytics yalnızca çerezleri kabul eden ziyaretçilerde yüklenir (cookies.js `cookieConsent` değerini yazar).
function hasAnalyticsConsent() {
    try {
        return localStorage.getItem('cookieConsent') === 'accepted';
    } catch (_) {
        return false;
    }
}

window.loadGoogleAnalytics = async function loadGoogleAnalytics() {
    if (window.googleAnalyticsInitialized) return;
    if (!hasAnalyticsConsent()) return;
    window.googleAnalyticsInitialized = true;

    const measurementId = 'G-VDTE86G15P';
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function gtag() {
        window.dataLayer.push(arguments);
    };
    window.gtag('js', new Date());
    window.gtag('config', measurementId);

    try {
        await loadDeferredScriptOnce(
            `https://www.googletagmanager.com/gtag/js?id=${measurementId}`,
            () => Boolean(document.querySelector(`script[src*="googletagmanager.com/gtag/js?id=${measurementId}"]`))
        );
    } catch (error) {
        window.googleAnalyticsInitialized = false;
        console.error('Google Analytics yüklenemedi:', error);
    }
};

window.scheduleGoogleAnalyticsLoad = function scheduleGoogleAnalyticsLoad() {
    runAfterPageLoadWhenIdle(() => window.loadGoogleAnalytics());
};

window.scheduleGoogleAnalyticsAfterPrimaryContent = function scheduleGoogleAnalyticsAfterPrimaryContent() {
    if (window.rotakipPrimaryContentReady) {
        window.scheduleGoogleAnalyticsLoad();
        return;
    }
    window.addEventListener('rotakip:primary-content-ready', () => {
        window.scheduleGoogleAnalyticsLoad();
    }, { once: true });
};

window.loadOneSignalDeferred = async function loadOneSignalDeferred() {
    if (window.oneSignalDeferredLoadStarted) return;
    // Android uygulamasında (WebView) web push yoktur; bildirimler native OneSignal ile eklenecek.
    if (window.isNativeApp?.()) return;
    window.oneSignalDeferredLoadStarted = true;

    try {
        await loadDeferredScriptOnce(
            '/env.js',
            () => typeof window.ONESIGNAL_APP_ID !== 'undefined'
        );

        if (!window.ONESIGNAL_APP_ID) {
            console.warn('OneSignal APP_ID bulunamadı');
            return;
        }

        await loadDeferredScriptOnce(
            '/push/onesignal-init.js',
            () => window.OneSignalInitialized === true
        );
        await loadDeferredScriptOnce(
            'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js',
            () => typeof window.OneSignal !== 'undefined'
        );
    } catch (error) {
        window.oneSignalDeferredLoadStarted = false;
        console.error('OneSignal ertelenmiş yükleme hatası:', error);
    }
};

window.scheduleOneSignalLoad = function scheduleOneSignalLoad() {
    runAfterPageLoadWhenIdle(() => window.loadOneSignalDeferred(), 5000);
};

