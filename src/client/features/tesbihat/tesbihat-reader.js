(function () {
    const ns = window.RoTaKipTesbihat;
    const FONT_STORAGE_KEY = 'rotakip:tesbihat-font-scale';
    const VIBRATION_STORAGE_KEY = 'rotakip:tesbihat-vibration';
    // Videolar sekmesindeki menü gizleme davranışıyla aynı eşikler (videos-tab.js).
    const CHROME_SHOW_NEAR_TOP_PX = 90;
    const CHROME_SCROLL_DELTA_PX = 8;
    const CHROME_SHOW_AFTER_UP_PX = 140;
    const CHROME_SUPPRESS_MS = 600;
    const CHROME_HIDE_QUERY = '(max-width: 1023px)';
    // Neredeyse sıfır uzunluk: yuvarlak uç sayesinde çemberin tepesinde nokta gibi görünür.
    const RING_START_PERCENT = 0.01;
    const FONT_SCALES = Object.freeze([0.85, 1, 1.15, 1.3, 1.5]);
    const SHORT_RECITATION_LENGTH = 28;
    const BOLUM_LABELS = Object.freeze({
        ana: 'Namaz Sonrası Tesbihat',
        'ozel-dua': 'Kelime-i Tevhid ve Salavât',
        esma: 'Esmâ-i Hüsnâ Duası',
        'kapanis-suresi': 'Bitiriş Sûresi'
    });
    // Bitiriş bölümünde okunan sûre vakte göre değişir.
    const KAPANIS_LABELS_BY_VAKIT = Object.freeze({
        sabah: 'Haşir Suresinin Ahiri',
        ogle: 'Fetih Suresinin Ahiri',
        ikindi: 'Nebe\' Suresinin Ahiri',
        aksam: 'Haşir Suresinin Ahiri',
        yatsi: 'Âmenerresûlu'
    });

    function getBolumLabel(bolum, vakit) {
        if (bolum === 'kapanis-suresi' && KAPANIS_LABELS_BY_VAKIT[vakit]) return KAPANIS_LABELS_BY_VAKIT[vakit];
        return BOLUM_LABELS[bolum] || bolum;
    }
    const REPEAT_BEFORE_PATTERN = /(\d+)\s*defa\s*:?\s*$/i;
    const AYAH_SPLIT_PATTERN = /(﴿[٠-٩]+﴾|\(\d+\))\s*/g;
    const ARABIC_MARKS_PATTERN = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
    const BASMALA_TEXTS = new Set(['بسم الله الرحمن الرحيم', 'Bismillâhirrahmânirrahîm.']);
    const SURAH_TITLE_PATTERN = /^(?:سورة|Sûretü)/;

    const state = {
        elements: null,
        fontIndex: 1,
        // Varsayılan açık; yalnızca kullanıcı kapattıysa 'off' saklanır.
        vibrationEnabled: true,
        chromeHidden: false,
        chromeFrame: null,
        chromeSuppressUntil: 0,
        lastScrollY: 0,
        scrollUpDistance: 0,
        documents: new Map(),
        requestSequence: 0,
        loadedKey: null
    };

    function queryElements() {
        return {
            readerView: document.querySelector('.tesbihat-view[data-view="reader"]'),
            readerTitle: document.getElementById('tesbihatReaderTitle'),
            content: document.getElementById('tesbihatReaderContent'),
            resetButton: document.getElementById('tesbihatResetCounters'),
            vibrationButton: document.getElementById('tesbihatVibrationToggle'),
            languageButtons: Array.from(document.querySelectorAll('#tesbihatLanguageSwitch [data-language]')),
            lengthButtons: Array.from(document.querySelectorAll('#tesbihatLengthSwitch [data-length]')),
            fontMenuButton: document.getElementById('tesbihatFontMenuButton'),
            fontMenu: document.getElementById('tesbihatFontMenu'),
            fontButtons: Array.from(document.querySelectorAll('#tesbihatFontMenu [data-font-step]')),
            fontLevels: Array.from(document.querySelectorAll('#tesbihatFontMenu .tesbihat-font-menu-level i'))
        };
    }

    function applyFontScale() {
        const { readerView, fontButtons, fontLevels } = state.elements;
        readerView.style.setProperty('--tesbihat-font-scale', String(FONT_SCALES[state.fontIndex]));
        fontLevels.forEach((level, index) => level.classList.toggle('is-on', index <= state.fontIndex));
        fontButtons.forEach(button => {
            const nextIndex = state.fontIndex + Number(button.dataset.fontStep);
            button.disabled = nextIndex < 0 || nextIndex >= FONT_SCALES.length;
        });
    }

    // Titreşim API'si yalnızca Android tarayıcılarında etkilidir (iOS Safari desteklemez);
    // masaüstü Chrome'da fonksiyon vardır ama donanım olmadığı için hiçbir şey yapmaz.
    function canVibrate() {
        return typeof navigator.vibrate === 'function' && window.matchMedia('(pointer: coarse)').matches;
    }

    function vibrate(pattern) {
        if (state.vibrationEnabled && canVibrate()) navigator.vibrate(pattern);
    }

    function applyVibrationState() {
        const { vibrationButton } = state.elements;
        vibrationButton.hidden = !canVibrate();
        vibrationButton.setAttribute('aria-pressed', String(state.vibrationEnabled));
        vibrationButton.classList.toggle('is-off', !state.vibrationEnabled);
        vibrationButton.title = state.vibrationEnabled ? 'Titreşim açık' : 'Titreşim kapalı';
    }

    // ---------- Üst çubuk ve alt menüyü kaydırmaya göre gizleme ----------
    // Mobil/tablette aşağı kaydırınca okuyucu çubuğu ve alt menü efektle gizlenir, yukarı kaydırınca
    // geri gelir (Videolar sekmesindeki gibi). Sayfa başında ve sayfa sonunda hep görünür.
    function setChromeHidden(hidden) {
        if (state.chromeHidden === hidden) return;
        state.chromeHidden = hidden;
        document.body.classList.toggle('tesbihat-chrome-hidden', hidden);
        state.elements.readerView.classList.toggle('is-chrome-hidden', hidden);
    }

    // Okuyucu görünürken gövdeye işaret konur (geçiş efektleri buna bağlıdır); ayrılırken menü eski haline döner.
    function setChromeEnabled(enabled) {
        document.body.classList.toggle('tesbihat-reader-active', enabled);
        if (!enabled) setChromeHidden(false);
    }

    // Görünüm değişimi ve en üste kaydırma programatik kaydırmadır; gizleme tetiklememeli.
    function resetChrome() {
        setChromeHidden(false);
        state.lastScrollY = window.scrollY;
        state.scrollUpDistance = 0;
        state.chromeSuppressUntil = performance.now() + CHROME_SUPPRESS_MS;
    }

    function isAtPageEnd(y) {
        return window.innerHeight + y >= document.documentElement.scrollHeight - 2;
    }

    // Tesbihatın sonuna gelinince 5te5 Namaz'da o vakit işaretlenebilir (shared/prayer-log.js; panelde açılır, başta kapalıdır).
    const namazTracker = window.RoTaKipPrayerLog.createTesbihatTracker(() => {
        const { readerView } = state.elements;
        return Boolean(state.loadedKey) && !readerView.hidden && readerView.isConnected && isAtPageEnd(window.scrollY);
    });

    function onChromeScroll() {
        if (state.chromeFrame !== null) return;
        state.chromeFrame = window.requestAnimationFrame(() => {
            state.chromeFrame = null;
            const { readerView, fontMenu } = state.elements;
            if (readerView.hidden || !readerView.isConnected) return;
            const y = Math.max(0, window.scrollY);
            namazTracker.update(readerView.dataset.vakit);
            // Yazı boyutu paneli açıkken, masaüstünde, sayfa başında ve sonunda çubuklar yerinde kalır.
            if (!window.matchMedia(CHROME_HIDE_QUERY).matches || !fontMenu.hidden
                || y <= CHROME_SHOW_NEAR_TOP_PX || isAtPageEnd(y)) {
                setChromeHidden(false);
                state.lastScrollY = y;
                state.scrollUpDistance = 0;
                return;
            }
            const delta = y - state.lastScrollY;
            if (Math.abs(delta) < CHROME_SCROLL_DELTA_PX) return;
            state.lastScrollY = y;
            if (delta < 0) {
                // Yukarı kayma mesafesi birikir; yeterli olunca geri gelir. Aşağı kayma sayacı sıfırlar.
                state.scrollUpDistance += -delta;
                if (state.scrollUpDistance >= CHROME_SHOW_AFTER_UP_PX) setChromeHidden(false);
            } else {
                state.scrollUpDistance = 0;
                if (performance.now() > state.chromeSuppressUntil) setChromeHidden(true);
            }
        });
    }

    function setFontMenuOpen(open) {
        const { fontMenu, fontMenuButton } = state.elements;
        fontMenu.hidden = !open;
        fontMenuButton.setAttribute('aria-expanded', String(open));
        fontMenuButton.classList.toggle('is-open', open);
    }

    function setSwitchState(buttons, key, current) {
        buttons.forEach(button => {
            const isActive = button.dataset[key] === current;
            button.classList.toggle('is-active', isActive);
            button.setAttribute('aria-pressed', String(isActive));
        });
    }

    // Dil (Türkçe/Arapça) ve uzunluk (kısa/uzun) anahtarları tür anahtarından türetilir.
    function applyTurState(tur) {
        setSwitchState(state.elements.languageButtons, 'language', tur.startsWith('arapca-') ? 'ar' : 'tr');
        setSwitchState(state.elements.lengthButtons, 'length', tur.endsWith('kisa') ? 'kisa' : 'uzun');
    }

    // Dil ya da uzunluk değiştirilir, diğeri korunur.
    function switchTur({ language, length }) {
        const { vakit, tur: currentTur } = state.elements.readerView.dataset;
        if (!vakit || !currentTur) return;
        const nextLanguage = language || (currentTur.startsWith('arapca-') ? 'ar' : 'tr');
        const nextLength = length || (currentTur.endsWith('kisa') ? 'kisa' : 'uzun');
        const tur = `${nextLanguage === 'ar' ? 'arapca-' : ''}${nextLength}`;
        if (tur === currentTur) return;
        ns.rememberTur(tur);
        ns.navigate({ view: 'reader', vakit, tur }, { replace: true });
        ns.toast(ns.TUR_LABELS[tur] || 'Tesbihat değişti');
    }

    function splitRecitation(text) {
        return String(text || '')
            .split('❁')
            .flatMap(part => part.replace(AYAH_SPLIT_PATTERN, '$1\n').split('\n'))
            .map(line => line.trim())
            .filter(Boolean);
    }

    function plainText(text) {
        return String(text || '').replace(ARABIC_MARKS_PATTERN, '').replace(/\s+/g, ' ').trim();
    }

    function decorateLine(line) {
        return window.escapeHtml(line)
            .replace(/﴿([٠-٩]+)﴾/g, '<span class="tesbihat-ayah-number">﴿$1﴾</span>')
            .replace(/﴿([^﴾٠-٩]+)﴾/g, '<span class="tesbihat-divine-name">$1</span>')
            .replace(/\((\d+)\)/g, '<span class="tesbihat-ayah-number">($1)</span>');
    }

    function createInstruction(text) {
        const element = document.createElement('p');
        const isFootnote = /^Ha[şs]iye/i.test(text);
        element.className = isFootnote ? 'tesbihat-instruction is-footnote' : 'tesbihat-instruction';
        element.textContent = text;
        return element;
    }

    function createTextBlock(text, isArabic) {
        const lines = splitRecitation(text);
        const singleLine = lines.length === 1 ? plainText(lines[0]) : '';
        const block = document.createElement('div');
        block.className = 'tesbihat-recitation';
        block.classList.toggle('is-arabic', isArabic);
        block.classList.toggle('is-basmala', BASMALA_TEXTS.has(singleLine));
        block.classList.toggle('is-surah-title', SURAH_TITLE_PATTERN.test(singleLine));
        block.lang = isArabic ? 'ar' : 'tr';
        block.dir = isArabic ? 'rtl' : 'ltr';
        block.innerHTML = lines.map(line => `<p class="tesbihat-line">${decorateLine(line)}</p>`).join('');
        if (isArabic) window.RoTaKipArabicMarks?.decorate(block);
        return block;
    }

    function createCounter(text, target, isArabic) {
        const wrapper = document.createElement('div');
        wrapper.className = 'tesbihat-counter';
        const plain = plainText(text);
        const isShort = plain.length <= SHORT_RECITATION_LENGTH && !plain.includes('❁');
        if (!isShort) wrapper.appendChild(createTextBlock(text, isArabic));

        const ring = document.createElement('button');
        ring.type = 'button';
        ring.className = 'tesbihat-ring';
        ring.dataset.count = '0';
        ring.dataset.target = String(target);
        ring.setAttribute('aria-label', `Tekrar sayacı: 0 / ${target}. Saymak için dokunun.`);
        ring.innerHTML = `
            <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
                <circle class="tesbihat-ring-track" cx="60" cy="60" r="52" />
                <circle class="tesbihat-ring-progress" cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="${RING_START_PERCENT} 100" />
            </svg>
            <span class="tesbihat-ring-inner">
                <i class="fa-solid fa-fingerprint" aria-hidden="true"></i>
                <strong><span class="tesbihat-ring-count">0</span>/${target}</strong>
            </span>
        `;

        // Kısa zikirlerde yazı sayacın üstünde, sayaç altında durur.
        if (isShort) {
            const label = document.createElement('p');
            label.className = 'tesbihat-ring-label';
            label.lang = isArabic ? 'ar' : 'tr';
            label.dir = isArabic ? 'rtl' : 'ltr';
            label.classList.toggle('is-arabic', isArabic);
            label.textContent = text;
            if (isArabic) window.RoTaKipArabicMarks?.decorate(label);
            wrapper.appendChild(label);
        }
        wrapper.appendChild(ring);
        return wrapper;
    }

    function buildCards(steps) {
        const cards = [];
        let card = null;
        let pendingRepeat = 0;
        steps.forEach(step => {
            if (step.tur === 'turkce') {
                if (!card || card.hasRecitation) {
                    card = { items: [], hasRecitation: false };
                    cards.push(card);
                }
                card.items.push({ type: 'instruction', text: step.metin });
                const match = String(step.metin).match(REPEAT_BEFORE_PATTERN);
                pendingRepeat = match ? Number(match[1]) : 0;
                return;
            }
            if (!card) {
                card = { items: [], hasRecitation: false };
                cards.push(card);
            }
            card.items.push({ type: 'recitation', text: step.metin, repeat: pendingRepeat });
            card.hasRecitation = true;
            pendingRepeat = 0;
        });
        return cards;
    }

    function groupByBolum(steps) {
        const groups = [];
        steps.forEach(step => {
            const last = groups[groups.length - 1];
            if (last && last.bolum === step.bolum) last.steps.push(step);
            else groups.push({ bolum: step.bolum, steps: [step] });
        });
        return groups;
    }

    function renderDocument(doc, vakit) {
        const isArabic = doc.tur === 'arapca-kisa' || doc.tur === 'arapca-uzun';
        const fragment = document.createDocumentFragment();
        groupByBolum(Array.isArray(doc.adimlar) ? doc.adimlar : []).forEach((group, index) => {
            if (index > 0) {
                const divider = document.createElement('div');
                divider.className = 'tesbihat-part-divider';
                divider.dataset.bolum = group.bolum;
                divider.innerHTML = `<span>${window.escapeHtml(getBolumLabel(group.bolum, vakit))}</span>`;
                fragment.appendChild(divider);
            }
            buildCards(group.steps).forEach(card => {
                const article = document.createElement('article');
                article.className = 'tesbihat-step-card';
                card.items.forEach(item => {
                    if (item.type === 'instruction') article.appendChild(createInstruction(item.text));
                    else if (item.repeat > 1) article.appendChild(createCounter(item.text, item.repeat, isArabic));
                    else article.appendChild(createTextBlock(item.text, isArabic));
                });
                fragment.appendChild(article);
            });
        });
        fragment.appendChild(window.RoTaKipPrayerLog.createMarkButton(vakit));
        state.elements.content.replaceChildren(fragment);
    }

    function renderLoading() {
        // Diğer sekmelerde olduğu gibi yer tutucu gösterilmez; içerik hazır olana kadar boş kalır.
        state.elements.content.setAttribute('aria-busy', 'true');
        state.elements.content.replaceChildren();
    }

    function renderError() {
        state.elements.content.innerHTML = `
            <div class="tesbihat-error">
                <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
                <p>Tesbihat yüklenemedi. Lütfen bağlantınızı kontrol edip tekrar deneyin.</p>
                <button type="button" class="tesbihat-retry">
                    <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Tekrar dene
                </button>
            </div>
        `;
    }

    function fetchDocument(vakit, tur) {
        // Toplu paket önceden indirilmişse (ya da önceki ziyaretten saklıysa) ağa gidilmez.
        const stored = ns.store.peek(vakit, tur);
        if (stored) return Promise.resolve(stored);
        const key = `${vakit}:${tur}`;
        if (!state.documents.has(key)) {
            const request = ns.fetchJson(`/api/tesbihat/${encodeURIComponent(vakit)}/${encodeURIComponent(tur)}`)
                .then(data => data.tesbihat)
                .catch(error => {
                    state.documents.delete(key);
                    throw error;
                });
            state.documents.set(key, request);
        }
        return state.documents.get(key);
    }

    async function loadDocument(vakit, tur) {
        const key = `${vakit}:${tur}`;
        if (state.loadedKey === key) return;
        const sequence = ++state.requestSequence;
        renderLoading();
        try {
            const doc = await fetchDocument(vakit, tur);
            if (sequence !== state.requestSequence) return;
            renderDocument(doc, vakit);
            state.loadedKey = key;
        } catch (error) {
            if (sequence !== state.requestSequence) return;
            console.warn('Tesbihat yüklenemedi:', error);
            state.loadedKey = null;
            renderError();
        } finally {
            if (sequence === state.requestSequence) state.elements.content.setAttribute('aria-busy', 'false');
        }
    }

    function updateRing(ring, count) {
        const target = Number(ring.dataset.target);
        const isComplete = count >= target;
        ring.dataset.count = String(count);
        ring.querySelector('.tesbihat-ring-count').textContent = String(count);
        ring.querySelector('.tesbihat-ring-progress')
            .setAttribute('stroke-dasharray', `${RING_START_PERCENT + Math.min(count / target, 1) * (100 - RING_START_PERCENT)} 100`);
        ring.querySelector('.tesbihat-ring-inner i').className = `fa-solid ${isComplete ? 'fa-check' : 'fa-fingerprint'}`;
        ring.classList.toggle('is-complete', isComplete);
        ring.closest('.tesbihat-step-card')?.classList.toggle('is-complete', isComplete);
        ring.setAttribute('aria-label', `Tekrar sayacı: ${count} / ${target}.${isComplete ? ' Tamamlandı.' : ' Saymak için dokunun.'}`);
    }

    function handleRingTap(ring) {
        const target = Number(ring.dataset.target);
        const current = Number(ring.dataset.count);
        if (current >= target) return;
        const count = current + 1;
        updateRing(ring, count);
        ring.classList.remove('is-pulsing');
        void ring.offsetWidth;
        ring.classList.add('is-pulsing');
        if (count === target) {
            vibrate([40, 60, 40]);
        } else {
            vibrate(12);
        }
    }

    function bindEvents() {
        const { content, resetButton, fontButtons, vibrationButton, fontMenu, fontMenuButton } = state.elements;
        fontMenuButton.addEventListener('click', () => setFontMenuOpen(fontMenu.hidden));
        window.addEventListener('scroll', onChromeScroll, { passive: true });
        // Panel, yazı boyutunu birkaç kez ayarlamak için açık kalır; dışarı dokununca ya da Esc ile kapanır.
        document.addEventListener('click', event => {
            if (fontMenu.hidden || event.target.closest('#tesbihatFontMenu, #tesbihatFontMenuButton')) return;
            setFontMenuOpen(false);
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !fontMenu.hidden) setFontMenuOpen(false);
        });
        content.addEventListener('click', event => {
            const ring = event.target.closest('.tesbihat-ring');
            if (ring) {
                handleRingTap(ring);
                return;
            }
            if (event.target.closest('.tesbihat-retry')) {
                const { vakit, tur } = state.elements.readerView.dataset;
                loadDocument(vakit, tur);
            }
        });
        resetButton.addEventListener('click', async () => {
            const rings = Array.from(content.querySelectorAll('.tesbihat-ring'));
            if (!rings.some(ring => Number(ring.dataset.count) > 0)) {
                ns.toast('Sıfırlanacak bir sayaç yok');
                return;
            }
            const confirmed = await ns.confirmDialog({
                title: 'Sayaçları Sıfırla',
                message: 'Tüm sayaçları sıfırlamak istediğinize emin misiniz?',
                confirmLabel: 'Sıfırla'
            });
            if (!confirmed) return;
            rings.forEach(ring => updateRing(ring, 0));
        });
        state.elements.languageButtons.forEach(button => {
            button.addEventListener('click', () => switchTur({ language: button.dataset.language }));
        });
        state.elements.lengthButtons.forEach(button => {
            button.addEventListener('click', () => switchTur({ length: button.dataset.length }));
        });
        vibrationButton.addEventListener('click', () => {
            state.vibrationEnabled = !state.vibrationEnabled;
            ns.writeStorage(VIBRATION_STORAGE_KEY, state.vibrationEnabled ? 'on' : 'off');
            applyVibrationState();
            vibrate(20);
        });
        fontButtons.forEach(button => {
            button.addEventListener('click', () => {
                const nextIndex = state.fontIndex + Number(button.dataset.fontStep);
                if (nextIndex < 0 || nextIndex >= FONT_SCALES.length) return;
                state.fontIndex = nextIndex;
                ns.writeStorage(FONT_STORAGE_KEY, FONT_SCALES[nextIndex]);
                applyFontScale();
            });
        });
    }

    ns.reader = {
        init() {
            state.elements = queryElements();
            const storedScale = FONT_SCALES.indexOf(Number.parseFloat(ns.readStorage(FONT_STORAGE_KEY)));
            state.fontIndex = storedScale >= 0 ? storedScale : 1;
            state.vibrationEnabled = ns.readStorage(VIBRATION_STORAGE_KEY) !== 'off';
            applyFontScale();
            applyVibrationState();
            bindEvents();
        },
        // Okuyucudan (ya da sekmeden) çıkılınca menü ve çubuk eski haline döner.
        leave() {
            if (!state.elements) return;
            setFontMenuOpen(false);
            setChromeEnabled(false);
            namazTracker.stop();
        },
        showReader(vakit, tur) {
            const meta = ns.findVakit(vakit);
            const { readerView, readerTitle } = state.elements;
            setFontMenuOpen(false);
            setChromeEnabled(true);
            resetChrome();
            readerView.dataset.vakit = vakit;
            readerView.dataset.tur = tur;
            readerTitle.textContent = `${meta.label} Tesbihatı`;
            applyTurState(tur);
            namazTracker.update(vakit);
            return loadDocument(vakit, tur);
        }
    };
})();
