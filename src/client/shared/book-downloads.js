// Kitapların internetsiz okuma için indirilmesi. Paketleri Android uygulamasının servis çalışanı (public/offline-worker.js)
// saklar. Hedef bir kitap (slug) ya da koleksiyondur: 'kuran' | 'risale' | 'makaleler'. İndirme yalnız kullanıcı isteyince
// başlar; internet yokken istenirse sıraya yazılır ve bağlantı gelince (ya da uygulama yeniden açılınca) iner. Süren
// indirme de bitene kadar sırada durur: uygulama yarıda kapatılırsa sonraki açılışta kendiliğinden yeniden başlar.
// Kitaplık (features/articles/) ve Tesbihat'taki kitap kısayolları paylaşır; ikinci kopya kendini atlar.
// Durum değişince window'da `rotakip:book-downloads` olayı yayılır.
(function () {
    'use strict';

    if (window.RoTaKipBookDownloads) return;

    const CHANGE_EVENT = 'rotakip:book-downloads';
    // Bekleyen ve yarıda kalabilecek indirmeler: [{ target, title }]. Yalnız bu cihaza aittir.
    const QUEUE_KEY = 'rotakip:books:download-queue';
    const SHORT_REQUEST_TIMEOUT_MS = 15000;
    const RESUME_DELAY_MS = 4000;
    // Sıkıştırılmış indirme boyutları (bayt; /api/books/<slug>/package yanıtından ölçüldü). Yalnız düğmelerde yaklaşık
    // boyutu yazmak içindir; burada olmayan kitabın düğmesi boyutsuz çıkar.
    const SIZES = Object.freeze({
        kuran: {
            'kuran-i-kerim': 4494865, 'cevsen-i-kebir': 41635, tesbihat: 12768,
            'hizbul-hakaik': 157106, 'hizbul-kuran': 174053, celcelutiye: 23502, 'kenzul-ars': 5113
        },
        risale: {
            sozler: 626260, mektubat: 419686, lemalar: 371391, sualar: 454834, 'mesnevi-i-nuriye': 214107,
            'isaratul-icaz': 217638, 'asa-yi-musa': 191398, 'sikke-i-tasdik-i-gaybi': 197135, 'barla-lahikasi': 305140,
            'kastamonu-lahikasi': 194078, 'emirdag-lahikasi-1': 230245, 'emirdag-lahikasi-2': 189724,
            'tarihce-i-hayat': 521708, muhakemat: 106721, 'iman-ve-kufur-muvazeneleri': 155099
        },
        makaleler: { makaleler: 34930000 }
    });
    // Mealli Kur'an, Kur'an'ın; Mealli Cevşen, Cevşen'in, Mealli Hizbü'l-Hakaik de
    // Hizbü'l-Hakaik'in paketini paylaşır: biri inince ikisi de iner.
    const SHARED_PACKAGES = Object.freeze({
        'mealli-kuran-i-kerim': 'kuran-i-kerim',
        'mealli-cevsen-i-kebir': 'cevsen-i-kebir',
        'mealli-hizbul-hakaik': 'hizbul-hakaik'
    });

    let known = { books: {}, articles: null, ready: false };
    let active = null;
    // Şu an indirilen, kullanıcının başlattığı hedef. Sırada kaydı vardır ama "bekliyor" sayılmaz.
    let started = null;
    let resuming = false;

    function isSupported() {
        return typeof window.isNativeApp === 'function'
            && window.isNativeApp()
            && 'serviceWorker' in navigator
            && 'caches' in window;
    }

    async function activeWorker() {
        if (!isSupported()) throw new Error('İndirme yalnız uygulamada kullanılabilir');
        if (navigator.serviceWorker.controller) return navigator.serviceWorker.controller;
        const registration = await navigator.serviceWorker.ready;
        if (!registration.active) throw new Error('İnternetsiz okuma henüz hazır değil');
        return registration.active;
    }

    // İşçiye mesaj gönderir; ilerleme mesajları `onProgress`a, sonuç Promise'e gider.
    async function send(message, { onProgress, timeoutMs = 0 } = {}) {
        const worker = await activeWorker();
        return new Promise((resolve, reject) => {
            const channel = new MessageChannel();
            let timer = 0;
            const finish = () => {
                window.clearTimeout(timer);
                channel.port1.onmessage = null;
                channel.port1.close();
            };
            if (timeoutMs) {
                timer = window.setTimeout(() => {
                    finish();
                    reject(new Error('İşlem zaman aşımına uğradı'));
                }, timeoutMs);
            }
            channel.port1.onmessage = event => {
                const data = event.data || {};
                if (data.type === 'progress') {
                    if (typeof onProgress === 'function') onProgress(Number(data.loaded) || 0, Number(data.total) || 0);
                    return;
                }
                if (data.type !== 'result') return;
                finish();
                if (data.ok) resolve({ books: data.books || {}, articles: data.articles || null });
                else reject(new Error(data.message || 'İndirme isteği tamamlanamadı'));
            };
            worker.postMessage(message, [channel.port2]);
        });
    }

    function changed() {
        window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
    }

    // Cihazdaki indirmeleri işçiden yeniden okur.
    async function refresh() {
        known = { ...await send({ type: 'book-list' }, { timeoutMs: SHORT_REQUEST_TIMEOUT_MS }), ready: true };
        changed();
        return known;
    }

    // ---------- Hedefler ve boyutlar ----------

    function isCollection(target) {
        return Object.hasOwn(SIZES, target);
    }

    function collectionOf(slug) {
        const base = SHARED_PACKAGES[slug] || slug;
        return Object.keys(SIZES).find(key => Object.hasOwn(SIZES[key], base)) || null;
    }

    // Hedef bu kitabı kapsıyor mu (kendisi ya da koleksiyonu)?
    function covers(target, slug) {
        return target === slug || (!isCollection(slug) && target === collectionOf(slug));
    }

    function has(target) {
        if (target === 'makaleler') return Boolean(known.articles);
        if (isCollection(target)) return Object.keys(SIZES[target]).every(slug => known.books[slug]);
        return Boolean(known.books[target]);
    }

    // İnecek bayt; koleksiyonda cihazda olan kitaplar sayılmaz. Bilinmiyorsa 0.
    function size(target) {
        if (!isCollection(target)) return SIZES[collectionOf(target)]?.[SHARED_PACKAGES[target] || target] || 0;
        return Object.entries(SIZES[target]).reduce((sum, [slug, bytes]) => sum + (known.books[slug] ? 0 : bytes), 0);
    }

    // Düğme yazısı: "İndir · 0,6 MB". Boyut bilinmiyorsa yalnız `label`.
    function withSize(label, target) {
        const megabytes = size(target) / 1e6;
        if (!megabytes) return label;
        const digits = megabytes < 10 ? 1 : 0;
        const text = Math.max(0.1, megabytes).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
        return `${label} · ${text} MB`;
    }

    // ---------- İnternet gelince inecekler ----------

    function readQueue() {
        try {
            const list = JSON.parse(window.localStorage.getItem(QUEUE_KEY) || '[]');
            return Array.isArray(list) ? list.filter(item => typeof item?.target === 'string') : [];
        } catch (_error) {
            return [];
        }
    }

    function writeQueue(list) {
        try {
            if (list.length) window.localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
            else window.localStorage.removeItem(QUEUE_KEY);
        } catch (_error) {
            // Depolama kapalıysa istek tutulamaz; kullanıcı indirmeyi sonra yeniden başlatabilir.
        }
        changed();
    }

    function isRecorded(target) {
        return readQueue().some(item => item.target === target);
    }

    function isQueued(target) {
        return target !== started && isRecorded(target);
    }

    function enqueue(target, title) {
        if (!isRecorded(target)) writeQueue([...readQueue(), { target, title }]);
    }

    function cancel(target) {
        if (isRecorded(target)) writeQueue(readQueue().filter(item => item.target !== target));
    }

    // Kabuktaki bildirimle aynı görünüm (shell/base.css `.share-toast`).
    function toast(message, tone = 'success') {
        document.querySelector('.share-toast')?.remove();
        const element = document.createElement('div');
        element.className = `share-toast share-${tone}`;
        element.setAttribute('role', 'status');
        element.textContent = message;
        document.body.appendChild(element);
        window.setTimeout(() => {
            element.classList.add('share-hide');
            window.setTimeout(() => element.remove(), 300);
        }, 4000);
    }

    // ---------- İşlemler ----------

    // İşçideki uzun işlem; sürerken `active()` hedefi ve yüzdeyi verir.
    async function run(target, message, removing = false) {
        active = { target, percent: 0, removing };
        changed();
        try {
            const result = await send(message, {
                onProgress(loaded, total) {
                    if (!total || !active) return;
                    const percent = Math.min(99, Math.floor((loaded / total) * 100));
                    if (percent === active.percent) return;
                    active.percent = percent;
                    changed();
                }
            });
            known = { ...result, ready: true };
        } finally {
            active = null;
            changed();
        }
    }

    async function download(target) {
        // Tarayıcı depolama sıkışınca indirilen kitapları kendiliğinden silmesin diye kalıcı depolama istenir.
        try {
            await navigator.storage?.persist?.();
        } catch (_error) {
            // İzin verilmezse indirme yine yapılır.
        }
        await run(target, isCollection(target)
            ? { type: 'book-download-collection', collection: target, sizes: SIZES[target] }
            : { type: 'book-download', slug: target });
    }

    // Kullanıcının istediği indirme. İnternet yoksa ya da başka bir indirme sürüyorsa sıraya yazılır.
    async function start(target, title) {
        if (!isSupported() || target === started) return;
        const busy = Boolean(active || started);
        if (busy || navigator.onLine === false) {
            enqueue(target, title);
            toast(busy ? `${title} sıraya alındı.` : `${title}, internet gelince inecek.`);
            return;
        }
        started = target;
        enqueue(target, title);
        try {
            await download(target);
            started = null;
            cancel(target);
            resume();
        } catch (error) {
            console.warn('İndirme tamamlanamadı:', error);
            started = null;
            if (navigator.onLine === false) {
                changed();
                toast(`Bağlantı kesildi. ${title}, internet gelince inecek.`);
            } else {
                cancel(target);
                toast(`${title} indirilemedi. Tekrar deneyin.`, 'error');
            }
            // Koleksiyon yarıda kaldıysa inen kitaplar görünsün; sırada bekleyen başka kitap varsa o denensin.
            refresh().then(resume).catch(() => {});
        }
    }

    // Sırada bekleyenleri indirir. Olmazsa kayıt durur; sonraki bağlantıda ya da açılışta yeniden denenir.
    async function resume() {
        if (resuming || active || started || navigator.onLine === false || !readQueue().length) return;
        resuming = true;
        const tried = new Set();
        const next = () => readQueue().find(item => !tried.has(item.target));
        try {
            await refresh();
            for (let item = next(); item && !active && !started; item = next()) {
                tried.add(item.target);
                if (!has(item.target)) {
                    await download(item.target);
                }
                cancel(item.target);
            }
        } catch (error) {
            console.warn('Bekleyen indirme tamamlanamadı:', error);
        } finally {
            resuming = false;
        }
    }

    async function remove(target, title) {
        if (!isSupported() || active) return;
        try {
            await run(target, isCollection(target)
                ? { type: 'book-remove-collection', collection: target }
                : { type: 'book-remove', slug: target }, true);
            toast(`${title} telefondan kaldırıldı.`);
        } catch (error) {
            console.warn('İndirme kaldırılamadı:', error);
            toast(`${title} kaldırılamadı.`, 'error');
            refresh().catch(() => {});
        }
        resume();
    }

    window.RoTaKipBookDownloads = {
        CHANGE_EVENT, isSupported, refresh, has, covers, collectionOf, size, withSize, start, remove, isQueued, cancel,
        data: () => known,
        active: () => active
    };

    if (isSupported()) {
        window.addEventListener('online', () => window.setTimeout(resume, 1000));
        // Açılışta önce sayfanın kendi istekleri bitsin.
        window.setTimeout(resume, RESUME_DELAY_MS);
    }
})();
