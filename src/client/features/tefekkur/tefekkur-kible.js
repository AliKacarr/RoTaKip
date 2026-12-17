// Tefekkür › Araçlar › Kıble (`?bolum=kible`).
// Akış: tanıtım (ilk kez ya da izin gerekiyorsa) → konum alınır → canlı pusula. Konum yalnızca bu cihazda
// kullanılır; il/ilçe adı için yuvarlanmış koordinat (~1 km) Tesbihat'taki konum çözümleyicisine gider, saklanmaz.
// Yön: Android/Chrome `deviceorientationabsolute`, iOS `webkitCompassHeading`; ikisi de manyetik kuzeye göredir,
// WMM2025 manyetik sapması eklenerek gerçek kuzeye çevrilir (tefekkur-kible-math.js). Pusula yoksa (masaüstü)
// kadran kuzey yukarıda sabit kalır, kıble açısı ve güneşle doğrulama saati gösterilir.
(function () {
    const ns = window.RoTaKipTefekkur;
    const math = () => ns.kibleMath;

    const INTRO_SEEN_KEY = 'rotakip:tefekkur-kible-intro';
    const RESOLVE_URL = '/api/prayer-locations/resolve';
    // Aynı oturumda bu süreden yeni konum yeniden istenmez.
    const POSITION_REUSE_MS = 10 * 60 * 1000;
    const COMPASS_WAIT_MS = 2500;
    const ALIGNED_DEGREES = 3;
    const ALIGNED_RELEASE_DEGREES = 8;
    // Düz ↔ dik tutuş geçişi (ekran normalinin dikeyle açısı); arada eski kip korunur.
    const UPRIGHT_ENTER_TILT = 60;
    const FLAT_ENTER_TILT = 45;
    const FLAT_WARN_TILT = 18;
    const SMOOTHING_MS = 110;
    const TAPE_PX_PER_DEGREE = 4;
    const TAPE_START_DEGREE = -180;
    const TAPE_END_DEGREE = 540;
    const DIAL_SIZE = 320;
    const DIAL_CENTER = DIAL_SIZE / 2;
    const ARC_RADIUS = 147;
    // Kâbe işareti kadranın dış halkasında, dönülecek açıyı gösteren yayın ucunda durur.
    // Üçgenin ucu (y=22) ile Kâbe kutusunun (42px ≈ 46 birim) üstü arasında boşluk kalacak kadar içeri çekilir.
    const KAABA_DOCK_OFFSET = 34;
    const KAABA_DOCK_FULL_DEGREE = 5;
    const KAABA_DOCK_FADE_DEGREE = 16;
    const TAPE_LETTERS = Object.freeze({ 0: 'K', 45: 'KD', 90: 'D', 135: 'GD', 180: 'G', 225: 'GB', 270: 'B', 315: 'KB' });

    const timeFormatter = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
    const numberFormatter = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
    const decimalFormatter = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const coordinateFormatter = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const state = {
        elements: null,
        visible: false,
        session: 0,
        position: null,
        placeLabel: '',
        placeKey: '',
        qibla: null,
        declination: 0,
        motionGranted: false,
        sensor: null,
        compass: 'waiting',
        compassTimer: 0,
        reading: null,
        heading: null,
        smoothX: 0,
        smoothY: 0,
        lastFrame: 0,
        frame: 0,
        hold: 'flat',
        aligned: false,
        turnText: '',
        hintKey: '',
        sunTimer: 0,
        detailsHeading: null
    };

    function queryElements() {
        const view = document.querySelector('.tefekkur-view[data-view="kible"]');
        return {
            view,
            subtitle: document.getElementById('tefekkurKibleSubtitle'),
            refresh: document.getElementById('tefekkurKibleRefresh'),
            info: document.getElementById('tefekkurKibleInfo'),
            intro: document.getElementById('tefekkurKibleIntro'),
            start: document.getElementById('tefekkurKibleStart'),
            status: document.getElementById('tefekkurKibleStatus'),
            statusIcon: document.querySelector('#tefekkurKibleStatus .tefekkur-kible-status-icon i'),
            statusTitle: document.getElementById('tefekkurKibleStatusTitle'),
            statusText: document.getElementById('tefekkurKibleStatusText'),
            retry: document.getElementById('tefekkurKibleRetry'),
            live: document.getElementById('tefekkurKibleLive'),
            dial: document.getElementById('tefekkurKibleDial'),
            rose: null,
            arc: null,
            kaaba: document.getElementById('tefekkurKibleKaaba'),
            angle: document.getElementById('tefekkurKibleAngle'),
            angleLabel: document.getElementById('tefekkurKibleAngleLabel'),
            tapeAngle: document.getElementById('tefekkurKibleTapeAngle'),
            tapeWindow: view.querySelector('.tefekkur-kible-tape-window'),
            tapeStrip: document.getElementById('tefekkurKibleTapeStrip'),
            tapeKaaba: document.getElementById('tefekkurKibleTapeKaaba'),
            turn: document.getElementById('tefekkurKibleTurn'),
            hint: document.getElementById('tefekkurKibleHint'),
            summary: document.getElementById('tefekkurKibleSummary'),
            bearing: document.getElementById('tefekkurKibleBearing'),
            bearingName: document.getElementById('tefekkurKibleBearingName'),
            distance: document.getElementById('tefekkurKibleDistance'),
            sun: document.getElementById('tefekkurKibleSun')
        };
    }

    // ---- Kadran ve şerit (bir kez çizilir) -------------------------------------------------------

    function polar(radius, degrees) {
        const radians = degrees * Math.PI / 180;
        return { x: DIAL_CENTER + radius * Math.sin(radians), y: DIAL_CENTER - radius * Math.cos(radians) };
    }

    function buildDial() {
        const parts = [];
        for (let degree = 0; degree < 360; degree += 5) {
            const major = degree % 30 === 0;
            const inner = polar(major ? 118 : (degree % 15 === 0 ? 125 : 129), degree);
            const outer = polar(135, degree);
            parts.push(`<line class="${major ? 'is-major' : 'is-minor'}" x1="${inner.x.toFixed(1)}" y1="${inner.y.toFixed(1)}" x2="${outer.x.toFixed(1)}" y2="${outer.y.toFixed(1)}"/>`);
        }
        // Yön harfleri ve derece sayıları kadranla dönmez, yalnız yerleri değişir: hep dik okunurlar (renderDial).
        const labels = [];
        [['K', 0], ['D', 90], ['G', 180], ['B', 270]].forEach(([letter, degree]) => {
            labels.push(`<text class="tefekkur-kible-cardinal${letter === 'K' ? ' is-north' : ''}" data-degree="${degree}" data-radius="100">${letter}</text>`);
        });
        for (let degree = 30; degree < 360; degree += 30) {
            if (degree % 90 !== 0) labels.push(`<text class="tefekkur-kible-degree" data-degree="${degree}" data-radius="104">${degree}</text>`);
        }
        const svg = `
            <svg class="tefekkur-kible-svg" viewBox="0 0 ${DIAL_SIZE} ${DIAL_SIZE}" aria-hidden="true" focusable="false">
                <circle class="tefekkur-kible-bezel" cx="${DIAL_CENTER}" cy="${DIAL_CENTER}" r="155"/>
                <circle class="tefekkur-kible-face" cx="${DIAL_CENTER}" cy="${DIAL_CENTER}" r="139"/>
                <path class="tefekkur-kible-arc" d=""/>
                <g class="tefekkur-kible-rose">
                    ${parts.join('')}
                </g>
                <g class="tefekkur-kible-labels">${labels.join('')}</g>
                <line class="tefekkur-kible-needle" x1="${DIAL_CENTER}" y1="${DIAL_CENTER - 66}" x2="${DIAL_CENTER}" y2="${DIAL_CENTER - 112}"/>
                <path class="tefekkur-kible-pointer" d="M${DIAL_CENTER} 22 L${DIAL_CENTER - 10} 4 L${DIAL_CENTER + 10} 4 Z"/>
            </svg>
        `;
        state.elements.dial.insertAdjacentHTML('afterbegin', svg);
        state.elements.rose = state.elements.dial.querySelector('.tefekkur-kible-rose');
        state.elements.arc = state.elements.dial.querySelector('.tefekkur-kible-arc');
        state.elements.needle = state.elements.dial.querySelector('.tefekkur-kible-needle');
        state.elements.labels = Array.from(state.elements.dial.querySelectorAll('.tefekkur-kible-labels text')).map(node => ({
            node,
            degree: Number(node.dataset.degree),
            radius: Number(node.dataset.radius)
        }));
    }

    function buildTape() {
        const parts = [];
        for (let degree = TAPE_START_DEGREE; degree <= TAPE_END_DEGREE; degree += 5) {
            const normalized = math().normalizeDegrees(degree);
            const left = (degree - TAPE_START_DEGREE) * TAPE_PX_PER_DEGREE;
            const letter = TAPE_LETTERS[normalized];
            const major = normalized % 15 === 0;
            parts.push(`<span class="tefekkur-kible-tape-tick${major ? ' is-major' : ''}" style="left:${left}px"></span>`);
            if (letter) parts.push(`<span class="tefekkur-kible-tape-label is-letter" style="left:${left}px">${letter}</span>`);
            else if (major) parts.push(`<span class="tefekkur-kible-tape-label" style="left:${left}px">${normalized}</span>`);
        }
        state.elements.tapeStrip.style.width = `${(TAPE_END_DEGREE - TAPE_START_DEGREE) * TAPE_PX_PER_DEGREE}px`;
        state.elements.tapeStrip.innerHTML = parts.join('');
    }

    // ---- Paneller ------------------------------------------------------------------------------

    function showPanel(name) {
        const { intro, status, live, refresh } = state.elements;
        intro.hidden = name !== 'intro';
        status.hidden = name !== 'status';
        live.hidden = name !== 'live';
        refresh.hidden = name !== 'live';
    }

    function showStatus({ tone = 'busy', icon = 'fa-solid fa-location-crosshairs', title, text, retry = false }) {
        const { status, statusIcon, statusTitle, statusText, retry: retryButton } = state.elements;
        status.dataset.tone = tone;
        statusIcon.className = icon;
        statusTitle.textContent = title;
        statusText.textContent = text;
        retryButton.hidden = !retry;
        showPanel('status');
    }

    function setSubtitle(text) {
        state.elements.subtitle.textContent = text || 'Kâbe yönünü bulun';
    }

    // ---- Konum ---------------------------------------------------------------------------------

    function getPosition(options) {
        return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));
    }

    async function readPosition() {
        try {
            return await getPosition({ enableHighAccuracy: true, timeout: 15000, maximumAge: 2 * 60 * 1000 });
        } catch (error) {
            // GPS kapalı alanda zaman aşımına uğrayabilir: ağ konumu (daha kaba) denenir.
            if (error?.code !== 2 && error?.code !== 3) throw error;
            return getPosition({ enableHighAccuracy: false, timeout: 15000, maximumAge: 30 * 60 * 1000 });
        }
    }

    function locationErrorStatus(error) {
        if (error?.code === 1) {
            return {
                tone: 'error',
                icon: 'fa-solid fa-location-pin-lock',
                title: 'Konum izni gerekli',
                text: window.isNativeApp?.()
                    ? 'Kıble yönü bulunduğunuz yere göre hesaplanır. Telefon ayarlarından RoTaKip uygulamasına konum izni verip tekrar deneyin.'
                    : 'Kıble yönü bulunduğunuz yere göre hesaplanır. Tarayıcı ayarlarından bu siteye konum izni verip tekrar deneyin.',
                retry: true
            };
        }
        if (error?.code === 3) {
            return { tone: 'error', icon: 'fa-solid fa-hourglass-half', title: 'Konum zamanında alınamadı', text: 'Açık bir alana geçip ya da pencereye yaklaşıp tekrar deneyin.', retry: true };
        }
        return { tone: 'error', icon: 'fa-solid fa-location-crosshairs', title: 'Konum alınamadı', text: 'Telefonun konum (GPS) servisinin açık olduğundan emin olup tekrar deneyin.', retry: true };
    }

    function coordinateLabel(position) {
        const lat = `${coordinateFormatter.format(Math.abs(position.latitude))}° ${position.latitude >= 0 ? 'K' : 'G'}`;
        const lon = `${coordinateFormatter.format(Math.abs(position.longitude))}° ${position.longitude >= 0 ? 'D' : 'B'}`;
        return `${lat} · ${lon}`;
    }

    function formatPlace(location) {
        if (!location) return '';
        return location.ilce && location.ilce !== location.il ? `${location.ilce}, ${location.il}` : location.il;
    }

    // İl/ilçe adı yalnızca gösterim içindir; bulunamazsa (Türkiye dışı, ağ hatası) koordinat yazılır.
    async function resolvePlace(position, session) {
        const latitude = position.latitude.toFixed(2);
        const longitude = position.longitude.toFixed(2);
        const key = `${latitude},${longitude}`;
        if (state.placeKey === key && state.placeLabel) return;
        state.placeKey = key;
        state.placeLabel = coordinateLabel(position);
        try {
            const response = await fetch(`${RESOLVE_URL}?latitude=${latitude}&longitude=${longitude}`, { headers: { Accept: 'application/json' } });
            const data = await response.json().catch(() => ({}));
            if (response.ok && data.location) state.placeLabel = formatPlace(data.location);
        } catch (_error) {
            // Koordinat etiketi kalır.
        }
        if (session === state.session) renderLocationLine();
    }

    // Android uygulaması yalnız yaklaşık konum izni ister (AndroidManifest: ACCESS_COARSE_LOCATION); km düzeyindeki
    // hassasiyet "yaklaşık konum" diye yazılır. Kıble için yeterlidir (Hakkında › Kıble nasıl hesaplanır).
    function renderLocationLine() {
        if (!state.position) return;
        const { accuracy } = state.position;
        let suffix = '';
        if (Number.isFinite(accuracy)) {
            suffix = accuracy > 1000 ? ' · yaklaşık konum' : ` · ±${numberFormatter.format(Math.max(1, Math.round(accuracy)))} m`;
        }
        setSubtitle(`${state.placeLabel || coordinateLabel(state.position)}${suffix}`);
    }

    async function locate(session, { force = false } = {}) {
        if (!force && state.position && Date.now() - state.position.at < POSITION_REUSE_MS) {
            applyPosition(session);
            return;
        }
        if (!navigator.geolocation || window.isSecureContext === false) {
            showStatus({
                tone: 'error',
                icon: 'fa-solid fa-location-crosshairs',
                title: 'Konum desteklenmiyor',
                text: window.isSecureContext === false
                    ? 'Konum özelliği yalnızca güvenli (https://) bağlantıda çalışır.'
                    : 'Bu tarayıcı konum özelliğini desteklemiyor; kıble yönü hesaplanamıyor.'
            });
            return;
        }
        showStatus({ title: 'Konumunuz bulunuyor', text: 'Bulunduğunuz yer belirleniyor. Kapalı alanlarda bu biraz sürebilir.' });
        try {
            // Android uygulamasında konum servisi kapalıysa önce açması istenir (shared/location-prompt.js).
            const serviceReady = await (window.RoTaKipDeviceLocation?.ensureServiceEnabled?.() ?? true);
            if (session !== state.session) return;
            if (!serviceReady) {
                showStatus({ tone: 'error', icon: 'fa-solid fa-location-crosshairs', title: 'Konum servisi kapalı', text: 'Telefonun konum servisini açıp tekrar deneyin.', retry: true });
                return;
            }
            const position = await readPosition();
            if (session !== state.session) return;
            state.position = {
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                accuracy: position.coords.accuracy,
                at: Date.now()
            };
            applyPosition(session);
        } catch (error) {
            if (session !== state.session) return;
            console.warn('Kıble için konum alınamadı:', error);
            showStatus(locationErrorStatus(error));
        }
    }

    function applyPosition(session) {
        const { latitude, longitude } = state.position;
        state.qibla = math().qiblaBearing(latitude, longitude);
        state.declination = math().magneticDeclination(latitude, longitude);
        renderSummary();
        renderLocationLine();
        resolvePlace(state.position, session);
        showPanel('live');
        startCompass(session);
    }

    // ---- Özet kartı ve güneş anları -------------------------------------------------------------

    function dayStart(offsetDays = 0) {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
    }

    function sunEvents() {
        const { latitude, longitude } = state.position;
        return [0, 1].map(offset => ({
            offset,
            events: math().sunAlignments(dayStart(offset), latitude, longitude, state.qibla)
        }));
    }

    const SUN_EVENT_TEXT = Object.freeze({
        sun: { title: 'Güneş kıble yönünde', text: 'Bu saatte yüzünüzü güneşe döndüğünüzde kıbleye dönmüş olursunuz.', icon: 'fa-solid fa-sun' },
        shadow: { title: 'Gölge kıble yönünde', text: 'Bu saatte dik duran bir cismin gölgesi kıbleyi gösterir.', icon: 'fa-solid fa-person' }
    });

    function renderSun() {
        const now = Date.now();
        const days = sunEvents();
        const next = days.flatMap(day => day.events.map(event => ({ ...event, offset: day.offset }))).find(event => event.at.getTime() > now);
        const { sun } = state.elements;
        if (!next) {
            sun.innerHTML = '<i class="fa-solid fa-cloud-sun" aria-hidden="true"></i><span>Bu konumda bugün ve yarın güneşle doğrulama anı yok</span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';
            return;
        }
        const info = SUN_EVENT_TEXT[next.type];
        const when = next.offset === 0 ? 'bugün' : 'yarın';
        sun.innerHTML = `<i class="${info.icon}" aria-hidden="true"></i><span>${info.title}: <strong>${when} ${timeFormatter.format(next.at)}</strong></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>`;
    }

    function renderSummary() {
        const { bearing, bearingName, distance } = state.elements;
        const { latitude, longitude } = state.position;
        bearing.textContent = `${Math.round(state.qibla) % 360}°`;
        bearingName.textContent = math().compassPoint(state.qibla);
        distance.textContent = `${numberFormatter.format(math().kaabaDistanceKm(latitude, longitude))} km`;
        renderSun();
        // Sıradaki güneş anı geçince (ya da gün dönünce) özet dakikada bir yenilenir.
        window.clearInterval(state.sunTimer);
        state.sunTimer = window.setInterval(() => {
            if (state.visible && state.position) renderSun();
        }, 60000);
    }

    // ---- Pusula --------------------------------------------------------------------------------

    // iOS Safari ve güncel Chrome `DeviceOrientationEvent.requestPermission` sunar. Chrome'da izin dokunuş olmadan
    // da sessizce verilir; iOS ilk istekte dokunuş ister (dokunuşsuz çağrı reddedilir) ve o zaman kadranın altındaki
    // "Pusulayı aç" düğmesi çıkar.
    function needsMotionPermission() {
        return typeof window.DeviceOrientationEvent?.requestPermission === 'function';
    }

    function requestMotionPermission() {
        if (!needsMotionPermission()) return Promise.resolve(true);
        try {
            return window.DeviceOrientationEvent.requestPermission()
                .then(result => result === 'granted')
                .catch(() => false);
        } catch (_error) {
            return Promise.resolve(false);
        }
    }

    function screenAngle() {
        const angle = window.screen?.orientation?.angle ?? window.orientation ?? 0;
        return Number.isFinite(angle) ? angle : 0;
    }

    function updateHold(tilt) {
        if (state.hold === 'flat' && tilt > UPRIGHT_ENTER_TILT && tilt < 180 - UPRIGHT_ENTER_TILT) state.hold = 'upright';
        else if (state.hold === 'upright' && (tilt < FLAT_ENTER_TILT || tilt > 180 - FLAT_ENTER_TILT)) state.hold = 'flat';
    }

    function acceptReading(magneticHeading, tilt, accuracy = null) {
        if (!Number.isFinite(magneticHeading)) return;
        state.reading = { heading: math().normalizeDegrees(magneticHeading + state.declination), tilt, accuracy };
        if (state.compass !== 'live') {
            window.clearTimeout(state.compassTimer);
            setCompass('live');
        }
    }

    function onAbsoluteOrientation(event) {
        if (event.alpha == null || event.beta == null || event.gamma == null) return;
        const headings = math().orientationHeadings(event.alpha, event.beta, event.gamma);
        updateHold(headings.tilt);
        acceptReading(state.hold === 'upright' ? headings.back : headings.top + screenAngle(), headings.tilt);
    }

    function onOrientation(event) {
        if (typeof event.webkitCompassHeading === 'number' && event.webkitCompassHeading >= 0) {
            const tilt = event.beta == null ? 0 : math().orientationHeadings(0, event.beta, event.gamma || 0).tilt;
            updateHold(tilt);
            const accuracy = typeof event.webkitCompassAccuracy === 'number' ? event.webkitCompassAccuracy : null;
            acceptReading(event.webkitCompassHeading + (state.hold === 'flat' ? screenAngle() : 0), tilt, accuracy);
            return;
        }
        // Mutlak yön veren tarayıcılar (ör. Firefox Android) aynı olayı kullanır.
        if (event.absolute === true) onAbsoluteOrientation(event);
    }

    function stopCompass() {
        window.clearTimeout(state.compassTimer);
        if (state.sensor) window.removeEventListener(state.sensor.type, state.sensor.handler);
        state.sensor = null;
        window.cancelAnimationFrame(state.frame);
        state.frame = 0;
    }

    function setCompass(mode) {
        state.compass = mode;
        state.elements.live.dataset.compass = mode;
        if (mode !== 'live') {
            state.heading = null;
            state.reading = null;
        }
        state.turnText = '';
        state.hintKey = '';
        scheduleFrame();
    }

    function startCompass(session) {
        stopCompass();
        state.hold = 'flat';
        state.heading = null;
        state.aligned = false;
        setCompass('waiting');
        if (needsMotionPermission() && !state.motionGranted) {
            requestMotionPermission().then(granted => {
                if (session !== state.session) return;
                state.motionGranted = granted;
                if (granted) listenCompass(session);
                else setCompass('denied');
            });
            return;
        }
        listenCompass(session);
    }

    function listenCompass(session) {
        if ('ondeviceorientationabsolute' in window) {
            state.sensor = { type: 'deviceorientationabsolute', handler: onAbsoluteOrientation };
        } else if ('DeviceOrientationEvent' in window) {
            state.sensor = { type: 'deviceorientation', handler: onOrientation };
        }
        if (state.sensor) window.addEventListener(state.sensor.type, state.sensor.handler);
        // Masaüstü tarayıcılar olayı tanır ama veri göndermez: süre dolunca pusulasız kipe geçilir.
        state.compassTimer = window.setTimeout(() => {
            if (session === state.session && state.compass === 'waiting') setCompass('none');
        }, COMPASS_WAIT_MS);
    }

    function scheduleFrame() {
        if (!state.visible || state.frame) return;
        state.frame = window.requestAnimationFrame(renderFrame);
    }

    // Yön, açı sarmasına dikkat edilerek birim vektör üzerinden yumuşatılır.
    function smoothHeading(target, now) {
        const radians = target * Math.PI / 180;
        if (state.heading === null) {
            state.smoothX = Math.cos(radians);
            state.smoothY = Math.sin(radians);
        } else {
            const factor = 1 - Math.exp(-Math.max(0, now - state.lastFrame) / SMOOTHING_MS);
            state.smoothX += (Math.cos(radians) - state.smoothX) * factor;
            state.smoothY += (Math.sin(radians) - state.smoothY) * factor;
        }
        state.lastFrame = now;
        state.heading = math().normalizeDegrees(Math.atan2(state.smoothY, state.smoothX) * 180 / Math.PI);
        return state.heading;
    }

    function arcPath(delta) {
        if (Math.abs(delta) < 0.5) return '';
        const start = polar(ARC_RADIUS, 0);
        const end = polar(ARC_RADIUS, delta);
        return `M${start.x.toFixed(2)} ${start.y.toFixed(2)} A${ARC_RADIUS} ${ARC_RADIUS} 0 0 ${delta > 0 ? 1 : 0} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
    }

    function setText(element, text) {
        if (element.textContent !== text) element.textContent = text;
    }

    // Kâbe işareti üstteki üçgene yaklaşınca halkadan kadranın içine, üçgenin altına doğru kayar:
    // hizalıyken üçgen işaretin altında kalıp kaybolmaz.
    function kaabaDockOffset(delta) {
        const t = Math.min(1, Math.max(0, (KAABA_DOCK_FADE_DEGREE - Math.abs(delta)) / (KAABA_DOCK_FADE_DEGREE - KAABA_DOCK_FULL_DEGREE)));
        return KAABA_DOCK_OFFSET * t * t * (3 - 2 * t);
    }
    function renderDial(heading, delta) {
        const { rose, arc, kaaba, dial, needle } = state.elements;
        rose.setAttribute('transform', `rotate(${(-heading).toFixed(2)} ${DIAL_CENTER} ${DIAL_CENTER})`);
        needle.setAttribute('transform', `rotate(${(state.qibla - heading).toFixed(2)} ${DIAL_CENTER} ${DIAL_CENTER})`);
        state.elements.labels.forEach(label => {
            const point = polar(label.radius, label.degree - heading);
            label.node.setAttribute('x', point.x.toFixed(1));
            label.node.setAttribute('y', point.y.toFixed(1));
        });
        arc.setAttribute('d', state.aligned ? '' : arcPath(delta));
        const radians = (state.qibla - heading) * Math.PI / 180;
        const radius = dial.clientWidth * (ARC_RADIUS - kaabaDockOffset(delta)) / DIAL_SIZE;
        kaaba.style.transform = `translate(-50%, -50%) translate(${(radius * Math.sin(radians)).toFixed(1)}px, ${(-radius * Math.cos(radians)).toFixed(1)}px)`;
    }

    function renderTape(heading, delta) {
        const { tapeStrip, tapeKaaba, tapeWindow } = state.elements;
        const half = tapeWindow.clientWidth / 2;
        tapeStrip.style.transform = `translateX(${(half - (heading - TAPE_START_DEGREE) * TAPE_PX_PER_DEGREE).toFixed(1)}px)`;
        // Kâbe görüş alanı dışındaysa kenarda, yön okuna yer kalacak kadar içeride bekler.
        const limit = Math.max(0, half - 44);
        const offset = delta * TAPE_PX_PER_DEGREE;
        const clamped = Math.max(-limit, Math.min(limit, offset));
        tapeKaaba.style.transform = `translate(-50%, -50%) translateX(${clamped.toFixed(1)}px)`;
        tapeKaaba.dataset.edge = offset < -limit ? 'left' : offset > limit ? 'right' : '';
    }

    function renderHint() {
        const { hint, live } = state.elements;
        const reading = state.reading;
        let key = 'calibrate';
        if (state.compass === 'none') key = 'none';
        else if (state.compass === 'denied') key = 'denied';
        else if (state.compass === 'waiting') key = 'waiting';
        else if (reading?.accuracy !== null && reading?.accuracy !== undefined && (reading.accuracy < 0 || reading.accuracy > 20)) key = 'calibrate-now';
        else if (state.hold === 'flat' && reading && reading.tilt > FLAT_WARN_TILT && reading.tilt < 180 - FLAT_WARN_TILT) key = 'level';
        else if (state.hold === 'upright') key = 'upright';
        if (key === state.hintKey) return;
        state.hintKey = key;
        live.dataset.hint = key;
        const eight = '<span class="tefekkur-kible-eight is-small" aria-hidden="true"><svg viewBox="0 0 120 44"><path d="M60 22C75 4 110 4 110 22S75 40 60 22 10 4 10 22 45 40 60 22Z"/><rect class="tefekkur-kible-eight-phone" x="-11.75" y="-7.75" width="23.5" height="15.5" rx="4"><animateMotion dur="3.2s" repeatCount="indefinite" rotate="auto" path="M60 22C75 4 110 4 110 22S75 40 60 22 10 4 10 22 45 40 60 22Z"/></rect></svg></span>';
        const content = {
            calibrate: ['fa-solid fa-arrows-rotate', 'Yön sapıyorsa telefonu havada “8” çizer gibi birkaç kez çevirin.', eight],
            'calibrate-now': ['fa-solid fa-triangle-exclamation', 'Pusula kalibrasyonu zayıf. Telefonu havada “8” çizer gibi çevirin.', eight],
            level: ['fa-solid fa-mobile-screen', 'Telefonu yere paralel tutun.', ''],
            upright: ['fa-solid fa-mobile-screen-button', 'Dik tutuşta telefonun arka yüzünün baktığı yön esas alınır.', ''],
            waiting: ['fa-solid fa-compass', 'Pusula verisi bekleniyor…', ''],
            denied: ['fa-solid fa-compass', 'Pusulanın çalışması için hareket ve yön erişimine izin verin.', '<button type="button" class="tefekkur-kible-hint-action" data-kible-motion>Pusulayı aç</button>'],
            none: ['fa-solid fa-circle-info', `Bu cihazda pusula bulunamadı. Kuzeyi bulup saat yönünde ${Math.round(state.qibla) % 360}° dönün ya da aşağıdaki güneş saatini kullanın.`, '']
        }[key];
        hint.innerHTML = `<i class="${content[0]}" aria-hidden="true"></i><span>${window.escapeHtml(content[1])}</span>${content[2]}`;
    }

    function updateAlignment(delta) {
        const absolute = Math.abs(delta);
        if (!state.aligned && absolute <= ALIGNED_DEGREES) {
            state.aligned = true;
            if (ns.canVibrate()) navigator.vibrate(35);
        } else if (state.aligned && absolute > ALIGNED_RELEASE_DEGREES) {
            state.aligned = false;
        }
    }

    function renderFrame(now) {
        state.frame = 0;
        if (!state.visible || state.qibla === null) return;
        const { live, angle, angleLabel, tapeAngle, turn } = state.elements;
        const isLive = state.compass === 'live' && state.reading;
        const heading = isLive ? smoothHeading(state.reading.heading, now) : 0;
        const delta = math().signedDelta(state.qibla, heading);
        if (isLive) updateAlignment(delta);
        else state.aligned = false;

        live.dataset.hold = isLive ? state.hold : 'flat';
        live.classList.toggle('is-aligned', state.aligned);
        renderDial(heading, delta);
        if (isLive && state.hold === 'upright') renderTape(heading, delta);

        let turnText;
        if (!isLive) {
            setText(angle, `${Math.round(state.qibla) % 360}°`);
            setText(angleLabel, 'kuzeyden');
            turnText = state.compass === 'waiting' ? 'Pusula hazırlanıyor' : 'Kıble açısı kuzeye göre gösteriliyor';
        } else if (state.aligned) {
            setText(angle, '');
            setText(angleLabel, 'Kıble');
            setText(tapeAngle, 'Kıble');
            turnText = 'Kıbleye dönüksünüz';
        } else {
            const degrees = `${Math.round(Math.abs(delta))}°`;
            setText(angle, degrees);
            setText(angleLabel, delta > 0 ? 'sağa' : 'sola');
            setText(tapeAngle, degrees);
            turnText = delta > 0 ? 'Sağa dönün' : 'Sola dönün';
        }
        if (turnText !== state.turnText) {
            state.turnText = turnText;
            turn.textContent = turnText;
        }
        renderHint();
        if (state.detailsHeading?.isConnected) {
            state.detailsHeading.textContent = isLive ? `${Math.round(heading) % 360}°` : '—';
        }
        if (isLive) scheduleFrame();
    }

    // ---- Pencereler ----------------------------------------------------------------------------

    function compassSourceLabel() {
        if (state.compass === 'none') return 'Algılanmadı';
        if (state.compass === 'denied') return 'İzin verilmedi';
        if (state.compass === 'waiting') return 'Bekleniyor';
        const accuracy = state.reading?.accuracy;
        if (Number.isFinite(accuracy)) return accuracy < 0 || accuracy > 20 ? 'Kalibrasyon gerekli' : `Yeterli (±${Math.round(accuracy)}°)`;
        return 'Çalışıyor';
    }

    function openDetails() {
        if (!state.position) return;
        const { latitude, longitude, accuracy } = state.position;
        const declination = state.declination;
        const rows = [
            ['Kıble açısı', `${decimalFormatter.format(state.qibla)}° · ${math().compassPoint(state.qibla)}`],
            ['Baktığınız yön', '—', 'heading'],
            ['Pusula', compassSourceLabel()],
            ['Manyetik sapma', `${decimalFormatter.format(Math.abs(declination))}° ${declination >= 0 ? 'Doğu' : 'Batı'}`],
            ['Kâbe uzaklığı', `${numberFormatter.format(math().kaabaDistanceKm(latitude, longitude))} km`],
            ['Konum', state.placeLabel || coordinateLabel(state.position)],
            ['Koordinat', coordinateLabel(state.position)],
            ['Konum hassasiyeti', Number.isFinite(accuracy) ? `±${numberFormatter.format(Math.round(accuracy))} m` : '—']
        ];
        const now = Date.now();
        const sunHtml = sunEvents().map(day => {
            const label = day.offset === 0 ? 'Bugün' : 'Yarın';
            if (!day.events.length) return `<li class="is-empty"><span class="tefekkur-kible-sun-day">${label}</span><p>Bu gün için güneşle doğrulama anı yok.</p></li>`;
            return day.events.map(event => {
                const info = SUN_EVENT_TEXT[event.type];
                const past = event.at.getTime() <= now;
                return `
                    <li class="${past ? 'is-past' : ''}">
                        <span class="tefekkur-kible-sun-icon"><i class="${info.icon}" aria-hidden="true"></i></span>
                        <div><strong>${info.title}</strong><p>${info.text}</p></div>
                        <span class="tefekkur-kible-sun-time"><b>${timeFormatter.format(event.at)}</b><small>${label}${past ? ' · geçti' : ''}</small></span>
                    </li>
                `;
            }).join('');
        }).join('');

        ns.openSheet({
            title: 'Ayrıntılar',
            titleIcon: 'fa-solid fa-kaaba',
            className: 'is-index is-kible',
            labelId: 'tefekkurKibleDetailsTitle',
            onClose: () => { state.detailsHeading = null; },
            render(body) {
                body.innerHTML = `
                    <dl class="tefekkur-kible-details">
                        ${rows.map(([label, value, key]) => `<div><dt>${label}</dt><dd${key ? ` data-detail="${key}"` : ''}>${window.escapeHtml(value)}</dd></div>`).join('')}
                    </dl>
                    <h3 class="tefekkur-kible-sheet-heading">Güneşle doğrulama</h3>
                    <ul class="tefekkur-kible-sun-list">${sunHtml}</ul>
                `;
                state.detailsHeading = body.querySelector('[data-detail="heading"]');
                scheduleFrame();
                if (state.compass !== 'live') state.detailsHeading.textContent = '—';
            }
        });
    }

    function openInfo() {
        const eight = '<span class="tefekkur-kible-eight" aria-hidden="true"><svg viewBox="0 0 120 44"><path d="M60 22C75 4 110 4 110 22S75 40 60 22 10 4 10 22 45 40 60 22Z"/><rect class="tefekkur-kible-eight-phone" x="-11.75" y="-7.75" width="23.5" height="15.5" rx="4"><animateMotion dur="3.2s" repeatCount="indefinite" rotate="auto" path="M60 22C75 4 110 4 110 22S75 40 60 22 10 4 10 22 45 40 60 22Z"/></rect></svg></span>';
        const sections = [
            ['fa-solid fa-earth-europe', 'Kıble nasıl hesaplanır', `
                <p>Kâbe'nin konumu 21,4225° K, 39,8262° D olarak alınır. Kıble açısı, bulunduğunuz yerden Kâbe'ye uzanan en kısa yolun (yer küre üzerindeki büyük dairenin) başlangıç yönüdür; bu yüzden düz bir haritada çizilen çizgiden biraz farklı görünebilir.</p>
                <p>Telefon pusulası manyetik kuzeyi gösterir. Gerçek kuzeyle arasındaki fark (manyetik sapma), Dünya Manyetik Modeli (WMM2025) ile konumunuza göre hesaplanıp otomatik eklenir. Ekrandaki bütün açılar gerçek kuzeye göredir.</p>
                <p>Yaklaşık konum da yeterlidir: Kâbe'den yüzlerce kilometre uzaktayken birkaç kilometrelik konum farkı kıble açısını bir dereceden az değiştirir (Türkiye'den bakınca derecenin onda biri kadar bile değildir).</p>
                <p>Konumunuz yalnızca bu hesap için kullanılır ve kaydedilmez. İl/ilçe adını göstermek için yaklaşık konum (~1 km) sunucuya gönderilir, saklanmaz.</p>
            `],
            ['fa-solid fa-arrows-rotate', 'Kalibrasyon', `
                <p>Telefonların manyetik algılayıcısı zamanla kayabilir. Ölçüme başlamadan önce telefonu havada birkaç kez “8” çizer gibi, her yöne eğerek çevirin.</p>
                ${eight}
                <p>Kalibrasyon yapılmazsa kıble yönü birkaç derece, bazen daha fazla şaşabilir ya da kararsız görünebilir.</p>
            `],
            ['fa-solid fa-magnet', 'Mıknatıs ve metalden uzak durun', `
                <p>Pusula, Dünya'nın zayıf manyetik alanını ölçer. Mıknatıslı kılıflar, hoparlörler, dizüstü bilgisayarlar, demir ve çelik eşyalar bu alanı bozarak yönü saptırır.</p>
                <p>Kıbleye bakarken telefonu mıknatıslı kılıfından çıkarın ve bu eşyalardan birkaç adım uzaklaşın. Araç içi, metal gövde yüzünden güvenilir bir yer değildir.</p>
            `],
            ['fa-solid fa-mobile-screen-button', 'Telefonu nasıl tutmalı', `
                <p>Telefonu yere paralel tuttuğunuzda pusula kadranı çıkar: üstteki işaret telefonun baktığı yöndür. Kâbe işaretini bu işaretin altına getirdiğinizde kıbleye dönmüş olursunuz.</p>
                <p>Telefonu kaldırıp dik tuttuğunuzda yön şeridine geçilir; bu kez telefonun arka yüzünün baktığı yön esas alınır. Döndükçe Kâbe işareti şeritte kayar, ortadaki çizgiye geldiğinde baktığınız yön kıbledir.</p>
            `],
            ['fa-solid fa-sun', 'Güneşle doğrulama', `
                <p>Pusulaya güvenemediğiniz bir yerde güneşten yararlanabilirsiniz. Günde en çok iki an vardır; o gün hangileri oluşuyorsa Ayrıntılar'da saatleriyle yazılır.</p>
                <p><strong>Güneş kıble yönünde:</strong> bu saatte yüzünüzü güneşe döndüğünüzde kıbleye dönmüş olursunuz.</p>
                <p><strong>Gölge kıble yönünde:</strong> bu saatte güneş kıblenin tam tersindedir; dik duran bir cismin (direk, kalem, kendiniz) gölgesi kıbleyi gösterir. Gölgeyi yere işaretleyebilmek bu yolun kolaylığıdır.</p>
                <p>Bu anlar her gün oluşmayabilir: güneş o tarihte kıble doğrultusuna hiç gelmeyebilir. Güneş ufka ya da başucuna çok yakınken saat verilmez; o anlarda yön güvenilir biçimde belirlenemez.</p>
            `],
            ['fa-solid fa-scale-balanced', 'Kıbleden sapmanın hükmü', `
                <p>Kâbe'yi gören kişinin doğrudan Kâbe'ye yönelmesi gerekir. Uzakta bulunanlar için Hanefî, Mâlikî ve Hanbelî mezheplerine göre Kâbe'nin bulunduğu yöne (cihetine) yönelmek yeterlidir; Şâfiî mezhebi ise imkân ölçüsünde Kâbe'nin tam doğrultusunu bulmayı esas alır.</p>
                <p>Küçük sapmalar namaza engel değildir; Kâbe'den uzakta olanlar için sağa ya da sola 45 dereceyi aşmayan sapma kıble yönü içinde sayılmıştır. Yine de bu bir hedef değildir; kıble imkân ölçüsünde doğru bulunmalıdır.</p>
            `]
        ];
        ns.openSheet({
            title: 'Kıble hakkında',
            titleIcon: 'fa-solid fa-kaaba',
            className: 'is-index is-kible',
            labelId: 'tefekkurKibleInfoTitle',
            render(body) {
                body.innerHTML = sections.map(([icon, title, html]) => `
                    <section class="tefekkur-kible-info-section">
                        <h3><i class="${icon}" aria-hidden="true"></i>${title}</h3>
                        ${html}
                    </section>
                `).join('');
            }
        });
    }

    // ---- Akış ----------------------------------------------------------------------------------

    // Yön izni (iOS) dokunuşun içinde, başka bir beklemeden önce istenmelidir.
    function onStart() {
        const motion = needsMotionPermission() && !state.motionGranted ? requestMotionPermission() : Promise.resolve(true);
        ns.writeStorage(INTRO_SEEN_KEY, '1');
        const session = state.session;
        motion.then(granted => {
            if (session !== state.session) return;
            state.motionGranted = granted;
            locate(session);
        });
    }

    function onMotionButton() {
        const session = state.session;
        requestMotionPermission().then(granted => {
            if (session !== state.session) return;
            state.motionGranted = granted;
            if (granted) {
                startCompass(session);
                return;
            }
            ns.toast('Yön erişimine izin verilmedi. Tarayıcı ayarlarından hareket ve yön erişimini açabilirsiniz.', 'error');
        });
    }

    function bindEvents() {
        const { start, retry, refresh, info, summary, hint } = state.elements;
        start.addEventListener('click', onStart);
        retry.addEventListener('click', () => locate(state.session, { force: true }));
        refresh.addEventListener('click', () => locate(state.session, { force: true }));
        hint.addEventListener('click', event => {
            if (event.target.closest('[data-kible-motion]')) onMotionButton();
        });
        info.addEventListener('click', openInfo);
        summary.addEventListener('click', openDetails);
        window.addEventListener('resize', () => {
            if (state.visible) scheduleFrame();
        });
    }

    ns.kible = {
        init() {
            state.elements = queryElements();
            if (!state.elements.view) return;
            buildDial();
            buildTape();
            bindEvents();
        },
        // Tanıtım yalnız ilk açılışta gösterilir; sonra doğrudan konum alınır. Konum izni reddedilmişse durum
        // panelinde açıklama ve "Tekrar dene" çıkar.
        show() {
            if (!state.elements?.view) return;
            state.visible = true;
            const session = ++state.session;
            if (ns.readStorage(INTRO_SEEN_KEY) === '1') {
                if (!state.position) setSubtitle('');
                locate(session);
                return;
            }
            setSubtitle('');
            showPanel('intro');
        },
        hide() {
            if (!state.visible) return;
            state.visible = false;
            state.session++;
            stopCompass();
            window.clearInterval(state.sunTimer);
        }
    };
})();
