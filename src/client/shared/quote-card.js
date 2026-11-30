// Ayet, hadis, dua, Risale-i Nur ve Esmaül Hüsna metinlerini paylaşılabilir bir görsele çizer.
// Tefekkür okuyucusu ve Tesbihat'taki "Günün Ayeti" kartı kullanır; iki pakette de yer alır, ikinci kopya
// kendini atlar. Arapça şekillendirmesini tarayıcının kendi metin motoru yapar (html2canvas gerekmez);
// arka plan sahneleri de kodla çizildiği için internetsiz çalışır.
//
// `render(item, label, fileName)` eski varsayılan kartı (krem, çerçeveli, boyu metne göre) üretir.
// Paylaşım penceresi (share-studio.js) `draw(item, label, options)` ile ayarlı görseli çizer:
//   format: dikey | kare | yatay | otomatik | orijinal (yalnız resimler)
//   font / scale: Türkçe yazı tipi (FONTS) ve boyut çarpanı,  arabicFont / arabicScale: Arapça (ARABIC_FONTS)
//   align: center | left,  decor: çerçeve ve süs,  showLabel: bölüm adı
//   highlights: vurgulanan kelimelerin `tokenize(item.text)` sırası (kalın ve vurgu renginde çizilir)
//   background: theme:<ad> | color:<#rrggbb> | scene:<ad> | picture:<ad> | photo | blur
//   dim: resim arka planlarında karartma (0–1),  photo: kullanıcının seçtiği resim (canvas/img)
// Yazı tipleri sitede barındırılır (public/fonts/share, OFL; font-licenses.txt) ve yalnız seçilince yüklenir.
(function () {
    if (window.RoTaKipQuoteCard) return;

    const SERIF = 'Georgia, "Times New Roman", "Noto Serif", serif';
    const LATIN_RANGE = 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
    const LATIN_EXT_RANGE = 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF';
    // Sabit boyutlu formatlarda metin sığmazsa yazı en fazla bu orana kadar küçültülür.
    const MIN_FIT_SCALE = 0.3;

    // textScale: formatın temel yazı büyüklüğü (uzun dikey görselde kısa metin küçük kalmasın).
    const FORMATS = Object.freeze({
        dikey: { label: 'Dikey', hint: '9:16', width: 1080, height: 1920, padX: 130, padY: 250, imagePadX: 80, imagePadY: 220, textScale: 1.3 },
        kare: { label: 'Kare', hint: '1:1', width: 1080, height: 1080, padX: 140, padY: 140, imagePadX: 70, imagePadY: 70, textScale: 1 },
        yatay: { label: 'Yatay', hint: '16:9', width: 1920, height: 1080, padX: 240, padY: 130, imagePadX: 120, imagePadY: 70, textScale: 1.1 },
        otomatik: { label: 'Otomatik', hint: 'Uzun', width: 1080, height: 0, padX: 150, padY: 150, textScale: 1, textOnly: true },
        orijinal: { label: 'Orijinal', hint: 'Resim', width: 0, height: 0, padX: 0, padY: 0, textScale: 1, imageOnly: true }
    });

    // Türkçe yazı tipleri. `face` + `file`: public/fonts/share/<file>-<latin|latin-ext>-<400|700>.woff2
    const FONTS = Object.freeze({
        poppins: { label: 'Poppins', group: 'sans', face: 'RTK Poppins', file: 'poppins', fallback: 'sans-serif' },
        inter: { label: 'Inter', group: 'sans', face: 'RTK Inter', file: 'inter', fallback: 'sans-serif' },
        montserrat: { label: 'Montserrat', group: 'sans', face: 'RTK Montserrat', file: 'montserrat', fallback: 'sans-serif', size: 0.95 },
        klasik: { label: 'Georgia', group: 'serif', family: SERIF },
        lora: { label: 'Lora', group: 'serif', face: 'RTK Lora', file: 'lora', fallback: 'Georgia, serif' },
        playfair: { label: 'Playfair Display', group: 'serif', face: 'RTK Playfair', file: 'playfair-display', fallback: 'Georgia, serif' },
        dancing: { label: 'Dancing Script', group: 'script', face: 'RTK Dancing', file: 'dancing-script', fallback: 'cursive', size: 1.14 },
        daktilo: { label: 'Courier', group: 'mono', family: '"Courier New", Courier, "Cutive Mono", monospace', size: 0.9 }
    });
    const FONT_GROUPS = Object.freeze({ sans: 'Sans', serif: 'Serif', script: 'El yazısı', mono: 'Daktilo' });
    // Eski kayıtlı seçimler (ilk sürüm) yenilerine eşlenir.
    const FONT_ALIASES = Object.freeze({ modern: 'poppins', zarif: 'lora', el: 'dancing' });

    // Arapça yazı tipleri (yalnız normal kalınlık). lineHeight: satır yüksekliği / yazı boyutu.
    const ARABIC_FONTS = Object.freeze({
        uthman: { label: 'Uthman Taha', note: 'Mushaf hattı', face: 'RTK Uthman', src: '/fonts/uthman-taha-naskh-regular.ttf', lineHeight: 1.68 },
        amiri: { label: 'Amiri', note: 'Klasik nesih', face: 'RTK Amiri', src: '/fonts/share/amiri-arabic-400.woff2', lineHeight: 1.75 },
        naskh: { label: 'Noto Naskh', note: 'Sade nesih', face: 'RTK Naskh', src: '/fonts/share/noto-naskh-arabic-arabic-400.woff2', lineHeight: 1.65 },
        kufi: { label: 'Reem Kufi', note: 'Kûfî', face: 'RTK Kufi', src: '/fonts/share/reem-kufi-arabic-400.woff2', lineHeight: 1.5 }
    });
    const ARABIC_FALLBACK = '"KFGQPC Uthman Taha Naskh", "Amiri", "Noto Naskh Arabic", "Traditional Arabic", serif';

    // Düz renk temaları: zemin geçişi ve üstüne gelen yazı renkleri.
    const THEMES = Object.freeze({
        krem: { label: 'Krem', colors: ['#fffaf2', '#fdeedd'], ink: '#2a1f17', body: '#3d3128', muted: '#8b7460', accent: '#ff6b33' },
        beyaz: { label: 'Beyaz', colors: ['#ffffff', '#f1f3f6'], ink: '#111827', body: '#1f2937', muted: '#6b7280', accent: '#0f8a5f' },
        kum: { label: 'Kum', colors: ['#f8eedb', '#e8d2a9'], ink: '#3a2a14', body: '#4a3820', muted: '#86683f', accent: '#a86f1d' },
        gul: { label: 'Gül', colors: ['#fff1f4', '#f8d3de'], ink: '#4a1d2b', body: '#5a2a39', muted: '#9a5b6d', accent: '#d1426a' },
        lavanta: { label: 'Lavanta', colors: ['#f6f1fd', '#e0d3f4'], ink: '#2e1a47', body: '#3d2a59', muted: '#7a6597', accent: '#8a46bc' },
        gok: { label: 'Gök', colors: ['#eef6ff', '#d0e4f9'], ink: '#10284a', body: '#1e3a5f', muted: '#5b7699', accent: '#2b67c4' },
        zumrut: { label: 'Zümrüt', colors: ['#0f4a3a', '#06261d'], ink: '#fbf6e6', body: '#eee6cf', muted: '#b9cbb5', accent: '#d9b44a' },
        gece: { label: 'Gece', colors: ['#1f2a4d', '#0a0f1f'], ink: '#fdf6e3', body: '#ece4cf', muted: '#aab3c8', accent: '#e8c26a' },
        bordo: { label: 'Bordo', colors: ['#651a28', '#2e0a10'], ink: '#fff5ea', body: '#f3e2d3', muted: '#d6b2a4', accent: '#f0b35a' },
        siyah: { label: 'Siyah', colors: ['#262626', '#050505'], ink: '#ffffff', body: '#ececec', muted: '#a8a8a8', accent: '#d4af37' }
    });

    // Resim arka planlarında yazı rengi, zeminin parlaklığına göre bu iki takımdan biri olur.
    const LIGHT_TEXT = Object.freeze({ ink: '#ffffff', body: '#fbf8f2', muted: '#e6e0d6', accent: '#f7cf7a', shadow: 'rgba(0, 0, 0, 0.55)' });
    const DARK_TEXT = Object.freeze({ ink: '#1b130d', body: '#2a1f17', muted: '#5a4636', accent: '#b4441f', shadow: 'rgba(255, 255, 255, 0.6)' });

    // Hazır arka plan fotoğrafları (public/images/share-backgrounds/<grup>-<n>.webp, 1080x1920; önizleme
    // <grup>-<n>-thumb.webp). Unsplash lisanslı; fotoğrafçı ve kaynak credits.json'dadır.
    // Sıra pencerede gösterim sırasıdır; `count` klasördeki dosya sayısıyla aynı tutulur.
    const PICTURE_GROUPS = Object.freeze([
        { key: 'gece', label: 'Uzay', count: 8 },
        { key: 'gokyuzu', label: 'Gökyüzü', count: 8 },
        { key: 'deniz', label: 'Deniz', count: 8 },
        { key: 'doga', label: 'Doğa', count: 8 },
        { key: 'daglar', label: 'Dağlar', count: 8 },
        { key: 'kis', label: 'Kış', count: 6 },
        { key: 'col', label: 'Çöl ve Kanyon', count: 8 },
        { key: 'sis', label: 'Sis ve Huzur', count: 6 },
        { key: 'cicek', label: 'Çiçekler', count: 6 },
        { key: 'zemin', label: 'Açık zeminler', count: 0 }
    ]);

    const PICTURES = Object.freeze({
        ...Object.fromEntries(PICTURE_GROUPS.flatMap(group => Array.from({ length: group.count }, (_unused, index) => {
            const key = `${group.key}-${index + 1}`;
            return [key, Object.freeze({
                label: `${group.label} ${index + 1}`,
                group: group.key,
                src: `/images/share-backgrounds/${key}.webp`,
                thumb: `/images/share-backgrounds/${key}-thumb.webp`
            })];
        }))),
        // Sitede hazır duran açık renkli zemin resimleri.
        pembe: { label: 'Pembe', group: 'zemin', src: '/images/arkaplan.webp' },
        mavi: { label: 'Mavi', group: 'zemin', src: '/images/arkaplan3.webp' },
        altin: { label: 'Altın', group: 'zemin', src: '/politikalar/background.webp' }
    });

    function sansFont() {
        return window.getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
    }

    function fontFamily(key) {
        const font = FONTS[key] || FONTS.klasik;
        return font.face ? `"${font.face}", ${font.fallback}` : font.family;
    }

    function arabicFamily(key) {
        const font = ARABIC_FONTS[key] || ARABIC_FONTS.uthman;
        return `"${font.face}", ${ARABIC_FALLBACK}`;
    }

    // ---------- Yazı tipi yükleme ----------

    const fontLoads = new Map();

    function loadFaces(cacheKey, faces) {
        if (typeof window.FontFace !== 'function' || !document.fonts) return Promise.resolve();
        if (!fontLoads.has(cacheKey)) {
            fontLoads.set(cacheKey, Promise.allSettled(faces().map(face => face.load().then(loaded => {
                document.fonts.add(loaded);
            }))));
        }
        return fontLoads.get(cacheKey);
    }

    // Türkçe yazı tipinin normal ve kalın kesimi (latin + latin-ext alt kümeleri) yüklenir.
    function loadFont(key) {
        const font = FONTS[key];
        if (!font?.face) return Promise.resolve();
        return loadFaces(`latin:${key}`, () => [400, 700].flatMap(weight => [['latin', LATIN_RANGE], ['latin-ext', LATIN_EXT_RANGE]]
            .map(([subset, unicodeRange]) => new window.FontFace(font.face, `url(/fonts/share/${font.file}-${subset}-${weight}.woff2) format("woff2")`, { weight: String(weight), unicodeRange }))));
    }

    function loadArabicFont(key) {
        const font = ARABIC_FONTS[key];
        if (!font) return Promise.resolve();
        return loadFaces(`arabic:${key}`, () => [new window.FontFace(font.face, `url(${font.src})`, { weight: '400' })]);
    }

    // ---------- Renk yardımcıları ----------

    function parseHex(color) {
        const match = /^#?([0-9a-f]{6})$/i.exec(String(color || '').trim());
        if (!match) return null;
        const value = Number.parseInt(match[1], 16);
        return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    }

    function toHex(rgb) {
        return `#${rgb.map(channel => Math.round(Math.max(0, Math.min(255, channel))).toString(16).padStart(2, '0')).join('')}`;
    }

    function mix(color, other, amount) {
        const a = parseHex(color) || [0, 0, 0];
        const b = parseHex(other) || [0, 0, 0];
        return toHex(a.map((channel, index) => channel + (b[index] - channel) * amount));
    }

    function withAlpha(color, alpha) {
        const rgb = parseHex(color);
        return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : color;
    }

    function luminance(rgb) {
        const [r, g, b] = rgb.map(channel => {
            const value = channel / 255;
            return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    function isSafeColor(value) {
        return Boolean(parseHex(value));
    }

    // Özel renkten tema: koyu zeminde açık, açık zeminde koyu yazı.
    function themeFromColor(color) {
        const base = parseHex(color) ? color : '#2b67c4';
        const light = luminance(parseHex(base)) > 0.36;
        return {
            colors: [mix(base, '#ffffff', 0.1), mix(base, '#000000', 0.14)],
            ...(light
                ? { ink: mix(base, '#000000', 0.82), body: mix(base, '#000000', 0.75), muted: mix(base, '#000000', 0.5), accent: mix(base, '#000000', 0.55) }
                : { ink: '#ffffff', body: mix(base, '#ffffff', 0.92), muted: mix(base, '#ffffff', 0.65), accent: '#f2c46d' })
        };
    }

    // ---------- Resim yükleme ----------

    const imageCache = new Map();

    function loadImage(src) {
        if (!imageCache.has(src)) {
            const promise = new Promise((resolve, reject) => {
                const image = new Image();
                image.decoding = 'async';
                image.onload = () => resolve(image);
                image.onerror = () => reject(new Error('Görsel yüklenemedi'));
                image.src = src;
            }).catch(error => {
                imageCache.delete(src);
                throw error;
            });
            imageCache.set(src, promise);
            while (imageCache.size > 8) imageCache.delete(imageCache.keys().next().value);
        }
        return imageCache.get(src);
    }

    function sourceSize(source) {
        return {
            width: source.naturalWidth || source.videoWidth || source.width || 1,
            height: source.naturalHeight || source.videoHeight || source.height || 1
        };
    }

    function drawCover(context, source, width, height) {
        const size = sourceSize(source);
        const scale = Math.max(width / size.width, height / size.height);
        const drawWidth = size.width * scale;
        const drawHeight = size.height * scale;
        context.drawImage(source, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    }

    // Tuval `filter` desteği (Safari'de yok) gerektirmeyen bulanıklık: resim çok küçültülüp kademeli büyütülür.
    function drawBlurCover(context, source, width, height) {
        let current = document.createElement('canvas');
        current.width = Math.max(8, Math.round(width / 40));
        current.height = Math.max(8, Math.round(height / 40));
        drawCover(current.getContext('2d'), source, current.width, current.height);
        while (current.width * 4 < width) {
            const next = document.createElement('canvas');
            next.width = current.width * 4;
            next.height = current.height * 4;
            const nextContext = next.getContext('2d');
            nextContext.imageSmoothingQuality = 'high';
            nextContext.drawImage(current, 0, 0, next.width, next.height);
            current = next;
        }
        context.imageSmoothingQuality = 'high';
        context.drawImage(current, 0, 0, width, height);
    }

    // ---------- Kodla çizilen sahneler ----------

    // Aynı sahne her çizimde aynı görünsün (önizleme = paylaşılan görsel) diye tohumlu rastgele sayı.
    function seeded(seed) {
        let state = seed >>> 0;
        return function next() {
            state = (state + 0x6D2B79F5) | 0;
            let value = Math.imul(state ^ (state >>> 15), 1 | state);
            value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
            return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
        };
    }

    function fillLinear(context, width, height, stops, x0 = 0, y0 = 0, x1 = 0, y1 = height) {
        const gradient = context.createLinearGradient(x0, y0, x1, y1);
        stops.forEach(([offset, color]) => gradient.addColorStop(offset, color));
        context.fillStyle = gradient;
        context.fillRect(0, 0, width, height);
    }

    // `color` rgba(...) biçimindedir; kenarda aynı rengin tamamen saydamına söner.
    function glow(context, x, y, radius, color) {
        const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
        context.fillStyle = gradient;
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fill();
    }

    function stars(context, width, height, random, { count, maxY = height, size = 1 }) {
        const unit = Math.min(width, height) / 1080;
        context.fillStyle = '#ffffff';
        for (let index = 0; index < count; index++) {
            const x = random() * width;
            const y = random() * maxY;
            const radius = (0.6 + random() * 1.8) * unit * size;
            context.globalAlpha = 0.25 + random() * 0.75 * (1 - y / maxY / 2);
            context.beginPath();
            context.arc(x, y, radius, 0, Math.PI * 2);
            context.fill();
        }
        context.globalAlpha = 1;
    }

    function crescent(context, x, y, radius, color) {
        const size = Math.ceil(radius * 2 + 4);
        const layer = document.createElement('canvas');
        layer.width = size;
        layer.height = size;
        const layerContext = layer.getContext('2d');
        layerContext.fillStyle = color;
        layerContext.beginPath();
        layerContext.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
        layerContext.fill();
        layerContext.globalCompositeOperation = 'destination-out';
        layerContext.beginPath();
        layerContext.arc(size / 2 + radius * 0.42, size / 2 - radius * 0.2, radius * 0.86, 0, Math.PI * 2);
        layerContext.fill();
        context.save();
        context.shadowColor = withAlpha(color, 0.8);
        context.shadowBlur = radius * 0.9;
        context.drawImage(layer, x - size / 2, y - size / 2);
        context.restore();
    }

    function dune(context, width, height, y, amplitude, color, random) {
        const segments = 3;
        context.beginPath();
        context.moveTo(0, height);
        let lastY = y + (random() - 0.5) * amplitude;
        context.lineTo(0, lastY);
        for (let index = 1; index <= segments; index++) {
            const x = (width * index) / segments;
            const step = width / segments;
            const endY = y + (random() - 0.5) * amplitude;
            context.bezierCurveTo(x - step * 0.65, lastY - amplitude * (0.4 + random() * 0.8), x - step * 0.3, endY + amplitude * (random() - 0.2), x, endY);
            lastY = endY;
        }
        context.lineTo(width, height);
        context.closePath();
        context.fillStyle = color;
        context.fill();
    }

    function ridge(context, width, height, base, amplitude, color, random) {
        const points = 28;
        let value = amplitude * (0.3 + random() * 0.5);
        context.beginPath();
        context.moveTo(0, height);
        for (let index = 0; index <= points; index++) {
            value = Math.max(amplitude * 0.05, Math.min(amplitude, value + (random() - 0.5) * amplitude * 0.55));
            context.lineTo((width * index) / points, base - value);
        }
        context.lineTo(width, height);
        context.closePath();
        context.fillStyle = color;
        context.fill();
    }

    function mosque(context, width, height, color) {
        const unit = Math.min(width, height) / 1080;
        const base = height * 0.9;
        const centerX = width / 2;
        const u = value => value * unit;
        context.fillStyle = color;
        context.fillRect(0, base, width, height - base);
        // Ana gövde, kanatlar ve kubbeler
        context.fillRect(centerX - u(300), base - u(160), u(600), u(160));
        context.fillRect(centerX - u(420), base - u(100), u(840), u(100));
        const dome = (x, y, radiusX, radiusY) => {
            context.beginPath();
            context.ellipse(x, y, radiusX, radiusY, 0, Math.PI, Math.PI * 2);
            context.fill();
        };
        dome(centerX, base - u(158), u(190), u(220));
        dome(centerX - u(250), base - u(158), u(90), u(100));
        dome(centerX + u(250), base - u(158), u(90), u(100));
        dome(centerX - u(370), base - u(98), u(55), u(62));
        dome(centerX + u(370), base - u(98), u(55), u(62));
        // Kubbe alemi
        context.fillRect(centerX - u(4), base - u(158) - u(220) - u(70), u(8), u(74));
        context.beginPath();
        context.arc(centerX, base - u(158) - u(220) - u(76), u(11), 0, Math.PI * 2);
        context.fill();
        // Minareler
        [-1, 1].forEach(side => {
            const x = centerX + side * u(480);
            context.fillRect(x - u(14), base - u(600), u(28), u(600));
            context.fillRect(x - u(24), base - u(470), u(48), u(14));
            context.fillRect(x - u(22), base - u(330), u(44), u(12));
            context.beginPath();
            context.moveTo(x - u(16), base - u(598));
            context.lineTo(x, base - u(720));
            context.lineTo(x + u(16), base - u(598));
            context.closePath();
            context.fill();
        });
    }

    function starPattern(context, width, height, color) {
        const unit = Math.min(width, height);
        const cell = unit / 5.5;
        context.strokeStyle = color;
        context.lineWidth = Math.max(1, unit * 0.0028);
        const square = (x, y, half, angle) => {
            context.beginPath();
            for (let corner = 0; corner < 4; corner++) {
                const theta = angle + Math.PI / 4 + (corner * Math.PI) / 2;
                const px = x + Math.cos(theta) * half * Math.SQRT2;
                const py = y + Math.sin(theta) * half * Math.SQRT2;
                if (corner === 0) context.moveTo(px, py);
                else context.lineTo(px, py);
            }
            context.closePath();
            context.stroke();
        };
        for (let gx = -1; gx <= Math.ceil(width / cell) + 1; gx++) {
            for (let gy = -1; gy <= Math.ceil(height / cell) + 1; gy++) {
                const x = gx * cell;
                const y = gy * cell;
                square(x, y, cell * 0.3, 0);
                square(x, y, cell * 0.3, Math.PI / 4);
                square(x + cell / 2, y + cell / 2, cell * 0.12, Math.PI / 4);
                context.beginPath();
                context.arc(x, y, cell * 0.12, 0, Math.PI * 2);
                context.stroke();
            }
        }
    }

    function vignette(context, width, height, strength) {
        const gradient = context.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.3, width / 2, height / 2, Math.hypot(width, height) / 2);
        gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
        gradient.addColorStop(1, `rgba(0, 0, 0, ${strength})`);
        context.fillStyle = gradient;
        context.fillRect(0, 0, width, height);
    }

    const SCENES = Object.freeze({
        gece: {
            label: 'Yıldızlar',
            group: 'islami',
            draw(context, width, height, random) {
                const sky = context.createRadialGradient(width * 0.5, height * 0.32, 0, width * 0.5, height * 0.32, Math.hypot(width, height) * 0.75);
                sky.addColorStop(0, '#2c3d74');
                sky.addColorStop(0.5, '#121a3a');
                sky.addColorStop(1, '#04060e');
                context.fillStyle = sky;
                context.fillRect(0, 0, width, height);
                stars(context, width, height, random, { count: Math.round((width * height) / 6500) });
                stars(context, width, height, random, { count: Math.round((width * height) / 90000) + 3, size: 2.4 });
                const unit = Math.min(width, height);
                crescent(context, width * 0.8, height * (width > height ? 0.2 : 0.12), unit * 0.07, '#fdf0c2');
                fillLinear(context, width, height, [[0.7, 'rgba(70, 90, 170, 0)'], [1, 'rgba(70, 90, 170, 0.28)']]);
            }
        },
        aksam: {
            label: 'Akşam',
            group: 'islami',
            draw(context, width, height, random) {
                fillLinear(context, width, height, [[0, '#121a3b'], [0.42, '#4a2f6b'], [0.7, '#c4577a'], [0.88, '#f39a5b']]);
                glow(context, width / 2, height * 0.88, Math.min(width, height) * 0.55, 'rgba(255, 205, 150, 0.6)');
                stars(context, width, height, random, { count: Math.round((width * height) / 25000), maxY: height * 0.42 });
                mosque(context, width, height, '#130d1d');
            }
        },
        col: {
            label: 'Çöl',
            group: 'cizim',
            draw(context, width, height, random) {
                fillLinear(context, width, height, [[0, '#2b1d4f'], [0.35, '#8c3b6e'], [0.6, '#e2674f'], [0.76, '#f7b267']]);
                const unit = Math.min(width, height);
                glow(context, width / 2, height * 0.72, unit * 0.42, 'rgba(255, 220, 160, 0.7)');
                context.fillStyle = '#ffe7b0';
                context.beginPath();
                context.arc(width / 2, height * 0.72, unit * 0.1, 0, Math.PI * 2);
                context.fill();
                dune(context, width, height, height * 0.75, unit * 0.08, '#b8553a', random);
                dune(context, width, height, height * 0.82, unit * 0.09, '#8a3a28', random);
                dune(context, width, height, height * 0.9, unit * 0.08, '#55201a', random);
            }
        },
        deniz: {
            label: 'Deniz',
            group: 'cizim',
            draw(context, width, height, random) {
                const horizon = height * 0.6;
                const unit = Math.min(width, height);
                fillLinear(context, width, horizon, [[0, '#0d2a4f'], [0.55, '#4f7fb0'], [1, '#f6c88f']]);
                glow(context, width / 2, horizon, unit * 0.5, 'rgba(255, 220, 170, 0.65)');
                context.fillStyle = '#fff0c9';
                context.beginPath();
                context.arc(width / 2, horizon, unit * 0.085, Math.PI, Math.PI * 2);
                context.fill();
                const sea = context.createLinearGradient(0, horizon, 0, height);
                sea.addColorStop(0, '#2f6390');
                sea.addColorStop(1, '#081d31');
                context.fillStyle = sea;
                context.fillRect(0, horizon, width, height - horizon);
                const lines = 44;
                for (let index = 0; index < lines; index++) {
                    const progress = index / lines;
                    const y = horizon + (height - horizon) * progress ** 1.4;
                    const lineWidth = unit * 0.2 * (1 - progress * 0.6) * (0.4 + random() * 0.8);
                    context.fillStyle = `rgba(255, 228, 180, ${0.55 * (1 - progress)})`;
                    context.fillRect(width / 2 - lineWidth / 2 + (random() - 0.5) * unit * 0.03, y, lineWidth, Math.max(2, unit * 0.004));
                }
                for (let index = 0; index < 70; index++) {
                    const y = horizon + random() * (height - horizon);
                    context.fillStyle = `rgba(255, 255, 255, ${0.04 + random() * 0.06})`;
                    context.fillRect(random() * width, y, unit * (0.04 + random() * 0.1), Math.max(1.5, unit * 0.003));
                }
            }
        },
        dag: {
            label: 'Dağlar',
            group: 'cizim',
            draw(context, width, height, random) {
                fillLinear(context, width, height, [[0, '#9fb7d3'], [0.55, '#e6edf5'], [1, '#f7f0e4']]);
                const unit = Math.min(width, height);
                glow(context, width * 0.72, height * 0.42, unit * 0.3, 'rgba(255, 244, 220, 0.9)');
                const layers = ['#b4c4d8', '#91a8c2', '#6f8bab', '#4f6c8e', '#2f4a6b'];
                layers.forEach((color, index) => {
                    const base = height * (0.56 + index * 0.085);
                    ridge(context, width, height, base, unit * (0.22 - index * 0.025), color, random);
                    const mist = context.createLinearGradient(0, base - unit * 0.05, 0, base + unit * 0.06);
                    mist.addColorStop(0, 'rgba(255, 255, 255, 0)');
                    mist.addColorStop(1, 'rgba(255, 255, 255, 0.22)');
                    context.fillStyle = mist;
                    context.fillRect(0, base - unit * 0.05, width, unit * 0.11);
                });
            }
        },
        desen: {
            label: 'Desen',
            group: 'islami',
            draw(context, width, height) {
                const background = context.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.hypot(width, height) / 2);
                background.addColorStop(0, '#16606b');
                background.addColorStop(1, '#062429');
                context.fillStyle = background;
                context.fillRect(0, 0, width, height);
                starPattern(context, width, height, 'rgba(226, 190, 110, 0.24)');
                vignette(context, width, height, 0.5);
            }
        },
        nur: {
            label: 'Nur',
            group: 'islami',
            draw(context, width, height) {
                fillLinear(context, width, height, [[0, '#fff8e6'], [0.55, '#f0d49a'], [1, '#c48f42']]);
                const originX = width / 2;
                const originY = -height * 0.08;
                const rays = 22;
                const reach = Math.hypot(width, height) * 1.2;
                context.fillStyle = 'rgba(255, 255, 255, 0.16)';
                for (let index = 0; index < rays; index += 2) {
                    const start = Math.PI * (index / rays);
                    const end = Math.PI * ((index + 1) / rays);
                    context.beginPath();
                    context.moveTo(originX, originY);
                    context.lineTo(originX + Math.cos(start) * reach, originY + Math.sin(start) * reach);
                    context.lineTo(originX + Math.cos(end) * reach, originY + Math.sin(end) * reach);
                    context.closePath();
                    context.fill();
                }
                glow(context, originX, 0, Math.min(width, height) * 0.7, 'rgba(255, 255, 255, 0.75)');
            }
        }
    });

    function sceneSeed(key) {
        return Array.from(key).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
    }

    function drawScene(context, key, width, height) {
        const scene = SCENES[key] || SCENES.gece;
        context.save();
        scene.draw(context, width, height, seeded(sceneSeed(key)));
        context.restore();
    }

    // Seçim penceresindeki küçük sahne örnekleri.
    function sceneThumbnail(key, width, height) {
        const canvas = document.createElement('canvas');
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        drawScene(canvas.getContext('2d'), key, canvas.width, canvas.height);
        return canvas;
    }

    // ---------- Seçenekler ----------

    function parseBackground(value) {
        const text = String(value || '');
        const separator = text.indexOf(':');
        const type = separator >= 0 ? text.slice(0, separator) : text;
        const key = separator >= 0 ? text.slice(separator + 1) : '';
        if (type === 'theme' && Object.hasOwn(THEMES, key)) return { type, key };
        if (type === 'scene' && Object.hasOwn(SCENES, key)) return { type, key };
        if (type === 'picture' && Object.hasOwn(PICTURES, key)) return { type, key };
        if (type === 'color') return { type, key: isSafeColor(key) ? key.toLowerCase() : '' };
        if (type === 'photo') return { type, key };
        if (type === 'blur') return { type, key: '' };
        return { type: 'theme', key: 'krem' };
    }

    function isImageBackground(value) {
        return ['scene', 'picture', 'photo', 'blur'].includes(parseBackground(value).type);
    }

    const LEGACY_OPTIONS = Object.freeze({
        format: 'otomatik', font: 'klasik', scale: 1, bold: false, arabicFont: 'uthman', arabicScale: 1, arabicBold: false, align: 'center',
        decor: true, showLabel: true, background: 'theme:krem', dim: 0, highlights: []
    });

    function clampScale(value) {
        return Math.max(0.4, Math.min(2, Number(value) || 1));
    }

    function normalizeOptions(item, options) {
        const merged = { ...LEGACY_OPTIONS, ...(options || {}) };
        const isImage = Boolean(item?.image);
        let format = Object.hasOwn(FORMATS, merged.format) ? merged.format : 'otomatik';
        if (isImage && FORMATS[format].textOnly) format = 'orijinal';
        if (!isImage && FORMATS[format].imageOnly) format = 'otomatik';
        let background = merged.background;
        const parsed = parseBackground(background);
        if ((parsed.type === 'photo' && !merged.photo) || (parsed.type === 'blur' && !isImage)) background = 'theme:krem';
        const font = FONT_ALIASES[merged.font] || merged.font;
        return {
            ...merged,
            format,
            font: Object.hasOwn(FONTS, font) ? font : 'klasik',
            scale: clampScale(merged.scale),
            bold: merged.bold === true,
            arabicBold: merged.arabicBold === true,
            arabicFont: Object.hasOwn(ARABIC_FONTS, merged.arabicFont) ? merged.arabicFont : 'uthman',
            arabicScale: clampScale(merged.arabicScale),
            align: merged.align === 'left' ? 'left' : 'center',
            decor: merged.decor !== false,
            showLabel: merged.showLabel !== false,
            background,
            color: isSafeColor(merged.color) ? merged.color : '#2b67c4',
            dim: Math.max(0, Math.min(0.9, Number(merged.dim) || 0)),
            highlights: new Set((Array.isArray(merged.highlights) ? merged.highlights : []).filter(Number.isInteger))
        };
    }

    // ---------- Metin yerleşimi ----------

    // Metin paragraflara, paragraflar kelimelere bölünür. Vurgu seçimi bu kelimelerin sırasıyla tutulur;
    // paylaşım penceresi de kelime düğmelerini aynı işlevle üretir.
    function tokenize(text) {
        const words = [];
        String(text || '').split(/\n+/).forEach((paragraph, paragraphIndex) => {
            paragraph.trim().split(/\s+/).filter(Boolean).forEach(word => words.push({ text: word, paragraph: paragraphIndex, index: words.length }));
        });
        return words;
    }

    function wrapLines(context, text, maxWidth) {
        const lines = [];
        String(text || '').split(/\n+/).forEach(paragraph => {
            const words = paragraph.trim().split(/\s+/).filter(Boolean);
            let line = '';
            words.forEach(word => {
                const candidate = line ? `${line} ${word}` : word;
                if (line && context.measureText(candidate).width > maxWidth) {
                    lines.push(line);
                    line = word;
                } else {
                    line = candidate;
                }
            });
            if (line) lines.push(line);
        });
        return lines;
    }

    // Vurgulu kelimeler kalın çizildiği için satırlar kelime kelime ölçülür.
    function wrapRich(context, words, maxWidth, regularFont, boldFont) {
        const lines = [];
        context.font = regularFont;
        const space = context.measureText(' ').width;
        let line = null;
        words.forEach(word => {
            context.font = word.bold ? boldFont : regularFont;
            const width = context.measureText(word.text).width;
            const newParagraph = line && line.paragraph !== word.paragraph;
            if (!line || newParagraph || (line.words.length && line.width + space + width > maxWidth)) {
                if (line) lines.push(line);
                line = { words: [], width: 0, paragraph: word.paragraph, space };
            }
            line.width += (line.words.length ? space : 0) + width;
            line.words.push({ ...word, width });
        });
        if (line) lines.push(line);
        return lines;
    }

    // `fit`: sabit boyutlu formatlarda metin sığsın diye tüm yazıya uygulanan küçültme oranı.
    function buildBlocks(context, item, label, options, format, fit, contentWidth) {
        const font = FONTS[options.font];
        const family = fontFamily(options.font);
        const decorScale = format.textScale * fit;
        const textScale = options.scale * decorScale * (font.size || 1);
        const arabicScale = options.arabicScale * decorScale;
        const px = value => Math.max(1, Math.round(value));
        const textLength = String(item.text || '').length;
        const bodySize = textLength > 900 ? 32 : textLength > 450 ? 36 : 42;

        const blocks = [];
        if (options.showLabel && label) {
            blocks.push({
                type: 'text', role: 'label', font: `700 ${px(26 * decorScale)}px ${sansFont()}`, color: 'accent',
                lines: [String(label).toLocaleUpperCase('tr-TR')], lineHeight: px(34 * decorScale), gapAfter: px((options.decor ? 34 : 56) * decorScale), letterSpacing: px(6 * decorScale)
            });
        }
        if (options.decor) blocks.push({ type: 'ornament', height: px(20 * decorScale), gapAfter: px(64 * decorScale) });
        if (item.arabic) {
            const arabic = ARABIC_FONTS[options.arabicFont];
            const size = px(76 * arabicScale);
            context.font = `400 ${size}px ${arabicFamily(options.arabicFont)}`;
            context.direction = 'rtl';
            // Arapça yazı tiplerinin tek kalınlığı var; "kalın" harflerin çevresine ince bir çizgi çekilerek elde edilir.
            blocks.push({ type: 'text', font: context.font, color: 'ink', lines: wrapLines(context, item.arabic, contentWidth), lineHeight: px(size * arabic.lineHeight), gapAfter: px(32 * arabicScale), rtl: true, stroke: options.arabicBold ? size * 0.03 : 0 });
            context.direction = 'ltr';
        }
        if (item.title) {
            context.font = `700 ${px(58 * textScale)}px ${family}`;
            blocks.push({ type: 'text', font: context.font, color: 'accent', lines: wrapLines(context, item.title, contentWidth), lineHeight: px(74 * textScale), gapAfter: px(28 * textScale) });
        }
        if (item.text) {
            const size = px(bodySize * textScale);
            const regularFont = `${options.bold ? 700 : 400} ${size}px ${family}`;
            const boldFont = `700 ${size}px ${family}`;
            const words = tokenize(item.text).map(word => ({ ...word, bold: options.highlights.has(word.index) }));
            blocks.push({ type: 'rich', font: regularFont, boldFont, color: 'body', lines: wrapRich(context, words, contentWidth, regularFont, boldFont), lineHeight: px(size * 1.6), gapAfter: px(28 * textScale) });
        }
        if (item.caption) {
            context.font = `italic 400 ${px(30 * textScale)}px ${family}`;
            blocks.push({ type: 'text', font: context.font, color: 'muted', lines: wrapLines(context, `— ${item.caption}`, contentWidth), lineHeight: px(44 * textScale), gapAfter: px(28 * textScale) });
        }
        if (options.decor) blocks.push({ type: 'ornament', height: px(20 * decorScale), gapBefore: px(36 * decorScale), gapAfter: 0 });
        else if (blocks.length) blocks[blocks.length - 1].gapAfter = 0;
        return { blocks, decorScale };
    }

    function blocksHeight(blocks) {
        return blocks.reduce((sum, block) => sum + (block.gapBefore || 0) + (block.type === 'ornament' ? block.height : block.lines.length * block.lineHeight) + block.gapAfter, 0);
    }

    // Sabit boyutlu formatlarda yazı, seçilen boyuttan başlayıp sığana kadar küçültülür.
    function layoutText(context, item, label, options) {
        const format = FORMATS[options.format];
        const width = format.width;
        const contentWidth = width - format.padX * 2;
        if (!format.height) {
            const { blocks, decorScale } = buildBlocks(context, item, label, options, format, 1, contentWidth);
            const contentHeight = blocksHeight(blocks);
            return { width, height: Math.max(width, contentHeight + format.padY * 2), blocks, contentHeight, contentWidth, scale: decorScale, fit: 1, overflow: false };
        }
        const available = format.height - format.padY * 2;
        let fit = 1;
        let built;
        let contentHeight;
        for (let attempt = 0; attempt < 24; attempt++) {
            built = buildBlocks(context, item, label, options, format, fit, contentWidth);
            contentHeight = blocksHeight(built.blocks);
            if (contentHeight <= available || fit <= MIN_FIT_SCALE) break;
            fit = Math.max(MIN_FIT_SCALE, Math.min(fit * 0.97, fit * Math.sqrt(available / contentHeight)));
        }
        return { width, height: format.height, blocks: built.blocks, contentHeight, contentWidth, scale: built.decorScale, fit, overflow: contentHeight > available };
    }

    // ---------- Çizim ----------

    // Kartın çevresinde ince çift çizgili çerçeve.
    function drawFrame(context, width, height, accent) {
        const unit = Math.min(width, height) / 1080;
        [
            { inset: 44, lineWidth: 3, alpha: 0.55, radius: 28 },
            { inset: 62, lineWidth: 1.5, alpha: 0.28, radius: 18 }
        ].forEach(({ inset, lineWidth, alpha, radius }) => {
            const offset = inset * unit;
            context.beginPath();
            if (typeof context.roundRect === 'function') context.roundRect(offset, offset, width - offset * 2, height - offset * 2, radius * unit);
            else context.rect(offset, offset, width - offset * 2, height - offset * 2);
            context.lineWidth = lineWidth * unit;
            context.strokeStyle = withAlpha(accent, alpha);
            context.stroke();
        });
    }

    // Ortalı düzende iki yanda solan çizgi ve ortada küçük elmas; sola yaslı düzende tek çizgi.
    function drawOrnament(context, x, centerY, scale, accent, align) {
        const diamond = 10 * scale;
        const sides = align === 'left' ? [1] : [-1, 1];
        const startX = align === 'left' ? x + diamond : x;
        sides.forEach(side => {
            const start = startX + side * 26 * scale;
            const end = startX + side * 150 * scale;
            const gradient = context.createLinearGradient(start, 0, end, 0);
            gradient.addColorStop(0, withAlpha(accent, 0.85));
            gradient.addColorStop(1, withAlpha(accent, 0));
            context.strokeStyle = gradient;
            context.lineWidth = 2.5 * scale;
            context.beginPath();
            context.moveTo(start, centerY);
            context.lineTo(end, centerY);
            context.stroke();
        });
        context.fillStyle = accent;
        context.beginPath();
        context.moveTo(startX, centerY - diamond);
        context.lineTo(startX + diamond, centerY);
        context.lineTo(startX, centerY + diamond);
        context.lineTo(startX - diamond, centerY);
        context.closePath();
        context.fill();
    }

    async function drawBackground(context, width, height, options, itemImage) {
        const background = parseBackground(options.background);
        if (background.type === 'theme' || background.type === 'color') {
            const theme = background.type === 'theme' ? THEMES[background.key] : themeFromColor(background.key || options.color);
            fillLinear(context, width, height, [[0, theme.colors[0]], [1, theme.colors[1]]]);
            return theme;
        }
        if (background.type === 'scene') drawScene(context, background.key, width, height);
        else if (background.type === 'picture') {
            const picture = await loadImage(PICTURES[background.key].src).catch(() => null);
            if (picture) drawCover(context, picture, width, height);
            else fillLinear(context, width, height, [[0, '#d8c6a8'], [1, '#8a6d48']]);
        } else if (background.type === 'photo') drawCover(context, options.photo, width, height);
        else if (background.type === 'blur') {
            drawBlurCover(context, itemImage, width, height);
            context.fillStyle = 'rgba(0, 0, 0, 0.12)';
            context.fillRect(0, 0, width, height);
        }
        if (options.dim > 0) {
            context.fillStyle = `rgba(0, 0, 0, ${options.dim})`;
            context.fillRect(0, 0, width, height);
        }
        return null;
    }

    // Resim zeminlerinde yazının oturacağı bölgenin ortalama parlaklığına göre açık ya da koyu yazı seçilir.
    function paletteFor(canvas, area) {
        try {
            const sample = document.createElement('canvas');
            sample.width = 24;
            sample.height = 24;
            const sampleContext = sample.getContext('2d', { willReadFrequently: true });
            sampleContext.drawImage(canvas, area.x, area.y, area.width, area.height, 0, 0, 24, 24);
            const { data } = sampleContext.getImageData(0, 0, 24, 24);
            let total = 0;
            for (let index = 0; index < data.length; index += 4) total += luminance([data[index], data[index + 1], data[index + 2]]);
            return total / (data.length / 4) > 0.42 ? DARK_TEXT : LIGHT_TEXT;
        } catch (_error) {
            return LIGHT_TEXT;
        }
    }

    function applyShadow(context, palette, scale) {
        if (!palette.shadow) return;
        context.shadowColor = palette.shadow;
        context.shadowBlur = 18 * scale;
        context.shadowOffsetY = 2 * scale;
    }

    function clearShadow(context) {
        context.shadowColor = 'transparent';
        context.shadowBlur = 0;
        context.shadowOffsetY = 0;
    }

    function drawTextBlocks(context, layout, options, palette) {
        const { width, height, blocks, contentHeight, contentWidth, scale } = layout;
        const leftX = (width - contentWidth) / 2;
        const align = options.align;
        context.textBaseline = 'middle';
        let y = Math.max(0, (height - contentHeight) / 2);
        blocks.forEach(block => {
            y += block.gapBefore || 0;
            if (block.type === 'ornament') {
                drawOrnament(context, align === 'left' ? leftX : width / 2, y + block.height / 2, scale, palette.accent, align);
                y += block.height + block.gapAfter;
                return;
            }
            applyShadow(context, palette, scale);
            if (block.type === 'rich') {
                // Kelime kelime çizilir: vurgulu kelimeler kalın ve vurgu renginde.
                context.textAlign = 'left';
                context.direction = 'ltr';
                block.lines.forEach(line => {
                    let x = align === 'left' ? leftX : (width - line.width) / 2;
                    line.words.forEach(word => {
                        context.font = word.bold ? block.boldFont : block.font;
                        context.fillStyle = word.bold ? palette.accent : palette[block.color];
                        context.fillText(word.text, x, y + block.lineHeight / 2);
                        x += word.width + line.space;
                    });
                    y += block.lineHeight;
                });
                clearShadow(context);
                y += block.gapAfter;
                return;
            }
            // Arapça metin her düzende ortalanır.
            const centered = align !== 'left' || block.rtl;
            context.font = block.font;
            context.fillStyle = palette[block.color];
            context.direction = block.rtl ? 'rtl' : 'ltr';
            context.textAlign = centered ? 'center' : 'left';
            if ('letterSpacing' in context) context.letterSpacing = block.letterSpacing ? `${block.letterSpacing}px` : '0px';
            // Harf aralığı satırın sonuna da eklenir; ortalı yazı yarısı kadar sağa kaydırılarak dengelenir.
            const x = centered ? width / 2 + (block.letterSpacing || 0) / 2 : leftX;
            if (block.stroke) {
                context.strokeStyle = palette[block.color];
                context.lineWidth = block.stroke;
                context.lineJoin = 'round';
            }
            block.lines.forEach(line => {
                if (block.stroke) context.strokeText(line, x, y + block.lineHeight / 2);
                context.fillText(line, x, y + block.lineHeight / 2);
                y += block.lineHeight;
            });
            clearShadow(context);
            if ('letterSpacing' in context) context.letterSpacing = '0px';
            context.direction = 'ltr';
            y += block.gapAfter;
        });
    }

    function drawFramedImage(context, image, width, height, format) {
        const size = sourceSize(image);
        const scale = Math.min((width - format.imagePadX * 2) / size.width, (height - format.imagePadY * 2) / size.height);
        const drawWidth = size.width * scale;
        const drawHeight = size.height * scale;
        const x = (width - drawWidth) / 2;
        const y = (height - drawHeight) / 2;
        const radius = Math.min(width, height) * 0.022;
        context.save();
        context.shadowColor = 'rgba(0, 0, 0, 0.35)';
        context.shadowBlur = Math.min(width, height) * 0.04;
        context.shadowOffsetY = Math.min(width, height) * 0.012;
        context.fillStyle = '#ffffff';
        context.beginPath();
        if (typeof context.roundRect === 'function') context.roundRect(x, y, drawWidth, drawHeight, radius);
        else context.rect(x, y, drawWidth, drawHeight);
        context.fill();
        context.restore();
        context.save();
        context.clip();
        context.drawImage(image, x, y, drawWidth, drawHeight);
        context.restore();
    }

    async function ensureFonts(item, options) {
        const loads = [loadFont(options.font)];
        if (item.arabic) loads.push(loadArabicFont(options.arabicFont));
        if (document.fonts?.load) loads.push(document.fonts.load(`700 60px ${sansFont()}`));
        await Promise.allSettled(loads);
    }

    // Görseli çizer. Dönen `fit` metnin sığması için uygulanan küçültme oranıdır (1 = küçültülmedi),
    // `overflow` en küçük boyutta bile metnin sığmadığını, `original` resmin olduğu gibi çizildiğini bildirir.
    async function draw(item, label, rawOptions) {
        const options = normalizeOptions(item, rawOptions);
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');

        if (item.image) {
            const image = await loadImage(item.image);
            if (options.format === 'orijinal') {
                const size = sourceSize(image);
                canvas.width = size.width;
                canvas.height = size.height;
                context.drawImage(image, 0, 0);
                return { canvas, options, scale: 1, fit: 1, overflow: false, original: true, imageBackground: false };
            }
            const format = FORMATS[options.format];
            canvas.width = format.width;
            canvas.height = format.height;
            await drawBackground(context, canvas.width, canvas.height, options, image);
            drawFramedImage(context, image, canvas.width, canvas.height, format);
            return { canvas, options, scale: 1, fit: 1, overflow: false, original: false, imageBackground: true };
        }

        await ensureFonts(item, options);
        const layout = layoutText(context, item, label, options);
        canvas.width = layout.width;
        canvas.height = layout.height;
        const theme = await drawBackground(context, layout.width, layout.height, options, null);
        const palette = theme || paletteFor(canvas, {
            x: (layout.width - layout.contentWidth) / 2,
            y: Math.max(0, (layout.height - layout.contentHeight) / 2),
            width: layout.contentWidth,
            height: Math.min(layout.height, Math.max(1, layout.contentHeight))
        });
        if (options.decor) drawFrame(context, layout.width, layout.height, palette.accent);
        drawTextBlocks(context, layout, options, palette);
        return { canvas, options, scale: layout.scale, fit: layout.fit, overflow: layout.overflow, original: false, imageBackground: !theme };
    }

    function toBlob(canvas, type = 'image/png', quality = 0.92) {
        return new Promise((resolve, reject) => {
            canvas.toBlob(result => (result ? resolve(result) : reject(new Error('Görsel oluşturulamadı'))), type, quality);
        });
    }

    async function toFile(canvas, fileName, type = 'image/png') {
        const blob = await toBlob(canvas, type);
        return new File([blob], fileName, { type });
    }

    // Eski kart: krem zemin, çerçeve, boyu metne göre uzar (Tesbihat › Günün Ayeti indirme).
    async function render(item, label, fileName = 'tefekkur.png', options = LEGACY_OPTIONS) {
        const { canvas } = await draw(item, label, options);
        return toFile(canvas, fileName, 'image/png');
    }

    window.RoTaKipQuoteCard = {
        FORMATS,
        FONTS,
        FONT_GROUPS,
        ARABIC_FONTS,
        THEMES,
        SCENES,
        PICTURES,
        PICTURE_GROUPS,
        draw,
        render,
        toBlob,
        toFile,
        fontFamily,
        arabicFamily,
        loadFont,
        loadArabicFont,
        tokenize,
        themeFromColor,
        isImageBackground,
        parseBackground,
        sceneThumbnail,
        isSafeColor
    };
})();
