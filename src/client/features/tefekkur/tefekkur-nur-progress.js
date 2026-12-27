(function () {
    const ns = window.RoTaKipTefekkur = window.RoTaKipTefekkur || {};
    const P = ns.kuranProgress;

    // Nur Penceresi'nin adres ve kayıt kuralları (DOM'a dokunmaz; birim testlerle doğrulanır).
    //   Adres: `?bolum=nur-penceresi` (Kitaplar), `&mod=konular|hocalar|bizden` (öteki sekmeler), `&mod=<kategori>`
    //   (video listesi: kitap.sozler, konu.sabir…), `&mod=ara&ara=<metin>` (arama sonuçları).
    //   Kayıt: video başına kaldığı yer (kurallar Kur'an bölümüyle aynıdır) ve en son izlenen video ile listesi (`last`).
    const SECTION = 'nur-penceresi';
    const STORE_VERSION = 1;
    // Kayıt en son izlenen bu kadar videoyla sınırlıdır (sunucudaki `tefekkur-nur` sınırına sığar).
    const MAX_ITEMS = 400;
    const DEFAULT_TAB = 'kitaplar';
    const SEARCH_MODE = 'ara';
    const MAX_QUERY_LENGTH = 80;
    // Sekme → kategori anahtarının türü.
    const TABS = Object.freeze({ kitaplar: 'kitap', konular: 'konu', hocalar: 'hoca', bizden: 'bizden' });
    const CATEGORY_PATTERN = /^(?:kitap|konu|hoca|bizden)(?:\.[a-z0-9-]{1,80}){1,5}$/;

    function isCategory(value) {
        return typeof value === 'string' && CATEGORY_PATTERN.test(value);
    }

    // "kitap.sozler.birinci-soz" → "kitap.sozler"
    function topOf(category) {
        return String(category || '').split('.').slice(0, 2).join('.');
    }

    function tabOf(category) {
        const type = String(category || '').split('.')[0];
        return Object.keys(TABS).find(tab => TABS[tab] === type) || DEFAULT_TAB;
    }

    function routeFor(mod, ara = '') {
        const query = String(ara || '').trim().slice(0, MAX_QUERY_LENGTH);
        if (mod === SEARCH_MODE && query) return { view: 'nur-liste', bolum: SECTION, mod: SEARCH_MODE, ara: query };
        if (isCategory(mod)) return { view: 'nur-liste', bolum: SECTION, mod };
        if (typeof mod === 'string' && mod !== DEFAULT_TAB && Object.hasOwn(TABS, mod)) return { view: 'nur', bolum: SECTION, mod };
        return { view: 'nur', bolum: SECTION };
    }

    // Listeden bir üst görünüm: alt başlıkta üst kategorisi, en üstte kategorinin sekmesi.
    function parentOf(route) {
        if (!isCategory(route.mod)) return routeFor(DEFAULT_TAB);
        return routeFor(topOf(route.mod) === route.mod ? tabOf(route.mod) : route.mod.slice(0, route.mod.lastIndexOf('.')));
    }

    function emptyStore() {
        return { v: STORE_VERSION, autoNext: true, last: null, items: {} };
    }

    function normalizeLast(raw) {
        if (!raw || typeof raw !== 'object' || typeof raw.videoId !== 'string' || !raw.videoId || typeof raw.baslik !== 'string') return null;
        const route = routeFor(raw.mod, raw.ara);
        if (route.view !== 'nur-liste') return null;
        return {
            videoId: raw.videoId,
            baslik: raw.baslik,
            sureSaniye: Math.max(0, Number(raw.sureSaniye) || 0),
            hoca: typeof raw.hoca === 'string' ? raw.hoca : '',
            mod: route.mod,
            ...(route.ara ? { ara: route.ara } : {})
        };
    }

    function trimItems(items) {
        const entries = Object.entries(items);
        if (entries.length <= MAX_ITEMS) return items;
        return Object.fromEntries(entries.sort(([, left], [, right]) => right.at - left.at).slice(0, MAX_ITEMS));
    }

    // localStorage'dan gelen veriyi doğrular; bozuk ya da eski biçimdeki alanlar varsayılana döner.
    function normalizeStore(raw) {
        const store = emptyStore();
        if (!raw || typeof raw !== 'object' || raw.v !== STORE_VERSION) return store;
        if (raw.autoNext === false) store.autoNext = false;
        store.last = normalizeLast(raw.last);
        store.items = trimItems(P.normalizeList({ items: raw.items }).items);
        return store;
    }

    // Videonun kaydını yazar ve onu "en son izlenen" yapar; yeni bir kayıt nesnesi döner.
    function remember(store, item, entry, route) {
        return {
            ...store,
            last: normalizeLast({ ...item, mod: route.mod, ara: route.ara }) || store.last,
            items: trimItems({ ...store.items, [item.videoId]: entry })
        };
    }

    // Bir bölüm açılınca başlayacak video: en son izleneni yarımsa o, bittiyse sıradaki izlenmemişi; hiç izlenmediyse ya da
    // hepsi izlendiyse ilki.
    function resumeItem(items, entries) {
        const entryOf = item => entries[item.videoId];
        const latest = items.filter(entryOf).sort((left, right) => entryOf(right).at - entryOf(left).at)[0];
        if (!latest) return items[0] || null;
        if (!entryOf(latest).done || entryOf(latest).t > 0) return latest;
        const isOpen = item => !entryOf(item)?.done;
        return items.slice(items.indexOf(latest) + 1).find(isOpen) || items.find(isOpen) || items[0];
    }

    ns.nurProgress = Object.freeze({
        DEFAULT_TAB,
        MAX_ITEMS,
        SEARCH_MODE,
        SECTION,
        TABS,
        emptyStore,
        isCategory,
        normalizeStore,
        parentOf,
        remember,
        resumeItem,
        routeFor,
        tabOf,
        topOf
    });
})();
