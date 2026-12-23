/* Kitaplık • Arapça ibareler. Risale metnindeki Arapça ibareler harf iskeletiyle tanınır.
   Sunucudaki aktarım betiği (scripts/import-risale-ibare.js) de aynı dosyayı çalıştırır; ikisi aynı kesimi bulur. */
(function () {
    'use strict';

    // Harekeler, Kur'an işaretleri ve tatvil iskelete girmez. Elif biçimleri ve hemze düşer, yazım farkları birleşir:
    // Risale'nin imlâsı (اَلْعَالَمٖينَ) ile mushafın hattı (ٱلْعَـٰلَمِينَ) aynı iskelete (لعلمين) düşer.
    // Birleşen işaretler (\p{M}), tatvil ve küçük vav/ya (ۥ ۦ).
    const MARKS = /[\p{M}\u0640\u06E5\u06E6]/gu;
    const WORD = /[\u0621-\u064A\u0671-\u06D3][\p{M}\u0621-\u064A\u0640\u0671-\u06D3\u06E5\u06E6]*/gu;
    const ARABIC = /[\u0621-\u064A\u0671-\u06D3]/;
    // Bir metinde en çok bu kadar kelimelik ibare aranır (Risale'deki en uzun ayet alıntıları bundan kısadır).
    const MAX_WORDS = 400;

    function skeleton(word) {
        return String(word).normalize('NFC')
            // Elif yerine yazılan vav: mushafta ٱلصَّلَوٰةَ, Risale'de الصَّلٰوةَ; ikisi de الصلاة gibi okunur.
            // Yalnız "ة"den önce: هَوٰى، اسْتَوٰى، التَّقْوٰى kelimelerinin vavı kalır.
            .replace(/(?:و\u0670|\u0670و)(?=\p{M}*ة)/gu, '')
            // Yalnız yan yana yazılmış ya harfleri tek sayılır: يُحْيِى = يُحْىِ, النَّبِيّٖينَ = ٱلنَّبِيِّـۧنَ, شَيْئًا = شَيْـًٔا.
            // Arada elif olan يَـٰٓأَيُّهَا tek kelimede iki ya kalır; Risale'deki يَٓا اَيُّهَا ile aynı iskelete düşer.
            .replace(/[يىیئ][\p{M}\u0640\u06E5\u06E6]*(?=[يىیئ])/gu, '')
            .replace(MARKS, '')
            .replace(/[اأإآٱء]/g, '').replace(/[ىیئ]/g, 'ي').replace(/ؤ/g, 'و').replace(/[ةە]/g, 'ه').replace(/ک/g, 'ك')
            .replace(/[^\u0621-\u064A\u067E\u0686\u0698\u06AF]/g, '');
    }

    // Metnin Arapça kelimeleri ve özgün metindeki (UTF-16) konumları. İskeleti boş kalan kelime atlanır.
    function words(text) {
        const found = [];
        if (!ARABIC.test(text)) return found;
        for (const match of String(text).matchAll(WORD)) {
            const key = skeleton(match[0]);
            if (key) found.push({ start: match.index, end: match.index + match[0].length, key });
        }
        return found;
    }

    // Aralarında Latin harfi ya da rakam bulunan kelimeler ayrı ibarelerdir ("… هُوَ ve قُلْ …").
    // Ayet sonu işareti (۝) ve Arapça noktalama aynı alıntının içinde kalır.
    function runs(text) {
        const groups = [];
        let current = [];
        for (const word of words(text)) {
            const last = current.at(-1);
            if (last && /[\p{Script=Latin}0-9]/u.test(text.slice(last.end, word.start))) {
                groups.push(current);
                current = [];
            }
            current.push(word);
        }
        if (current.length) groups.push(current);
        return groups;
    }

    // Anahtar: kelime iskeletleri boşluksuz art arda. Risale aynı ibareyi bazen bitişik (اِلَّاهُوَ),
    // bazen ayrı (اِلَّا هُوَ) yazar; ikisi de aynı maddeyi bulur.
    function keyOf(text) {
        return words(text).map(word => word.key).join('');
    }

    // Sıralı anahtar listesi, "bu harflerle başlayan madde var mı?" sorusunu ikili aramayla yanıtlar.
    function createIndex(entries) {
        const map = new Map();
        for (const entry of entries) {
            if (entry?.key && !map.has(entry.key)) map.set(entry.key, entry);
        }
        return { map, keys: [...map.keys()].sort() };
    }

    function hasPrefix(keys, value) {
        let low = 0;
        let high = keys.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (keys[middle] < value) low = middle + 1;
            else high = middle;
        }
        return low < keys.length && keys[low].startsWith(value);
    }

    // `i`. kelimeden başlayan en uzun kayıtlı ibare: { end (son kelimenin sırası, dahil), entry } ya da null.
    function longest(list, i, index) {
        let key = '';
        let best = null;
        for (let j = i; j < list.length && j < i + MAX_WORDS; j++) {
            key += list[j].key;
            const entry = index.map.get(key);
            if (entry) best = { end: j, entry };
            if (!hasPrefix(index.keys, key)) break;
        }
        return best;
    }

    // Soldan sağa, her yerde en uzun kayıtlı ibare. Dönüş: [{ start, end, entry }] (özgün metin konumları).
    function segments(text, index) {
        const found = [];
        for (const list of runs(text)) {
            for (let i = 0; i < list.length;) {
                const match = longest(list, i, index);
                if (!match) {
                    i++;
                    continue;
                }
                found.push({ start: list[i].start, end: list[match.end].end, entry: match.entry });
                i = match.end + 1;
            }
        }
        return found;
    }

    window.RoTaKipBookIbare = { skeleton, words, runs, keyOf, createIndex, longest, segments, MAX_WORDS };
})();
