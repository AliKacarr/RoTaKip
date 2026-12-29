// ==================== Sayfam › İstatistiklerim ====================
// Hesabın gruplarındaki kişisel okuma özeti: GET /api/my-groups/summary (reading-summary.service.js).
// Okuma kaydı grup başınadır ve birim (sayfa/dakika) gruptan gruba değişir; bu yüzden miktarlar seçilen grup
// için gösterilir (birden çok grupta üstte grup seçici). Ayrıntılı grafikler grup sayfasının Ben bölümündedir ("Grup sayfasında tüm istatistiklerim").
(function () {
    if (window.RoTaKipSayfamStats) return;

    const SELECTED_KEY = 'rotakip:sayfam:stats-group';
    const DEFAULT_GROUP_IMAGE = '/images/open-book.webp';
    let summary = null;
    let loadPromise = null;
    let failed = false;

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }

    function formatNumber(value) {
        return (Number(value) || 0).toLocaleString('tr-TR');
    }

    function unitOf(group) {
        return group.amountType === 'dakika' ? 'dk' : 'sayfa';
    }

    function dayLabel(dateKey) {
        const date = new Date(`${dateKey}T12:00:00`);
        return Number.isNaN(date.getTime()) ? dateKey : date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
    }

    function readSelected() {
        try {
            return localStorage.getItem(SELECTED_KEY) || '';
        } catch {
            return '';
        }
    }

    function writeSelected(groupId) {
        try {
            localStorage.setItem(SELECTED_KEY, groupId);
        } catch {
            // Gizli sekme: seçim yalnız bu oturumda kalır.
        }
    }

    function selectedGroup() {
        const groups = summary?.groups || [];
        if (!groups.length) return null;
        const saved = readSelected();
        return groups.find(group => group.groupId === saved) || groups[0];
    }

    function load() {
        if (!loadPromise) {
            loadPromise = fetch('/api/my-groups/summary', { cache: 'no-store', headers: { Accept: 'application/json' } })
                .then(response => {
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    return response.json();
                })
                .then(data => {
                    summary = { groups: Array.isArray(data.groups) ? data.groups : [], overall: data.overall || null };
                    failed = false;
                })
                .catch(error => {
                    console.warn('İstatistiklerim alınamadı:', error);
                    failed = !summary;
                })
                .finally(() => {
                    loadPromise = null;
                });
        }
        return loadPromise;
    }

    function reset() {
        summary = null;
        failed = false;
    }

    // ---------- Parçalar ----------
    function groupPicker(groups, current) {
        if (!groups.length) return '';
        const imageOf = group => escapeHtml(group.groupImage || DEFAULT_GROUP_IMAGE);
        return `
            <div class="sayfam-stats-groups" role="group" aria-label="Grup seç">
                ${groups.map(group => `
                    <button type="button" class="sayfam-stats-group" data-stats-group="${escapeHtml(group.groupId)}" aria-pressed="${group.groupId === current.groupId}">
                        <img class="sayfam-photo ${window.photoFadeClass(group.groupImage || DEFAULT_GROUP_IMAGE)}" src="${imageOf(group)}" data-src="${imageOf(group)}" alt="" width="24" height="24" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_GROUP_IMAGE}'">
                        <span>${escapeHtml(group.groupName)}</span>
                    </button>`).join('')}
            </div>`;
    }

    function tile(icon, label, value, note, color) {
        return `
            <div class="sayfam-stats-tile" data-reveal="stats-${label}" style="--tile-color: ${color};">
                <span class="sayfam-stats-tile-icon" aria-hidden="true"><i class="${icon}"></i></span>
                <span class="sayfam-stats-tile-label">${label}</span>
                <strong class="sayfam-stats-tile-value">${value}</strong>
                ${note ? `<small class="sayfam-stats-tile-note">${note}</small>` : ''}
            </div>`;
    }

    // İstatistikler grubun okuma alışkanlığına (ilk açık alışkanlık) aittir; adı kart başlığında yazar.
    function setTitle(group) {
        const title = document.getElementById('sayfamStatsTitle');
        if (title) title.textContent = group?.habitName ? `İstatistiklerim (${group.habitName})` : 'İstatistiklerim';
    }

    function tiles(group) {
        const me = group.me || {};
        const unit = unitOf(group);
        return `
            <div class="sayfam-stats-tiles">
                ${tile('fa-solid fa-fire', 'Güncel seri', `${formatNumber(me.streak)} gün`, me.status === 'okudum' ? 'Bugün okudunuz' : 'Bugün henüz kayıt yok', '#f97316')}
                ${tile('fa-solid fa-trophy', 'En uzun seri', `${formatNumber(me.longestStreak)} gün`, '', '#eab308')}
                ${tile('fa-regular fa-calendar', 'Bu ay', `${formatNumber(me.monthAmount)} ${unit}`, '', '#1a71ff')}
                ${tile('fa-solid fa-book-open', 'Toplam', `${formatNumber(me.totalAmount)} ${unit}`, `${formatNumber(me.readDays)} günde`, '#16a34a')}
            </div>`;
    }

    // Son 30 gün: okunan günler miktarla orantılı çubuk (miktarsız "okudum" orta boy), "okumadım" kırmızı
    // nokta, kayıtsız gün ince gri çizgi. Bugün en sağdadır.
    function recentChart(group) {
        const days = Array.isArray(group.me?.recent) ? group.me.recent : [];
        if (!days.length) return '';
        const width = 300;
        const height = 76;
        const base = height - 4;
        const step = width / days.length;
        const barWidth = Math.max(3, step - 3);
        const maxAmount = Math.max(0, ...days.map(day => Number(day.amount) || 0));
        const readCount = days.filter(day => day.status === 'okudum').length;
        const labelBars = [];
        const bars = days.map((day, index) => {
            const x = (index * step + (step - barWidth) / 2).toFixed(1);
            const title = `<title>${escapeHtml(dayLabel(day.date))}: ${day.status === 'okudum'
                ? (Number.isFinite(day.amount) && day.amount !== null ? `${formatNumber(day.amount)} ${unitOf(group)}` : 'okudu')
                : day.status === 'okumadım' ? 'okumadı' : 'kayıt yok'}</title>`;
            if (day.status === 'okudum') {
                const amount = Number(day.amount) || 0;
                const ratio = maxAmount > 0 && amount > 0 ? Math.max(0.18, amount / maxAmount) : 0.45;
                const barHeight = Math.round((base - 6) * ratio);
                if (amount > 0) labelBars.push({ value: amount, x: (index * step + step / 2) / width * 100, top: (barHeight + height - base) / height * 100 });
                return `<rect class="is-read${amount > 0 ? '' : ' is-plain'}" x="${x}" y="${base - barHeight}" width="${barWidth.toFixed(1)}" height="${barHeight}" rx="2">${title}</rect>`;
            }
            if (day.status === 'okumadım') {
                return `<circle class="is-missed" cx="${(index * step + step / 2).toFixed(1)}" cy="${base - 3}" r="2.6">${title}</circle>`;
            }
            return `<rect class="is-empty" x="${x}" y="${base - 2}" width="${barWidth.toFixed(1)}" height="2" rx="1">${title}</rect>`;
        }).join('');
        return `
            <figure class="sayfam-stats-chart" data-reveal="stats-chart">
                <figcaption>
                    <span>Son 30 gün</span>
                    <strong>${readCount}/30 gün</strong>
                </figcaption>
                <div class="rk-spark-plot">
                    <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Son 30 günde ${readCount} gün okudunuz">${bars}</svg>
                    ${window.RoTaKipSparkLabels.markup(labelBars, unitOf(group))}
                </div>
                <div class="sayfam-stats-axis" aria-hidden="true">
                    <span>${escapeHtml(dayLabel(days[0].date))}</span>
                    <span>Bugün</span>
                </div>
            </figure>`;
    }

    // Veri gelene kadar kartın son hâliyle aynı boyda yer tutucu: grup şeridi gerçektir, kutular ve grafik
    // boş verilerle çizilip içerikleri gizlenir (is-pending). Böylece alttaki kart sonradan aşağı itilmez; veri gelince içerik yumuşakça açılır.
    function skeleton(activeGroups) {
        const saved = readSelected();
        const group = activeGroups.find(item => item.groupId === saved) || activeGroups[0];
        const recent = Array.from({ length: 30 }, () => ({ date: '2026-01-01', status: '', amount: null }));
        return `
            ${groupPicker(activeGroups, group)}
            <div class="sayfam-stats-pending is-pending" aria-hidden="true">
                ${tiles({ me: { status: 'okudum' } })}
                ${recentChart({ me: { recent } })}
                <span class="sayfam-card-link sayfam-stats-more" data-reveal="stats-more">Tüm istatistiklerim</span>
            </div>`;
    }

    function isPending() {
        return !summary && !failed;
    }

    function render(current) {
        const section = document.getElementById('sayfamStats');
        const body = document.getElementById('sayfamStatsBody');
        if (!section || !body) return;
        const activeGroups = (current?.groups || []).filter(group => group.active);
        if (!current?.account || !activeGroups.length) {
            section.hidden = true;
            return;
        }
        section.hidden = false;
        if (!summary) {
            setTitle(null);
            body.innerHTML = failed
                ? '<p class="sayfam-stats-message">İstatistikler şu an alınamadı. Biraz sonra yeniden deneyin.</p>'
                : skeleton(activeGroups);
            return;
        }
        const group = selectedGroup();
        setTitle(group);
        if (!group) {
            body.innerHTML = '<p class="sayfam-stats-message">Okuma kaydı girdikçe istatistikleriniz burada görünecek.</p>';
            return;
        }
        // Seçim yeniden çizimle yapıldığından şeridin kaydırma konumu korunur (düğmeler yerinden oynamasın).
        const previousLeft = body.querySelector('.sayfam-stats-groups')?.scrollLeft;
        window.drawWithReveal(body, () => window.setHtmlKeepingImages(body, `
            ${groupPicker(summary.groups, group)}
            ${tiles(group)}
            ${recentChart(group)}
            <a class="sayfam-card-link sayfam-stats-more" href="/grup/${encodeURIComponent(group.groupId)}/?bolum=ben" data-reveal="stats-more" data-sayfam-route>
                <span>${escapeHtml(group.groupName)} grubundaki tüm istatistiklerim</span>
                <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
            </a>`));
        const row = body.querySelector('.sayfam-stats-groups');
        const selected = row?.querySelector('[aria-pressed="true"]');
        if (!row || !selected) return;
        if (previousLeft === undefined) {
            // İlk çizim: seçili grup şeridin ortasına gelir (sayfa kaymaz).
            row.scrollLeft = selected.offsetLeft - (row.clientWidth - selected.offsetWidth) / 2;
            return;
        }
        // Sonraki çizimler: konum aynı kalır; seçili grup tamamen görünmüyorsa en az kadar kaydırılır.
        row.scrollLeft = previousLeft;
        if (selected.offsetLeft < row.scrollLeft) row.scrollLeft = selected.offsetLeft - 8;
        else if (selected.offsetLeft + selected.offsetWidth > row.scrollLeft + row.clientWidth) {
            row.scrollLeft = selected.offsetLeft + selected.offsetWidth - row.clientWidth + 8;
        }
    }

    // Grup şeridi dokunmatikte kaydırılır; fare için tekerlek ve sürükleyerek kaydırma eklenir.
    function bindRowScroll(root) {
        root.addEventListener('wheel', event => {
            const row = event.target.closest('.sayfam-stats-groups');
            if (!row || row.scrollWidth <= row.clientWidth || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
            const atStart = row.scrollLeft <= 0 && event.deltaY < 0;
            const atEnd = row.scrollLeft + row.clientWidth >= row.scrollWidth - 1 && event.deltaY > 0;
            if (atStart || atEnd) return;
            event.preventDefault();
            row.scrollLeft += event.deltaY;
        }, { passive: false });

        root.addEventListener('pointerdown', event => {
            const row = event.pointerType === 'mouse' && event.button === 0 ? event.target.closest('.sayfam-stats-groups') : null;
            if (!row || row.scrollWidth <= row.clientWidth) return;
            const startX = event.clientX;
            const startLeft = row.scrollLeft;
            let dragged = false;
            const move = moveEvent => {
                const delta = moveEvent.clientX - startX;
                if (!dragged && Math.abs(delta) < 5) return;
                dragged = true;
                row.classList.add('is-dragging');
                row.scrollLeft = startLeft - delta;
            };
            const end = () => {
                document.removeEventListener('pointermove', move);
                document.removeEventListener('pointerup', end);
                document.removeEventListener('pointercancel', end);
                row.classList.remove('is-dragging');
                // Sürükleme bittiğinde fare bırakılan grup düğmesi yanlışlıkla seçilmesin.
                if (dragged) {
                    const block = clickEvent => { clickEvent.stopPropagation(); clickEvent.preventDefault(); };
                    row.addEventListener('click', block, { capture: true, once: true });
                    window.setTimeout(() => row.removeEventListener('click', block, true), 0);
                }
            };
            document.addEventListener('pointermove', move);
            document.addEventListener('pointerup', end);
            document.addEventListener('pointercancel', end);
        });
    }

    function bind(root, rerender) {
        bindRowScroll(root);
        root.addEventListener('click', event => {
            const button = event.target.closest('[data-stats-group]');
            if (!button) return;
            writeSelected(button.dataset.statsGroup);
            rerender();
        });
    }

    // Grup satırları için: bu grubun kişisel özeti (yüklenmediyse null).
    function forGroup(groupId) {
        return summary?.groups?.find(group => group.groupId === groupId) || null;
    }

    // Profil kartı için: verilen alanda ("monthAmount" | "totalAmount") en yüksek değere sahip grup (yoksa null).
    function topGroup(field) {
        const groups = summary?.groups || [];
        if (!groups.length) return null;
        return groups.reduce((best, group) =>
            ((Number(group.me?.[field]) || 0) > (Number(best.me?.[field]) || 0) ? group : best), groups[0]);
    }

    window.RoTaKipSayfamStats = { load, reset, render, bind, forGroup, topGroup, isPending };
})();
