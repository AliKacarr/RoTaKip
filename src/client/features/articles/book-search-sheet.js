// "Kitapta ara" paneli: telefonda alttan açılan, tutamaçtan/başlıktan sürüklenerek yarım ⇄ tam boya
// oturan panel ve cihazda tutulan son aramalar. Aramanın kendisi book-tools.js'tedir.
(function () {
    'use strict';

    const HISTORY_KEY = 'rotakip:books:search-history';
    const HISTORY_LIMIT = 20;
    // book-tools.css ile uyumlu: yarım boy ekranın %55'i, tam boyda üstte 24px boşluk kalır.
    const HALF_RATIO = 0.55;
    const TOP_GAP = 24;
    // Bu boyun altına bırakılan ya da hızla aşağı atılan yarım panel kapanır.
    const CLOSE_RATIO = 0.6;
    const FLICK_SPEED = 0.5;

    function readHistory() {
        try {
            const items = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]');
            return Array.isArray(items)
                ? items.filter(item => typeof item === 'string' && item.trim()).slice(0, HISTORY_LIMIT)
                : [];
        } catch (_error) {
            return [];
        }
    }

    function writeHistory(items) {
        try {
            if (items.length) window.localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
            else window.localStorage.removeItem(HISTORY_KEY);
        } catch (_error) {
            // Depolama kapalıysa geçmiş tutulmaz.
        }
    }

    // Aynı arama (büyük/küçük harf farkı gözetmeden) yeniden yapılırsa en üste taşınır.
    function addToHistory(items, query) {
        const key = query.toLocaleLowerCase('tr');
        return [query, ...items.filter(item => item.toLocaleLowerCase('tr') !== key)].slice(0, HISTORY_LIMIT);
    }

    // Bırakılan boy ve hıza göre panelin oturacağı yer: 'half', 'full' ya da 'close'.
    function settle({ height, velocity, from, viewport }) {
        const half = viewport * HALF_RATIO;
        const full = viewport - TOP_GAP;
        if (velocity > FLICK_SPEED) return from === 'full' && height > half * CLOSE_RATIO ? 'half' : 'close';
        if (velocity < -FLICK_SPEED) return 'full';
        if (height < half * CLOSE_RATIO) return 'close';
        return Math.abs(height - full) < Math.abs(height - half) ? 'full' : 'half';
    }

    function icon(name, style = 'fa-solid') {
        const node = document.createElement('i');
        node.className = `${style} ${name}`;
        node.setAttribute('aria-hidden', 'true');
        return node;
    }

    function create(picker, { close }) {
        const overlay = picker.closest('.book-overlay');
        const handle = picker.querySelector('.book-sheet-handle');
        const header = picker.querySelector(':scope > header');
        const form = picker.querySelector('.book-search');
        const field = form.elements.query;
        const recent = picker.querySelector('.book-search-history');
        const list = recent.querySelector('ul');
        const media = window.matchMedia('(max-width: 768px)');
        const drag = { id: null, state: 'idle', startY: 0, startHeight: 0, lastY: 0, lastTime: 0, velocity: 0 };
        let suppressClick = false;

        const isSheet = () => media.matches && overlay.dataset.mode === 'search';

        function setSize(size) {
            picker.dataset.size = size;
            handle.setAttribute('aria-label', size === 'full' ? 'Paneli küçült' : 'Paneli büyüt');
        }

        function reset() {
            drag.state = 'idle';
            drag.id = null;
            picker.classList.remove('is-dragging');
            picker.style.removeProperty('height');
            setSize('half');
        }

        function renderHistory() {
            const items = readHistory();
            list.replaceChildren(...items.map(item => {
                const row = document.createElement('li');
                const run = document.createElement('button');
                run.type = 'button';
                run.className = 'book-search-recent';
                const text = document.createElement('span');
                text.textContent = item;
                run.append(icon('fa-clock', 'fa-regular'), text);
                run.addEventListener('click', () => {
                    field.value = item;
                    form.requestSubmit();
                });
                const fill = document.createElement('button');
                fill.type = 'button';
                fill.setAttribute('aria-label', `“${item}” aramasını kutuya yaz`);
                fill.appendChild(icon('fa-arrow-up-left'));
                fill.addEventListener('click', () => {
                    field.value = item;
                    field.focus();
                });
                row.append(run, fill);
                return row;
            }));
            return items.length;
        }

        function showHistory() {
            recent.hidden = !renderHistory();
        }

        function hideHistory() {
            recent.hidden = true;
        }

        function remember(query) {
            writeHistory(addToHistory(readHistory(), query));
        }

        recent.querySelector('[data-search-history-clear]').addEventListener('click', () => {
            writeHistory([]);
            hideHistory();
            field.focus({ preventScroll: true });
        });

        handle.addEventListener('click', () => {
            if (suppressClick) {
                suppressClick = false;
                return;
            }
            setSize(picker.dataset.size === 'full' ? 'half' : 'full');
        });

        function start(event) {
            if (!isSheet() || drag.id !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
            // Başlıktaki Kapat düğmesi sürüklemeyi başlatmaz.
            if (event.target.closest('header button')) return;
            drag.id = event.pointerId;
            drag.state = 'pending';
            drag.startY = event.clientY;
            drag.lastY = event.clientY;
            drag.lastTime = event.timeStamp;
            drag.velocity = 0;
            drag.startHeight = picker.getBoundingClientRect().height;
            event.currentTarget.setPointerCapture?.(event.pointerId);
        }

        function move(event) {
            if (event.pointerId !== drag.id) return;
            const dy = event.clientY - drag.startY;
            if (drag.state === 'pending') {
                if (Math.abs(dy) < 5) return;
                drag.state = 'dragging';
                picker.classList.add('is-dragging');
                if (picker.contains(document.activeElement)) document.activeElement.blur();
            }
            const elapsed = event.timeStamp - drag.lastTime;
            if (elapsed > 0) drag.velocity = (event.clientY - drag.lastY) / elapsed;
            drag.lastY = event.clientY;
            drag.lastTime = event.timeStamp;
            const height = Math.min(window.innerHeight - TOP_GAP, Math.max(0, drag.startHeight - dy));
            picker.style.height = `${Math.round(height)}px`;
        }

        function end(event) {
            if (event.pointerId !== drag.id) return;
            const dragged = drag.state === 'dragging';
            drag.id = null;
            drag.state = 'idle';
            if (!dragged) return;
            suppressClick = event.currentTarget === handle;
            // Son hareketten bu yana beklendiyse fırlatma sayılmaz.
            const velocity = event.timeStamp - drag.lastTime > 120 ? 0 : drag.velocity;
            const target = settle({
                height: picker.getBoundingClientRect().height,
                velocity,
                from: picker.dataset.size,
                viewport: window.innerHeight
            });
            picker.classList.remove('is-dragging');
            if (target === 'close') {
                // Boy, kapanış animasyonu bitene kadar bırakıldığı yerde kalır (reset temizler).
                close();
                return;
            }
            setSize(target);
            // Satır içi boy kalkınca CSS geçişi paneli bırakıldığı yerden yeni boyuna taşır.
            picker.style.removeProperty('height');
        }

        for (const node of [handle, header]) {
            node.addEventListener('pointerdown', start);
            node.addEventListener('pointermove', move);
            node.addEventListener('pointerup', end);
            node.addEventListener('pointercancel', end);
        }

        reset();
        return { reset, showHistory, hideHistory, remember };
    }

    window.RoTaKipBookSearchSheet = { create, settle, addToHistory, readHistory, writeHistory };
})();
