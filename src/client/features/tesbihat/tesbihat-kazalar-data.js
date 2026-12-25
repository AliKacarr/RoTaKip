// Tesbihat › Araçlar › Kazalar'ın kayıt işlemleri ve borç hesabı (DOM'suz; birim testi: tests/unit/client/kazalar.test.js).
// Kayıt biçimi (`rotakip:kazalar`, hesaba eşitlenir):
//   counts: { <kaza>: kalan }          yalnız sıfırdan büyükler (ilk girişte boş kayıt ötekinin sayısını ezmesin)
//   done:   { <kaza>: { 'YYYY-MM': kılınan } }   istatistikler; geçmiş kısalsa da eksilmez
//   log:    [{ id, key, type, delta, at }]       en yeni başta, en çok LOG_LIMIT kayıt
//   custom: [{ id, name }]             kullanıcının eklediği kazalar
(function () {
    const ns = window.RoTaKipTesbihat = window.RoTaKipTesbihat || {};

    const DAY_MS = 86400000;
    const DAYS_PER_YEAR = 365.25;
    const DAYS_PER_MONTH = DAYS_PER_YEAR / 12;
    const RAMADAN_DAYS = 30;
    const MAX_COUNT = 99999;
    const LOG_LIMIT = 400;
    const CUSTOM_LIMIT = 10;
    const NAME_MAX = 30;
    // Art arda dokunuşlar geçmişte tek satırda toplanır; bu süre içindeki ters dokunuş yanlış dokunuşu düzeltir.
    const MERGE_MS = 60000;
    const LOG_TYPES = Object.freeze(['done', 'add', 'set', 'calc']);

    const PRAYERS = Object.freeze([
        { key: 'sabah', name: 'Sabah', unit: 'vakit' },
        { key: 'ogle', name: 'Öğle', unit: 'vakit' },
        { key: 'ikindi', name: 'İkindi', unit: 'vakit' },
        { key: 'aksam', name: 'Akşam', unit: 'vakit' },
        { key: 'yatsi', name: 'Yatsı', unit: 'vakit' },
        { key: 'vitir', name: 'Vitir', unit: 'vakit' }
    ].map(Object.freeze));
    const FAST = Object.freeze({ key: 'oruc', name: 'Oruç', unit: 'gün' });

    const dateFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit'
    });

    function dateKey(at) {
        const parts = Object.fromEntries(dateFormatter.formatToParts(new Date(at)).map(part => [part.type, part.value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
    }

    const monthKey = at => dateKey(at).slice(0, 7);
    const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

    function toCount(value) {
        const number = Math.trunc(Number(value));
        return Number.isFinite(number) ? Math.min(MAX_COUNT, Math.max(0, number)) : 0;
    }

    const cleanName = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

    function emptyState() {
        return { counts: {}, done: {}, log: [], custom: [] };
    }

    function normalize(raw) {
        const state = emptyState();
        if (!isObject(raw)) return state;
        if (Array.isArray(raw.custom)) {
            raw.custom.forEach(item => {
                const name = cleanName(item?.name);
                if (!name || !/^k-[a-z0-9]+$/.test(item.id) || state.custom.some(other => other.id === item.id)) return;
                state.custom.push({ id: item.id, name });
            });
        }
        const keys = new Set(items(state).map(item => item.key));
        if (isObject(raw.counts)) {
            keys.forEach(key => {
                const count = toCount(raw.counts[key]);
                if (count) state.counts[key] = count;
            });
        }
        if (isObject(raw.done)) {
            keys.forEach(key => {
                if (!isObject(raw.done[key])) return;
                Object.entries(raw.done[key]).forEach(([month, value]) => {
                    const count = toCount(value);
                    if (/^\d{4}-\d{2}$/.test(month) && count) (state.done[key] ||= {})[month] = count;
                });
            });
        }
        if (Array.isArray(raw.log)) {
            state.log = raw.log
                .filter(entry => isObject(entry) && keys.has(entry.key) && LOG_TYPES.includes(entry.type)
                    && Number.isInteger(entry.delta) && entry.delta !== 0 && Number.isFinite(entry.at))
                .map(({ id, key, type, delta, at }) => ({ id: String(id), key, type, delta, at }))
                .sort((a, b) => b.at - a.at)
                .slice(0, LOG_LIMIT);
        }
        return state;
    }

    // Ekrandaki sıra: altı vakit, oruç, kullanıcının ekledikleri.
    function items(state) {
        return [...PRAYERS, FAST, ...state.custom.map(item => ({ key: item.id, name: item.name, unit: 'adet', custom: true }))];
    }

    const countOf = (state, key) => state.counts[key] || 0;
    const newId = at => `${at.toString(36)}${Math.random().toString(36).slice(2, 7)}`;

    function setCount(state, key, value) {
        const count = toCount(value);
        if (count) state.counts[key] = count;
        else delete state.counts[key];
    }

    function addDone(state, key, month, amount) {
        const months = state.done[key] ||= {};
        const total = Math.max(0, (months[month] || 0) + amount);
        if (total) months[month] = total;
        else delete months[month];
        if (!Object.keys(months).length) delete state.done[key];
    }

    function addLog(state, key, type, delta, at) {
        state.log.unshift({ id: newId(at), key, type, delta, at });
        if (state.log.length > LOG_LIMIT) state.log.length = LOG_LIMIT;
    }

    // step -1: bir kaza kılındı/tutuldu; +1: borca bir kaza eklendi. Değişiklik yoksa false döner.
    function step(state, key, delta, now = Date.now()) {
        const count = countOf(state, key);
        if ((delta < 0 && count === 0) || (delta > 0 && count >= MAX_COUNT)) return false;
        const last = state.log.find(entry => entry.key === key);
        const mergeable = last && (last.type === 'done' || last.type === 'add')
            && now >= last.at && now - last.at < MERGE_MS && monthKey(last.at) === monthKey(now);
        const type = mergeable ? last.type : (delta < 0 ? 'done' : 'add');
        setCount(state, key, count + delta);
        if (type === 'done') addDone(state, key, monthKey(now), -delta);
        if (!mergeable) {
            addLog(state, key, type, delta, now);
            return true;
        }
        state.log.splice(state.log.indexOf(last), 1);
        last.delta += delta;
        last.at = now;
        if (last.delta) state.log.unshift(last);
        return true;
    }

    // Kalan sayıyı doğrudan belirler (elle düzenleme ya da hesaplama); kılınanlara sayılmaz.
    function setTo(state, key, value, type = 'set', now = Date.now()) {
        const delta = toCount(value) - countOf(state, key);
        if (!delta) return false;
        setCount(state, key, value);
        addLog(state, key, type, delta, now);
        return true;
    }

    // Geçmişteki bir kaydı geri alır: sayı ve kılınanlar o kayıt hiç olmamış gibi düzelir.
    function revert(state, id) {
        const index = state.log.findIndex(entry => entry.id === id);
        if (index < 0) return false;
        const [entry] = state.log.splice(index, 1);
        setCount(state, entry.key, countOf(state, entry.key) - entry.delta);
        if (entry.type === 'done') addDone(state, entry.key, monthKey(entry.at), entry.delta);
        return true;
    }

    // Dönen değer: { item } ya da kullanıcıya gösterilecek { error }.
    function addCustom(state, rawName, now = Date.now()) {
        const name = cleanName(rawName);
        if (!name) return { error: 'Kaza adını yazın.' };
        if (state.custom.length >= CUSTOM_LIMIT) return { error: `En fazla ${CUSTOM_LIMIT} kaza ekleyebilirsiniz.` };
        const lower = name.toLocaleLowerCase('tr-TR');
        if (items(state).some(item => item.name.toLocaleLowerCase('tr-TR') === lower)) return { error: 'Bu adda bir kaza zaten var.' };
        const item = { id: `k-${newId(now)}`, name };
        state.custom.push(item);
        return { item };
    }

    function removeCustom(state, key) {
        state.custom = state.custom.filter(item => item.id !== key);
        state.log = state.log.filter(entry => entry.key !== key);
        delete state.counts[key];
        delete state.done[key];
    }

    function isEmpty(state) {
        return !state.log.length && !state.custom.length && !Object.keys(state.counts).length && !Object.keys(state.done).length;
    }

    const sum = values => values.reduce((total, value) => total + value, 0);
    const doneOf = (state, key, prefix = '') => sum(Object.entries(state.done[key] || {})
        .filter(([month]) => month.startsWith(prefix)).map(([, value]) => value));
    const prayerDone = (state, prefix) => sum(PRAYERS.map(item => doneOf(state, item.key, prefix)));
    const prayerDebt = state => sum(PRAYERS.map(item => countOf(state, item.key)));

    // Namaz istatistikleri vakit sayısıdır; oruç ve eklenen kazaların birimi farklı olduğu için ayrı listelenir.
    function stats(state, now = Date.now()) {
        const month = monthKey(now);
        const years = new Set(PRAYERS.flatMap(item => Object.keys(state.done[item.key] || {}).map(key => key.slice(0, 4))));
        return {
            total: prayerDone(state),
            year: prayerDone(state, month.slice(0, 4)),
            month: prayerDone(state, month),
            byYear: [...years].sort().reverse().map(year => ({ label: year, value: prayerDone(state, year) })),
            byPrayer: PRAYERS.map(item => ({ label: item.name, value: doneOf(state, item.key) })),
            others: items(state).slice(PRAYERS.length)
                .map(item => ({ label: item.name, unit: item.unit, value: doneOf(state, item.key), left: countOf(state, item.key) }))
        };
    }

    // 'YYYY-MM-DD' → gün numarası; geçersiz tarihte null.
    function dayNumber(value) {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
        if (!match) return null;
        const [year, month, day] = match.slice(1).map(Number);
        const date = new Date(Date.UTC(year, month - 1, day));
        return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.getTime() / DAY_MS : null;
    }

    // Tahminî borç. input: { gender: 'erkek'|'kadin', madhab: 'hanefi'|'safii', startMode: 'age'|'date', birthDate, age,
    // pubertyDate, regularDate (boş: henüz başlamadı), years, months, hayiz (ayda gün), nifas (toplam gün), ramadans }.
    // Kesirler borcun aleyhine değil ihtiyata göre yuvarlanır (düşülen günler aşağı).
    // Dönen: { days, vitir, fast, total } ya da { missing: true } (tarih girilmemiş) ya da { error }.
    function calculate(input, today = dateKey(Date.now())) {
        const fast = Math.min(MAX_COUNT, toCount(input.ramadans) * RAMADAN_DAYS);
        const byAge = input.startMode === 'age';
        const todayDay = dayNumber(today);
        let start = dayNumber(byAge ? input.birthDate : input.pubertyDate);
        if (start === null || (byAge && !toCount(input.age))) {
            return fast ? { days: 0, vitir: 0, fast, total: 0 } : { missing: true };
        }
        if (start > todayDay) return { error: byAge ? 'Doğum tarihi bugünden sonra olamaz.' : 'Bulûğ tarihi bugünden sonra olamaz.' };
        if (byAge) {
            const birth = new Date(start * DAY_MS);
            start = Date.UTC(birth.getUTCFullYear() + toCount(input.age), birth.getUTCMonth(), birth.getUTCDate()) / DAY_MS;
            if (start > todayDay) return { error: 'Bulûğ yaşı bugünkü yaşınızdan büyük olamaz.' };
        }
        const end = input.regularDate ? dayNumber(input.regularDate) : todayDay;
        if (end === null || end > todayDay) return { error: 'Düzenli başladığınız tarih bugünden sonra olamaz.' };
        if (end < start) return { error: 'Düzenli başladığınız tarih bulûğdan önce olamaz.' };
        const regular = Math.floor(toCount(input.years) * DAYS_PER_YEAR + toCount(input.months) * DAYS_PER_MONTH);
        const missed = end - start - regular;
        if (missed < 0) return { error: 'Arada düzenli kıldığınız süre, toplam süreden uzun olamaz.' };
        const exempt = input.gender === 'kadin'
            ? Math.floor(missed / DAYS_PER_MONTH * Math.min(15, toCount(input.hayiz))) + toCount(input.nifas)
            : 0;
        const days = toCount(missed - exempt);
        const vitir = input.madhab === 'safii' ? 0 : days;
        return { days, vitir, fast, total: days * 5 + vitir };
    }

    // Hesabı takibe yazar: vakitler hesaplanan sayıyla değişir. Yalnız oruç hesaplandıysa namazlara, Ramazan
    // girilmediyse oruca dokunulmaz.
    function applyResult(state, result, now = Date.now()) {
        if (result.days) {
            PRAYERS.forEach(item => setTo(state, item.key, item.key === 'vitir' ? result.vitir : result.days, 'calc', now));
        }
        if (result.fast) setTo(state, FAST.key, result.fast, 'calc', now);
    }

    ns.kazaData = Object.freeze({
        PRAYERS, FAST, MAX_COUNT, NAME_MAX, CUSTOM_LIMIT,
        dateKey, emptyState, normalize, items, countOf, step, setTo, revert, addCustom, removeCustom, isEmpty,
        prayerDebt, stats, calculate, applyResult
    });
})();
