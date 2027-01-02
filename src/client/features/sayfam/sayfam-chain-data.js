// ==================== Sayfam › Zinciri Kırma: kayıt ve kurallar ====================
// Kişinin gruplardan bağımsız alışkanlıkları ve yaptığı günler. Kayıt `rotakip:zincir` anahtarındadır ve girişli hesaba
// eşitlenir (shared/account-sync.js); gruplarda ve yönetimde görünmez. Ekran: sayfam-chain.js, resimler: sayfam-chain-shapes.js.
//   habits: [{ id, name, icon, color, shape, createdOn }]
//   days: { <id>: { 'YYYY-MM': [gün, …] } }
// `at` / `savedAt` adları bilerek kullanılmaz: ilk girişteki birleştirme onları taşıyan kaydı bütünüyle yenisiyle
// değiştirir, bu biçimde ise iki cihazın günleri toplanır.
// Kuralı resim belirler: 'week' resimde haftada WEEK_GOAL gün yeter, 'day' resimde her gün gerekir.
// Gün İstanbul'a göre gece yarısı değişir, hafta pazartesi başlar.
(function () {
    if (window.RoTaKipChainData) return;

    const STORAGE_KEY = 'rotakip:zincir';
    const CHANGE_EVENT = 'rotakip:chain-changed';
    const DAY_MS = 86400000;
    const WEEK_GOAL = 4;
    const MAX_HABITS = 10;
    const NAME_MAX = 40;

    // Seçim ekranındaki sıra: ilk bakışta anlaşılandan alışılmadığa. İlki yeni alışkanlıkta seçili gelir;
    // kuralı farklı olan Sonsuzluk sondadır.
    const SHAPES = Object.freeze([
        { key: 'tablo', name: 'Tablo', rule: 'day' },
        { key: 'on-uc-ay', name: '13 aylı takvim', rule: 'day' },
        { key: 'boncuk', name: 'Boncuk dizisi', rule: 'day' },
        { key: 'kivrilan', name: 'Kıvrılan zincir', rule: 'day' },
        { key: 'sarmal', name: 'Sarmal', rule: 'day' },
        { key: 'yelpaze', name: 'Yelpaze', rule: 'day' },
        { key: 'girdap', name: 'Girdap', rule: 'day' },
        { key: 'petek', name: 'Petek', rule: 'day' },
        { key: 'zaman-haritasi', name: 'Zaman haritası', rule: 'day' },
        { key: 'hayat-agaci', name: 'Hayat ağacı', rule: 'day' },
        { key: 'sonsuzluk', name: 'Sonsuzluk', rule: 'week' }
    ].map(Object.freeze));

    // Dolu halkanın üstündeki sayı beyazdır; renkler buna yetecek kadar koyudur.
    const COLORS = Object.freeze(['#d9730d', '#1a71ff', '#15803d', '#7c3aed', '#db2777', '#0f766e', '#dc2626', '#475569']);
    const ICONS = Object.freeze([
        'book-open', 'book-quran', 'hands-praying', 'mosque', 'person-walking', 'dumbbell', 'glass-water', 'bed',
        'pen', 'language', 'brain', 'seedling', 'heart', 'music', 'broom', 'ban-smoking'
    ]);

    const dateFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit'
    });

    const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    const isHabitId = value => typeof value === 'string' && /^h[a-z0-9]{4,30}$/.test(value);
    const isMonthKey = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
    const pad = value => String(value).padStart(2, '0');

    // ---------- Tarih ----------
    function today() {
        return dateFormatter.format(new Date(Date.now()));
    }

    function addDays(dateKey, delta) {
        return new Date(Date.parse(`${dateKey}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10);
    }

    // Pazartesi 0 … pazar 6.
    function weekday(dateKey) {
        return (new Date(`${dateKey}T00:00:00Z`).getUTCDay() + 6) % 7;
    }

    function weekStart(dateKey) {
        return addDays(dateKey, -weekday(dateKey));
    }

    function monthLength(monthKey) {
        const [year, month] = monthKey.split('-').map(Number);
        return new Date(Date.UTC(year, month, 0)).getUTCDate();
    }

    // ---------- Kayıt ----------
    function normalizeHabit(raw) {
        if (!isObject(raw) || !isHabitId(raw.id)) return null;
        const name = String(raw.name ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
        if (!name) return null;
        return {
            id: raw.id,
            name,
            icon: ICONS.includes(raw.icon) ? raw.icon : ICONS[0],
            color: COLORS.includes(raw.color) ? raw.color : COLORS[0],
            shape: SHAPES.some(shape => shape.key === raw.shape) ? raw.shape : SHAPES[0].key,
            createdOn: /^\d{4}-\d{2}-\d{2}$/.test(raw.createdOn) ? raw.createdOn : today()
        };
    }

    function normalizeDays(raw) {
        const months = {};
        if (!isObject(raw)) return months;
        Object.keys(raw).filter(isMonthKey).sort().forEach(monthKey => {
            const length = monthLength(monthKey);
            const list = Array.isArray(raw[monthKey]) ? raw[monthKey] : [];
            const days = [...new Set(list)].filter(day => Number.isInteger(day) && day >= 1 && day <= length).sort((a, b) => a - b);
            if (days.length) months[monthKey] = days;
        });
        return months;
    }

    // Silinen alışkanlığın günleri de düşer. Sayı sınırı burada uygulanmaz: iki cihazın birleşen kaydından bir şey silinmesin.
    function normalize(raw) {
        const state = { habits: [], days: {} };
        (Array.isArray(raw?.habits) ? raw.habits : []).forEach(item => {
            const habit = normalizeHabit(item);
            if (!habit || state.habits.some(existing => existing.id === habit.id)) return;
            state.habits.push(habit);
            state.days[habit.id] = normalizeDays(raw.days?.[habit.id]);
        });
        return state;
    }

    function load() {
        try {
            return normalize(JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null'));
        } catch (_error) {
            return normalize(null);
        }
    }

    // Her değişiklikte kayıt yeniden okunur: başka sekmenin ya da hesaptan inen kaydın üstüne eski hâli yazılmaz.
    // Kaydedilemezse false döner.
    function update(change) {
        const state = load();
        change(state);
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalize(state)));
        } catch (_error) {
            return false;
        }
        window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
        return true;
    }

    function subscribe(listener) {
        window.addEventListener(CHANGE_EVENT, listener);
        // Başka sekmede işlenen ya da hesaptan inen kayıt; çıkışta kayıt silinir.
        window.addEventListener('storage', event => {
            if (event.key === STORAGE_KEY || event.key === null) listener();
        });
    }

    function createHabit(fields) {
        const id = `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`;
        return normalizeHabit({ ...fields, id, createdOn: today() });
    }

    // ---------- Günler ----------
    function isMarked(state, id, dateKey) {
        return Boolean(state.days[id]?.[dateKey.slice(0, 7)]?.includes(Number(dateKey.slice(8))));
    }

    // Gelecek gün işaretlenmez.
    function setMarked(state, id, dateKey, marked) {
        if (!state.habits.some(habit => habit.id === id) || dateKey > today()) return;
        const months = state.days[id] ||= {};
        const monthKey = dateKey.slice(0, 7);
        const day = Number(dateKey.slice(8));
        const rest = (months[monthKey] || []).filter(item => item !== day);
        months[monthKey] = marked ? [...rest, day].sort((a, b) => a - b) : rest;
    }

    // Yapılan günler, eskiden yeniye.
    function dateKeys(state, id) {
        const months = state.days[id] || {};
        return Object.keys(months).sort().flatMap(monthKey => months[monthKey].map(day => `${monthKey}-${pad(day)}`));
    }

    // Haftanın pazartesisi → o hafta yapılan gün sayısı.
    function weekCounts(dates) {
        const counts = new Map();
        dates.forEach(dateKey => {
            const monday = weekStart(dateKey);
            counts.set(monday, (counts.get(monday) || 0) + 1);
        });
        return counts;
    }

    // ---------- Seri ----------
    // `done`: tamamlanan günler (ya da haftaların pazartesileri), `current`: içinde bulunulan gün (hafta), `step`: aradaki gün
    // sayısı. İçinde bulunulan gün (hafta) daha tamamlanmadıysa seri bozulmuş sayılmaz, bir öncekinden sayılır.
    function streakOf(done, current, step) {
        const set = new Set(done);
        let cursor = set.has(current) ? current : addDays(current, -step);
        let streak = 0;
        while (set.has(cursor)) {
            streak += 1;
            cursor = addDays(cursor, -step);
        }
        let longest = 0;
        let run = 0;
        let previous = null;
        done.forEach(key => {
            run = previous && addDays(previous, step) === key ? run + 1 : 1;
            longest = Math.max(longest, run);
            previous = key;
        });
        return { streak, longest };
    }

    function ruleOf(shapeKey) {
        return SHAPES.find(shape => shape.key === shapeKey)?.rule || 'day';
    }

    // Seri, 'week' resimde hafta; 'day' resimde gün sayısıdır.
    function statsOf(state, habit, todayKey = today()) {
        const dates = dateKeys(state, habit.id).filter(dateKey => dateKey <= todayKey);
        const rule = ruleOf(habit.shape);
        const counts = weekCounts(dates);
        const monday = weekStart(todayKey);
        const chain = rule === 'week'
            ? streakOf([...counts].filter(([, count]) => count >= WEEK_GOAL).map(([key]) => key).sort(), monday, 7)
            : streakOf(dates, todayKey, 1);
        return {
            ...chain,
            rule,
            unit: rule === 'week' ? 'hafta' : 'gün',
            weekCount: counts.get(monday) || 0,
            monthCount: dates.filter(dateKey => dateKey.startsWith(todayKey.slice(0, 7))).length,
            yearCount: dates.filter(dateKey => dateKey.startsWith(todayKey.slice(0, 4))).length,
            doneToday: dates[dates.length - 1] === todayKey
        };
    }

    // Bir günün resimde bulunduğu yıl: haftalık resimde hafta, pazartesisinin yılına aittir.
    function pictureYear(shapeKey, dateKey) {
        return Number((ruleOf(shapeKey) === 'week' ? weekStart(dateKey) : dateKey).slice(0, 4));
    }

    window.RoTaKipChainData = Object.freeze({
        STORAGE_KEY, WEEK_GOAL, MAX_HABITS, NAME_MAX, SHAPES, COLORS, ICONS,
        today, addDays, weekday, weekStart, monthLength,
        normalize, load, update, subscribe, createHabit,
        isMarked, setMarked, dateKeys, weekCounts, ruleOf, statsOf, pictureYear
    });
})();
