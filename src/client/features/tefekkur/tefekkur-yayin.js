(function () {
    const ns = window.RoTaKipTefekkur = window.RoTaKipTefekkur || {};

    // Dinle'nin canlı yayınları (Asr-ı Saadet, Kur'an-ı Kerim, Risale-i Nur): bölümler START_AT anından beri hiç durmadan sırayla akıyor sayılır, sonuncudan sonra baştan
    // başlar. O an hangi bölümün hangi saniyesinin yayında olduğu yalnız saatten hesaplanır; sunucu gerekmez, herkes aynı
    // yeri duyar. DOM'a dokunmaz; birim testlerle doğrulanır.
    const START_AT = Date.UTC(2027, 0, 1);
    // Bitmesine bundan az kalan bölüm açılmaz, sıradaki baştan başlar.
    const TAIL_SECONDS = 5;
    // Bölüm geçişinde dinleyen yayının en çok bu kadar gerisinde kalır (reklam, yavaş bağlantı): sıradaki bölümün başı kaçmaz.
    // Daha çok geride kalan güncel ana alınır.
    const MAX_LAG_SECONDS = 90;

    function totalSeconds(items) {
        return items.reduce((total, item) => total + item.sureSaniye, 0);
    }

    // Yayının döngü içindeki saniyesi.
    function cyclePosition(items, now) {
        const total = totalSeconds(items);
        return ((((now - START_AT) / 1000) % total) + total) % total;
    }

    // Yayındaki bölüm ve saniyesi; liste boşsa null.
    function onAir(items, now) {
        if (items.length === 0) return null;
        let seconds = cyclePosition(items, now);
        const index = items.findIndex(item => {
            if (seconds < item.sureSaniye) return true;
            seconds -= item.sureSaniye;
            return false;
        });
        if (items[index].sureSaniye - seconds < TAIL_SECONDS) return { index: (index + 1) % items.length, seconds: 0 };
        return { index, seconds };
    }

    // Bölümün yayınlandığı en yakın an (geçmişte ya da gelecekte).
    function startOf(items, index, now) {
        const total = totalSeconds(items);
        let offset = totalSeconds(items.slice(0, index)) - cyclePosition(items, now);
        if (offset > total / 2) offset -= total;
        else if (offset < -total / 2) offset += total;
        return now + offset * 1000;
    }

    // `index` numaralı bölüm bitince açılacak olan.
    function after(items, index, now) {
        const next = (index + 1) % items.length;
        const lag = (now - startOf(items, next, now)) / 1000;
        return lag > MAX_LAG_SECONDS ? onAir(items, now) : { index: next, seconds: 0 };
    }

    // Yayın akışı: `index` numaralı bölümden başlayarak `count` bölüm, başlama anlarıyla.
    function programme(items, index, now, count) {
        let startsAt = startOf(items, index, now);
        return Array.from({ length: Math.min(count, items.length) }, (_value, offset) => {
            const position = (index + offset) % items.length;
            const entry = { index: position, item: items[position], startsAt };
            startsAt += items[position].sureSaniye * 1000;
            return entry;
        });
    }

    // Kur'an-ı Kerim'in yayını hatimdir (`listeler`: public/kuran-videolari.json). Cüzler sırayla akar, okuyucular mukabeledeki gibi
    // cüz cüz değişir. Döngüde okuyucu sayısı kadar hatim vardır ve her hatimde okuyucu sırası bir kayar: her okuyucunun
    // otuz cüzü de birer kez yayınlanır.
    function khatmItems(listeler) {
        const readers = Object.values(listeler || {}).filter(({ tur, items }) => tur === 'cuz' && items.length > 0 && items.length === listeler.cuz?.items.length);
        return readers.flatMap((_reader, khatm) => readers[0].items.map((_item, index) => {
            const { items, okuyucu } = readers[(index + readers.length - khatm) % readers.length];
            return { ...items[index], etiket: okuyucu };
        }));
    }

    // Risale-i Nur'un yayını bütün kitaplardır, listedeki sırayla (`seriler`: public/risale-dinle.json). `birim` ve `sayfa` yalnız
    // kitaptaki aramada işe yarar.
    function libraryItems(seriler, books) {
        return Object.entries(books).flatMap(([slug, title]) => {
            const { items = [], okuyan } = seriler?.[`risale-${slug}`] || {};
            return items.map(item => ({ videoId: item.videoId, baslik: item.baslik, konu: item.konu, etiket: title, kanalAdi: item.okuyan || okuyan, sureSaniye: item.sureSaniye }));
        });
    }

    ns.yayin = Object.freeze({ START_AT, MAX_LAG_SECONDS, TAIL_SECONDS, after, khatmItems, libraryItems, onAir, programme, startOf });
})();
