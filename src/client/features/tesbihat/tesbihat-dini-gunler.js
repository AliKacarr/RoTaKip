// Tesbihat › Araçlar › Dini Günler (`/tesbihat?arac=dini-gunler`): 2026–2030 kandil, bayram ve mübarek günler;
// tarih, hicrî karşılık, kısa açıklama ve kalan gün. Veri tesbihat-dini-gunler-data.js içindedir (ağ isteği yoktur).
(function () {
    const ns = window.RoTaKipTesbihat;
    const data = ns.diniGunler;

    const DAY_MS = 86400000;
    const MONTH_NAMES = Object.freeze(['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']);
    const WEEKDAYS = Object.freeze(['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']);
    const todayFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit'
    });

    const state = { elements: null, year: null, today: null, clock: 0 };

    function istanbulToday() {
        const parts = Object.fromEntries(todayFormatter.formatToParts(new Date()).map(part => [part.type, part.value]));
        return data.dayNumber(`${parts.year}-${parts.month}-${parts.day}`);
    }

    function dateParts(day) {
        const date = new Date(day * DAY_MS);
        return {
            day: date.getUTCDate(),
            month: MONTH_NAMES[date.getUTCMonth()],
            weekday: WEEKDAYS[date.getUTCDay()]
        };
    }

    // Gün ve ay soldaki kutudadır: "Pazartesi akşamı"; bayramlarda "27–30 Mayıs"
    function whenLabel(entry) {
        const start = dateParts(entry.startDay);
        if (entry.days === 1) return `${start.weekday}${entry.night ? ' akşamı' : ''}`;
        const end = dateParts(entry.endDay);
        const range = start.month === end.month ? `${start.day}–${end.day}` : `${start.day} ${start.month} – ${end.day}`;
        return `${range} ${end.month}`;
    }

    function rowHtml(entry, nextEntry) {
        const { phase, label } = data.status(entry, state.today);
        const start = dateParts(entry.startDay);
        return `
            <li class="tesbihat-dini-gunler-row${entry === nextEntry ? ' is-next' : ''}" data-phase="${phase}">
                <span class="tesbihat-dini-gunler-date"><strong>${start.day}</strong><small>${start.month}</small></span>
                <div class="tesbihat-dini-gunler-body">
                    <div class="tesbihat-dini-gunler-head">
                        <h5>${entry.name}</h5>
                        <span class="tesbihat-dini-gunler-left">${label}</span>
                    </div>
                    <p class="tesbihat-dini-gunler-when">${whenLabel(entry)} · ${entry.hijri}</p>
                    <p class="tesbihat-dini-gunler-about">${entry.description}</p>
                </div>
            </li>`;
    }

    function render() {
        const { years, list } = state.elements;
        state.today = istanbulToday();
        const nextEntry = data.next(state.today);
        if (!state.year) state.year = nextEntry ? nextEntry.year : data.years[data.years.length - 1];
        years.innerHTML = data.years.map(year =>
            `<button type="button" data-year="${year}" aria-pressed="${year === state.year}">${year}</button>`).join('');
        list.innerHTML = data.entries.filter(entry => entry.year === state.year).map(entry => rowHtml(entry, nextEntry)).join('');
        list.setAttribute('aria-label', `${state.year} yılının dini günleri`);
    }

    ns['dini-gunler'] = {
        init() {
            state.elements = {
                view: document.querySelector('.tesbihat-tool-view[data-view="dini-gunler"]'),
                years: document.getElementById('tesbihatDiniGunlerYears'),
                list: document.getElementById('tesbihatDiniGunlerList')
            };
            if (!state.elements.view) return;
            state.elements.years.addEventListener('click', event => {
                const button = event.target.closest('button[data-year]');
                if (!button) return;
                state.year = Number(button.dataset.year);
                render();
                // Düğmeler yeniden çizildi; klavye odağı seçilen yılda kalır.
                state.elements.years.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
            });
        },
        show() {
            if (!state.elements?.view) return;
            state.year = null;
            render();
            window.clearInterval(state.clock);
            // Sayfa açıkken gün dönerse kalan günler yenilenir.
            state.clock = window.setInterval(() => {
                if (istanbulToday() !== state.today) render();
            }, 30000);
        },
        hide() {
            window.clearInterval(state.clock);
            state.clock = 0;
        }
    };
})();
