(function () {
    const ns = window.RoTaKipTefekkur = window.RoTaKipTefekkur || {};

    // Kur'an-ı Kerim bölümünün "kaldığın yerden devam" kuralları (DOM'a dokunmaz; birim testlerle doğrulanır).
    //   - Her liste (sure / cüz; her okuyucunun listesi ayrı) kendi son videosunu (`current`) ve video başına
    //     konumunu (`t`, saniye) tutar.
    //   - Liste anahtarı türün adıdır (`sure`, `cuz`: varsayılan okuyucu) ya da `<tür>-<okuyucu>` (ör. `sure-muaiqly`);
    //     tür `?mod=` değeridir. Hangi okuyucunun seçili olduğu türe göre `store.reciters`ta durur.
    //   - RESUME_MIN_SECONDS'tan kısa dinlenen video baştan açılır.
    //   - Sonuna END_MARGIN_SECONDS kadar yaklaşılan video tamamlanmış sayılır (`done`) ve konumu sıfırlanır.
    //   - Son video tamamlanmış ve konumu sıfırsa açılışta sıradaki video hazırlanır.
    //   - Her sure / cüz kaydedilebilir (`saved`); ilerlemeyi sıfırlamak kayıtları silmez.
    //   - Bölüm en son bakılan sekmeyle (`tab`) açılır; hiç bakılmadıysa canlı yayınla.
    const KINDS = Object.freeze(['sure', 'cuz']);
    const LIVE_TAB = 'canli';
    const LIST_KEY_PATTERN = /^(sure|cuz)(-[a-z0-9]+)*$/;
    const MAX_LIST_KEY_LENGTH = 40;
    const MAX_LISTS = 20;
    const STORE_VERSION = 1;
    const RESUME_MIN_SECONDS = 5;
    const END_MARGIN_SECONDS = 10;

    // Tür: `?mod=` değeri ve sekmeler (sure | cuz).
    function isKind(value) {
        return typeof value === 'string' && KINDS.includes(value);
    }

    // Liste anahtarı: tür ya da `<tür>-<okuyucu>`.
    function isListKey(value) {
        return typeof value === 'string' && value.length <= MAX_LIST_KEY_LENGTH && LIST_KEY_PATTERN.test(value);
    }

    function kindOf(key) {
        return isListKey(key) ? key.split('-')[0] : '';
    }

    function emptyList() {
        return { current: '', items: {}, saved: {} };
    }

    function emptyStore() {
        return {
            v: STORE_VERSION,
            list: 'sure',
            tab: LIVE_TAB,
            autoNext: true,
            // Türe göre seçili okuyucunun liste anahtarı; yoksa türün varsayılan listesi.
            reciters: {},
            lists: Object.fromEntries(KINDS.map(key => [key, emptyList()]))
        };
    }

    // Listenin kayıt alanı; ilk kullanımda oluşturulur (liste anahtarı geçerli olmalıdır).
    function ensureList(store, key) {
        if (!isListKey(key)) return null;
        if (!store.lists[key]) store.lists[key] = emptyList();
        return store.lists[key];
    }

    // Türün okuyucuları, veri dosyasındaki sırayla (ilki varsayılan): [{ key, name, channel }].
    function reciterOptions(kind, listsData) {
        return Object.keys(listsData || {})
            .filter(key => kindOf(key) === kind && (listsData[key]?.items?.length || 0) > 0)
            .map(key => ({
                key,
                name: String(listsData[key].okuyucu || listsData[key].kanalAdi || ''),
                channel: String(listsData[key].kanalAdi || '')
            }));
    }

    // Türün gösterilecek listesi: seçili okuyucu; veri yüklüyse ve o liste yoksa türün varsayılanı.
    function resolveList(kind, store, listsData) {
        const chosen = store?.reciters?.[kind];
        const valid = kindOf(chosen) === kind ? chosen : kind;
        if (!listsData) return valid;
        return (listsData[valid]?.items?.length || 0) > 0 ? valid : kind;
    }

    // Aynı sure / cüzün başka okuyucudaki yeri; yoksa -1.
    function indexByNo(items, no) {
        return items.findIndex(item => item.no === no);
    }

    // Kaydedilen videolar: { videoId: true }.
    function isSaved(listState, videoId) {
        return listState?.saved?.[videoId] === true;
    }

    // Kaydı açar/kapatır; yeni bir `saved` nesnesi döner.
    function toggleSaved(saved, videoId) {
        const next = { ...saved };
        if (next[videoId]) delete next[videoId];
        else next[videoId] = true;
        return next;
    }

    // Kaydedilen videolar (önce sureler, sonra cüzler; veri dosyasındaki liste sırasıyla): [{ list, index, item }].
    function savedEntries(listsData, store) {
        const entries = [];
        const keys = Object.keys(listsData || {}).filter(isListKey);
        KINDS.forEach(kind => {
            keys.filter(list => kindOf(list) === kind).forEach(list => {
                (listsData[list]?.items || []).forEach((item, index) => {
                    if (isSaved(store?.lists?.[list], item.videoId)) entries.push({ list, index, item });
                });
            });
        });
        return entries;
    }

    // Bir listenin kayıtlı hâlini doğrular (video serileri de kullanır: tefekkur-seri-progress.js).
    function normalizeList(list) {
        const target = emptyList();
        if (!list || typeof list !== 'object') return target;
        if (typeof list.current === 'string') target.current = list.current;
        if (list.saved && typeof list.saved === 'object') {
            Object.entries(list.saved).forEach(([videoId, value]) => {
                if (value === true) target.saved[videoId] = true;
            });
        }
        if (!list.items || typeof list.items !== 'object') return target;
        Object.entries(list.items).forEach(([videoId, entry]) => {
            if (!entry || typeof entry !== 'object') return;
            target.items[videoId] = {
                t: Math.max(0, Math.floor(Number(entry.t) || 0)),
                done: entry.done === true,
                at: Number(entry.at) || 0
            };
        });
        return target;
    }

    // En son bakılan sekme. `tab` alanı olmayan eski kayıtta: `sure` eskiden varsayılandı, hiç dinlenmediyse seçim sayılmaz.
    function normalizeTab(tab, store, hasList) {
        if (tab === LIVE_TAB || isKind(tab)) return tab;
        if (!hasList) return LIVE_TAB;
        const listened = Object.keys(store.lists[store.list]?.items || {}).length > 0;
        return store.list !== 'sure' || listened ? kindOf(store.list) : LIVE_TAB;
    }

    // localStorage'dan gelen veriyi doğrular; bozuk ya da eski biçimdeki alanlar varsayılana döner.
    function normalizeStore(raw) {
        const store = emptyStore();
        if (!raw || typeof raw !== 'object' || raw.v !== STORE_VERSION) return store;
        if (isListKey(raw.list)) store.list = raw.list;
        if (raw.autoNext === false) store.autoNext = false;
        KINDS.forEach(kind => {
            const chosen = raw.reciters?.[kind];
            if (kindOf(chosen) === kind) store.reciters[kind] = chosen;
        });
        const rawLists = raw.lists && typeof raw.lists === 'object' ? raw.lists : {};
        Object.keys(rawLists).filter(isListKey).slice(0, MAX_LISTS).forEach(key => {
            store.lists[key] = normalizeList(rawLists[key]);
        });
        store.tab = normalizeTab(raw.tab, store, isListKey(raw.list));
        return store;
    }

    // Videonun açılacağı saniye: kısa dinlenmiş ya da sona gelmiş videolar baştan başlar.
    function resumeSeconds(entry, duration) {
        const seconds = Number(entry?.t) || 0;
        if (seconds < RESUME_MIN_SECONDS) return 0;
        if (duration > 0 && seconds >= duration - END_MARGIN_SECONDS) return 0;
        return Math.floor(seconds);
    }

    // Çalma konumunu kaydeder. Sona yaklaşan video tamamlanır; daha önce tamamlanan yeniden dinlenirse
    // tamamlandı işareti kalır, yalnız konumu güncellenir.
    function recordPosition(entry, seconds, duration, now) {
        const next = { t: 0, done: false, ...entry, at: now };
        const position = Math.max(0, Number(seconds) || 0);
        if (duration > 0 && position >= duration - END_MARGIN_SECONDS) {
            next.done = true;
            next.t = 0;
        } else {
            next.t = Math.floor(position);
        }
        return next;
    }

    function markCompleted(entry, now) {
        return { ...entry, t: 0, done: true, at: now };
    }

    // Satırdaki ilerleme çubuğu: yalnız yarıda kalan dinleme için (0–1).
    function partialRatio(entry, duration) {
        const seconds = Number(entry?.t) || 0;
        if (seconds <= 0 || !(duration > 0)) return 0;
        return Math.min(1, seconds / duration);
    }

    function completedCount(items, listState) {
        return items.filter(item => listState?.items?.[item.videoId]?.done === true).length;
    }

    // Açılışta hazırlanacak video: listede en son dinlenen; o bitmişse (konumu sıfır) sıradaki; hiç kayıt
    // yoksa ilk tamamlanmamış video, hepsi bitmişse ilki. Liste boşsa -1.
    function resumeIndex(items, listState) {
        if (items.length === 0) return -1;
        const index = items.findIndex(item => item.videoId === listState?.current);
        if (index !== -1) {
            const entry = listState.items?.[items[index].videoId];
            if (entry?.done && !(entry.t > 0) && index + 1 < items.length) return index + 1;
            return index;
        }
        const open = items.findIndex(item => listState?.items?.[item.videoId]?.done !== true);
        return open === -1 ? 0 : open;
    }

    // Türkçe harfleri ve şapkaları sadeleştirir: "Yâsîn" → "yasin", "İhlâs" → "ihlas", "En'âm" → "enam".
    function foldTr(text) {
        return String(text || '')
            .toLocaleLowerCase('tr')
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .replace(/ı/g, 'i')
            .replace(/['’`-]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    // Arama: sayı yazılırsa sure/cüz numarası, aksi hâlde başlık (ek "Suresi" sözcüğü aramayı bozmaz).
    function matchesQuery(item, query) {
        const folded = foldTr(query);
        if (!folded) return true;
        if (/^\d+$/.test(folded)) return String(item.no).startsWith(folded);
        return foldTr(item.baslik).includes(folded);
    }

    function formatTime(seconds) {
        const total = Math.max(0, Math.floor(Number(seconds) || 0));
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const rest = String(total % 60).padStart(2, '0');
        return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
    }

    // Yarıda kalan videonun konumu: "12:34 / 45:10 · %27". Yeni başlanan video %0 değil %1 görünür.
    function formatPartial(seconds, durationSeconds) {
        const percent = Math.max(1, Math.floor(partialRatio({ t: seconds }, durationSeconds) * 100));
        return `${formatTime(seconds)} / ${formatTime(durationSeconds)} · %${percent}`;
    }

    ns.kuranProgress = Object.freeze({
        END_MARGIN_SECONDS,
        KINDS,
        RESUME_MIN_SECONDS,
        completedCount,
        emptyList,
        emptyStore,
        ensureList,
        foldTr,
        formatPartial,
        formatTime,
        indexByNo,
        isKind,
        isListKey,
        isSaved,
        kindOf,
        markCompleted,
        matchesQuery,
        normalizeList,
        normalizeStore,
        partialRatio,
        reciterOptions,
        recordPosition,
        resolveList,
        resumeIndex,
        resumeSeconds,
        savedEntries,
        toggleSaved
    });
})();
