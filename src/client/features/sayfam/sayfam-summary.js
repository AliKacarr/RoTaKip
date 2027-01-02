// ==================== Sayfam › okuma özeti ====================
// Hesabın gruplarındaki kişisel okuma özeti: GET /api/my-groups/summary (reading-summary.service.js).
// Profil kartının "en çok" kutuları ve Grup alışkanlıklarım satırları kullanır. Birim (sayfa/dakika) gruptan
// gruba değiştiği için miktarlar toplanmaz. Ayrıntılı istatistikler grup sayfasının Ben bölümündedir.
(function () {
    if (window.RoTaKipSayfamSummary) return;

    let summary = null;
    let loadPromise = null;
    let failed = false;

    function load() {
        if (!loadPromise) {
            loadPromise = fetch('/api/my-groups/summary', { cache: 'no-store', headers: { Accept: 'application/json' } })
                .then(response => {
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    return response.json();
                })
                .then(data => {
                    summary = { groups: Array.isArray(data.groups) ? data.groups : [] };
                    failed = false;
                })
                .catch(error => {
                    console.warn('Okuma özeti alınamadı:', error);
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

    function isPending() {
        return !summary && !failed;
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

    window.RoTaKipSayfamSummary = { load, reset, forGroup, topGroup, isPending };
})();
