// ==================== 5te5 Namaz: kılınan vakitlerin kaydı ====================
// Tesbihat sekmesindeki düğme ve panel (features/tesbihat/tesbihat-namaz.js) ile Tesbihat okuyucuları (Kitaplık'taki kitap:
// features/articles/books.js, internetsiz okuyucu: features/tesbihat/tesbihat-reader.js) bu dosyayı paylaşır; `tesbihat` ve
// `articles` paketlerindedir, ikinci kopya kendini atlar.
// Kayıt `rotakip:namaz` anahtarındadır ve girişli hesaba eşitlenir (shared/account-sync.js). Grup ve yönetim sayfalarında gösterilmez.
//   auto: tesbihatın sonuna gelinince o vakit kılındı sayılsın mı (başta kapalı)
//   button: vaktin tesbihatının sonunda "kıldım" düğmesi dursun mu (başta açık)
//   days: { 'YYYY-MM-DD': { <vakit>: 'k' | 't' } }   k: elle, t: tesbihatla işaretlendi
// Gün gece yarısı değil imsakta değişir: imsaktan önceki yatsı bir önceki güne yazılır.
(function () {
    if (window.RoTaKipPrayerLog) return;

    const STORAGE_KEY = 'rotakip:namaz';
    const CHANGE_EVENT = 'rotakip:prayer-log-changed';
    const DAY_MS = 86400000;
    // Panelde gösterilen gün sayısı kadar kayıt tutulur (features/tesbihat/tesbihat-namaz.js); eskisi silinir.
    const KEEP_DAYS = 7;
    // Tesbihatı açıp hemen sonuna kaydırmak okumak sayılmaz.
    const MIN_READ_MS = 60000;
    const MARK_REFRESH_MS = 60000;
    const CONFETTI_COUNT = 70;
    const CONFETTI_MS = 3600;
    const CONFETTI_COLORS = ['#2b67c4', '#ffb400', '#2fb36d', '#ff6b6b', '#38b6ff'];
    // features/tesbihat/prayer-schedule.js ile aynı anahtar ve varsayılan (İstanbul merkez).
    const LOCATION_STORAGE_KEY = 'rotakip:prayer-location';
    const DEFAULT_LOCATION_ID = 9541;

    // `start`: vaktin girdiği saat (namaz vakitleri satırındaki alan). Sıra Tesbihat kitabının sayfa sırasıdır.
    const PRAYERS = Object.freeze([
        { key: 'sabah', name: 'Sabah', start: 'imsak' },
        { key: 'ogle', name: 'Öğle', start: 'ogle' },
        { key: 'ikindi', name: 'İkindi', start: 'ikindi' },
        { key: 'aksam', name: 'Akşam', start: 'aksam' },
        { key: 'yatsi', name: 'Yatsı', start: 'yatsi' }
    ].map(Object.freeze));

    const nowFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Istanbul',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    });

    const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    const isDateKey = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
    const isPrayed = mark => mark === 'k' || mark === 't';

    function istanbulNow(at = Date.now()) {
        const parts = Object.fromEntries(nowFormatter.formatToParts(new Date(at)).map(part => [part.type, part.value]));
        return {
            dateKey: `${parts.year}-${parts.month}-${parts.day}`,
            seconds: Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second)
        };
    }

    function addDays(dateKey, delta) {
        return new Date(Date.parse(`${dateKey}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10);
    }

    function toSeconds(value) {
        const [hours, minutes] = String(value || '').split(':').map(Number);
        return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 3600 + minutes * 60 : null;
    }

    // `row`: takvimdeki bugünün vakitleri. Dönen: namaz günü, vakti giren (`entered`) namaz sayısı,
    // içinde bulunulan vakit (güneş doğduktan öğleye kadar null). Vakitler bilinmiyorsa hiçbir namaz engellenmez.
    function locate(row, now) {
        const starts = row ? PRAYERS.map(prayer => toSeconds(row[prayer.start])) : [];
        const sunrise = toSeconds(row?.gunes);
        if (!row || sunrise === null || starts.includes(null)) {
            return { dateKey: now.dateKey, entered: PRAYERS.length, current: null, known: false };
        }
        const entered = starts.filter(start => now.seconds >= start).length;
        if (!entered) {
            return { dateKey: addDays(now.dateKey, -1), entered: PRAYERS.length, current: 'yatsi', known: true };
        }
        const sunIsUp = entered === 1 && now.seconds >= sunrise;
        return {
            dateKey: now.dateKey,
            entered,
            current: sunIsUp ? null : PRAYERS[entered - 1].key,
            known: true
        };
    }

    // ---------- Kayıt ----------
    function normalize(raw) {
        const state = { auto: raw?.auto === true, button: raw?.button !== false, days: {} };
        if (!isObject(raw?.days)) return state;
        // İmsaktan önce namaz günü dün olduğundan takvimde bir gün geriye daha bakılır.
        const today = istanbulNow().dateKey;
        const oldest = addDays(today, -KEEP_DAYS);
        Object.keys(raw.days).filter(key => isDateKey(key) && key >= oldest && key <= today).sort().forEach(dateKey => {
            const day = {};
            PRAYERS.forEach(({ key }) => {
                const value = raw.days[dateKey]?.[key];
                if (isPrayed(value)) day[key] = value;
            });
            if (Object.keys(day).length) state.days[dateKey] = day;
        });
        return state;
    }

    const markOf = (state, dateKey, prayer) => state.days[dateKey]?.[prayer] || null;

    function setMark(state, dateKey, prayer, mark) {
        const day = state.days[dateKey] ||= {};
        if (mark) day[prayer] = mark;
        else delete day[prayer];
        if (!Object.keys(day).length) delete state.days[dateKey];
    }

    function countDay(state, dateKey) {
        return PRAYERS.filter(({ key }) => isPrayed(markOf(state, dateKey, key))).length;
    }

    function load() {
        try {
            return normalize(JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null'));
        } catch (_error) {
            return normalize(null);
        }
    }

    function save(state) {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalize(state)));
        } catch (_error) {
            return false;
        }
        window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
        return true;
    }

    // Her değişiklikte kayıt yeniden okunur: başka sekmenin ya da hesaptan inen kaydın üstüne eski hâli yazılmaz.
    function update(change) {
        const state = load();
        change(state);
        return save(state);
    }

    function subscribe(listener) {
        window.addEventListener(CHANGE_EVENT, listener);
        // Başka sekmede işlenen ya da hesaptan inen kayıt (account-sync.js); çıkışta kayıt silinir.
        window.addEventListener('storage', event => {
            if (event.key === STORAGE_KEY || event.key === null) listener();
        });
    }

    // ---------- Kutlama ----------
    // Günün son vakti de işaretlenince konfeti yağar. Cihazda hareket azaltma açıksa çıkmaz.
    function celebrateIfComplete(dateKey) {
        if (countDay(load(), dateKey) !== PRAYERS.length) return false;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
        document.querySelector('.prayer-log-confetti')?.remove();
        const layer = document.createElement('div');
        layer.className = 'prayer-log-confetti';
        layer.setAttribute('aria-hidden', 'true');
        layer.innerHTML = Array.from({ length: CONFETTI_COUNT }, (_item, index) => {
            const left = (Math.random() * 100).toFixed(1);
            const delay = (Math.random() * 0.6).toFixed(2);
            const duration = (1.7 + Math.random() * 1.2).toFixed(2);
            return `<span style="left:${left}%;background:${CONFETTI_COLORS[index % CONFETTI_COLORS.length]};animation-delay:${delay}s;animation-duration:${duration}s"></span>`;
        }).join('');
        document.body.appendChild(layer);
        window.setTimeout(() => layer.remove(), CONFETTI_MS);
        return true;
    }

    // ---------- Tesbihatla işaretleme ----------
    // Tesbihat sekmesi açılmadan da (Kitaplık'tan açılan kitap) vakit bilinmelidir. Adres prayer-schedule.js ile aynıdır;
    // uygulamada internetsiz de yanıtlanır (public/offline-worker.js `prayerTimesUrl`).
    async function rowOf(dateKey, locationId) {
        const response = await fetch(`/api/prayer-times?locationId=${encodeURIComponent(locationId)}&days=31`, { headers: { Accept: 'application/json' } });
        if (!response.ok) return null;
        const payload = await response.json();
        return payload.times?.find(row => row.tarih === dateKey) || null;
    }

    let known = null; // { key, row }: son okunan günün vakitleri

    function dayOf(at) {
        const now = istanbulNow(at);
        const stored = Number.parseInt(window.localStorage.getItem(LOCATION_STORAGE_KEY), 10);
        const locationId = Number.isInteger(stored) && stored > 0 ? stored : DEFAULT_LOCATION_ID;
        return { now, locationId, key: `${now.dateKey}:${locationId}` };
    }

    // Vakitler bu gün için zaten okunduysa beklemeden konumu verir, yoksa null.
    function knownPosition(at = Date.now()) {
        const { now, key } = dayOf(at);
        return known?.key === key ? locate(known.row, now) : null;
    }

    async function positionAt(at = Date.now()) {
        const { now, locationId, key } = dayOf(at);
        if (known?.key !== key) {
            const row = await rowOf(now.dateKey, locationId);
            if (!row) return locate(null, now);
            known = { key, row };
        }
        return locate(known.row, now);
    }

    // Yalnız okunmaya başlandığı anda içinde bulunulan vakit işaretlenir; başka vaktin tesbihatını okumak bir şey değiştirmez.
    // Dönen: işaretlenecek namaz günü; işaretlenmeyecekse null.
    async function dayToMark(key, startedAt) {
        // Okurken düğmeye dokunan kendi kararını vermiştir: geri aldığı işaret yeniden konmaz.
        if (!PRAYERS.some(prayer => prayer.key === key) || !load().auto || touchedAt[key] >= startedAt) return null;
        let position = null;
        try {
            position = await positionAt(startedAt);
        } catch (error) {
            console.warn('Namaz vakitleri okunamadı, vakit işaretlenmedi:', error);
            return null;
        }
        return position.current === key && !markOf(load(), position.dateKey, key) ? position.dateKey : null;
    }

    async function completeTesbihat(key, startedAt) {
        const dateKey = await dayToMark(key, startedAt);
        if (!dateKey || !update(state => setMark(state, dateKey, key, 't'))) return;
        celebrateIfComplete(dateKey);
    }

    // Okuyucular metin kaydıkça `update(vakit)` çağırır; `isAtEnd` o vaktin metninin sonunun göründüğünü söyler.
    // Sona erken gelinirse süre dolunca yeniden bakılır; o arada vaktin sonundaki düğme geri sayar.
    function createTesbihatTracker(isAtEnd) {
        let current = null;
        let startedAt = 0;
        let timer = 0;
        let done = false;
        let waiting = null; // { key, endsAt }

        function stopWaiting() {
            window.clearTimeout(timer);
            timer = 0;
            if (waiting && countdown === waiting) {
                countdown = null;
                refreshMarks();
            }
            waiting = null;
        }

        async function wait(left) {
            timer = window.setTimeout(() => {
                stopWaiting();
                track(current);
            }, left);
            const item = waiting = { key: current, endsAt: startedAt + MIN_READ_MS };
            if (!await dayToMark(current, startedAt) || waiting !== item) return;
            countdown = item;
            refreshMarks();
        }

        function stop() {
            stopWaiting();
            current = null;
        }

        function track(key) {
            if (key !== current) {
                stop();
                current = key;
                startedAt = Date.now();
                done = false;
            }
            if (!current || done || timer || !isAtEnd()) return;
            const left = MIN_READ_MS - (Date.now() - startedAt);
            if (left > 0) {
                wait(left);
                return;
            }
            done = true;
            completeTesbihat(current, startedAt);
        }

        return { update: track, stop };
    }

    // ---------- Tesbihatın sonundaki "Öğle namazını kıldım" düğmesi ----------
    // Kendiliğinden işaretleme kapalıyken de görünür; tesbihatla işaretlenen vakit de burada görülür ve geri alınır.
    // Vakti girmemiş namazda ve panelden kapatılınca (`button`) gizlidir.
    let markTimer = 0;
    let countdown = null; // Süresi dolunca kendiliğinden işaretlenecek vakit: { key, endsAt }
    const touchedAt = {}; // Vakit düğmesine en son dokunulan an

    // Değişmeyen yazı yeniden yazılmaz: ekran okuyucu geri sayım boyunca aynı satırı tekrarlamasın.
    function setText(node, text) {
        if (node.textContent !== text) node.textContent = text;
    }

    function renderMark(element, position) {
        const { key, name } = PRAYERS.find(prayer => prayer.key === element.dataset.prayer);
        const state = load();
        const mark = markOf(state, position.dateKey, key);
        element.hidden = !state.button || (PRAYERS.findIndex(prayer => prayer.key === key) >= position.entered && !mark);
        element.classList.toggle('is-prayed', isPrayed(mark));
        element.querySelector('button').setAttribute('aria-pressed', String(isPrayed(mark)));
        const label = element.querySelector('b');
        label.dataset.widest = `${name} namazını kıldım`;
        setText(label, mark ? `${name} namazı kılındı` : label.dataset.widest);

        const total = MIN_READ_MS / 1000;
        const left = !mark && countdown?.key === key ? Math.min(total, Math.ceil((countdown.endsAt - Date.now()) / 1000)) : 0;
        const icon = element.querySelector('i');
        element.classList.toggle('is-counting', left > 0);
        icon.dataset.left = left > 0 ? left : '';
        // Halka bir sonraki saniyeye doğru akar (prayer-log.css), son saniyede tamamlanır.
        icon.style.setProperty('--prayer-log-fill', left > 0 ? `${(total - left + 1) / total * 100}%` : '0%');
        setText(element.querySelector('small'), '');
    }

    async function refreshMarks() {
        window.clearTimeout(markTimer);
        const elements = [...document.querySelectorAll('.prayer-log-mark')];
        if (!elements.length) return;
        // Vakitler okunamazsa (paneldeki gibi) hiçbir namaz engellenmez.
        const position = knownPosition() || await positionAt().catch(() => locate(null, istanbulNow()));
        elements.forEach(element => renderMark(element, position));
        // Okurken vakit girebilir ya da gün değişebilir.
        window.clearTimeout(markTimer);
        markTimer = window.setTimeout(refreshMarks, countdown ? 1000 : MARK_REFRESH_MS);
    }

    async function toggleMark(element) {
        const key = element.dataset.prayer;
        touchedAt[key] = Date.now();
        if (countdown?.key === key) countdown = null;
        const { dateKey } = knownPosition() || await positionAt().catch(() => locate(null, istanbulNow()));
        const prayed = !isPrayed(markOf(load(), dateKey, key));
        if (!update(state => setMark(state, dateKey, key, prayed ? 'k' : null))) {
            element.querySelector('small').textContent = 'Kaydedilemedi. Tarayıcınızın depolama alanı kapalı ya da dolu olabilir.';
            return;
        }
        if (prayed) celebrateIfComplete(dateKey);
    }

    function createMarkButton(key) {
        const element = document.createElement('div');
        element.className = 'prayer-log-mark';
        element.dataset.prayer = key;
        element.hidden = true;
        element.innerHTML = '<button type="button"><i class="fa-solid fa-check" aria-hidden="true"></i><b></b></button><small role="status"></small>';
        element.querySelector('button').addEventListener('click', () => toggleMark(element));
        // Vakitler biliniyorsa hemen çizilir: sonradan belirip okunan metni kaydırmasın.
        const position = knownPosition();
        if (position) renderMark(element, position);
        window.clearTimeout(markTimer);
        markTimer = window.setTimeout(refreshMarks, 0);
        return element;
    }

    subscribe(refreshMarks);

    window.RoTaKipPrayerLog = Object.freeze({
        PRAYERS, STORAGE_KEY,
        istanbulNow, addDays, locate,
        KEEP_DAYS, normalize, load, update, subscribe,
        markOf, setMark, countDay, isPrayed,
        celebrateIfComplete, createTesbihatTracker, createMarkButton
    });
})();
