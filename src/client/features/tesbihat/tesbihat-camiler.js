// Tesbihat › Araçlar › Camiler (`/tesbihat?arac=camiler`).
// Akış: konum izni (izin verilmemişse tanıtım kartı) → hızlı (ağ) konumu → il (`/api/prayer-locations/resolve`, ~1 km'ye
// yuvarlanmış koordinat) → ilin camileri (`/api/mosques?il=<plaka>`, veritabanındaki OpenStreetMap listesi; koordinat
// gönderilmez) → harita + en yakından başlayan liste. Hassas (GPS) konum arkada gelince mesafeler sessizce güncellenir.
// Konum kaydedilmez; mesafeler cihazda hesaplanır. Harita anahtarsız Google Haritalar gömmesidir (konum çevresinde
// "cami" araması); listedeki "Yol tarifi" Google Haritalar'ı açar.
(function () {
    const ns = window.RoTaKipTesbihat;

    const RESOLVE_URL = '/api/prayer-locations/resolve';
    const MOSQUES_URL = '/api/mosques';
    const POSITION_REUSE_MS = 10 * 60 * 1000;
    const PAGE_SIZE = 30;
    const MAP_ZOOM = 14;
    // Harita çerçevesi "load" bildirmezse yükleme örtüsü en geç bu sürede kalkar.
    const MAP_REVEAL_TIMEOUT_MS = 8000;
    // Hassas konum hızlı konumdan bu kadar uzaksa (ya da çok daha isabetliyse) liste yeniden sıralanır.
    const REFINE_MIN_SHIFT_M = 30;
    // İlin listesi sunucuda ilk kez hazırlanırken (202 pending) en çok bu kadar beklenir.
    const PREPARE_TIMEOUT_MS = 3 * 60 * 1000;

    const meterFormatter = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
    const kilometerFormatter = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const countFormatter = new Intl.NumberFormat('tr-TR');

    const state = {
        elements: null,
        visible: false,
        session: 0,
        position: null,
        location: null,
        province: null,
        mosques: [],
        provinceCache: new Map(),
        query: '',
        visibleCount: PAGE_SIZE
    };

    function queryElements() {
        const byId = id => document.getElementById(id);
        return {
            view: document.querySelector('.tesbihat-tool-view[data-view="camiler"]'),
            subtitle: byId('tesbihatCamilerSubtitle'),
            refresh: byId('tesbihatCamilerRefresh'),
            intro: byId('tesbihatCamilerIntro'),
            start: byId('tesbihatCamilerStart'),
            status: byId('tesbihatCamilerStatus'),
            statusIcon: document.querySelector('#tesbihatCamilerStatus .tesbihat-camiler-status-icon i'),
            statusTitle: byId('tesbihatCamilerStatusTitle'),
            statusText: byId('tesbihatCamilerStatusText'),
            retry: byId('tesbihatCamilerRetry'),
            live: byId('tesbihatCamilerLive'),
            map: byId('tesbihatCamilerMap'),
            search: byId('tesbihatCamilerSearch'),
            count: byId('tesbihatCamilerCount'),
            list: byId('tesbihatCamilerList'),
            more: byId('tesbihatCamilerMore'),
            empty: byId('tesbihatCamilerEmpty')
        };
    }

    // ---- Yardımcılar ---------------------------------------------------------------------------

    function escapeText(value) {
        return window.escapeHtml(String(value ?? ''));
    }

    // Aramada büyük/küçük harf ve Türkçe işaretler yok sayılır ("Camii" = "camii", "Çarşı" = "carsi").
    function fold(value) {
        return String(value || '')
            .toLocaleLowerCase('tr-TR')
            .replace(/ı/g, 'i')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();
    }

    function distanceMeters(from, to) {
        const radians = degree => degree * Math.PI / 180;
        const dLat = radians(to.lat - from.lat);
        const dLng = radians(to.lng - from.lng);
        const a = Math.sin(dLat / 2) ** 2
            + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(dLng / 2) ** 2;
        return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
    }

    function formatDistance(meters) {
        if (!Number.isFinite(meters)) return '';
        if (meters < 1000) return `${meterFormatter.format(Math.max(10, Math.round(meters / 10) * 10))} m`;
        if (meters < 10000) return `${kilometerFormatter.format(meters / 1000)} km`;
        return `${meterFormatter.format(meters / 1000)} km`;
    }

    function mosqueName(mosque) {
        return mosque.name || 'İsimsiz Cami';
    }

    function mosqueMeta(mosque) {
        return [formatDistance(mosque.distance), mosque.place].filter(Boolean).join(' · ');
    }

    // Google Haritalar yol tarifi (Maps URLs): uygulamada telefonun Google Haritalar uygulaması açılır. Başlangıç
    // yazılmaz; Haritalar cihazın o anki konumunu kendisi kullanır.
    function directionsUrl(mosque) {
        return `https://www.google.com/maps/dir/?api=1&destination=${mosque.lat},${mosque.lng}`;
    }

    function userPoint() {
        return { lat: state.position.latitude, lng: state.position.longitude };
    }

    // ---- Paneller ------------------------------------------------------------------------------

    function showPanel(name) {
        const { intro, status, live, refresh } = state.elements;
        intro.hidden = name !== 'intro';
        status.hidden = name !== 'status';
        live.hidden = name !== 'live';
        refresh.hidden = name === 'intro' || (name === 'status' && state.elements.status.dataset.tone === 'busy');
    }

    function showStatus({ tone = 'busy', icon = 'fa-solid fa-location-crosshairs', title, text = '', retry = false }) {
        const { status, statusIcon, statusTitle, statusText, retry: retryButton } = state.elements;
        status.dataset.tone = tone;
        statusIcon.className = icon;
        statusTitle.textContent = title;
        statusText.textContent = text;
        retryButton.hidden = !retry;
        showPanel('status');
    }

    function setSubtitle(text) {
        state.elements.subtitle.textContent = text || 'Yakınınızdaki camileri bulun';
    }

    function renderSubtitle() {
        if (!state.location) {
            setSubtitle('');
            return;
        }
        const { il, ilce } = state.location;
        const place = ilce && ilce !== il ? `${ilce}, ${il}` : il;
        const approximate = Number.isFinite(state.position?.accuracy) && state.position.accuracy > 1000 ? ' · yaklaşık konum' : '';
        setSubtitle(`${place}${approximate}`);
    }

    // ---- Konum ---------------------------------------------------------------------------------

    function getPosition(options) {
        return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));
    }

    function toPosition(result) {
        return {
            latitude: result.coords.latitude,
            longitude: result.coords.longitude,
            accuracy: result.coords.accuracy,
            at: Date.now()
        };
    }

    // Önce ağ konumu (Wi-Fi/baz istasyonu; yakın zamanda bulunmuşsa hemen gelir): en yakın camiyi bulmaya yeter ve
    // GPS'in kapalı alanda saniyelerce beklemesini önler. Ağ konumu yoksa (yalnız GPS'li cihaz) GPS beklenir.
    async function readQuickPosition() {
        try {
            return await getPosition({ enableHighAccuracy: false, timeout: 6000, maximumAge: 10 * 60 * 1000 });
        } catch (error) {
            if (error?.code !== 2 && error?.code !== 3) throw error;
            return getPosition({ enableHighAccuracy: true, timeout: 20000, maximumAge: 2 * 60 * 1000 });
        }
    }

    // Liste ekrandayken hassas konum arkada istenir; gelirse mesafeler ve harita güncellenir (hata sessizce yutulur).
    async function refinePosition(session) {
        if (Number.isFinite(state.position?.accuracy) && state.position.accuracy <= 100) return;
        let precise;
        try {
            precise = toPosition(await getPosition({ enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));
        } catch (_error) {
            return;
        }
        if (session !== state.session || !state.position) return;
        const shift = distanceMeters(userPoint(), { lat: precise.latitude, lng: precise.longitude });
        const sharper = precise.accuracy < state.position.accuracy / 2;
        if (shift < REFINE_MIN_SHIFT_M && !sharper) return;
        state.position = precise;
        sortMosques();
        showLive();
    }

    function locationErrorStatus(error) {
        if (error?.code === 1) {
            return {
                tone: 'error',
                icon: 'fa-solid fa-location-pin-lock',
                title: 'Konum izni gerekli',
                text: window.isNativeApp?.()
                    ? 'Yakındaki camiler konumunuza göre bulunur. Telefon ayarlarından RoTaKip uygulamasına konum izni verip tekrar deneyin.'
                    : 'Yakındaki camiler konumunuza göre bulunur. Tarayıcı ayarlarından bu siteye konum izni verip tekrar deneyin.',
                retry: true
            };
        }
        if (error?.code === 3) {
            return { tone: 'error', icon: 'fa-solid fa-hourglass-half', title: 'Konum zamanında alınamadı', text: 'Açık bir alana geçip ya da pencereye yaklaşıp tekrar deneyin.', retry: true };
        }
        return { tone: 'error', icon: 'fa-solid fa-location-crosshairs', title: 'Konum alınamadı', text: 'Telefonun konum (GPS) servisinin açık olduğundan emin olup tekrar deneyin.', retry: true };
    }

    // İzin daha önce verildiyse tanıtım atlanır. Permissions API olmayan ortamlarda (bazı WebView'lar) tanıtım gösterilir.
    async function permissionGranted() {
        try {
            const status = await navigator.permissions?.query({ name: 'geolocation' });
            return status?.state === 'granted';
        } catch (_error) {
            return false;
        }
    }

    async function resolveLocation(position) {
        const latitude = position.latitude.toFixed(2);
        const longitude = position.longitude.toFixed(2);
        const data = await ns.fetchJson(`${RESOLVE_URL}?latitude=${latitude}&longitude=${longitude}`);
        if (!data.location?.plaka) throw new Error('Konumunuza uygun il bulunamadı.');
        return data.location;
    }

    function wait(ms) {
        return new Promise(resolve => window.setTimeout(resolve, ms));
    }

    async function loadProvince(plate, session) {
        if (state.provinceCache.has(plate)) return state.provinceCache.get(plate);
        const startedAt = Date.now();
        let data = await ns.fetchJson(`${MOSQUES_URL}?il=${encodeURIComponent(plate)}`);
        // Liste sunucuda ilk kez hazırlanıyor: sorgu arkada sürer, kısa aralıklarla yeniden sorulur.
        while (data.pending) {
            if (session !== state.session) return null;
            if (Date.now() - startedAt > PREPARE_TIMEOUT_MS) throw new Error('Cami listesi şu an hazırlanamadı. Biraz sonra tekrar deneyin.');
            await wait(Math.min(Math.max(Number(data.retryAfterMs) || 4000, 2000), 10000));
            if (session !== state.session) return null;
            data = await ns.fetchJson(`${MOSQUES_URL}?il=${encodeURIComponent(plate)}`);
        }
        const entry = {
            province: data.province,
            mosques: Array.isArray(data.mosques) ? data.mosques.filter(item => Number.isFinite(item?.lat) && Number.isFinite(item?.lng)) : []
        };
        state.provinceCache.set(plate, entry);
        return entry;
    }

    async function locate(session, { force = false } = {}) {
        if (!force && state.position && state.province && Date.now() - state.position.at < POSITION_REUSE_MS) {
            showLive();
            return;
        }
        if (!navigator.geolocation || window.isSecureContext === false) {
            showStatus({
                tone: 'error',
                icon: 'fa-solid fa-location-crosshairs',
                title: 'Konum desteklenmiyor',
                text: window.isSecureContext === false
                    ? 'Konum özelliği yalnızca güvenli (https://) bağlantıda çalışır.'
                    : 'Bu tarayıcı konum özelliğini desteklemiyor; yakındaki camiler bulunamıyor.'
            });
            return;
        }
        // Konum, il ve liste adımlarının tümünde tek yükleme kartı durur: adımlar kısa sürdüğü için ayrı ayrı
        // gösterilen kartlar ekranda titreme gibi görünür.
        showStatus({ icon: 'fa-solid fa-mosque', title: 'Camiler yükleniyor', text: 'Konumunuza göre yakınınızdaki camiler getiriliyor.' });
        let position;
        try {
            // Android uygulamasında konum servisi kapalıysa önce açması istenir (shared/location-prompt.js).
            const serviceReady = await (window.RoTaKipDeviceLocation?.ensureServiceEnabled?.() ?? true);
            if (session !== state.session) return;
            if (!serviceReady) {
                showStatus({ tone: 'error', icon: 'fa-solid fa-location-crosshairs', title: 'Konum servisi kapalı', text: 'Telefonun konum servisini açıp tekrar deneyin.', retry: true });
                return;
            }
            const result = await readQuickPosition();
            if (session !== state.session) return;
            position = toPosition(result);
        } catch (error) {
            if (session !== state.session) return;
            console.warn('Yakındaki camiler için konum alınamadı:', error);
            showStatus(locationErrorStatus(error));
            return;
        }

        try {
            const location = await resolveLocation(position);
            if (session !== state.session) return;
            const entry = await loadProvince(location.plaka, session);
            if (session !== state.session || !entry) return;
            const provinceChanged = state.province?.plaka !== entry.province.plaka;
            state.position = position;
            state.location = location;
            state.province = entry.province;
            state.mosques = entry.mosques.map(mosque => ({ ...mosque, search: fold(`${mosqueName(mosque)} ${mosque.place}`) }));
            sortMosques();
            if (provinceChanged) {
                state.query = '';
                state.elements.search.value = '';
            }
            state.visibleCount = PAGE_SIZE;
            showLive();
            refinePosition(session);
        } catch (error) {
            if (session !== state.session) return;
            console.warn('Yakındaki camiler yüklenemedi:', error);
            showStatus({
                tone: 'error',
                icon: 'fa-solid fa-triangle-exclamation',
                title: 'Camiler yüklenemedi',
                text: error.message || 'Bağlantınızı kontrol edip tekrar deneyin.',
                retry: true
            });
        }
    }

    // ---- Canlı görünüm -------------------------------------------------------------------------

    function sortMosques() {
        const here = userPoint();
        state.mosques.forEach(mosque => { mosque.distance = distanceMeters(here, mosque); });
        state.mosques.sort((a, b) => a.distance - b.distance);
    }

    function showLive() {
        showPanel('live');
        renderSubtitle();
        renderList();
        renderMap();
    }

    function filteredMosques() {
        const query = fold(state.query);
        return query ? state.mosques.filter(mosque => mosque.search.includes(query)) : state.mosques;
    }

    function rowHtml(mosque) {
        const name = mosqueName(mosque);
        return `
            <li class="tesbihat-camiler-item" data-mosque-id="${escapeText(mosque.id)}">
                <div class="tesbihat-camiler-row">
                    <span class="tesbihat-camiler-row-icon" aria-hidden="true"><i class="fa-solid fa-mosque"></i></span>
                    <span class="tesbihat-camiler-row-text">
                        <strong>${escapeText(name)}</strong>
                        <small>${escapeText(mosqueMeta(mosque))}</small>
                    </span>
                </div>
                <a class="tesbihat-camiler-route" href="${escapeText(directionsUrl(mosque))}" target="_blank" rel="noopener noreferrer" aria-label="${escapeText(`${name}: yol tarifi`)}">
                    <i class="fa-solid fa-diamond-turn-right" aria-hidden="true"></i>
                    <span>Yol tarifi</span>
                </a>
            </li>`;
    }

    function renderList() {
        const { list, more, empty, count } = state.elements;
        const items = filteredMosques();
        const shown = items.slice(0, state.visibleCount);
        list.innerHTML = shown.map(rowHtml).join('');
        const remaining = items.length - shown.length;
        more.hidden = remaining <= 0;
        more.textContent = remaining > 0 ? `Daha fazla göster (${countFormatter.format(remaining)} cami daha)` : '';
        count.textContent = state.query
            ? `${countFormatter.format(items.length)} sonuç`
            : `${countFormatter.format(items.length)} cami`;
        empty.hidden = items.length > 0;
        if (!items.length) {
            empty.textContent = state.query
                ? `"${state.query}" ile eşleşen bir cami bulunamadı.`
                : `${state.province?.il || 'Bu il'} için henüz kayıtlı cami bilgisi yok.`;
        }
    }

    // ---- Harita --------------------------------------------------------------------------------

    // Anahtarsız gömme: kullanıcının çevresinde Google'ın kendi "cami" araması. İşaretçiye dokunmak Google
    // Haritalar kartını açar; listedeki "Yol tarifi" de Google Haritalar'a gider.
    function renderMap() {
        const { lat, lng } = userPoint();
        const src = `https://maps.google.com/maps?q=${encodeURIComponent('cami')}&ll=${lat.toFixed(5)},${lng.toFixed(5)}&z=${MAP_ZOOM}&hl=tr&output=embed`;
        const { map } = state.elements;
        const current = map.querySelector('iframe');
        if (current) {
            if (current.getAttribute('src') !== src) current.setAttribute('src', src);
            return;
        }
        const frame = document.createElement('iframe');
        frame.className = 'tesbihat-camiler-frame';
        frame.title = 'Yakındaki camiler (Google Haritalar)';
        frame.referrerPolicy = 'no-referrer-when-downgrade';
        frame.setAttribute('allowfullscreen', '');
        // Adres eklemeden önce verilir: boş çerçevenin kendi "load" olayı örtüyü erken kaldırmasın.
        frame.setAttribute('src', src);
        const reveal = () => map.parentElement.classList.add('is-loaded');
        frame.addEventListener('load', reveal, { once: true });
        window.setTimeout(reveal, MAP_REVEAL_TIMEOUT_MS);
        map.replaceChildren(frame);
    }

    // ---- Olaylar -------------------------------------------------------------------------------

    function bindEvents() {
        const { start, retry, refresh, search, more } = state.elements;
        start.addEventListener('click', () => locate(state.session, { force: true }));
        retry.addEventListener('click', () => locate(state.session, { force: true }));
        refresh.addEventListener('click', () => locate(state.session, { force: true }));
        search.addEventListener('input', () => {
            state.query = search.value.trim();
            state.visibleCount = PAGE_SIZE;
            renderList();
        });
        more.addEventListener('click', () => {
            state.visibleCount += PAGE_SIZE;
            renderList();
        });
    }

    ns.camiler = {
        init() {
            state.elements = queryElements();
            if (!state.elements.view) return;
            bindEvents();
        },
        async show() {
            if (!state.elements?.view) return;
            state.visible = true;
            const session = ++state.session;
            if (state.position && state.province) {
                locate(session);
                return;
            }
            setSubtitle('');
            const granted = await permissionGranted();
            if (session !== state.session) return;
            if (granted) locate(session);
            else showPanel('intro');
        },
        hide() {
            if (!state.visible) return;
            state.visible = false;
            state.session++;
        }
    };
})();
