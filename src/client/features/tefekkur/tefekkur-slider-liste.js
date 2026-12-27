// Kaydırmalı okuyucuda istenen karta geçiş: kartların aranabilir listesi ve numara yazılan küçük pencere.
(function () {
    const ns = window.RoTaKipTefekkur;
    // Metnin sonundaki parantez kaynaktır: "… (Bakara sûresi, 2/163)". "(s.a.v)" gibi kısaltmalar kaynak sayılmaz.
    const REFERENCE_PATTERN = /\s*\(([^()]{5,120})\)[.\s]*$/;
    const REFERENCE_HINT = /[,/\d]|sûresi|suresi/i;

    function createElement(tag, className, text) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }

    // Satırın başlığı ve açıklaması: Esmaül Hüsna'da isim ve anlamı, metinlerde kaynak ve metnin kendisi.
    function describe(item) {
        const text = String(item.text || '').trim();
        if (item.title) return { name: item.title, text };
        if (item.caption) return { name: item.caption, text };
        const match = text.match(REFERENCE_PATTERN);
        if (!match || !REFERENCE_HINT.test(match[1])) return { name: '', text };
        return { name: match[1].trim(), text: text.slice(0, match.index).trim() };
    }

    // Arama: yalnız sayı yazılırsa kartın numarası, aksi hâlde kaynakta, metinde ve bölüm adında geçen her sözcük.
    function search(items, query) {
        const fold = ns.kuranProgress.foldTr;
        const all = items.map((_item, index) => index);
        const folded = fold(query);
        if (!folded) return all;
        if (/^\d+$/.test(folded)) return all.filter(index => index + 1 === Number(folded));
        const words = folded.split(' ');
        return all.filter(index => {
            const item = items[index];
            const haystack = fold(`${item.badge || ''} ${item.title || ''} ${item.caption || ''} ${item.text || ''}`);
            return words.every(word => haystack.includes(word));
        });
    }

    // Yazılan numaranın kart dizini; geçersizse -1.
    function indexOfNumber(value, total) {
        const text = String(value ?? '').trim();
        const number = /^\d{1,6}$/.test(text) ? Number(text) : 0;
        return number >= 1 && number <= total ? number - 1 : -1;
    }

    function createRow(item, index, isCurrent) {
        const entry = document.createElement('li');
        const button = createElement('button', 'tefekkur-index-item');
        button.type = 'button';
        button.dataset.index = String(index);
        if (isCurrent) {
            button.classList.add('is-current');
            button.setAttribute('aria-current', 'true');
            button.dataset.autofocus = '';
        }
        button.appendChild(createElement('span', 'tefekkur-index-number', String(index + 1)));
        if (item.image) {
            button.classList.add('is-image');
            const image = document.createElement('img');
            image.className = ns.fadeClass(item.image);
            image.src = item.image;
            image.alt = `${item.badge ? `${item.badge} görseli` : 'Görsel'} ${index + 1}`;
            image.loading = 'lazy';
            image.decoding = 'async';
            const thumb = createElement('span', 'tefekkur-index-thumb');
            thumb.appendChild(image);
            button.appendChild(thumb);
        } else {
            const { name, text } = describe(item);
            const block = createElement('span', 'tefekkur-index-text');
            const heading = [item.title ? '' : item.badge, name].filter(Boolean).join(' · ');
            if (heading) block.appendChild(createElement('span', 'tefekkur-index-name', heading));
            if (text) block.appendChild(createElement('span', 'tefekkur-index-desc', text));
            button.appendChild(block);
            // İsimlerin anlamı tek satırdır; ayet ve hadis metni iki satır gösterilir.
            if (!item.title) button.classList.add('is-passage');
            if (item.arabic) {
                const arabic = createElement('span', 'tefekkur-index-arabic', item.arabic);
                arabic.lang = 'ar';
                arabic.dir = 'rtl';
                button.appendChild(arabic);
            }
        }
        const check = createElement('i', 'fa-solid fa-check tefekkur-index-check');
        check.setAttribute('aria-hidden', 'true');
        button.appendChild(check);
        entry.appendChild(button);
        return entry;
    }

    function createSearch() {
        const wrap = createElement('div', 'tefekkur-index-search');
        wrap.innerHTML = '<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>'
            + '<input type="search" inputmode="search" enterkeyhint="search" autocomplete="off" maxlength="80" placeholder="Kelime, kaynak ya da numara ara" aria-label="Listede ara">';
        return wrap;
    }

    function openList({ items, index: current, title, onSelect }) {
        ns.openSheet({
            title,
            titleIcon: 'fa-solid fa-list-ol',
            className: 'is-index',
            labelId: 'tefekkurIndexTitle',
            render(body, close) {
                const list = createElement('ol', 'tefekkur-index-list');
                const rows = items.map((item, index) => createRow(item, index, index === current));
                const imagesOnly = items.every(item => item.image);
                list.classList.toggle('is-grid', imagesOnly);
                list.append(...rows);
                list.addEventListener('click', event => {
                    const button = event.target.closest('.tefekkur-index-item');
                    if (!button) return;
                    close();
                    onSelect(Number(button.dataset.index));
                });
                // Görsellerde aranacak metin yoktur; numarayla geçiş sayaçtan yapılır.
                if (!imagesOnly) {
                    const wrap = createSearch();
                    const input = wrap.querySelector('input');
                    const empty = createElement('p', 'tefekkur-index-empty', 'Aramanıza uygun içerik bulunamadı.');
                    empty.setAttribute('role', 'status');
                    empty.hidden = true;
                    input.addEventListener('input', () => {
                        // Sonuç azalınca pencere küçülüp arama kutusunu yerinden oynatmasın.
                        if (!body.style.flexBasis) body.style.flexBasis = `${body.offsetHeight}px`;
                        const found = search(items, input.value);
                        list.replaceChildren(...found.map(index => rows[index]));
                        empty.hidden = found.length > 0;
                        body.scrollTop = 0;
                    });
                    body.append(wrap, empty);
                }
                body.appendChild(list);
                window.requestAnimationFrame(() => {
                    list.querySelector('.is-current')?.scrollIntoView({ block: 'center' });
                });
            }
        });
    }

    function openGoto({ index: current, total, onSelect }) {
        ns.openSheet({
            title: 'Numaraya git',
            className: 'is-goto',
            labelId: 'tefekkurGotoTitle',
            render(body, close) {
                body.innerHTML = `
                    <form class="tefekkur-goto" novalidate>
                        <label for="tefekkurGotoInput">1 ile ${total} arasında bir numara yazın</label>
                        <div class="tefekkur-goto-row">
                            <input id="tefekkurGotoInput" type="text" inputmode="numeric" enterkeyhint="go" autocomplete="off" maxlength="6" placeholder="${current + 1}" aria-describedby="tefekkurGotoError" data-autofocus>
                            <button type="submit">Git</button>
                        </div>
                        <p id="tefekkurGotoError" class="tefekkur-goto-error" role="alert"></p>
                    </form>
                `;
                const form = body.querySelector('form');
                const input = form.querySelector('input');
                const error = form.querySelector('.tefekkur-goto-error');
                input.addEventListener('input', () => {
                    error.textContent = '';
                    input.removeAttribute('aria-invalid');
                });
                form.addEventListener('submit', event => {
                    event.preventDefault();
                    const index = indexOfNumber(input.value, total);
                    if (index < 0) {
                        error.textContent = `Bu numarada içerik yok. 1 ile ${total} arasında bir numara yazın.`;
                        input.setAttribute('aria-invalid', 'true');
                        input.select();
                        return;
                    }
                    close();
                    onSelect(index);
                });
            }
        });
    }

    ns.sliderListe = Object.freeze({ describe, indexOfNumber, openGoto, openList, search });
})();
