(function () {
    const ns = window.RoTaKipTefekkur;
    const P = ns.kuranProgress;
    const S = ns.seriProgress;

    // Seri sayfasının liste satırları. İki biçim vardır: `izle` küçük resimli (İlahiler'in satırı), `dinle` numaralı
    // (Kur'an-ı Kerim'in satırı; Risale-i Nur kitapları ve Podcast). Satır bir kez kurulur (`html`), sonra yalnız değişen yerleri güncellenir (`update`);
    // böylece küçük resimler yeniden yüklenmez, kaydırma bozulmaz.
    // `row`: { item, index, seconds, ratio, done, current, playing }

    const NBSP = '\u00a0';
    // İlk ekrana sığan satırların resmi beklemeden, ötekilerinki listede yaklaşınca iner (Esmaül Hüsna'da 91 video var).
    const EAGER_THUMBS = 8;

    function barWidth(ratio) {
        return `${Math.max(2, Math.round(ratio * 100))}%`;
    }

    function setText(element, text) {
        if (element.textContent !== text) element.textContent = text;
    }

    function setBar(bar, ratio) {
        bar.hidden = !(ratio > 0);
        bar.firstElementChild.style.width = barWidth(ratio);
    }

    // "12:34 / 48:38 · %25": dar ekranda satır bunun ortasından bölünmez.
    function partialText({ item, seconds }) {
        return P.formatPartial(seconds, item.sureSaniye).replaceAll(' ', NBSP);
    }

    function currentAttribute(row) {
        return row.current ? ' aria-current="true"' : '';
    }

    const izle = {
        // "4. Bölüm", yarıda kalanda "4. Bölüm · 12:34 / 48:38 · %25", bitende "4. Bölüm · İzlendi".
        status(row) {
            const label = S.episodeLabel(row.item);
            if (row.ratio > 0) return `${label} · ${partialText(row)}`;
            return row.done ? `${label} · İzlendi` : label;
        },
        html(row) {
            const { item } = row;
            const text = izle.status(row);
            return `<li class="tefekkur-ilahi-item"><button type="button" class="tefekkur-ilahi-row${row.current ? ' is-current' : ''}" data-index="${row.index}"${currentAttribute(row)} aria-label="${window.escapeHtml(`${item.baslik}, ${text}`)}">
                <span class="tefekkur-ilahi-thumb">
                    <img class="${ns.fadeClass(S.thumbUrl(item))}" src="${S.thumbUrl(item)}" alt=""${row.index < EAGER_THUMBS ? '' : ' loading="lazy"'} decoding="async">
                    <i class="fa-solid ${row.playing ? 'fa-pause' : 'fa-play'}" aria-hidden="true"></i>
                    <em>${P.formatTime(item.sureSaniye)}</em>
                    <span class="tefekkur-seri-row-bar" data-row-bar aria-hidden="true"${row.ratio > 0 ? '' : ' hidden'}><span style="width:${barWidth(row.ratio)}"></span></span>
                </span>
                <span class="tefekkur-ilahi-row-text">
                    <strong>${window.escapeHtml(item.baslik)}</strong>
                    <small>${row.done ? '<i class="fa-solid fa-circle-check" aria-hidden="true"></i>' : ''}<span>${text}</span></small>
                </span>
            </button></li>`;
        },
        update(element, row) {
            element.classList.toggle('is-current', row.current);
            element.querySelector('.tefekkur-ilahi-thumb i').className = `fa-solid ${row.playing ? 'fa-pause' : 'fa-play'}`;
            const label = element.querySelector('small');
            setText(label.querySelector('span'), izle.status(row));
            const check = label.querySelector('i');
            if (row.done && !check) label.insertAdjacentHTML('afterbegin', '<i class="fa-solid fa-circle-check" aria-hidden="true"></i>');
            else if (!row.done && check) check.remove();
            setBar(element.querySelector('[data-row-bar]'), row.ratio);
        }
    };

    const dinle = {
        // "Haşir Risalesi, Mukaddime · 14:02", yarıda kalanda "… · 5:20 / 14:02 · %38", bitende "… · 14:02 · Tamamlandı".
        status(row) {
            let time = P.formatTime(row.item.sureSaniye);
            if (row.ratio > 0) time = partialText(row);
            else if (row.done) time += `${NBSP}·${NBSP}Tamamlandı`;
            return [S.topicOf(row.item), time].filter(Boolean).join(' · ');
        },
        numberHtml(row) {
            return row.done ? '<i class="fa-solid fa-check"></i>' : String(row.item.no);
        },
        html(row) {
            const { item } = row;
            const text = dinle.status(row);
            const classes = ['tefekkur-kuran-row', row.done && 'is-done', row.current && 'is-current', row.playing && 'is-playing'].filter(Boolean).join(' ');
            return `<li><button type="button" class="${classes}" data-index="${row.index}"${currentAttribute(row)} aria-label="${window.escapeHtml(`${item.baslik}, ${text}`)}">
                <span class="tefekkur-kuran-no" aria-hidden="true">${dinle.numberHtml(row)}</span>
                <span class="tefekkur-kuran-row-text"><strong>${window.escapeHtml(item.baslik)}</strong><small>${window.escapeHtml(text)}</small></span>
                <span class="tefekkur-kuran-row-state" aria-hidden="true"><span class="tefekkur-kuran-eq"><span></span><span></span><span></span></span><i class="fa-solid fa-play"></i></span>
                <span class="tefekkur-kuran-row-bar" data-row-bar aria-hidden="true"${row.ratio > 0 ? '' : ' hidden'}><span style="width:${barWidth(row.ratio)}"></span></span>
            </button></li>`;
        },
        update(element, row) {
            element.classList.toggle('is-current', row.current);
            element.classList.toggle('is-playing', row.playing);
            element.classList.toggle('is-done', row.done);
            const number = element.querySelector('.tefekkur-kuran-no');
            if (Boolean(number.firstElementChild) !== row.done) number.innerHTML = dinle.numberHtml(row);
            setText(element.querySelector('small'), dinle.status(row));
            setBar(element.querySelector('[data-row-bar]'), row.ratio);
        }
    };

    // Canlı yayının akışı. İlk satır (`onAir`) yayındaki bölümdür ve düğmedir; ötekiler yalnız saatiyle bilgi verir.
    // Yayındakinde geçen süre ve yüzde akar ("61. Bölüm · 6:12 / 15:08 · %41"), sıradakilerde bölümün süresi yazar. Risale-i Nur'da bölüm
    // numarasının yerinde kitap ve konu durur ("Sözler · 3. Hakikat · 14:02").
    // `row`: { item, time, onAir }; `update`: { item, seconds, playing }
    function programmeLabel(item) {
        return [S.episodeLabel(item), item.konu].filter(Boolean).join(' · ');
    }

    const yayin = {
        status({ item, seconds }) {
            return `${programmeLabel(item)} · ${partialText({ item, seconds })}`;
        },
        html({ item, time, onAir }) {
            const text = `<span class="tefekkur-kuran-row-text"><strong>${window.escapeHtml(item.baslik)}</strong><small>${window.escapeHtml(`${programmeLabel(item)} · ${P.formatTime(item.sureSaniye)}`)}</small></span>`;
            if (!onAir) return `<li class="tefekkur-kuran-row tefekkur-yayin-row"><time>${time}</time>${text}</li>`;
            return `<li><button type="button" class="tefekkur-kuran-row tefekkur-yayin-row is-current" data-yayin aria-label="${window.escapeHtml(`Canlı yayın: ${item.baslik}, ${programmeLabel(item)}`)}">
                <span class="tefekkur-yayin-badge" aria-hidden="true">CANLI</span>
                ${text}
                <span class="tefekkur-kuran-row-state" aria-hidden="true"><span class="tefekkur-kuran-eq"><span></span><span></span><span></span></span><i class="fa-solid fa-play"></i></span>
                <span class="tefekkur-kuran-row-bar" aria-hidden="true"><span></span></span>
            </button></li>`;
        },
        update(element, { item, seconds, playing }) {
            const button = element.querySelector('[data-yayin]');
            const elapsed = Math.min(item.sureSaniye, Math.max(0, seconds));
            button.classList.toggle('is-playing', playing);
            button.setAttribute('aria-pressed', String(playing));
            setText(button.querySelector('small'), yayin.status({ item, seconds: elapsed }));
            button.querySelector('.tefekkur-kuran-row-bar span').style.width = barWidth(elapsed / item.sureSaniye);
        }
    };

    ns.seriRows = Object.freeze({ izle, dinle, yayin });
})();
