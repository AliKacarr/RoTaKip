(function () {
    const ns = window.RoTaKipTesbihat;

    const gregorianFormatter = new Intl.DateTimeFormat('tr-TR', {
        timeZone: ns.TIME_ZONE,
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });
    // Diyanet (Din İşleri Yüksek Kurulu): kerahat güneş doğduktan sonra ve akşamdan önce 40-50 dk, öğleden önce ~10 dk sürer.
    const KERAHAT_SUN_SECONDS = 45 * 60;
    const KERAHAT_NOON_SECONDS = 10 * 60;
    let hijriFormatter = null;
    try {
        hijriFormatter = new Intl.DateTimeFormat('tr-TR-u-ca-islamic-umalqura-nu-latn', {
            timeZone: ns.TIME_ZONE,
            day: 'numeric',
            month: 'numeric',
            year: 'numeric'
        });
    } catch (_error) {
        hijriFormatter = null;
    }

    let elements = null;
    let notificationPanel = null;
    let pushStateBound = false;

    const PUSH_CACHE_KEY = 'rotakip:push-enabled';

    // Bildirimlerin açık olup olmadığı: true / false, bilinmiyorsa null.
    // Kesin kaynak OneSignal'dır (public/push/onesignal-init.js `rotakipPushEnabled`); SDK boşta geç yüklendiği
    // için ondan önce tarayıcı izni (verilmediyse bildirim zaten kapalıdır) ve son bilinen durum kullanılır.
    function readPushState() {
        if (typeof window.rotakipPushEnabled === 'boolean') return window.rotakipPushEnabled;
        if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') return false;
        try {
            const cached = window.localStorage.getItem(PUSH_CACHE_KEY);
            if (cached === '1') return true;
            if (cached === '0') return false;
        } catch (_error) {
            // Depolama kapalı: durum bilinmiyor sayılır.
        }
        return null;
    }

    // Zil simgesi değişmez; bildirimlerin açık/kapalı durumu yalnız erişilebilir ad ve ipucunda yer alır.
    function renderNotificationIcon(enabled) {
        const button = elements?.notificationButton;
        if (!button || typeof enabled !== 'boolean') return;
        const label = enabled ? 'Bildirimler (açık)' : 'Bildirimler (kapalı)';
        button.setAttribute('aria-label', label);
        button.title = label;
    }

    function queryElements() {
        return {
            view: document.querySelector('.tesbihat-view[data-view="home"]'),
            hero: document.getElementById('tesbihatHero'),
            notificationButton: document.getElementById('tesbihatNotificationButton'),
            currentName: document.getElementById('tesbihatHeroCurrent'),
            // Kartın üstündeki konum düğmesi ve karttaki konum adı.
            locationNames: document.querySelectorAll('.tesbihat-view[data-view="home"] [data-current-location], #tesbihatCurrentLocation'),
            countdownLabel: document.getElementById('tesbihatCountdownLabel'),
            countdownMain: document.getElementById('tesbihatCountdownMain'),
            countdownSeconds: document.getElementById('tesbihatCountdownSeconds'),
            gregorianDate: document.getElementById('tesbihatGregorianDate'),
            hijriDate: document.getElementById('tesbihatHijriDate'),
            status: document.getElementById('tesbihatHomeStatus'),
            times: document.querySelectorAll('#tesbihatTimes [data-period]'),
            timesPanel: document.getElementById('tesbihatTimesPanel'),
            timesDrawer: document.getElementById('tesbihatTimesDrawer'),
            timesMore: document.getElementById('tesbihatTimesMore'),
            extraTimes: document.querySelectorAll('#tesbihatTimesMore [data-extra-time]'),
            timesToggle: document.getElementById('tesbihatTimesToggle')
        };
    }

    // Tarayıcıların tr yerel ayarı Hicrî ay adlarını Miladî adlarla karıştırabildiği için ay numarası kendi tablomuzla adlandırılır.
    const HIJRI_MONTHS = Object.freeze([
        'Muharrem', 'Safer', 'Rebiülevvel', 'Rebiülahir', 'Cemaziyelevvel', 'Cemaziyelahir',
        'Recep', 'Şaban', 'Ramazan', 'Şevval', 'Zilkade', 'Zilhicce'
    ]);

    function formatHijriDate() {
        if (!hijriFormatter) return '';
        try {
            const parts = {};
            hijriFormatter.formatToParts(new Date()).forEach(part => {
                parts[part.type] = part.value;
            });
            const monthName = HIJRI_MONTHS[Number(parts.month) - 1];
            if (!monthName || !parts.day || !parts.year) return '';
            return `${parts.day} ${monthName} ${parts.year}`;
        } catch (_error) {
            return '';
        }
    }

    function pad(value) {
        return String(value).padStart(2, '0');
    }

    function renderCountdown(schedule) {
        if (!schedule?.next) {
            elements.countdownLabel.textContent = '';
            elements.countdownMain.textContent = '--:--';
            elements.countdownSeconds.textContent = '';
            return;
        }
        const remaining = Math.max(0, schedule.next.remaining);
        const hours = Math.floor(remaining / 3600);
        const minutes = Math.floor((remaining % 3600) / 60);
        const seconds = remaining % 60;
        // Kartta şu anki vaktin adı yazar; sıradaki vaktin adı burada geçerse ikisi karışır.
        elements.countdownLabel.textContent = 'Vaktin çıkmasına';
        elements.countdownMain.textContent = `${pad(hours)}:${pad(minutes)}`;
        elements.countdownSeconds.textContent = `:${pad(seconds)}`;
    }

    function renderHero(snapshot) {
        const { schedule, location } = snapshot;
        const periodKey = schedule?.current.key || 'yatsi';
        elements.hero.dataset.period = periodKey;
        // Başlık şu anki vakittir; geri sayım bu vaktin bitmesine (sıradaki vakte) kalan süreyi gösterir.
        elements.currentName.textContent = schedule ? schedule.current.label : 'Namaz Vakitleri';
        const locationName = ns.formatLocation(location) || 'Konum seçilmedi';
        elements.locationNames.forEach(item => { item.textContent = locationName; });
        elements.gregorianDate.textContent = gregorianFormatter.format(new Date());
        elements.hijriDate.textContent = formatHijriDate();
        renderCountdown(schedule);
    }

    // Yan yana altı vakit: saatler yazılır, içinde bulunulan vakit vurgulanır.
    function renderTimes({ schedule }) {
        elements.times.forEach(item => {
            const period = item.dataset.period;
            const isCurrent = period === schedule?.current.key;
            item.querySelector('.tesbihat-times-value').textContent = schedule?.todayRow[period] || '--:--';
            item.classList.toggle('is-current', isCurrent);
            if (isCurrent) item.setAttribute('aria-current', 'time');
            else item.removeAttribute('aria-current');
        });
    }

    function formatClock(seconds) {
        const minutes = Math.round(seconds / 60) % (24 * 60);
        return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
    }

    // Günün vakitlerinden hesaplanan nafile, gece ve kerahat vakitleri. Tek saat başlangıçtır, kerahat aralık olarak yazılır.
    function computeExtraTimes({ todayRow, tomorrowRow, currentIndex }) {
        const [gunes, ogle, aksam] = ['gunes', 'ogle', 'aksam'].map(key => ns.timeToSeconds(todayRow[key]));
        // Gece akşamdan imsaka kadardır: imsaktan önce bakılıyorsa içinde bulunulan gece, sonra bakılıyorsa gelecek gece.
        const nextImsak = currentIndex < 0 ? null : ns.timeToSeconds(tomorrowRow?.imsak);
        const imsak = (nextImsak ?? ns.timeToSeconds(todayRow.imsak)) + 24 * 3600;
        const night = imsak - aksam;
        const range = (start, end) => `${formatClock(start)}–${formatClock(end)}`;
        return {
            israk: formatClock(gunes + KERAHAT_SUN_SECONDS),
            // Kuşluğun faziletli vakti: gündüzün dörtte biri geçince.
            duha: formatClock(gunes + (aksam - gunes) / 4),
            evvabin: formatClock(aksam),
            gece1: formatClock(aksam + night / 3),
            gece2: formatClock(aksam + night * 2 / 3),
            // Seher: gecenin son altıda biri.
            seher: formatClock(imsak - night / 6),
            kerahatGunes: range(gunes, gunes + KERAHAT_SUN_SECONDS),
            kerahatOgle: range(ogle - KERAHAT_NOON_SECONDS, ogle),
            kerahatAksam: range(aksam - KERAHAT_SUN_SECONDS, aksam)
        };
    }

    // Panelin altındaki çekmece; vakit verisi yoksa hiç görünmez.
    function renderExtraTimes({ schedule }) {
        elements.timesDrawer.hidden = !schedule;
        if (!schedule) return;
        const times = computeExtraTimes(schedule);
        elements.extraTimes.forEach(item => {
            item.textContent = times[item.dataset.extraTime];
        });
    }

    // Kayan çekmecenin animasyonları; yarıda yeniden basılırsa bulundukları yerden geri döner.
    let timesMotion = null;

    // Çekmecenin yüksekliği canlandırılmaz: düzen açılışta başta, kapanışta sonda bir kez değişir; aradaki
    // kareler yalnız transform'dur (ana iş parçacığını ve sayfa düzenini beklemez).
    function toggleExtraTimes() {
        const { timesPanel: panel, timesDrawer: drawer, timesMore: more, timesToggle: toggle } = elements;
        const open = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.setAttribute('aria-expanded', String(open));
        toggle.querySelector('span').textContent = open ? 'Namaz vakitlerini gör' : 'Tüm vakitleri gör';
        if (timesMotion) {
            timesMotion.forEach(animation => animation.reverse());
            return;
        }

        panel.classList.add('is-open');
        const distance = more.offsetHeight;
        const page = document.scrollingElement;
        // Sayfa sonundayken kapanışta kaydırma konumu da kısalır; kayma bununla çakışıp sıçramasın.
        const clamps = !open && page.scrollTop > page.scrollHeight - page.clientHeight - distance;
        if (!distance || clamps || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            panel.classList.toggle('is-open', open);
            return;
        }

        const moving = [drawer, document.getElementById('footerRoot')];
        for (let node = panel.nextElementSibling; node; node = node.nextElementSibling) moving.push(node);
        const closed = { transform: `translateY(${-distance}px)` };
        const opened = { transform: 'translateY(0)' };
        panel.classList.add('is-moving');
        const motion = moving.filter(Boolean).map(node => node.animate(
            open ? [closed, opened] : [opened, closed],
            { duration: 320, easing: 'ease', fill: 'both' }
        ));
        timesMotion = motion;
        motion[0].onfinish = () => {
            // Son düzen ile kaymanın kalkması aynı karede olur.
            panel.classList.toggle('is-open', toggle.getAttribute('aria-expanded') === 'true');
            panel.classList.remove('is-moving');
            motion.forEach(animation => animation.cancel());
            timesMotion = null;
        };
    }

    function renderStatus(snapshot) {
        let message = '';
        if (!snapshot.hasPayload) {
            message = 'Namaz vakitleri yüklenemedi. Tesbihatlara yine de ulaşabilirsiniz.';
        } else if (!snapshot.schedule) {
            message = 'Bu konum için bugünün namaz vakitleri henüz eklenmedi.';
        }
        elements.status.textContent = message;
        elements.status.hidden = !message;
    }

    function render() {
        const snapshot = ns.schedule.snapshot();
        renderHero(snapshot);
        renderTimes(snapshot);
        renderExtraTimes(snapshot);
        renderStatus(snapshot);
    }

    // Android uygulamasında bildirimler cihazda zamanlanır (shared/native-notifications.js); eklentisi
    // olmayan eski uygulama sürümlerinde null döner ve paneldeki Bildirimler bölümü gizli kalır.
    function getLocalNotifications() {
        const local = window.RoTaKipLocalNotifications;
        return window.isNativeApp?.() && local?.isSupported() ? local : null;
    }

    // Uygulamada panelin içeriğini OneSignal yerine biz çizeriz; yazı ve düğme sitedeki Custom Link ile aynıdır.
    function renderLocalNotificationContent(container) {
        container.innerHTML = `
            <p class="tesbihat-local-notification-text">Her gün 08.30'da bir hadis-i şerif, 12.30'da bir ayet meali ve 20.00'de bir Risale-i Nur vecizesi alın:</p>
            <button type="button" class="tesbihat-local-notification-toggle" data-local-notification-toggle></button>
        `;
        updateLocalNotificationToggle();
    }

    function updateLocalNotificationToggle({ busy = false } = {}) {
        const toggle = notificationPanel?.querySelector('[data-local-notification-toggle]');
        if (!toggle) return;
        const enabled = getLocalNotifications()?.isEnabled() === true;
        toggle.textContent = enabled ? '🔕 Bildirimleri Kapat' : '🔔 Bildirimleri Aç';
        toggle.setAttribute('aria-pressed', String(enabled));
        toggle.setAttribute('aria-busy', String(busy));
        toggle.disabled = busy;
    }

    async function toggleLocalNotifications() {
        const local = getLocalNotifications();
        if (!local) return;
        const enabling = !local.isEnabled();
        updateLocalNotificationToggle({ busy: true });
        const result = enabling ? await local.enable() : await local.disable();
        updateLocalNotificationToggle();
        if (enabling && result.enabled) {
            ns.toast('Bildirimler açıldı');
        } else if (result.reason === 'permission') {
            ns.toast('Bildirim izni verilmedi. Ayarlar › Uygulamalar › RoTaKip › Bildirimler bölümünden izin verebilirsiniz.', 'error');
        } else if (result.reason === 'error') {
            ns.toast('Bildirimler açılamadı. Lütfen tekrar deneyin.', 'error');
        } else if (!enabling) {
            ns.toast('Bildirimler kapatıldı');
        }
    }

    // OneSignal içeriği hazır olana kadar panelde bir açıklama durur (SDK engellenirse açıklama kalır). SDK önce yazıyı,
    // sonra düğmeyi eklediği için düğme beklenir. Panel o sırada açıksa bölüm yumuşakça açılarak eklenir.
    function revealNotificationsWhenReady(panel) {
        const section = panel.querySelector('[data-notification-section]');
        const container = section.querySelector('.onesignal-customlink-container');
        const observer = new MutationObserver(() => {
            if (!container.querySelector('button')) return;
            observer.disconnect();
            window.clearTimeout(panelStatusTimer);
            panel.querySelector('[data-notification-status]').hidden = true;
            section.classList.toggle('is-entering', !panel.hidden && !prefersReducedMotion());
            section.hidden = false;
        });
        section.addEventListener('animationend', event => {
            if (event.target === section) section.classList.remove('is-entering');
        });
        observer.observe(container, { childList: true, subtree: true });
    }

    // Panel sekme görünümünün dışında (body) durur: sekme geçiş animasyonu `position: fixed`
    // öğelerin konumunu bozar. İçindeki kap, OneSignal Custom Link'inin yerleştiği yerdir ve
    // SDK yüklenmeden önce DOM'da hazır bulunması için başlangıçta (gizli) oluşturulur.
    // Başlık sabit kalır; içerik ekrana sığmazsa `.tesbihat-notification-body` kendi içinde kayar.
    function ensureNotificationPanel() {
        if (notificationPanel?.isConnected) return notificationPanel;
        notificationPanel = document.getElementById('tesbihatNotificationPanel');
        if (notificationPanel) return notificationPanel;

        notificationPanel = document.createElement('div');
        notificationPanel.id = 'tesbihatNotificationPanel';
        notificationPanel.className = 'tesbihat-dialog-backdrop';
        notificationPanel.hidden = true;
        notificationPanel.innerHTML = `
            <div class="tesbihat-dialog tesbihat-notification-dialog" role="dialog" aria-modal="true" aria-labelledby="tesbihatNotificationTitle">
                <div class="tesbihat-notification-dialog-header">
                    <h2 id="tesbihatNotificationTitle">Bildirimler</h2>
                    <button type="button" class="tesbihat-notification-close" data-notification-close aria-label="Kapat"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                </div>
                <div class="tesbihat-notification-body">
                    <p class="tesbihat-panel-status" data-notification-status role="status">Bildirimler hazırlanıyor…</p>
                    <div class="tesbihat-panel-notifications" data-notification-section hidden>
                        <div class="onesignal-customlink-container"></div>
                    </div>
                </div>
            </div>
        `;
        notificationPanel.addEventListener('click', event => {
            if (event.target === notificationPanel || event.target.closest('[data-notification-close]')) {
                closeNotificationPanel();
                return;
            }
            if (event.target.closest('[data-local-notification-toggle]')) toggleLocalNotifications();
        });
        // Uygulamada web push çalışmaz; yerel bildirim eklentisi olmayan eski sürümlerde güncelleme önerilir.
        const status = notificationPanel.querySelector('[data-notification-status]');
        if (getLocalNotifications()) {
            status.hidden = true;
            renderLocalNotificationContent(notificationPanel.querySelector('.onesignal-customlink-container'));
            notificationPanel.querySelector('[data-notification-section]').hidden = false;
        } else if (!window.isNativeApp?.()) {
            revealNotificationsWhenReady(notificationPanel);
        } else {
            status.textContent = 'Bildirim almak için RoTaKip uygulamasını güncelleyin.';
        }
        document.body.appendChild(notificationPanel);
        return notificationPanel;
    }

    function onNotificationKeyDown(event) {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        closeNotificationPanel();
    }

    const PANEL_CLOSE_MS = 220;
    const PANEL_STATUS_WAIT_MS = 10000;
    let panelStatusTimer = 0;
    let panelCloseToken = 0;

    function prefersReducedMotion() {
        return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    }

    function openNotificationPanel() {
        const panel = ensureNotificationPanel();
        if (!panel.hidden && !panel.classList.contains('is-closing')) return;
        // Kapanırken yeniden açılırsa kapanış yarıda bırakılır.
        panelCloseToken += 1;
        panel.classList.remove('is-closing');
        if (getLocalNotifications()) updateLocalNotificationToggle();
        panel.querySelector('.tesbihat-notification-body').scrollTop = 0;
        panel.hidden = false;
        document.addEventListener('keydown', onNotificationKeyDown, true);
        panel.querySelector('[data-notification-close]').focus({ preventScroll: true });
        // Panel açıldığında SDK'nın boşta beklemesi gerekmez; zaten yüklenmişse bu çağrı etkisizdir.
        if (typeof window.loadOneSignalDeferred === 'function') window.loadOneSignalDeferred();
        const status = panel.querySelector('[data-notification-status]');
        if (status.hidden || window.isNativeApp?.()) return;
        window.clearTimeout(panelStatusTimer);
        panelStatusTimer = window.setTimeout(() => {
            status.textContent = 'Bildirimler bu tarayıcıda açılamadı. Reklam engelleyici kullanıyorsanız RoTaKip için kapatıp sayfayı yenileyin.';
        }, PANEL_STATUS_WAIT_MS);
    }

    // Kapanış: arka plan solar, pencere hafifçe aşağı kayarak kaybolur; sonra `hidden` verilir.
    function closeNotificationPanel() {
        const panel = notificationPanel;
        if (!panel || panel.hidden || panel.classList.contains('is-closing')) return;
        document.removeEventListener('keydown', onNotificationKeyDown, true);
        elements?.notificationButton.focus({ preventScroll: true });
        const token = ++panelCloseToken;
        const finish = () => {
            if (token !== panelCloseToken) return;
            panel.classList.remove('is-closing');
            panel.hidden = true;
        };
        if (prefersReducedMotion()) {
            finish();
            return;
        }
        panel.classList.add('is-closing');
        window.setTimeout(finish, PANEL_CLOSE_MS);
    }

    // Araçlardaki Tesbihat kutusu (tesbihat-tab.js) Kitaplık'taki Tesbihat kitabını o vaktin sayfasında açar; diğer vakitlere kitabın içinden
    // geçilir (tesbihat-utils.js). Kitap açılamıyorsa (internetsiz ve indirilmemiş) sekme okuyucusu açılır.
    async function openVakit(vakitKey) {
        if (!ns.findVakit(vakitKey)) return;
        if (await ns.tesbihatBookAvailable()) ns.openTesbihatBook(vakitKey);
        else ns.navigate({ view: 'reader', vakit: vakitKey, tur: ns.preferredTur() });
    }

    function bindEvents() {
        elements.view.addEventListener('click', event => {
            if (event.target.closest('#tesbihatNotificationButton')) {
                // Uygulamanın yeni sürümünde Bildirimler sayfasını açar (tesbihat-settings.js);
                // web sitesinde ve eski sürümlerde Bildirimler paneli açılır.
                if (ns.settings?.isAvailable()) ns.navigate({ view: 'settings' });
                else openNotificationPanel();
                return;
            }
            if (event.target.closest('#tesbihatTimesToggle')) {
                toggleExtraTimes();
                return;
            }
            if (event.target.closest('[data-open-location]')) ns.navigate({ view: 'location' });
        });

        ns.schedule.subscribe((reason, detail) => {
            if (reason === 'times' || detail.periodChanged) {
                render();
                return;
            }
            renderCountdown(ns.schedule.snapshot().schedule);
        });
    }

    ns.home = {
        init() {
            elements = queryElements();
            bindEvents();
            ensureNotificationPanel();
            renderNotificationIcon(readPushState());
            // Olay dinleyicisi sayfa ömrü boyunca tek kez bağlanır; güncel düğmeye `elements` üzerinden ulaşır.
            if (!pushStateBound) {
                pushStateBound = true;
                window.addEventListener('rotakip:push-state', event => {
                    renderNotificationIcon(event.detail?.enabled);
                    if (getLocalNotifications() && notificationPanel?.hidden) updateLocalNotificationToggle();
                });
            }
            if (typeof window.scheduleOneSignalLoad === 'function') window.scheduleOneSignalLoad();
        },
        openVakit,
        render
    };
})();
