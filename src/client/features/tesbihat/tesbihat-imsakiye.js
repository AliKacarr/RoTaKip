// Tesbihat › Araçlar › İmsakiye (`/tesbihat?arac=imsakiye`): seçilen konumun aylık namaz vakitleri tablosu.
// Konum varsayılan olarak Tesbihat'taki namaz vakti konumunu (`rotakip:prayer-location`) izler; burada başka bir
// il/ilçe seçilirse yalnız imsakiye için saklanır (`rotakip:imsakiye-location`), Tesbihat ve bildirimler etkilenmez.
// Ay verisi `GET /api/prayer-times?locationId=&month=YYYY-MM` ile gelir (uygulamada offline-worker saklar).
(function () {
    const ns = window.RoTaKipTesbihat;

    const OWN_LOCATION_KEY = 'rotakip:imsakiye-location';
    const PRAYER_LOCATION_KEY = 'rotakip:prayer-location';
    const PRAYER_LOCATION_EVENT = 'rotakip:prayer-location-changed';
    const DEFAULT_LOCATION_ID = 9541; // İstanbul merkez (prayer-schedule.js ile aynı)
    const TIME_ZONE = 'Europe/Istanbul';
    // Gezilebilen aylar: geçen yılın başından gelecek yılın sonuna kadar (veri yoksa boş durum gösterilir).
    const YEARS_BACK = 1;
    const YEARS_AHEAD = 1;
    const MAX_SEARCH_RESULTS = 60;
    const PERIODS = Object.freeze(['imsak', 'gunes', 'ogle', 'ikindi', 'aksam', 'yatsi']);
    const MONTH_NAMES = Object.freeze(['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']);
    const WEEKDAYS = Object.freeze(['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt']);
    // tesbihat-home.js ile aynı: tarayıcıların tr Hicrî ay adları güvenilmez, ay numarası kendi tablomuzla adlandırılır.
    const HIJRI_MONTHS = Object.freeze([
        'Muharrem', 'Safer', 'Rebiülevvel', 'Rebiülahir', 'Cemaziyelevvel', 'Cemaziyelahir',
        'Recep', 'Şaban', 'Ramazan', 'Şevval', 'Zilkade', 'Zilhicce'
    ]);

    const nowFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    let hijriFormatter = null;
    try {
        hijriFormatter = new Intl.DateTimeFormat('tr-TR-u-ca-islamic-umalqura-nu-latn', { timeZone: 'UTC', month: 'numeric', year: 'numeric' });
    } catch (_error) {
        hijriFormatter = null;
    }

    const state = {
        elements: null,
        visible: false,
        month: '',
        sequence: 0,
        cache: new Map(),
        locationsPromise: null,
        location: null,
        clock: 0,
        rendered: null
    };

    function queryElements() {
        const view = document.querySelector('.tesbihat-tool-view[data-view="imsakiye"]');
        return {
            view,
            place: document.getElementById('tesbihatImsakiyePlace'),
            locationButton: document.getElementById('tesbihatImsakiyeLocation'),
            prev: document.getElementById('tesbihatImsakiyePrev'),
            next: document.getElementById('tesbihatImsakiyeNext'),
            month: document.getElementById('tesbihatImsakiyeMonth'),
            hijri: document.getElementById('tesbihatImsakiyeHijri'),
            todayButton: document.getElementById('tesbihatImsakiyeToday'),
            card: view?.querySelector('.tesbihat-imsakiye-card'),
            body: document.getElementById('tesbihatImsakiyeBody'),
            status: document.getElementById('tesbihatImsakiyeStatus')
        };
    }

    function istanbulNow() {
        const parts = Object.fromEntries(nowFormatter.formatToParts(new Date()).map(part => [part.type, part.value]));
        return {
            dateKey: `${parts.year}-${parts.month}-${parts.day}`,
            monthKey: `${parts.year}-${parts.month}`,
            minutes: Number(parts.hour) * 60 + Number(parts.minute)
        };
    }

    function parseMonth(monthKey) {
        const [year, month] = monthKey.split('-').map(Number);
        return { year, month };
    }

    function shiftMonth(monthKey, delta) {
        const { year, month } = parseMonth(monthKey);
        const date = new Date(Date.UTC(year, month - 1 + delta, 1));
        return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    }

    function monthBounds() {
        const { year } = parseMonth(istanbulNow().monthKey);
        return { min: `${year - YEARS_BACK}-01`, max: `${year + YEARS_AHEAD}-12` };
    }

    function monthLabel(monthKey) {
        const { year, month } = parseMonth(monthKey);
        return `${MONTH_NAMES[month - 1]} ${year}`;
    }

    function hijriParts(date) {
        if (!hijriFormatter) return null;
        try {
            const parts = Object.fromEntries(hijriFormatter.formatToParts(date).map(part => [part.type, part.value]));
            const name = HIJRI_MONTHS[Number(parts.month) - 1];
            return name && parts.year ? { name, year: parts.year.replace(/\D/g, '') } : null;
        } catch (_error) {
            return null;
        }
    }

    // Ayın ilk ve son gününe düşen Hicrî aylar: "Cemaziyelahir – Recep 1448" ya da yıl dönümünde iki yıl.
    function hijriLabel(monthKey) {
        const { year, month } = parseMonth(monthKey);
        const first = hijriParts(new Date(Date.UTC(year, month - 1, 1, 12)));
        const last = hijriParts(new Date(Date.UTC(year, month, 0, 12)));
        if (!first || !last) return '';
        if (first.name === last.name && first.year === last.year) return `${first.name} ${first.year}`;
        if (first.year === last.year) return `${first.name} – ${last.name} ${last.year}`;
        return `${first.name} ${first.year} – ${last.name} ${last.year}`;
    }

    function formatLocation(location) {
        if (!location) return '';
        return location.ilce === location.il ? location.il : `${location.ilce}, ${location.il}`;
    }

    function storedId(key) {
        const value = Number.parseInt(ns.readStorage(key), 10);
        return Number.isInteger(value) && value > 0 ? value : null;
    }

    function prayerLocationId() {
        return storedId(PRAYER_LOCATION_KEY) || DEFAULT_LOCATION_ID;
    }

    function activeLocationId() {
        return storedId(OWN_LOCATION_KEY) || prayerLocationId();
    }

    function removeOwnLocation() {
        try {
            window.localStorage.removeItem(OWN_LOCATION_KEY);
        } catch (_error) {
            // Depolama kapalı: seçim zaten saklanmamıştır.
        }
    }

    function timeToMinutes(value) {
        const [hours, minutes] = String(value || '').split(':').map(Number);
        return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : null;
    }

    async function loadMonth(locationId, monthKey) {
        const key = `${locationId}:${monthKey}`;
        if (!state.cache.has(key)) {
            const request = ns.fetchJson(`/api/prayer-times?locationId=${encodeURIComponent(locationId)}&month=${monthKey}`)
                .catch(error => {
                    state.cache.delete(key);
                    throw error;
                });
            state.cache.set(key, request);
        }
        return state.cache.get(key);
    }

    function renderMonthBar() {
        const { prev, next, month, hijri, todayButton } = state.elements;
        const bounds = monthBounds();
        month.textContent = monthLabel(state.month);
        hijri.textContent = hijriLabel(state.month);
        prev.disabled = state.month <= bounds.min;
        next.disabled = state.month >= bounds.max;
        todayButton.hidden = state.month === istanbulNow().monthKey;
    }

    function setStatus(message, { retry = false, tone = 'info' } = {}) {
        const { status, card } = state.elements;
        card.classList.toggle('is-empty', Boolean(message));
        status.hidden = !message;
        status.dataset.tone = tone;
        status.innerHTML = message
            ? `<p>${window.escapeHtml(message)}</p>${retry ? '<button type="button" data-imsakiye-retry>Tekrar dene</button>' : ''}`
            : '';
    }

    // Şimdiki vakit vurgulanır: bugünün satırında vakti girmiş olanların sonuncusu. İmsaktan önceki saatler bir
    // önceki günün yatsı vaktine aittir (ay başında önceki satır tabloda yoksa hiçbiri işaretlenmez).
    function markCurrent() {
        const { body } = state.elements;
        body.querySelectorAll('.is-current').forEach(cell => {
            cell.classList.remove('is-current');
            cell.removeAttribute('aria-current');
        });
        const now = istanbulNow();
        body.querySelectorAll('tr.is-today').forEach(row => row.classList.remove('is-today'));
        const todayRow = body.querySelector(`tr[data-date="${now.dateKey}"]`);
        if (!todayRow) return;
        todayRow.classList.add('is-today');
        const cells = Array.from(todayRow.querySelectorAll('td'));
        let target = null;
        cells.forEach(cell => {
            const minutes = timeToMinutes(cell.textContent);
            if (minutes !== null && minutes <= now.minutes) target = cell;
        });
        if (!target) target = todayRow.previousElementSibling?.querySelector('td:last-child') || null;
        if (target) {
            target.classList.add('is-current');
            target.setAttribute('aria-current', 'time');
        }
    }

    function rowHtml(dateKey, cells) {
        const [year, month, day] = dateKey.split('-').map(Number);
        const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
        return `<tr data-date="${window.escapeHtml(dateKey)}"><th scope="row"><strong>${String(day).padStart(2, '0')}</strong><small>${WEEKDAYS[weekday]}</small></th>${cells}</tr>`;
    }

    function renderRows(times) {
        state.elements.body.innerHTML = times.map(row => rowHtml(
            row.tarih,
            PERIODS.map(period => `<td>${window.escapeHtml(row[period] || '–')}</td>`).join('')
        )).join('');
        markCurrent();
    }

    // Vakitler gelene kadar ayın günleri hemen çizilir, saatlerin yerinde yer tutucu durur: tablo boş görünmez,
    // veri gelince sayfa zıplamaz ve önceki ayın saatleri yeni ay başlığının altında kalmaz.
    function renderPlaceholder() {
        const { body } = state.elements;
        const { year, month } = parseMonth(state.month);
        const dayCount = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const cells = '<td><span class="tesbihat-imsakiye-placeholder" aria-hidden="true"></span></td>'.repeat(PERIODS.length);
        state.rendered = null;
        setStatus('');
        body.setAttribute('aria-busy', 'true');
        body.innerHTML = Array.from({ length: dayCount }, (_, index) => rowHtml(
            `${state.month}-${String(index + 1).padStart(2, '0')}`,
            cells
        )).join('');
        body.querySelector(`tr[data-date="${istanbulNow().dateKey}"]`)?.classList.add('is-today');
    }

    function scrollToToday() {
        const row = state.elements.body.querySelector('tr.is-today');
        if (!row) return;
        // Bugün tablonun altlarındaysa sayfa satırı, yapışkan başlığın hemen altında kalacak biçimde kaydırılır.
        const rect = row.getBoundingClientRect();
        if (rect.top >= 0 && rect.bottom <= window.innerHeight * 0.7) return;
        const header = state.elements.view.querySelector('.tesbihat-imsakiye-table thead');
        const offset = (header?.offsetHeight || 0) + 2 * row.offsetHeight;
        window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - offset), behavior: ns.prefersReducedMotion() ? 'auto' : 'smooth' });
    }

    async function render({ scroll = false } = {}) {
        const sequence = ++state.sequence;
        const locationId = activeLocationId();
        renderMonthBar();
        if (state.rendered?.locationId !== locationId || state.rendered.month !== state.month) renderPlaceholder();
        try {
            let payload;
            try {
                payload = await loadMonth(locationId, state.month);
            } catch (error) {
                // Bu imsakiyeye özel seçilen konum artık yoksa Tesbihat konumuna dönülür.
                if (locationId !== prayerLocationId() && /Konum bulunamadı/.test(error.message)) {
                    removeOwnLocation();
                    if (sequence === state.sequence) return render({ scroll });
                }
                throw error;
            }
            if (sequence !== state.sequence) return undefined;
            state.location = payload.location;
            state.elements.place.textContent = formatLocation(payload.location);
            state.rendered = { locationId, month: state.month };
            const times = Array.isArray(payload.times) ? payload.times : [];
            renderRows(times);
            state.elements.body.removeAttribute('aria-busy');
            setStatus(times.length ? '' : 'Bu ay için vakitler henüz yayımlanmadı.');
            if (scroll) window.requestAnimationFrame(scrollToToday);
        } catch (error) {
            if (sequence !== state.sequence) return undefined;
            console.warn('İmsakiye yüklenemedi:', error);
            state.rendered = null;
            state.elements.body.innerHTML = '';
            state.elements.body.removeAttribute('aria-busy');
            setStatus(error.message || 'Vakitler yüklenemedi.', { retry: true, tone: 'error' });
        }
        return undefined;
    }

    function changeMonth(delta) {
        const bounds = monthBounds();
        const target = shiftMonth(state.month, delta);
        if (target < bounds.min || target > bounds.max) return;
        state.month = target;
        render();
    }

    // ---- Konum seçimi ---------------------------------------------------------------------------

    function normalizeSearch(value) {
        return String(value || '')
            .toLocaleLowerCase('tr-TR')
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .replace(/ı/g, 'i')
            .trim();
    }

    function loadLocations() {
        if (!state.locationsPromise) {
            state.locationsPromise = ns.fetchJson('/api/prayer-locations')
                .then(data => groupProvinces(Array.isArray(data.locations) ? data.locations : []))
                .catch(error => {
                    state.locationsPromise = null;
                    throw error;
                });
        }
        return state.locationsPromise;
    }

    function groupProvinces(locations) {
        const byName = new Map();
        locations.forEach(location => {
            if (!byName.has(location.il)) {
                byName.set(location.il, { name: location.il, plaka: location.plaka || '', search: normalizeSearch(location.il), districts: [] });
            }
            byName.get(location.il).districts.push({ ...location, search: normalizeSearch(location.ilce) });
        });
        return [...byName.values()].map(province => ({
            ...province,
            // İl adıyla aynı olan ilçe Diyanet listesinde merkezi temsil eder; ilk sırada gösterilir.
            districts: province.districts.sort((a, b) => Number(b.ilce === province.name) - Number(a.ilce === province.name)
                || a.ilce.localeCompare(b.ilce, 'tr'))
        }));
    }

    function districtName(district) {
        return district.ilce === district.il ? `${district.ilce} (Merkez)` : district.ilce;
    }

    async function chooseLocation(locationId, close) {
        if (locationId === prayerLocationId()) removeOwnLocation();
        else ns.writeStorage(OWN_LOCATION_KEY, locationId);
        close();
        await render({ scroll: true });
        if (state.location) ns.toast(`İmsakiye konumu: ${formatLocation(state.location)}`);
    }

    function openLocationSheet() {
        ns.openSheet({
            title: 'İmsakiye konumu',
            icon: 'fa-solid fa-location-dot',
            className: 'is-imsakiye-place',
            render(body, close) {
                body.innerHTML = `
                    <div class="tesbihat-place-tools">
                        <button type="button" class="tesbihat-place-action" data-place-geo><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i><span>Konumumu kullan</span></button>
                        <button type="button" class="tesbihat-place-action is-follow" data-place-follow hidden><i class="fa-solid fa-rotate-left" aria-hidden="true"></i><span></span></button>
                        <label class="tesbihat-place-search">
                            <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                            <input type="search" inputmode="search" autocomplete="off" maxlength="40" placeholder="İl, ilçe ya da plaka ara" aria-label="İl ya da ilçe ara" data-place-search>
                        </label>
                    </div>
                    <ul class="tesbihat-place-list" data-place-list><li class="tesbihat-place-empty">Konumlar yükleniyor…</li></ul>
                `;
                const list = body.querySelector('[data-place-list]');
                const search = body.querySelector('[data-place-search]');
                const geo = body.querySelector('[data-place-geo]');
                const follow = body.querySelector('[data-place-follow]');
                let provinces = [];
                let openProvince = null;
                const selectedId = activeLocationId();

                function districtItem(district, withProvince) {
                    const selected = district.locationId === selectedId;
                    return `<li><button type="button" class="tesbihat-place-row${selected ? ' is-selected' : ''}" data-location-id="${district.locationId}"${selected ? ' aria-current="true"' : ''}>
                        <span class="tesbihat-place-name">${window.escapeHtml(districtName(district))}${withProvince ? `<small>${window.escapeHtml(district.il)}</small>` : ''}</span>
                        ${selected ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : ''}
                    </button></li>`;
                }

                function renderList() {
                    const query = normalizeSearch(search.value);
                    if (query) {
                        const plate = /^\d{1,2}$/.test(query) ? query.padStart(2, '0') : null;
                        const results = [];
                        provinces.forEach(province => {
                            const provinceMatch = plate ? province.plaka === plate : province.search.includes(query);
                            province.districts.forEach(district => {
                                if (provinceMatch || (!plate && district.search.includes(query))) results.push(district);
                            });
                        });
                        list.innerHTML = results.length
                            ? results.slice(0, MAX_SEARCH_RESULTS).map(district => districtItem(district, true)).join('')
                            : '<li class="tesbihat-place-empty">Aramanızla eşleşen il ya da ilçe bulunamadı.</li>';
                        return;
                    }
                    if (openProvince) {
                        list.innerHTML = `<li><button type="button" class="tesbihat-place-row is-back" data-place-back><i class="fa-solid fa-arrow-left" aria-hidden="true"></i><span class="tesbihat-place-name">Tüm iller</span></button></li>
                            <li class="tesbihat-place-group">${window.escapeHtml(openProvince.name)}</li>
                            ${openProvince.districts.map(district => districtItem(district, false)).join('')}`;
                        return;
                    }
                    list.innerHTML = provinces.map(province => `<li><button type="button" class="tesbihat-place-row" data-province="${window.escapeHtml(province.name)}">
                        <span class="tesbihat-place-plate">${window.escapeHtml(province.plaka)}</span>
                        <span class="tesbihat-place-name">${window.escapeHtml(province.name)}<small>${province.districts.length} ilçe</small></span>
                        <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                    </button></li>`).join('');
                }

                loadLocations().then(result => {
                    provinces = result;
                    const own = storedId(OWN_LOCATION_KEY);
                    if (own && own !== prayerLocationId()) {
                        const prayer = provinces.flatMap(province => province.districts).find(district => district.locationId === prayerLocationId());
                        if (prayer) {
                            follow.hidden = false;
                            follow.dataset.locationId = String(prayer.locationId);
                            follow.querySelector('span').textContent = `Tesbihat konumunu kullan · ${formatLocation(prayer)}`;
                        }
                    }
                    renderList();
                }).catch(error => {
                    console.warn('Konum listesi yüklenemedi:', error);
                    list.innerHTML = '<li class="tesbihat-place-empty">Konum listesi yüklenemedi. Lütfen daha sonra tekrar deneyin.</li>';
                });

                search.addEventListener('input', () => {
                    openProvince = null;
                    renderList();
                });
                list.addEventListener('click', event => {
                    const row = event.target.closest('.tesbihat-place-row');
                    if (!row) return;
                    if (row.hasAttribute('data-place-back')) {
                        openProvince = null;
                        renderList();
                        list.scrollIntoView({ block: 'start' });
                        return;
                    }
                    if (row.dataset.province) {
                        openProvince = provinces.find(province => province.name === row.dataset.province) || null;
                        renderList();
                        body.scrollTop = 0;
                        return;
                    }
                    const locationId = Number(row.dataset.locationId);
                    if (Number.isInteger(locationId) && locationId > 0) chooseLocation(locationId, close);
                });
                follow.addEventListener('click', () => chooseLocation(Number(follow.dataset.locationId), close));
                geo.addEventListener('click', async () => {
                    const detector = window.RoTaKipDeviceLocation;
                    if (!detector || !navigator.geolocation) {
                        ns.toast('Bu tarayıcı konum özelliğini desteklemiyor. Lütfen listeden seçin.', 'error');
                        return;
                    }
                    geo.disabled = true;
                    geo.querySelector('span').textContent = 'Konum alınıyor…';
                    try {
                        if (!await detector.ensureServiceEnabled()) return;
                        const { location } = await detector.detect();
                        await chooseLocation(location.locationId, close);
                    } catch (error) {
                        console.warn('İmsakiye için konum bulunamadı:', error);
                        ns.toast(error?.name === 'OutsideTurkeyError'
                            ? 'Şimdilik yalnızca Türkiye\'deki konumlar destekleniyor. Lütfen listeden seçin.'
                            : error?.code === 1
                                ? 'Konum izni verilmedi. Lütfen listeden seçin.'
                                : 'Konumunuz belirlenemedi. Lütfen listeden seçin.', 'error');
                    } finally {
                        if (geo.isConnected) {
                            geo.disabled = false;
                            geo.querySelector('span').textContent = 'Konumumu kullan';
                        }
                    }
                });
            }
        });
    }

    function bindEvents() {
        const { prev, next, todayButton, locationButton, status } = state.elements;
        prev.addEventListener('click', () => changeMonth(-1));
        next.addEventListener('click', () => changeMonth(1));
        todayButton.addEventListener('click', () => {
            state.month = istanbulNow().monthKey;
            render({ scroll: true });
        });
        locationButton.addEventListener('click', openLocationSheet);
        status.addEventListener('click', event => {
            if (event.target.closest('[data-imsakiye-retry]')) render();
        });
        // Tesbihat'ta konum değişince (imsakiyeye özel konum seçilmemişse) tablo da o konuma geçer.
        window.addEventListener(PRAYER_LOCATION_EVENT, () => {
            if (storedId(OWN_LOCATION_KEY) === prayerLocationId()) removeOwnLocation();
            if (state.visible) render();
            else state.rendered = null;
        });
    }

    ns.imsakiye = {
        init() {
            state.elements = queryElements();
            if (!state.elements.view) return;
            bindEvents();
        },
        show() {
            if (!state.elements?.view) return undefined;
            state.visible = true;
            const current = istanbulNow().monthKey;
            if (!state.month) state.month = current;
            window.clearInterval(state.clock);
            // Şimdiki vakit vurgusu vakit girince kayar; gün dönünce bugünün satırı değişir.
            state.clock = window.setInterval(() => {
                if (state.visible && state.rendered) markCurrent();
            }, 30000);
            // İlk açılışta bugüne kaydırılmaz; kaydırma yalnız "Bugüne dön" ve konum seçiminde yapılır.
            return render();
        },
        hide() {
            state.visible = false;
            window.clearInterval(state.clock);
            state.clock = 0;
        }
    };
})();
