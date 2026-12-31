/* Yazılı kitap kapağı: Kitaplık (kartlar, kutucuklar, son okunanlar) ve Tefekkür › Dinle › Risale-i Nur.
   İki pakette de vardır, ikinci kopya kendini atlar. Rengini `kind` seçer (book-cover.css). */
(function () {
    'use strict';

    if (window.RoTaKipBookCover) return;

    function el(tag, className, text = '') {
        const node = document.createElement(tag);
        node.className = className;
        node.textContent = text;
        return node;
    }

    // Kapak başlığı: tamlama ekindeki kısa çizgiden (Risale-i, Kur'an-ı, Asâ-yı) satır kırılmaz (araya
    // kelime birleştirici konur); "İşaratü'l-İ'caz" gibi uzun parçalar çizgiden sonra alt satıra geçebilir.
    // Sondaki cilt numarası (Emirdağ Lâhikası 2) önündeki kelimeden ayrılmaz.
    const WORD_JOINER = String.fromCharCode(0x2060);
    const NO_BREAK_SPACE = String.fromCharCode(0xA0);
    function titleParts(title) {
        const text = String(title || '').replace(/-(?=\p{L}{1,2}(?:\s|$))/gu, `-${WORD_JOINER}`)
            .replace(/\s+(?=\d+$)/u, NO_BREAK_SPACE);
        const parts = text.split(/[^\S\u00A0]+/u).flatMap(word => word.split(new RegExp(`(?<=-)(?!${WORD_JOINER})`, 'u')))
            .map(part => part.replaceAll(WORD_JOINER, ''));
        const longest = Math.max(1, ...parts.map(part => part.length));
        return { text, longest, widest: Math.max(1, ...parts.map(capsWidth)) };
    }

    // Kapak yazı tipinde (Playfair, küçük büyük harf) bir parçanın yaklaşık eni, em cinsinden.
    function capsWidth(part) {
        let width = 0;
        for (const char of part) {
            const upper = char.toLocaleUpperCase('tr');
            let glyph = 0.64;
            if (/[MWĞ]/u.test(upper)) glyph = 0.95;
            else if (/[IİJ'’.,\u00A0-]/u.test(upper)) glyph = 0.36;
            width += glyph * (/\p{Ll}/u.test(char) ? 0.8 : 1) + 0.02;
        }
        return width;
    }

    // Küçük büyük harf (small caps) elle kurulur: yazı tipinin kendi küçük büyük harfleri Türkçe i'yi
    // noktasız I yapar. Küçük harf koşuları Türkçe büyütülüp biraz küçük puntoyla yazılır.
    function smallCaps(target, text) {
        String(text).split(/(\p{Ll}+)/u).forEach((part, index) => {
            if (!part) return;
            if (index % 2) target.appendChild(el('span', 'library-cover-sc', part.toLocaleUpperCase('tr')));
            else target.appendChild(document.createTextNode(part));
        });
        return target;
    }

    // Kapak: görsel yok; serif, küçük büyük harfli (small-caps) yazılı cilt kapağı. Yüz 200×320'lik sabit
    // bir alanda çizilip CSS'te --cover-scale ile küçültülür: Android WebView'in en küçük yazı sınırı
    // (8px) küçük kapaktaki yazıları büyütüp taşırmasın, her boyutta aynı görünsün.
    function create(book, size = 'tile') {
        const cover = el('span', `library-cover is-${size}`);
        cover.setAttribute('aria-hidden', 'true');
        cover.lang = 'tr';
        cover.dataset.kind = book.kind || 'kitap';
        const face = el('span', 'library-cover-face');
        const top = el('span', 'library-cover-group');
        const kicker = { risale: "Risale-i Nur Külliyatı'ndan", makale: 'Ateizm Fikrine Cevaplar', tesbihat: 'Beş Vakit' }[book.kind]
            || (book.kind === 'kuran' ? (book.contentOf ? 'Türkçe Meal' : 'Mushaf-ı Şerif') : '')
            || (book.kind === 'cevsen' && book.contentOf ? 'Okunuş ve Meal' : '')
            || (book.kind === 'evrad' ? (book.contentOf ? 'Arapça ve Meal' : 'Evrad ve Dua') : '');
        if (kicker) top.appendChild(smallCaps(el('span', 'library-cover-kicker'), kicker));
        top.appendChild(el('span', 'library-cover-ornament'));
        const bottom = el('span', 'library-cover-group');
        bottom.appendChild(el('span', 'library-cover-ornament'));
        if (book.author) bottom.appendChild(smallCaps(el('span', 'library-cover-author'), book.author));
        const { text, widest } = titleParts(book.title);
        face.append(top, smallCaps(el('span', 'library-cover-title'), text), bottom);
        // Başlık, en uzun parçası kapağın enine sığacak kadar büyük yazılır (kelime ortadan bölünmez).
        // Çok kelimeli başlıklar alt alta dizildiğinden yükseklik de sınırlar (üst/alt yazılar sığmayı daraltır).
        const words = String(book.title).split(/\s+/).filter(Boolean).length;
        cover.style.setProperty('--cover-title-size', `${Math.min(56, Math.floor(172 / widest), Math.floor(126 / (Math.max(1, words) * 1.06)))}px`);
        cover.appendChild(face);
        return cover;
    }

    window.RoTaKipBookCover = Object.freeze({ create, titleParts });
})();
