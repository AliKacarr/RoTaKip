// ==================== Kişisel verinin hesaba eşitlenmesi ====================
// Videolar (abonelik, beğeni, kaydedilen, geçmiş), Tefekkür favorileri, kaydedilen makaleler, Kur'an
// ve ilahi kayıtları ile video yorumu kimliği sekmelerin kendi localStorage anahtarlarında durur;
// bu dosya o anahtarları girişli hesaba eşitler (sunucu: /api/me/data, account-data.routes.js).
//   - Yazma: localStorage.setItem/removeItem izlenir; izlenen anahtar değişince kısa bir gecikmeyle
//     (video, Kur'an ve seri kayıtları sık yazıldığı için 30 sn) hesaba gönderilir. Sayfa gizlenince bekleyenler gönderilir.
//   - Okuma: girişte, hesap değişince ve sayfa yeniden görünür olunca (en çok dakikada bir) hesaptaki kayıt
//     çekilir; yerelde gönderilmemiş değişiklik yoksa yerel kaydın yerine yazılır ve `storage` olayı
//     yayınlanır (sekmeler kendini yeniler).
//   - Bu cihazdaki veri henüz hiçbir hesaba bağlanmamışsa (ilk giriş) hesaptakiyle birleştirilir.
//   - Çıkışta ya da başka hesaba geçişte bu cihazdaki kişisel kayıtlar silinir.
//   - Hesabın kayıtları indirilince `rotakip:account-synced` olayı yayınlanır (cookies.js kararı buna göre verir).
// Çakışmada anahtar başına son yazan kazanır. Ses düzeyi, yazı boyutu gibi cihaz ayarları eşitlenmez.
(function () {
    if (window.RoTaKipAccountSync || !window.RoTaKipAccount) return;

    const SYNCED_KEYS = Object.freeze({
        'rotakip:videos:v1': { remote: 'videos', delayMs: 30000 },
        'rotakip:videos:comment-author': { remote: 'video-comment-author', delayMs: 1000 },
        'rotakip:tefekkur-favorites': { remote: 'tefekkur-favorites', delayMs: 2000 },
        'rotakip:articles:saved': { remote: 'articles-saved', delayMs: 2000 },
        'rotakip:tefekkur-kuran': { remote: 'tefekkur-kuran', delayMs: 30000 },
        'rotakip:tefekkur-ilahi': { remote: 'tefekkur-ilahi', delayMs: 15000 },
        // Esmaül Hüsna (izle), Siyer, Dört Halife, Riyazüs Salihin, Kırmızı Asa, İmanın Şartları, Podcast, Asr-ı Saadet, 40'lar, Risale-i Nur kitapları (Dinle) ve Yaratılış Mucizeleri'nde kalınan yer; features/tefekkur/tefekkur-seri.js yazar.
        'rotakip:tefekkur-seri': { remote: 'tefekkur-seri', delayMs: 30000 },
        // Kâinat Kitabı'nda okunan pencereler; features/tefekkur/tefekkur-pencere.js yazar.
        'rotakip:tefekkur-pencere': { remote: 'tefekkur-pencere', delayMs: 5000 },
        // Anlık Tefekkür'de son gösterilen ({ key, gun, at }) ve biriken hediyeler; features/tefekkur/tefekkur-anlik.js yazar.
        'rotakip:tefekkur-anlik': { remote: 'tefekkur-anlik', delayMs: 1000 },
        'rotakip:tefekkur-hediyeler': { remote: 'tefekkur-hediyeler', delayMs: 1000 },
        // Nur Penceresi videolarında kalınan yer; features/tefekkur/tefekkur-nur-liste.js yazar.
        'rotakip:tefekkur-nur': { remote: 'tefekkur-nur', delayMs: 30000 },
        // Kitaplık'ta kitapların kaldığı yer ({ <slug>: { page | sure, ayet, at } }); features/articles/books.js yazar.
        'rotakip:books:positions': { remote: 'books-positions', delayMs: 15000 },
        'rotakip:books:marks': { remote: 'books-marks', delayMs: 2000 },
        // Toplama adları ([{ id, name, at }]); parçalar books-marks içinde durur. features/articles/book-collections.js yazar.
        'rotakip:books:collections': { remote: 'books-collections', delayMs: 2000 },
        // Sık kullanılan kitaplar ([{ id: <slug>, at }]); features/articles/book-menu.js yazar.
        'rotakip:books:favorites': { remote: 'books-favorites', delayMs: 2000 },
        'rotakip:books:time': { remote: 'books-time', delayMs: 30000 },
        // Son açılan makaleler ([{ key, title, category, progress, at }]); features/articles/articles.js yazar.
        'rotakip:articles:recent': { remote: 'articles-recent', delayMs: 15000 },
        // Kaza sayıları, geçmişi ve istatistikleri; features/tesbihat/tesbihat-kazalar.js yazar (biçim: tesbihat-kazalar-data.js).
        'rotakip:kazalar': { remote: 'kazalar', delayMs: 3000 },
        // 5te5 Namaz: işaretlenen vakitler ve tesbihatla işaretleme tercihi (shared/prayer-log.js).
        'rotakip:namaz': { remote: 'namaz', delayMs: 3000 },
        // Sayfam › Zinciri Kırma: kişisel alışkanlıklar ve yapılan günler; features/sayfam/sayfam-chain-data.js yazar.
        'rotakip:zincir': { remote: 'zincir', delayMs: 2000 },
        // Alışkanlık hatırlatmasının grup başına saati ve metni; features/readings/okumalar-reminder.js yazar.
        'rotakip:habit-reminders': { remote: 'habit-reminders', delayMs: 1000 },
        // Çerez onayı kararı ({ consent, date }); shared/cookies.js yazar ve dinler.
        'rotakip:cookie-consent': { remote: 'cookie-consent', delayMs: 500 }
    });
    const META_KEY = 'rotakip:account-sync';
    const PULL_INTERVAL_MS = 60000;
    // fetch keepalive gövdesi tarayıcılarda 64 KB ile sınırlıdır.
    const KEEPALIVE_MAX_BYTES = 60000;

    let storage = null;
    try {
        storage = window.localStorage;
    } catch (_error) {
        return;
    }
    if (!storage) return;

    let applying = false;
    let syncedAccountId = null;
    let syncPromise = null;
    let lastPullAt = 0;
    // Hesabın kayıtları bu oturumda en az bir kez cihaza indirilen hesap (cookies.js çerez kabulünü yazmak için bunu bekler).
    let pulledAccountId = null;
    const timers = new Map();

    function readMeta() {
        try {
            const meta = JSON.parse(storage.getItem(META_KEY) || 'null');
            if (meta && typeof meta === 'object' && meta.keys && typeof meta.keys === 'object') return meta;
        } catch (_error) {
            // Bozuk kayıt baştan kurulur.
        }
        return { accountId: null, keys: {} };
    }

    let meta = readMeta();

    function saveMeta() {
        applying = true;
        try {
            storage.setItem(META_KEY, JSON.stringify(meta));
        } catch (_error) {
            // Kota dolu: eşitleme bilgisi bu oturumda bellekte kalır.
        } finally {
            applying = false;
        }
    }

    function keyState(localKey) {
        meta.keys[localKey] ||= { syncedAt: null, dirty: false };
        return meta.keys[localKey];
    }

    function readLocal(localKey) {
        const raw = storage.getItem(localKey);
        if (raw === null) return null;
        try {
            return JSON.parse(raw);
        } catch (_error) {
            return null;
        }
    }

    // Yereli eşitleme yazmasıyla değiştirir ve sekmelere `storage` olayıyla bildirir.
    function writeLocal(localKey, data) {
        const oldValue = storage.getItem(localKey);
        const newValue = data === null || data === undefined ? null : JSON.stringify(data);
        if (oldValue === newValue) return;
        applying = true;
        try {
            if (newValue === null) storage.removeItem(localKey);
            else storage.setItem(localKey, newValue);
        } catch (error) {
            console.warn('Hesap kaydı cihaza yazılamadı:', error);
            return;
        } finally {
            applying = false;
        }
        try {
            window.dispatchEvent(new StorageEvent('storage', {
                key: localKey, oldValue, newValue, storageArea: storage, url: window.location.href
            }));
        } catch (_error) {
            // StorageEvent kurulamazsa sekmeler bir sonraki açılışta yeni kaydı okur.
        }
    }

    // Kaydın zamanı: video geçmişi/beğeni/kaydedilen ve Kur'an ilerlemesi `at`, Tefekkür favorileri ve
    // kaydedilen makaleler `savedAt` taşır. Zamanı olmayan kayıtta null.
    function stampOf(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        const stamp = Number(value.at ?? value.savedAt);
        return Number.isFinite(stamp) && stamp > 0 ? stamp : null;
    }

    // İki kaydı birleştirir (ilk girişte cihaz verisi, ör. misafirken biriken, + hesap verisi): diziler
    // kimliğe (id/key) ya da değere göre birleşir (önce hesaptakiler), nesneler alan alan birleşir, tek
    // değerlerde hesap kazanır. Zamanı olan kayıtlarda (aynı video/ayet iki tarafta da varsa) yenisi kazanır;
    // bütün öğeleri zamanlı listeler en yeni başta sıralanır, böylece sekmelerin liste sınırı (ör. geçmişte 200)
    // cihazdaki yeni kayıtları değil eskileri keser.
    function mergeValues(remote, local) {
        if (Array.isArray(remote) && Array.isArray(local)) {
            const byMark = new Map();
            [...remote, ...local].forEach(item => {
                const id = item && typeof item === 'object' ? (item.id ?? item.key ?? JSON.stringify(item)) : item;
                const mark = typeof id === 'object' ? JSON.stringify(id) : String(id);
                if (!byMark.has(mark)) {
                    byMark.set(mark, item);
                    return;
                }
                const previousStamp = stampOf(byMark.get(mark));
                const stamp = stampOf(item);
                if (previousStamp !== null && stamp !== null && stamp > previousStamp) byMark.set(mark, item);
            });
            const merged = [...byMark.values()];
            if (merged.length && merged.every(item => stampOf(item) !== null)) {
                merged.sort((a, b) => stampOf(b) - stampOf(a));
            }
            return merged;
        }
        const remoteStamp = stampOf(remote);
        const localStamp = stampOf(local);
        if (remoteStamp !== null && localStamp !== null) return localStamp > remoteStamp ? local : remote;
        const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
        if (isObject(remote) && isObject(local)) {
            const merged = { ...local, ...remote };
            Object.keys(local).forEach(name => {
                if (Object.prototype.hasOwnProperty.call(remote, name)) merged[name] = mergeValues(remote[name], local[name]);
            });
            return merged;
        }
        return remote !== null && remote !== undefined ? remote : local;
    }

    async function push(localKey, { keepalive = false } = {}) {
        window.clearTimeout(timers.get(localKey));
        timers.delete(localKey);
        if (!syncedAccountId) return;
        const config = SYNCED_KEYS[localKey];
        const state = keyState(localKey);
        if (!state.dirty) return;
        const body = JSON.stringify({ data: readLocal(localKey) });
        try {
            const response = await fetch(`/api/me/data/${encodeURIComponent(config.remote)}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body,
                keepalive: keepalive && body.length < KEEPALIVE_MAX_BYTES
            });
            if (!response.ok) {
                if (response.status === 413) console.warn(`Hesap kaydı çok büyük, eşitlenmedi: ${config.remote}`);
                return;
            }
            const data = await response.json();
            state.syncedAt = data.updatedAt || null;
            state.dirty = false;
            saveMeta();
        } catch (_error) {
            // İnternet yok: değişiklik bekler, sonraki fırsatta gönderilir.
        }
    }

    function schedulePush(localKey) {
        if (timers.has(localKey)) return;
        timers.set(localKey, window.setTimeout(() => push(localKey), SYNCED_KEYS[localKey].delayMs));
    }

    function flushAll(options) {
        Object.keys(SYNCED_KEYS).forEach(localKey => {
            if (keyState(localKey).dirty) push(localKey, options);
        });
    }

    function onLocalWrite(localKey) {
        if (applying || !Object.prototype.hasOwnProperty.call(SYNCED_KEYS, localKey)) return;
        keyState(localKey).dirty = true;
        saveMeta();
        if (syncedAccountId) schedulePush(localKey);
    }

    // localStorage yazmalarını izle (sekme kodlarına dokunmadan).
    const nativeSetItem = Storage.prototype.setItem;
    const nativeRemoveItem = Storage.prototype.removeItem;
    Storage.prototype.setItem = function setItem(key, value) {
        nativeSetItem.call(this, key, value);
        if (this === storage) onLocalWrite(String(key));
    };
    Storage.prototype.removeItem = function removeItem(key) {
        nativeRemoveItem.call(this, key);
        if (this === storage) onLocalWrite(String(key));
    };

    function clearLocalData() {
        timers.forEach(timer => window.clearTimeout(timer));
        timers.clear();
        Object.keys(SYNCED_KEYS).forEach(localKey => writeLocal(localKey, null));
        meta = { accountId: null, keys: {} };
        pulledAccountId = null;
        saveMeta();
    }

    async function pull(accountId, { firstOnDevice = false } = {}) {
        const response = await fetch('/api/me/data', { cache: 'no-store', headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`Hesap kaydı alınamadı (${response.status})`);
        const { items = {} } = await response.json();
        if (syncedAccountId !== accountId) return;
        lastPullAt = Date.now();
        for (const [localKey, config] of Object.entries(SYNCED_KEYS)) {
            const remote = items[config.remote] || null;
            const state = keyState(localKey);
            const local = readLocal(localKey);
            const remoteAt = remote ? String(remote.updatedAt) : null;
            if (firstOnDevice && local !== null) {
                // Bu cihazda girişten önce biriken kayıt hesaptakiyle birleşir.
                let merged = remote ? mergeValues(remote.data, local) : local;
                // İlk girişte bugün misafir olarak okunan süre hesaptaki sürenin üzerine eklenir.
                if (config.remote === 'books-time' && remote?.data?.day === local.day
                    && Number.isFinite(remote?.data?.ms) && Number.isFinite(local.ms)) {
                    merged = { ...merged, ms: remote.data.ms + local.ms };
                }
                writeLocal(localKey, merged);
                state.syncedAt = remoteAt;
                state.dirty = true;
            } else if (state.dirty) {
                // Gönderilmemiş yerel değişiklik var: hesaptakinin üstüne yazılır.
            } else if (remote && remoteAt !== state.syncedAt) {
                writeLocal(localKey, remote.data);
                state.syncedAt = remoteAt;
            } else if (!remote && local !== null && !state.syncedAt) {
                state.dirty = true;
            }
        }
        saveMeta();
        pulledAccountId = accountId;
        flushAll();
        window.dispatchEvent(new CustomEvent('rotakip:account-synced', { detail: { accountId } }));
    }

    async function syncFor(account) {
        if (!account) return;
        const accountId = String(account._id);
        if (meta.accountId && meta.accountId !== accountId) clearLocalData();
        const firstOnDevice = !meta.accountId;
        meta.accountId = accountId;
        saveMeta();
        syncedAccountId = accountId;
        await pull(accountId, { firstOnDevice });
    }

    function onAccount(snapshot) {
        const account = snapshot?.account || null;
        if (!account) {
            // Yalnız açık çıkışta temizlenir; internet yokken ('offline') son hesap korunur.
            if (snapshot?.status === 'signed-out' && (meta.accountId || syncedAccountId)) {
                syncedAccountId = null;
                clearLocalData();
            }
            return;
        }
        if (snapshot.status === 'offline') {
            syncedAccountId = String(account._id);
            return;
        }
        if (syncedAccountId === String(account._id) && syncPromise) return;
        if (syncedAccountId === String(account._id) && Date.now() - lastPullAt < PULL_INTERVAL_MS) return;
        syncPromise = syncFor(account)
            .catch(error => console.warn('Hesap kaydı eşitlenemedi:', error))
            .finally(() => {
                syncPromise = null;
            });
    }

    window.RoTaKipAccount.ready.then(onAccount);
    window.addEventListener('rotakip:account-changed', () => onAccount(window.RoTaKipAccount.current()));
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            flushAll({ keepalive: true });
        } else if (syncedAccountId && Date.now() - lastPullAt >= PULL_INTERVAL_MS) {
            onAccount(window.RoTaKipAccount.current());
        }
    });
    window.addEventListener('online', () => flushAll());

    window.RoTaKipAccountSync = {
        flush: () => flushAll(),
        keys: () => Object.keys(SYNCED_KEYS),
        isSynced: () => Boolean(syncedAccountId) && pulledAccountId === syncedAccountId,
        mergeValues
    };
})();
