// ==================== Videolar: arama ====================
// Hesabım ile kanal seçimi arasında telefonda büyüteç düğmesi (tam ekran panel), geniş ekranda (>768px) sabit
// duran arama alanı vardır; alana odaklanınca öneri listesi tam altında açılır. Kutu boşken arama geçmişi, yazarken önce eşleşen geçmiş, ardından
// sunucunun önerileri (/api/videos/search/suggest) listelenir; yazılmış kısım düz, tamamlanan kısım kalındır.
// Geçmiş yalnız bu cihazda tutulur (en yeni üstte; ilk sonucun küçük resmiyle). Geniş ekranda satırın ×'i,
// dokunmatik ekranda uzun basış (onaylı) kaydı siler; ↖ metni kutuya alır.
// Sonuçlar /videolar?ara=<sorgu>[&tur=video|shorts][&tam=1] görünümündedir: sorgu çubuğu, Tümü/Videolar/Shorts
// çipleri, "Bunu mu demek istediniz", kanal kartı + o kanalın en yenileri, sonuç listesi (Tümü'nde üçüncü
// videodan sonra Shorts rafı) ve kaydırdıkça sonraki sayfalar.

(function () {
    const ns = window.RoTaKipVideos;
    const HISTORY_KEY = 'rotakip:videos:search-history';
    const HISTORY_LIMIT = 30;
    const PANEL_HISTORY_LIMIT = 15;
    const MATCHING_HISTORY_LIMIT = 4;
    const PANEL_ROW_LIMIT = 14;
    const QUERY_MAX_LENGTH = 100;
    const SUGGEST_DELAY_MS = 120;
    const SUGGEST_CACHE_LIMIT = 60;
    const LONG_PRESS_MS = 550;
    const LONG_PRESS_MOVE_PX = 10;
    const SHORTS_SHELF_SIZE = 4;
    // Sonuç sonundaki kanal Shorts rafı: kapalıyken görünen kutu sayısı (geniş ekran / telefon).
    const END_SHORTS_WIDE = 5;
    const END_SHORTS_NARROW = 4;
    // Kanal Shorts rafı en çok bu kadar Shorts içerir; kanalın kalanları videoların arasına 4'erli raflar olarak serpiştirilir.
    const END_SHORTS_OPEN = 10;
    // Kanal kartı olan aramada her bu kadar videodan sonra bir Shorts rafı gelir.
    const SHORTS_SHELF_EVERY = 4;
    // Telefonda raf yatay kaydırılır: düğme yoktur ve videolar hemen altındadır.
    const NARROW_SCREEN = window.matchMedia('(max-width: 768px)');
    const SKELETON_ROWS = 5;
    const TYPES = [
        { key: 'tumu', label: 'Tümü' },
        { key: 'shorts', label: 'Shorts' },
        { key: 'izlenmeyen', label: 'İzlenmeyenler' },
        { key: 'izlenen', label: 'İzlenenler' },
        { key: 'video', label: 'Videolar' },
        { key: 'yeni', label: 'Son yüklenenler' }
    ];
    const TYPE_KEYS = new Set(TYPES.map(type => type.key));
    // Sunucu türleri: izlenen / izlenmeyen sunucuda bilinmez (yalnız bu cihazın geçmişinde); videolar istenir ve istemcide süzülür.
    const API_TYPES = { tumu: 'tumu', shorts: 'shorts', izlenmeyen: 'video', izlenen: 'video', video: 'video', yeni: 'yeni' };
    const WATCH_FILTERS = {
        izlenmeyen: video => !ns.store.isCompleted(video.id),
        izlenen: video => ns.store.isCompleted(video.id)
    };
    // Süzgeçli türlerde sayfa, en az bu kadar sonuç bulunana (ya da sonuçlar bitene) kadar arka arkaya istenir.
    const FILTER_PAGE_SIZE = 30;
    const FILTER_MIN_RESULTS = 8;
    const FILTER_MAX_REQUESTS = 6;
    const FILTER_FILL_MARGIN_PX = 800;
    const WIDE_QUERY = '(min-width: 769px)';

    function isWide() {
        return window.matchMedia(WIDE_QUERY).matches;
    }

    // ---------- Metin ----------

    function normalizeQuery(value) {
        return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, QUERY_MAX_LENGTH) : '';
    }

    // Sunucudaki text-search.js ile aynı katlama: Türkçe küçük harf, aksan/çengel yok, kesme işareti silinir,
    // harf/rakam dışı her şey tek boşluk olur. `map`: katlanmış her karakterin özgün metindeki aralığı.
    function foldChar(character) {
        if (/['’‘`´]/.test(character)) return '';
        const folded = character
            .toLocaleLowerCase('tr')
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .replace(/ı/g, 'i');
        return /^[\p{L}\p{N}]+$/u.test(folded) ? folded : ' ';
    }

    function foldWithMap(value) {
        const source = String(value || '');
        let folded = '';
        const map = [];
        let offset = 0;
        for (const character of source) {
            const end = offset + character.length;
            for (const piece of foldChar(character)) {
                if (piece === ' ' && (folded === '' || folded.endsWith(' '))) continue;
                folded += piece;
                map.push([offset, end]);
            }
            offset = end;
        }
        if (folded.endsWith(' ')) {
            folded = folded.slice(0, -1);
            map.pop();
        }
        return { folded, map };
    }

    const fold = value => foldWithMap(value).folded;
    const bold = part => (part ? `<b>${ns.escape(part)}</b>` : '');

    // YouTube'daki gibi yazılmış kısım düz, geri kalanı kalın; kutu boşken (geçmiş) tümü düz yazılır.
    function suggestionHtml(text, typed) {
        const needle = fold(typed);
        if (!needle) return ns.escape(text);
        const { folded, map } = foldWithMap(text);
        const at = folded.indexOf(needle);
        if (at === -1) return bold(text);
        const start = map[at][0];
        const end = map[at + needle.length - 1][1];
        return `${bold(text.slice(0, start))}${ns.escape(text.slice(start, end))}${bold(text.slice(end))}`;
    }

    // ---------- Adresler ----------

    ns.readSearchRoute = function readSearchRoute(params) {
        const query = normalizeQuery(params.get('ara'));
        if (!fold(query)) return null;
        const type = params.get('tur');
        return { view: 'search', query, type: TYPE_KEYS.has(type) ? type : 'tumu', exact: params.get('tam') === '1' };
    };

    ns.searchUrl = function searchUrl({ query, type = 'tumu', exact = false }) {
        const params = new URLSearchParams({ ara: query });
        if (type && type !== 'tumu') params.set('tur', type);
        if (exact) params.set('tam', '1');
        return `${ns.TAB_PATH}?${params.toString()}`;
    };

    // ---------- Arama geçmişi (bu cihazda) ----------

    function readHistory() {
        try {
            const raw = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]');
            if (!Array.isArray(raw)) return [];
            const seen = new Set();
            return raw
                .map(item => ({ q: normalizeQuery(item?.q), v: ns.isVideoId(item?.v) ? item.v : '', at: Number(item?.at) || 0 }))
                .filter(item => {
                    const key = fold(item.q);
                    if (!key || seen.has(key)) return false;
                    seen.add(key);
                    return true;
                })
                .slice(0, HISTORY_LIMIT);
        } catch (_error) {
            return [];
        }
    }

    const history = {
        items: readHistory(),

        save() {
            try {
                window.localStorage.setItem(HISTORY_KEY, JSON.stringify(this.items));
            } catch (_error) {
                // Gizli mod / kota dolu: geçmiş yalnız bu oturumda kalır.
            }
        },

        find(query) {
            const key = fold(query);
            return this.items.find(item => fold(item.q) === key) || null;
        },

        add(query) {
            const key = fold(query);
            if (!key) return;
            const previous = this.find(query);
            this.items = [
                { q: query, v: previous?.v || '', at: Date.now() },
                ...this.items.filter(item => fold(item.q) !== key)
            ].slice(0, HISTORY_LIMIT);
            this.save();
        },

        setThumbnail(query, videoId) {
            const item = this.find(query);
            if (!item || !ns.isVideoId(videoId) || item.v === videoId) return;
            item.v = videoId;
            this.save();
        },

        remove(query) {
            const key = fold(query);
            this.items = this.items.filter(item => fold(item.q) !== key);
            this.save();
        }
    };

    // ---------- Arama paneli ----------

    function rowHtml(row, index, typed) {
        if (row.kind === 'removed') {
            return '<li class="videos-search-item is-removed" role="presentation">Öneri kaldırıldı</li>';
        }
        const isHistory = row.kind === 'history';
        const text = ns.escape(row.text);
        const thumb = isHistory && row.thumb
            ? `<img class="videos-search-item-thumb ${ns.fadeClass(ns.thumbnailUrl(row.thumb, 'mqdefault'))}" src="${ns.escape(ns.thumbnailUrl(row.thumb, 'mqdefault'))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
            : '';
        const remove = isHistory
            ? `<button type="button" class="videos-search-item-remove" data-search-remove tabindex="-1" aria-label="${text} aramasını geçmişten kaldır"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`
            : '';
        return `<li id="videosSearchOption${index}" class="videos-search-item${isHistory ? ' is-history' : ''}" role="option" aria-selected="false" data-search-index="${index}">
            <button type="button" class="videos-search-item-main" data-search-pick tabindex="-1">
                <i class="fa-solid ${isHistory ? 'fa-clock-rotate-left' : 'fa-magnifying-glass'} videos-search-item-icon" aria-hidden="true"></i>
                <span class="videos-search-item-text">${suggestionHtml(row.text, typed)}</span>
            </button>
            ${thumb}${remove}
            <button type="button" class="videos-search-item-fill" data-search-fill tabindex="-1" aria-label="Arama kutusuna al: ${text}"><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>
        </li>`;
    }

    const panel = {
        element: null,
        box: null,
        input: null,
        panelInput: null,
        panelClear: null,
        inline: null,
        list: null,
        clearButton: null,
        isOpen: false,
        wide: false,
        typed: '',
        rows: [],
        activeIndex: -1,
        suggestions: [],
        timer: null,
        controller: null,
        cache: new Map(),
        longPress: null,
        suppressClick: false,
        returnFocus: null,

        // Panel gövdeye eklenir: alt menünün (z-index 9000) ve kabuğun üstünde kalsın.
        build() {
            const element = document.createElement('div');
            element.className = 'videos-search-panel';
            element.hidden = true;
            element.innerHTML = `<div class="videos-search-backdrop" data-search-close></div>
                <div class="videos-search-box" role="dialog" aria-modal="true" aria-label="Video veya kanal ara">
                    <form class="videos-search-bar" role="search" novalidate>
                        <button type="button" class="videos-search-back" data-search-close aria-label="Aramayı kapat"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button>
                        <div class="videos-search-field">
                            <i class="fa-solid fa-magnifying-glass videos-search-field-icon" aria-hidden="true"></i>
                            <input type="search" name="q" placeholder="Video veya kanal ara" maxlength="${QUERY_MAX_LENGTH}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" role="combobox" aria-expanded="true" aria-controls="videosSearchList" aria-autocomplete="list" aria-label="Video veya kanal ara">
                            <button type="button" class="videos-search-clear" data-search-clear aria-label="Aramayı temizle" hidden><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                        </div>
                        <button type="submit" class="videos-search-submit" aria-label="Ara"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button>
                    </form>
                    <ul id="videosSearchList" class="videos-search-list" role="listbox" aria-label="Arama önerileri"></ul>
                </div>`;
            this.element = element;
            this.box = element.querySelector('.videos-search-box');
            this.panelInput = element.querySelector('input');
            this.panelClear = element.querySelector('[data-search-clear]');
            this.input = this.panelInput;
            this.clearButton = this.panelClear;
            this.list = element.querySelector('.videos-search-list');

            this.bindField(element.querySelector('form'), this.panelInput);
            element.addEventListener('keydown', event => {
                if (event.key !== 'Escape') return;
                event.preventDefault();
                this.hide();
            });
            element.addEventListener('click', event => this.onClick(event));
            this.list.addEventListener('pointerdown', event => this.onPointerDown(event));
            this.list.addEventListener('pointermove', event => this.onPointerMove(event), { passive: true });
            ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => {
                this.list.addEventListener(type, () => this.cancelLongPress());
            });
            this.list.addEventListener('scroll', () => this.cancelLongPress(), { passive: true });
            // Dokunmatik uzun basış (Android) bağlam menüsü açmasın; silme onayı açılır.
            this.list.addEventListener('contextmenu', event => {
                if (event.target.closest('.videos-search-item.is-history')) event.preventDefault();
            });
            document.body.appendChild(element);
        },

        // Yazı alanının ortak davranışı (telefondaki panel alanı ve geniş ekrandaki sabit alan).
        bindField(form, input) {
            form.addEventListener('submit', event => {
                event.preventDefault();
                this.submit(input.value);
            });
            input.addEventListener('input', () => {
                if (!this.isOpen) {
                    this.show(input.value);
                    return;
                }
                this.typed = input.value;
                this.activeIndex = -1;
                this.syncClear();
                this.render();
                this.scheduleSuggest();
            });
            input.addEventListener('keydown', event => this.onKeydown(event));
        },

        // Geniş ekranda sekme çubuğundaki sabit arama alanı: odaklanınca liste altında açılır.
        attachInline(form) {
            if (!this.element) this.build();
            const input = form.querySelector('input');
            const clear = form.querySelector('[data-search-clear]');
            this.inline = { form, input, clear };
            this.bindField(form, input);
            const open = () => {
                if (isWide() && !this.isOpen) this.show(input.value);
            };
            input.addEventListener('focus', open);
            input.addEventListener('click', open);
            clear.addEventListener('click', () => this.clear());
            window.matchMedia(WIDE_QUERY).addEventListener('change', () => this.hide({ restoreFocus: false }));
            document.addEventListener('pointerdown', event => {
                if (!this.isOpen || !this.wide || event.target.closest?.('.videos-search-box, .videos-search-inline')) return;
                this.hide({ restoreFocus: false, blur: false });
            });
            const reposition = () => {
                if (!this.isOpen || !this.wide) return;
                const rect = form.getBoundingClientRect();
                // Alan kaydırılarak (ya da üst çubuk gizlenerek) görünümden çıkarsa liste kapanır.
                if (rect.bottom <= 0 || rect.top >= window.innerHeight) this.hide({ restoreFocus: false, blur: false });
                else this.place();
            };
            window.addEventListener('resize', reposition, { passive: true });
            window.addEventListener('scroll', reposition, { passive: true });
        },

        // Liste, sabit alanın hemen altında ve onunla aynı genişlikte durur.
        place() {
            const rect = this.inline.form.getBoundingClientRect();
            // Görünen alan formun sol boşluğunun sağında başlar (odaklanınca boşluk kapanır).
            const left = this.inline.form.querySelector('.videos-search-field').getBoundingClientRect().left;
            const top = rect.bottom + 4;
            this.box.style.left = `${Math.round(left)}px`;
            this.box.style.top = `${Math.round(top)}px`;
            this.box.style.width = `${Math.round(rect.right - left)}px`;
            this.box.style.maxHeight = `${Math.max(160, Math.floor(window.innerHeight - top - 16))}px`;
        },

        // Alan odaklanınca genişler (CSS geçişi); liste, geçiş boyunca alanın ölçüsünü izler.
        trackPlacement() {
            const until = performance.now() + 200;
            const step = () => {
                if (!this.isOpen || !this.wide) return;
                this.place();
                if (performance.now() < until) window.requestAnimationFrame(step);
            };
            step();
        },

        clear() {
            this.input.value = '';
            this.typed = '';
            this.activeIndex = -1;
            this.syncClear();
            if (this.isOpen) {
                this.render();
                this.scheduleSuggest();
            }
            this.input.focus({ preventScroll: true });
        },

        // Sonuç sayfasında sabit alan aranan sorguyu gösterir.
        setInlineValue(value) {
            if (!this.inline) return;
            this.inline.input.value = value;
            this.inline.clear.hidden = !value;
        },

        show(initial) {
            if (!this.element) this.build();
            const wide = isWide() && Boolean(this.inline);
            this.wide = wide;
            this.input = wide ? this.inline.input : this.panelInput;
            this.clearButton = wide ? this.inline.clear : this.panelClear;
            ns.feed.closeChannelMenu?.();
            if (!this.isOpen) this.returnFocus = wide ? null : document.activeElement;
            const value = initial === undefined ? this.input.value : initial;
            this.isOpen = true;
            this.cache.clear();
            this.suggestions = [];
            this.element.hidden = false;
            this.element.classList.toggle('is-wide', wide);
            if (wide) this.trackPlacement();
            else document.documentElement.classList.add('videos-search-locked');
            this.input.value = value;
            this.typed = value;
            this.activeIndex = -1;
            this.syncClear();
            this.render();
            this.scheduleSuggest();
            if (document.activeElement !== this.input) this.input.focus({ preventScroll: true });
            this.input.setSelectionRange(value.length, value.length);
        },

        hide({ restoreFocus = true, blur = true } = {}) {
            if (!this.isOpen) return;
            this.isOpen = false;
            window.clearTimeout(this.timer);
            this.controller?.abort();
            this.cancelLongPress();
            this.element.hidden = true;
            document.documentElement.classList.remove('videos-search-locked');
            if (blur) this.input.blur();
            if (restoreFocus && this.returnFocus?.isConnected) this.returnFocus.focus({ preventScroll: true });
            this.returnFocus = null;
        },

        syncClear() {
            this.clearButton.hidden = !this.input.value;
        },

        // Kutu boşken son aramalar; yazarken eşleşen birkaç geçmiş kaydı, sonra sunucu önerileri.
        render() {
            const typed = this.typed;
            const key = fold(typed);
            const rows = [];
            const seen = new Set();
            const push = row => {
                const rowKey = fold(row.text);
                if (!rowKey || seen.has(rowKey)) return;
                seen.add(rowKey);
                rows.push(row);
            };
            if (!key) {
                history.items.slice(0, PANEL_HISTORY_LIMIT).forEach(item => push({ kind: 'history', text: item.q, thumb: item.v }));
            } else {
                history.items
                    .filter(item => fold(item.q).includes(key))
                    .slice(0, MATCHING_HISTORY_LIMIT)
                    .forEach(item => push({ kind: 'history', text: item.q, thumb: item.v }));
                // Yeni öneriler gelene kadar, yazılanla hâlâ uyuşan eski öneriler kalır (liste yanıp sönmesin).
                this.suggestions
                    .filter(suggestion => fold(suggestion.text).includes(key))
                    .forEach(suggestion => push({ kind: 'suggestion', text: suggestion.text }));
            }
            this.rows = rows.slice(0, PANEL_ROW_LIMIT);
            this.paint();
        },

        paint() {
            const typed = this.typed;
            if (!this.rows.length) {
                this.list.innerHTML = '';
            } else {
                this.list.innerHTML = this.rows.map((row, index) => rowHtml(row, index, typed)).join('');
            }
            this.setActive(this.activeIndex);
        },

        setActive(index) {
            this.activeIndex = this.rows[index] && this.rows[index].kind !== 'removed' ? index : -1;
            this.list.querySelectorAll('.videos-search-item[data-search-index]').forEach(item => {
                const active = Number(item.dataset.searchIndex) === this.activeIndex;
                item.classList.toggle('is-active', active);
                item.setAttribute('aria-selected', active ? 'true' : 'false');
                if (active) item.scrollIntoView({ block: 'nearest' });
            });
            if (this.activeIndex >= 0) this.input.setAttribute('aria-activedescendant', `videosSearchOption${this.activeIndex}`);
            else this.input.removeAttribute('aria-activedescendant');
        },

        // ↑ / ↓ satırlar arasında gezer ve satırın metnini kutuya yazar (YouTube'daki gibi); en başa dönünce yazılan metin geri gelir.
        move(step) {
            const indexes = this.rows.map((row, index) => (row.kind === 'removed' ? -1 : index)).filter(index => index >= 0);
            if (!indexes.length) return;
            const position = indexes.indexOf(this.activeIndex);
            const next = position === -1 ? (step > 0 ? 0 : indexes.length - 1) : position + step;
            if (next < 0 || next >= indexes.length) {
                this.setActive(-1);
                this.input.value = this.typed;
            } else {
                this.setActive(indexes[next]);
                this.input.value = this.rows[this.activeIndex].text;
            }
            this.syncClear();
        },

        onKeydown(event) {
            if (event.key === 'Escape' && this.wide && this.isOpen) {
                event.preventDefault();
                this.input.value = this.typed;
                this.hide({ restoreFocus: false, blur: false });
                return;
            }
            if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && this.wide && !this.isOpen) {
                event.preventDefault();
                this.show(this.input.value);
                return;
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                this.move(event.key === 'ArrowDown' ? 1 : -1);
                return;
            }
            // Shift+Delete: seçili geçmiş kaydını siler.
            if (event.key === 'Delete' && event.shiftKey && this.rows[this.activeIndex]?.kind === 'history') {
                event.preventDefault();
                this.removeInline(this.activeIndex);
            }
        },

        onClick(event) {
            if (event.target.closest('[data-search-close]')) {
                this.hide();
                return;
            }
            if (event.target.closest('[data-search-clear]')) {
                this.clear();
                return;
            }
            const item = event.target.closest('.videos-search-item[data-search-index]');
            if (!item) return;
            if (this.suppressClick) {
                this.suppressClick = false;
                return;
            }
            const index = Number(item.dataset.searchIndex);
            const row = this.rows[index];
            if (!row) return;
            if (event.target.closest('[data-search-remove]')) {
                this.removeInline(index);
                return;
            }
            if (event.target.closest('[data-search-fill]')) {
                this.fill(row.text);
                return;
            }
            this.submit(row.text);
        },

        // ↖: metin kutuya alınır (sonuna boşluk eklenir ki devamı yazılabilsin) ve yeni öneriler gelir.
        fill(text) {
            const value = `${text} `;
            this.input.value = value;
            this.typed = value;
            this.activeIndex = -1;
            this.syncClear();
            this.render();
            this.scheduleSuggest();
            this.input.focus({ preventScroll: true });
            this.input.setSelectionRange(value.length, value.length);
        },

        // Fareyle (×) silinen kayıt, kutu değişene kadar yerinde "Öneri kaldırıldı" olarak kalır.
        removeInline(index) {
            const row = this.rows[index];
            if (row?.kind !== 'history') return;
            history.remove(row.text);
            this.rows[index] = { kind: 'removed', text: row.text };
            if (this.activeIndex === index) {
                this.activeIndex = -1;
                this.input.value = this.typed;
                this.syncClear();
            }
            this.paint();
            this.input.focus({ preventScroll: true });
        },

        // Dokunmatik ekranda geçmiş satırına uzun basınca YouTube'daki gibi onay kutusu açılır.
        confirmRemove(index) {
            const row = this.rows[index];
            if (row?.kind !== 'history') return;
            this.input.blur();
            ns.confirmDialog({
                title: row.text,
                text: 'Arama geçmişinden kaldırılsın mı?',
                okLabel: 'Kaldır',
                onConfirm: () => {
                    history.remove(row.text);
                    this.render();
                }
            });
        },

        onPointerDown(event) {
            this.suppressClick = false;
            const item = event.target.closest('.videos-search-item.is-history');
            if (!item || event.pointerType === 'mouse') return;
            this.cancelLongPress();
            const index = Number(item.dataset.searchIndex);
            this.longPress = {
                x: event.clientX,
                y: event.clientY,
                timer: window.setTimeout(() => {
                    this.longPress = null;
                    this.suppressClick = true;
                    navigator.vibrate?.(15);
                    this.confirmRemove(index);
                }, LONG_PRESS_MS)
            };
        },

        onPointerMove(event) {
            if (!this.longPress) return;
            if (Math.hypot(event.clientX - this.longPress.x, event.clientY - this.longPress.y) > LONG_PRESS_MOVE_PX) this.cancelLongPress();
        },

        cancelLongPress() {
            if (!this.longPress) return;
            window.clearTimeout(this.longPress.timer);
            this.longPress = null;
        },

        scheduleSuggest() {
            window.clearTimeout(this.timer);
            const query = normalizeQuery(this.typed);
            const key = fold(query);
            if (!key) {
                this.controller?.abort();
                return;
            }
            if (this.cache.has(key)) {
                this.applySuggestions(key, this.cache.get(key));
                return;
            }
            this.timer = window.setTimeout(() => this.fetchSuggestions(query, key), SUGGEST_DELAY_MS);
        },

        async fetchSuggestions(query, key) {
            this.controller?.abort();
            const controller = new AbortController();
            this.controller = controller;
            try {
                const suggestions = await ns.api.searchSuggest(query, { signal: controller.signal });
                if (this.cache.size >= SUGGEST_CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value);
                this.cache.set(key, suggestions);
                this.applySuggestions(key, suggestions);
            } catch (error) {
                if (error?.name !== 'AbortError') console.warn('Arama önerileri alınamadı:', error);
            }
        },

        applySuggestions(key, suggestions) {
            if (!this.isOpen || fold(this.typed) !== key) return;
            this.suggestions = suggestions;
            // Klavyeyle bir satır seçiliyken liste değişmez (seçim kaymasın).
            if (this.activeIndex === -1) this.render();
        },

        submit(raw) {
            const query = normalizeQuery(raw);
            if (!fold(query)) {
                this.input.focus({ preventScroll: true });
                return;
            }
            history.add(query);
            this.hide({ restoreFocus: false });
            this.setInlineValue(query);
            search.go({ query });
        }
    };

    // ---------- Sonuç parçaları ----------

    function channelAvatarHtml(channel, className = '') {
        if (ns.channels.has(channel.id)) return ns.avatarHtml(channel.id, channel.name, className);
        const logo = ns.safeLogoUrl(channel.logo);
        const initial = ns.escape((String(channel.name || '').replace(/^[^\p{L}\p{N}]+/u, '').charAt(0) || '?').toLocaleUpperCase('tr'));
        const image = logo ? `<img class="${ns.fadeClass(logo)}" src="${ns.escape(logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
        return `<span class="videos-avatar ${className}" aria-hidden="true">${image}<span class="videos-avatar-initial">${initial}</span></span>`;
    }

    // Sorgu sözcükleri alıntıda kalın yazılır (YouTube'daki gibi); sözcük başında geçenler eşleşir.
    function snippetHtml(snippet, query) {
        const { folded, map } = foldWithMap(snippet);
        const words = [...new Set(fold(query).split(' ').filter(Boolean))];
        const tokens = words.filter(word => word.length >= 3);
        const ranges = [];
        for (const token of tokens.length ? tokens : words) {
            let at = folded.indexOf(token);
            while (at !== -1) {
                if (at === 0 || folded[at - 1] === ' ') ranges.push([map[at][0], map[at + token.length - 1][1]]);
                at = folded.indexOf(token, at + 1);
            }
        }
        ranges.sort((left, right) => left[0] - right[0]);
        let html = '';
        let position = 0;
        for (const [start, end] of ranges) {
            if (end <= position) continue;
            const from = Math.max(start, position);
            html += `${ns.escape(snippet.slice(position, from))}${bold(snippet.slice(from, end))}`;
            position = end;
        }
        return html + ns.escape(snippet.slice(position));
    }

    const VIEWS_ICON = '<svg class="videos-search-views-icon" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" focusable="false"><path d="M7 4.5v15l12-7.5z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/></svg>';

    // Geniş ekranda solda büyük küçük resim, sağda başlık, "izlenme • tarih", kanal (logo + ad) ve açıklamadan alıntı;
    // telefonda tam genişlik küçük resim, altında kanal logosu, başlık ve "kanal ▷izlenme tarih" ile ⋯.
    function resultHtml(video, query = '') {
        const id = ns.escape(video.id);
        const href = ns.escape(ns.watchUrl(video.id));
        const title = ns.escape(video.title);
        const channelId = ns.escape(video.channelId);
        const channelName = ns.escape(video.channelName);
        const date = ns.formatRelativeDate(video.publishedAt);
        const snippet = video.snippet ? `<p class="videos-search-snippet">${snippetHtml(video.snippet, query)}</p>` : '';
        return `<article class="videos-search-result" data-video-id="${id}" data-channel-id="${channelId}">
            <a class="videos-search-thumb" href="${href}" data-open-video="${id}" aria-label="${title}">
                <img class="${ns.fadeClass(ns.thumbnailUrl(video.id))}" src="${ns.escape(ns.thumbnailUrl(video.id))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">
                ${ns.durationBadgeHtml(video)}
                ${ns.progressHtml(video.id)}
            </a>
            <div class="videos-search-info">
                <button type="button" class="videos-search-avatar" data-channel-filter="${channelId}" aria-label="${channelName} kanalının videoları">${ns.avatarHtml(video.channelId, video.channelName)}</button>
                <div class="videos-search-text">
                    <a class="videos-search-title" href="${href}" data-open-video="${id}">${title}</a>
                    <p class="videos-search-meta">
                        <span class="videos-search-meta-channel">${channelName}</span>
                        <span>${VIEWS_ICON}${ns.escape(ns.formatViewsCompact(video.views))}</span>
                        ${date ? `<span>${ns.escape(date)}</span>` : ''}
                    </p>
                    <button type="button" class="videos-search-channel" data-channel-filter="${channelId}">${ns.avatarHtml(video.channelId, video.channelName, 'videos-avatar-xs')}<span>${channelName}</span></button>
                    ${snippet}
                </div>
                ${ns.iconButtonHtml({ action: 'menu', icon: 'fa-solid fa-ellipsis-vertical', label: 'Diğer seçenekler', videoId: video.id })}
            </div>
        </article>`;
    }


    function isNewShort(video) {
        const time = Date.parse(video.publishedAt);
        if (!Number.isFinite(time)) return false;
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        return time >= startOfToday.getTime();
    }

    // Sonuç sonundaki kanal Shorts'u: 2:3 kutu, altında başlık + ⋮ ve "görüntüleme · tarih".
    function endShortHtml(video) {
        const id = ns.escape(video.id);
        const title = ns.escape(video.title);
        const href = ns.escape(ns.shortsUrl(video.id));
        const date = ns.formatRelativeDate(video.publishedAt);
        const meta = [ns.formatViews(video.views), date].filter(Boolean).map(part => ns.escape(part)).join(' · ');
        return `<div class="videos-search-end-tile" data-video-id="${id}" data-channel-id="${ns.escape(video.channelId)}">
            <a class="videos-search-end-thumb" href="${href}" data-open-short="${id}" aria-label="${title}">
                <img class="${ns.fadeClass(ns.thumbnailUrl(video.id))}" src="${ns.escape(ns.thumbnailUrl(video.id))}" alt="" decoding="async" referrerpolicy="no-referrer">
                ${isNewShort(video) ? '<span class="videos-search-end-new">Yeni</span>' : ''}
            </a>
            <div class="videos-search-end-caption">
                <a class="videos-search-end-title" href="${href}" data-open-short="${id}">${title}</a>
                ${ns.iconButtonHtml({ action: 'menu', icon: 'fa-solid fa-ellipsis-vertical', label: 'Diğer seçenekler', videoId: video.id })}
            </div>
            <p class="videos-search-end-meta">${meta}</p>
        </div>`;
    }

    function shortTileHtml(video) {
        const id = ns.escape(video.id);
        const title = ns.escape(video.title);
        return `<div class="videos-short-tile is-library" data-video-id="${id}" data-channel-id="${ns.escape(video.channelId)}">
            <a class="videos-short-tile-link" href="${ns.escape(ns.shortsUrl(video.id))}" data-open-short="${id}" aria-label="${title}">
                <img class="${ns.fadeClass(ns.thumbnailUrl(video.id))}" src="${ns.escape(ns.thumbnailUrl(video.id))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">
                <span class="videos-short-tile-caption">
                    <span class="videos-short-tile-title">${title}</span>
                    ${video.views ? `<span class="videos-short-tile-meta">${ns.escape(ns.formatViews(video.views))}</span>` : ''}
                </span>
            </a>
        </div>`;
    }

    // Ana sayfadaki Shorts rafı gibi: başlık + 4 kutu (geniş ekranda tek sıra, telefonda 2x2); ⋯ menüsü ve "tümü" düğmesi yoktur.
    function shortsShelfHtml(shorts) {
        return `<section class="videos-shorts-shelf videos-search-shorts" aria-label="Shorts">
            <div class="videos-shorts-head"><a class="videos-shorts-heading" href="${ns.escape(ns.shortsUrl())}" data-open-short="">${ns.shortsLogoHtml('videos-shorts-logo')}<span>Shorts</span></a></div>
            <div class="videos-shorts-grid">${shorts.slice(0, SHORTS_SHELF_SIZE).map(video => ns.shortTileHtml(video, { menu: false })).join('')}</div>
        </section>`;
    }

    function channelCardHtml(channel, query = '') {
        const id = ns.escape(channel.id);
        const name = ns.escape(channel.name);
        // Geniş ekranda "@kullanıcı • abone" tek satırdır; telefonda @kullanıcı ayrı satır, altında "abone • video sayısı".
        const joinParts = parts => parts.filter(Boolean).map(part => `<span>${ns.escape(part)}</span>`).join('');
        const subscribers = ns.formatSubscribers(channel.subscribers);
        const videoCount = channel.videoCount ? `${ns.formatViewsCompact(channel.videoCount)} video` : '';
        const description = channel.description ? `<p class="videos-search-channel-desc">${snippetHtml(channel.description, query)}</p>` : '';
        const handle = channel.handle ? `<p class="videos-search-channel-handle">${ns.escape(channel.handle)}</p>` : '';
        const latest = channel.latest?.length
            ? `<h2 class="videos-search-section-title">${name} kanalından en yeniler</h2>
                <div class="videos-search-results">${channel.latest.map(video => resultHtml(video, query)).join('')}</div>`
            : '';
        return `<section class="videos-search-channel-card" aria-label="${name} kanalı">
                <button type="button" class="videos-search-channel-logo" data-channel-filter="${id}" aria-label="${name} kanalının videoları">${channelAvatarHtml(channel, 'videos-avatar-xl')}</button>
                <div class="videos-search-channel-body">
                    <h2 class="videos-search-channel-name">${name}</h2>
                    <p class="videos-search-channel-meta is-wide">${joinParts([channel.handle, subscribers])}</p>
                    ${description}
                    ${handle}
                    <p class="videos-search-channel-meta is-narrow">${joinParts([subscribers, videoCount])}</p>
                </div>
                <div class="videos-search-channel-actions">
                    ${ns.subscribeButtonHtml(channel.id, 'videos-subscribe-labeled')}
                    <button type="button" class="videos-search-channel-view" data-channel-filter="${id}">Kanalı görüntüle</button>
                </div>
            </section>${latest}`;
    }

    function skeletonHtml(count = SKELETON_ROWS) {
        const row = `<div class="videos-search-result is-skeleton" aria-hidden="true">
            <span class="videos-search-thumb"></span>
            <div class="videos-search-info"><span class="videos-search-skel-avatar"></span><span class="videos-search-skel-lines"><span></span><span></span><span></span></span></div>
        </div>`;
        return `<div class="videos-search-results" role="status" aria-label="Sonuçlar yükleniyor">${row.repeat(count)}</div>`;
    }

    // ---------- Sonuç görünümü ----------

    const search = {
        page: null,
        root: null,
        container: null,
        sentinel: null,
        route: null,
        active: false,
        key: '',
        state: null,
        requestId: 0,
        controller: null,

        init(page) {
            this.page = page;
            this.root = page.querySelector('[data-view="search"]');
            this.container = page.querySelector('#videosSearch');
            this.sentinel = page.querySelector('#videosSearchSentinel');
            this.insertOpenButton();
            // Ana sayfadaki sessiz önizleme sonuç kartlarında da çalışır (fareyle üzerine gelince; dokunmatikte ortadaki kart).
            if (this.container) ns.feed.preview.attach(this.container);
            page.addEventListener('click', event => this.onClick(event));
            if (this.sentinel && 'IntersectionObserver' in window) {
                new IntersectionObserver(entries => {
                    if (entries.some(entry => entry.isIntersecting)) this.loadMore();
                }, { rootMargin: '800px 0px' }).observe(this.sentinel);
            }
            // Masaüstünde "/" arama kutusunu açar (yazı alanındayken değil).
            document.addEventListener('keydown', event => {
                if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || panel.isOpen || !ns.tab.isActive()) return;
                if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
                event.preventDefault();
                panel.show(this.active ? this.state?.query || '' : '');
            });
            window.addEventListener('storage', event => {
                if (event.key !== HISTORY_KEY) return;
                history.items = readHistory();
                if (panel.isOpen) panel.render();
            });
        },

        // Büyüteç bölüm sekmelerinin sonunda, kanal seçiminden hemen öncedir (kanal seçimi sonradan eklenir).
        insertOpenButton() {
            const nav = this.page.querySelector('.videos-sections');
            if (!nav || nav.querySelector('.videos-search-open')) return;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'videos-search-open';
            button.dataset.searchOpen = '';
            button.setAttribute('aria-label', 'Video veya kanal ara');
            button.title = 'Ara';
            button.innerHTML = '<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>';
            const select = nav.querySelector('.videos-channel-select');
            if (select) nav.insertBefore(button, select);
            else nav.appendChild(button);
            // Geniş ekranda (>768px) büyüteç yerine sabit duran arama alanı görünür (YouTube web gibi).
            const form = document.createElement('form');
            form.className = 'videos-search-inline';
            form.setAttribute('role', 'search');
            form.noValidate = true;
            form.innerHTML = `<div class="videos-search-field">
                    <i class="fa-solid fa-magnifying-glass videos-search-field-icon" aria-hidden="true"></i>
                    <input type="search" name="q" placeholder="Ara" maxlength="${QUERY_MAX_LENGTH}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" role="combobox" aria-controls="videosSearchList" aria-autocomplete="list" aria-label="Video veya kanal ara">
                    <button type="button" class="videos-search-clear" data-search-clear aria-label="Aramayı temizle" hidden><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                </div>
                <button type="submit" class="videos-search-submit" aria-label="Ara" title="Ara"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button>`;
            nav.insertBefore(form, button);
            panel.attachInline(form);
        },

        enter(route) {
            this.active = true;
            this.route = route;
            panel.setInlineValue(route.query);
            const key = ns.searchUrl(route);
            if (key !== this.key || !this.state || this.state.error) {
                this.key = key;
                this.start(route);
            } else {
                // Geri dönüşte (ör. izleme sayfasından) sonuçlar korunur; ilerleme çubukları ve abonelik güncellenir.
                this.renderAll();
            }
            if (this.root && this.container) ns.feed.preview.enable({ root: this.root, list: this.container });
        },

        leave() {
            this.active = false;
            ns.feed.preview.disable();
            panel.setInlineValue('');
        },

        openPanel(query = '') {
            panel.show(query);
        },

        closePanel() {
            panel.hide({ restoreFocus: false });
        },

        // "Bu kanalı önerme" sonrası sonuçlar önerilmeyenler hariç yeniden istenir.
        dropChannel() {
            if (!this.state) return;
            this.key = '';
            if (this.active && this.route) this.enter(this.route);
        },

        // Yeni arama: aynı arama tekrar yapılırsa geçmiş kaydı çoğalmasın diye adres değiştirilir ve sonuçlar yenilenir.
        go({ query, type = 'tumu', exact = false }) {
            const route = { view: 'search', query, type, exact };
            const same = ns.tab.currentView() === 'search' && this.key === ns.searchUrl(route);
            if (same) this.key = '';
            this.navigate(route, { replace: same });
        },

        // Adres değiştirilirken (çipler) önceki görünüm bilgisi korunur; ← o görünüme döner.
        navigate(route, { replace = false } = {}) {
            const from = replace ? window.history.state?.from : null;
            ns.tab.navigateTo(route, { replace });
            if (replace && from && window.history.state?.[ns.HISTORY_MARKER]) {
                window.history.replaceState({ ...window.history.state, from }, '');
            }
        },

        back() {
            const state = window.history.state;
            if (state?.[ns.HISTORY_MARKER] && state.from && state.from !== 'search') {
                window.history.back();
                return;
            }
            ns.tab.navigateTo({ view: 'feed' });
        },

        onClick(event) {
            if (event.target.closest('[data-search-open]')) {
                panel.show(this.active ? this.state?.query || '' : '');
                return;
            }
            if (!this.active) return;
            const edit = event.target.closest('[data-search-edit]');
            if (edit) {
                panel.show(edit.dataset.searchEdit === 'clear' ? '' : this.state?.query || '');
                return;
            }
            const typeButton = event.target.closest('[data-search-type]');
            if (typeButton && this.route) {
                const type = typeButton.dataset.searchType;
                if (TYPE_KEYS.has(type) && type !== this.route.type) this.navigate({ ...this.route, type }, { replace: true });
                return;
            }
            if (event.target.closest('[data-search-shelf-toggle]')) {
                const shelf = this.container.querySelector('[data-search-end-shorts]');
                if (this.state && shelf) {
                    // Bir kez açılır, kapatılmaz: tüm Shorts görünür; kanal kartı varsa altına videolar da gelir.
                    this.state.shelfOpen = true;
                    if (this.channelShelfFollows()) {
                        this.renderAll();
                        this.fillViewport();
                    } else {
                        shelf.outerHTML = this.endShortsHtml();
                    }
                }
                return;
            }
            const queryLink = event.target.closest('[data-search-query]');
            if (queryLink) {
                const query = normalizeQuery(queryLink.dataset.searchQuery);
                if (!fold(query)) return;
                history.add(query);
                this.go({ query, type: this.route?.type || 'tumu', exact: queryLink.hasAttribute('data-search-exact') });
                return;
            }
            if (event.target.closest('[data-search-back]')) {
                this.back();
                return;
            }
            if (event.target.closest('[data-search-retry]')) {
                this.key = '';
                this.enter(this.route);
                return;
            }
            if (event.target.closest('[data-search-more-retry]')) this.loadMore({ force: true });
        },

        start(route) {
            this.controller?.abort();
            this.requestId += 1;
            this.state = {
                query: route.query,
                type: route.type,
                exact: route.exact,
                searchedQuery: route.query,
                videos: [],
                shorts: [],
                channel: null,
                channelShorts: null,
                shelfOpen: false,
                correction: null,
                total: 0,
                nextOffset: null,
                loading: true,
                loadingMore: false,
                moreFailed: false,
                error: false
            };
            this.renderAll();
            this.fetchPage(0, this.requestId);
        },

        // Gelen sonuçlar ekranı doldurmadıysa (ör. süzgeç çoğunu eledi) kaydırmayı beklemeden sonraki sayfa istenir.
        fillViewport() {
            window.requestAnimationFrame(() => {
                if (!this.active || !this.sentinel || !this.state || this.state.nextOffset === null) return;
                if (this.sentinel.getBoundingClientRect().top < window.innerHeight + FILTER_FILL_MARGIN_PX) this.loadMore();
            });
        },

        loadMore({ force = false } = {}) {
            const state = this.state;
            if (!this.active || !state || state.loading || state.loadingMore || state.nextOffset === null || (this.channelShelfFollows() && !this.shelfOpened())) return;
            if (state.moreFailed && !force) return;
            state.loadingMore = true;
            state.moreFailed = false;
            this.renderStatus();
            this.fetchPage(state.nextOffset, this.requestId);
        },

        async fetchPage(offset, requestId) {
            const state = this.state;
            const controller = new AbortController();
            if (offset === 0) this.controller = controller;
            const keep = WATCH_FILTERS[state.type];
            try {
                // İzlenen / izlenmeyen süzgeci bu cihazın geçmişine göre istemcide uygulanır; yeterli sonuç çıkana kadar sayfalar art arda istenir.
                let cursor = offset;
                let body = null;
                let first = null;
                const videos = [];
                for (let requests = 0; requests < FILTER_MAX_REQUESTS; requests += 1) {
                    body = await ns.api.search({
                        query: state.query,
                        type: API_TYPES[state.type],
                        offset: cursor,
                        limit: keep ? FILTER_PAGE_SIZE : 0,
                        exact: state.exact,
                        signal: controller.signal
                    });
                    if (requestId !== this.requestId) return;
                    first = first || body;
                    videos.push(...(keep ? (body.videos || []).filter(keep) : body.videos || []));
                    if (!keep || !body.hasMore || videos.length >= FILTER_MIN_RESULTS) break;
                    cursor = body.nextOffset;
                }
                if (offset === 0) {
                    body = { ...body, shorts: first.shorts, channel: first.channel, correction: first.correction, searchedQuery: first.searchedQuery, total: first.total };
                    state.shorts = body.shorts || [];
                    state.channel = body.channel || null;
                    state.channelShorts = first.channelShorts || null;
                    state.correction = body.correction || null;
                    state.searchedQuery = body.searchedQuery || state.query;
                    state.total = body.total || 0;
                    const thumbnailSource = videos[0] || state.shorts[0] || state.channel?.latest?.[0];
                    if (thumbnailSource) history.setThumbnail(state.query, thumbnailSource.id);
                }
                state.videos.push(...videos);
                state.nextOffset = body.hasMore ? body.nextOffset : null;
                state.loading = false;
                state.loadingMore = false;
                if (offset === 0) this.renderAll();
                else {
                    if (state.type === 'tumu') state.shorts.push(...(body.shorts || []));
                    this.appendVideos(videos, state.videos.length - videos.length);
                }
                this.fillViewport();
            } catch (error) {
                if (error?.name === 'AbortError' || requestId !== this.requestId) return;
                console.warn('Video araması yapılamadı:', error);
                state.loading = false;
                state.loadingMore = false;
                if (offset === 0) {
                    state.error = true;
                    this.renderAll();
                } else {
                    state.moreFailed = true;
                    this.renderStatus();
                }
            }
        },

        headHtml() {
            const query = ns.escape(this.state.query);
            return `<div class="videos-search-head">
                <button type="button" class="videos-back" data-search-back aria-label="Geri"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button>
                <div class="videos-search-query">
                    <button type="button" class="videos-search-query-text" data-search-edit="query" aria-label="Aramayı düzenle: ${query}">
                        <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><span>${query}</span>
                    </button>
                    <button type="button" class="videos-search-query-clear" data-search-edit="clear" aria-label="Yeni arama"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                </div>
            </div>
            <div class="videos-search-types" role="group" aria-label="Sonuç türü">
                ${TYPES.map(type => {
                    const selected = type.key === this.state.type;
                    return `<button type="button" class="videos-library-chip${selected ? ' is-selected' : ''}" data-search-type="${type.key}" aria-pressed="${selected}">${type.label}</button>`;
                }).join('')}
            </div>`;
        },

        correctionHtml() {
            const { correction, query } = this.state;
            if (!correction) return '';
            const corrected = ns.escape(correction.query);
            if (correction.applied) {
                return `<div class="videos-search-correction">
                    <p>Bunun yerine şunun sonuçları gösteriliyor: <button type="button" class="videos-search-correction-link" data-search-query="${corrected}"><b><i>${corrected}</i></b></button></p>
                    <p class="videos-search-correction-sub">Bunu arayın: <button type="button" class="videos-search-correction-link" data-search-query="${ns.escape(query)}" data-search-exact>${ns.escape(query)}</button></p>
                </div>`;
            }
            return `<div class="videos-search-correction">
                <p>Bunu mu demek istediniz: <button type="button" class="videos-search-correction-link" data-search-query="${corrected}"><b><i>${corrected}</i></b></button></p>
            </div>`;
        },

        bodyHtml() {
            const state = this.state;
            if (state.loading) return skeletonHtml();
            if (state.error) {
                return `<div class="videos-error"><p>Arama yapılamadı. Bağlantınızı kontrol edip tekrar deneyin.</p><button type="button" class="videos-pill" data-search-retry><i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Tekrar dene</button></div>`;
            }
            const correction = this.correctionHtml();
            const channel = state.channel && (state.type === 'tumu' || state.type === 'video') ? channelCardHtml(state.channel, state.searchedQuery) : '';
            if (!state.videos.length && !state.shorts.length && !channel) {
                const messages = {
                    shorts: `"${state.searchedQuery}" için Shorts bulunamadı.`,
                    izlenen: `"${state.searchedQuery}" aramasında izlediğiniz video yok.`,
                    izlenmeyen: `"${state.searchedQuery}" aramasındaki tüm videoları izlemişsiniz.`
                };
                const message = messages[state.type] || `"${state.searchedQuery}" için sonuç bulunamadı.`;
                return `${correction}<div class="videos-empty videos-search-empty">
                    <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                    <p>${ns.escape(message)}</p>
                    <p class="videos-muted">Farklı ya da daha az kelimeyle aramayı deneyin.</p>
                </div>`;
            }
            if (state.type === 'shorts') {
                return `${correction}<div class="videos-search-shorts-grid" data-search-list>${state.videos.map(shortTileHtml).join('')}</div>${this.statusHtml()}`;
            }
            const rows = this.rowsHtml(state.videos, 0);
            // Kanal kartı varsa sıra: kart, "kanalından en yeniler", "kanalından en yeni Shorts", sonra diğer sonuçlar (genel Shorts rafı ve sonda kanal rafı yoktur).
            const channelShelf = channel && this.channelShelfFollows() ? this.endShortsHtml() : '';
            // "Tümü"de kanal kartı varsa sayfa önce yalnız bu üç bölümdür; "Daha fazla göster" tüm Shorts'u açar ve altına diğer sonuçları getirir.
            if (channelShelf && !this.shelfOpened()) return `${correction}${channel}${channelShelf}`;
            const divider = channel && rows.length ? '<hr class="videos-search-divider">' : '';
            return `${correction}${channel}${channelShelf}${divider}<div class="videos-search-results" data-search-list>${rows.join('')}</div>${this.statusHtml()}`;
        },

        // Kanal kartı gösterilen aramada kanalın Shorts rafı kartın hemen altındadır (sonda tekrarlanmaz).
        shelfOpened() {
            return Boolean(this.state?.shelfOpen) || NARROW_SCREEN.matches;
        },

        channelShelfFollows() {
            const { channel, channelShorts, type } = this.state;
            return Boolean(channel && channelShorts && channelShorts.channelId === channel.id && type === 'tumu');
        },

        // Sonuçlar bitince "Başka sonuç yok" yerine: "<kanal> kanalından en yeni Shorts" (web 5, telefon 4 kutu; "Daha fazla göster" hepsini açar).
        endShortsHtml() {
            const { channelShorts } = this.state;
            const shelfOpen = this.shelfOpened();
            const videos = channelShorts.videos.slice(0, END_SHORTS_OPEN);
            const name = ns.escape(channelShorts.channelName);
            const channelMode = this.channelShelfFollows();
            // Kanal kartı varsa düğme, altındaki videoları da açtığı için her zaman vardır; yoksa yalnız gizli Shorts varsa.
            const hasMore = channelMode ? this.state.videos.length > 0 || videos.length > END_SHORTS_NARROW : videos.length > END_SHORTS_NARROW;
            const more = hasMore && !shelfOpen
                ? `<div class="videos-search-end-more${!channelMode && videos.length <= END_SHORTS_WIDE ? ' is-narrow-only' : ''}">
                    <button type="button" class="videos-search-end-toggle" data-search-shelf-toggle>Daha fazla göster <i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>
                </div>`
                : '';
            return `<section class="videos-search-end-shorts" data-search-end-shorts aria-label="${name} kanalından en yeni Shorts">
                <h2 class="videos-search-end-heading">${ns.shortsLogoHtml('videos-search-end-logo')}<span>${name} kanalından en yeni Shorts</span></h2>
                <div class="videos-search-end-grid${shelfOpen ? ' is-open' : ''}">${videos.map(endShortHtml).join('')}</div>
                ${more}
            </section>`;
        },

        // Kanal kartı olan aramada rafa sığmayan Shorts'lar her 4 videodan sonra 4'erli raflar olarak araya girer; sonuçlar bitince artanlar sona eklenir.
        channelShelfPlan() {
            const rest = this.state.channelShorts.videos.slice(END_SHORTS_OPEN);
            return { rest, shelves: Math.ceil(rest.length / SHORTS_SHELF_SIZE), gap: SHORTS_SHELF_EVERY };
        },

        shelfAt(plan, index) {
            return shortsShelfHtml(plan.rest.slice(index * SHORTS_SHELF_SIZE, (index + 1) * SHORTS_SHELF_SIZE));
        },

        // `startIndex`: ilk videonun sonuç listesindeki sırası; kanal kartı varsa her `gap` videodan sonra sıradaki Shorts rafı gelir.
        // Kanal kartı yoksa ("Tümü") her 4 videodan sonra, sunucudan gelen sıradaki 4 Shorts'luk raf araya girer; 4'ten az sonuç varsa raf sona konur.
        rowsHtml(videos, startIndex) {
            const plan = this.channelShelfFollows() ? this.channelShelfPlan() : null;
            const shorts = this.state.type === 'tumu' && !plan ? this.state.shorts : [];
            const rows = [];
            videos.forEach((video, offset) => {
                rows.push(resultHtml(video, this.state.searchedQuery));
                const count = startIndex + offset + 1;
                if (plan && count % plan.gap === 0 && count / plan.gap <= plan.shelves) {
                    rows.push(this.shelfAt(plan, count / plan.gap - 1));
                } else if (shorts.length && count % SHORTS_SHELF_EVERY === 0) {
                    const chunk = shorts.slice((count / SHORTS_SHELF_EVERY - 1) * SHORTS_SHELF_SIZE, (count / SHORTS_SHELF_EVERY) * SHORTS_SHELF_SIZE);
                    if (chunk.length) rows.push(shortsShelfHtml(chunk));
                }
            });
            if (shorts.length && startIndex === 0 && videos.length < SHORTS_SHELF_EVERY) rows.push(shortsShelfHtml(shorts));
            return rows;
        },

        leftoverShortsHtml() {
            const plan = this.channelShelfPlan();
            const placed = Math.min(plan.shelves, Math.floor(this.state.videos.length / plan.gap));
            if (placed >= plan.shelves) return '';
            // Telefonda artanlar alt alta dizilmez: tek sıra, yatay kaydırılır.
            if (NARROW_SCREEN.matches) {
                const name = ns.escape(this.state.channelShorts.channelName);
                return `<section class="videos-search-end-shorts" aria-label="${name} kanalından daha fazla Shorts">
                    <h2 class="videos-search-end-heading"><span>${name} kanalından daha fazla Shorts</span></h2>
                    <div class="videos-search-end-grid is-open">${plan.rest.slice(placed * SHORTS_SHELF_SIZE).map(endShortHtml).join('')}</div>
                </section>`;
            }
            let html = '';
            for (let index = placed; index < plan.shelves; index += 1) html += this.shelfAt(plan, index);
            return `<div class="videos-search-leftover">${html}</div>`;
        },

        statusHtml() {
            const state = this.state;
            let content = '';
            if (state.loadingMore) content = '<div class="videos-loader is-compact" aria-label="Daha fazla sonuç yükleniyor"><span></span><span></span><span></span></div>';
            else if (state.moreFailed) content = '<button type="button" class="videos-pill" data-search-more-retry><i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Daha fazla yükle</button>';
            else if (state.nextOffset === null && state.channelShorts && !this.channelShelfFollows()) content = this.endShortsHtml();
            else if (state.nextOffset === null && this.channelShelfFollows() && this.shelfOpened() && this.leftoverShortsHtml()) content = this.leftoverShortsHtml();
            else if (state.nextOffset === null && state.videos.length > 4) content = '<p class="videos-muted">Başka sonuç yok</p>';
            return `<div class="videos-search-status" data-search-status role="status" aria-live="polite">${content}</div>`;
        },

        renderAll() {
            if (!this.state) return;
            // Önizlenen kart yeniden çizimde kaybolur; katman boşta kalmasın diye önizleme durur ve yeniden seçilir.
            if (this.active) ns.feed.preview.stop();
            this.renderBody();
            if (this.active) ns.feed.preview.scheduleCenterPick();
        },

        renderBody() {
            // Aynı sorguda tür çipi değişince çip satırı yeniden kurulmaz: yatay kaydırma konumu korunur, yalnız seçim işareti ve sonuçlar güncellenir.
            const chips = this.container.querySelector('.videos-search-types');
            const body = this.container.querySelector('.videos-search-body');
            const waited = !this.state.loading && Boolean(body?.querySelector('.videos-search-result.is-skeleton'));
            const shownQuery = this.container.querySelector('.videos-search-query-text span')?.textContent;
            if (chips && body && shownQuery === this.state.query) {
                chips.querySelectorAll('[data-search-type]').forEach(chip => {
                    const selected = chip.dataset.searchType === this.state.type;
                    chip.classList.toggle('is-selected', selected);
                    chip.setAttribute('aria-pressed', String(selected));
                });
                body.innerHTML = this.bodyHtml();
                if (waited) ns.markRevealing(body);
                return;
            }
            this.container.innerHTML = `${this.headHtml()}<div class="videos-search-body">${this.bodyHtml()}</div>`;
            if (waited) ns.markRevealing(this.container.querySelector('.videos-search-body'));
        },

        renderStatus() {
            const status = this.container.querySelector('[data-search-status]');
            if (status) status.outerHTML = this.statusHtml();
        },

        appendVideos(videos, startIndex = 0) {
            const list = this.container.querySelector('[data-search-list]');
            if (list && videos.length) {
                const rows = this.state.type === 'shorts' ? videos.map(shortTileHtml) : this.rowsHtml(videos, startIndex);
                list.insertAdjacentHTML('beforeend', rows.join(''));
            }
            this.renderStatus();
            // Yeni gelen Shorts rafı ya da ortadaki kart (dokunmatik) önizlenir.
            if (this.active) ns.feed.preview.scheduleCenterPick();
        }
    };

    ns.search = search;
})();
