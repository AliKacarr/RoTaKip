(function () {
    const ns = window.RoTaKipTefekkur = window.RoTaKipTefekkur || {};
    const P = ns.kuranProgress;

    // Sıralı video serilerinin (Siyer, Dört Halife) kayıt kuralları (DOM'a dokunmaz; birim testlerle doğrulanır).
    // Konum, tamamlanma ve "kaldığın yer" kuralları Kur'an bölümüyle aynıdır (tefekkur-kuran-progress.js); burada
    // yalnız seri başına kayıt ve bölüm sayımı vardır.
    //   - Seri anahtarı `?bolum=` değeridir (siyer, dort-halife); kayıt `lists[<seri>]` altında durur.
    //   - Tanıtım videosu (`tanitim`) listede yer alır ama bölüm sayılmaz: numarası ve ilerlemeye katkısı yoktur.
    const STORE_VERSION = 1;
    const SERIES_KEY_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
    const MAX_SERIES_KEY_LENGTH = 40;
    const MAX_SERIES = 20;

    function isSeriesKey(value) {
        return typeof value === 'string' && value.length <= MAX_SERIES_KEY_LENGTH && SERIES_KEY_PATTERN.test(value);
    }

    function emptyStore() {
        return { v: STORE_VERSION, autoNext: true, lists: {} };
    }

    // localStorage'dan gelen veriyi doğrular; bozuk ya da eski biçimdeki alanlar varsayılana döner.
    function normalizeStore(raw) {
        const store = emptyStore();
        if (!raw || typeof raw !== 'object' || raw.v !== STORE_VERSION) return store;
        if (raw.autoNext === false) store.autoNext = false;
        const rawLists = raw.lists && typeof raw.lists === 'object' ? raw.lists : {};
        Object.keys(rawLists).filter(isSeriesKey).slice(0, MAX_SERIES).forEach(key => {
            store.lists[key] = P.normalizeList(rawLists[key]);
        });
        return store;
    }

    // Serinin kayıt alanı; ilk kullanımda oluşturulur.
    function ensureSeries(store, key) {
        if (!isSeriesKey(key)) return null;
        if (!Object.hasOwn(store.lists, key)) store.lists[key] = P.emptyList();
        return store.lists[key];
    }

    function hasProgress(seriesState) {
        return Boolean(seriesState?.current) || Object.keys(seriesState?.items || {}).length > 0;
    }

    // Bölüm sayılan videolar (tanıtım hariç).
    function episodes(items) {
        return items.filter(item => item.tanitim !== true);
    }

    function episodeLabel(item) {
        return item.tanitim === true ? 'Fragman' : `${item.no}. Bölüm`;
    }

    ns.seriProgress = Object.freeze({
        emptyStore,
        ensureSeries,
        episodeLabel,
        episodes,
        hasProgress,
        isSeriesKey,
        normalizeStore
    });
})();
