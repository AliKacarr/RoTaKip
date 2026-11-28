// Android uygulamasının sabah/akşam bildirimleri (Firebase/OneSignal olmadan, @capacitor/local-notifications).
// Bildirimler cihazda zamanlanır: metinler (ayet, hadis, dua, söz, hatırlatma) internet varken
// /api/notifications/daily'den toplu indirilir ve sonraki NOTIFICATION_DAYS günün 09.00 ve 21.00'ine dağıtılır.
// Bildirim anında internet gerekmez. Uygulama her açılışta (en fazla REFILL_INTERVAL_MS'de bir) listeyi yeniler.
// Tarayıcıda (web sitesinde) bu dosyanın etkisi yoktur; orada bildirimler OneSignal ile gelir.
(function () {
    'use strict';

    const PREF_KEY = 'rotakip:local-notifications';
    const STATE_KEY = 'rotakip:local-notifications-state';
    const PUSH_CACHE_KEY = 'rotakip:push-enabled'; // tesbihat-home.js zil simgesi
    const CHANNEL_ID = 'gunluk-hatirlatmalar';
    const SLOTS = Object.freeze([{ hour: 9, minute: 0 }, { hour: 21, minute: 0 }]);
    const NOTIFICATION_DAYS = 60;
    const REFILL_INTERVAL_MS = 24 * 60 * 60 * 1000;
    // Kalan bildirim bu sayının altına düşerse (ör. uygulama uzun süre açılmadıysa) süre beklenmeden yenilenir.
    const MIN_PENDING = 20;
    const FETCH_TIMEOUT_MS = 10000;
    // İlk açılışta internet yoksa ve daha önce hiç liste indirilmediyse kullanılır.
    const FALLBACK_ITEMS = Object.freeze([
        { heading: 'Bir Ayet', message: "Andolsun ki, Resûlullah, sizin için, Allah'a ve Ahiret gününe kavuşmayı umanlar ve Allah'ı çok zikredenler için güzel bir örnektir. (Ahzâb sûresi, 33/21)" },
        { heading: 'Bir Hadis', message: "İlmin tâlibi (talebesi), Rahman'ın tâlibidir. İlmin talipçisi, İslâm'ın rüknüdür. Onun ser-ü mükâfatı, Peygamberlerle beraber verilir. (Hadis-i Şerif)" },
        { heading: 'Bir Dua', message: "Allah'ım! Senden Seni sevmeyi Seni sevenleri sevmeyi ve Senin sevgine ulaştıran ameli yapmayı isterim. Allah'ım! Senin sevgini, bana canımdan, ailemden ve soğuk sudan daha sevgili kıl. (Tirmizî, Deavât,73)" },
        { heading: 'Bir Hatırlatma', message: 'Her gün küçük adımlarla büyük hedeflere ulaşabilirsin. Bugün de bir adım at!' }
    ]);

    const LocalNotifications = window.isNativeApp?.() ? window.Capacitor?.Plugins?.LocalNotifications : null;
    let busy = null;

    function readJson(key) {
        try {
            return JSON.parse(window.localStorage.getItem(key) || 'null');
        } catch (_error) {
            return null;
        }
    }

    function writeStorage(key, value) {
        try {
            window.localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
        } catch (_error) {
            // Depolama kapalı: tercih bu oturumda geçerli kalır.
        }
    }

    function isPreferred() {
        try {
            return window.localStorage.getItem(PREF_KEY) === '1';
        } catch (_error) {
            return false;
        }
    }

    // Bildirim durumunu sayfaya duyurur (Tesbihat zil simgesi ve bildirim paneli `rotakip:push-state`i dinler).
    function publishState(enabled) {
        window.rotakipPushEnabled = enabled;
        writeStorage(PUSH_CACHE_KEY, enabled ? '1' : '0');
        window.dispatchEvent(new CustomEvent('rotakip:push-state', { detail: { enabled } }));
    }

    async function hasDisplayPermission() {
        try {
            const { display } = await LocalNotifications.checkPermissions();
            return display === 'granted';
        } catch (_error) {
            return false;
        }
    }

    async function canScheduleExact() {
        try {
            const { exact_alarm: exactAlarm } = await LocalNotifications.checkExactNotificationSetting();
            return exactAlarm === 'granted';
        } catch (_error) {
            return false;
        }
    }

    async function fetchItems() {
        const count = NOTIFICATION_DAYS * SLOTS.length;
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        try {
            const response = await fetch(`/api/notifications/daily?count=${count}`, {
                cache: 'no-store',
                signal: controller.signal
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const { notifications } = await response.json();
            const items = Array.isArray(notifications)
                ? notifications.filter(item => item && typeof item.message === 'string' && item.message.trim())
                : [];
            if (!items.length) throw new Error('Boş bildirim listesi');
            return items;
        } finally {
            window.clearTimeout(timer);
        }
    }

    function pad(value) {
        return String(value).padStart(2, '0');
    }

    // Kimlik tarih ve saatten türetilir (ör. 2026112901): aynı güne yeniden zamanlanan bildirim eskisinin yerine geçer.
    function notificationId(date, slotIndex) {
        return Number(`${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(slotIndex + 1)}`);
    }

    function buildNotifications(items, exact) {
        const now = Date.now();
        const today = new Date();
        const notifications = [];
        for (let day = 0; day < NOTIFICATION_DAYS + 1 && notifications.length < NOTIFICATION_DAYS * SLOTS.length; day += 1) {
            SLOTS.forEach((slot, slotIndex) => {
                const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() + day, slot.hour, slot.minute, 0, 0);
                if (at.getTime() <= now + 60 * 1000) return;
                const item = items[notifications.length % items.length];
                const message = item.message.trim();
                notifications.push({
                    id: notificationId(at, slotIndex),
                    title: item.heading || 'RoTaKip',
                    body: message,
                    largeBody: message,
                    channelId: CHANNEL_ID,
                    autoCancel: true,
                    // Kesin saat izni yoksa false gönderilir; yoksa eklenti her zamanlamada izin ekranını açar.
                    isExactNotification: exact,
                    schedule: { at, allowWhileIdle: true },
                    extra: { kind: 'daily', source: item.source || '' }
                });
            });
        }
        return notifications;
    }

    async function cancelScheduled() {
        const ids = new Set();
        try {
            const { notifications } = await LocalNotifications.getPending();
            (notifications || []).forEach(notification => ids.add(Number(notification.id)));
        } catch (_error) {
            // Bekleyenler okunamazsa yalnızca kayıtlı kimlikler iptal edilir.
        }
        // Gösterilip kaldırılmamış eski bildirimlerin eklenti kayıtları da temizlensin diye önceki kimlikler de iptal edilir.
        const state = readJson(STATE_KEY);
        (Array.isArray(state?.ids) ? state.ids : []).forEach(id => ids.add(Number(id)));
        const notifications = Array.from(ids).filter(Number.isInteger).map(id => ({ id }));
        if (notifications.length) await LocalNotifications.cancel({ notifications });
    }

    async function ensureChannel() {
        try {
            await LocalNotifications.createChannel({
                id: CHANNEL_ID,
                name: 'Günlük hatırlatmalar',
                description: "Her gün 09.00 ve 21.00'de ayet, hadis, dua veya Risale-i Nur hatırlatmaları",
                importance: 3,
                visibility: 1
            });
        } catch (error) {
            console.warn('Bildirim kanalı oluşturulamadı:', error);
        }
    }

    // Listeyi indirir (olmazsa son indirilen ya da yedek metinlerle) ve önümüzdeki günleri yeniden zamanlar.
    async function refill() {
        const previous = readJson(STATE_KEY);
        let items = null;
        let fetched = false;
        try {
            items = await fetchItems();
            fetched = true;
        } catch (error) {
            console.warn('Bildirim metinleri indirilemedi:', error);
            items = Array.isArray(previous?.items) && previous.items.length ? previous.items : FALLBACK_ITEMS.slice();
        }

        const notifications = buildNotifications(items, await canScheduleExact());
        await ensureChannel();
        await cancelScheduled();
        await LocalNotifications.schedule({ notifications });
        writeStorage(STATE_KEY, {
            // İndirilemediyse süre ilerletilmez: internet gelince ilk açılışta yeniden denenir.
            refilledAt: fetched ? Date.now() : Number(previous?.refilledAt) || 0,
            ids: notifications.map(notification => notification.id),
            items
        });
    }

    function runExclusive(task) {
        if (busy) return busy;
        busy = Promise.resolve().then(task).finally(() => {
            busy = null;
        });
        return busy;
    }

    // Kullanıcı "Bildirimleri Aç"a bastığında: izin istenir, bildirimler zamanlanır. Sonuç: { enabled, reason? }.
    function enable() {
        return runExclusive(async () => {
            let granted = await hasDisplayPermission();
            if (!granted) {
                try {
                    granted = (await LocalNotifications.requestPermissions()).display === 'granted';
                } catch (_error) {
                    granted = false;
                }
            }
            if (!granted) {
                publishState(false);
                return { enabled: false, reason: 'permission' };
            }
            try {
                await refill();
            } catch (error) {
                console.warn('Bildirimler zamanlanamadı:', error);
                publishState(false);
                return { enabled: false, reason: 'error' };
            }
            writeStorage(PREF_KEY, '1');
            publishState(true);
            return { enabled: true };
        });
    }

    function disable() {
        return runExclusive(async () => {
            writeStorage(PREF_KEY, '0');
            try {
                await cancelScheduled();
            } catch (error) {
                console.warn('Bildirimler iptal edilemedi:', error);
            }
            writeStorage(STATE_KEY, { refilledAt: 0, ids: [], items: readJson(STATE_KEY)?.items || [] });
            publishState(false);
            return { enabled: false };
        });
    }

    // Uygulama açılışında: bildirimler açıksa ve liste eskidiyse (ya da azaldıysa) yenilenir.
    function syncOnLaunch() {
        if (!isPreferred()) return;
        runExclusive(async () => {
            if (!await hasDisplayPermission()) {
                // İzin telefon ayarlarından kaldırılmış: tercih korunur, izin geri verilince düğmeyle yeniden açılır.
                publishState(false);
                return;
            }
            publishState(true);
            const state = readJson(STATE_KEY);
            const stale = Date.now() - (Number(state?.refilledAt) || 0) >= REFILL_INTERVAL_MS;
            let pendingCount = 0;
            try {
                pendingCount = (await LocalNotifications.getPending()).notifications?.length || 0;
            } catch (_error) {
                pendingCount = 0;
            }
            if ((stale && navigator.onLine !== false) || pendingCount < MIN_PENDING) await refill();
        }).catch(error => console.warn('Bildirimler yenilenemedi:', error));
    }

    window.RoTaKipLocalNotifications = {
        isSupported: () => Boolean(LocalNotifications),
        isEnabled: () => window.rotakipPushEnabled === true,
        enable,
        disable
    };

    if (!LocalNotifications) return;

    // Zil simgesi ilk çizimde doğru görünsün: kesin durum (izin) aşağıda eşzamansız doğrulanır.
    window.rotakipPushEnabled = isPreferred();

    const startWhenIdle = () => {
        if ('requestIdleCallback' in window) window.requestIdleCallback(syncOnLaunch, { timeout: 5000 });
        else window.setTimeout(syncOnLaunch, 2000);
    };
    if (document.readyState === 'complete') startWhenIdle();
    else window.addEventListener('load', startWhenIdle, { once: true });
})();
