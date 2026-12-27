// Bölümün başındaki ince "Dinle | İzle" satırı (Sözler, Mektubat, Lem'alar, Şualar).
// Dinle, Tefekkür › Dinle › Risale-i Nur'un oynatıcısını kullanır (tefekkur-seri.js `listen`): kitaptan çıkılmaz, kayıt
// köşedeki küçük oynatıcıda çalar. İzle, Nur Penceresi'nde bölümün ders videolarını açar ve kaldığınız videoyu başlatır.
// Bağlantılar GET /api/books/<slug>/media adresinden gelir. Metinle birlikte çizilsinler diye son yanıt cihazda tutulur;
// ilk açılışta en çok WAIT_MS beklenir, daha geç gelenler okunan yer kaymadan açık sayfalara eklenir.
(function () {
    'use strict';

    const BOOKS = new Set(['sozler', 'mektubat', 'lemalar', 'sualar']);
    const STORAGE_KEY = 'rotakip:books:media';
    const STATE_EVENT = 'rotakip:seri-state';
    const LIBRARY_PATH = '/kitaplik';
    const WAIT_MS = 800;
    const LISTEN_ERROR = 'Kayıt açılamadı. İnternet bağlantınızı kontrol edin.';

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    // Bir saate kadar dakika; daha uzunsa saat göz korkutmasın diye parça sayısı.
    function lengthLabel({ seconds, ids }) {
        const minutes = Math.max(1, Math.round(seconds / 60));
        return minutes >= 60 && ids.length > 1 ? `${ids.length} parça` : `${minutes} dk`;
    }

    // Başlık ve hemen altındaki alt başlıklar ("Onuncu Söz / HAŞİR BAHSİ"); bağlantı satırı sonuncusunun altına girer.
    function headingEnd(blocks, block) {
        let last = block;
        while (blocks[last + 1]?.t === 'h') last += 1;
        return last;
    }

    function readStored() {
        try {
            const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
            return value && typeof value === 'object' ? value : {};
        } catch (_error) {
            return {};
        }
    }

    function create(library) {
        const loaded = new Map(Object.entries(readStored()).filter(([slug, media]) => BOOKS.has(slug) && Array.isArray(media?.units)));
        const requests = new Map();
        // Çizilmiş sayfaların metni: geç gelen bağlantılar da yerini bulur.
        const sections = new WeakMap();
        // Çalan kayıt: { series, videoId, playing, loading }.
        let sound = null;
        // Hazırlanan düğme: { kind, title }.
        let preparing = null;

        async function request(slug) {
            const late = !loaded.has(slug);
            const response = await fetch(`/api/books/${slug}/media`, { headers: { Accept: 'application/json' } });
            const data = await response.json();
            if (!response.ok || !Array.isArray(data.media?.units)) throw new Error('Bağlantılar alınamadı');
            loaded.set(slug, data.media);
            try {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(loaded)));
            } catch (_error) {
                // Depolama kapalıysa her oturumda yeniden alınır.
            }
            if (late && library.reader.slug === slug) renderLate(slug);
        }

        // Kitap açılırken çağrılır. Eldeki yanıt varsa beklenmez, arkada tazelenir.
        function load(slug) {
            if (!BOOKS.has(slug)) return Promise.resolve();
            if (!requests.has(slug)) {
                requests.set(slug, request(slug).catch(error => {
                    requests.delete(slug);
                    console.warn('Dinleme ve izleme bağlantıları alınamadı:', error);
                }));
            }
            if (loaded.has(slug)) return Promise.resolve();
            return Promise.race([requests.get(slug), new Promise(resolve => window.setTimeout(resolve, WAIT_MS))]);
        }

        function button(kind, icon, label, detail) {
            const node = el('button', `book-media-${kind}`);
            node.type = 'button';
            node.dataset.bookMedia = kind;
            const mark = el('i', icon);
            mark.setAttribute('aria-hidden', 'true');
            const text = el('span', 'book-media-label', label);
            node.append(mark, text, el('span', 'book-media-detail', detail));
            return node;
        }

        function group(unit) {
            const root = el('div', 'book-media');
            root.dataset.bookMediaUnit = unit.title;
            root.setAttribute('role', 'group');
            root.setAttribute('aria-label', `${unit.title}: dinle ve izle`);
            if (unit.audio) root.append(button('listen', 'fa-solid fa-headphones', 'Dinle', lengthLabel(unit.audio)));
            if (unit.video) root.append(button('watch', 'fa-solid fa-circle-play', 'İzle', `${unit.video.count} ders`));
            return root;
        }

        function renderLate(slug) {
            const pages = library.readerBody.querySelectorAll('#libraryPages > .library-page');
            const anchor = pages.length ? library.readingAnchor() : null;
            const before = anchor?.getBoundingClientRect().top;
            pages.forEach(page => {
                if (sections.has(page) && !page.querySelector('.book-media')) render(page, sections.get(page), slug);
            });
            if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - before);
        }

        // Çizilmiş sayfaya bağlantıları ekler.
        function render(page, section, slug) {
            if (BOOKS.has(slug)) sections.set(page, section);
            const units = loaded.get(slug)?.units;
            if (!units) return;
            const blockAt = index => page.querySelector(`:scope > [data-block="${index}"]`);
            for (const unit of units) {
                if (unit.page !== section.index) continue;
                const heading = unit.block === null ? null : blockAt(headingEnd(section.blocks || [], unit.block));
                const start = group(unit);
                if (heading) heading.after(start);
                else page.insertBefore(start, blockAt(0));
            }
            paint(page);
        }

        function unitOf(node) {
            const media = loaded.get(library.reader.slug);
            const title = node.closest('[data-book-media-unit]')?.dataset.bookMediaUnit;
            return { media, unit: media?.units.find(item => item.title === title) };
        }

        function isPreparing(kind, unit) {
            return Boolean(unit) && preparing?.kind === kind && preparing.title === unit.title;
        }

        // Dinle düğmeleri çalan kayda göre "Duraklat / Devam et" olur; hazırlanan düğmenin simgesi döner.
        function paint(root = library.readerBody) {
            root.querySelectorAll('[data-book-media="watch"]').forEach(node => {
                node.querySelector('i').className = `fa-solid ${isPreparing('watch', unitOf(node).unit) ? 'fa-spinner fa-spin' : 'fa-circle-play'}`;
            });
            root.querySelectorAll('[data-book-media="listen"]').forEach(node => {
                const { media, unit } = unitOf(node);
                const current = Boolean(sound?.videoId) && sound.series === media?.series && Boolean(unit?.audio?.ids.includes(sound.videoId));
                const busy = isPreparing('listen', unit) || (current && sound.loading);
                const label = node.querySelector('.book-media-label');
                label.textContent = !current ? 'Dinle' : sound.playing ? 'Duraklat' : sound.loading ? 'Dinle' : 'Devam et';
                node.querySelector('i').className = `fa-solid ${busy ? 'fa-spinner fa-spin' : current && sound.playing ? 'fa-pause' : 'fa-headphones'}`;
                node.classList.toggle('is-current', current);
            });
        }

        async function listen({ media, unit }) {
            if (preparing) return;
            preparing = { kind: 'listen', title: unit.title };
            paint();
            try {
                await window.prepareRoTaKipTab('tefekkur');
                await window.RoTaKipTefekkur.seri.listen(media.series, unit.audio.ids);
            } catch (error) {
                console.warn('Sesli okuma başlatılamadı:', error);
                library.showToast(LISTEN_ERROR);
            } finally {
                preparing = null;
                paint();
            }
        }

        async function watch({ unit }) {
            if (preparing) return;
            const { slug } = library.reader;
            preparing = { kind: 'watch', title: unit.title };
            paint();
            try {
                await window.prepareRoTaKipTab('tefekkur');
                await window.RoTaKipTefekkur.nurListe.prepareSection(unit.video.key);
            } catch (error) {
                // Sayfa yine açılır; listenin kendi "Tekrar dene" düğmesi vardır.
                console.warn('Ders videoları hazırlanamadı:', error);
            } finally {
                preparing = null;
                paint();
            }
            // Beklerken kitaptan çıkıldıysa araya girilmez.
            if (window.location.pathname.replace(/\/$/, '') !== LIBRARY_PATH || library.currentView() !== 'book-reader' || library.reader.slug !== slug) return;
            const params = new URLSearchParams({ bolum: 'nur-penceresi', mod: unit.video.key });
            // İşaret, Tefekkür'ün sol üstteki okunu kitaba döndürür (tefekkur-tab.js `ns.back`).
            window.navigateRoTaKip(`/tefekkur?${params}`, { historyState: { rotakipTefekkur: true } });
        }

        function handleClick(target) {
            const node = target.closest('[data-book-media]');
            if (!node) return false;
            const found = unitOf(node);
            if (!found.unit) return true;
            if (node.dataset.bookMedia === 'listen') listen(found);
            else watch(found);
            return true;
        }

        window.addEventListener(STATE_EVENT, event => {
            sound = event.detail;
            paint();
        });

        return { handleClick, load, render, supports: slug => BOOKS.has(slug) };
    }

    window.RoTaKipBookMedia = { create, headingEnd, lengthLabel };
})();
