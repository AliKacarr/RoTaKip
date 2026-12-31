// ==================== Sayfam › Zinciri Kırma paneli ====================
// Profil kartındaki giriş serisi rozetine (.sayfam-profile-streak) ya da webdeki seri kutusuna dokununca alttan açılır:
// hesabın giriş serisi, en uzun seri, son 7 günün zinciri, bir söz, "Her gün ilk açılışta göster" anahtarı ve
// kitaplıkta kaldığı yere dönen düğme. Veri POST /api/account/login-streak yanıtıdır (sayfam.js verir):
//   { streak, longest, days: ['YYYY-MM-DD', …], today }
// Anahtar, günün ilk Sayfam açılışındaki "Hoş geldin" bildirimini açıp kapatır (varsayılan açık).
(function () {
    if (window.RoTaKipSayfamStreak) return;

    // "Her gün ilk açılışta göster": günün ilk Sayfam açılışındaki "Hoş geldin" giriş serisi bildirimi (sayfam.js).
    // Varsayılan açıktır; kapatılınca '0' yazılır.
    const DAILY_KEY = 'rotakip:sayfam:streak-daily';
    const POSITIONS_KEY = 'rotakip:books:positions';
    const BOOK_LIST_KEY = 'rotakip:books:list';
    const LIBRARY_PATH = '/kitaplik';
    const WEEKDAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
    const QUOTE = 'Oku, oku, her gün oku. Okudukça oku ki, ruhun nur-u İlâhî ile parlasın. Kalbin nur-u Kur’an’la temizlensin. Aklın nur-u İslâmla işlesin ve yükselsin';
    let openSheet = null;

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }

    function readStorage(key) {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;
        }
    }

    function writeStorage(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch {
            // Gizli sekme: tercih yalnız bu oturumda kalır.
        }
    }

    function readJson(key, fallback) {
        try {
            return JSON.parse(readStorage(key)) ?? fallback;
        } catch {
            return fallback;
        }
    }

    function isDaily() {
        return readStorage(DAILY_KEY) !== '0';
    }

    function number(value) {
        return (Number(value) || 0).toLocaleString('tr-TR');
    }

    // ---------- Tarih ----------
    function shiftDateKey(dateKey, days) {
        const date = new Date(`${dateKey}T12:00:00Z`);
        date.setUTCDate(date.getUTCDate() + days);
        return date.toISOString().slice(0, 10);
    }

    function weekdayLabel(dateKey) {
        return WEEKDAYS[new Date(`${dateKey}T12:00:00Z`).getUTCDay()];
    }

    // ---------- Okumaya devam (kitaplıkta kaldığı yer) ----------
    function positiveInt(value) {
        const parsed = Number(value);
        return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
    }

    function sectionTitleAt(book, page) {
        let title = '';
        (book.toc || []).forEach(item => {
            if (item.level === 1 && item.page <= page) title = item.title;
        });
        return title;
    }

    // En son kaldığı kitap: { subtitle, href } (kayıt ya da kitap listesi yoksa null).
    function continueTarget() {
        const positions = readJson(POSITIONS_KEY, {});
        const books = readJson(BOOK_LIST_KEY, {}).books;
        if (!positions || typeof positions !== 'object' || !Array.isArray(books)) return null;
        let best = null;
        books.forEach(book => {
            const saved = book && typeof book.slug === 'string' && book.title ? positions[book.slug] : null;
            if (!saved) return;
            const at = Number(saved.at) || 0;
            if (!best || at > best.at) best = { book, saved, at };
        });
        if (!best) return null;
        const { book, saved } = best;
        const params = new URLSearchParams({ kitap: book.slug });
        let where = '';
        if (book.kind === 'kuran' && positiveInt(saved.sure)) {
            params.set('sure', String(saved.sure));
            if (positiveInt(saved.ayet)) params.set('ayet', String(saved.ayet));
            where = positiveInt(saved.ayet) ? `${saved.sure}. sure, ${saved.ayet}. ayet` : `${saved.sure}. sure`;
        } else if (positiveInt(saved.page)) {
            params.set('sayfa', String(saved.page));
            if ((book.unit === 'vakit' || book.kind === 'evrad') && positiveInt(saved.step)) params.set('adim', String(saved.step));
            if (book.unit === 'sayfa') where = `s. ${saved.page}`;
            else where = sectionTitleAt(book, saved.page) || (book.unit === 'vakit' ? `${saved.page}. vakit` : `Bölüm ${saved.page}`);
        }
        return { subtitle: where ? `${book.title} · ${where}` : book.title, href: `${LIBRARY_PATH}?${params.toString()}` };
    }

    // ---------- Çizim ----------
    function weekHtml(today, loginDays) {
        const items = [];
        for (let offset = 6; offset >= 0; offset--) {
            const date = shiftDateKey(today, -offset);
            const isToday = offset === 0;
            const counted = loginDays.has(date);
            // Komşusu da sayılan gün, o taraftaki çizgisini komşusununkiyle birleştirir (zincir); diğerlerinde arada boşluk kalır.
            const linkedPrev = counted && offset < 6 && loginDays.has(shiftDateKey(date, -1));
            const linkedNext = counted && offset > 0 && loginDays.has(shiftDateKey(date, 1));
            const classes = ['sayfam-streak-day', isToday && 'is-today', counted && 'is-done', linkedPrev && 'is-linked-prev', linkedNext && 'is-linked-next'];
            items.push(`
                <li class="${classes.filter(Boolean).join(' ')}">
                    <span class="sayfam-streak-day-name">${isToday ? 'Bugün' : weekdayLabel(date)}</span>
                    <span class="sayfam-streak-dot-wrap">
                        <span class="sayfam-streak-dot" role="img" aria-label="${escapeHtml(`${isToday ? 'Bugün' : weekdayLabel(date)}: ${counted ? 'giriş yaptınız' : 'giriş yok'}`)}"><i class="fa-solid fa-fire" aria-hidden="true"></i></span>
                    </span>
                </li>`);
        }
        return `<ol class="sayfam-streak-week">${items.join('')}</ol>`;
    }

    function statusHtml(countedToday) {
        return countedToday
            ? '<p class="sayfam-streak-status is-done"><i class="fa-solid fa-check" aria-hidden="true"></i><span>Bugünkü girişiniz serinize eklendi.</span></p>'
            : '<p class="sayfam-streak-status is-waiting"><i class="fa-regular fa-clock" aria-hidden="true"></i><span>Bugün henüz sayılmadı. Serinizi sürdürün.</span></p>';
    }

    function contentHtml(data) {
        if (!data) return '<p class="sayfam-streak-message">Giriş seriniz şu an alınamadı. Biraz sonra yeniden deneyin.</p>';
        const streak = Math.max(0, Number(data.streak) || 0);
        const longest = Math.max(streak, Number(data.longest) || 0);
        const loginDays = new Set(Array.isArray(data.days) ? data.days : []);
        const target = continueTarget();
        return `
            <div class="sayfam-streak-summary">
                <p class="sayfam-streak-hero">
                    <strong class="sayfam-streak-count">${number(streak)}</strong>
                    <span class="sayfam-streak-unit">gün</span>
                </p>
                <p class="sayfam-streak-lead">${streak > 0 ? 'aralıksız giriş yapıyorsunuz' : 'yeni bir seri başlatın'}</p>
                <p class="sayfam-streak-best">En uzun seriniz: ${number(longest)} gün</p>
            </div>
            ${statusHtml(loginDays.has(data.today))}
            ${weekHtml(data.today, loginDays)}
            <blockquote class="sayfam-streak-quote">${escapeHtml(QUOTE)}</blockquote>
            <div class="sayfam-streak-daily">
                <span id="sayfamStreakDailyLabel">Her gün ilk açılışta göster</span>
                <button type="button" class="sayfam-streak-switch" role="switch" aria-checked="${isDaily()}" aria-labelledby="sayfamStreakDailyLabel" data-streak-daily><span aria-hidden="true"></span></button>
            </div>
            <button type="button" class="sayfam-streak-continue" data-streak-continue${target ? ` data-href="${escapeHtml(target.href)}"` : ''}>
                <strong>${target ? 'Okumaya devam' : 'Okumaya başla'}</strong>
                <small>${escapeHtml(target ? target.subtitle : 'Kitaplık')}</small>
            </button>`;
    }

    // ---------- Panel ----------
    function bind(sheet) {
        sheet.body.addEventListener('click', event => {
            const toggle = event.target.closest('[data-streak-daily]');
            if (toggle) {
                const next = toggle.getAttribute('aria-checked') !== 'true';
                toggle.setAttribute('aria-checked', String(next));
                writeStorage(DAILY_KEY, next ? '1' : '0');
                return;
            }
            const button = event.target.closest('[data-streak-continue]');
            if (!button) return;
            const href = button.dataset.href || LIBRARY_PATH;
            sheet.close();
            if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(href);
            else window.location.href = href;
        });
    }

    // data yoksa `pending` (veriyi döndüren söz) beklenir; o sürede "Yükleniyor…" görünür.
    function open(data, pending = null) {
        if (!window.RoTaKipBottomSheet || openSheet) return;
        const sheet = window.RoTaKipBottomSheet.open({
            title: 'Zinciri Kırma',
            className: 'sayfam-sheet sayfam-streak-sheet',
            content: '<div class="sayfam-streak"></div>',
            onClose: () => { openSheet = null; }
        });
        openSheet = sheet;
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-link sayfam-streak-title-icon';
        icon.setAttribute('aria-hidden', 'true');
        sheet.element.querySelector('.rk-sheet-title')?.prepend(icon);
        bind(sheet);

        const root = sheet.body.querySelector('.sayfam-streak');
        const render = details => {
            root.innerHTML = contentHtml(details);
        };
        if (data || !pending) {
            render(data);
            return;
        }
        root.innerHTML = '<p class="sayfam-streak-message">Yükleniyor…</p>';
        Promise.resolve(pending).catch(() => null).then(details => {
            if (openSheet === sheet) render(details);
        });
    }

    window.RoTaKipSayfamStreak = { open, isDaily };
})();
