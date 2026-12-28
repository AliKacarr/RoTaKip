// Aa menüsü ve Görünüm paneli aynı tercihleri düzenler.
(function () {
    'use strict';

    const themes = ['sepya', 'kagit', 'fildisi', 'acik', 'gul', 'nane', 'gri', 'gece', 'koyu', 'komur', 'siyah'];
    const layouts = {
        spacing: ['Sık', 'Orta', 'Geniş'],
        margin: ['Dar', 'Orta', 'Geniş'],
        alignment: ['Başlangıca hizala', 'İki yana yasla']
    };
    const fonts = {
        latin: {
            Lora: '"RoTaKip Reader", Georgia, serif',
            'Playfair Display': '"RoTaKip Cover", Georgia, serif',
            Inter: '"Book Inter", sans-serif',
            Montserrat: '"Book Montserrat", sans-serif',
            Poppins: '"Book Poppins", sans-serif',
            Sistem: 'system-ui, sans-serif'
        },
        arabic: {
            'Osman Taha': '"KFGQPC Uthman Taha Naskh", serif',
            Amiri: '"RoTaKip Hat", serif',
            'Noto Naskh': '"Book Naskh", serif',
            'Reem Kufi': '"Book Kufi", serif'
        }
    };
    const localFonts = {
        latin: ['Souvenir', 'Roboto', 'Bookerly', 'Baskerville', 'Times New Roman', 'Arial'],
        arabic: ['Hasenat', 'Shaikh Hamdullah', 'Islamic Font']
    };
    // Latin yazı px; Arapça yüzde olarak saklanır ve %10'luk adımlarla -3 … Normal (%100) … 10 diye gösterilir.
    const sizes = { latin: [5, 90], arabic: [70, 200] };
    const ARABIC_STEP = 10;

    function integer(value, min, max, fallback) {
        return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
    }

    // Eski kayıtlar (%60–180, ara değerler) en yakın adıma taşınır.
    function arabicSize(value, fallback) {
        if (!Number.isFinite(value) || value < 60 || value > sizes.arabic[1]) return fallback;
        return Math.max(sizes.arabic[0], Math.round(value / ARABIC_STEP) * ARABIC_STEP);
    }

    function arabicLabel(value) {
        const level = (value - 100) / ARABIC_STEP;
        return level ? String(level) : 'Normal';
    }

    function preferences(stored) {
        const data = stored || {};
        const legacy = [17, 20, 23, 26, 30][integer(data.fontIndex, 0, 4, 1)];
        const settings = {
            translation: typeof data.translation === 'string' ? data.translation : 'diyanet_vakfi',
            theme: themes.includes(data.theme) ? data.theme : 'sepya',
            latin: integer(data.latin, ...sizes.latin, legacy),
            arabic: arabicSize(data.arabic, arabicSize(data.fontIndex == null ? 100 : legacy * 5, 100)),
            latinFonts: { ...data.latinFonts },
            arabicFont: data.arabicFont || 'Osman Taha',
            colors: data.colors === true,
            media: data.media !== false,
            quick: data.quick === true,
            automatic: data.automatic !== false,
            brightness: integer(data.brightness, 5, 100, 55),
            // Kaydır'ın "Ekrana dokunarak" hızı (0,5–5).
            scrollSpeed: Number.isFinite(data.scrollSpeed) ? Math.min(5, Math.max(0.5, Math.round(data.scrollSpeed * 10) / 10)) : 1
        };
        for (const [name, choices] of Object.entries(layouts)) {
            settings[name] = integer(data[name], 0, choices.length - 1, 0);
        }
        return settings;
    }

    // Yalnızca cihazda gerçekten bulunan ek yazı tiplerini sun.
    let detection;
    function detectFonts() {
        if (!window.FontFace) return Promise.resolve();
        detection ??= Promise.all(Object.entries(localFonts).flatMap(([script, names]) => names.map(async name => {
            try {
                const face = await new FontFace(name, 'local("' + name + '")').load();
                document.fonts.add(face);
                fonts[script][name] = '"' + name + '", ' + (script === 'latin' ? fonts.latin.Lora : fonts.arabic['Osman Taha']);
            } catch (_error) { /* Bu cihazda yüklü değil. */ }
        })));
        return detection;
    }

    function create(library, save) {
        const { settings, readerSection: host, settingsMenu: menu } = library;
        const slug = () => library.reader.slug;
        const font = script => {
            const name = script === 'latin' ? settings.latinFonts[slug()] : settings.arabicFont;
            return Object.hasOwn(fonts[script], name) ? name : Object.keys(fonts[script])[0];
        };
        const pressed = (button, active) => button.setAttribute('aria-pressed', String(active));
        const checked = (button, active) => button.setAttribute('aria-checked', String(active));

        function sync(root) {
            root.querySelectorAll('[data-book-theme]').forEach(button => pressed(button, button.dataset.bookTheme === settings.theme));
            checked(root.querySelector('[data-book-colors]'), settings.colors);
            if (root === menu) return;
            for (const card of root.querySelectorAll('[data-script]')) {
                const { script } = card.dataset;
                const value = settings[script];
                card.querySelector('output').value = script === 'latin' ? value : arabicLabel(value);
                card.querySelector('select').value = font(script);
                const [min, max] = sizes[script];
                card.querySelector('[data-size="-1"]').disabled = value <= min;
                card.querySelector('[data-size="1"]').disabled = value >= max;
            }
            root.querySelectorAll('[data-layout]').forEach(group => {
                [...group.children].forEach((button, index) => pressed(button, settings[group.dataset.layout] === index));
            });
            const range = root.querySelector('input');
            range.value = settings.brightness;
            range.disabled = settings.automatic;
            checked(root.querySelector('[data-book-auto]'), settings.automatic);
            const media = root.querySelector('[data-book-media-links]');
            media.hidden = !library.media.supports(slug());
            const [label, note] = library.media.settingTexts(slug());
            const text = media.querySelector('span');
            text.firstChild.textContent = label;
            text.querySelector('small').textContent = note;
            checked(media, settings.media);
        }

        function brightness() {
            host.dataset.brightness = settings.automatic ? '0' : String(settings.brightness);
            host.style.setProperty('--book-dim', settings.automatic ? 0 : (100 - settings.brightness) * 0.008);
        }

        function apply() {
            host.dataset.theme = settings.theme;
            host.classList.toggle('is-dark', themes.indexOf(settings.theme) >= themes.indexOf('gece'));
            host.classList.toggle('has-colors', settings.colors);
            host.classList.toggle('has-glossary', settings.quick);
            host.classList.toggle('hides-media', !settings.media);
            pressed(host.querySelector('[data-reader-tool="colors"]'), settings.colors);
            pressed(host.querySelector('[data-reader-tool="glossary"]'), settings.quick);
            host.style.setProperty('--reader-font-scale', settings.latin / 20);
            host.style.setProperty('--book-arabic-size', settings.arabic / 5 + 'px');
            host.style.setProperty('--library-serif-font', fonts.latin[font('latin')]);
            host.style.setProperty('--library-arabic-font', fonts.arabic[font('arabic')]);
            host.style.setProperty('--book-leading', settings.spacing * 0.22);
            host.style.setProperty('--book-inset', ['clamp(10px, 2.6vw, 20px)', '6%', '10%'][settings.margin]);
            host.style.setProperty('--book-align', settings.alignment ? 'justify' : 'start');
            brightness();
            sync(menu);
            const panel = library.openSheet?.body?.querySelector('.book-appearance');
            if (panel) sync(panel);
        }

        function update(key, value, reflow = false) {
            settings[key] = value;
            save();
            apply();
            if (reflow) library.restoreReadingLine();
        }

        // İki parmakla yakınlaştırma: Latin yazı oranla değişir; Arapça, Latin ile aynı punto olacak şekilde (Latin 30 → 30px → %150) en yakın adıma gider.
        function scaleLimits() {
            return sizes.latin.map(value => value / settings.latin);
        }

        function resize(scale) {
            const clamp = (value, [min, max]) => Math.min(max, Math.max(min, Math.round(value)));
            const latin = clamp(settings.latin * scale, sizes.latin);
            if (latin === settings.latin) return 0;
            // Arapça yüzdesi 5'e bölünerek px olur (--book-arabic-size); Latin × 5 yüzdesi aynı punto demektir.
            settings.arabic = clamp(latin * 5 / ARABIC_STEP, sizes.arabic.map(value => value / ARABIC_STEP)) * ARABIC_STEP;
            settings.latin = latin;
            save();
            apply();
            return latin;
        }

        function fillFonts(card) {
            const { script } = card.dataset;
            const select = card.querySelector('select');
            const names = Object.keys(fonts[script]);
            for (const name of names) {
                if (![...select.options].some(option => option.value === name)) {
                    select.add(new Option(name === 'Lora' ? 'Lora (önerilen)' : name, name));
                }
            }
            select.value = font(script);
        }

        function open() {
            if (library.openSheet || library.swallowPop) return;
            library.closeSettings();
            host.querySelector('[data-book-settings]').focus({ preventScroll: true });
            const root = host.querySelector('#libraryAppearance').content.firstElementChild.cloneNode(true);
            const strip = root.querySelector('.book-swatches');
            menu.querySelectorAll('[data-book-theme]').forEach(button => strip.append(button.cloneNode(true)));
            for (const group of root.querySelectorAll('[data-layout]')) {
                for (const label of layouts[group.dataset.layout]) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.setAttribute('aria-label', label);
                    button.title = label;
                    button.append(document.createElement('span'));
                    group.append(button);
                }
            }
            const cards = root.querySelectorAll('[data-script]');
            cards.forEach(fillFonts);
            root.addEventListener('change', event => {
                const card = event.target.closest('[data-script]');
                if (!card) return;
                if (card.dataset.script === 'latin') {
                    update('latinFonts', { ...settings.latinFonts, [slug()]: event.target.value }, true);
                } else update('arabicFont', event.target.value, true);
            });
            root.querySelector('input').addEventListener('input', event => {
                settings.brightness = event.target.valueAsNumber;
                brightness();
                save();
            });
            sync(root);
            library.openLibrarySheet({
                title: 'Görünüm', className: 'book-appearance-sheet', backdropClassName: 'book-appearance-backdrop',
                content: root
            });
            host.dataset.appearance = 'open';
            const selected = strip.querySelector('[aria-pressed="true"]');
            strip.scrollLeft = selected.offsetLeft - (strip.clientWidth - selected.offsetWidth) / 2;
            detectFonts().then(() => {
                if (root.isConnected) cards.forEach(fillFonts);
            });
        }

        function handleClick(target) {
            const button = target.closest('button');
            if (!button) return false;
            const { bookTheme, size } = button.dataset;
            const group = button.closest('[data-layout]');
            if (bookTheme) update('theme', bookTheme);
            else if (button.matches('[data-book-appearance]')) open();
            else if (button.matches('[data-book-colors]')) update('colors', !settings.colors);
            else if (button.matches('[data-book-media-links]')) update('media', !settings.media, true);
            else if (button.matches('[data-book-auto]')) update('automatic', !settings.automatic);
            else if (group) update(group.dataset.layout, [...group.children].indexOf(button), true);
            else if (size) {
                const { script } = button.closest('[data-script]').dataset;
                const [min, max] = sizes[script];
                const next = settings[script] + Number(size) * (script === 'latin' ? 1 : ARABIC_STEP);
                update(script, Math.min(max, Math.max(min, next)), true);
            } else return false;
            return true;
        }

        if (Object.values(settings.latinFonts).some(name => localFonts.latin.includes(name))
            || localFonts.arabic.includes(settings.arabicFont)) detectFonts().then(apply);
        return { apply, update, handleClick, resize, scaleLimits };
    }

    window.RoTaKipBookAppearance = { create, preferences };
})();
