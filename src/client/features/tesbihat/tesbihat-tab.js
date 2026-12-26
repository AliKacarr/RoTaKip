(function () {
    const ns = window.RoTaKipTesbihat;
    const TAB_PATH = '/tesbihat';
    const HISTORY_MARKER = 'rotakipTesbihat';
    let initPromise = null;
    let currentRoute = { view: 'home' };
    let settingsScroll = 0;
    // Ana ekrandaki 1x1 "Tesbihat" kısayolu (mobile/…/TesbihatShortcutProvider.java) /tesbihat?vakit=simdi açar:
    // o anki vaktin tesbihatı. Güneş vaktinde (kendi tesbihatı yok) sabah tesbihatı; vakitler yüklenemediyse
    // ana görünüm. Adres hemen gerçek vakitle değiştirilir (geri/yenile o tesbihatta kalır).
    // Adresten gelen `?vakit=` (bildirim, kısayol, araç, paylaşılan bağlantı) Kitaplık'taki Tesbihat kitabını açar:
    // adres /tesbihat olur, kitap üstüne açılır (geri oku Tesbihat'a döner). Kitap açılamıyorsa sekme okuyucusu açılır.
    const CURRENT_VAKIT = 'simdi';
    // Bildirim ayarları › Sorun giderme: /tesbihat?bildirimler=sorun-giderme (tesbihat-health.js).
    const HEALTH_PARAM = 'sorun-giderme';
    // Araçlar: /tesbihat?arac=zikirmatik|kible|imsakiye|camiler|dini-gunler|kazalar|asri-serifler.
    // Görünümler `.tesbihat-tool-page` içindedir (ortak stiller
    // tesbihat-tool-page.css); modüller (tesbihat-zikirmatik.js, -kible.js, -imsakiye.js, -camiler.js, -dini-gunler.js, -kazalar.js, -asri-serifler.js) bu
    // ad alanına kayıtlıdır ve tesbihat-utils.js'in yardımcılarını (toast, onay, ortak alttan açılan panel) kullanır. Eski /tefekkur?bolum=<araç>
    // adresleri buraya yönlendirilir (sunucu: pages/page.routes.js, kabuk: route-config.js legacyRedirectPath).
    // Aracın kendi alt sayfası olabilir: Aşr-ı Şerifler'de `&asir=<aşır>` o aşrın okuma görünümüdür (`item`); geri oku araca döner.
    const TOOLS = Object.freeze(['zikirmatik', 'kible', 'imsakiye', 'camiler', 'dini-gunler', 'kazalar', 'asri-serifler']);

    function currentVakitKey() {
        const schedule = ns.schedule.snapshot().schedule;
        if (!schedule) return null;
        return schedule.current.tesbihat || 'sabah';
    }

    // Araçlar › Tesbihat: o anki vaktin tesbihatı (Kitaplık'taki kitap ya da okuyucu).
    function openCurrentTesbihat() {
        const vakit = currentVakitKey();
        if (!vakit) ns.toast('Namaz vakitleri yüklenemedi, sabah tesbihatı açılıyor.', 'error');
        ns.home.openVakit(vakit || 'sabah');
    }

    function readRoute() {
        if (window.location.pathname.replace(/\/$/, '') !== TAB_PATH) return { view: 'home' };
        const params = new URLSearchParams(window.location.search);
        if (params.has('konum')) return { view: 'location' };
        const tool = params.get('arac');
        if (TOOLS.includes(tool)) {
            // Grup sayfasındaki "Günün zikri": seçim yapılınca işaret adresten silinir; yenileyince ya da dönünce yeniden seçilmez.
            if (tool === 'zikirmatik' && params.get('zikir') === 'gunun') return { view: 'tool', tool, daily: true, resolved: true };
            const item = params.get('asir');
            return ns[tool]?.hasItem?.(item) ? { view: 'tool', tool, item } : { view: 'tool', tool };
        }
        if (params.has('bildirimler')) {
            return params.get('bildirimler') === HEALTH_PARAM && ns.health?.isAvailable() ? { view: 'health' } : { view: 'settings' };
        }
        const requested = params.get('vakit');
        const resolved = requested === CURRENT_VAKIT;
        const vakit = resolved ? currentVakitKey() : requested;
        const tur = params.get('tur');
        if (!ns.findVakit(vakit)) return { view: 'home', resolved };
        return { view: 'reader', vakit, tur: Object.hasOwn(ns.TUR_LABELS, tur) ? tur : ns.preferredTur(), resolved, fromUrl: true };
    }

    function routeUrl(route) {
        if (route.view === 'location') return `${TAB_PATH}?konum`;
        if (route.view === 'tool') {
            const item = route.item ? `&asir=${encodeURIComponent(route.item)}` : '';
            return `${TAB_PATH}?arac=${encodeURIComponent(route.tool)}${item}`;
        }
        if (route.view === 'settings') return `${TAB_PATH}?bildirimler`;
        if (route.view === 'health') return `${TAB_PATH}?bildirimler=${HEALTH_PARAM}`;
        if (route.view === 'reader') {
            return `${TAB_PATH}?vakit=${encodeURIComponent(route.vakit)}&tur=${encodeURIComponent(route.tur)}`;
        }
        return TAB_PATH;
    }

    function parentRoute(route) {
        // Ana ekrandaki konum adından açılan seçim ana ekrana döner. Bunun dışında uygulamada Ayarlar sayfasından,
        // web sitesinde ana ekrandaki Ayarlar panelinden açılır.
        if (route?.from) return { view: route.from };
        if (route?.item) return { view: 'tool', tool: route.tool };
        const fromSettings = route?.view === 'health' || (route?.view === 'location' && ns.settings.isAvailable());
        return { view: fromSettings ? 'settings' : 'home' };
    }

    let renderSequence = 0;

    // Kitaplık'a geçiş, kabuğun Tesbihat'a gezinmesi bitince başlar (shell-router.js `markPrimaryReady`);
    // bu arada kullanıcı başka yere gittiyse kitap açılmaz.
    function openBookAfterNavigation(vakit, sequence) {
        window.addEventListener('rotakip:primary-content-ready', () => {
            window.setTimeout(() => {
                if (sequence !== renderSequence || window.location.pathname.replace(/\/$/, '') !== TAB_PATH) return;
                ns.openTesbihatBook(vakit);
            }, 0);
        }, { once: true });
    }

    // Yalnızca yönetici panelindeki (admin.html) etkinlik kayıtlarında görünür.
    // Sekmenin kendi açılışını kabuk (shell-router.js) kaydeder; ana ekran burada kaydedilmez.
    // Çerez onayından bağımsızdır; hata sessizce yutulur, sekmenin çalışmasını etkilemez.
    async function logTesbihatView(route) {
        const payload = JSON.stringify({
            action: 'tesbihat_bölüm_görüntüleme',
            view: route.view === 'tool' ? route.tool : route.view,
            vakit: route.vakit || null,
            tur: route.tur || null,
            deviceInfo: {
                userAgent: navigator.userAgent,
                screenWidth: window.screen.width,
                screenHeight: window.screen.height
            }
        });
        for (const endpoint of ['/api/visit-event', '/api/log-visit']) {
            try {
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: payload,
                    keepalive: true
                });
                if (response.ok) return;
            } catch (error) {
                // Reklam engelleyici / ağ hatası: bir sonraki uç noktayı dene.
            }
        }
    }

    // Açık olmayan araçlar durdurulur (Kıble'nin yön algılayıcısı, İmsakiye'nin dakika sayacı, Camiler'in konumu).
    async function renderTool(route) {
        const page = document.querySelector('.tesbihat-tool-page');
        page.querySelectorAll(':scope > .tesbihat-tool-view').forEach(view => {
            view.hidden = view.dataset.view !== route.tool;
        });
        TOOLS.filter(tool => tool !== route.tool).forEach(tool => ns[tool]?.hide?.());
        if (route.view === 'tool') await ns[route.tool]?.show(route.item, { daily: route.daily });
    }

    function isNotificationTransition(route) {
        return (currentRoute.view === 'settings' && route.view === 'health')
            || (currentRoute.view === 'health' && route.view === 'settings');
    }

    async function render(route) {
        const sequence = ++renderSequence;
        if (route.view === 'reader' && route.fromUrl && await ns.tesbihatBookAvailable()) {
            if (sequence !== renderSequence) return;
            openBookAfterNavigation(route.vakit, sequence);
            route = { view: 'home' };
            window.history.replaceState(window.history.state, '', TAB_PATH);
        }
        if (route.resolved) window.history.replaceState(window.history.state, '', routeUrl(route));
        // Konum listesi hazır olana kadar önceki görünüm ekranda kalır; liste yüklenince
        // görünüm içeriğiyle birlikte giriş animasyonuyla açılır.
        if (route.view === 'location') {
            await ns.locationPicker.open();
            if (sequence !== renderSequence) return;
        }
        // Ayarlar yerel taraftan okunur (birkaç ms); sayfa dolu hâliyle açılsın diye görünüm sonra değişir.
        if (route.view === 'settings') {
            await ns.settings.render();
            if (sequence !== renderSequence) return;
        }
        if (route.view === 'health') {
            await ns.health.render();
            if (sequence !== renderSequence) return;
        }
        const switchingNotifications = isNotificationTransition(route);
        if (route.view === 'health') settingsScroll = switchingNotifications ? window.scrollY : 0;
        const previousRoute = currentRoute;
        currentRoute = route;
        document.querySelectorAll('.tesbihat-page > .tesbihat-view').forEach(view => {
            view.hidden = view.dataset.view !== route.view;
            view.classList.toggle('is-notification-transition', switchingNotifications && !view.hidden);
        });
        if (switchingNotifications) {
            window.scrollTo({ top: route.view === 'settings' ? settingsScroll : 0, left: 0, behavior: 'instant' });
        }
        if (route.view !== 'reader') ns.reader.leave();
        await renderTool(route);
        if (sequence !== renderSequence) return;
        if (route.view === 'home') {
            ns.home.render();
            ns.daily.render();
        } else if (route.view === 'reader') await ns.reader.showReader(route.vakit, route.tur);
        // Aşr-ı Şerifler'de liste ile aşır arasında gezinmek aracı yeniden açmak sayılmaz.
        const sameTool = route.view === 'tool' && previousRoute.tool === route.tool && previousRoute.item !== route.item;
        if (sequence === renderSequence && route.view !== 'home' && !sameTool) logTesbihatView(route);
    }

    ns.navigate = function navigate(route, options = {}) {
        if (options.replace) {
            const keepsMarker = Boolean(window.history.state?.[HISTORY_MARKER]);
            window.history.replaceState({ [HISTORY_MARKER]: keepsMarker }, '', routeUrl(route));
        } else {
            window.history.pushState({ [HISTORY_MARKER]: true }, '', routeUrl(route));
        }
        if (!isNotificationTransition(route)) window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        return render(route);
    };

    ns.back = function back() {
        // Sekme içinde açılan görünümlerde tarayıcı geçmişi kullanılır; doğrudan açılan
        // bağlantılarda ise geçmişten çıkmamak için bir üst görünüme geçilir.
        if (window.history.state?.[HISTORY_MARKER]) {
            // Android WebView'da history.back() bazen popstate üretmeyip görünümü olduğu yerde
            // bırakabiliyor (konum seçildikten sonra ana ekrana dönülmüyordu). Kısa süre içinde
            // görünüm hâlâ değişmediyse üst görünüme doğrudan geçilir.
            const leavingRoute = currentRoute;
            const leavingSequence = renderSequence;
            window.history.back();
            window.setTimeout(() => {
                // Grup sayfasından açılan araçta geri, sekmeden çıkar; o zaman yapılacak bir şey yoktur.
                if (window.location.pathname.replace(/\/$/, '') !== TAB_PATH) return;
                if (renderSequence === leavingSequence && currentRoute === leavingRoute && leavingRoute.view !== 'home') {
                    ns.navigate(parentRoute(leavingRoute), { replace: true });
                }
            }, 400);
            return;
        }
        ns.navigate(parentRoute(currentRoute), { replace: true });
    };

    async function initialize() {
        ns.home.init();
        ns.daily.init();
        ns.locationPicker.init();
        ns.reader.init();
        TOOLS.forEach(tool => ns[tool]?.init());
        document.querySelector('.tesbihat-page').addEventListener('click', event => {
            if (event.target.closest('[data-back]')) {
                ns.back();
                return;
            }
            // Ctrl/Cmd/Shift ile tıklanan araç bağlantısı yeni sekmede ya da pencerede açılır.
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            if (event.target.closest('a[data-tesbihat-current]')) {
                event.preventDefault();
                openCurrentTesbihat();
                return;
            }
            const tool = event.target.closest('a[data-tesbihat-tool]');
            if (tool) {
                event.preventDefault();
                ns.navigate({ view: 'tool', tool: tool.dataset.tesbihatTool });
            }
        });
        await ns.schedule.init();
        // Namaz vakitleri geldikten sonra tüm tesbihatlar tek istekle (ya da yalnız sürüm
        // kontrolüyle) arkada hazırlanır; okuma ekranı açılınca beklemek gerekmez.
        ns.store.sync();
        await render(readRoute());
        ns.schedule.start();
    }

    window.RoTaKipTesbihatTab = {
        prepareBeforeReveal: true,
        get keepVisibleInTab() {
            return isNotificationTransition(readRoute());
        },
        get deferScrollReset() {
            return this.keepVisibleInTab;
        },
        init() {
            if (!initPromise) {
                initPromise = initialize().catch(error => {
                    initPromise = null;
                    throw error;
                });
            }
            return initPromise;
        },
        async resume() {
            ns.store.sync();
            ns.schedule.start();
            await render(readRoute());
        },
        destroy() {
            ns.reader.leave();
            TOOLS.forEach(tool => ns[tool]?.hide?.());
            ns.schedule.stop();
        }
    };
})();
