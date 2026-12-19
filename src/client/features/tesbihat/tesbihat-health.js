// Tesbihat › Bildirim ayarları › Sorun giderme (/tesbihat?bildirimler=sorun-giderme): yalnız uygulamanın bunu
// bilen sürümlerinde (RoTaKipPrayerWidget.hasHealth). Bildirimlerin gelmesini engelleyebilecek telefon ayarlarını
// (bildirim izni, kapatılmış/sessize alınmış kanallar, kesin alarm, pil kısıtlaması, otomatik başlatma, ses,
// Rahatsız Etmeyin) ve kurulu bildirimleri (sıradaki vakit uyarısı, günlük hatırlatmalar, kayıtlı vakitler)
// gösterir; sorunlu maddenin düğmesi ilgili telefon ayarını açar. Telefon ayarlarından dönünce yeniden kontrol edilir.
// Yerel taraf: mobile/…/NotificationHealth.java (köprü native-app.js health / openHealthSetting).
(function () {
    const ns = window.RoTaKipTesbihat;
    // Android izin penceresini göstermeden reddederse doğrudan telefon ayarlarını aç.
    const PROMPT_SHOWN_MS = 600;
    const LEVEL_ORDER = Object.freeze({ error: 0, warn: 1, info: 2, ok: 3 });
    const LEVEL_ICONS = Object.freeze({
        error: { icon: 'fa-circle-xmark', label: 'Sorun' },
        warn: { icon: 'fa-circle-exclamation', label: 'Uyarı' },
        info: { icon: 'fa-circle-info', label: 'Bilgi' },
        ok: { icon: 'fa-circle-check', label: 'Tamam' }
    });
    // Açılan ekran telefona göre değişir (NotificationHealth.openBattery): uygulamanın pil ekranı, pil iyileştirmesi
    // listesi ya da uygulama bilgisi.
    const BATTERY_HINT = 'Açılan ekranda RoTaKip için "Kısıtlanmamış" (ya da "Kısıtlama yok" / "Optimize etme") seçeneğini seçin; gerekirse önce Pil bölümüne girin.';

    let root = null;
    let bound = false;
    let busy = false;
    let renderSequence = 0;

    function bridge() {
        return window.RoTaKipPrayerWidget || null;
    }

    function local() {
        const notifications = window.RoTaKipLocalNotifications;
        return notifications?.isSupported() ? notifications : null;
    }

    function isAvailable() {
        return Boolean(window.isNativeApp?.() && bridge()?.hasHealth);
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[char]);
    }

    function pad(value) {
        return String(value).padStart(2, '0');
    }

    function clock(date) {
        return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    // "bugün 17:26", "yarın 05:12", "18 Aralık 09:00".
    function when(millis) {
        const at = new Date(millis);
        const today = new Date();
        const startOf = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
        const days = Math.round((startOf(at) - startOf(today)) / 86400000);
        if (days === 0) return `bugün ${clock(at)}`;
        if (days === 1) return `yarın ${clock(at)}`;
        return `${at.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} ${clock(at)}`;
    }

    function channelLabel(channel) {
        if (channel.kind === 'daily') return 'Günlük hatırlatmalar';
        if (channel.kind === 'statusbar') return 'Bildirim çubuğu';
        return channel.name || 'Vakit uyarısı';
    }

    async function dailyState() {
        const notifications = local();
        if (!notifications) return null;
        const enabled = notifications.isEnabled();
        return { enabled, pending: enabled ? await notifications.pending() : null };
    }

    // Madde: { level: error | warn | info | ok, title, text, fix?: { target, channel?, label } }.
    function buildItems(health, daily) {
        const items = [];
        const dailyOn = Boolean(daily?.enabled);
        const anyScheduled = Boolean(health.alertsEnabled) || dailyOn;

        if (!health.notifications) {
            items.push({
                level: 'error',
                title: 'Bildirim izni kapalı',
                text: 'Vakit uyarılarını ve günlük hatırlatmaları almak için RoTaKip bildirimlerine izin verin.',
                fix: { target: 'notifications', label: 'İzin ver' }
            });
        } else {
            items.push({ level: 'ok', title: 'Bildirim izni açık', text: 'Telefon RoTaKip\'in bildirimlerine izin veriyor.' });
            (Array.isArray(health.channels) ? health.channels : []).forEach(channel => {
                if (channel.blocked) {
                    items.push({
                        level: 'error',
                        title: `"${channelLabel(channel)}" bildirimleri kapalı`,
                        text: 'Bu bildirimler telefonun ayarlarından kapatılmış; gelmezler.',
                        fix: { target: 'channel', channel: channel.id, label: 'Aç' }
                    });
                } else if (channel.silent) {
                    items.push({
                        level: 'warn',
                        title: `"${channelLabel(channel)}" sessiz`,
                        text: 'Bu bildirimler telefonun ayarlarında sessize alınmış; ses çıkarmadan gelir.',
                        fix: { target: 'channel', channel: channel.id, label: 'Düzelt' }
                    });
                }
            });
        }

        if (!health.exact) {
            items.push({
                level: anyScheduled ? 'warn' : 'info',
                title: 'Alarmlar ve hatırlatıcılar izni kapalı',
                text: 'Bu izin kapalıyken bildirimler birkaç dakika gecikebilir.',
                fix: { target: 'exact', label: 'İzin ver' }
            });
        } else {
            items.push({ level: 'ok', title: 'Alarmlar ve hatırlatıcılar izni açık', text: 'RoTaKip bildirimleri tam vaktine kurabilir.' });
        }

        if (health.backgroundRestricted) {
            items.push({
                level: 'error',
                title: 'Arka plan kullanımı kısıtlı',
                text: `Uygulama kapalıyken uyarılar ve hatırlatmalar gelmez. ${BATTERY_HINT}`,
                fix: { target: 'battery', label: 'Düzelt' }
            });
        } else if (health.batteryOptimized) {
            items.push({
                level: anyScheduled ? 'warn' : 'info',
                title: 'Pil tasarrufu bildirimleri engelleyebilir',
                text: `Telefon pil için RoTaKip'i kapatıp kurulu bildirimlerini silebilir. ${BATTERY_HINT}`,
                fix: { target: 'battery', label: 'Düzelt' }
            });
        } else {
            items.push({ level: 'ok', title: 'Pil ayarı uygun', text: 'Pil tasarrufu RoTaKip\'i kısıtlamıyor.' });
        }

        // Durumu okunamaz: sorun sayılmaz, yalnız ekran açılır.
        if (health.autostart) {
            items.push({
                level: 'info',
                title: 'Otomatik başlatma (önerilir)',
                text: `${health.manufacturer || 'Bu'} telefonlarda bu izin kapalıysa uygulama kapatılınca bildirimler gelmeyebilir. Açılan listede RoTaKip'i açın.`,
                fix: { target: 'autostart', label: 'Aç' }
            });
        }

        if (health.alertSound || dailyOn) {
            const volume = Number(health.volume);
            const volumeMax = Number(health.volumeMax) || 0;
            if (health.ringerMode === 'silent') {
                items.push({
                    level: 'warn',
                    title: 'Telefon sessizde',
                    text: 'Uyarı sesleri ve ezan çalmaz; bildirimler sessiz gelir.',
                    fix: { target: 'sound', label: 'Ses ayarları' }
                });
            } else if (health.ringerMode === 'vibrate') {
                items.push({
                    level: 'warn',
                    title: 'Telefon titreşimde',
                    text: 'Uyarı sesleri ve ezan çalmaz; bildirimler titreşimle gelir.',
                    fix: { target: 'sound', label: 'Ses ayarları' }
                });
            } else if (volumeMax && volume <= 0) {
                items.push({
                    level: 'warn',
                    title: 'Bildirim sesi kapalı',
                    text: 'Bildirim ses seviyesi en düşükte; uyarı sesleri ve ezan duyulmaz.',
                    fix: { target: 'sound', label: 'Ses ayarları' }
                });
            } else if (volumeMax) {
                items.push({
                    level: 'ok',
                    title: 'Uyarı sesleri çalacak',
                    text: `Bildirim sesi %${Math.round((volume / volumeMax) * 100)} seviyesinde.`
                });
            }
            if (health.dnd) {
                items.push({
                    level: 'warn',
                    title: 'Rahatsız Etmeyin açık',
                    text: 'Açıkken bildirimler sessiz gelebilir ya da hiç görünmeyebilir.',
                    fix: { target: 'dnd', label: 'Ayarlar' }
                });
            }
        }

        const days = Number(health.timesDays) || 0;
        if (days === 0) {
            items.push({
                level: health.alertsEnabled ? 'error' : 'info',
                title: 'Namaz vakitleri telefonda yok',
                text: 'Vakit uyarıları için vakitler gerekir. İnternete bağlıyken Tesbihat sayfasını açın.'
            });
        } else if (days < 3) {
            // Kullanıcının düzeltebileceği bir şey değil (ör. yıl sonunda sunucuda yeni yıl henüz yok): sorun sayılmaz.
            items.push({
                level: 'info',
                title: 'Namaz vakitleri bitmek üzere',
                text: `${days} günlük vakit kaldı. Yeni vakitler yayımlanınca telefon onları kendiliğinden alır.`
            });
        } else {
            items.push({
                level: 'ok',
                title: 'Namaz vakitleri güncel',
                text: `${health.location ? `${health.location} için ` : ''}${days} günlük vakit telefonda kayıtlı.`
            });
        }

        if (!health.alertsEnabled) {
            items.push({
                level: 'info',
                title: 'Açık vakit uyarısı yok',
                text: 'Bildirim ayarlarından istediğiniz vakti açabilirsiniz.'
            });
        } else if (health.nextAlert) {
            items.push({
                level: 'ok',
                title: 'Vakit uyarıları kurulu',
                text: `Sıradaki: ${health.nextAlert.title}, ${when(health.nextAlert.at)}.`
            });
        } else if (days > 0) {
            items.push({
                level: 'warn',
                title: 'Sıradaki vakit uyarısı kurulamadı',
                text: 'Namaz vakitleri yenilenince kurulur. "Bildirimleri yeniden kur" ile tekrar deneyebilirsiniz.'
            });
        }

        if (daily && !daily.enabled) {
            items.push({ level: 'info', title: 'Günlük hatırlatmalar kapalı', text: 'Bildirim ayarlarından açabilirsiniz.' });
        } else if (daily?.pending) {
            const { count, nextAt } = daily.pending;
            items.push(count > 0
                ? {
                    level: 'ok',
                    title: 'Günlük hatırlatmalar kurulu',
                    text: `${count} hatırlatma telefona kurulu.${nextAt ? ` Sıradaki: ${when(nextAt)}.` : ''}`
                }
                : {
                    level: 'error',
                    title: 'Günlük hatırlatmalar kurulamadı',
                    text: 'Telefonda kurulu hatırlatma yok. "Bildirimleri yeniden kur" ile tekrar deneyin.'
                });
        }

        return items
            .map((item, index) => ({ ...item, index }))
            .sort((a, b) => (LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]) || (a.index - b.index));
    }

    async function collect() {
        const [health, daily] = await Promise.all([bridge().health(), dailyState()]);
        if (!health) return null;
        const items = buildItems(health, daily);
        return { items, issues: items.filter(item => item.level === 'error' || item.level === 'warn').length };
    }

    function summaryText(issues) {
        return issues ? `${issues} konuya bakın` : 'Her şey yolunda';
    }

    function itemHtml(item) {
        const icon = LEVEL_ICONS[item.level];
        const fix = item.fix
            ? `<button type="button" class="tesbihat-health-fix" data-fix="${escapeHtml(item.fix.target)}" data-channel="${escapeHtml(item.fix.channel || '')}">${escapeHtml(item.fix.label)}</button>`
            : '';
        return `
            <li class="tesbihat-health-item is-${item.level}">
                <i class="fa-solid ${icon.icon}" role="img" aria-label="${icon.label}"></i>
                <div class="tesbihat-health-body">
                    <strong>${escapeHtml(item.title)}</strong>
                    <p>${escapeHtml(item.text)}</p>
                </div>
                ${fix}
            </li>
        `;
    }

    function draw(result) {
        if (!root) return;
        if (!result) {
            root.innerHTML = '<p class="tesbihat-settings-empty">Bildirim durumu okunamadı. Lütfen tekrar deneyin.</p>';
            return;
        }
        const { items, issues } = result;
        root.innerHTML = `
            <section class="tesbihat-health-summary${issues ? ' has-issues' : ''}" aria-live="polite">
                <span class="tesbihat-health-summary-icon" aria-hidden="true"><i class="fa-solid ${issues ? 'fa-triangle-exclamation' : 'fa-shield-heart'}"></i></span>
                <span class="tesbihat-health-summary-text">
                    <span>Bildirim sağlığı</span>
                    <strong>${summaryText(issues)}</strong>
                </span>
                <span class="tesbihat-health-checked">Kontrol ${clock(new Date())}</span>
            </section>
            <ul class="tesbihat-settings-card tesbihat-health-list">${items.map(itemHtml).join('')}</ul>
            <button type="button" class="tesbihat-health-recheck" data-recheck>
                <i class="fa-solid fa-rotate" aria-hidden="true"></i> Bildirimleri yeniden kur
            </button>
        `;
    }

    async function render() {
        root = document.getElementById('tesbihatHealth');
        if (!root) return;
        if (!bound) {
            bound = true;
            root.addEventListener('click', onClick);
            document.addEventListener('visibilitychange', onVisible);
        }
        if (!isAvailable()) {
            root.innerHTML = '<p class="tesbihat-settings-empty">Sorun giderme RoTaKip Android uygulamasının yeni sürümünde kullanılabilir.</p>';
            return;
        }
        const sequence = ++renderSequence;
        const result = await collect();
        if (sequence === renderSequence) draw(result);
    }

    async function fixIssue(target, channel) {
        const notifications = local();
        if (target === 'notifications' && notifications?.requestPermission) {
            const started = Date.now();
            if (await notifications.requestPermission()) {
                await render();
                return;
            }
            if (Date.now() - started >= PROMPT_SHOWN_MS) {
                ns.toast('Bildirim izni verilmedi. Ayarlar › Uygulamalar › RoTaKip › Bildirimler bölümünden izin verebilirsiniz.', 'error');
                return;
            }
        }
        const opened = await bridge().openHealthSetting(target, channel);
        if (!opened) ns.toast('Bu ayar ekranı açılamadı. Telefonun Ayarlar › Uygulamalar › RoTaKip bölümüne bakın.', 'error');
    }

    async function onClick(event) {
        if (busy) return;
        const fix = event.target.closest('[data-fix]');
        const recheck = event.target.closest('[data-recheck]');
        if (!fix && !recheck) return;
        busy = true;
        root.setAttribute('aria-busy', 'true');
        try {
            if (fix) {
                await fixIssue(fix.dataset.fix, fix.dataset.channel);
                return;
            }
            // Vakit uyarısı health() içinde yeniden kurulur; günlük hatırlatmalar açıksa yeniden zamanlanır.
            if (local()?.isEnabled()) await local().refresh();
            await render();
            ns.toast('Bildirimler yeniden kuruldu.');
        } finally {
            busy = false;
            root.removeAttribute('aria-busy');
        }
    }

    // Telefon ayarlarından dönünce sonuç yenilenir.
    function onVisible() {
        if (document.visibilityState !== 'visible' || !root || root.closest('[hidden]')) return;
        render();
    }

    ns.health = {
        isAvailable,
        render,
        // Bildirim ayarlarındaki "Sorun giderme" satırı için özet.
        async summary() {
            if (!isAvailable()) return null;
            const result = await collect();
            return result ? { issues: result.issues, text: summaryText(result.issues) } : null;
        },
        // Bildirim kurulunca sorulan pencere için (tesbihat-settings.js askSetup): sorun ve uyarı maddeleri
        // [{ level, title }] ya da okunamazsa null.
        async problems() {
            if (!isAvailable()) return null;
            const result = await collect();
            return result
                ? result.items.filter(item => item.level === 'error' || item.level === 'warn').map(({ level, title }) => ({ level, title }))
                : null;
        }
    };
})();
