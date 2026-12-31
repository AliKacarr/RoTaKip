// Sayfa ve blok numaraları, metin ve karakter sırası RNK'daki haliyle korunur.
(function () {
    'use strict';

    const ranges = new WeakMap();
    const explanations = new WeakMap();

    function render(block, layout, appendMixedText) {
        const root = document.createElement('div');
        root.className = 'book-risale-block';
        const { text, t } = block;
        const lines = [...(layout.lines || [])];
        if (lines[0]?.at !== 0) lines.unshift({ at: 0, kind: t });
        const notes = layout.notes || [];
        const styles = layout.styles || [];
        if (notes.length) ranges.set(root, notes);

        for (let i = 0; i < lines.length; i++) {
            const { at, kind } = lines[i];
            const end = lines[i + 1]?.at ?? text.length;
            const p = document.createElement('p');
            p.className = kind === 'h' ? 'library-h' : kind === 'ar' ? 'library-ar' : 'library-p';
            if (kind === 'h') {
                p.setAttribute('role', 'heading');
                p.setAttribute('aria-level', '3');
            } else if (kind === 'ar') {
                p.dir = 'rtl';
                p.lang = 'ar';
            }
            const append = (parent, value) => {
                if (!value) return;
                if (kind !== 'ar') {
                    appendMixedText(parent, value);
                    return;
                }
                // Ayet sonu işareti (۝) çiçek süsü olarak çizilir; metin ve karakter konumları aynı kalır.
                value.split(/(\u06DD)/u).forEach(part => {
                    if (part === '\u06DD') {
                        const mark = document.createElement('span');
                        mark.className = 'library-ayah-end';
                        mark.textContent = part;
                        parent.appendChild(mark);
                    } else if (part) {
                        parent.append(part);
                    }
                });
            };
            let cursor = at;
            const spans = [...notes, ...styles].filter(span => span.start === span.end
                ? span.start > at && span.start <= end : span.start < end && span.end > at)
                .sort((a, b) => a.start - b.start);
            for (const span of spans) {
                const start = Math.max(at, span.start);
                const stop = Math.min(end, span.end);
                append(p, text.slice(cursor, start));
                if (span.kind) {
                    const emphasis = document.createElement(span.kind === 'bold' ? 'strong' : 'em');
                    append(emphasis, text.slice(start, stop));
                    p.appendChild(emphasis);
                } else {
                    if (span.text && start === span.start) {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.className = 'book-footnote';
                        button.dataset.footnote = span.label;
                        button.setAttribute('aria-label', 'Hâşiyeyi aç');
                        button.setAttribute('aria-haspopup', 'dialog');
                        explanations.set(button, span);
                        p.appendChild(button);
                    }
                    // (Hâşiye) CSS ile çizilir. Kaydedilen vurguların metin konumları değişmez.
                    if (stop > start) {
                        const original = document.createElement('span');
                        original.className = 'book-footnote-original';
                        original.textContent = text.slice(start, stop);
                        p.appendChild(original);
                    }
                }
                cursor = stop;
            }
            append(p, text.slice(cursor, end));
            if (notes.some(note => !note.text && !text.slice(at, note.start).trim() && !text.slice(note.end, end).trim())) {
                p.classList.add('book-footnote-continuation');
            }
            root.appendChild(p);
        }
        return root;
    }

    // Fihrist sayfalarında başlığın sayfa numarası, kaynakta alttaki bloğun başına düşmüştür
    // ("OTUZBİRİNCİ SÖZ:" / "616 سُبْحَانَ…"). Yalnız "başlık + sayfa numarası" kalıbı tanınır.
    function pageRefLength(previous, block) {
        if (!previous || !['p', 'ar'].includes(block.t)) return 0;
        const label = previous.t === 'h' || (previous.t === 'p' && block.t === 'ar' && /:\s*$/.test(previous.text));
        return label ? /^\d{1,3}(?=\s+\S)/.exec(block.text)?.[0].length || 0 : 0;
    }

    // Numara başlığın sonunda CSS ile çizilir, yerinde ise gizlenir: metin konumları (vurgu, not) değişmez.
    function placePageRef(previousNode, node, previous, block) {
        const length = pageRefLength(previous, block);
        if (!length) return;
        let parent = node;
        while (parent.firstChild?.firstChild) parent = parent.firstChild;
        const text = parent.firstChild;
        if (!text || text.textContent.slice(0, length) !== block.text.slice(0, length)) return;
        const rest = text.textContent.slice(length);
        const hidden = document.createElement('span');
        hidden.className = 'book-page-ref';
        hidden.textContent = block.text.slice(0, length);
        parent.insertBefore(hidden, text);
        text.textContent = rest;
        const target = previousNode.classList.contains('book-risale-block') ? previousNode.lastElementChild : previousNode;
        target.dataset.pageRef = hidden.textContent;
        ranges.set(node, [{ start: 0, end: length }, ...(ranges.get(node) || [])]);
    }

    // DOM Range görünmeyen metni de içerir. Seçimi özgün ofsetlerle ayrı parçalara böl.
    function selectionParts(block, start, value) {
        const notes = ranges.get(block);
        if (!notes) return [{ start, value }];
        const parts = [];
        let cursor = start;
        const end = start + value.length;
        for (const note of notes) {
            if (note.start === note.end || note.start >= end || note.end <= cursor) continue;
            if (cursor < note.start) parts.push({ start: cursor, value: value.slice(cursor - start, note.start - start) });
            cursor = note.end;
        }
        if (cursor < end) parts.push({ start: cursor, value: value.slice(cursor - start) });
        return parts;
    }

    function noteParagraphs(text) {
        const key = Array.from(text).reduce((sum, char) => (sum * 31 + char.codePointAt(0)) >>> 0, 7);
        const starts = window.RoTaKipRisaleParagraphs?.[key];
        if (!starts || starts.some(at => !/\s/u.test(text[at - 1]))) return text.split(/\n+/);
        return [0, ...starts].map((start, i) => text.slice(start, starts[i]).trim());
    }

    function open(library, button, appendMixedText) {
        const note = explanations.get(button);
        if (!note || library.openSheet || library.swallowPop) return;
        library.closeSettings();
        const content = document.createElement('div');
        content.className = 'book-footnote-content';
        content.style.setProperty('--reader-font-scale', String(library.settings.latin / 20));
        const paragraphs = noteParagraphs(note.text);
        for (const paragraph of paragraphs) {
            const line = document.createElement('p');
            line.dir = 'auto';
            appendMixedText(line, paragraph);
            content.appendChild(line);
        }
        library.openLibrarySheet({
            title: 'HAŞİYE',
            subtitle: note.credit,
            className: 'book-footnote-sheet',
            backdropClassName: 'book-footnote-backdrop',
            placement: 'top',
            content
        });
        const sheet = library.openSheet?.element;
        if (!sheet) return;
        const header = sheet.querySelector('.rk-sheet-header');
        const close = header.querySelector('.rk-sheet-close');
        const toast = message => library.showToast(message);
        window.RoTaKipBookGlossary.addTextMenu(sheet, header, paragraphs.join('\n\n'), {
            copy: text => window.RoTaKipBookSelection.copy(text, toast),
            share: text => window.RoTaKipBookSelection.share(text, toast)
        }, 'Hâşiye işlemleri');
        header.append(close);
        sheet.classList.toggle('is-dark', library.readerSection.classList.contains('is-dark'));
        const theme = getComputedStyle(library.readerSection);
        for (const name of ['--library-arabic-font', '--book-arabic-size', '--reader-cutout']) {
            sheet.style.setProperty(name, theme.getPropertyValue(name));
        }
    }

    window.RoTaKipBookRisale = { render, pageRefLength, placePageRef, selectionParts, open };
})();
