(function () {
    const ns = window.RoTaKipTefekkur;
    const TAB_PATH = '/tefekkur';
    const HISTORY_MARKER = 'rotakipTefekkur';
    let initPromise = null;
    let currentRoute = { view: 'home' };
    let renderSequence = 0;
    let page = null;

    const MODE_STORAGE_PREFIX = 'rotakip:tefekkur-mode:';

    // Metin / Resim seçimi: URL'de varsa o, yoksa en son seçilen, yoksa bölümün varsayılanı.
    function preferredMode(key, section) {
        const stored = ns.readStorage(MODE_STORAGE_PREFIX + key);
        return ns.findMode(section, stored) ? stored : section.defaultMode;
    }

    // Tefekkür ana ekran aracının (Android, TefekkurWidgetRenderer) gösterdiği metnin kart kimliği (Mongo _id).
    const CARD_ID_PATTERN = /^[a-f0-9]{24}$/i;

    // URL biçimi: /tefekkur, /tefekkur?bolum=esma, /tefekkur?bolum=risale&mod=metin|resim, /tefekkur?bolum=kuran&mod=sure|cuz,
    // /tefekkur?bolum=kuran&mod=canli, /tefekkur?bolum=risale-dinle&mod=canli (canlı yayınlar)
    // /tefekkur?bolum=risale-dinle (kitap listesi), /tefekkur?bolum=risale-dinle&mod=<kitap>
    // /tefekkur?bolum=belgesel (grup listesi), /tefekkur?bolum=belgesel&mod=<grup>
    // /tefekkur?bolum=iman-sartlari (altı şarttan seçim), /tefekkur?bolum=iman-sartlari&mod=<şart>
    // /tefekkur?bolum=kainat-kitabi (Otuz Üç Pencere), &mod=0…33|ihtar (metin; 0 giriştir), &mod=dersler (ders videoları)
    // /tefekkur?bolum=mekke-medine&mod=mekke|medine
    // /tefekkur?bolum=40lar&mod=40-hadis|40-hadise|40-oncu (açık sekme)
    // /tefekkur?bolum=asr-i-saadet&mod=canli|bolumler (açık sekme)
    // /tefekkur?bolum=siyer&mod=siyer|dort-halife (açık sekme)
    // /tefekkur?bolum=anlik-tefekkur (Anlık Tefekkür: günün videosu ve ayeti), &mod=<key> (paylaşılan ya da Hediyelerim'den açılan tefekkür)
    // /tefekkur?bolum=nur-penceresi (kategoriler; `&mod=`, `&ara=` için bkz. tefekkur-nur-progress.js)
    // `&kart=<id>` (ana ekran aracına dokununca): okuyucu kaldığı yerden değil o karttan açılır. Kart anahtarı okuyucuya
    // bir kez verilir (Tesbihat › Günün Ayeti ile aynı yol, slider focusNext) ve adresten silinir.
    function readRoute() {
        if (window.location.pathname.replace(/\/$/, '') !== TAB_PATH) return { view: 'home' };
        const params = new URLSearchParams(window.location.search);
        const bolum = params.get('bolum');
        if (!ns.findSection(bolum)) return { view: 'home' };
        const route = routeForSection(bolum, params.get('mod'), params.get('ara'));
        const card = params.get('kart');
        if (card !== null) {
            const source = route.view === 'slider' ? sliderSource(route).source : null;
            if (source?.type === 'text' && CARD_ID_PATTERN.test(card)) ns.slider.focusNext(`text:${source.category}:${card}`);
            window.history.replaceState(window.history.state, '', routeUrl(route));
        }
        return route;
    }

    function routeUrl(route) {
        if (!route.bolum) return TAB_PATH;
        const params = new URLSearchParams({ bolum: route.bolum });
        if (route.mod) params.set('mod', route.mod);
        if (route.ara) params.set('ara', route.ara);
        return `${TAB_PATH}?${params.toString()}`;
    }

    function parentRoute() {
        // Risale-i Nur kitabından bir üst görünüm kitap listesi, belgesel grubundan grup listesi, iman şartından seçim sayfasıdır.
        // 40'lar'ın, Siyer'in ve Asr-ı Saadet'in serileri ile Kur'an-ı Kerim'in yayını aynı sayfanın sekmeleridir, üstü ana listedir.
        if (currentRoute.view === 'seri' && currentRoute.mod && !['seriler', 'kuran'].includes(ns.findSection(currentRoute.bolum).kind)) return routeForSection(currentRoute.bolum);
        if (currentRoute.view === 'pencere') return routeForSection(currentRoute.bolum);
        // Nur Penceresi'nde video listesinden bir üst görünüm kategorilerdir.
        if (currentRoute.view === 'nur-liste') return ns.nurProgress.parentOf(currentRoute);
        return { view: 'home' };
    }

    function routeForSection(key, requestedMode, query) {
        const section = ns.findSection(key);
        if (!section) return { view: 'home' };
        if (requestedMode === ns.seriProgress.LIVE_MODE && ns.seriProgress.liveSeriesOf(key)) return { view: 'seri', bolum: key, mod: requestedMode };
        if (section.kind === 'radio') return { view: 'radio', bolum: key };
        if (section.kind === 'ilahi') return { view: 'ilahi', bolum: key };
        if (section.kind === 'seri') return { view: 'seri', bolum: key };
        if (section.kind === 'seriler') {
            return { view: 'seri', bolum: key, mod: ns.seriProgress.isMember(key, requestedMode) ? requestedMode : ns.seri.latestMember(key) };
        }
        if (section.kind === 'canli') return { view: 'canli', bolum: key, mod: ns.canli.placeOf(requestedMode) };
        if (section.kind === 'anlik') return { view: 'anlik', bolum: key, ...(ns.anlik.isKey(requestedMode) && { mod: requestedMode }) };
        if (section.kind === 'nur') return ns.nurProgress.routeFor(requestedMode, query);
        if (section.kind === 'risale') {
            return ns.seriProgress.isBook(requestedMode) ? { view: 'seri', bolum: key, mod: requestedMode } : { view: 'risale', bolum: key };
        }
        if (section.kind === 'belgesel' || section.kind === 'iman') {
            return ns.seriProgress.isMember(key, requestedMode) ? { view: 'seri', bolum: key, mod: requestedMode } : { view: section.kind, bolum: key };
        }
        if (section.kind === 'pencereler') {
            if (ns.seriProgress.isMember(key, requestedMode)) return { view: 'seri', bolum: key, mod: requestedMode };
            return ns.pencere.isChapter(requestedMode) ? { view: 'pencere', bolum: key, mod: requestedMode } : { view: 'pencereler', bolum: key };
        }
        // Kur'an-ı Kerim: `mod` gösterilen türdür (sure | cuz); yoksa en son bakılan sekme, hiç bakılmadıysa canlı yayın açılır. Okuyucu adreste yoktur.
        if (section.kind === 'kuran') {
            const tab = ns.kuranProgress.isKind(requestedMode) ? requestedMode : ns.kuran.preferredTab();
            return { view: tab === ns.seriProgress.LIVE_MODE ? 'seri' : 'kuran', bolum: key, mod: tab };
        }
        // Kaydedilenler okuyucuda açılır; `mod` kaydı süzülen bölümdür (yoksa Tümü).
        if (section.kind === 'saved') {
            const filter = ns.favorites.normalizeFilter(requestedMode);
            return filter === 'all' ? { view: 'slider', bolum: key } : { view: 'slider', bolum: key, mod: filter };
        }
        if (!section.modes) return { view: 'slider', bolum: key };
        const mod = ns.findMode(section, requestedMode) ? requestedMode : preferredMode(key, section);
        return { view: 'slider', bolum: key, mod };
    }

    function sliderSource(route) {
        const section = ns.findSection(route.bolum);
        if (section.kind === 'saved') {
            const filter = ns.favorites.normalizeFilter(route.mod);
            return {
                section: '',
                label: section.label,
                title: section.label,
                source: { type: 'saved', category: filter },
                chip: 'random',
                filter,
                reload: true,
                emptyIcon: 'fa-regular fa-star',
                emptyMessage: filter === 'all'
                    ? 'Henüz kaydettiğiniz bir tefekkür yok. Beğendiğiniz içerikleri kartlardaki yıldıza dokunarak buraya ekleyebilirsiniz.'
                    : `${ns.favorites.filterInfo(filter).label} bölümünden kaydettiğiniz bir tefekkür yok.`
            };
        }
        const mode = ns.findMode(section, route.mod);
        if (mode) {
            return {
                section: route.bolum,
                label: section.label,
                title: section.label,
                source: mode.source,
                emptyMessage: mode.emptyMessage,
                activeMode: route.mod,
                modes: Object.entries(section.modes).map(([key, entry]) => ({ key, label: entry.label, icon: entry.icon }))
            };
        }
        return {
            section: route.bolum,
            label: section.label,
            title: section.label,
            source: section.source,
            chip: section.chip,
            emptyMessage: section.emptyMessage
        };
    }

    // Ana listeden bir bölüm açıldığında yalnızca yönetici panelindeki (admin.html) etkinlik
    // kayıtlarına yazılır; sekmenin kendi açılışı kabuk tarafından ayrıca kaydedilir. Ana liste
    // ve arka plan hazırlığı (route = home) kaydedilmez. Hata sessizce yutulur.
    async function logTefekkurView(route) {
        const payload = JSON.stringify({
            action: 'tefekkur_bölüm_görüntüleme',
            view: route.view,
            section: route.bolum,
            mode: route.mod || null,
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
            } catch (_error) {
                // Reklam engelleyici / ağ hatası: bir sonraki uç noktayı dene.
            }
        }
    }

    function replayEnterAnimation(view) {
        if (ns.prefersReducedMotion()) return;
        view.classList.remove('is-entering');
        void view.offsetWidth;
        view.classList.add('is-entering');
    }

    async function render(route) {
        const sequence = ++renderSequence;
        const { view: previousView, bolum: previousSection } = currentRoute;
        currentRoute = route;
        page.dataset.section = route.bolum || '';
        let shownView = null;
        page.querySelectorAll(':scope > .tefekkur-view').forEach(view => {
            const visible = view.dataset.view === route.view;
            view.hidden = !visible;
            if (visible) {
                view.dataset.section = route.bolum || '';
                shownView = view;
            }
        });
        if (shownView && previousView !== route.view) replayEnterAnimation(shownView);
        if (route.view !== 'radio') ns.radio.hide();
        // İlahi sayfasından ayrılınca çalan ilahi köşede mini oynatıcıya dönüşür.
        if (route.view !== 'ilahi') ns.ilahi.hide();
        if (route.view !== 'kuran') ns.kuran.hide();
        if (route.view !== 'seri') ns.seri.hide();
        if (route.view !== 'risale') ns.risale.hide();
        if (route.view !== 'belgesel') ns.belgesel.hide();
        if (route.view !== 'iman') ns.iman.hide();
        if (route.view !== 'pencereler' && route.view !== 'pencere') ns.pencere.hide();
        if (route.view !== 'canli') ns.canli.hide();
        if (route.view !== 'anlik') ns.anlik.hide();
        if (route.view !== 'nur') ns.nur.hide();
        if (route.view !== 'nur-liste') ns.nurListe.hide();
        // İçerik yüklenmesini beklemeden kaydedilir; yavaş bağlantıda ya da hatada da bölümün açıldığı görünür.
        // Nur Penceresi'nin sekmeleri ve listeleri arasında gezinmek yeni kayıt açmaz.
        const sameNur = route.bolum === ns.nurProgress.SECTION && previousSection === route.bolum;
        // Seri sayfasından bölümün kendi listesine (kitaplar, belgeseller, iman şartları) dönüş de kaydedilmez.
        const backToList = previousView === 'seri' && route.view !== 'seri' && previousSection === route.bolum;
        // Kâinat Kitabı'nda pencereden pencereye geçmek de yeni kayıt açmaz; dersler açılır.
        const sameWindows = ['pencereler', 'pencere'].includes(route.view) ? previousSection === route.bolum : false;
        if (route.view !== 'home' && !sameNur && !backToList && !sameWindows) logTefekkurView(route);

        if (route.view === 'home') {
            ns.radio.render();
        } else if (route.view === 'slider') {
            await ns.slider.show(sliderSource(route));
        } else if (route.view === 'radio') {
            await ns.radio.show(route.bolum);
        } else if (route.view === 'ilahi') {
            await ns.ilahi.show();
        } else if (route.view === 'kuran') {
            await ns.kuran.show(route.mod);
        } else if (route.view === 'seri') {
            if (route.bolum === 'kuran') ns.kuran.rememberTab(route.mod);
            await ns.seri.show(ns.seriProgress.seriesOfRoute(route));
        } else if (route.view === 'risale') {
            ns.risale.show();
        } else if (route.view === 'belgesel') {
            ns.belgesel.show();
        } else if (route.view === 'iman') {
            ns.iman.show();
        } else if (route.view === 'pencereler') {
            // Beklenmez: metin inene kadar yer tutucular görünür.
            ns.pencere.showList();
        } else if (route.view === 'pencere') {
            ns.pencere.showChapter(route.mod);
        } else if (route.view === 'canli') {
            await ns.canli.show(route.mod);
        } else if (route.view === 'anlik') {
            await ns.anlik.show(route.mod);
        } else if (route.view === 'nur') {
            await ns.nur.show(route.mod);
        } else if (route.view === 'nur-liste') {
            await ns.nurListe.show(route);
        }
        return sequence === renderSequence;
    }

    ns.navigate = function navigate(route, options = {}) {
        if (options.replace) {
            const keepsMarker = Boolean(window.history.state?.[HISTORY_MARKER]);
            window.history.replaceState({ [HISTORY_MARKER]: keepsMarker }, '', routeUrl(route));
        } else {
            window.history.pushState({ [HISTORY_MARKER]: true }, '', routeUrl(route));
        }
        if (!options.keepScroll) window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        return render(route);
    };

    ns.back = function back() {
        // Sekme içinde açılan görünümlerde tarayıcı geçmişi kullanılır; doğrudan açılan
        // bağlantılarda ise geçmişten çıkmamak için bir üst görünüme geçilir.
        if (window.history.state?.[HISTORY_MARKER]) {
            window.history.back();
            return;
        }
        ns.navigate(parentRoute(), { replace: true });
    };

    function bindEvents() {
        page.addEventListener('click', event => {
            if (event.target.closest('[data-back]')) {
                ns.back();
                return;
            }
            if (event.target.closest('[data-anlik-tefekkur]')) {
                ns.anlik.open();
                return;
            }
            const row = event.target.closest('.tefekkur-section-row');
            if (row) {
                // Ana listede yeri hazır olan ama içeriği henüz eklenmemiş bölümler: ns.SECTIONS'a
                // eklendiklerinde kendiliğinden açılır.
                const sectionKey = row.dataset.section;
                if (!ns.findSection(sectionKey)) {
                    ns.toast('Bu bölüm yakında eklenecek.', 'info');
                    return;
                }
                ns.navigate(routeForSection(sectionKey));
                return;
            }
            // Kaydedilenlerde tür düğmesi: seçim penceresi açılır, seçilen tür geçmişe yeni kayıt eklemez.
            const savedFilter = event.target.closest('[data-saved-filter]');
            if (savedFilter && currentRoute.view === 'slider') {
                ns.favorites.openFilterSheet(currentRoute.mod, filter => {
                    ns.navigate(routeForSection(currentRoute.bolum, filter), { replace: true });
                });
                return;
            }
            // Metin / Resim anahtarı geçmişe yeni kayıt eklemez; geri tuşu yine ana listeye döner.
            const mode = event.target.closest('.tefekkur-slider-mode');
            if (mode && currentRoute.view === 'slider') {
                if (mode.dataset.mode === currentRoute.mod) return;
                ns.writeStorage(MODE_STORAGE_PREFIX + currentRoute.bolum, mode.dataset.mode);
                ns.navigate({ view: 'slider', bolum: currentRoute.bolum, mod: mode.dataset.mode }, { replace: true });
                return;
            }
            if (event.target.closest('[data-open-radio]')) {
                const key = ns.radio.activeKey();
                if (key) ns.navigate({ view: 'radio', bolum: key });
            }
        });
    }

    function connectionAllowsPreparation() {
        const connection = navigator.connection;
        if (!connection) return true;
        return !connection.saveData && !['slow-2g', '2g'].includes(connection.effectiveType);
    }

    // Okuyucu bölümlerinin tüm listeleri (ayet, hadis, dua, Risale-i Nur metin/görsel, Esmaül Hüsna)
    // ve radyo adresleri sekme açıldıktan sonra tek tek, boşta kalınca indirilir. Böylece bir
    // bölüme girildiğinde yükleme beklenmez. Hatalar yutulur; bölüm açılınca yeniden denenir.
    async function prepareContent() {
        if (!connectionAllowsPreparation()) return;
        const sources = [];
        Object.values(ns.SECTIONS).forEach(section => {
            if (section.kind !== 'slides') return;
            if (section.modes) Object.values(section.modes).forEach(mode => sources.push(mode.source));
            else sources.push(section.source);
        });
        // Serilerin listesi sekmeyle birlikte istenmiştir; burada yalnız ilk küçük resimleri inmeye başlar, sıra beklemez.
        await ns.seri.preload();
        await ns.anlik.preload();
        for (const source of sources) await ns.slider.prefetch(source);
        await ns.radio.preload();
        await ns.ilahi.preload();
        await ns.kuran.preload();
        await ns.seri.loadBooks().catch(() => null);
        await ns.seri.loadGroups().catch(() => null);
        await ns.seri.loadTenets().catch(() => null);
        await ns.seri.loadForties().catch(() => null);
        await ns.seri.loadSaadet().catch(() => null);
        await ns.seri.loadHadithLessons().catch(() => null);
        await ns.seri.loadWindows().catch(() => null);
        await ns.canli.preload();
        await ns.nur.preload();
    }

    function schedulePreparation() {
        const run = () => prepareContent().catch(error => console.warn('Tefekkür içeriği hazırlanamadı:', error));
        if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 2000 });
        else window.setTimeout(run, 600);
    }

    async function initialize() {
        page = document.querySelector('.tefekkur-page');
        ns.revealImages(page);
        ns.slider.init();
        ns.radio.init();
        ns.ilahi.init();
        ns.kuran.init();
        ns.seri.init();
        ns.risale.init();
        ns.belgesel.init();
        ns.iman.init();
        ns.pencere.init();
        ns.canli.init();
        ns.anlik.init();
        ns.nurListe.init();
        ns.nur.init();
        ns.favorites.init();
        bindEvents();
        await render(readRoute());
        schedulePreparation();
    }

    window.RoTaKipTefekkurTab = {
        prepareBeforeReveal: true,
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
            await render(readRoute());
        },
        // Radyo bilerek durdurulmaz: kullanıcı başka sekmeye geçse de yayın sürer. Çalan ilahi, Kur'an ya da seri
        // köşede mini oynatıcı olarak sürer; yalnız hedef Videolar sekmesiyse yok edilir.
        destroy() {
            ns.ilahi.leaveTab();
            ns.kuran.leaveTab();
            ns.seri.leaveTab();
            ns.nurListe.leaveTab();
            ns.canli.leaveTab();
            ns.anlik.hide();
            ns.risale.hide();
        }
    };
})();
