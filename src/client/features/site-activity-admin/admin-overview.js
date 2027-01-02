/**
 * Yönetim sayfasının üstündeki özet: kayıtların önüne geçmesin diye tek satırdır (sınırlar, hesap,
 * ziyaret, işler). Ayrıntılar satıra basınca açılır; bekleyen bildirim ve hatalar varsa altına birer satır eklenir.
 */
window.AdminOverview = (function () {
  const MB = 1024 * 1024;
  const WARNING_RATIO = 0.8;
  const DANGER_RATIO = 0.95;

  const TYPES = Object.freeze({
    'ilahi-onerisi': { label: 'İlahi önerisi', icon: 'fa-music', linkLabel: 'Dinle' },
    'grup-bildirimi': { label: 'Grup bildirimi', icon: 'fa-users', linkLabel: 'Grubu aç' },
    'ilahi-bildirimi': { label: 'İlahi bildirimi', icon: 'fa-flag', linkLabel: 'Dinle' },
    'yorum-bildirimi': { label: 'Yorum bildirimi', icon: 'fa-comment', linkLabel: 'Videoyu aç' }
  });
  const COMMENT_SOURCE_LABELS = Object.freeze({ youtube: 'YouTube yorumu', site: 'Site yorumu' });

  // Sunucuda saklanan sebep anahtarları (group.routes.js, ilahi.service.js, video-comment.service.js).
  const REASON_LABELS = Object.freeze({
    acilmiyor: 'Video açılmıyor',
    kalite: 'Ses ya da görüntü sorunu',
    sahte: 'Sahte grup',
    spam: 'Spam',
    taciz: 'Nefret söylemi veya taciz',
    uygunsuz: 'Uygunsuz içerik',
    diger: 'Diğer'
  });

  // Dışarıdaki süreç ve jobs/schedulers.js işlerinin adları (modules/system/job-status.service.js).
  const JOB_LABELS = Object.freeze({
    'daily-notification': 'Günlük bildirim',
    'dropbox-token': 'Dropbox bağlantısı',
    podcast: 'Podcast yenileme',
    backup: 'Yedekleme',
    survey: 'Anket',
    'daily-maintenance': 'Günlük bakım',
    'youtube-videos-worker': 'YouTube videoları',
    'youtube-video-stats-worker': 'YouTube video istatistikleri',
    'youtube-channel-stats-worker': 'YouTube kanal istatistikleri'
  });
  const JOB_STATE_LABELS = Object.freeze({ ok: 'Çalışıyor', late: 'Gecikti', failed: 'Başarısız' });

  function createElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
  }

  function usageLevel(ratio) {
    if (ratio >= DANGER_RATIO) return 'danger';
    return ratio >= WARNING_RATIO ? 'warning' : 'normal';
  }

  function createIcon(name) {
    const icon = createElement('i', `fa-solid ${name}`);
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }

  // Şeritteki tek değer: küçük etiket, altında sayı ve varsa soluk ek.
  function createCell({ label, value, suffix = '', level = 'normal' }) {
    const cell = createElement('span', 'admin-summary-cell');
    cell.dataset.level = level;
    const amount = createElement('span', 'admin-summary-value');
    amount.append(createElement('strong', '', String(value)));
    if (suffix) amount.append(` ${suffix}`);
    cell.append(createElement('span', 'admin-summary-label', label), amount);
    return cell;
  }

  function createMissingCell(label) {
    return createCell({ label, value: 'Alınamadı', level: 'danger' });
  }

  const toMb = bytes => Math.round(bytes / MB);

  function createUsageCells(usage) {
    if (!usage) return [createMissingCell('Veritabanı')];
    return [
      createCell({
        label: 'Koleksiyon',
        value: usage.collections,
        suffix: `/ ${usage.collectionLimit}`,
        level: usageLevel(usage.collections / usage.collectionLimit)
      }),
      createCell({
        label: 'Depolama',
        value: toMb(usage.storageBytes),
        suffix: `/ ${toMb(usage.storageLimitBytes)} MB`,
        level: usageLevel(usage.storageBytes / usage.storageLimitBytes)
      })
    ];
  }

  function createGrowthCells(growth) {
    if (!growth) return [createMissingCell('Hesap')];
    return [
      createCell({ label: 'Hesap', value: growth.accounts }),
      createCell({ label: 'Son 24 saatte', value: growth.activeDay.accounts + growth.activeDay.guests, suffix: 'ziyaretçi' })
    ];
  }

  function createJobCell(jobs) {
    const label = 'Arka plan işleri';
    if (!jobs) return createMissingCell(label);
    const problemCount = jobs.filter(job => job.state !== 'ok').length;
    return problemCount
      ? createCell({ label, value: `${problemCount} sorunlu`, level: 'danger' })
      : createCell({ label, value: 'Sorunsuz', level: 'good' });
  }

  function renderSummary({ usage, growth, jobs }) {
    document.getElementById('adminSummaryCells').replaceChildren(
      ...createUsageCells(usage), ...createGrowthCells(growth), createJobCell(jobs)
    );
  }

  function createFact(label, value) {
    const row = createElement('li', 'admin-fact');
    row.append(createElement('span', '', label), createElement('b', '', value));
    return row;
  }

  // Satırı olmayan ayrıntı bölümü gizlenir.
  function renderSection(sectionId, rows) {
    const section = document.getElementById(sectionId);
    section.querySelector('ul').replaceChildren(...rows);
    section.hidden = rows.length === 0;
  }

  function renderFacts({ usage, growth }) {
    renderSection('adminVisits', growth ? [
      createFact('Son 24 saat', `${growth.activeDay.accounts} hesap, ${growth.activeDay.guests} misafir`),
      createFact('Son 7 gün', `${growth.activeWeek.accounts} hesap, ${growth.activeWeek.guests} misafir`),
      createFact('Son 7 günde açılan hesap', String(growth.newAccounts)),
      createFact('Önceki 7 günde açılan hesap', String(growth.previousNewAccounts))
    ] : []);
    renderSection('adminDatabases', usage ? [
      ...[...usage.databases].sort((a, b) => b.collections - a.collections)
        .map(database => createFact(database.name, `${database.collections} koleksiyon, ${toMb(database.bytes) || '<1'} MB`)),
      createFact('Açılabilecek yeni grup', `yaklaşık ${usage.remainingGroups}`)
    ] : []);
  }

  function formatDate(value) {
    return new Date(value).toLocaleString('tr-TR', {
      timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'
    });
  }

  // Gün anahtarı (YYYY-MM-DD) → "14 Aralık 2026"
  function formatDay(dateKey) {
    return new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('tr-TR', {
      timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric'
    });
  }

  // Panelin başlığındaki sayı satır sayısıdır; satır kalmayınca panel gizlenir.
  function updatePanel(panelId) {
    const panel = document.getElementById(panelId);
    const count = panel.querySelector('.admin-panel-list').children.length;
    panel.querySelector('.admin-panel-count').textContent = String(count);
    panel.hidden = count === 0;
    syncExpandButtons(panel);
  }

  function renderPanel(panelId, rows) {
    document.getElementById(panelId).querySelector('.admin-panel-list').replaceChildren(...rows);
    updatePanel(panelId);
  }

  // "Tamamını göster" yalnız kırpılmış metinde görünür.
  function syncExpandButtons(panel) {
    panel.querySelectorAll('.admin-panel-expand[aria-expanded="false"]').forEach(button => {
      const text = button.previousElementSibling;
      button.hidden = text.scrollHeight <= text.clientHeight;
    });
  }

  function createExpandButton(text) {
    const button = createElement('button', 'admin-panel-expand', 'Tamamını göster');
    button.type = 'button';
    button.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      const isExpanded = text.classList.toggle('is-expanded');
      button.setAttribute('aria-expanded', String(isExpanded));
      button.textContent = isExpanded ? 'Kısalt' : 'Tamamını göster';
    });
    return button;
  }

  function createRow({ icon, type, chips = [], title, url, linkLabel, meta }) {
    const row = createElement('li', 'admin-panel-item');
    if (icon) {
      const iconBox = createElement('span', 'admin-panel-icon');
      iconBox.append(createIcon(icon));
      row.append(iconBox);
    }
    const body = createElement('div', 'admin-panel-body');
    if (type) {
      const tags = createElement('div', 'admin-panel-tags');
      tags.append(createElement('strong', '', type), ...chips.map(chip => createElement('span', 'admin-panel-chip', chip)));
      body.append(tags);
    }
    const text = createElement('p', 'admin-panel-text', title);
    const footer = createElement('div', 'admin-panel-footer');
    footer.append(createElement('span', 'admin-panel-meta', meta.filter(Boolean).join(' · ')));
    const actions = createElement('div', 'admin-panel-actions');
    if (url) {
      const link = createElement('a', 'admin-panel-button', linkLabel);
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      actions.append(link);
    }
    footer.append(actions);
    body.append(text, createExpandButton(text), footer);
    row.append(body);
    return row;
  }

  // İsteği gönderen düğme: sürerken satırın düğmeleri kapalıdır, başarısızsa yeniden denenebilir.
  function addAction(row, { label, className = '', path, body, onDone }) {
    const button = createElement('button', `admin-panel-button ${className}`.trim(), label);
    button.type = 'button';
    button.addEventListener('click', async () => {
      const buttons = row.querySelectorAll('button');
      buttons.forEach(item => { item.disabled = true; });
      try {
        const response = await fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        onDone();
      } catch (error) {
        console.error(`"${label}" işlemi tamamlanamadı:`, error);
        buttons.forEach(item => { item.disabled = false; });
        button.textContent = 'Tekrar dene';
      }
    });
    row.querySelector('.admin-panel-actions').append(button);
  }

  function createItemRow(item) {
    const type = TYPES[item.type];
    return createRow({
      icon: type.icon,
      type: type.label,
      chips: [COMMENT_SOURCE_LABELS[item.source], ...item.reasons.map(reason => REASON_LABELS[reason] || reason)].filter(Boolean),
      title: item.title || item.id,
      url: item.url,
      linkLabel: type.linkLabel,
      meta: [`${item.count} kez`, formatDate(item.lastDate)]
    });
  }

  const COMMENT_VISIBILITY_PATH = '/api/site-activity-overview/comment-visibility';

  function createPendingRow(item) {
    const row = createItemRow(item);
    const removeRow = () => {
      row.remove();
      updatePanel('adminPending');
    };
    if (item.type === 'yorum-bildirimi') {
      addAction(row, {
        label: 'Yorumu gizle',
        className: 'is-danger',
        path: COMMENT_VISIBILITY_PATH,
        body: { id: item.id, hidden: true },
        onDone() {
          removeRow();
          document.getElementById('adminHiddenComments').querySelector('.admin-panel-list').prepend(createHiddenRow(item));
          updatePanel('adminHiddenComments');
        }
      });
    }
    addAction(row, {
      label: 'İncelendi',
      className: 'is-primary',
      path: '/api/site-activity-overview/review',
      body: { type: item.type, id: item.id, seenAt: item.lastDate },
      onDone: removeRow
    });
    return row;
  }

  function createHiddenRow(item) {
    const row = createItemRow(item);
    addAction(row, {
      label: 'Yeniden göster',
      path: COMMENT_VISIBILITY_PATH,
      body: { id: item.id, hidden: false },
      onDone() {
        row.remove();
        updatePanel('adminHiddenComments');
      }
    });
    return row;
  }

  function createErrorRow(item) {
    return createRow({ title: item.message, meta: [`${item.count} kez`, `son ${formatDate(item.lastAt)}`, item.source] });
  }

  function createInactiveGroupRow(group) {
    return createRow({
      title: group.groupName,
      url: `/grup/${encodeURIComponent(group.groupId)}/`,
      linkLabel: 'Grubu aç',
      meta: [group.lastRecord ? `Son kayıt ${formatDay(group.lastRecord)}` : 'Hiç kayıt yok', `${group.memberCount} üye`]
    });
  }

  function createJobRow(job) {
    const row = createElement('li', 'admin-job');
    row.dataset.state = job.state;
    const meta = [
      `Son çalışma ${formatDate(job.lastRunAt)}`,
      job.state === 'failed' && (job.lastSuccessAt ? `son başarı ${formatDate(job.lastSuccessAt)}` : 'başarılı kayıt yok'),
      job.error
    ].filter(Boolean).join(' · ');
    row.append(
      createElement('strong', '', JOB_LABELS[job.name] || job.name),
      createElement('span', 'admin-job-state', JOB_STATE_LABELS[job.state]),
      createElement('span', 'admin-panel-meta', meta)
    );
    return row;
  }

  function createFailedRow(title) {
    return createRow({ title, meta: ['Sayfayı yenileyip tekrar deneyin'] });
  }

  async function load() {
    const error = document.getElementById('adminOverviewError');
    const summary = document.getElementById('adminSummary');
    try {
      const response = await fetch('/api/site-activity-overview');
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const { usage, growth, errors, jobs, inactiveGroups, hiddenComments, pending } = await response.json();
      error.hidden = true;
      summary.hidden = false;
      renderSummary({ usage, growth, jobs });
      renderFacts({ usage, growth });
      renderPanel('adminPending', pending.map(createPendingRow));
      renderPanel('adminErrors', errors ? errors.map(createErrorRow) : [createFailedRow('Hata kayıtları alınamadı')]);
      renderSection('adminJobs', (jobs || []).map(createJobRow));
      renderPanel('adminInactiveGroups', inactiveGroups
        ? inactiveGroups.map(createInactiveGroupRow)
        : [createFailedRow('Grupların son kayıtları alınamadı')]);
      renderPanel('adminHiddenComments', hiddenComments
        ? hiddenComments.map(createHiddenRow)
        : [createFailedRow('Gizlenen yorumlar alınamadı')]);
      return true;
    } catch (loadError) {
      console.error('Yönetim özeti yüklenemedi:', loadError);
      error.hidden = false;
      summary.hidden = true;
      return false;
    }
  }

  // Kapalı panelde metin ölçülemez; açılınca yeniden bakılır.
  document.querySelectorAll('.admin-overview details').forEach(panel => {
    panel.addEventListener('toggle', () => syncExpandButtons(panel));
  });

  return { load };
})();
