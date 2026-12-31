/**
 * Kayıt sayfalarının (Son İşlemler, Giriş Kayıtları, Site Etkinlik Kayıtları) yer tutucusu:
 * ilk veriler gelene kadar tabloda, sayfalama satırında ve tarih kartlarında gri çubuklar gösterir.
 */
window.LogSkeleton = (function () {
  const ROW_COUNT = 10; // Tablonun bir sayfadaki kayıt sayısı
  const CARD_COUNT = 5;
  const BAR = '<span class="log-skeleton-bar"></span>';

  function show() {
    const columnCount = document.querySelectorAll('.logs-table')[0].querySelectorAll('th').length;
    // Tarih hücresi iki satırdır; satır yüksekliği veri gelince değişmesin.
    const cells = Array.from({ length: columnCount }, (_, index) => (
      `<td><span class="log-skeleton-lines">${index === 0 ? BAR + BAR : BAR}</span></td>`
    )).join('');
    const row = `<tr class="log-skeleton" aria-hidden="true">${cells}</tr>`;
    const card = `<div class="log-skeleton log-skeleton-card" aria-hidden="true">${BAR.repeat(3)}</div>`;

    document.getElementById('logsTableBody').innerHTML = row.repeat(ROW_COUNT);
    document.getElementById('dateSummaryList').innerHTML = card.repeat(CARD_COUNT);
    document.getElementById('paginationInfo').innerHTML =
      '<span class="log-skeleton log-skeleton-bar" aria-hidden="true"></span>';
    document.getElementById('logsSection').setAttribute('aria-busy', 'true');
  }

  function clear() {
    document.querySelectorAll('.log-skeleton').forEach(element => element.remove());
    document.getElementById('logsSection').removeAttribute('aria-busy');
  }

  return { show, clear };
})();

window.LogSkeleton.show();
