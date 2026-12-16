// Android uygulamasının günlük hatırlatmaları (Firebase/OneSignal olmadan, @capacitor/local-notifications).
// Kullanıcı Tesbihat › Bildirim ayarlarında en fazla MAX_SLOTS hatırlatma kurar: her birinin saati ve içerik türleri
// (ayet, hadis, dua, söz, hatırlatma) ayrıdır; varsayılan 09.00 ve 21.00, tüm türler. Metinler internet varken
// /api/notifications/daily'den (aynı tür kümesi için tek istek) toplu indirilir ve sonraki günlere dağıtılır.
// Bildirim anında internet gerekmez. Uygulama her açılışta (en fazla REFILL_INTERVAL_MS'de bir) listeyi yeniler.
// Tarayıcıda (web sitesinde) bu dosyanın etkisi yoktur; orada bildirimler OneSignal ile gelir.
(function () {
    'use strict';

    const PREF_KEY = 'rotakip:local-notifications';
    // Hatırlatmalar: [{ hour, minute, types }]. Türler sunucudaki DAILY_NOTIFICATION_TYPES ile aynıdır.
    const SLOTS_KEY = 'rotakip:local-notifications-slots';
    // Önceki sürümün tek tür seçimi: hatırlatmalar hiç kaydedilmediyse 09.00 ve 21.00'e bu türlerle taşınır.
    const LEGACY_TYPES_KEY = 'rotakip:local-notifications-types';
    const TYPES = Object.freeze(['ayet', 'hadis', 'dua', 'soz']);
    const MAX_SLOTS = 6;
    const STATE_KEY = 'rotakip:local-notifications-state';
    const PUSH_CACHE_KEY = 'rotakip:push-enabled'; // tesbihat-home.js zil simgesi
    const CHANNEL_ID = 'gunluk-hatirlatmalar';
    // Android bir uygulamanın aynı anda ~500 alarmına izin verir: en fazla bu kadar bildirim önceden kurulur;
    // hatırlatma sayısı arttıkça ileriye dönük gün sayısı kısalır (2 hatırlatma → 60 gün, 6 → 20 gün).
    const MAX_SCHEDULED = 120;
    const MAX_DAYS = 60;
    const REFILL_INTERVAL_MS = 24 * 60 * 60 * 1000;
    // Kalan bildirim bu sayının altına düşerse (ör. uygulama uzun süre açılmadıysa) süre beklenmeden yenilenir.
    const MIN_PENDING = 20;
    const FETCH_TIMEOUT_MS = 10000;
    // İlk açılışta internet yoksa ve daha önce hiç liste indirilmediyse kullanılır (yalnız hatırlatmanın türlerine uyanlar).
    const FALLBACK_ITEMS = Object.freeze([
        { source: 'ayet', heading: 'Bir Ayet', message: "Andolsun ki, Resûlullah, sizin için, Allah'a ve Ahiret gününe kavuşmayı umanlar ve Allah'ı çok zikredenler için güzel bir örnektir. (Ahzâb sûresi, 33/21)" },
        { source: 'hadis', heading: 'Bir Hadis', message: "İlmin tâlibi (talebesi), Rahman'ın tâlibidir. İlmin talipçisi, İslâm'ın rüknüdür. Onun ser-ü mükâfatı, Peygamberlerle beraber verilir. (Hadis-i Şerif)" },
        { source: 'dua', heading: 'Bir Dua', message: "Allah'ım! Senden Seni sevmeyi Seni sevenleri sevmeyi ve Senin sevgine ulaştıran ameli yapmayı isterim. Allah'ım! Senin sevgini, bana canımdan, ailemden ve soğuk sudan daha sevgili kıl. (Tirmizî, Deavât,73)" }
    ]);
    // Tür → sunucunun döndürdüğü `source` (inspiration.service.js DAILY_NOTIFICATION_SOURCES); `source`u olmayan
    // eski kayıtlar başlıktan tanınır.
    const SOURCE_OF_TYPE = Object.freeze({ ayet: 'ayet', hadis: 'hadis', dua: 'dua', soz: 'vecize' });
    const SOURCE_OF_HEADING = Object.freeze({ 'Bir Ayet': 'ayet', 'Bir Hadis': 'hadis', 'Bir Dua': 'dua', 'Bir Söz': 'vecize' });
    // Saati bu kadar yakın olan bildirim de bugüne kurulur (ör. 17.25'te 17.26'ya kurulan hatırlatma).
    const MIN_LEAD_MS = 5 * 1000;

    const LocalNotifications = window.isNativeApp?.() ? window.Capacitor?.Plugins?.LocalNotifications : null;
    // Zamanlama işleri sırayla çalışır: süren bir yenilemenin sonucunu paylaşmak yerine sonraki iş onun
    // ardından güncel hatırlatmalarla yeniden çalışır.
    let queue = Promise.resolve();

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

    function validTypes(value) {
        return TYPES.filter(type => Array.isArray(value) && value.includes(type));
    }

    function normalizeSlots(value) {
        const seen = new Set();
        const slots = [];
        (Array.isArray(value) ? value : []).forEach(slot => {
            const hour = Number(slot?.hour);
            const minute = Number(slot?.minute);
            let types = validTypes(slot?.types);
            // Kaldırılan türlerden (ör. eski "hatirlatma") başka tür seçmemiş hatırlatma silinmez, tüm türlere döner.
            if (!types.length && Array.isArray(slot?.types) && slot.types.length) types = TYPES.slice();
            if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return;
            if (!types.length || seen.has(hour * 60 + minute) || slots.length >= MAX_SLOTS) return;
            seen.add(hour * 60 + minute);
            slots.push({ hour, minute, types });
        });
        return slots.sort((a, b) => (a.hour * 60 + a.minute) - (b.hour * 60 + b.minute));
    }

    function selectedSlots() {
        const saved = normalizeSlots(readJson(SLOTS_KEY));
        if (saved.length) return saved;
        const legacy = validTypes(readJson(LEGACY_TYPES_KEY));
        const types = legacy.length ? legacy : TYPES.slice();
        return [{ hour: 9, minute: 0, types }, { hour: 21, minute: 0, types: types.slice() }];
    }

    function typesKey(types) {
        return TYPES.filter(type => types.includes(type)).join(',');
    }

    function slotsSignature(slots) {
        return slots.map(slot => `${slot.hour}:${slot.minute}=${typesKey(slot.types)}`).join('|');
    }

    function dayCount(slots) {
        return Math.min(MAX_DAYS, Math.floor(MAX_SCHEDULED / Math.max(1, slots.length)));
    }

    function shuffled(items) {
        const copy = items.slice();
        for (let index = copy.length - 1; index > 0; index -= 1) {
            const swapIndex = Math.floor(Math.random() * (index + 1));
            [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
        }
        return copy;
    }

    // Sunucu seçilen türlerin bütün metinleri arasından tekrar etmeden, eşit şansla seçer.
    async function fetchItems(types, count) {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        try {
            const response = await fetch(`/api/notifications/daily?count=${count}&types=${encodeURIComponent(types.join(','))}`, {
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

    // itemsByKey: tür kümesi → metinler. Her hatırlatma kendi tür kümesinin kuyruğundan alır.
    function buildNotifications(slots, itemsByKey, exact) {
        const now = Date.now();
        const today = new Date();
        const days = dayCount(slots);
        const notifications = [];
        // Metin, gün sayısından azsa (seçilen türlerde az metin var) liste biter bitmez yeniden karıştırılarak
        // eklenir: aynı sıra tekrar etmez.
        const queues = new Map();
        const nextItem = key => {
            const pool = itemsByKey.get(key) || [];
            if (!pool.length) return null;
            if (!queues.get(key)?.length) queues.set(key, shuffled(pool));
            return queues.get(key).shift();
        };
        const limit = days * slots.length;
        for (let day = 0; day < days + 1 && notifications.length < limit; day += 1) {
            slots.forEach((slot, slotIndex) => {
                const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() + day, slot.hour, slot.minute, 0, 0);
                if (notifications.length >= limit || at.getTime() <= now + MIN_LEAD_MS) return;
                // Seçilen türlerde hiç metin yoksa (ör. çevrimdışı ilk kurulum) başka türden metin gönderilmez.
                const item = nextItem(typesKey(slot.types));
                if (!item) return;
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
                    // Dokununca açılacak kart (cardUrl); `id`si olmayan eski/yedek metinlerde bölüm açılır.
                    extra: { kind: 'daily', source: itemSource(item), id: typeof item.id === 'string' ? item.id : '' }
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
                description: 'Seçtiğiniz saatlerde ayet, hadis, dua, söz veya hatırlatma bildirimleri alın',
                importance: 3,
                visibility: 1
            });
        } catch (error) {
            console.warn('Bildirim kanalı oluşturulamadı:', error);
        }
    }

    // Listeyi indirir (olmazsa son indirilen ya da yedek metinlerle) ve önümüzdeki günleri yeniden zamanlar.
    // Aynı tür kümesini kullanan hatırlatmalar için tek istek atılır.
    async function refill() {
        const previous = readJson(STATE_KEY);
        const previousItems = previous?.itemsByKey && typeof previous.itemsByKey === 'object' ? previous.itemsByKey : {};
        const slots = selectedSlots();
        const days = dayCount(slots);
        const groups = new Map();
        slots.forEach(slot => {
            const key = typesKey(slot.types);
            groups.set(key, (groups.get(key) || 0) + 1);
        });

        let fetched = true;
        const itemsByKey = new Map();
        await Promise.all(Array.from(groups, async ([key, slotCount]) => {
            try {
                itemsByKey.set(key, await fetchItems(key.split(','), days * slotCount));
            } catch (error) {
                console.warn('Bildirim metinleri indirilemedi:', error);
                fetched = false;
                const saved = Array.isArray(previousItems[key]) && previousItems[key].length ? previousItems[key] : null;
                // Bu tür kümesi için kayıtlı liste yoksa diğer listelerden, önceki sürümün tek listesinden
                // (`items`) ve yedek metinlerden yalnız seçilen türlere uyanlar alınır.
                itemsByKey.set(key, saved || fallbackItems(key.split(','), previousItems, previous?.items));
            }
        }));

        const exact = await canScheduleExact();
        const notifications = buildNotifications(slots, itemsByKey, exact);
        await ensureChannel();
        await cancelScheduled();
        await LocalNotifications.schedule({ notifications });
        writeStorage(STATE_KEY, {
            // İndirilemediyse süre ilerletilmez ve imza yazılmaz: internet gelince ilk açılışta yeniden denenir.
            refilledAt: fetched ? Date.now() : Number(previous?.refilledAt) || 0,
            ids: notifications.map(notification => notification.id),
            itemsByKey: Object.fromEntries(itemsByKey),
            signature: fetched ? slotsSignature(slots) : previous?.signature || null,
            exact,
            // Bildirimler dokununca açılacak kartın kimliğini taşır; bu işaret yoksa (önceki sürümde kurulmuş
            // liste) ilk açılışta yeniden kurulur (syncOnLaunch).
            cards: fetched || previous?.cards === true
        });
    }

    function itemSource(item) {
        return item?.source || SOURCE_OF_HEADING[item?.heading] || '';
    }

    function fallbackItems(types, previousItems, legacyItems) {
        const sources = new Set(types.map(type => SOURCE_OF_TYPE[type]));
        const candidates = [
            ...Object.values(previousItems).filter(Array.isArray).flat(),
            ...(Array.isArray(legacyItems) ? legacyItems : []),
            ...FALLBACK_ITEMS
        ];
        const byMessage = new Map();
        candidates.forEach(item => {
            const message = typeof item?.message === 'string' ? item.message.trim() : '';
            if (message && sources.has(itemSource(item)) && !byMessage.has(message)) byMessage.set(message, item);
        });
        return Array.from(byMessage.values());
    }

    function runExclusive(task) {
        const run = queue.then(task);
        queue = run.catch(() => {});
        return run;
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
            const stale = Date.now() - (Number(state?.refilledAt) || 0) >= REFILL_INTERVAL_MS
                || state?.signature !== slotsSignature(selectedSlots())
                || state?.cards !== true
                // Kesin alarm izni sonradan verildiyse bildirimler tam saatinde gelsin diye yeniden kurulur.
                || (state?.exact === false && await canScheduleExact());
            let pendingCount = 0;
            try {
                pendingCount = (await LocalNotifications.getPending()).notifications?.length || 0;
            } catch (_error) {
                pendingCount = 0;
            }
            if ((stale && navigator.onLine !== false) || pendingCount < MIN_PENDING) await refill();
        }).catch(error => console.warn('Bildirimler yenilenemedi:', error));
    }

    // Hatırlatmalar değişince (ya da kesin alarm izni verilince) bildirimler yeniden kurulur.
    function refresh() {
        if (!isPreferred()) return Promise.resolve();
        return runExclusive(refill).catch(error => console.warn('Bildirimler yenilenemedi:', error));
    }

    // [{ hour, minute, types }]: geçersizler, aynı saattekiler ve MAX_SLOTS'u aşanlar atılır; boşsa kaydedilmez.
    function setSlots(slots) {
        const valid = normalizeSlots(slots);
        if (!valid.length) return Promise.resolve(false);
        writeStorage(SLOTS_KEY, valid);
        return refresh().then(() => true);
    }

    // Bildirim ayarları › İzinler: Android'in izin penceresi açılır; izin verildiyse true. Hatırlatmalar açıkken izin
    // sonradan kaldırılmışsa yeniden kurulur. İzin kalıcı reddedildiyse (ya da Android 12 ve öncesinde bildirimler
    // kapalıysa) pencere hiç görünmeden false döner.
    async function requestPermission() {
        if (await hasDisplayPermission()) return true;
        let granted = false;
        try {
            granted = (await LocalNotifications.requestPermissions()).display === 'granted';
        } catch (_error) {
            granted = false;
        }
        if (granted && isPreferred()) {
            publishState(true);
            refresh();
        }
        return granted;
    }

    // Sorun giderme sayfası: telefonda kurulu bekleyen hatırlatma sayısı ve sıradakinin zamanı (okunamazsa null).
    async function pending() {
        try {
            const { notifications } = await LocalNotifications.getPending();
            const times = (notifications || [])
                .map(notification => new Date(notification.schedule?.at || 0).getTime())
                .filter(time => time > Date.now())
                .sort((a, b) => a - b);
            return { count: (notifications || []).length, nextAt: times[0] || null };
        } catch (_error) {
            return null;
        }
    }

    window.RoTaKipLocalNotifications = {
        isSupported: () => Boolean(LocalNotifications),
        isEnabled: () => window.rotakipPushEnabled === true,
        enable,
        disable,
        refresh,
        requestPermission,
        pending,
        slots: selectedSlots,
        setSlots,
        TYPES,
        MAX_SLOTS
    };

    if (!LocalNotifications) return;

    // Zil simgesi ilk çizimde doğru görünsün: kesin durum (izin) aşağıda eşzamansız doğrulanır.
    window.rotakipPushEnabled = isPreferred();

    // Bildirime dokununca metnin Tefekkür'deki kartı açılır (/tefekkur?bolum=ayet&kart=<id>; tefekkur-tab.js
    // readRoute karta odaklanır). Kimliği olmayan bildirimde (uygulama güncellenmeden önce kurulanlar, çevrimdışı
    // yedek metinler) o bölüm açılır. Uygulama kapalıyken dokunulduysa eklenti olayı dinleyici kurulana kadar tutar;
    // geçiş açılış sayfası hazır olunca yapılır.
    const SECTION_OF_SOURCE = Object.freeze({ ayet: 'ayet', hadis: 'hadis', dua: 'dua', vecize: 'risale' });
    const CARD_ID_PATTERN = /^[a-f0-9]{24}$/i;

    function cardUrl(extra) {
        const section = SECTION_OF_SOURCE[extra?.source];
        if (!section) return null;
        const params = new URLSearchParams({ bolum: section });
        // Risale-i Nur bölümünün metin kartları vecizelerdir; Resim kipinde açılmasın.
        if (section === 'risale') params.set('mod', 'metin');
        if (typeof extra.id === 'string' && CARD_ID_PATTERN.test(extra.id)) params.set('kart', extra.id);
        return `/tefekkur?${params.toString()}`;
    }

    function whenPageReady() {
        if (window.rotakipPrimaryContentReady) return Promise.resolve();
        return new Promise(resolve => {
            window.addEventListener('rotakip:primary-content-ready', resolve, { once: true });
        });
    }

    Promise.resolve(LocalNotifications.addListener('localNotificationActionPerformed', event => {
        const extra = event?.notification?.extra;
        if (extra?.kind !== 'daily') return;
        const url = cardUrl(extra);
        if (!url) return;
        whenPageReady().then(() => {
            if (typeof window.navigateRoTaKip === 'function') window.navigateRoTaKip(url);
            else window.location.assign(url);
        });
    })).catch(error => console.warn('Bildirim dokunuşu dinlenemedi:', error));

    const startWhenIdle = () => {
        if ('requestIdleCallback' in window) window.requestIdleCallback(syncOnLaunch, { timeout: 5000 });
        else window.setTimeout(syncOnLaunch, 2000);
    };
    if (document.readyState === 'complete') startWhenIdle();
    else window.addEventListener('load', startWhenIdle, { once: true });
})();
