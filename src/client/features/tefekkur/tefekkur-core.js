// Tefekkür sekmesinin ad alanı ve ortak arayüz yardımcıları (fetchJson, depolama, toast, alttan açılan sayfa, onay
// penceresi).
(function () {
    const ns = window.RoTaKipTefekkur = window.RoTaKipTefekkur || {};

    // Ana listedeki bölümler. `kind` hangi görünümün açılacağını belirler:
    //  - slides: kaydırmalı okuyucu (`modes` varsa başlıkta Metin / Resim anahtarı çıkar)
    //  - radio / ilahi / kuran: kendi görünümleri
    //  - seri: sırayla izlenen video serisi (tefekkur-seri.js); videoları public/video-serileri.json dosyasında aynı anahtardadır.
    //    `tur: 'podcast'` aynı sayfada Spotify'dan dinlenir; bölümleri /api/tefekkur/podcast adresinden gelir.
    //    `tur: 'esma'` Esmaül Hüsna videolarıdır; public/esma-videolari.json dosyasındadır (kartları `esma` bölümünde okunur)
    //    `tur: 'riyaz'` Riyazüs Salihin dersleridir; public/riyazus-salihin.json dosyasındadır
    //  - seriler: birkaç serinin sekmeyle değiştiği tek sayfa (Dinle › 40'lar); `?mod=` açık olan seridir. Bölümleri /api/tefekkur/40lar
    //    adresinden gelir (public/40lar.json ve kanalda sonradan çıkanlar). Dinle › Asr-ı Saadet'in iki sekmesi aynı bölümlerdir
    //    (public/asr-i-saadet.json): `canli` saate bağlı ortak yayın (tefekkur-yayin.js), `bolumler` seçerek dinleme. İzle › Siyer'in
    //    sekmeleri Siyer ve Dört Halife'dir (public/video-serileri.json)
    //  - canli: canlı yayınlar (tefekkur-canli.js); `?mod=` gösterilen yayındır, video kimlikleri /api/tefekkur/canli adresinden gelir
    //  - iman: İmanın Şartları; `?mod=` yoksa altı şarttan birinin seçildiği sayfa (tefekkur-iman.js), varsa o şartın videoları
    //    seri sayfasında açılır (public/iman-sartlari.json, `iman-<şart>`)
    //  - risale: sesli kitaplar; `?mod=` yoksa kitap listesi (tefekkur-risale.js), varsa o kitap seri sayfasında açılır.
    //    `?mod=canli` bütün kitapların sırayla okunduğu canlı yayındır. Kitap adresleri Kitaplık'takilerle aynıdır; bölümleri public/risale-dinle.json dosyasında `risale-<kitap>` anahtarındadır
    //  - belgesel: Yaratılış Mucizeleri; konularına göre belgesel ve kısa video grupları. `?mod=` yoksa grup listesi (tefekkur-belgesel.js), varsa o grup seri
    //    sayfasında açılır. Videoları public/belgeseller.json dosyasında `belgesel-<grup>` anahtarındadır
    //  - pencereler: Kâinat Kitabı; Otuz Üç Pencere. `?mod=` yoksa pencerelerin listesi, varsa o pencerenin metni (tefekkur-pencere.js,
    //    public/otuz-uc-pencere.json). `mod=dersler` ders videolarını seri sayfasında açar (`pencere-dersler`)
    //  - anlik: üst çubuktaki Anlık Tefekkür (tefekkur-anlik.js, public/anlik-tefekkur.json); ana listede kutusu yoktur
    //  - saved: okuyucuda yıldızla kaydedilenlerin listesi (tefekkur-favorites.js)
    ns.SECTIONS = Object.freeze({
        'kainat-kitabi': {
            label: 'Kâinat Kitabı',
            kind: 'pencereler',
            dersler: Object.freeze({ dersler: 'Pencere Dersleri' })
        },
        ayet: {
            label: 'Ayet',
            kind: 'slides',
            source: { type: 'text', category: 'ayet' },
            emptyMessage: 'Henüz ayet eklenmedi.'
        },
        hadis: {
            label: 'Hadis',
            kind: 'slides',
            source: { type: 'text', category: 'hadis' },
            emptyMessage: 'Henüz hadis eklenmedi.'
        },
        dua: {
            label: 'Dua',
            kind: 'slides',
            source: { type: 'text', category: 'dua' },
            emptyMessage: 'Henüz dua eklenmedi.'
        },
        risale: {
            label: 'Risale-i Nur',
            kind: 'slides',
            defaultMode: 'metin',
            modes: {
                metin: { label: 'Metin', icon: 'fa-solid fa-align-left', source: { type: 'text', category: 'risale' }, emptyMessage: 'Henüz Risale-i Nur metni eklenmedi.' },
                resim: { label: 'Resim', icon: 'fa-regular fa-image', source: { type: 'image', category: 'risale' }, emptyMessage: 'Henüz Risale-i Nur görseli eklenmedi.' }
            }
        },
        esma: {
            label: 'Esmaül Hüsna',
            kind: 'slides',
            source: { type: 'esma' },
            chip: 'index',
            emptyMessage: 'Esmaül Hüsna listesi yüklenemedi.'
        },
        // `sekmeler`: sayfanın sekmeleri; `canli` seri görünümünde (tefekkur-seri.js), ötekiler Kur'an'ın kendi görünümündedir.
        kuran: {
            label: 'Kur\'an-ı Kerim',
            kind: 'kuran',
            sekmeler: Object.freeze({ canli: 'Canlı yayın', sure: 'Sureler', cuz: 'Cüzler', kayitli: 'Kaydedilenler' })
        },
        ilahi: { label: 'İlahiler', kind: 'ilahi' },
        'kuran-radyo': { label: 'Diyanet Kur\'an Radyo', kind: 'radio', icon: 'fa-solid fa-tower-broadcast' },
        'risalet-radyo': { label: 'Diyanet Risalet Radyo', kind: 'radio', icon: 'fa-solid fa-radio' },
        'asr-i-saadet': {
            label: 'Asr-ı Saadet',
            kind: 'seriler',
            seriler: Object.freeze({ canli: 'Canlı yayın', bolumler: 'Bölümler' })
        },
        podcast: { label: 'Ateizm Fikrine Cevaplar', kind: 'seri', tur: 'podcast' },
        '40lar': {
            label: '40\'lar',
            kind: 'seriler',
            seriler: Object.freeze({ '40-hadis': '40 Hadis', '40-hadise': '40 Hadise', '40-oncu': '40 Öncü' })
        },
        'risale-dinle': {
            label: 'Risale-i Nur',
            kind: 'risale',
            kitaplar: Object.freeze({
                sozler: 'Sözler',
                mektubat: 'Mektubat',
                lemalar: 'Lem\'alar',
                sualar: 'Şualar',
                'mesnevi-i-nuriye': 'Mesnevî-i Nuriye',
                'isaratul-icaz': 'İşaratü\'l-İ\'caz',
                'barla-lahikasi': 'Barla Lâhikası',
                'kastamonu-lahikasi': 'Kastamonu Lâhikası',
                'emirdag-lahikasi-1': 'Emirdağ Lâhikası 1',
                'emirdag-lahikasi-2': 'Emirdağ Lâhikası 2',
                'sikke-i-tasdik-i-gaybi': 'Sikke-i Tasdik-i Gaybî',
                'tarihce-i-hayat': 'Tarihçe-i Hayat',
                'asa-yi-musa': 'Asâ-yı Mûsa',
                'iman-ve-kufur-muvazeneleri': 'İman ve Küfür Muvazeneleri',
                muhakemat: 'Muhakemat'
            })
        },
        'esma-izle': { label: 'Esmaül Hüsna', kind: 'seri', tur: 'esma' },
        siyer: {
            label: 'Siyer',
            kind: 'seriler',
            seriler: Object.freeze({ siyer: 'Peygamberimiz (a.s.m.)', 'dort-halife': 'Dört Halife' })
        },
        'riyazus-salihin': { label: 'Riyazüs Salihin', kind: 'seri', tur: 'riyaz' },
        'kirmizi-asa': { label: 'Kırmızı Asa', kind: 'seri' },
        'iman-sartlari': {
            label: 'İmanın Şartları',
            kind: 'iman',
            sartlar: Object.freeze({
                allah: 'Allah\'a İman',
                melekler: 'Meleklere İman',
                kitaplar: 'Kitaplara İman',
                peygamberler: 'Peygamberlere İman',
                ahiret: 'Ahirete İman',
                kader: 'Kadere İman'
            })
        },
        belgesel: {
            label: 'Yaratılış Mucizeleri',
            kind: 'belgesel',
            // Grup listesinin üstündeki süzme düğmeleri ("Tümü"den sonra); grupların sırası `gruplar` ile aynıdır.
            basliklar: Object.freeze([
                { baslik: 'Kâinat', gruplar: ['alemdeki-mucizeler', 'uzay', 'evren-ve-dunya', 'turlerin-izinde', 'antarktika'] },
                { baslik: 'İnsan', gruplar: ['insandaki-mucizeler'] },
                { baslik: 'Hayvanlar', gruplar: ['hayvanlardaki-mucizeler', 'yok-olmadan-kesfet', 'deniz', 'leylekler', 'afrika', 'yaban-hayvanlari', 'bukalemun', 'sincaplar', 'karda-hayat', 'suyun-izinde', 'kucuk-akbaba'] },
                { baslik: 'Bitkiler', gruplar: ['bitkilerdeki-mucizeler', 'ari-orkideleri'] }
            ]),
            gruplar: Object.freeze({
                'alemdeki-mucizeler': 'Âlemdeki Mucizeler',
                uzay: 'Uzayın Bilinmeyenleri',
                'evren-ve-dunya': 'Evren ve Dünya',
                'turlerin-izinde': 'Türlerin İzinde',
                antarktika: 'Antarktika',
                'insandaki-mucizeler': 'İnsandaki Mucizeler',
                'hayvanlardaki-mucizeler': 'Hayvanlardaki Mucizeler',
                'yok-olmadan-kesfet': 'Yok Olmadan Keşfet',
                deniz: 'Denizin Derinlikleri',
                leylekler: 'Leylekler',
                afrika: 'Afrika\'nın Canlıları',
                'yaban-hayvanlari': 'Anadolu\'nun Yaban Hayvanları',
                bukalemun: 'Bukalemun',
                sincaplar: 'Sincaplar',
                'karda-hayat': 'Karda Hayat',
                'suyun-izinde': 'Suyun İzinde',
                'kucuk-akbaba': 'Küçük Akbaba',
                'bitkilerdeki-mucizeler': 'Bitkilerdeki Mucizeler',
                'ari-orkideleri': 'Arı Orkideleri'
            })
        },
        'mekke-medine': {
            label: 'Mekke ve Medine',
            kind: 'canli',
            yayinlar: Object.freeze({
                mekke: { ad: 'Mescid-i Haram', sehir: 'Mekke', kanal: 'Suudi Arabistan Kur\'an-ı Kerim Kanalı' },
                medine: { ad: 'Mescid-i Nebevî', sehir: 'Medine', kanal: 'Suudi Arabistan Sünnet-i Nebeviyye Kanalı' }
            })
        },
        'nur-penceresi': { label: 'Nur Penceresi', kind: 'nur' },
        'anlik-tefekkur': { label: 'Anlık Tefekkür', kind: 'anlik' },
        kaydedilenler: { label: 'Kaydedilenler', kind: 'saved' }
    });

    ns.findSection = function findSection(key) {
        return typeof key === 'string' && Object.hasOwn(ns.SECTIONS, key) ? ns.SECTIONS[key] : null;
    };

    ns.findMode = function findMode(section, mode) {
        if (!section?.modes || typeof mode !== 'string' || !Object.hasOwn(section.modes, mode)) return null;
        return section.modes[mode];
    };

    ns.fetchJson = async function fetchJson(url) {
        let response;
        try {
            response = await fetch(url, { headers: { Accept: 'application/json' } });
        } catch (error) {
            throw new Error(navigator.onLine === false
                ? 'İnternet bağlantısı yok.'
                : 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.', { cause: error });
        }
        const data = await response.json().catch(() => null);
        if (!response.ok || !data || data.success === false) {
            throw new Error(data?.message || 'İçerik yüklenemedi.');
        }
        return data;
    };

    ns.readStorage = function readStorage(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (_error) {
            return null;
        }
    };

    ns.writeStorage = function writeStorage(key, value) {
        try {
            window.localStorage.setItem(key, String(value));
        } catch (_error) {
            // Gizli sekme gibi depolamanın kapalı olduğu durumlarda tercih hatırlanmaz.
        }
    };

    // `action` ({ label, onClick }) verilirse bildirimin içine bir düğme konur (örn. "Geri al") ve bildirim daha uzun kalır.
    ns.toast = function toast(message, tone = 'success', action = null) {
        document.querySelector('.share-toast')?.remove();
        const element = document.createElement('div');
        element.className = `share-toast share-${tone}`;
        element.setAttribute('role', 'status');
        const text = document.createElement('span');
        text.textContent = message;
        element.appendChild(text);
        let hideTimer = 0;
        const dismiss = () => {
            window.clearTimeout(hideTimer);
            element.classList.add('share-hide');
            window.setTimeout(() => element.remove(), 300);
        };
        if (action) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'share-toast-action';
            button.textContent = action.label;
            button.addEventListener('click', () => {
                dismiss();
                action.onClick();
            });
            element.appendChild(button);
        }
        document.body.appendChild(element);
        hideTimer = window.setTimeout(dismiss, action ? 5000 : tone === 'error' ? 4000 : 2200);
    };

    // "ER-RAHMAN" → "Er-Rahman", "ZÜ'L-CELALİ VE'L-İKRAM" → "Zü'l-Celali ve'l-İkram"
    ns.toTitleCaseTr = function toTitleCaseTr(value) {
        return String(value || '')
            .toLocaleLowerCase('tr-TR')
            .replace(/(^|[\s-])(\S)/g, (_match, separator, letter) => separator + letter.toLocaleUpperCase('tr-TR'))
            .replace(/(\s)Ve'l-/g, '$1ve\'l-');
    };

    // Titreşim API'si yalnızca Android tarayıcılarında etkilidir (iOS Safari desteklemez).
    ns.canVibrate = function canVibrate() {
        return typeof navigator.vibrate === 'function' && window.matchMedia('(pointer: coarse)').matches;
    };

    ns.prefersReducedMotion = function prefersReducedMotion() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    };

    // Kapak ve küçük resimler parça parça ya da birden belirmesin: `tefekkur-fade` resmi inene kadar gizler, inince
    // yumuşakça açar. Daha önce inmiş adres baştan `is-loaded` alır; liste yeniden çizilince resimler yanıp sönmez.
    const loadedImages = new Set();
    ns.fadeClass = src => (loadedImages.has(src) ? 'tefekkur-fade is-loaded' : 'tefekkur-fade');
    ns.markImageLoaded = src => loadedImages.add(src);

    // Kaptaki resimleri izler (`load` ve `error` kabarcıklanmaz, yakalama aşamasında dinlenir). Sayfa ve pencereler
    // (openSheet) kendiliğinden izlenir.
    ns.revealImages = function revealImages(container) {
        container.addEventListener('error', event => {
            if (event.target.tagName === 'IMG') event.target.classList.add('is-failed');
        }, true);
        container.addEventListener('load', event => {
            const image = event.target;
            if (image.tagName !== 'IMG') return;
            loadedImages.add(image.getAttribute('src'));
            image.classList.remove('is-failed');
            if (image.classList.contains('is-loaded')) return;
            image.classList.add('is-loaded');
            if (!image.classList.contains('tefekkur-fade') || ns.prefersReducedMotion() || typeof image.animate !== 'function') return;
            image.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
        }, true);
    };

    ns.copyText = async function copyText(text) {
        if (navigator.clipboard?.writeText && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return;
        }
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        if (!copied) throw new Error('Kopyalama desteklenmiyor');
    };

    const SHEET_MOBILE_QUERY = '(max-width: 768px)';
    const SHEET_DRAG_CLOSE_RATIO = 0.3;
    const SHEET_DRAG_CLOSE_MIN = 90;
    const SHEET_FLING_VELOCITY = 0.6;
    const SHEET_SETTLE_MS = 200;

    // Telefonda alttan açılan pencere tutamaçtan ya da başlığından aşağı çekilerek kapatılır: yeterince
    // aşağı inmişse ya da hızlı çekilmişse kapanır, değilse yerine döner. Düğmelere dokunmak etkilenmez.
    function bindSheetDrag(backdrop, sheet, close) {
        const mobile = window.matchMedia(SHEET_MOBILE_QUERY);
        let drag = null;

        function setOffset(offset) {
            sheet.style.transform = offset > 0 ? `translateY(${offset}px)` : '';
            backdrop.style.background = `rgba(15, 23, 42, ${(0.55 * (1 - Math.min(1, offset / (sheet.offsetHeight || 1)))).toFixed(3)})`;
        }

        function settle(offset, closing) {
            sheet.style.transition = `transform ${SHEET_SETTLE_MS}ms ease-out`;
            backdrop.style.transition = `background ${SHEET_SETTLE_MS}ms ease-out`;
            if (closing) {
                setOffset(sheet.offsetHeight);
                window.setTimeout(() => close(), SHEET_SETTLE_MS);
                return;
            }
            setOffset(offset);
            window.setTimeout(() => {
                sheet.style.transition = '';
                sheet.style.transform = '';
                backdrop.style.transition = '';
                backdrop.style.background = '';
            }, SHEET_SETTLE_MS);
        }

        function onDown(event) {
            if (drag || !mobile.matches || event.button > 0 || event.target.closest('button, a')) return;
            drag = { id: event.pointerId, grip: event.currentTarget, startY: event.clientY, offset: 0, lastY: event.clientY, lastTime: event.timeStamp, velocity: 0 };
            drag.grip.setPointerCapture(event.pointerId);
            sheet.style.animation = 'none';
            sheet.style.transition = 'none';
        }

        function onMove(event) {
            if (!drag || event.pointerId !== drag.id) return;
            drag.offset = Math.max(0, event.clientY - drag.startY);
            const elapsed = event.timeStamp - drag.lastTime;
            if (elapsed > 0) drag.velocity = (event.clientY - drag.lastY) / elapsed;
            drag.lastY = event.clientY;
            drag.lastTime = event.timeStamp;
            setOffset(drag.offset);
        }

        function onEnd(event) {
            if (!drag || event.pointerId !== drag.id) return;
            const { offset, velocity } = drag;
            drag = null;
            const far = offset > Math.max(SHEET_DRAG_CLOSE_MIN, sheet.offsetHeight * SHEET_DRAG_CLOSE_RATIO);
            const fling = offset > 20 && velocity > SHEET_FLING_VELOCITY;
            const closing = event.type === 'pointerup' && (far || fling);
            if (closing && ns.prefersReducedMotion()) {
                close();
                return;
            }
            settle(0, closing);
        }

        sheet.querySelectorAll('.tefekkur-sheet-handle, .tefekkur-sheet-header').forEach(grip => {
            grip.addEventListener('pointerdown', onDown);
            grip.addEventListener('pointermove', onMove);
            grip.addEventListener('pointerup', onEnd);
            grip.addEventListener('pointercancel', onEnd);
        });
    }

    // Pencereler sekme görünümünün dışında (body) açılır: sekme geçiş animasyonu
    // `position: fixed` öğelerin konumunu bozar. Odak pencere içinde tutulur, Esc kapatır.
    ns.openSheet = function openSheet({ title, titleIcon = '', className = '', render, onClose, labelId = 'tefekkurSheetTitle' }) {
        const previousFocus = document.activeElement;
        const backdrop = document.createElement('div');
        backdrop.className = 'tefekkur-sheet-backdrop';
        backdrop.innerHTML = `
            <div class="tefekkur-sheet ${className}" role="dialog" aria-modal="true" aria-labelledby="${labelId}">
                <span class="tefekkur-sheet-handle" aria-hidden="true"></span>
                <div class="tefekkur-sheet-header">
                    <h2 id="${labelId}">${titleIcon ? `<i class="${window.escapeHtml(titleIcon)}" aria-hidden="true"></i>` : ''}${window.escapeHtml(title)}</h2>
                    <button type="button" class="tefekkur-sheet-close" data-sheet-close aria-label="Kapat"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                </div>
                <div class="tefekkur-sheet-body"></div>
            </div>
        `;
        const sheet = backdrop.querySelector('.tefekkur-sheet');
        const body = backdrop.querySelector('.tefekkur-sheet-body');
        let closed = false;

        function close(result) {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKeyDown, true);
            backdrop.remove();
            if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus({ preventScroll: true });
            if (typeof onClose === 'function') onClose(result);
        }

        function onKeyDown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
                return;
            }
            if (event.key !== 'Tab') return;
            const focusable = Array.from(sheet.querySelectorAll('button:not([disabled]), [href], input:not([disabled])'));
            if (focusable.length === 0) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }

        backdrop.addEventListener('click', event => {
            if (event.target === backdrop || event.target.closest('[data-sheet-close]')) close();
        });
        document.addEventListener('keydown', onKeyDown, true);
        bindSheetDrag(backdrop, sheet, close);
        ns.revealImages(backdrop);
        render(body, close);
        document.body.appendChild(backdrop);
        (sheet.querySelector('[data-autofocus]') || sheet.querySelector('[data-sheet-close]')).focus({ preventScroll: true });
        return close;
    };

    ns.confirmDialog = function confirmDialog({ title, message, confirmLabel, cancelLabel = 'Vazgeç' }) {
        return new Promise(resolve => {
            let result = false;
            ns.openSheet({
                title,
                className: 'is-confirm',
                labelId: 'tefekkurConfirmTitle',
                onClose: () => resolve(result),
                render(body, close) {
                    body.innerHTML = `
                        <p class="tefekkur-sheet-message">${window.escapeHtml(message)}</p>
                        <div class="tefekkur-sheet-actions">
                            <button type="button" data-autofocus data-confirm-cancel>${window.escapeHtml(cancelLabel)}</button>
                            <button type="button" class="is-danger" data-confirm-ok>${window.escapeHtml(confirmLabel)}</button>
                        </div>
                    `;
                    body.querySelector('[data-confirm-cancel]').addEventListener('click', () => close());
                    body.querySelector('[data-confirm-ok]').addEventListener('click', () => {
                        result = true;
                        close();
                    });
                }
            });
        });
    };
})();
