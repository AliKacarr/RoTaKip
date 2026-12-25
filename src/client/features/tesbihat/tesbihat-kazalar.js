// Tesbihat › Araçlar › Kazalar (`/tesbihat?arac=kazalar`): kaza namazı, oruç ve kullanıcının eklediği kazaların takibi.
// Satırdaki − kılınan kazayı, + borca eklenen kazayı işler; ada ya da sayıya dokununca büyük sayaç ve geçmiş açılır.
// Hesaplama ve istatistikler ortak alttan açılan paneldedir. Kayıt `rotakip:kazalar` anahtarındadır ve girişli hesaba
// eşitlenir (shared/account-sync.js); hesaplama formuna yazılanlar hiçbir yere kaydedilmez.
(function () {
    const ns = window.RoTaKipTesbihat;
    const data = ns.kazaData;
    const STORAGE_KEY = 'rotakip:kazalar';

    const numberFormatter = new Intl.NumberFormat('tr-TR');
    const timeFormatter = new Intl.DateTimeFormat('tr-TR', { timeZone: ns.TIME_ZONE, hour: '2-digit', minute: '2-digit' });
    const dayFormatter = new Intl.DateTimeFormat('tr-TR', { timeZone: ns.TIME_ZONE, day: 'numeric', month: 'long' });
    const dayYearFormatter = new Intl.DateTimeFormat('tr-TR', { timeZone: ns.TIME_ZONE, day: 'numeric', month: 'long', year: 'numeric' });
    const number = value => numberFormatter.format(value);

    let elements = null;
    let store = data.emptyState();
    // Açık olan kaza panelinin yenileme işlevi (sayı satırdan ya da başka cihazdan değişince).
    let refreshSheet = null;
    let closeSheet = null;

    function load() {
        try {
            store = data.normalize(JSON.parse(ns.readStorage(STORAGE_KEY) || 'null'));
        } catch (_error) {
            store = data.emptyState();
        }
    }

    function commit() {
        ns.writeStorage(STORAGE_KEY, JSON.stringify(store));
        render();
    }

    function whenLabel(at) {
        const today = data.dateKey(Date.now());
        const day = data.dateKey(at);
        const time = timeFormatter.format(at);
        if (day === today) return `Bugün ${time}`;
        if (day === data.dateKey(Date.now() - 86400000)) return `Dün ${time}`;
        if (day.slice(0, 4) !== today.slice(0, 4)) return dayYearFormatter.format(at);
        return `${dayFormatter.format(at)} ${time}`;
    }

    // Kılınan namaz, tutulan oruç; kullanıcının eklediği kazalarda yalnız "yapıldı".
    function doneVerb(item) {
        if (item.unit === 'vakit') return 'kılındı';
        return item.unit === 'gün' ? 'tutuldu' : 'yapıldı';
    }

    function entryLabel(entry, item) {
        const amount = number(Math.abs(entry.delta));
        if (entry.type === 'done') return `${amount} ${item.unit} ${doneVerb(item)}`;
        if (entry.type === 'add') return `${amount} ${item.unit} eklendi`;
        const change = `${entry.delta > 0 ? '+' : '−'}${amount}`;
        return `${entry.type === 'calc' ? 'Hesaplamadan aktarıldı' : 'Elle düzenlendi'} (${change})`;
    }

    // ---------- Ana görünüm ----------
    function rowHtml(item) {
        const name = window.escapeHtml(item.name);
        return `
            <li class="tesbihat-kazalar-row" data-kaza="${item.key}">
                <button type="button" class="tesbihat-kazalar-open" data-kaza-open aria-haspopup="dialog">
                    <strong>${name}</strong><small data-kaza-last></small>
                </button>
                <button type="button" class="tesbihat-kazalar-step" data-kaza-step="-1" aria-label="${name}: bir kaza ${doneVerb(item)}"><i class="fa-solid fa-minus" aria-hidden="true"></i></button>
                <button type="button" class="tesbihat-kazalar-count" data-kaza-open aria-haspopup="dialog"></button>
                <button type="button" class="tesbihat-kazalar-step" data-kaza-step="1" aria-label="${name}: borca bir kaza ekle"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
            </li>`;
    }

    function renderList(list, items) {
        const signature = items.map(item => `${item.key}:${item.name}`).join('|');
        if (list.dataset.items === signature) return;
        list.dataset.items = signature;
        list.innerHTML = items.map(rowHtml).join('');
    }

    function renderRow(item) {
        const row = elements.view.querySelector(`[data-kaza="${item.key}"]`);
        const count = data.countOf(store, item.key);
        const last = store.log.find(entry => entry.key === item.key && entry.type === 'done');
        row.classList.toggle('is-clear', count === 0);
        row.querySelector('[data-kaza-last]').textContent = last ? `Son: ${whenLabel(last.at)}` : 'Henüz kayıt yok';
        const button = row.querySelector('.tesbihat-kazalar-count');
        button.textContent = number(count);
        button.setAttribute('aria-label', `${item.name}: ${number(count)} ${item.unit} kaldı. Düzenle`);
        row.querySelector('[data-kaza-step="-1"]').disabled = count === 0;
    }

    function render() {
        if (!elements) return;
        const items = data.items(store);
        renderList(elements.prayers, items.slice(0, data.PRAYERS.length));
        renderList(elements.fast, items.filter(item => item.key === data.FAST.key));
        renderList(elements.others, items.filter(item => item.custom));
        items.forEach(renderRow);
        refreshSheet?.();
    }

    function step(key, delta) {
        if (!data.step(store, key, delta)) return;
        if (ns.canVibrate()) navigator.vibrate(12);
        commit();
    }

    function openSheet(options) {
        closeSheet?.();
        const close = ns.openSheet({
            ...options,
            className: 'is-kazalar',
            onClose: () => {
                if (closeSheet !== close) return;
                closeSheet = null;
                refreshSheet = null;
            }
        });
        closeSheet = close;
        return close;
    }

    // ---------- Kaza paneli: büyük sayaç, elle düzenleme ve geçmiş ----------
    const HISTORY_LIMIT = 50;

    function historyHtml(item) {
        const entries = store.log.filter(entry => entry.key === item.key).slice(0, HISTORY_LIMIT);
        if (!entries.length) return '<p class="tesbihat-kazalar-empty">Henüz kayıt yok. İşledikleriniz tarih ve saatiyle burada listelenir.</p>';
        return `<ul class="tesbihat-kazalar-history">${entries.map(entry => `
            <li data-type="${entry.type}">
                <span><strong>${entryLabel(entry, item)}</strong><small>${whenLabel(entry.at)}</small></span>
                <button type="button" data-kaza-revert="${window.escapeHtml(entry.id)}" aria-label="Kaydı geri al: ${entryLabel(entry, item)}, ${whenLabel(entry.at)}"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i><span>Geri al</span></button>
            </li>`).join('')}</ul>`;
    }

    function openItem(key) {
        const findItem = () => data.items(store).find(candidate => candidate.key === key);
        const item = findItem();
        if (!item) return;
        openSheet({
            title: item.name,
            icon: 'fa-solid fa-calendar-check',
            render(body, close) {
                body.innerHTML = `
                    <div class="tesbihat-kazalar-counter">
                        <button type="button" class="tesbihat-kazalar-step" data-kaza-step="-1" aria-label="Bir kaza ${doneVerb(item)}"><i class="fa-solid fa-minus" aria-hidden="true"></i></button>
                        <label><input type="text" inputmode="numeric" autocomplete="off" maxlength="6" aria-label="Kalan ${window.escapeHtml(item.name)} kazası"><small>${item.unit} kaldı</small></label>
                        <button type="button" class="tesbihat-kazalar-step" data-kaza-step="1" aria-label="Borca bir kaza ekle"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
                    </div>
                    <p class="tesbihat-kazalar-counter-hint">Sayıya dokunarak elle de yazabilirsiniz.</p>
                    <h3 class="tesbihat-kazalar-subtitle">Geçmiş</h3>
                    <div data-kaza-history></div>
                    ${item.custom ? '<button type="button" class="tesbihat-kazalar-link is-danger" data-kaza-remove><i class="fa-solid fa-trash-can" aria-hidden="true"></i><span>Bu kazayı sil</span></button>' : ''}`;
                const input = body.querySelector('input');
                const history = body.querySelector('[data-kaza-history]');
                refreshSheet = () => {
                    // Kaza bu arada silindiyse (başka cihazdan, çıkışta) panel kapanır.
                    if (!findItem()) {
                        close();
                        return;
                    }
                    const count = data.countOf(store, key);
                    if (document.activeElement !== input) input.value = number(count);
                    body.querySelector('[data-kaza-step="-1"]').disabled = count === 0;
                    history.innerHTML = historyHtml(item);
                };
                refreshSheet();

                input.addEventListener('focus', () => {
                    input.value = String(data.countOf(store, key) || '');
                    input.select();
                });
                input.addEventListener('keydown', event => {
                    if (event.key === 'Enter') input.blur();
                });
                input.addEventListener('blur', () => {
                    const digits = input.value.replace(/\D/g, '');
                    // Boş bırakılan kutu sayıyı değiştirmez; sıfırlamak için 0 yazılır.
                    if (digits && findItem() && data.setTo(store, key, Math.min(data.MAX_COUNT, Number(digits)))) commit();
                    input.value = number(data.countOf(store, key));
                });
                body.addEventListener('click', async event => {
                    const stepButton = event.target.closest('[data-kaza-step]');
                    if (stepButton) {
                        step(key, Number(stepButton.dataset.kazaStep));
                        return;
                    }
                    const revertButton = event.target.closest('[data-kaza-revert]');
                    if (revertButton) {
                        if (data.revert(store, revertButton.dataset.kazaRevert)) {
                            commit();
                            ns.toast('Kayıt geri alındı');
                        }
                        return;
                    }
                    if (!event.target.closest('[data-kaza-remove]')) return;
                    const confirmed = await ns.confirmDialog({
                        title: 'Kazayı sil',
                        message: `"${item.name}" kazası, sayısı ve geçmişiyle birlikte silinecek.`,
                        confirmLabel: 'Sil',
                        cancelLabel: 'Vazgeç'
                    });
                    if (!confirmed) return;
                    close();
                    data.removeCustom(store, key);
                    commit();
                });
            }
        });
    }

    // ---------- Yeni kaza ----------
    function openAdd() {
        openSheet({
            title: 'Kaza ekle',
            icon: 'fa-solid fa-plus',
            render(body, close) {
                body.innerHTML = `
                    <form class="tesbihat-kazalar-form" novalidate>
                        <label class="tesbihat-kazalar-field"><span>Kaza adı</span>
                            <input type="text" name="name" maxlength="${data.NAME_MAX}" autocomplete="off" placeholder="Örneğin adak orucu, tilavet secdesi" data-autofocus></label>
                        <p class="tesbihat-kazalar-error" role="alert" hidden></p>
                        <button type="submit" class="tesbihat-kazalar-primary">Ekle</button>
                    </form>`;
                const error = body.querySelector('.tesbihat-kazalar-error');
                body.querySelector('form').addEventListener('submit', event => {
                    event.preventDefault();
                    const result = data.addCustom(store, event.currentTarget.elements.name.value);
                    error.textContent = result.error || '';
                    error.hidden = !result.error;
                    if (result.error) return;
                    commit();
                    close();
                    ns.toast(`"${result.item.name}" eklendi`);
                });
            }
        });
    }

    // ---------- Hesaplama ----------
    function choiceHtml(name, legend, options, hint = '') {
        return `
            <fieldset class="tesbihat-kazalar-choice">
                <legend>${legend}</legend>
                ${hint ? `<p>${hint}</p>` : ''}
                <div>${options.map(([value, label], index) => `<label><input type="radio" name="${name}" value="${value}"${index ? '' : ' checked'}><span>${label}</span></label>`).join('')}</div>
            </fieldset>`;
    }

    function numberFieldHtml(name, label, unit, max) {
        return `
            <label class="tesbihat-kazalar-field"><span>${label}</span>
                <span class="tesbihat-kazalar-number"><input type="text" inputmode="numeric" autocomplete="off" name="${name}" maxlength="${String(max).length}" data-max="${max}" placeholder="0"><small>${unit}</small></span></label>`;
    }

    function dateFieldHtml(name, label, today) {
        return `
            <label class="tesbihat-kazalar-field"><span>${label}</span>
                <input type="date" name="${name}" min="1920-01-01" max="${today}"></label>`;
    }

    function calculatorHtml(today) {
        return `
            <form class="tesbihat-kazalar-form" novalidate>
                <p class="tesbihat-kazalar-privacy"><i class="fa-solid fa-lock" aria-hidden="true"></i><span>Buraya yazdıklarınız kaydedilmez; yalnız hesap için kullanılır.</span></p>
                ${choiceHtml('gender', 'Kim için hesaplanıyor?', [['erkek', 'Erkek'], ['kadin', 'Kadın']])}
                ${choiceHtml('madhab', 'Mezhep', [['hanefi', 'Hanefî'], ['safii', 'Şafiî']], 'Vitir namazı, Hanefî mezhebinde vacip olduğu için hesaba eklenir.')}
                ${choiceHtml('startMode', 'Bulûğ (ergenlik) başlangıcı', [['age', 'Yaşımı biliyorum'], ['date', 'Tarihini biliyorum']], 'Emin değilseniz erken olanı seçmeniz ihtiyata uygundur.')}
                <div class="tesbihat-kazalar-fields" data-when="startMode:age">
                    ${dateFieldHtml('birthDate', 'Doğum tarihi', today)}
                    ${numberFieldHtml('age', 'Bulûğ yaşı', 'yaş', 18)}
                </div>
                <div class="tesbihat-kazalar-fields" data-when="startMode:date" hidden>
                    ${dateFieldHtml('pubertyDate', 'Bulûğ tarihi', today)}
                </div>
                ${choiceHtml('regularMode', 'Namaza düzenli başladınız mı?', [['no', 'Henüz başlamadım'], ['yes', 'Evet, başladım']])}
                <div class="tesbihat-kazalar-fields" data-when="regularMode:yes" hidden>
                    ${dateFieldHtml('regularDate', 'Düzenli başladığınız tarih', today)}
                </div>
                <h3 class="tesbihat-kazalar-subtitle">Öncesinde düzenli kıldığınız süre</h3>
                <div class="tesbihat-kazalar-fields">
                    ${numberFieldHtml('years', 'Yıl', 'yıl', 99)}
                    ${numberFieldHtml('months', 'Ay', 'ay', 11)}
                </div>
                <div data-when="gender:kadin" hidden>
                    <h3 class="tesbihat-kazalar-subtitle">Adet ve lohusalık</h3>
                    <p class="tesbihat-kazalar-help">Bu günlerin namazı kaza edilmez, toplamdan düşülür. Tutulamayan oruçlar kaza edilir; onları Oruç satırına ekleyebilirsiniz.</p>
                    <div class="tesbihat-kazalar-fields">
                        ${numberFieldHtml('hayiz', 'Aylık adet süresi', 'gün', 15)}
                        ${numberFieldHtml('nifas', 'Toplam lohusalık', 'gün', 999)}
                    </div>
                </div>
                <h3 class="tesbihat-kazalar-subtitle">Oruç</h3>
                <div class="tesbihat-kazalar-fields">
                    ${numberFieldHtml('ramadans', 'Hiç tutmadığınız Ramazan', 'ay', 99)}
                </div>
                <p class="tesbihat-kazalar-help">Bu hesap tahminîdir. Emin olamadığınız durumlarda fazlasını kılmak ihtiyata uygundur; özel durumlarınız için bir din görevlisine danışabilirsiniz.</p>
                <div class="tesbihat-kazalar-result">
                    <div aria-live="polite"><strong data-result-title></strong><small data-result-text></small></div>
                    <button type="submit" class="tesbihat-kazalar-primary" disabled>Kazalarıma aktar</button>
                </div>
            </form>`;
    }

    function resultText(result, regularMissing) {
        if (result.error) return { title: 'Bilgileri kontrol edin', text: result.error, tone: 'error' };
        if (regularMissing) return { title: 'Tahminî borç', text: 'Düzenli başladığınız tarihi seçin.' };
        if (result.missing) return { title: 'Tahminî borç', text: 'Bulûğ bilgisini girince hesaplanır.' };
        const parts = [];
        if (result.days) parts.push(result.vitir ? `Her vakit ve vitir ${number(result.days)}` : `Her vakit ${number(result.days)}`);
        if (result.fast) parts.push(`Oruç ${number(result.fast)} gün`);
        return { title: `${number(result.total)} vakit`, text: parts.join(' · ') || 'Kaza borcu görünmüyor.' };
    }

    function openCalculator() {
        openSheet({
            title: 'Kaza hesapla',
            icon: 'fa-solid fa-calculator',
            render(body, close) {
                body.innerHTML = calculatorHtml(data.dateKey(Date.now()));
                const form = body.querySelector('form');
                const submit = form.querySelector('[type="submit"]');
                const box = form.querySelector('.tesbihat-kazalar-result');
                let result = null;

                function update() {
                    const values = Object.fromEntries(new FormData(form));
                    form.querySelectorAll('[data-when]').forEach(group => {
                        const [name, value] = group.dataset.when.split(':');
                        group.hidden = values[name] !== value;
                    });
                    const regular = values.regularMode === 'yes';
                    const regularMissing = regular && !values.regularDate;
                    result = data.calculate({ ...values, regularDate: regular ? values.regularDate : '' });
                    const { title, text, tone = '' } = resultText(result, regularMissing);
                    box.dataset.tone = tone;
                    box.querySelector('[data-result-title]').textContent = title;
                    box.querySelector('[data-result-text]').textContent = text;
                    submit.disabled = regularMissing || !(result.days || result.fast);
                }

                form.addEventListener('input', event => {
                    const { target } = event;
                    if (target.dataset.max) {
                        const digits = target.value.replace(/\D/g, '');
                        target.value = digits && String(Math.min(Number(target.dataset.max), Number(digits)));
                    }
                    update();
                });
                form.addEventListener('submit', async event => {
                    event.preventDefault();
                    if (submit.disabled) return;
                    const prayersChange = result.days && data.prayerDebt(store) > 0;
                    const fastChange = result.fast && data.countOf(store, data.FAST.key) > 0;
                    if (prayersChange || fastChange) {
                        const subject = prayersChange && fastChange ? 'namaz ve oruç' : (prayersChange ? 'namaz' : 'oruç');
                        const confirmed = await ns.confirmDialog({
                            title: 'Sayılar değişsin mi?',
                            message: `Takipteki ${subject} kazası sayılarınızın yerine hesaplanan sayılar yazılacak. Kıldıklarınız ve geçmişiniz silinmez.`,
                            confirmLabel: 'Değiştir',
                            cancelLabel: 'Vazgeç'
                        });
                        if (!confirmed) return;
                    }
                    data.applyResult(store, result);
                    commit();
                    close();
                    ns.toast('Hesaplanan kazalar takibe aktarıldı');
                });
                update();
            }
        });
    }

    // ---------- İstatistikler ----------
    function barsHtml(rows) {
        const max = Math.max(1, ...rows.map(row => row.value));
        return `<dl class="tesbihat-kazalar-bars">${rows.map(row => `
            <div${row.value ? '' : ' class="is-zero"'}><dt>${row.label}</dt><dd><span class="tesbihat-kazalar-bar" aria-hidden="true"><i style="width: ${row.value / max * 100}%"></i></span><strong>${number(row.value)}</strong></dd></div>`).join('')}</dl>`;
    }

    function statsHtml() {
        const stats = data.stats(store);
        const others = stats.others.filter(item => item.value || item.left);
        if (!stats.total && !stats.others.some(item => item.value)) {
            return '<p class="tesbihat-kazalar-empty">Henüz kılınan kaza yok. Bir kaza kıldığınızda − düğmesine dokunun; istatistikleriniz burada oluşur.</p>';
        }
        const tiles = [['Toplam', stats.total], ['Bu yıl', stats.year], ['Bu ay', stats.month]];
        return `
            <h3 class="tesbihat-kazalar-subtitle">Kılınan kaza namazları</h3>
            <dl class="tesbihat-kazalar-tiles">${tiles.map(([label, value]) => `<div><dt>${label}</dt><dd>${number(value)} <small>vakit</small></dd></div>`).join('')}</dl>
            ${stats.total ? `
            <h3 class="tesbihat-kazalar-subtitle">Vakitlere göre</h3>${barsHtml(stats.byPrayer)}
            <h3 class="tesbihat-kazalar-subtitle">Yıllara göre</h3>${barsHtml(stats.byYear)}` : ''}
            ${others.length ? `
            <h3 class="tesbihat-kazalar-subtitle">Oruç ve diğer kazalar</h3>
            <ul class="tesbihat-kazalar-others">${others.map(item => `<li><span>${window.escapeHtml(item.label)}</span><span><strong>${number(item.value)}</strong> ${doneVerb(item)} · <strong>${number(item.left)}</strong> kaldı</span></li>`).join('')}</ul>` : ''}`;
    }

    function openStats() {
        openSheet({
            title: 'Kaza istatistikleri',
            icon: 'fa-solid fa-chart-simple',
            render(body) {
                refreshSheet = () => { body.innerHTML = statsHtml(); };
                refreshSheet();
            }
        });
    }

    async function clearAll() {
        if (data.isEmpty(store)) {
            ns.toast('Silinecek bir kayıt yok');
            return;
        }
        const confirmed = await ns.confirmDialog({
            title: 'Tümünü sil',
            message: 'Bütün kaza sayılarınız, geçmişiniz ve istatistikleriniz silinecek. Bu işlem geri alınamaz.',
            confirmLabel: 'Sil',
            cancelLabel: 'Vazgeç'
        });
        if (!confirmed) return;
        store = data.emptyState();
        commit();
    }

    const ACTIONS = Object.freeze({ calculate: openCalculator, stats: openStats, add: openAdd, clear: clearAll });

    ns.kazalar = {
        init() {
            const view = document.querySelector('.tesbihat-tool-view[data-view="kazalar"]');
            if (!view) return;
            const byId = id => document.getElementById(`tesbihatKazalar${id}`);
            elements = {
                view,
                prayers: byId('Prayers'),
                fast: byId('Fast'),
                others: byId('Others')
            };
            load();
            view.addEventListener('click', event => {
                const action = event.target.closest('[data-kaza-action]');
                if (action) {
                    ACTIONS[action.dataset.kazaAction]();
                    return;
                }
                const row = event.target.closest('[data-kaza]');
                if (!row) return;
                const stepButton = event.target.closest('[data-kaza-step]');
                if (stepButton) step(row.dataset.kaza, Number(stepButton.dataset.kazaStep));
                else if (event.target.closest('[data-kaza-open]')) openItem(row.dataset.kaza);
            });
            // Başka sekmede işlenen ya da hesaptan inen kayıt (account-sync.js); çıkışta kayıt silinir.
            window.addEventListener('storage', event => {
                if (event.key !== STORAGE_KEY && event.key !== null) return;
                load();
                render();
            });
        },
        show() {
            if (!elements) return;
            load();
            render();
        },
        hide() {
            closeSheet?.();
        }
    };
})();
