// Tesbihat › 5te5 Namaz: üst menüdeki halka düğme (içinde kılınan sayısı) ve kılınan vakitlerin işaretlendiği panel.
// Kayıt, gün ve vakit hesabı ile tesbihatla işaretleme shared/prayer-log.js'tedir.
(function () {
    const ns = window.RoTaKipTesbihat;
    const log = window.RoTaKipPrayerLog;
    const WEEK_DAYS = log.KEEP_DAYS;
    // `key`: kayıttaki alan (shared/prayer-log.js).
    const OPTIONS = [
        { key: 'auto', title: 'Tesbihatı bitirince kıldım say', text: 'Vaktin tesbihatının sonuna gelince o namaz işaretlenir.' },
        { key: 'button', title: 'Tesbihatta kıldım düğmesi', text: 'Her vaktin tesbihatının sonunda görünür.' }
    ];
    const RING_RADIUS = 15.5;
    const RING_GAP = 9;
    // Sekmenin belirmesi (tesbihat-base.css) bitsin ve boş halka bir an görülsün; yoksa ilk yay belirirken dolup gider.
    const FILL_DELAY_MS = 250;
    // Bir yayın dolma süresi (MARK_ARC_MS kadar; tesbihat-namaz.css ile aynı) ve sıradakine geçerken boşlukta duraksama. Yayların yuvarlak uçları
    // boşluğa taştığından görünen boşluk 8° kadardır (yay 54°); 65 ms, dolum onu da aynı hızla geçiyormuş gibi gösterir.
    const FILL_ARC_MS = 450;
    const FILL_GAP_MS = 65;
    // Sonradan işaretlenen vaktin yayının dolma süresi (tesbihat-namaz.css `transition`).
    const MARK_ARC_MS = 450;

    const weekdayFormatter = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', weekday: 'short' });
    const dayFormatter = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
    const dateOf = dateKey => new Date(`${dateKey}T00:00:00Z`);

    let button = null;
    // Sayfanın ilk görünüşünde dolu yaylar birer birer dolar (tesbihat-namaz.css `is-filling`); sekme gizliyken ya da yükleyici
    // açıkken başlamaz. Sayı sonradan da gelebilir (vakitler yüklenince imsaktan önce gün düne döner, hesaptan kayıt iner):
    // dolum bitene ya da kişi paneli açana kadar giriş sayılır. Ondan sonra işaretlenen vakit beklemeden dolar.
    let entering = true;
    let panel = null; // { body, close, dateKey, changed: az önce dokunulan vakit (yalnız o çizimde efekt alır) }

    // Şu anki namaz günü ve bugünün vakitleri. İmsaktan önce gün dündür; o günün saatleri elde olmadığından yazılmaz.
    function today() {
        const now = ns.istanbulNow();
        const row = ns.schedule.snapshot().schedule?.todayRow || null;
        const position = log.locate(row, now);
        return { ...position, row: position.dateKey === now.dateKey ? row : null };
    }

    // ---------- Halka ----------
    // Beş yay, en üstten saat yönünde. Yay belli bir vakti göstermez: kılınan sayısı kadarı baştan dolar. Boş yayların üstünde yeşilleri durur.
    function ringSvg() {
        const step = 360 / log.PRAYERS.length;
        const point = angle => {
            const radians = (angle - 90) * Math.PI / 180;
            return `${(18 + RING_RADIUS * Math.cos(radians)).toFixed(2)} ${(18 + RING_RADIUS * Math.sin(radians)).toFixed(2)}`;
        };
        const arcs = log.PRAYERS.map((_prayer, index) => {
            const arc = `d="M${point(index * step + RING_GAP)} A${RING_RADIUS} ${RING_RADIUS} 0 0 1 ${point((index + 1) * step - RING_GAP)}"`;
            return `<path ${arc}/><path class="tesbihat-namaz-arc" pathLength="1" style="animation-delay:${FILL_DELAY_MS + index * (FILL_ARC_MS + FILL_GAP_MS)}ms" ${arc}/>`;
        }).join('');
        return `<svg viewBox="0 0 36 36" focusable="false" aria-hidden="true">${arcs}</svg>`;
    }

    // Halka bir kez çizilir, sonra yalnız yayların sınıfı değişir: yeşil dolarak gelir, boşalarak gider (tesbihat-namaz.css).
    function drawRing(ring, state, dateKey) {
        if (!ring.firstElementChild) ring.innerHTML = `${ringSvg()}<b></b>`;
        const count = log.countDay(state, dateKey);
        if (ring.dataset.count === String(count)) return;
        // Birden çok vakit aynı anda gelirse (hesaptan inen kayıt) yaylar yine birbirini bekler.
        const previous = Number(ring.dataset.count ?? count);
        ring.querySelectorAll('.tesbihat-namaz-arc').forEach((arc, index) => {
            arc.style.transitionDelay = index > previous && index < count ? `${(index - previous) * MARK_ARC_MS}ms` : '';
            arc.classList.toggle('is-prayed', index < count);
        });
        ring.dataset.count = count;
        ring.lastElementChild.outerHTML = count === log.PRAYERS.length ? '<span class="fa-solid fa-check"></span>' : `<b>${count}</b>`;
    }

    function endEntrance() {
        entering = false;
        button.classList.remove('is-filling');
    }

    function renderButton() {
        if (!button) return;
        const state = log.load();
        const { dateKey } = today();
        const count = log.countDay(state, dateKey);
        button.classList.toggle('is-filling', entering && count > 0);
        drawRing(button.querySelector('.tesbihat-namaz-ring'), state, dateKey);
        // Yazı yalnız bugün hiç vakit işaretlenmemişken durur (shared/page-header.js).
        if (count && !button.classList.contains('is-collapsing')) button.classList.remove('is-labeled');
        const label = `5te5 Namaz: bugün ${count}/${log.PRAYERS.length} vakit`;
        button.setAttribute('aria-label', label);
        button.title = label;
    }

    // ---------- Panel ----------
    function dayName(dateKey, todayKey) {
        const date = dayFormatter.format(dateOf(dateKey));
        if (dateKey === todayKey) return `Bugün, ${date}`;
        if (dateKey === log.addDays(todayKey, -1)) return `Dün, ${date}`;
        return date;
    }

    function weekHtml(todayKey) {
        return Array.from({ length: WEEK_DAYS }, (_item, index) => {
            const dateKey = log.addDays(todayKey, index - WEEK_DAYS + 1);
            return `
                <button type="button" class="tesbihat-namaz-day" data-day="${dateKey}">
                    <span aria-hidden="true">${dateKey === todayKey ? 'Bugün' : weekdayFormatter.format(dateOf(dateKey))}</span>
                    <span class="tesbihat-namaz-ring" aria-hidden="true"></span>
                </button>`;
        }).join('');
    }

    function renderWeek(state, todayKey) {
        const week = panel.body.querySelector('.tesbihat-namaz-week');
        if (week.dataset.today !== todayKey) {
            week.dataset.today = todayKey;
            week.innerHTML = weekHtml(todayKey);
        }
        week.querySelectorAll('[data-day]').forEach(control => {
            const dateKey = control.dataset.day;
            control.setAttribute('aria-pressed', String(dateKey === panel.dateKey));
            control.setAttribute('aria-label', `${dayName(dateKey, todayKey)}: ${log.countDay(state, dateKey)}/${log.PRAYERS.length} vakit`);
            drawRing(control.querySelector('.tesbihat-namaz-ring'), state, dateKey);
        });
    }

    function rowHtml(state, prayer, index, now) {
        const isToday = panel.dateKey === now.dateKey;
        const mark = log.markOf(state, panel.dateKey, prayer.key);
        const prayed = log.isPrayed(mark);
        const waiting = isToday && index >= now.entered && !prayed;
        const time = isToday && now.row ? now.row[prayer.start] : '';
        return `
            <li class="tesbihat-namaz-row${prayed ? ' is-prayed' : ''}${panel.changed === prayer.key ? ' is-changed' : ''}">
                <button type="button" class="tesbihat-namaz-mark" role="checkbox" aria-checked="${prayed}" data-prayer="${prayer.key}" ${waiting ? 'disabled' : ''}>
                    <span class="tesbihat-namaz-name"><strong>${prayer.name}${time ? ` <span>${time}</span>` : ''}</strong>${mark === 't' ? '<small>Tesbihatla işaretlendi</small>' : ''}</span>
                    ${waiting
                        ? '<span class="tesbihat-namaz-waiting">Vakti girmedi</span>'
                        : '<span class="tesbihat-namaz-check"><span aria-hidden="true"><i class="fa-solid fa-check"></i></span>Kıldım</span>'}
                </button>
            </li>`;
    }

    function optionHtml(state, { key, title, text }) {
        return `
            <li>
                <span id="tesbihatNamazOption-${key}"><strong>${title}</strong><small>${text}</small></span>
                <button type="button" class="tesbihat-switch" role="switch" aria-checked="${state[key]}" aria-labelledby="tesbihatNamazOption-${key}" data-option="${key}"><span aria-hidden="true"></span></button>
            </li>`;
    }

    function renderPanel() {
        if (!panel) return;
        const state = log.load();
        const now = today();
        const firstKey = log.addDays(now.dateKey, 1 - WEEK_DAYS);
        // Panel açıkken gün değişirse seçili gün listede kalmayabilir.
        if (panel.dateKey < firstKey || panel.dateKey > now.dateKey || panel.today !== now.dateKey) panel.dateKey = now.dateKey;
        panel.today = now.dateKey;
        const total = Array.from({ length: WEEK_DAYS }, (_item, index) => log.countDay(state, log.addDays(firstKey, index)))
            .reduce((sum, count) => sum + count, 0);
        // Günün listesi yeniden çizilir; klavye odağı aynı vakitte kalır.
        const focused = panel.body.contains(document.activeElement) ? document.activeElement : null;
        const focusedPrayer = focused?.dataset.prayer;
        // Günler ve ayarlar bir kez çizilir, sonra yalnız durumları değişir: halka dolarak, anahtar kayarak yeni hâline geçsin.
        if (!panel.body.firstElementChild) {
            panel.body.innerHTML = `<div class="tesbihat-namaz-week" role="group" aria-label="Son 7 gün"></div><div data-namaz-list></div><ul class="tesbihat-namaz-options">${OPTIONS.map(option => optionHtml(state, option)).join('')}</ul>`;
        }
        OPTIONS.forEach(({ key }) => panel.body.querySelector(`[data-option="${key}"]`).setAttribute('aria-checked', String(state[key])));
        renderWeek(state, now.dateKey);
        panel.body.querySelector('[data-namaz-list]').innerHTML = `
            <div class="tesbihat-namaz-head">
                <strong>${dayName(panel.dateKey, now.dateKey)}</strong>
                <span>Son 7 gün: ${total}/${WEEK_DAYS * log.PRAYERS.length} vakit</span>
            </div>
            <ul class="tesbihat-namaz-list">${log.PRAYERS.map((item, index) => rowHtml(state, item, index, now)).join('')}</ul>`;
        panel.changed = null;
        if (focusedPrayer) panel.body.querySelector(`[data-prayer="${focusedPrayer}"]`)?.focus({ preventScroll: true });
    }

    function saved(result) {
        if (!result) ns.toast('Kaydedilemedi. Tarayıcınızın depolama alanı kapalı ya da dolu olabilir.', 'error');
        return result;
    }

    function togglePrayer(prayer) {
        const { dateKey } = panel;
        const prayed = !log.isPrayed(log.markOf(log.load(), dateKey, prayer));
        panel.changed = prayer;
        if (!saved(log.update(state => log.setMark(state, dateKey, prayer, prayed ? 'k' : null)))) {
            panel.changed = null;
            return;
        }
        const complete = prayed && log.celebrateIfComplete(dateKey);
        if (ns.canVibrate()) navigator.vibrate(complete ? [20, 60, 40] : 12);
    }

    function onClick(event) {
        const control = event.target.closest('button');
        if (!control || !panel?.body.contains(control)) return;
        const { day, prayer, option } = control.dataset;
        if (day) {
            panel.dateKey = day;
            renderPanel();
        } else if (prayer) togglePrayer(prayer);
        else if (option) {
            const next = control.getAttribute('aria-checked') !== 'true';
            saved(log.update(state => { state[option] = next; }));
        }
    }

    function open() {
        if (panel) return;
        endEntrance();
        const { dateKey } = today();
        ns.openSheet({
            title: '5te5 Namaz',
            icon: 'fa-solid fa-list-check',
            className: 'is-namaz',
            render(body, close) {
                panel = { body, close, dateKey, today: dateKey };
                body.addEventListener('click', onClick);
                renderPanel();
            },
            onClose() {
                panel = null;
            }
        });
        // Yalnız panelin açıldığı kaydedilir; hangi vaktin kılındığı etkinlik günlüğüne yazılmaz.
        ns.logView('namaz');
    }

    function refresh() {
        renderButton();
        renderPanel();
    }

    ns.namaz = {
        init() {
            button = document.getElementById('tesbihatNamazButton');
            if (!button) return;
            button.addEventListener('click', open);
            log.subscribe(refresh);
            // Vakit girince düğme (imsakta yeni gün) ve açık panel yenilenir.
            ns.schedule.subscribe((reason, detail) => {
                if (reason === 'times' || detail.periodChanged) refresh();
            });
            button.addEventListener('animationend', event => {
                if (event.target === [...button.querySelectorAll('.tesbihat-namaz-arc.is-prayed')].at(-1)) endEntrance();
            });
            renderButton();
        },
        hide() {
            panel?.close();
        }
    };
})();
