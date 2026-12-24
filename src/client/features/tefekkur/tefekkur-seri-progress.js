(function () {
    const ns = window.RoTaKipTefekkur = window.RoTaKipTefekkur || {};
    const P = ns.kuranProgress;

    // Sıralı serilerin (Siyer, Dört Halife, Kırmızı Asa, Podcast ve Risale-i Nur kitapları) kayıt kuralları (DOM'a dokunmaz; birim testlerle doğrulanır).
    // Konum, tamamlanma ve "kaldığın yer" kuralları Kur'an bölümüyle aynıdır (tefekkur-kuran-progress.js); burada
    // yalnız seri başına kayıt ve bölüm sayımı vardır.
    //   - Seri anahtarı `?bolum=` değeridir (siyer, dort-halife, kirmizi-asa, podcast), Risale kitaplarında `risale-<kitap>`; kayıt
    //     `lists[<seri>]` altında durur.
    //   - Tanıtım videosu (`tanitim`) listede yer alır ama bölüm sayılmaz: numarası ve ilerlemeye katkısı yoktur.
    //     Adı "Fragman"dır; veride `etiket` varsa o yazar (Kırmızı Asa: "Tanıtım").
    const STORE_VERSION = 1;
    const SERIES_KEY_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
    const MAX_SERIES_KEY_LENGTH = 40;
    const MAX_SERIES = 40;
    const BOOK_SECTION = 'risale-dinle';
    const BOOK_PREFIX = 'risale-';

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
        return item.tanitim === true ? item.etiket || 'Fragman' : `${item.no}. Bölüm`;
    }

    function thumbUrl(item) {
        return `https://i.ytimg.com/vi/${encodeURIComponent(item.videoId)}/mqdefault.jpg`;
    }

    // Bölümün paylaşılan bağlantısı.
    function itemUrl(item, player) {
        const id = encodeURIComponent(item.videoId);
        return player === 'spotify' ? `https://open.spotify.com/episode/${id}` : `https://www.youtube.com/watch?v=${id}`;
    }

    // Bölümün konusu, varsa kitaptaki sayfalarıyla: "3. parça · Sayfa 43–52".
    function topicOf(item) {
        const pages = item.sayfa ? `Sayfa ${item.sayfa[0]}–${item.sayfa[1]}` : '';
        return [item.konu, item.baslik === pages ? '' : pages].filter(Boolean).join(' · ');
    }

    // "35 saat", bir saatten kısaysa "42 dk".
    function formatHours(seconds) {
        return seconds >= 3600 ? `${Math.round(seconds / 3600)} saat` : `${Math.max(1, Math.round(seconds / 60))} dk`;
    }

    // --- Risale-i Nur kitapları ---------------------------------------------------------------

    function books() {
        return ns.SECTIONS[BOOK_SECTION].kitaplar;
    }

    function isBook(slug) {
        return typeof slug === 'string' && Object.hasOwn(books(), slug);
    }

    function bookSeries(slug) {
        return `${BOOK_PREFIX}${slug}`;
    }

    // Serinin kitabı; kitap değilse boş ("risale-sozler" → "sozler", "siyer" → "").
    function bookOf(series) {
        const slug = String(series || '').startsWith(BOOK_PREFIX) ? series.slice(BOOK_PREFIX.length) : '';
        return isBook(slug) ? slug : '';
    }

    function seriesOfRoute(route) {
        return route.mod ? bookSeries(route.mod) : route.bolum;
    }

    function routeOf(series) {
        const slug = bookOf(series);
        return slug ? { view: 'seri', bolum: BOOK_SECTION, mod: slug } : { view: 'seri', bolum: series };
    }

    // Kitabın ilerlemesi süreye göre hesaplanır; yarıda kalan bölümün dinlenen kısmı da sayılır.
    function summary(items, seriesState) {
        const result = { count: items.length, done: 0, totalSeconds: 0, ratio: 0 };
        let listened = 0;
        items.forEach(item => {
            const entry = seriesState?.items?.[item.videoId];
            result.totalSeconds += item.sureSaniye;
            if (entry?.done) {
                result.done += 1;
                listened += item.sureSaniye;
            } else {
                listened += Math.min(Number(entry?.t) || 0, item.sureSaniye);
            }
        });
        if (result.totalSeconds > 0) result.ratio = listened / result.totalSeconds;
        return result;
    }

    // Verilen seriler içinde en son çalınan; hiç çalınmadıysa boş.
    function latestSeries(store, keys) {
        let latest = '';
        let latestAt = 0;
        keys.forEach(key => {
            Object.values(store.lists[key]?.items || {}).forEach(entry => {
                if (entry.at > latestAt) {
                    latest = key;
                    latestAt = entry.at;
                }
            });
        });
        return latest;
    }

    // Metinde geçen sayılar; aralıklar açılır: "1–3. Hakikat" → 1, 2, 3.
    function numbersIn(text) {
        return Array.from(String(text || '').matchAll(/(\d+)(?:–(\d+))?/g)).flatMap(([, first, last]) => {
            const from = Number(first);
            const to = Math.max(from, Number(last) || from);
            return Array.from({ length: Math.min(to - from, 50) + 1 }, (_value, offset) => from + offset);
        });
    }

    // Kitapta bölüm araması; bulunan bölümlerin sıra numaralarını (index) döndürür. Sözcükler başlıkta ve konuda
    // aranır ("hastalar"). Sayı önce bölümün kendi numarasıdır ("23. söz", "10. söz 3. hakikat"), öyle bir bölüm
    // yoksa konudaki numara ("3. hakikat"), o da yoksa kitaptaki sayfadır. "Sayfa 45" yalnız sayfalara bakar.
    function searchItems(items, query) {
        const tokens = P.foldTr(query).split(/[\s.,–]+/).filter(Boolean);
        const wantsPage = tokens.includes('sayfa');
        const words = tokens.filter(token => !/^\d+$/.test(token) && token !== 'sayfa');
        const numbers = tokens.filter(token => /^\d+$/.test(token)).map(Number);
        const matches = items
            .map((item, index) => ({ item, index, text: P.foldTr(`${item.baslik} ${item.konu || ''}`) }))
            .filter(({ text }) => words.every(word => text.includes(word)));
        const pick = rule => matches.filter(({ item }) => rule(item)).map(({ index }) => index);
        const onPage = item => Boolean(item.sayfa) && numbers.every(number => number >= item.sayfa[0] && number <= item.sayfa[1]);
        const inTopic = (item, list) => {
            const known = numbersIn(item.konu);
            return list.every(number => known.includes(number));
        };
        if (numbers.length === 0) return pick(() => true);
        if (wantsPage) return pick(onPage);
        const byUnit = pick(item => item.birim === numbers[0] && inTopic(item, numbers.slice(1)));
        if (byUnit.length > 0) return byUnit;
        const byTopic = words.length > 0 ? pick(item => inTopic(item, numbers)) : [];
        return byTopic.length > 0 ? byTopic : pick(onPage);
    }

    // Podcast'te bölüm araması: sayı bölüm numarasıdır ("23", "23. bölüm"), sözcükler başlıkta aranır ("kuran").
    function searchEpisodes(items, query) {
        const tokens = P.foldTr(query).split(/[\s.,?!]+/).filter(token => token && token !== 'bolum');
        return items.flatMap((item, index) => {
            const text = P.foldTr(item.baslik);
            return tokens.every(token => (/^\d+$/.test(token) ? Number(token) === item.no : text.includes(token))) ? [index] : [];
        });
    }

    ns.seriProgress = Object.freeze({
        bookOf,
        bookSeries,
        emptyStore,
        ensureSeries,
        episodeLabel,
        episodes,
        formatHours,
        hasProgress,
        isBook,
        isSeriesKey,
        itemUrl,
        latestSeries,
        normalizeStore,
        routeOf,
        searchEpisodes,
        searchItems,
        seriesOfRoute,
        summary,
        thumbUrl,
        topicOf
    });
})();
