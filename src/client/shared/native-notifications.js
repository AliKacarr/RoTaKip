// Android uygulamasının günlük içerik bildirimleri (Firebase/OneSignal olmadan, @capacitor/local-notifications).
// Tesbihat › Bildirim ayarları › Günlük içerikler: Günün Hadisi (08.30), Günün Ayeti (12.30) ve Günün Vecizesi
// (20.00, Risale-i Nur) ayrı ayrı açılıp kapanır; saatler sabittir (ITEMS). Metinler internet varken
// /api/notifications/daily'den (her içerik için bir istek) toplu indirilir ve sonraki günlere dağıtılır.
// Bildirim anında internet gerekmez. Uygulama her açılışta (en fazla REFILL_INTERVAL_MS'de bir) listeyi yeniler.
// Tarayıcıda (web sitesinde) bu dosyanın etkisi yoktur; orada bildirimler OneSignal ile gelir.
(function () {
    'use strict';

    // '1': günlük içerikler açık (en az biri seçili ve bildirim izni istendi).
    const PREF_KEY = 'rotakip:local-notifications';
    // Açık içeriklerin anahtarları (['ayet', 'hadis', 'soz'] gibi). Anahtarlar sunucudaki DAILY_NOTIFICATION_TYPES'tır.
    const CONTENTS_KEY = 'rotakip:local-notifications-contents';
    // Önceki sürümlerin seçimleri (saat + tür kümesi hatırlatmaları ve daha eski tek tür seçimi): içerik seçimi hiç
    // kaydedilmediyse bunlarda geçen türler açık sayılır.
    const SLOTS_KEY = 'rotakip:local-notifications-slots';
    const LEGACY_TYPES_KEY = 'rotakip:local-notifications-types';
    // index bildirim kimliğinin son iki hanesidir (notificationId); değişirse eski bildirimler yine iptal edilir.
    const ITEMS = Object.freeze([
        Object.freeze({ key: 'ayet', index: 1, hour: 12, minute: 30, title: 'Günün Ayeti', description: "Her gün 12:30'da bir ayet meali" }),
        Object.freeze({ key: 'hadis', index: 0, hour: 8, minute: 30, title: 'Günün Hadisi', description: "Her gün 08:30'da bir hadis-i şerif" }),
        Object.freeze({ key: 'soz', index: 2, hour: 20, minute: 0, title: 'Günün Vecizesi', description: "Her gün 20:00'de bir Risale-i Nur vecizesi" })
    ]);
    const TYPES = Object.freeze(ITEMS.map(item => item.key));
    // Zamanlama biçimi değişince (saatler, başlıklar) kurulu bildirimler ilk açılışta yeniden kurulsun.
    const SIGNATURE_VERSION = 'v2';
    const STATE_KEY = 'rotakip:local-notifications-state';
    const PUSH_CACHE_KEY = 'rotakip:push-enabled'; // tesbihat-home.js zil simgesi
    const CHANNEL_ID = 'gunluk-hatirlatmalar';
    // Android bir uygulamanın aynı anda ~500 alarmına izin verir: en fazla bu kadar bildirim önceden kurulur;
    // açık içerik sayısı arttıkça ileriye dönük gün sayısı kısalır (1-2 içerik → 60 gün, 3 → 40 gün).
    const MAX_SCHEDULED = 120;
    const MAX_DAYS = 60;
    const REFILL_INTERVAL_MS = 24 * 60 * 60 * 1000;
    // Kalan bildirim bu sayının altına düşerse (ör. uygulama uzun süre açılmadıysa) süre beklenmeden yenilenir.
    const MIN_PENDING = 20;
    const FETCH_TIMEOUT_MS = 10000;
    // İlk açılışta internet yoksa ve daha önce hiç liste indirilmediyse kullanılır (yalnız içeriğin türüne uyanlar).
    const FALLBACK_ITEMS = Object.freeze([
        { source: 'ayet', heading: 'Bir Ayet', message: "Andolsun ki, Resûlullah, sizin için, Allah'a ve Ahiret gününe kavuşmayı umanlar ve Allah'ı çok zikredenler için güzel bir örnektir. (Ahzâb sûresi, 33/21)" },
        { source: 'hadis', heading: 'Bir Hadis', message: "İlmin tâlibi (talebesi), Rahman'ın tâlibidir. İlmin talipçisi, İslâm'ın rüknüdür. Onun ser-ü mükâfatı, Peygamberlerle beraber verilir. (Hadis-i Şerif)" },
        { source: 'vecize', heading: 'Bir Söz', message: 'Güzel gören, güzel düşünür. Güzel düşünen, hayatından lezzet alır. (Risale-i Nur)' }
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

    // Önceki sürümün hatırlatmalarında ya da tek tür seçiminde geçen türler; hiçbiri yoksa (ör. yalnız "dua"
    // seçilmişti) üç içeriğin hepsi.
    function migratedTypes() {
        const slots = readJson(SLOTS_KEY);
        const fromSlots = Array.isArray(slots) ? slots.flatMap(slot => (Array.isArray(slot?.types) ? slot.types : [])) : [];
        const legacy = readJson(LEGACY_TYPES_KEY);
        const types = validTypes(fromSlots.length ? fromSlots : legacy);
        return types.length ? types : TYPES.slice();
    }

    // Seçili içerikler (sırası ITEMS'teki gibi). Bildirimler kapalıyken de son seçim saklanır.
    function selectedTypes() {
        const saved = readJson(CONTENTS_KEY);
        return Array.isArray(saved) ? validTypes(saved) : migratedTypes();
    }

    function selectedSlots() {
        const types = selectedTypes();
        return ITEMS.filter(item => types.includes(item.key)).map(item => ({ ...item, types: [item.key] }));
    }

    function typesKey(types) {
        return TYPES.filter(type => types.includes(type)).join(',');
    }

    function slotsSignature(slots) {
        return [SIGNATURE_VERSION, ...slots.map(slot => `${slot.hour}:${slot.minute}=${typesKey(slot.types)}`)].join('|');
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

    // itemsByKey: tür kümesi → metinler. Her içerik kendi türünün kuyruğundan alır.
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
            slots.forEach(slot => {
                const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() + day, slot.hour, slot.minute, 0, 0);
                if (notifications.length >= limit || at.getTime() <= now + MIN_LEAD_MS) return;
                // Bu türde hiç metin yoksa (ör. çevrimdışı ilk kurulum) başka türden metin gönderilmez.
                const item = nextItem(typesKey(slot.types));
                if (!item) return;
                const message = item.message.trim();
                notifications.push({
                    id: notificationId(at, slot.index),
                    title: slot.title || item.heading || 'RoTaKip',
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
                name: 'Günlük içerikler',
                description: 'Günün hadisi, ayeti ve Risale-i Nur vecizesi',
                importance: 3,
                visibility: 1
            });
        } catch (error) {
            console.warn('Bildirim kanalı oluşturulamadı:', error);
        }
    }

    // Listeyi indirir (olmazsa son indirilen ya da yedek metinlerle) ve önümüzdeki günleri yeniden zamanlar.
    // Her açık içerik için bir istek atılır.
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

    // Kullanıcı "Bildirimleri Aç"a bastığında (zil paneli) ya da kapalıyken bir içeriği açtığında: izin istenir,
    // bildirimler zamanlanır. Seçili içerik yoksa üçü de açılır. Sonuç: { enabled, reason? }.
    function enable() {
        return runExclusive(async () => {
            if (!selectedTypes().length) writeStorage(CONTENTS_KEY, TYPES.slice());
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

    // İçerikler değişince (ya da kesin alarm izni verilince) bildirimler yeniden kurulur.
    function refresh() {
        if (!isPreferred()) return Promise.resolve();
        return runExclusive(refill).catch(error => console.warn('Bildirimler yenilenemedi:', error));
    }

    // Bildirim ayarlarındaki satırlar: [{ key, title, description, hour, minute, enabled }]. Bildirimler kapalıyken
    // (izin kaldırılmış olsa da) hepsi kapalı görünür.
    function contents() {
        const on = window.rotakipPushEnabled === true;
        const types = selectedTypes();
        return ITEMS.map(item => ({ ...item, enabled: on && types.includes(item.key) }));
    }

    // Bir içeriği açar ya da kapatır. Bildirimler kapalıyken açılan içerik tek başına açılır (izin istenir);
    // son açık içerik kapanınca bildirimler tümden kapanır. Sonuç: { enabled, reason? } (enabled: bildirimler açık mı).
    async function setContent(key, enabled) {
        if (!TYPES.includes(key)) return { enabled: window.rotakipPushEnabled === true };
        const on = window.rotakipPushEnabled === true;
        if (enabled && !on) {
            const previous = readJson(CONTENTS_KEY);
            writeStorage(CONTENTS_KEY, [key]);
            const result = await enable();
            // İzin verilmediyse önceki seçim geri yüklenir; anahtar kapalı kalır.
            if (!result.enabled) writeStorage(CONTENTS_KEY, Array.isArray(previous) ? previous : []);
            return result;
        }
        const current = selectedTypes();
        const next = enabled ? validTypes([...current, key]) : current.filter(type => type !== key);
        if (!next.length) {
            writeStorage(CONTENTS_KEY, []);
            return disable();
        }
        writeStorage(CONTENTS_KEY, next);
        await refresh();
        return { enabled: true };
    }

    // Bildirim sağlığı: Android'in izin penceresi açılır; izin verildiyse true. Hatırlatmalar açıkken izin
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
        contents,
        setContent,
        TYPES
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
