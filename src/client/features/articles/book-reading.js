// Kitap türlerinin farklı konumlarını ortak okuyucu araçlarına uyarlar.
(function () {
    'use strict';

    const MARKS = 'rotakip:books:marks';
    const TIME = 'rotakip:books:time';
    const LIMIT = 512 * 1024;

    function read(key) {
        try {
            return JSON.parse(window.localStorage.getItem(key) || 'null');
        } catch (_error) {
            return null;
        }
    }

    function position(reader, node) {
        const { book } = reader;
        const toc = book.toc || [];
        if (book.kind === 'kuran') {
            const verse = node?.closest('[data-ayah]')?.dataset;
            const sure = Number(verse?.sure) || reader.sure;
            const ayet = Number(verse?.ayah) || reader.currentAyah;
            const chapter = toc.find(item => item.index === sure);
            const page = Number(verse?.versePage) || reader.currentPage || chapter?.page;
            const label = `${chapter?.title || sure} Suresi · ${ayet}. ayet`;
            return { sure, ayet, page, label };
        }
        const page = Number(node?.closest('[data-page]')?.dataset.page) || reader.currentPage;
        const block = node?.closest('[data-block]')?.dataset.block;
        const step = block === undefined ? reader.step : Number(block) + 1;
        const path = [];
        for (const item of toc) {
            if (item.page > page || (item.page === page && (item.block || 0) >= (step || 1))) continue;
            const depth = Math.min(Math.max(0, (item.level || 1) - 1), path.length);
            path.splice(depth, path.length, item.title);
        }
        const label = path.join(' · ') || (book.unit === 'bab' ? `${page}. Bâb` : book.author || 'Metin');
        return { page, step, label };
    }

    function pageName(book, page) {
        if (book.unit === 'vakit') return `${page}. vakit`;
        if (book.unit === 'bab') return `Böl. ${page}`;
        return `s. ${page}`;
    }

    function readMarks() {
        const list = read(MARKS);
        return Array.isArray(list) ? list.filter(item => item?.id && item.position && typeof item.text === 'string') : [];
    }

    function marks(book, toast) {
        function write(items) {
            try {
                const json = JSON.stringify(items);
                if (new TextEncoder().encode(json).length > LIMIT) {
                    toast('Kayıt alanı dolu. Önce eski bir işareti veya notu silin.');
                    return false;
                }
                window.localStorage.setItem(MARKS, json);
                return true;
            } catch (_error) {
                toast('Kayıt saklanamadı. Cihazın depolama alanını kontrol edin.');
                return false;
            }
        }
        function allowed() {
            return window.RoTaKipAuthGate?.requireAccount('Kitaba işaret veya not eklemek') !== false;
        }
        return {
            items: () => readMarks().filter(item => item.slug === book().slug),
            // Toplama tüm kitaplardaki parçaları bir arada gösterir.
            all: readMarks,
            save(item) {
                if (!allowed()) return null;
                const slug = item.slug || book().slug;
                const id = item.id || window.crypto.randomUUID?.() || Array.from(window.crypto.getRandomValues(new Uint32Array(4))).join('-');
                const record = { ...item, id, slug, at: Date.now() };
                const rest = readMarks().filter(entry => entry.id !== id || entry.slug !== slug);
                return write([record, ...rest]) ? record : null;
            },
            remove(id, slug = book().slug) {
                if (!allowed()) return false;
                return write(readMarks().filter(item => item.slug !== slug || item.id !== id));
            }
        };
    }

    // Tarih cihazın yerel gününe bağlıdır. Gece yarısından önceki süre yeni güne eklenmez.
    function dayStart(now) {
        return new Date(now).setHours(0, 0, 0, 0);
    }

    function clock(display) {
        let timer = null;
        let since = null;
        let fallback;
        function tick() {
            const now = Date.now();
            const day = dayStart(now);
            const saved = fallback || read(TIME);
            let ms = saved?.day === day && Number.isFinite(saved.ms) ? saved.ms : 0;
            if (since !== null && now > since) {
                ms += now - Math.max(day, since);
                const value = { day, ms, at: now };
                try {
                    window.localStorage.setItem(TIME, JSON.stringify(value));
                    fallback = null;
                } catch (_error) {
                    fallback = value;
                }
            }
            since = now;
            display(Math.floor(ms / 60000));
        }

        function pause() {
            if (timer === null) return;
            window.clearInterval(timer);
            timer = null;
            tick();
            since = null;
        }

        function resume() {
            if (document.hidden || !document.hasFocus()) return pause();
            if (timer !== null) return;
            tick();
            timer = window.setInterval(tick, 10000);
        }

        return {
            start() {
                const saved = fallback || read(TIME);
                display(saved?.day === dayStart(Date.now()) && Number.isFinite(saved.ms) ? Math.floor(saved.ms / 60000) : 0);
                document.addEventListener('visibilitychange', resume);
                window.addEventListener('focus', resume);
                window.addEventListener('blur', pause);
                window.addEventListener('pagehide', pause);
                window.addEventListener('pageshow', resume);
                resume();
            },
            stop() {
                document.removeEventListener('visibilitychange', resume);
                window.removeEventListener('focus', resume);
                window.removeEventListener('blur', pause);
                window.removeEventListener('pagehide', pause);
                window.removeEventListener('pageshow', resume);
                pause();
            }
        };
    }

    // Türkçe noktalama ve kısaltmaların sınırlarını tarayıcının dil kurallarıyla bul.
    // Yalnız doğrudan metin düğümlerini işle. Satır içi Arapça ve ayet numaraları kendi etiketlerinde kalır.
    // Renk sayısı book-tools.css içindeki .book-sentence-N kurallarıyla aynı olmalı.
    const SENTENCE_COLORS = 12;
    const sentences = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('tr', { granularity: 'sentence' }) : null;
    // Cümle bitiren noktalama (ardından kapanış tırnağı/parantezi olabilir).
    const SENTENCE_END = /[.!?…؟]["'”’»)\]]*\s*$/u;
    function prepareColors(root) {
        let index = 0;
        for (const p of root.querySelectorAll('.library-h, .library-p, .library-ayah-meal')) {
            if (p.dataset.segmented) continue;
            p.dataset.segmented = '1';
            const heading = p.matches('.library-h');
            let headingIndex;
            // Henüz bitmemiş cümlenin rengi. Hâşiye düğmesi cümlenin ortasındaysa metin ikiye bölünür
            // ama cümle aynı kalır. Hâşiye ve devamı o cümlenin rengini alır.
            let open = null;
            for (const node of [...p.childNodes]) {
                if (node.matches?.('.book-footnote')) {
                    const colorIndex = heading ? (headingIndex ??= index++) : (open ?? index++);
                    const span = document.createElement('span');
                    span.className = 'book-sentence-' + colorIndex % SENTENCE_COLORS;
                    node.replaceWith(span);
                    span.appendChild(node);
                    continue;
                }
                if (node.nodeType !== Node.TEXT_NODE) {
                    // Gizli özgün Hâşiye metni cümleyi bölmez, diğer satır içi öğeler böler.
                    if (!node.matches?.('.book-footnote-original')) open = null;
                    continue;
                }
                if (!node.data.trim()) continue;
                const parts = heading ? [{ segment: node.data }] :
                    sentences?.segment(node.data) || node.data.split(/(?<=[.!?])(?=\s)/u).map(segment => ({ segment }));
                const fragment = document.createDocumentFragment();
                let first = true;
                for (const { segment } of parts) {
                    const span = document.createElement('span');
                    const colorIndex = heading ? (headingIndex ??= index++) : (first && open !== null ? open : index++);
                    first = false;
                    open = SENTENCE_END.test(segment) ? null : colorIndex;
                    span.className = 'book-sentence-' + colorIndex % SENTENCE_COLORS;
                    span.textContent = segment;
                    fragment.appendChild(span);
                }
                node.replaceWith(fragment);
            }
        }
    }

    function fold(text) {
        return text.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');
    }

    function matches(section, query, view, translation) {
        const found = [];
        const needle = fold(query);
        const test = (text, location) => {
            if (!text) return;
            const normalized = fold(text);
            const at = normalized.indexOf(needle);
            if (!needle || at < 0) return;
            // Harekeler kaldırılınca eşleşme konumu artık özgün metnin ofseti değildir.
            let start = Math.max(0, at - 38);
            let end = at + needle.length + 64;
            if (normalized.length !== text.length) {
                // Bir karakter katlanınca sıfır ya da birden fazla karaktere dönüşebilir: sınır tam
                // denk gelmese de ilk aşıldığı yer alınır.
                const from = start;
                let length = 0;
                let offset = 0;
                let found = false;
                for (const char of text) {
                    if (!found && length >= from) {
                        start = offset;
                        found = true;
                    }
                    if (length >= end) break;
                    length += fold(char).length;
                    offset += char.length;
                }
                if (!found) start = offset;
                end = offset;
            }
            const excerpt = (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
            found.push({ text: excerpt, position: location });
        };
        for (const ayah of section.ayat || []) {
            const here = { sure: section.index, ayet: ayah.n, page: ayah.page };
            if (view !== 'meal') test(ayah.ar, here);
            if (view !== 'arapca') test((ayah.translations?.[translation] || ayah).meal, here);
        }
        (section.blocks || []).forEach((block, index) => {
            const here = { page: section.index, step: index + 1 };
            let main = block.text;
            const notes = section.risaleLayout?.[index]?.notes;
            if (notes?.length) {
                let cursor = 0;
                main = '';
                for (const note of notes) {
                    main += block.text.slice(cursor, note.start);
                    cursor = note.end;
                    if (note.text) test(note.text, { ...here, footnote: note.label });
                }
                main = (main + block.text.slice(cursor)).replace(/\s+/g, ' ');
            }
            for (const text of [main, block.arabic, block.transliteration, block.translation]) test(text, here);
        });
        return found;
    }

    window.RoTaKipBookReading = { MARKS, position, pageName, marks, clock, prepareColors, matches };
})();
