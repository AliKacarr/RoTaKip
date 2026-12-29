// Okuyucunun başlığı, alt bilgi satırı, fihrist ve araçlar aynı konumu kullanır.
(function () {
    'use strict';

    const reading = window.RoTaKipBookReading;
    const selectionTools = window.RoTaKipBookSelection;

    // Araçlar panelinin kapanış animasyonu süresi (book-tools.css `book-tool-out` ile uyumlu).
    const LEAVE_MS = 270;
    // Kaydırma yönü bu kadar sabit kalmadan düğmeler küçülüp geri gelmez.
    const QUIET_DELAY_MS = 140;

    function button(label, action) {
        const node = document.createElement('button');
        node.type = 'button';
        node.textContent = label;
        node.addEventListener('click', action);
        return node;
    }

    function create(library, mushafPageCount) {
        const host = library.readerSection;
        const body = library.readerBody;
        const controls = host.querySelector('.book-controls');
        const overlay = controls.querySelector('.book-overlay');
        const tools = overlay.querySelector('.book-tools');
        const picker = overlay.querySelector('.book-picker');
        const results = picker.querySelector('.book-results');
        const search = picker.querySelector('.book-search');
        const clearSearch = search.querySelector('.book-search-clear');
        const jump = tools.querySelector('.book-jump');
        const input = jump.elements.page;
        const slider = jump.elements.slide;
        const thumb = jump.querySelector('.book-jump-thumb');
        const [lowLabel, highLabel] = jump.querySelectorAll('.book-jump-slide > small');
        const rangeLabel = jump.querySelector('.book-jump-type > small');
        const minutes = controls.querySelector('[data-reader-minutes]');
        const foot = controls.querySelector('.book-foot');
        const tool = name => controls.querySelector(`[data-reader-tool="${name}"]`);
        const book = () => library.reader.book;
        const toast = message => library.showToast(message);
        const position = node => reading.position(library.reader, node);
        const records = reading.marks(book, toast);
        const clock = reading.clock(value => { minutes.textContent = `bugün ${value} dk.`; });
        const tabs = new Map();
        const scrollMenu = tools.querySelector('.book-scroll-menu');
        let scrollY = 0;
        let opener;
        let request = 0;
        let active = false;
        let leaving = 0;
        let quietTimer = 0;
        let quietTarget = false;

        const api = {
            host, body, book, position, toast, mushafPageCount, go,
            copy: text => selectionTools.copy(text, toast),
            share: text => selectionTools.share(text, toast),
            items: records.items,
            save: records.save,
            // Toplama parçaları tüm kitaplardan okunur, kaydedilir ve silinir.
            allItems: records.all,
            saveItem: records.save,
            removeItem: item => records.remove(item.id, item.slug),
            refresh: () => selection.decorate(body),
            bookOf: slug => slug === book().slug ? book() : library.books.find(item => item.slug === slug),
            openSheet: options => library.openLibrarySheet(options),
            goTo(item) {
                if (item.slug === book().slug) go(item.position);
                else afterClose(() => library.openBook(item.slug, item.position));
            },
            openCollect(quote, existing) {
                if (library.openSheet || library.swallowPop) return;
                collections.open(quote, existing);
            },
            remove(id) {
                if (!records.remove(id)) return false;
                if (drawer.isOpen()) selection.decorate(body);
                return true;
            },
            closeDrawer: () => library.hideSheet(drawer),
            closeBook: () => afterClose(closeBook),
            lookup: (word, options) => glossary.lookup(word, options),
            findPassage: range => glossary.findPassage(body, range),
            lookupPassage: passage => glossary.lookupPassage(passage),
            prepareText: root => glossary.decorate(root, library.settings.quick),
            openTools: () => openPanel('tools')
        };
        const glossary = window.RoTaKipBookGlossary.create(api);
        const searchSheet = window.RoTaKipBookSearchSheet.create(picker, { close: () => library.hideSheet() });
        const collections = window.RoTaKipBookCollections.create(api);
        api.collections = collections;
        const selection = selectionTools.create(api);
        const drawer = window.RoTaKipBookDrawer.create(api);
        const autoscroll = window.RoTaKipBookAutoscroll.create({
            host, body, toast,
            root: controls.querySelector('.book-autoscroll'),
            settings: () => library.settings,
            saveSpeed: value => library.appearance.update('scrollSpeed', value),
            blocked: () => !active || selection.isOpen(),
            waiting: () => Boolean(library.reader.loadingNext)
        });
        // Panel açılırken ve kapanırken düğmeler tek tek belirir/kaybolur: açılışta sağ alttaki (Araçlar'ın
        // yerinden) başlayıp yukarı, kapanışta en üsttekinden başlayıp aşağı doğru.
        const staggered = [...tools.querySelectorAll(':scope > .book-jump, :scope > div > button')].reverse();
        staggered.forEach((node, index) => {
            node.style.setProperty('--i', index);
            node.style.setProperty('--o', staggered.length - 1 - index);
        });
        const cancelGesture = window.RoTaKipBookGestures.bind(host, {
            enabled: gesturesEnabled,
            turn: direction => library.turnPage(direction),
            openDrawer: openFromEdge
        });

        window.RoTaKipBookPinch.bind(host, body, {
            enabled: () => gesturesEnabled() && !body.classList.contains('is-page-turning'),
            limits: () => library.appearance.scaleLimits(),
            resize: scale => library.appearance.resize(scale),
            reflowed: anchored => {
                if (anchored) resetScroll();
                else library.restoreReadingLine();
            }
        });

        function gesturesEnabled() {
            return active && !autoscroll.isPlaying() && !library.openSheet && !library.swallowPop && library.settingsMenu.hidden
                && !selection.isOpen() && !glossary.isOpen() && !window.RoTaKipAuthGate?.isOpen()
                && window.getSelection()?.isCollapsed !== false && (window.visualViewport?.scale || 1) <= 1.05;
        }

        function openFromEdge() {
            if (!gesturesEnabled()) return false;
            openPanel('toc');
            return true;
        }

        // Eski uygulama sürümlerinde eklentinin yeni yöntemleri hiç yoktur (undefined): çağrı yalnız yöntem
        // varsa yapılır; yoksa okuyucu açılırken/kapanırken TypeError fırlar ve sayfa yükleme yarıda kalır.
        function callReaderPlugin(method, options) {
            if (!window.Capacitor?.isPluginAvailable?.('BookReaderGestures')) return;
            const plugin = window.Capacitor.Plugins?.BookReaderGestures;
            if (typeof plugin?.[method] !== 'function') return;
            try {
                Promise.resolve(plugin[method](options)).catch(() => {});
            } catch (_error) {
                // Yerel çağrı hatası okuyucuyu durdurmaz.
            }
        }

        function syncAndroidGestures(enabled) {
            callReaderPlugin('setReading', { enabled });
        }

        // Android'de cihazın Kopyala/Paylaş paneli gizlenir; metin kutularında (not, arama) açık kalır
        // ki yapıştırma çalışsın. Uygulama 1.5.6 ve öncesinde bu yöntem yoktur.
        function syncSelectionMenu(hidden) {
            callReaderPlugin('setSelectionMenu', { hidden });
        }

        const isTextField = node => Boolean(node?.closest?.('input, textarea'));
        const fieldFocused = event => { if (isTextField(event.target)) syncSelectionMenu(false); };
        const fieldBlurred = event => { if (isTextField(event.target)) syncSelectionMenu(true); };

        function enableAndroidGestures() {
            syncAndroidGestures(true);
            syncSelectionMenu(!isTextField(document.activeElement));
        }

        function disableAndroidGestures() {
            syncAndroidGestures(false);
            syncSelectionMenu(false);
        }

        function refresh() {
            const here = position();
            const page = reading.pageName(book(), here.page);
            // Aynı metni yeniden yazmak düğümleri yenileyip alt bilgiyi her karede yeniden dizdiriyordu.
            setText(library.readerTitle, book().title + ' · ' + page);
            setText(library.readerSubtitle, here.label.replaceAll(' · ', ' › '));
            setText(foot.querySelector('b'), book().title);
            setText(foot.querySelector('button span'), ' · ' + here.label);
            setText(tool('jump'), String(page));
            tool('jump').title = 'Konuma git';
        }

        function setText(node, text) {
            if (node.textContent !== text) node.textContent = text;
        }

        function resetScroll() {
            scrollY = window.scrollY;
        }

        function cancelQuiet() {
            window.clearTimeout(quietTimer);
            quietTimer = 0;
        }

        // Hızlı yukarı-aşağı kaydırmada yön her değiştiğinde düğmeler yarıda kesilip yeniden başlıyor,
        // alt bilgi ve kısayollar oynuyordu. Geçiş yalnız yön kısa süre sabit kalırsa uygulanır.
        function onScroll() {
            const delta = window.scrollY - scrollY;
            if (Math.abs(delta) < 40 && window.scrollY > 0) return;
            resetScroll();
            library.viewSwitch.close();
            // Kaydır açıkken düğmeler çekilmiş kalır; eğimle yukarı kayınca geri gelmesin.
            if (autoscroll.isActive() || !library.settingsMenu.hidden || selection.isOpen()) return;
            const quiet = scrollY > 50 && delta > 0;
            if (quiet === host.classList.contains('is-quiet')) {
                cancelQuiet();
                return;
            }
            if (quietTimer && quietTarget === quiet) return;
            cancelQuiet();
            quietTarget = quiet;
            quietTimer = window.setTimeout(() => {
                quietTimer = 0;
                if (!active || !library.settingsMenu.hidden || selection.isOpen()) return;
                host.classList.toggle('is-quiet', quietTarget);
            }, QUIET_DELAY_MS);
        }

        // Kaydır'a basınca üstünde iki biçim açılır; eğim algılayıcısı olmayan cihazda doğrudan başlar.
        function openScrollMenu() {
            if (!window.RoTaKipBookAutoscroll.tiltAvailable()) {
                startScroll('touch');
                return;
            }
            // Menü içeriği kadar geniştir ve Kaydır düğmesinin sol kenarından açılır.
            const anchor = tool('scroll').getBoundingClientRect();
            scrollMenu.style.left = `${Math.round(anchor.left)}px`;
            scrollMenu.style.bottom = `${Math.round(document.documentElement.clientHeight - anchor.top + 10)}px`;
            scrollMenu.hidden = false;
            tools.dataset.scrollMenu = 'open';
            tool('scroll').setAttribute('aria-expanded', 'true');
            scrollMenu.querySelector('button').focus({ preventScroll: true });
        }

        function closeScrollMenu(refocus) {
            if (scrollMenu.hidden) return;
            scrollMenu.hidden = true;
            delete tools.dataset.scrollMenu;
            tool('scroll').setAttribute('aria-expanded', 'false');
            if (refocus) tool('scroll').focus({ preventScroll: true });
        }

        function startScroll(mode) {
            // iOS eğim iznini yalnız dokunuşun içinde verir; panel kapanmadan istenir.
            const permission = mode === 'tilt' ? autoscroll.requestTilt() : null;
            afterClose(() => autoscroll.open(mode, permission));
        }

        function dismissTextTools() {
            library.viewSwitch.close();
            selection.close();
            glossary.close();
            library.closeSettings();
        }

        // Aynı geçmiş kaydında araçlardan aramaya veya kitap seçimine geçilebilir.
        function finishClose() {
            window.clearTimeout(leaving);
            leaving = 0;
            overlay.classList.remove('is-closing');
            overlay.hidden = true;
            delete overlay.dataset.mode;
            results.replaceChildren();
            search.reset();
            searchSheet.hideHistory();
            searchSheet.reset();
            jump.reset();
            setJumpMode('slide');
            closeScrollMenu(false);
        }

        const panel = {
            close() {
                request++;
                opener?.focus({ preventScroll: true });
                opener = null;
                if (overlay.hidden || leaving) return;
                if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
                    finishClose();
                    return;
                }
                // Düğmeler sırayla kaybolur; panel bu süre sonunda gerçekten gizlenir.
                overlay.classList.add('is-closing');
                leaving = window.setTimeout(finishClose, LEAVE_MS);
            }
        };

        function present(sheet) {
            if (library.openSheet === sheet) return;
            autoscroll.pause();
            dismissTextTools();
            library.trackSheet(sheet);
            clock.stop();
        }

        function sheetClosed(sheet) {
            if (sheet.element?.classList.contains('book-appearance-sheet')) delete host.dataset.appearance;
            if (active && (sheet === drawer || sheet === panel)) clock.start();
        }

        async function afterClose(action) {
            const reader = library.reader;
            await library.hideSheet();
            if (active && reader === library.reader) action();
        }

        function go(here) {
            afterClose(() => {
                host.classList.remove('is-quiet');
                library.slideTo(here, () => {
                    if (book().kind !== 'kuran') {
                        return library.goToPage(here.page, here.step ? here.step - 1 : null, here.footnote);
                    }
                    return here.sure ? library.goToSure(here.sure, here.ayet) : library.goToMushafPage(here.page);
                });
            });
        }

        function setJumpMode(mode) {
            jump.dataset.mode = mode;
        }

        // Kaydırıcıdaki değeri ve yuvarlak göstergenin yerini günceller (sayfaya gitmez).
        function showJumpValue(value) {
            const min = Number(slider.min);
            const max = Number(slider.max);
            const page = Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
            slider.value = String(page);
            thumb.textContent = page;
            jump.querySelector('.book-jump-track').style.setProperty('--p', String(max > min ? (page - min) / (max - min) : 0));
        }

        function configureJump() {
            const current = book();
            const kuran = current.kind === 'kuran';
            const unit = current.unit === 'bab' ? 'bölüm' : current.unit === 'vakit' ? 'vakit' : 'sayfa';
            const min = kuran ? 1 : current.firstPage;
            const max = kuran ? mushafPageCount : current.lastPage;
            for (const field of [slider, input]) {
                field.min = String(min);
                field.max = String(max);
            }
            slider.disabled = max <= min;
            lowLabel.textContent = min;
            highLabel.textContent = max;
            rangeLabel.textContent = `${min} - ${max}`;
            const page = position().page;
            input.placeholder = String(Math.min(max, Math.max(min, Number.isFinite(page) ? page : min)));
            input.setAttribute('aria-label', `Gidilecek ${unit} (${min}–${max})`);
            slider.setAttribute('aria-label', `${unit[0].toLocaleUpperCase('tr')}${unit.slice(1)} seç`);
            showJumpValue(page);
        }

        function openPanel(mode) {
            if (!active || library.swallowPop) return;
            // Kapanış animasyonu sürerken yeniden açılırsa önce o kapanış tamamlanır.
            if (leaving) finishClose();
            if (mode === 'toc') {
                present(drawer);
                drawer.open();
                return;
            }
            if (overlay.hidden) opener = document.activeElement;
            present(panel);
            overlay.dataset.mode = mode;
            const bar = host.querySelector('.library-reader-bar');
            overlay.style.setProperty('--book-bar-bottom', `${Math.max(0, Math.round(bar.getBoundingClientRect().bottom))}px`);
            overlay.hidden = false;
            tools.hidden = !['tools', 'jump'].includes(mode);
            picker.hidden = !tools.hidden;
            if (!tools.hidden) {
                configureJump();
                // Araçlar kaydırıcıyla açılır (klavye kapalı); alt çubuktaki sayfa numarası doğrudan yazdırır.
                setJumpMode(mode === 'jump' ? 'type' : 'slide');
                (mode === 'jump' ? input : tools).focus({ preventScroll: true });
                return;
            }
            const titles = { search: 'Kitapta ara', add: 'Kitap ekle', tabs: 'Açık kitaplar' };
            picker.querySelector('strong').textContent = titles[mode];
            results.replaceChildren();
            search.hidden = mode !== 'search';
            if (mode === 'search') {
                searchSheet.reset();
                searchSheet.showHistory();
                // Arama kutusu odaksız açılır: klavye kendiliğinden gelmez, kullanıcı dokununca açılır.
                picker.focus({ preventScroll: true });
            } else {
                searchSheet.hideHistory();
                picker.focus({ preventScroll: true });
                listBooks(mode);
            }
        }

        function updateCount() {
            host.querySelector('.book-tab-count').textContent = tabs.size;
        }

        async function listBooks(mode) {
            const sequence = ++request;
            let books = [...tabs.values()];
            if (mode === 'add') {
                books = library.books;
                if (!books.length) {
                    results.textContent = 'Kitaplar aranıyor…';
                    try {
                        await library.loadList();
                        books = library.books;
                    } catch (_error) {
                        if (sequence === request) results.textContent = 'Kitap listesi alınamadı.';
                        return;
                    }
                    if (sequence !== request) return;
                    results.replaceChildren();
                }
            }
            for (const item of books) {
                const row = document.createElement('div');
                const current = item.slug === book().slug;
                const link = button(item.title, () => afterClose(() => {
                    if (!current) library.openBook(item.slug);
                }));
                if (current) link.setAttribute('aria-current', 'true');
                row.appendChild(link);
                if (!current && mode === 'tabs') {
                    const remove = button('×', () => {
                        tabs.delete(item.slug);
                        row.remove();
                        updateCount();
                    });
                    remove.setAttribute('aria-label', item.title + ' kitabını kapat');
                    row.appendChild(remove);
                }
                results.appendChild(row);
            }
            if (mode === 'tabs') results.appendChild(button('+ Kitap ekle', () => openPanel('add')));
        }

        // Yalnız kullanıcı arama yaptığında, indirilen kitaplarla da çalışan bölüm API'sini tara.
        // Sonuç sayfası dolduğunda veya panel kapandığında yeni istek gönderilmez.
        async function findText(query) {
            const sequence = ++request;
            const current = book();
            const view = host.dataset.kuranView;
            const translation = library.translationSelect.value;
            const kuran = current.kind === 'kuran';
            let from = kuran ? 1 : current.firstPage;
            const status = document.createElement('p');
            status.setAttribute('role', 'status');
            results.replaceChildren(status);
            let total = 0;
            async function more() {
                const start = total;
                status.textContent = 'Aranıyor…';
                try {
                    while (from && total - start < 30) {
                        const data = await library.loadSections(current.slug, from, kuran ? 2 : 20);
                        if (sequence !== request) return;
                        for (const section of data.sections) {
                            for (const hit of reading.matches(section, query, view, translation)) {
                                const row = button(hit.text, () => go(hit.position));
                                const label = document.createElement('small');
                                label.textContent = hit.position.sure
                                    ? `${section.title} · ${hit.position.ayet}. ayet`
                                    : reading.pageName(current, hit.position.page);
                                if (hit.position.footnote) label.textContent += ' · Hâşiye';
                                row.prepend(label);
                                results.appendChild(row);
                                total++;
                            }
                        }
                        from = data.next;
                    }
                    status.textContent = total ? `${total} sonuç` : 'Eşleşme bulunamadı.';
                } catch (_error) {
                    if (sequence !== request) return;
                    status.textContent = 'Arama tamamlanamadı.';
                }
                if (from) {
                    const next = button('Aramaya devam et', () => { next.remove(); more(); });
                    results.appendChild(next);
                }
            }
            await more();
        }

        slider.addEventListener('input', () => showJumpValue(slider.valueAsNumber));
        slider.addEventListener('change', () => {
            const page = slider.valueAsNumber;
            if (page !== position().page) go({ page });
        });
        jump.querySelector('[data-jump-keyboard]').addEventListener('click', () => {
            setJumpMode('type');
            input.focus();
        });
        jump.addEventListener('submit', event => {
            event.preventDefault();
            if (input.checkValidity()) go({ page: input.valueAsNumber });
        });
        search.addEventListener('submit', event => {
            event.preventDefault();
            const query = search.elements.query.value.trim();
            if (query.length < 2) {
                toast('En az iki karakter yazın.');
                return;
            }
            searchSheet.remember(query);
            searchSheet.hideHistory();
            // Klavye sonuçların üstünü örtmesin: Ara tuşuyla birlikte kapanır.
            search.elements.query.blur();
            findText(query);
        });
        clearSearch.addEventListener('click', () => {
            search.elements.query.value = '';
            search.elements.query.focus();
            search.dispatchEvent(new Event('input', { bubbles: true }));
        });
        search.addEventListener('reset', () => { clearSearch.hidden = true; });
        // Kutu boşaltılınca sürmekte olan arama bırakılır, son aramalar yeniden görünür.
        search.addEventListener('input', () => {
            clearSearch.hidden = !search.elements.query.value;
            if (search.elements.query.value.trim()) return;
            request++;
            results.replaceChildren();
            searchSheet.showHistory();
        });

        overlay.addEventListener('keydown', event => {
            // Esc (ve Android geri tuşu) önce Kaydır menüsünü kapatır, panel açık kalır.
            if (event.key === 'Escape' && !scrollMenu.hidden) {
                event.preventDefault();
                event.stopPropagation();
                closeScrollMenu(true);
                return;
            }
            if (event.key !== 'Tab') return;
            const focusable = [...overlay.querySelectorAll('input, button')].filter(node => node.getClientRects().length);
            const first = focusable[0];
            const last = focusable.at(-1);
            const next = event.shiftKey ? last : first;
            if (event.target === (event.shiftKey ? first : last) || !focusable.includes(event.target)) {
                event.preventDefault();
                next?.focus();
            }
        });

        function refreshGlossary() {
            if (window.getSelection()?.isCollapsed === false) {
                document.addEventListener('selectionchange', refreshGlossary, { once: true });
                return;
            }
            if (active) selection.decorate(body);
        }

        function prepareGlossary() {
            const opened = book();
            glossary.prepare()?.then(loaded => {
                if (loaded && active && opened === book()) refreshGlossary();
            });
        }

        function toggleMode(name) {
            const key = name === 'glossary' ? 'quick' : 'colors';
            const enabled = !library.settings[key];
            library.appearance.update(key, enabled);
            if (name === 'glossary') {
                if (enabled) prepareGlossary();
                selection.decorate(body);
                toast(enabled ? 'Anlamını görmek için renkli kelimeye dokunun.' : 'Hızlı lügat kapatıldı.');
            } else {
                toast(enabled ? 'Renkli cümle açıldı.' : 'Renkli cümle kapatıldı.');
            }
        }

        function closeBook() {
            if (active) tabs.delete(book().slug);
            library.back();
        }

        function handleClick(event) {
            const target = event.target;
            if (target.closest('.book-selection, .book-glossary, .book-drawer, [data-book-mark], [data-book-flag]')) return true;
            if (library.viewSwitch.handleClick(target, body)) {
                library.closeSettings();
                return true;
            }
            if (autoscroll.handleClick(target)) return true;
            if (target.closest('[data-book-back]')) {
                // Üst çubuk açık panelin üstünde kalır: önce panel kapanır, sonra kitap kapanır.
                if (library.openSheet) afterClose(closeBook);
                else closeBook();
                return true;
            }
            if (target === overlay) {
                library.hideSheet();
                return true;
            }
            const action = target.closest('[data-reader-tool]')?.dataset.readerTool;
            // Menü açıkken soluk düğmelere ya da panelin boşluğuna dokunmak yalnız menüyü kapatır.
            if (!scrollMenu.hidden && !['scroll', 'scroll-touch', 'scroll-tilt'].includes(action) && tools.contains(target)) {
                closeScrollMenu(true);
                return true;
            }
            if (action === 'close') library.hideSheet();
            else if (action === 'scroll') {
                if (scrollMenu.hidden) openScrollMenu();
                else closeScrollMenu(true);
            } else if (action === 'scroll-touch' || action === 'scroll-tilt') startScroll(action === 'scroll-tilt' ? 'tilt' : 'touch');
            else if (action === 'more') afterClose(() => {
                host.classList.remove('is-quiet');
                library.toggleSettings(true);
            });
            else if (action === 'colors' || action === 'glossary') afterClose(() => toggleMode(action));
            else if (action) openPanel(action);
            else if (target.closest('[data-book-toc]')) openPanel('toc');
            else if (target.closest('[data-book-settings]')) {
                if (library.openSheet === panel) library.hideSheet();
                autoscroll.pause();
                selection.close();
                glossary.close();
                host.classList.remove('is-quiet');
                return false;
            } else if (body.contains(target)) {
                if (window.getSelection()?.isCollapsed === false) return true;
                if (!library.settingsMenu.hidden) {
                    library.closeSettings();
                    return true;
                }
                // Kaydırırken metne dokunmak duraklatır ve çubuğu geri getirir.
                if (autoscroll.isPlaying()) {
                    autoscroll.pause();
                    return true;
                }
                if (target.closest('button, a')) return false;
                const passage = target.closest('.book-passage');
                if (passage && glossary.lookupPassage(passage)) return true;
                const word = target.closest('.book-word');
                if (word) {
                    glossary.lookup(word.textContent);
                    return true;
                }
                if (glossary.isOpen()) {
                    glossary.close();
                    return true;
                }
                if (target.closest('[data-ayah]')) return false;
                if (autoscroll.isActive()) return true;
                cancelQuiet();
                host.classList.toggle('is-quiet');
            } else return false;
            return true;
        }

        function escape() {
            if (library.viewSwitch.close()) return true;
            if (selection.isOpen()) selection.close();
            else if (glossary.isOpen()) glossary.close();
            else if (autoscroll.isActive()) autoscroll.exit();
            else if (host.classList.contains('is-quiet')) host.classList.remove('is-quiet');
            else return false;
            return true;
        }

        function storage(event) {
            if (event.key !== reading.MARKS && event.key !== null) return;
            if (drawer.isOpen()) library.hideSheet(drawer);
            selection.close();
            selection.decorate(body);
        }

        function attach() {
            if (active) return;
            active = true;
            tabs.set(book().slug, book());
            updateCount();
            refresh();
            resetScroll();
            reading.prepareColors(body);
            prepareGlossary();
            selection.attach();
            controls.hidden = false;
            clock.start();
            enableAndroidGestures();
            window.addEventListener('pageshow', enableAndroidGestures);
            window.addEventListener('pagehide', disableAndroidGestures);
            window.addEventListener('storage', storage);
            document.addEventListener('focusin', fieldFocused);
            document.addEventListener('focusout', fieldBlurred);
        }

        function detach() {
            if (!active) return;
            active = false;
            library.viewSwitch.close();
            cancelGesture();
            disableAndroidGestures();
            window.removeEventListener('pageshow', enableAndroidGestures);
            window.removeEventListener('pagehide', disableAndroidGestures);
            clock.stop();
            autoscroll.exit();
            if (library.openSheet === panel || library.openSheet === drawer) {
                library.hideSheet(library.openSheet, { passive: true });
            }
            window.removeEventListener('storage', storage);
            document.removeEventListener('focusin', fieldFocused);
            document.removeEventListener('focusout', fieldBlurred);
            document.removeEventListener('selectionchange', refreshGlossary);
            selection.detach();
            glossary.close({ immediate: true });
            cancelQuiet();
            host.classList.remove('is-quiet');
            controls.hidden = true;
            if (leaving) finishClose();
        }

        function decorate(page) {
            reading.prepareColors(page);
            selection.decorate(page);
        }

        return { attach, detach, refresh, decorate, escape, handleClick, onScroll, resetScroll, sheetClosed, openFromEdge };
    }

    window.RoTaKipBookTools = { create };
})();
