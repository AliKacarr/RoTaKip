// ==================== Sayfam › Zinciri Kırma ====================
// Kişisel alışkanlıklar: Zinciri Kırma kartının Bireysel alışkanlıklarım bölümü (satırda bu haftanın günleri ve bugünü işaretleyen düğme), alışkanlık ekleme/düzenleme,
// resim seçme ve ayrıntı panelleri (sayılar, yılın zincir resmi, ayar satırları ve ilk satırla açılan, geçmiş günlerin işaretlendiği ay takvimi).
// Kayıt ve kurallar sayfam-chain-data.js, resimler sayfam-chain-shapes.js dosyasındadır.
(function () {
    if (window.RoTaKipSayfamChain) return;

    const data = window.RoTaKipChainData;
    const shapes = window.RoTaKipChainShapes;
    const SOURCE_URL = 'https://barisozcan.com/zinciri-kirma/';
    const WEEKDAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
    const SHORT_WEEKDAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
    const SAVE_ERROR = 'Kaydedilemedi. Tarayıcınızın depolama alanı kapalı ya da dolu olabilir.';
    // Yeni cihazda hesabın kaydı inene kadar "alışkanlığınız yok" denmez; internet yavaşsa bu süre sonunda beklenmez.
    const SYNC_WAIT_MS = 5000;
    let bound = false;
    let waitedOut = false;
    let lastHtml = null;
    let changed = null; // Az önce dokunulan alışkanlık; düğmesi ve günü eski hâlinden yumuşakça geçer.

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }

    function number(value) {
        return (Number(value) || 0).toLocaleString('tr-TR');
    }

    function findHabit(state, id) {
        return state.habits.find(habit => habit.id === id) || null;
    }

    function shapeOf(key) {
        return data.SHAPES.find(shape => shape.key === key);
    }

    function ruleText(shapeKey) {
        return data.ruleOf(shapeKey) === 'week' ? `Haftada ${data.WEEK_GOAL} gün` : 'Her gün';
    }

    function dayLabel(dateKey) {
        const [year, month, day] = dateKey.split('-').map(Number);
        return `${day} ${shapes.MONTHS[month - 1]} ${year}`;
    }

    // 5te5 Namaz'daki gibi kısa titreşim; yalnız dokunmatik cihazda.
    function vibrate() {
        if (typeof navigator.vibrate === 'function' && window.matchMedia('(pointer: coarse)').matches) navigator.vibrate(12);
    }

    function openSheet(options) {
        return window.RoTaKipBottomSheet?.open({ ...options, className: `sayfam-sheet ${options.className || ''}`.trim() }) || null;
    }

    // ---------- Kart › Bireysel alışkanlıklarım ----------
    function weekHtml(state, habit, todayKey) {
        const monday = data.weekStart(todayKey);
        const keys = Array.from({ length: 7 }, (_item, index) => data.addDays(monday, index));
        const done = keys.map(key => data.isMarked(state, habit.id, key));
        // İlk işaretli günden öncesi kaçırılmış sayılmaz; gelmemiş günler gibi görünür.
        const firstKey = data.dateKeys(state, habit.id)[0] || todayKey;
        return `<span class="sayfam-chain-week" aria-hidden="true">${keys.map((key, index) => {
            const classes = [
                'sayfam-chain-day', done[index] && 'is-done', done[index] && done[index - 1] && 'is-linked',
                key === todayKey && 'is-today', !done[index] && key > firstKey && key < todayKey && 'is-missed'
            ];
            return `
                <span class="${classes.filter(Boolean).join(' ')}">
                    <span class="sayfam-chain-day-name">${key === todayKey ? 'Bugün' : SHORT_WEEKDAYS[index]}</span>
                    <span class="sayfam-chain-dot"><i class="fa-solid fa-${habit.icon}"></i></span>
                </span>`;
        }).join('')}</span>`;
    }

    function metaHtml(stats) {
        const items = [];
        if (stats.rule === 'week') {
            items.push(stats.weekCount >= data.WEEK_GOAL
                ? `<span class="is-closed"><i class="fa-solid fa-sun" aria-hidden="true"></i> Bu hafta tamam</span>`
                : `<span>Bu hafta ${stats.weekCount}/${data.WEEK_GOAL} gün</span>`);
        }
        if (stats.streak) items.push(`<span class="is-streak"><i class="fa-solid fa-fire" aria-hidden="true"></i> ${number(stats.streak)} ${stats.unit}</span>`);
        if (!items.length) items.push('<span>Zinciriniz bugün başlasın</span>');
        return items.join('');
    }

    function rowHtml(state, habit, todayKey) {
        const stats = data.statsOf(state, habit, todayKey);
        return `
            <li class="sayfam-chain-row${stats.doneToday ? ' is-done-today' : ''}${changed === habit.id ? ' is-changed' : ''}" style="--chain-color:${habit.color}">
                <button type="button" class="sayfam-chain-open" data-chain-open="${habit.id}" aria-haspopup="dialog">
                    <span class="sayfam-row-icon" style="--row-color:${habit.color}" aria-hidden="true"><i class="fa-solid fa-${habit.icon}"></i></span>
                    <span class="sayfam-chain-text">
                        <strong>${escapeHtml(habit.name)}</strong>
                        <small>${metaHtml(stats)}</small>
                    </span>
                    ${weekHtml(state, habit, todayKey)}
                </button>
                <button type="button" class="sayfam-chain-check" data-chain-check="${habit.id}" aria-pressed="${stats.doneToday}" aria-label="${escapeHtml(habit.name)}: bugün yaptım" title="Bugün yaptım">
                    <span aria-hidden="true"><i class="fa-solid fa-check"></i></span>Yaptım
                </button>
            </li>`;
    }

    function isWaiting(signedIn) {
        return signedIn && !waitedOut && navigator.onLine !== false && window.RoTaKipAccountSync?.isSynced() === false;
    }

    function render() {
        const section = document.getElementById('sayfamChain');
        const body = document.getElementById('sayfamChainBody');
        if (!section || !body) return;
        const signedIn = Boolean(window.RoTaKipAccount?.current().account);
        section.hidden = !signedIn;
        const state = data.load();
        const count = document.getElementById('sayfamChainCount');
        count.textContent = `(${state.habits.length})`;
        count.hidden = !state.habits.length;
        document.getElementById('sayfamChainAdd').hidden = !state.habits.length || state.habits.length >= data.MAX_HABITS;

        let html = '';
        if (state.habits.length) {
            const todayKey = data.today();
            html = `<ul class="sayfam-chain-list">${state.habits.map(habit => rowHtml(state, habit, todayKey)).join('')}</ul>`;
        } else if (isWaiting(signedIn)) {
            html = '<div class="sayfam-row" aria-hidden="true"></div>';
        } else if (signedIn) {
            html = `
                <div class="sayfam-empty">
                    <i class="fa-regular fa-calendar-check" aria-hidden="true"></i>
                    <p>“Amellerin Allah'a en sevimlisi, az da olsa devamlı olanıdır.”<small>Hadis-i şerif (Buhârî, Müslim)</small></p>
                </div>
                <button type="button" class="sayfam-action-button is-primary sayfam-chain-start" data-chain-add>
                    <i class="fa-solid fa-plus" aria-hidden="true"></i> Alışkanlık ekle
                </button>`;
        }
        // Sayfam açılırken birkaç kez çizilir; içerik değişmediyse öğeler (ve süren canlandırma) yerinde kalır.
        if (html === lastHtml && body.childElementCount) return;
        lastHtml = html;
        const focused = body.contains(document.activeElement) ? document.activeElement.dataset : null;
        body.innerHTML = html;
        if (focused?.chainCheck) body.querySelector(`[data-chain-check="${focused.chainCheck}"]`)?.focus({ preventScroll: true });
        else if (focused?.chainOpen) body.querySelector(`[data-chain-open="${focused.chainOpen}"]`)?.focus({ preventScroll: true });
    }

    function toggleToday(id) {
        const todayKey = data.today();
        const marked = !data.isMarked(data.load(), id, todayKey);
        changed = id;
        const saved = data.update(state => data.setMarked(state, id, todayKey, marked));
        changed = null;
        if (saved) vibrate();
        else window.alert(SAVE_ERROR);
    }

    // ---------- Resim seçimi ----------
    function shapeGridHtml(selected) {
        const year = Number(data.today().slice(0, 4));
        return `
            <div class="sayfam-chain-shapes" role="group" aria-label="Zincir resmi">
                ${data.SHAPES.map(shape => `
                    <button type="button" class="sayfam-chain-shape" data-shape-key="${shape.key}" aria-pressed="${shape.key === selected}">
                        ${shapes.thumbnail(shape.key, year)}
                        <strong>${shape.name}</strong>
                        <small>${ruleText(shape.key)}</small>
                    </button>`).join('')}
            </div>
            <p class="sayfam-chain-source">Fikir: <a href="${SOURCE_URL}" target="_blank" rel="noopener">Barış Özcan, Zinciri Kırma</a></p>`;
    }

    function pressOnly(container, button) {
        container.querySelectorAll('[aria-pressed]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    }

    function openShapePicker(id) {
        const habit = findHabit(data.load(), id);
        if (!habit) return;
        const content = document.createElement('div');
        content.className = 'sayfam-form';
        content.style.setProperty('--chain-color', habit.color);
        content.innerHTML = `
            <p class="sayfam-text">İşaretlediğiniz günler korunur; seriniz yeni resmin kuralına göre yeniden hesaplanır.</p>
            ${shapeGridHtml(habit.shape)}`;
        const sheet = openSheet({ title: 'Zincir resmini değiştir', className: 'sayfam-chain-sheet', content });
        if (!sheet) return;
        content.addEventListener('click', event => {
            const button = event.target.closest('[data-shape-key]');
            if (!button) return;
            pressOnly(content, button);
            const saved = data.update(state => {
                const target = findHabit(state, id);
                if (target) target.shape = button.dataset.shapeKey;
            });
            if (saved) sheet.close();
            else window.alert(SAVE_ERROR);
        });
    }

    // ---------- Ekle / düzenle ----------
    function openEditor(id = null) {
        const state = data.load();
        const habit = id ? findHabit(state, id) : null;
        if (id && !habit) return;
        if (!habit && state.habits.length >= data.MAX_HABITS) return;
        const used = state.habits.map(item => item.color);
        const draft = {
            icon: habit?.icon || data.ICONS[0],
            color: habit?.color || data.COLORS.find(color => !used.includes(color)) || data.COLORS[0],
            shape: habit?.shape || data.SHAPES[0].key
        };
        const form = document.createElement('form');
        form.className = 'sayfam-form';
        form.noValidate = true;
        form.style.setProperty('--chain-color', draft.color);
        form.innerHTML = `
            <label class="sayfam-field">
                <span>Ne yapacaksınız?</span>
                <input type="text" name="name" maxlength="${data.NAME_MAX}" autocomplete="off" placeholder="Ör. 10 sayfa kitap okumak" value="${escapeHtml(habit?.name || '')}">
            </label>
            <p class="sayfam-form-message" role="alert" hidden></p>
            <div class="sayfam-chain-icons" role="group" aria-label="Simge">
                ${data.ICONS.map((icon, index) => `
                    <button type="button" data-icon="${icon}" aria-label="Simge ${index + 1}" aria-pressed="${icon === draft.icon}"><i class="fa-solid fa-${icon}" aria-hidden="true"></i></button>`).join('')}
            </div>
            <div class="sayfam-chain-colors" role="group" aria-label="Renk">
                ${data.COLORS.map((color, index) => `
                    <button type="button" data-color="${color}" style="--swatch:${color}" aria-label="Renk ${index + 1}" aria-pressed="${color === draft.color}"></button>`).join('')}
            </div>
            ${habit ? '' : `<p class="sayfam-form-label">Zincir resminiz</p>${shapeGridHtml(draft.shape)}`}
            <button type="submit" class="sayfam-submit">${habit ? 'Kaydet' : 'Alışkanlığı ekle'}</button>`;
        const sheet = openSheet({ title: habit ? 'Alışkanlığı düzenle' : 'Yeni alışkanlık', className: 'sayfam-chain-sheet', content: form });
        if (!sheet) return;

        const message = form.querySelector('.sayfam-form-message');
        const showMessage = text => {
            message.textContent = text;
            message.hidden = !text;
            if (text) message.scrollIntoView({ block: 'center' });
        };
        form.addEventListener('click', event => {
            const button = event.target.closest('[data-icon], [data-color], [data-shape-key]');
            if (!button) return;
            pressOnly(button.parentElement, button);
            if (button.dataset.icon) draft.icon = button.dataset.icon;
            if (button.dataset.shapeKey) draft.shape = button.dataset.shapeKey;
            if (button.dataset.color) {
                draft.color = button.dataset.color;
                form.style.setProperty('--chain-color', draft.color);
            }
        });
        form.addEventListener('submit', event => {
            event.preventDefault();
            const name = form.elements.name.value.trim();
            if (!name) {
                showMessage('Alışkanlığınıza bir ad yazın.');
                form.elements.name.focus({ preventScroll: true });
                return;
            }
            const saved = data.update(current => {
                const target = habit && findHabit(current, habit.id);
                if (target) Object.assign(target, { name, icon: draft.icon, color: draft.color });
                else if (!habit) current.habits.push(data.createHabit({ name, ...draft }));
            });
            if (saved) sheet.close();
            else showMessage(SAVE_ERROR);
        });
    }

    function confirmDelete(habit, onDeleted) {
        const content = document.createElement('div');
        content.className = 'sayfam-form';
        content.innerHTML = `
            <p class="sayfam-text"><strong>${escapeHtml(habit.name)}</strong> alışkanlığı ve işaretlediğiniz bütün günler silinsin mi? Bu işlem geri alınamaz.</p>
            <div class="sayfam-button-row">
                <button type="button" class="sayfam-action-button" data-cancel>Vazgeç</button>
                <button type="button" class="sayfam-submit is-danger" data-confirm>Sil</button>
            </div>`;
        const sheet = openSheet({ title: 'Alışkanlığı sil', content });
        if (!sheet) return;
        content.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
        content.querySelector('[data-confirm]').addEventListener('click', () => {
            const saved = data.update(state => {
                state.habits = state.habits.filter(item => item.id !== habit.id);
            });
            sheet.close();
            if (saved) onDeleted();
            else window.alert(SAVE_ERROR);
        });
    }

    // ---------- Ayrıntı ----------
    function tileHtml(icon, label, value, color) {
        return `
            <div class="sayfam-chain-tile" style="--tile-color:${color}">
                <span class="sayfam-chain-tile-icon" aria-hidden="true"><i class="fa-solid fa-${icon}"></i></span>
                <span class="sayfam-chain-tile-label">${label}</span>
                <span class="sayfam-chain-tile-value">${value}</span>
            </div>`;
    }

    function navHtml(name, title, previous, next) {
        return `
            <div class="sayfam-chain-nav">
                <button type="button" data-${name}="-1" aria-label="Önceki ${name === 'year' ? 'yıl' : 'ay'}"${previous ? '' : ' disabled'}><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
                <strong aria-live="polite">${title}</strong>
                <button type="button" data-${name}="1" aria-label="Sonraki ${name === 'year' ? 'yıl' : 'ay'}"${next ? '' : ' disabled'}><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
            </div>`;
    }

    function shiftMonth(monthKey, delta) {
        const [year, month] = monthKey.split('-').map(Number);
        return new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 7);
    }

    // Ayın kaç haftası varsa o kadar satır çizilir; altta boş satır kalmaz.
    function calendarHtml(state, habit, monthKey, todayKey, changedDay) {
        const offset = data.weekday(`${monthKey}-01`);
        const length = data.monthLength(monthKey);
        const cells = Array.from({ length: Math.ceil((offset + length) / 7) * 7 }, (_item, index) => {
            const day = index - offset + 1;
            if (day < 1 || day > length) return '<span></span>';
            const dateKey = `${monthKey}-${String(day).padStart(2, '0')}`;
            const done = data.isMarked(state, habit.id, dateKey);
            return `<button type="button" data-date="${dateKey}" class="${[dateKey === todayKey && 'is-today', dateKey === changedDay && 'is-changed'].filter(Boolean).join(' ')}" aria-pressed="${done}" aria-label="${dayLabel(dateKey)}, ${WEEKDAYS[index % 7]}"${dateKey > todayKey ? ' disabled' : ''}>${day}</button>`;
        });
        return `<div class="sayfam-chain-calendar">${WEEKDAYS.map((name, index) => `<abbr title="${name}">${SHORT_WEEKDAYS[index]}</abbr>`).join('')}${cells.join('')}</div>`;
    }

    // Yılın ilk günleri bir önceki yılın son haftasına düşerse haftalık resim önceki yılla açılır; nedeni yazılır.
    function yearNoteHtml(habit, todayKey) {
        const year = Number(todayKey.slice(0, 4));
        if (data.pictureYear(habit.shape, todayKey) === year) return '';
        const monday = data.weekStart(todayKey);
        return `<p class="sayfam-chain-note">Bu hafta ${year - 1} resminin son halkasıdır (${dayLabel(monday)}). ${year} resmi ${dayLabel(data.addDays(monday, 7))} haftasıyla başlar.</p>`;
    }

    function openDetail(id) {
        const habit = findHabit(data.load(), id);
        if (!habit) return;
        const view = { year: data.pictureYear(habit.shape, data.today()), month: data.today().slice(0, 7), popped: null, changed: null };
        const root = document.createElement('div');
        root.className = 'sayfam-chain-detail';
        root.innerHTML = `
            <div data-part="stats" class="sayfam-chain-tiles"></div>
            <div data-part="picture"></div>
            <div class="sayfam-settings-group">
                <button type="button" class="sayfam-settings-row sayfam-chain-calendar-toggle" data-action="calendar" aria-expanded="false" aria-controls="sayfamChainCalendar"><i class="fa-solid fa-calendar-days" aria-hidden="true"></i><span><strong>Geçmiş günleri işaretle</strong><small>Unuttuğunuz günler için takvim</small></span><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>
                <div id="sayfamChainCalendar" class="sayfam-chain-calendar-box" hidden>
                    <p class="sayfam-chain-calendar-status" data-part="status" role="status"></p>
                    <div data-part="calendar"></div>
                </div>
                <button type="button" class="sayfam-settings-row" data-action="shape"><i class="fa-solid fa-image" aria-hidden="true"></i><span><strong>Zincir resmini değiştir</strong><small></small></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
                <button type="button" class="sayfam-settings-row" data-action="edit"><i class="fa-solid fa-pen" aria-hidden="true"></i><span><strong>Alışkanlığı düzenle</strong><small>Ad, simge ve renk</small></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
                <button type="button" class="sayfam-settings-row is-danger" data-action="delete"><i class="fa-solid fa-trash-can" aria-hidden="true"></i><span><strong>Alışkanlığı sil</strong></span></button>
            </div>`;
        const part = name => root.querySelector(`[data-part="${name}"]`);
        const portrait = window.matchMedia('(max-width: 768px)');
        let shownShape = habit.shape;
        let sheet = null;

        function draw() {
            const state = data.load();
            const current = findHabit(state, id);
            if (!current) {
                // Başka cihazda silindi ya da çıkış yapıldı.
                sheet?.close();
                return;
            }
            const todayKey = data.today();
            const currentYear = Number(todayKey.slice(0, 4));
            if (current.shape !== shownShape) {
                shownShape = current.shape;
                view.year = data.pictureYear(shownShape, todayKey);
            }
            const dates = data.dateKeys(state, id);
            const firstYear = Math.min(currentYear - 1, Number((dates[0] || todayKey).slice(0, 4)));
            const stats = data.statsOf(state, current, todayKey);
            const weekly = stats.rule === 'week';
            const keyOf = dateKey => (weekly ? data.weekStart(dateKey) : dateKey);
            const counts = weekly ? data.weekCounts(dates) : new Map(dates.map(dateKey => [dateKey, 1]));
            const filled = [...counts].filter(([key, count]) => key.startsWith(`${view.year}-`) && (!weekly || count >= data.WEEK_GOAL)).length;

            root.style.setProperty('--chain-color', current.color);
            if (sheet) sheet.element.querySelector('.rk-sheet-title').textContent = current.name;
            part('picture').innerHTML = `
                ${navHtml('year', view.year, view.year > firstYear, view.year < currentYear)}
                ${shapes.svg(current.shape, view.year, {
                    counts, current: keyOf(todayKey), popped: view.popped && keyOf(view.popped), name: current.name, portrait: portrait.matches,
                    label: `${view.year} zinciri: ${filled} ${weekly ? 'hafta tamamlandı' : 'gün yapıldı'}`
                })}
                <p class="sayfam-chain-rule">${weekly
                    ? `Haftada ${data.WEEK_GOAL} gün yapınca o haftanın halkası dolar. Fazla günler ışın olur.`
                    : 'Her gün bir halka ekleyin, zinciri kırmayın. Bir gün boş kalırsa seri baştan başlar.'}</p>
                ${yearNoteHtml(current, todayKey)}`;
            part('stats').innerHTML = tileHtml('fire', 'Güncel seri', `${number(stats.streak)} ${stats.unit}`, '#f97316')
                + tileHtml('trophy', 'En uzun seri', `${number(stats.longest)} ${stats.unit}`, '#7c3aed')
                + tileHtml('calendar', 'Bu ay', `${number(stats.monthCount)} gün`, '#1a71ff')
                + tileHtml('calendar-check', 'Bu yıl', `${number(stats.yearCount)} gün`, '#16a34a');
            const [monthYear, month] = view.month.split('-').map(Number);
            const focusedDate = part('calendar').contains(document.activeElement) ? document.activeElement.dataset.date : null;
            part('calendar').innerHTML = `
                ${navHtml('month', `${shapes.MONTHS[month - 1]} ${monthYear}`, view.month > `${firstYear}-01`, view.month < todayKey.slice(0, 7))}
                ${calendarHtml(state, current, view.month, todayKey, view.changed)}`;
            if (focusedDate) part('calendar').querySelector(`[data-date="${focusedDate}"]`)?.focus({ preventScroll: true });
            root.querySelector('[data-action="shape"] small').textContent = `${shapeOf(current.shape).name} · ${ruleText(current.shape)}`;
            view.popped = null;
            view.changed = null;
        }

        // Takvimin üstündeki satır: başta ne yapılacağını, güne dokununca kaydın sonucunu söyler.
        function showStatus(dateKey = null, marked = false) {
            if (!dateKey) {
                part('status').textContent = 'Yaptığınız günlere dokunun, hemen kaydedilir.';
                return;
            }
            const day = `${dayLabel(dateKey).replace(/ \d{4}$/, '')} ${WEEKDAYS[data.weekday(dateKey)]}`;
            part('status').innerHTML = marked
                ? `<span class="is-saved"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> ${day} günü kaydedildi</span>`
                : `<span><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> ${day} gününün işareti kaldırıldı</span>`;
        }

        function markDay(dateKey) {
            const marked = !data.isMarked(data.load(), id, dateKey);
            view.popped = marked ? dateKey : null;
            view.changed = dateKey;
            view.year = data.pictureYear(shownShape, dateKey);
            if (!data.update(state => data.setMarked(state, id, dateKey, marked))) {
                view.popped = null;
                view.changed = null;
                window.alert(SAVE_ERROR);
                return;
            }
            showStatus(dateKey, marked);
            vibrate();
        }

        root.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button) return;
            const { date, year, month, action } = button.dataset;
            const todayKey = data.today();
            if (date) {
                markDay(date);
            } else if (year) {
                view.year += Number(year);
                view.month = String(view.year) === todayKey.slice(0, 4) ? todayKey.slice(0, 7) : `${view.year}-12`;
                draw();
            } else if (month) {
                view.month = shiftMonth(view.month, Number(month));
                view.year = Number(view.month.slice(0, 4));
                showStatus();
                draw();
            } else if (action === 'calendar') {
                const calendar = root.querySelector('#sayfamChainCalendar');
                showStatus();
                calendar.hidden = !calendar.hidden;
                button.setAttribute('aria-expanded', String(!calendar.hidden));
                if (!calendar.hidden) {
                    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                    calendar.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
                }
            } else if (action === 'shape') {
                openShapePicker(id);
            } else if (action === 'edit') {
                openEditor(id);
            } else if (action === 'delete') {
                confirmDelete(findHabit(data.load(), id) || habit, () => sheet.close());
            }
        });

        draw();
        detailDraw = draw;
        portrait.addEventListener('change', draw);
        sheet = openSheet({
            title: habit.name,
            className: 'sayfam-chain-sheet',
            content: root,
            onClose() {
                if (detailDraw === draw) detailDraw = null;
                portrait.removeEventListener('change', draw);
            }
        });
    }

    let detailDraw = null; // Açık ayrıntı panelinin çizimi; kayıt değişince o da yenilenir.

    function onClick(event) {
        const check = event.target.closest('[data-chain-check]');
        if (check) {
            toggleToday(check.dataset.chainCheck);
            return;
        }
        const open = event.target.closest('[data-chain-open]');
        if (open) {
            openDetail(open.dataset.chainOpen);
            return;
        }
        if (event.target.closest('[data-chain-add]')) openEditor();
    }

    function bind() {
        const section = document.getElementById('sayfamChain');
        if (bound || !section) return;
        bound = true;
        section.addEventListener('click', onClick);
        data.subscribe(() => {
            render();
            detailDraw?.();
        });
        window.addEventListener('rotakip:account-synced', render);
        window.setTimeout(() => {
            waitedOut = true;
            render();
        }, SYNC_WAIT_MS);
        // Sayfa gece yarısından sonra yeniden görünürse "bugün" değişmiştir.
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible') return;
            render();
            detailDraw?.();
        });
    }

    window.RoTaKipSayfamChain = { bind, render };
})();
