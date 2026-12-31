// Okuyucunun görünüm düğmesi: Fihrist düğmesinin üstünde durur, açık görünümün adını yazar. Dokununca küçük
// bir menü açılır; seçilen görünüm hemen uygulanır. Kur'an'da (Mushaf / Arapça + Meal / Meal) Cevşen'de
// (Arapça / Okunuş ve meal) ve mealli evrad kitaplarında (Arapça / Arapça ve meal) vardır. Görünümü uygulamak ve saklamak books.js'in işidir.
(function () {
    'use strict';

    function create({ root, onSelect }) {
        const toggle = root.querySelector('.book-view-toggle');
        const label = toggle.querySelector('span');
        const menu = root.querySelector('.book-view-menu');
        let current = null;

        function isOpen() {
            return !menu.hidden;
        }

        function open() {
            menu.hidden = false;
            toggle.setAttribute('aria-expanded', 'true');
        }

        function close() {
            if (!isOpen()) return false;
            if (menu.contains(document.activeElement)) toggle.focus({ preventScroll: true });
            menu.hidden = true;
            toggle.setAttribute('aria-expanded', 'false');
            return true;
        }

        function option(key, name) {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.bookView = key;
            const check = document.createElement('i');
            check.className = 'fa-solid fa-check';
            check.setAttribute('aria-hidden', 'true');
            button.append(check, name);
            return button;
        }

        // `views`: { <anahtar>: <ad> }. Yalnız görünümü olan kitapta çağrılır.
        function show(views, view) {
            close();
            menu.replaceChildren(...Object.entries(views).map(([key, name]) => option(key, name)));
            root.hidden = false;
            set(view);
        }

        function hide() {
            close();
            root.hidden = true;
            current = null;
        }

        function set(view) {
            current = view;
            for (const button of menu.children) {
                const active = button.dataset.bookView === view;
                button.setAttribute('aria-pressed', String(active));
                if (!active) continue;
                label.textContent = button.textContent;
                toggle.setAttribute('aria-label', `Görünüm: ${button.textContent}. Değiştir`);
            }
        }

        // Okuyucudaki her tıklama önce buraya gelir. Menü açıkken metne dokunmak yalnız menüyü kapatır.
        function handleClick(target, body) {
            if (toggle.contains(target)) {
                if (!close()) open();
                return true;
            }
            const choice = target.closest('[data-book-view]');
            if (choice && menu.contains(choice)) {
                close();
                if (choice.dataset.bookView !== current) onSelect(choice.dataset.bookView);
                return true;
            }
            return close() && body.contains(target);
        }

        return { show, hide, set, close, handleClick };
    }

    window.RoTaKipBookView = { create };
})();
