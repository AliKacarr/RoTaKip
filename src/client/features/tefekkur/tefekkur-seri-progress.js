(function () {
    const ns = window.RoTaKipTefekkur = window.RoTaKipTefekkur || {};
    const P = ns.kuranProgress;

    // Sıralı serilerin (Esmaül Hüsna, Siyer, Dört Halife, Riyazüs Salihin, Kırmızı Asa, Podcast, 40'lar, Risale-i Nur kitapları, Yaratılış Mucizeleri ve İmanın Şartları) kayıt kuralları (DOM'a dokunmaz; birim testlerle doğrulanır).
    // Konum, tamamlanma ve "kaldığın yer" kuralları Kur'an bölümüyle aynıdır (tefekkur-kuran-progress.js); burada
    // yalnız seri başına kayıt ve bölüm sayımı vardır.
    //   - Seri anahtarı `?bolum=` değeridir (esma-izle, kirmizi-asa, riyazus-salihin, podcast), Siyer'de `siyer` ve `dort-halife`, Risale kitaplarında `risale-<kitap>`,
    //     Yaratılış Mucizeleri'nin gruplarında `belgesel-<grup>`, İmanın Şartları'nda `iman-<şart>`, Kâinat Kitabı'nda `pencere-dersler`, 40'lar'da serinin adı (`40-hadis`), Asr-ı Saadet'te `asr-bolumler`; kayıt
    //     `lists[<seri>]` altında durur.
    //   - Tanıtım videosu (`tanitim`) listede yer alır ama bölüm sayılmaz: numarası ve ilerlemeye katkısı yoktur.
    //     Adı "Fragman"dır; veride `etiket` varsa o yazar (Kırmızı Asa: "Tanıtım"; İmanın Şartları: "3. Video";
    //     Yaratılış Mucizeleri'nde belgeselin adı ya da "3. Video", Esmaül Hüsna'da "3. İsim", Riyazüs Salihin'de "3. Ders").
    //   - Esmaül Hüsna'da birkaç ismi birlikte anlatan videonun isim numaraları `isimler` alanındadır ([69, 70]).
    const STORE_VERSION = 1;
    const SERIES_KEY_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
    const MAX_SERIES_KEY_LENGTH = 40;
    const MAX_SERIES = 60;
    const BOOK_SECTION = 'risale-dinle';
    // Alt listeleri olan bölümler: adreste `?bolum=<bölüm>&mod=<alt>`, kayıtta `<prefix><alt>`; adları SECTIONS'taki `field` alanındadır.
    const PARENTS = Object.freeze({
        [BOOK_SECTION]: { prefix: 'risale-', field: 'kitaplar' },
        belgesel: { prefix: 'belgesel-', field: 'gruplar' },
        'iman-sartlari': { prefix: 'iman-', field: 'sartlar' },
        'kainat-kitabi': { prefix: 'pencere-', field: 'dersler' },
        'asr-i-saadet': { prefix: 'asr-', field: 'seriler' },
        '40lar': { prefix: '', field: 'seriler' },
        siyer: { prefix: '', field: 'seriler' }
    });

    // Saate bağlı ortak yayınlar (tefekkur-yayin.js): adreste `?bolum=<bölüm>&mod=canli`; ilerlemeleri tutulmaz.
    const LIVE_MODE = 'canli';
    const LIVE_SERIES = Object.freeze({
        'asr-canli': 'asr-i-saadet',
        'kuran-canli': 'kuran',
        'risale-canli': BOOK_SECTION
    });

    function isLive(series) {
        return typeof series === 'string' && Object.hasOwn(LIVE_SERIES, series);
    }

    // Bölümün yayını; yayını yoksa boş.
    function liveSeriesOf(section) {
        return Object.keys(LIVE_SERIES).find(series => LIVE_SERIES[series] === section) || '';
    }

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
        return item.etiket || (item.tanitim === true ? 'Fragman' : `${item.no}. Bölüm`);
    }

    // İlerleme kartındaki sayım: video bir bölümdür, Esmaül Hüsna'da ise anlattığı isim kadar sayılır.
    function unitCount(items) {
        return items.reduce((total, item) => total + (item.isimler?.length || 1), 0);
    }

    // Birkaç ismi anlatan videonun başlığını Türkçe–Arapça çiftlere ayırır; sayıları tutmazsa tek çift kalır.
    function namePairs(item) {
        const names = item.baslik.split(/, | ve /);
        const arabic = item.arapca.split(' · ');
        if (names.length !== arabic.length) return [{ name: item.baslik, arabic: item.arapca }];
        return names.map((name, index) => ({ name, arabic: arabic[index] }));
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

    // Alt listenin satırındaki sayı: "34 video", başlandıysa "3 / 34 video izlendi"; liste inmediyse boş. Toplam süre
    // bilerek yazılmaz ("35 saat" göz korkutur).
    function countText({ count, done, ratio }, unit, verb) {
        if (!(count > 0)) return '';
        return ratio > 0 ? `${done} / ${count} ${unit} ${verb}` : `${count} ${unit}`;
    }

    // --- Alt listeler: Risale-i Nur kitapları, Yaratılış Mucizeleri'nin grupları, İmanın Şartları ----------------------

    // Bölümün alt listelerinin adları ({ sozler: 'Sözler', … }).
    function membersOf(section) {
        return ns.SECTIONS[section][PARENTS[section].field];
    }

    function isMember(section, slug) {
        return Object.hasOwn(PARENTS, section) && typeof slug === 'string' && Object.hasOwn(membersOf(section), slug);
    }

    function memberSeries(section, slug) {
        return `${PARENTS[section].prefix}${slug}`;
    }

    // Serinin bağlı olduğu bölüm; alt liste değilse null ("belgesel-deniz" → { section: 'belgesel', slug: 'deniz' }).
    function parentOf(series) {
        const key = String(series || '');
        const section = Object.keys(PARENTS).find(name => key.startsWith(PARENTS[name].prefix) && isMember(name, key.slice(PARENTS[name].prefix.length)));
        return section ? { section, slug: key.slice(PARENTS[section].prefix.length) } : null;
    }

    function isBook(slug) {
        return isMember(BOOK_SECTION, slug);
    }

    function bookSeries(slug) {
        return memberSeries(BOOK_SECTION, slug);
    }

    // Serinin kitabı; kitap değilse boş ("risale-sozler" → "sozler", "podcast" → "").
    function bookOf(series) {
        const parent = parentOf(series);
        return parent?.section === BOOK_SECTION ? parent.slug : '';
    }

    function seriesOfRoute(route) {
        if (route.mod === LIVE_MODE && liveSeriesOf(route.bolum)) return liveSeriesOf(route.bolum);
        return route.mod ? memberSeries(route.bolum, route.mod) : route.bolum;
    }

    function routeOf(series) {
        if (isLive(series)) return { view: 'seri', bolum: LIVE_SERIES[series], mod: LIVE_MODE };
        const parent = parentOf(series);
        return parent ? { view: 'seri', bolum: parent.section, mod: parent.slug } : { view: 'seri', bolum: series };
    }

    // Alt listenin (kitap, belgesel grubu, iman şartı) ilerlemesi süreye göre hesaplanır; yarıda kalan bölümün dinlenen kısmı da sayılır.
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

    // Podcast'te, 40'lar'da, Asr-ı Saadet'te ve Riyazüs Salihin'de arama: sayı bölüm numarasıdır ("23", "23. bölüm", "23. ders"), sözcükler
    // başlıkta ve konuda aranır ("kuran", "bedir"). Sözcükle birlikte yazılan ya da bölüm numarası olmayan sayı başlıkta ve konuda
    // da aranır ("zühd 3", "545. hadis").
    function searchEpisodes(items, query) {
        const words = P.foldTr(query).split(/[\s.,?!]+/).filter(token => token && token !== 'bolum');
        const isNumber = token => /^\d+$/.test(token);
        const tokens = words.some(isNumber) ? words.filter(token => token !== 'ders') : words;
        const find = everywhere => items.flatMap((item, index) => {
            const title = `${item.baslik} ${item.konu || ''}`;
            const text = P.foldTr(title);
            const known = everywhere ? numbersIn(title) : [];
            return tokens.every(token => (isNumber(token) ? Number(token) === item.no || known.includes(Number(token)) : text.includes(token))) ? [index] : [];
        });
        const found = find(!tokens.every(isNumber));
        return found.length > 0 ? found : find(true);
    }

    // Esmaül Hüsna araması: sayı ismin sırasıdır ("70", "70. isim"), sözcükler isimlerde aranır ("rahman", "er rahman").
    // Uyan isim yoksa anlamlara bakılır ("merhamet").
    function searchNames(items, query) {
        const tokens = P.foldTr(query).split(/[\s.,]+/).filter(token => token && token !== 'isim');
        const find = textOf => items.flatMap((item, index) => {
            const text = P.foldTr(textOf(item));
            const numbers = item.isimler || [item.no];
            return tokens.every(token => (/^\d+$/.test(token) ? numbers.includes(Number(token)) : text.includes(token))) ? [index] : [];
        });
        const byName = find(item => item.baslik);
        return byName.length > 0 ? byName : find(item => `${item.baslik} ${item.konu}`);
    }

    ns.seriProgress = Object.freeze({
        LIVE_MODE,
        bookOf,
        bookSeries,
        emptyStore,
        ensureSeries,
        episodeLabel,
        namePairs,
        episodes,
        countText,
        hasProgress,
        isBook,
        isLive,
        isMember,
        isSeriesKey,
        itemUrl,
        latestSeries,
        liveSeriesOf,
        memberSeries,
        membersOf,
        normalizeStore,
        parentOf,
        routeOf,
        searchEpisodes,
        searchItems,
        searchNames,
        seriesOfRoute,
        summary,
        thumbUrl,
        topicOf,
        unitCount
    });
})();
