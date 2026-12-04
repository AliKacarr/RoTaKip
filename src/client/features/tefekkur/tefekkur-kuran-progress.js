(function () {
    const ns = window.RoTaKipTefekkur = window.RoTaKipTefekkur || {};

    // Kur'an-ı Kerim bölümünün "kaldığın yerden devam" kuralları (DOM'a dokunmaz; birim testlerle doğrulanır).
    //   - Her liste (sure / cüz) kendi son videosunu (`current`) ve video başına konumunu (`t`, saniye) tutar.
    //   - RESUME_MIN_SECONDS'tan kısa dinlenen video baştan açılır.
    //   - Sonuna END_MARGIN_SECONDS kadar yaklaşılan video tamamlanmış sayılır (`done`) ve konumu sıfırlanır.
    //   - Son video tamamlanmış ve konumu sıfırsa açılışta sıradaki video hazırlanır.
    //   - Her sure / cüz kaydedilebilir (`saved`); ilerlemeyi sıfırlamak kayıtları silmez.
    const LISTS = Object.freeze(['sure', 'cuz']);
    const STORE_VERSION = 1;
    const RESUME_MIN_SECONDS = 5;
    const END_MARGIN_SECONDS = 10;

    function isListKey(value) {
        return typeof value === 'string' && LISTS.includes(value);
    }

    function emptyStore() {
        return {
            v: STORE_VERSION,
            list: 'sure',
            autoNext: true,
            lists: Object.fromEntries(LISTS.map(key => [key, { current: '', items: {}, saved: {} }]))
        };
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

    // Kaydedilen videolar (önce sureler, sonra cüzler; kendi sıralarında): [{ list, index, item }].
    function savedEntries(listsData, store) {
        const entries = [];
        LISTS.forEach(list => {
            (listsData?.[list]?.items || []).forEach((item, index) => {
                if (isSaved(store?.lists?.[list], item.videoId)) entries.push({ list, index, item });
            });
        });
        return entries;
    }

    // localStorage'dan gelen veriyi doğrular; bozuk ya da eski biçimdeki alanlar varsayılana döner.
    function normalizeStore(raw) {
        const store = emptyStore();
        if (!raw || typeof raw !== 'object' || raw.v !== STORE_VERSION) return store;
        if (isListKey(raw.list)) store.list = raw.list;
        if (raw.autoNext === false) store.autoNext = false;
        LISTS.forEach(key => {
            const list = raw.lists?.[key];
            if (!list || typeof list !== 'object') return;
            if (typeof list.current === 'string') store.lists[key].current = list.current;
            if (list.saved && typeof list.saved === 'object') {
                Object.entries(list.saved).forEach(([videoId, value]) => {
                    if (value === true) store.lists[key].saved[videoId] = true;
                });
            }
            if (!list.items || typeof list.items !== 'object') return;
            Object.entries(list.items).forEach(([videoId, entry]) => {
                if (!entry || typeof entry !== 'object') return;
                store.lists[key].items[videoId] = {
                    t: Math.max(0, Math.floor(Number(entry.t) || 0)),
                    done: entry.done === true,
                    at: Number(entry.at) || 0
                };
            });
        });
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
        const total = Math.max(0, Math.round(Number(seconds) || 0));
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const rest = String(total % 60).padStart(2, '0');
        return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
    }

    ns.kuranProgress = Object.freeze({
        END_MARGIN_SECONDS,
        LISTS,
        RESUME_MIN_SECONDS,
        completedCount,
        emptyStore,
        foldTr,
        formatTime,
        isListKey,
        isSaved,
        markCompleted,
        matchesQuery,
        normalizeStore,
        partialRatio,
        recordPosition,
        resumeIndex,
        resumeSeconds,
        savedEntries,
        toggleSaved
    });
})();
