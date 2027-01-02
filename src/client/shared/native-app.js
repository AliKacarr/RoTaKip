// Android uygulaması (Capacitor, mobile/) içinde çalışırken site ile WebView arasındaki farkları kapatır.
// Uygulama canlı siteyi açar; Capacitor köprüsü sayfaya `window.Capacitor` olarak enjekte edilir ve
// eklentilere `window.Capacitor.Plugins` üzerinden ulaşılır. Tarayıcıda bu dosyanın hiçbir etkisi yoktur.
(function () {
    'use strict';

    function isNativeApp() {
        const capacitor = window.Capacitor;
        if (capacitor && typeof capacitor.isNativePlatform === 'function') return capacitor.isNativePlatform();
        return /\bRoTaKipApp\b/.test(navigator.userAgent || '');
    }

    function getPlugin(name) {
        return window.Capacitor?.Plugins?.[name] || null;
    }

    window.isNativeApp = isNativeApp;
    if (!isNativeApp()) return;

    document.documentElement.dataset.nativeApp = 'android';

    // Okuyucuya girip çıkarken bildirim çubuğu gizlenir ya da geri gelir; WebView'in boyu ve yeri değişir. Yeni boyda
    // kare çizilene kadar eski kare kaymış durur, alt menünün altı kesik görünürdü. Bu sırada ekran kitabın kâğıt
    // rengiyle örtülür; boy oturunca kâğıt yumuşakça kalkar.
    // `changeBars` (çubuğu değiştiren yerel çağrı) kâğıt gerçekten ekrana çizildikten sonra yapılır: Android çubuğu
    // hemen gizler, kâğıt henüz çizilmemişse önceki sayfa (ör. Tesbihat) gözle görülür biçimde yukarı kayardı.
    const BARS_WAIT_MS = 250;
    let barsPaper = null;

    function coverBarsChange(color, changeBars) {
        barsPaper?.remove();
        const paper = document.createElement('div');
        paper.className = 'native-bars-paper';
        paper.setAttribute('aria-hidden', 'true');
        paper.style.background = color;
        document.body.appendChild(paper);
        barsPaper = paper;
        // Boy her cihazda değişmez (ör. çentik bir düğmeye denk geliyorsa): süre dolunca beklenmez.
        let timer = 0;
        const settled = () => {
            window.clearTimeout(timer);
            window.removeEventListener('resize', settled);
            window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
                const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                const fade = still ? null : paper.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
                const remove = () => {
                    paper.remove();
                    if (barsPaper === paper) barsPaper = null;
                };
                if (fade) fade.finished.then(remove, remove);
                else remove();
            }));
        };
        // Bu sırada okuyucu yeniden açılıp kapandıysa çağrıyı yeni kâğıt yapar.
        const covered = () => {
            if (barsPaper !== paper) return;
            window.addEventListener('resize', settled);
            timer = window.setTimeout(settled, BARS_WAIT_MS);
            changeBars();
        };
        // Göze görünmeyen bu animasyonun süresi, kâğıdın ilk karesi ekrana gelince işlemeye başlar. Kare saymak
        // yetmez: ağır bir sayfa (kitap) çizilirken kâğıt birkaç kare gecikebilir.
        paper.animate([{ opacity: 0.999 }, { opacity: 1 }], { duration: 40 }).finished.then(covered, covered);
    }

    // Okuyucu açıkken üst bant başlıkla, alt bant sayfa veya açık Görünüm paneliyle birleşir.
    function setupSystemBarsTheme() {
        const plugin = getPlugin('SystemBarsTheme');
        const tabContent = document.getElementById('tabContent');
        if (!plugin?.setTheme || !tabContent) return;

        let reader = null;
        let applied = null;
        let readerPaper = '';
        let statusTimer = 0;
        let barsPending = false;
        let lastScroll = -Infinity;
        const SCROLL_IDLE_MS = 700;
        window.addEventListener('scroll', () => { lastScroll = performance.now(); }, { passive: true });
        const readerChanges = new MutationObserver(() => syncTheme(false));

        function sendTheme() {
            const theme = applied;
            plugin.setTheme(theme).then(result => {
                if (result?.brightnessSupported) document.documentElement.dataset.nativeBrightness = '';
            }).catch(() => {
                if (applied === theme) applied = null;
            });
        }

        // Yalnız üst şerit rengi (okuyucuda `is-quiet` ile değişir) farklıysa pencere zemini kaydırma ve
        // düğme animasyonları sürerken değiştirilmez: hızlı kaydırmada her geçişte yerel pencere yeniden
        // çizilip alt bilgi çubuğu kısa süre kayboluyordu. Geçişler durulunca tek çağrı yapılır.
        function syncTheme(settled) {
            window.clearTimeout(statusTimer);
            statusTimer = 0;
            const nextReader = tabContent.querySelector(':scope > .tab-view-library .library-reader');
            if (reader !== nextReader) {
                readerChanges.disconnect();
                reader = nextReader;
                if (reader) readerChanges.observe(reader, {
                    attributes: true, attributeFilter: ['hidden', 'data-theme', 'class', 'data-appearance', 'data-brightness']
                });
            }

            const reading = reader && !reader.hidden && reader.dataset.theme;
            const dark = reading ? reader.classList.contains('is-dark') : document.body.classList.contains('videos-shorts-view');
            const fallback = dark ? '#3f3f3f' : '#f4f4f9';
            const style = reading && getComputedStyle(reader);
            const paint = name => style && style.getPropertyValue(name).trim() || fallback;
            const paper = paint('--library-reader-bg');
            const color = reading && reader.dataset.appearance ? paint('--book-panel') : paper;
            const statusColor = reading && !reader.classList.contains('is-quiet') ? paint('--book-surface') : paper;
            const brightness = reading ? Number(reader.dataset.brightness) || 0 : 0;
            const theme = { dark, color, statusColor, brightness, bookReader: Boolean(reading) };
            if (applied && Object.keys(theme).every(key => theme[key] === applied[key])) return;
            if (!settled && applied && Object.keys(theme).every(key => key === 'statusColor' || theme[key] === applied[key])) {
                statusTimer = window.setTimeout(() => syncTheme(true), 400);
                return;
            }
            // Kaydırma sürerken (yön değiştirip geri dönülebilir) yerel pencere yeniden çizilmez; kaydırma
            // durduktan sonra tek çağrı yapılır.
            if (settled && applied && performance.now() - lastScroll < SCROLL_IDLE_MS
                && Object.keys(theme).every(key => key === 'statusColor' || theme[key] === applied[key])) {
                statusTimer = window.setTimeout(() => syncTheme(true), SCROLL_IDLE_MS);
                return;
            }
            const barsChange = applied && applied.bookReader !== theme.bookReader;
            const cover = reading ? paper : readerPaper;
            if (reading) readerPaper = paper;
            applied = theme;
            // Gözlemci çizimden önce çalışır: kâğıt, yeni görünümle aynı karede belirir.
            if (barsChange) {
                barsPending = true;
                coverBarsChange(cover, () => {
                    barsPending = false;
                    sendTheme();
                });
            } else if (!barsPending) {
                // Kâğıt beklenirken gelen değişiklikler, çubukla birlikte tek çağrıda gönderilir.
                sendTheme();
            }
        }

        const shellChanges = new MutationObserver(() => syncTheme(false));
        shellChanges.observe(tabContent, { childList: true });
        shellChanges.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        syncTheme(false);
    }

    setupSystemBarsTheme();

    // Google ile giriş (giriş kapısı, Sayfam › Google'ı bağla): @capgo/capacitor-social-login hesap seçiciyi
    // açar ve Google'ın imzaladığı ID token'ı döndürür; sunucu bunu POST /api/account/google ile doğrular.
    // webClientId, sitenin GOOGLE_CLIENT_ID'sidir (token'ın `aud` değeri sunucudakiyle aynı olsun diye).
    // Eklenti yoksa (eski uygulama sürümü) null döner; çağıran web düğmesine düşmez, güncelleme ister.
    let socialLoginInitialized = null;
    window.rotakipGoogleSignIn = async function rotakipGoogleSignIn(webClientId) {
        const SocialLogin = getPlugin('SocialLogin');
        if (!SocialLogin || typeof SocialLogin.login !== 'function') return null;
        if (!socialLoginInitialized) {
            socialLoginInitialized = SocialLogin.initialize({
                google: { webClientId, skipAuthOnlyAuthorizationAfterSignIn: true }
            }).catch(error => {
                socialLoginInitialized = null;
                throw error;
            });
        }
        await socialLoginInitialized;
        const response = await SocialLogin.login({ provider: 'google', options: {} });
        const idToken = response?.result?.idToken;
        if (!idToken) throw new Error('Google giriş bilgisi alınamadı');
        return idToken;
    };

    // Namaz vakti ana ekran aracı (mobile/…/PrayerWidget*.java). Eklentisi olmayan eski uygulama sürümlerinde
    // tanımlanmaz; çağıranlar `window.RoTaKipPrayerWidget?.` ile sorar.
    // - update: Tesbihat sayfası vakitleri yükleyince (prayer-schedule.js) seçili konum ve 31 günlük vakitler araca verilir.
    // - status / pin: Tesbihat › Ana ekran araçları (tesbihat-widgets.js) ve Kitaplık › Kitap kısayolları (book-shortcut.js).
    // - statusBar / setStatusBar: "Bildirim çubuğu" ayarı (açık mı, tema: seffaf | beyaz | siyah).
    // - alerts / setAlert / previewSound / openExactAlarmSettings: vakit uyarıları ve kesin alarm izni.
    // - pickSound / removeSound: cihazdan uyarı sesi ekleme ve silme.
    // statusBar/alerts Tesbihat › Bildirim ayarları sayfasında kullanılır (tesbihat-settings.js).
    const PrayerWidget = window.Capacitor?.isPluginAvailable?.('PrayerWidget') ? getPlugin('PrayerWidget') : null;
    if (PrayerWidget && typeof PrayerWidget.save === 'function') {
        window.RoTaKipPrayerWidget = {
            // Vakit uyarılarını bilen sürüm (1.4+): Tesbihat'ta zil, Bildirim ayarları sayfasını açar.
            hasAlerts: typeof PrayerWidget.alerts === 'function',
            update(payload) {
                if (!payload?.location || !Array.isArray(payload.times) || !payload.times.length) return;
                PrayerWidget.save({ location: payload.location, times: payload.times }).catch(() => {});
            },
            // { canPin, square, wide, mini?, shortcut?, tefekkur? }; ilk 1.4 öncesi derlemelerde yöntem yoksa null. mini (vakit
            // sayacı), shortcut (1x1 Tesbihat kısayolu) ve tefekkur (4x2 Tefekkür araçları) sayıları yalnız onları bilen
            // derlemelerde gelir.
            async status() {
                if (typeof PrayerWidget.status !== 'function') return null;
                try {
                    return await PrayerWidget.status();
                } catch (_error) {
                    return null;
                }
            },
            // size: 'kare' | 'serit' | 'sayac' | 'tesbihat' | 'ayet' | 'hadis' | 'vecize' | 'karisik' | 'aliskanlik' |
            // 'zikirmatik' | 'zikirmatik-mini' (sayac/tesbihat yalnız status() mini/shortcut, Tefekkür araçları yalnız tefekkur, aliskanlik
            // yalnız habit, 'kitap' (Kitaplık kısayolu, options { slug, title, icon: base64 PNG }) yalnız bookShortcut, zikirmatik yalnız zikirmatik, zikirmatik-mini yalnız zikirmatikMini döndürüyorsa; aliskanlik'te options { groupId, groupName }
            // aracın grubunu baştan seçer).
            // Başlatıcının "Ana ekrana ekle" penceresi açıldıysa true.
            async pin(size, options = {}) {
                if (typeof PrayerWidget.pin !== 'function') return false;
                try {
                    return (await PrayerWidget.pin({ ...options, size })).requested === true;
                } catch (_error) {
                    return false;
                }
            },
            // { enabled, theme }; yöntemi olmayan derlemelerde null.
            async statusBar() {
                if (typeof PrayerWidget.statusBar !== 'function') return null;
                try {
                    return await PrayerWidget.statusBar();
                } catch (_error) {
                    return null;
                }
            },
            // { enabled?, theme? } → { enabled, theme, reason? }; reason 'permission': bildirim izni yok.
            async setStatusBar(options) {
                try {
                    return await PrayerWidget.setStatusBar(options);
                } catch (_error) {
                    return null;
                }
            },
            // { once: [{ vakit, enabled, minutes, sound }], vakit: [{ vakit, enabled, sound }], sounds: [{ key, label }],
            //   exact, canNotify }; yöntemi olmayan derlemelerde null (ayar sayfası açılmaz).
            async alerts() {
                if (typeof PrayerWidget.alerts !== 'function') return null;
                try {
                    return await PrayerWidget.alerts();
                } catch (_error) {
                    return null;
                }
            },
            // { kind: 'once' | 'vakit', vakit, enabled?, minutes?, sound? } → alerts() biçimi (+ reason).
            async setAlert(options) {
                try {
                    return await PrayerWidget.setAlert(options);
                } catch (_error) {
                    return null;
                }
            },
            previewSound(sound) {
                PrayerWidget.previewSound?.({ sound }).catch(() => {});
            },
            // Cihazdan uyarı sesi ekleme (1.4.1+; yoksa düğme çizilmez). Dosya seçiciyi açar; alerts() biçimi +
            // added (yeni sesin anahtarı) | cancelled | reason: 'limit' | 'too-large' | 'invalid'.
            canPickSound: typeof PrayerWidget.pickSound === 'function',
            async pickSound() {
                try {
                    return await PrayerWidget.pickSound();
                } catch (_error) {
                    return null;
                }
            },
            // Cihazdan eklenen sesi siler. Silme sonrası kullanılacak sesi yeni sürümler removedSoundFallback ile bildirir.
            async removeSound(sound) {
                try {
                    return await PrayerWidget.removeSound({ sound });
                } catch (_error) {
                    return null;
                }
            },
            async exactAlarm() {
                try {
                    return (await PrayerWidget.exactAlarm()).granted === true;
                } catch (_error) {
                    return true;
                }
            },
            openExactAlarmSettings() {
                PrayerWidget.openExactAlarmSettings?.().catch(() => {});
            },
            // Bildirim ayarları › Sorun giderme (NotificationHealth.java). Yöntemi olmayan eski derlemelerde
            // hasHealth false olur ve sayfa gösterilmez. health(): { notifications, exact, batteryOptimized,
            // backgroundRestricted, autostart, ringerMode, volume, volumeMax, dnd, alertsEnabled, alertSound,
            // statusBar, channels: [{ id, name, kind, blocked, silent }], nextAlert?, timesDays, location }.
            hasHealth: typeof PrayerWidget.health === 'function',
            async health() {
                try {
                    return await PrayerWidget.health();
                } catch (_error) {
                    return null;
                }
            },
            // target: notifications | channel | exact | battery | autostart | sound | dnd; açıldıysa true.
            async openHealthSetting(target, channel) {
                try {
                    return (await PrayerWidget.openHealthSetting({ target, channel: channel || '' })).opened === true;
                } catch (_error) {
                    return false;
                }
            }
        };
    }

    // "Alışkanlıklarım" ana ekran aracı (HabitWidget*.java): bir okuma grubunun bugünkü alışkanlıkları araçtan
    // işaretlenir. Araç kendi anahtarıyla sunucuya yazar (src/server/modules/habit-widget); site yalnız şunları bildirir:
    // - hesap değişti / çıkış yapıldı → önceki hesabın araç anahtarları silinir (setAccount),
    // - uygulamada çetele kaydedildi → o grubu gösteren araç tazelenir (refresh, cetele-store.js).
    // Bu yöntemleri bilmeyen eski derlemelerde tanımlanmaz.
    if (PrayerWidget && typeof PrayerWidget.habitRefresh === 'function') {
        window.RoTaKipHabitWidget = {
            // Başlatıcının "Ana ekrana ekle" penceresi açıldıysa true.
            pin(groupId, groupName) {
                return window.RoTaKipPrayerWidget.pin('aliskanlik', { groupId: groupId || '', groupName: groupName || '' });
            },
            refresh(groupId) {
                PrayerWidget.habitRefresh({ groupId: groupId || '' }).catch(() => {});
            }
        };
        // İnternet yokken (offline) ya da hesap henüz bilinmezken bir şey bildirilmez.
        window.addEventListener('rotakip:account-changed', () => {
            const current = window.RoTaKipAccount?.current?.();
            if (current?.status === 'signed-in' && current.account?._id) {
                PrayerWidget.habitAccount({ accountId: String(current.account._id) }).catch(() => {});
            } else if (current?.status === 'signed-out') {
                PrayerWidget.habitAccount({ accountId: null }).catch(() => {});
            }
        });
    }

    // Alışkanlık hatırlatması (HabitReminders.java): grup sayfasındaki zil (okumalar-reminder.js). Alarmı telefon kurar,
    // internet gerekmez. Bu yöntemleri bilmeyen eski derlemelerde tanımlanmaz, zil gizli kalır.
    if (PrayerWidget && typeof PrayerWidget.habitReminders === 'function') {
        const HABIT_REMINDERS_KEY = 'rotakip:habit-reminders';
        window.RoTaKipHabitReminders = {
            // { groups: { <groupId>: { time, text } } (bu telefonda açık olanlar), exact, canNotify }; okunamazsa null.
            async status() {
                try {
                    return await PrayerWidget.habitReminders();
                } catch (_error) {
                    return null;
                }
            },
            // { groupId, groupName, enabled, time, text } → status() biçimi (+ reason: 'permission').
            async set(options) {
                try {
                    return await PrayerWidget.setHabitReminder(options);
                } catch (_error) {
                    return null;
                }
            }
        };
        // Saat ve metin hesaptan geldi (account-sync.js): başka cihazdaki değişiklik bu telefonda açık olanlara uygulanır.
        window.addEventListener('rotakip:account-synced', async () => {
            try {
                const groups = JSON.parse(window.localStorage.getItem(HABIT_REMINDERS_KEY) || 'null');
                if (!groups || typeof groups !== 'object') return;
                await PrayerWidget.syncHabitReminders({ groups });
                window.dispatchEvent(new CustomEvent('rotakip:habit-reminders-changed'));
            } catch (_error) {
                // Telefondaki saat ve metin olduğu gibi kalır.
            }
        });
    }

    // Zikirmatik ana ekran aracı (ZikirmatikWidget*.java): sayaç uygulamadaki Zikirmatik ile ortaktır. Asıl kayıt
    // uygulamadadır (ZikirmatikWidgetData); tesbihat-zikirmatik.js her değişiklikte kaydın tamamını yazar (save),
    // ekran açılınca ve uygulamaya dönülünce okur (read). Bu yöntemleri bilmeyen eski derlemelerde tanımlanmaz.
    if (PrayerWidget && typeof PrayerWidget.zikirmatik === 'function') {
        window.RoTaKipZikirmatikWidget = {
            // { state: JSON metni | null (hiç yazılmamış), fromApp }; okunamazsa null.
            async read() {
                try {
                    const data = await PrayerWidget.zikirmatik();
                    // Araç titremez; eski derlemelerde açık kalan titreşim ayarı kapatılır (yenileri bu alanı döndürmez).
                    if (data?.vibration) PrayerWidget.saveZikirmatik({ vibration: false }).catch(() => {});
                    return data;
                } catch (_error) {
                    return null;
                }
            },
            // state: localStorage'daki kaydın JSON metni. Çağrılar sırayla işlenir; araçlar hemen yeniden çizilir.
            save(state) {
                PrayerWidget.saveZikirmatik({ state }).catch(() => {});
            },
            // Ana ekrana eklenebiliyorsa ve henüz eklenmiş bir Zikirmatik aracı yoksa true.
            async canOffer() {
                const status = await window.RoTaKipPrayerWidget.status();
                return Boolean(status?.canPin) && status.zikirmatik === 0;
            },
            // Başlatıcının "Ana ekrana ekle" penceresi açıldıysa true.
            pin() {
                return window.RoTaKipPrayerWidget.pin('zikirmatik');
            }
        };
    }

    // Uygulamanın açılış ekranı (kitap ikonu) sayfa gelene kadar ekranda tutulur. Bu dosya çalıştığında
    // sayfanın Ro Ta Kip yükleyicisi (#initialTabLoader, HTML'de hazır) DOM'dadır; açılış ekranı soldurularak
    // kapatılır ve yükleyici görünür. Açılış ekranı dururken WebView kare çizmediği için requestAnimationFrame
    // beklenmez. Çağrı gelmezse uygulama açılış ekranını en geç 4 sn sonra kendisi kapatır (mobile/capacitor.config.json).
    const SplashScreen = getPlugin('SplashScreen');
    if (SplashScreen && typeof SplashScreen.hide === 'function') {
        SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => {});
    }

    // İnternetsiz kullanım: Tesbihat, Tefekkür ve Kitaplık'ta kullanıcının indirdiği koleksiyonlar internet yokken de açılır.
    // İşçi kurulunca kabuğu saklar; içerik (tefekkür metinleri/görselleri, seçili ilin aylık namaz vakitleri,
    // yazı tipleri) sayfa açıldıktan sonra boşta ve en fazla OFFLINE_WARM_INTERVAL_MS'de bir tazelenir.
    const OFFLINE_WORKER_URL = '/offline-worker.js';
    // İşçinin indirdiği içerik listesi değişince sondaki sürüm artırılır: herkes 12 saati beklemeden yeniden indirir.
    const OFFLINE_WARM_KEY = 'rotakip:offline-warmed-at:9';
    const OFFLINE_WARM_INTERVAL_MS = 12 * 60 * 60 * 1000;
    const PRAYER_LOCATION_KEY = 'rotakip:prayer-location'; // prayer-schedule.js
    const DEFAULT_PRAYER_LOCATION_ID = 9541; // prayer-schedule.js (İstanbul merkez)

    function readStorage(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (_error) {
            return null;
        }
    }

    function writeStorage(key, value) {
        try {
            window.localStorage.setItem(key, String(value));
        } catch (_error) {
            // Depolama kapalı: içerik bir sonraki açılışta yeniden tazelenir.
        }
    }

    // İşçi güncellenmişse (uygulama güncellemesinden sonraki ilk açılış) yeni işçi kurulurken `ready` hâlâ
    // ESKİ işçiyi verir; indirme mesajı onun bilmediği içeriği (ör. makale paketi) indirmez, "indirildi" işareti
    // de 12 saat boyunca yeniden denemeyi engellerdi. Bu yüzden yeni işçi etkinleşene kadar (en çok 20 sn) beklenir.
    function waitForWorkerActivation(registration) {
        const pending = registration.installing || registration.waiting;
        if (!pending || pending.state === 'activated') return Promise.resolve();
        return new Promise(resolve => {
            const finish = () => {
                window.clearTimeout(timer);
                pending.removeEventListener('statechange', onChange);
                resolve();
            };
            const onChange = () => {
                if (pending.state === 'activated' || pending.state === 'redundant') finish();
            };
            const timer = window.setTimeout(finish, 20000);
            pending.addEventListener('statechange', onChange);
            onChange();
        });
    }

    async function warmOfflineContent(registered) {
        if (navigator.onLine === false) return;
        const lastWarm = Number(readStorage(OFFLINE_WARM_KEY)) || 0;
        if (Date.now() - lastWarm < OFFLINE_WARM_INTERVAL_MS) return;
        if (registered) await waitForWorkerActivation(registered);
        const registration = await navigator.serviceWorker.ready;
        if (!registration.active) return;
        const storedLocation = Number.parseInt(readStorage(PRAYER_LOCATION_KEY), 10);
        registration.active.postMessage({
            type: 'warm-offline-content',
            prayerLocationId: Number.isInteger(storedLocation) && storedLocation > 0 ? storedLocation : DEFAULT_PRAYER_LOCATION_ID
        });
        writeStorage(OFFLINE_WARM_KEY, Date.now());
    }

    function setupOfflineSupport() {
        if (!('serviceWorker' in navigator)) return;
        const start = () => {
            navigator.serviceWorker.register(OFFLINE_WORKER_URL)
                .then(registered => warmOfflineContent(registered))
                .catch(error => console.warn('İnternetsiz kullanım hazırlanamadı:', error));
        };
        // İlk açılıştaki yüklemeyle yarışmasın: sayfa yüklendikten sonra boşta başlar.
        const startWhenIdle = () => {
            if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 5000 });
            else window.setTimeout(start, 2000);
        };
        // Seçili il sonradan değişirse yeni ilin vakitleri, istendiği anda işçi tarafından saklanır.
        if (document.readyState === 'complete') startWhenIdle();
        else window.addEventListener('load', startWhenIdle, { once: true });
    }

    setupOfflineSupport();

    // Klavye açıkken `html[data-keyboard-open]` konur ve alt menü gizlenir (shell.css).
    // Güncel uygulamada klavye sayfanın üstüne açılır (WebView küçülmez): MainActivity klavye yüksekliğini
    // `RoTaKipKeyboard.setInset` ile bildirir, `--keyboard-inset` olur; alta yaslı paneller (ortak alt panel,
    // video yorumları, giriş kapısı…) bu kadar yukarı çıkar, odaktaki alan da görünür alana kaydırılır.
    // Eski uygulama sürümlerinde klavye açılınca WebView klavyenin üstüne kadar küçülür; o zaman klavye,
    // bir yazı alanı odaktayken pencere yüksekliğinin belirgin biçimde azalmasından anlaşılır.
    const EDITABLE_SELECTOR = [
        'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="file"]):not([type="color"])',
        'textarea',
        '[contenteditable=""]',
        '[contenteditable="true"]'
    ].join(',');
    const KEYBOARD_MIN_SHRINK = 120;
    let viewportBaseline = { width: window.innerWidth, height: window.innerHeight };
    let keyboardFocusTimer = 0;
    let keyboardInset = 0;
    let revealTimer = 0;

    function updateKeyboardState() {
        const { innerWidth: width, innerHeight: height } = window;
        if (width !== viewportBaseline.width) {
            // Ekran döndü: yeni yön için ölçü baştan alınır.
            viewportBaseline = { width, height };
        } else if (height > viewportBaseline.height) {
            viewportBaseline.height = height;
        }
        const editing = Boolean(document.activeElement?.matches?.(EDITABLE_SELECTOR));
        const keyboardOpen = keyboardInset > 0 || (editing && viewportBaseline.height - height > KEYBOARD_MIN_SHRINK);
        document.documentElement.toggleAttribute('data-keyboard-open', keyboardOpen);
    }

    // Alanı kaydırabilecek en yakın üst öğe; sayfanın kendisi için `window`. Alan sabit (fixed) bir katmanın
    // içindeyse ve o katmanda kaydırma alanı yoksa null: arkadaki sayfayı kaydırmak işe yaramaz.
    function scrollableParent(element) {
        for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node;
            if (style.position === 'fixed') return null;
        }
        return window;
    }

    // Odaktaki yazı alanı klavyenin altında kaldıysa içinde bulunduğu kaydırma alanı (panel gövdesi ya da
    // sayfa) onu klavyenin hemen üstüne getirecek kadar kaydırılır. Alta yaslı paneller CSS ile zaten
    // klavyenin üstüne çıkar (`--keyboard-inset`); bu yalnızca panelin/sayfanın içindeki konumu düzeltir.
    function revealFocusedField() {
        const field = document.activeElement;
        if (!keyboardInset || !field?.matches?.(EDITABLE_SELECTOR)) return;
        const rect = field.getBoundingClientRect();
        const visibleBottom = window.innerHeight - keyboardInset - 12;
        const scroller = scrollableParent(field);
        if (!scroller) return;
        const box = scroller === window ? null : scroller.getBoundingClientRect();
        const scrollerTop = box ? box.top : 0;
        const limitBottom = box ? Math.min(visibleBottom, box.bottom - 8) : visibleBottom;
        let delta = rect.bottom - limitBottom;
        // Alan, görünen yükseklikten büyükse (çok satırlı metin) üst kenarı görünür kalsın.
        if (delta > 0 && rect.top - delta < scrollerTop + 8) delta = rect.top - scrollerTop - 8;
        if (delta <= 0) return;
        scroller.scrollBy({ top: delta, behavior: 'smooth' });
    }

    // MainActivity klavyenin WebView'i örten yüksekliğini (CSS px) açılışta ve kapanışta bildirir.
    function setKeyboardInset(value) {
        const inset = Math.max(0, Math.round(Number(value) || 0));
        if (inset === keyboardInset) return;
        keyboardInset = inset;
        const root = document.documentElement;
        if (inset) root.style.setProperty('--keyboard-inset', `${inset}px`);
        else root.style.removeProperty('--keyboard-inset');
        updateKeyboardState();
        window.clearTimeout(revealTimer);
        // Paneller klavyeyle birlikte yukarı kayar (CSS / bottom-sheet.js boy geçişi, ~0.28 sn); ölçü geçiş
        // bitince alınır.
        if (inset) revealTimer = window.setTimeout(revealFocusedField, 400);
    }

    window.RoTaKipKeyboard = Object.freeze({
        setInset: setKeyboardInset,
        inset: () => keyboardInset
    });
    if (window.__rotakipKeyboardInset) setKeyboardInset(window.__rotakipKeyboardInset);
    document.addEventListener('focusin', () => {
        // Klavye açıkken başka bir alana geçilince o alan da görünür olsun.
        if (!keyboardInset) return;
        window.clearTimeout(revealTimer);
        revealTimer = window.setTimeout(revealFocusedField, 120);
    });

    function scheduleKeyboardStateUpdate() {
        // Bir alandan diğerine geçerken odak bir anlığına body'ye düşer; menü yanıp sönmesin.
        window.clearTimeout(keyboardFocusTimer);
        keyboardFocusTimer = window.setTimeout(updateKeyboardState, 120);
    }

    window.addEventListener('resize', updateKeyboardState);
    document.addEventListener('focusin', scheduleKeyboardStateUpdate);
    document.addEventListener('focusout', scheduleKeyboardStateUpdate);

    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
            reader.onerror = () => reject(reader.error || new Error('Dosya okunamadı'));
            reader.readAsDataURL(blob);
        });
    }

    function safeFileName(name, index) {
        const cleaned = String(name || '').replace(/[^\w.\-]+/g, '-').replace(/^-+|-+$/g, '');
        return cleaned || `rotakip-${Date.now()}-${index}.png`;
    }

    // Paylaşım menüsü dosyayı adresinden okur; bu yüzden dosyalar önce uygulamanın önbelleğine yazılır.
    async function writeShareFile(Filesystem, file, index) {
        const result = await Filesystem.writeFile({
            path: `paylasim/${safeFileName(file.name, index)}`,
            data: await blobToBase64(file),
            directory: 'CACHE',
            recursive: true
        });
        return result.uri;
    }

    function hasShareableData(data) {
        if (!data || typeof data !== 'object') return false;
        return Boolean(data.title || data.text || data.url || (Array.isArray(data.files) && data.files.length));
    }

    function abortError() {
        return new DOMException('Paylaşım iptal edildi', 'AbortError');
    }

    // Android WebView Web Share API'yi desteklemez. `navigator.share` native paylaşım menüsüyle
    // yeniden tanımlanır; böylece sitedeki tüm paylaşım düğmeleri olduğu gibi çalışır.
    async function nativeShare(data) {
        const Share = getPlugin('Share');
        if (!Share) throw new DOMException('Paylaşım desteklenmiyor', 'NotAllowedError');
        if (!hasShareableData(data)) throw new TypeError('Paylaşılacak içerik yok');

        const options = { dialogTitle: data.title || 'Paylaş' };
        if (data.title) options.title = data.title;
        if (data.text) options.text = data.text;
        if (data.url) options.url = data.url;

        const files = Array.isArray(data.files) ? data.files.filter(Boolean) : [];
        if (files.length) {
            const Filesystem = getPlugin('Filesystem');
            if (!Filesystem) throw new DOMException('Dosya paylaşımı desteklenmiyor', 'NotAllowedError');
            options.files = await Promise.all(files.map((file, index) => writeShareFile(Filesystem, file, index)));
        }

        try {
            await Share.share(options);
        } catch (error) {
            // Kullanıcı menüyü kapattığında tarayıcıdaki gibi AbortError fırlatılır.
            if (/cancel/i.test(String(error?.message || error))) throw abortError();
            throw error;
        }
    }

    // "Galeriye kaydet": görsel paylaşılan depolamadaki Pictures/RoTaKip klasörüne yazılır; Android 11+ dosyayı
    // kendiliğinden galeriye ekler. Android 9 ve öncesinde depolama izni istenir (manifest: WRITE_EXTERNAL_STORAGE,
    // maxSdkVersion 29), Android 10'da requestLegacyExternalStorage gerekir. Yazılamazsa false döner; çağıran
    // paylaşım menüsüne (rotakipSaveBlob) düşer.
    window.rotakipSaveImageToGallery = async function rotakipSaveImageToGallery(blob, fileName) {
        const Filesystem = getPlugin('Filesystem');
        if (!Filesystem) return false;
        try {
            if (typeof Filesystem.requestPermissions === 'function') {
                const status = await Filesystem.requestPermissions();
                if (status?.publicStorage && status.publicStorage !== 'granted') return false;
            }
            const extension = blob.type === 'image/jpeg' ? 'jpg' : 'png';
            const name = safeFileName(fileName, 0).replace(/\.[a-z0-9]+$/i, '') || `rotakip-${Date.now()}`;
            await Filesystem.writeFile({
                path: `Pictures/RoTaKip/${name}-${Date.now()}.${extension}`,
                data: await blobToBase64(blob),
                directory: 'EXTERNAL_STORAGE',
                recursive: true
            });
            return true;
        } catch (error) {
            console.warn('Görsel galeriye kaydedilemedi:', error);
            return false;
        }
    };

    // Android geri tuşu: önce ekrandaki en üstteki açık katmanı (alttan panel, Paylaşım Tasarla, giriş/profil
    // pencereleri, menü çekmecesi…) kapatır; açık katman yoksa bir önceki sayfaya döner, geçmiş bittiyse
    // uygulamayı arka plana alır (Android'in kök ekrandaki varsayılanı). @capacitor/app'e dinleyici
    // eklenince eklentinin kendi "WebView'da geri git" davranışı kapanır; geri gitme de buradan yapılır.
    //
    // Katmanlar tek tek kaydedilmez: Esc tuşu basılmış gibi davranılır (ortak panel, Paylaşım Tasarla,
    // menü… Esc ile kapanır ve iç içe katmanlarda yalnızca en üsttekini kapatır). Esc bir şey değiştirmezse
    // katmanın kapatma düğmesine, o da yoksa arka planına dokunulmuş sayılır (eski showModal pencereleri).
    // Hiçbiri sayfada değişiklik yapmazsa (katman yanlış tanındıysa) geri tuşu sayfa geri gitmeye düşer.
    const LAYER_SELECTOR = [
        '[aria-modal="true"]',
        '[role="dialog"]',
        '[role="alertdialog"]',
        '.rk-sheet-backdrop',
        'div[id$="Modal"]',
        '#readingEditRestrictionPanel',
        // Kitap okuyucudaki Kaydır çubuğu: geri tuşu önce kaydırmayı kapatır.
        '.book-autoscroll'
    ].join(',');
    // Kapanış animasyonu süren katmanlar açık sayılmaz; art arda basılan geri tuşu sayfayı geri götürür.
    const CLOSING_SELECTOR = '.rk-sheet-backdrop:not(.is-open), .app-menu:not(.is-open), .tesbihat-dialog-backdrop.is-closing';
    const CLOSE_BUTTON_SELECTOR = '[aria-label="Kapat"], [data-close], [data-dismiss], [id^="close"], button[class*="-close"]';

    function isShown(element) {
        if (!element.isConnected || element.closest('[hidden]') || element.closest(CLOSING_SELECTOR)) return false;
        if (element.getClientRects().length === 0) return false;
        const style = window.getComputedStyle(element);
        if (style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
        for (let node = element; node && node !== document.body; node = node.parentElement) {
            if (window.getComputedStyle(node).opacity === '0') return false;
        }
        return true;
    }

    // Öğenin sayfadaki katman sırası: body'ye en yakın, z-index'i olan konumlandırılmış atası belirler.
    function stackLevel(element) {
        let level = 0;
        for (let node = element; node && node !== document.body; node = node.parentElement) {
            const style = window.getComputedStyle(node);
            const zIndex = Number.parseInt(style.zIndex, 10);
            if (style.position !== 'static' && Number.isFinite(zIndex)) level = zIndex;
        }
        return level;
    }

    function topmostLayer() {
        const layers = Array.from(document.querySelectorAll(LAYER_SELECTOR)).filter(isShown);
        // Eşit katmanda DOM'da sonra gelen üsttedir; querySelectorAll belge sırasıyla döner.
        let top = null;
        let topLevel = -Infinity;
        layers.forEach(layer => {
            const level = stackLevel(layer);
            if (level >= topLevel) {
                top = layer;
                topLevel = level;
            }
        });
        return top;
    }

    // Verilen eylem sayfada (DOM'da) bir değişiklik yaptıysa true. Kapatma işlemleri sınıf/stil/hidden
    // değiştirerek ya da öğeyi kaldırarak başladığından değişikliğin olması katmanın kapandığını gösterir.
    function changesPage(action) {
        const observer = new MutationObserver(() => {});
        observer.observe(document.body, { attributes: true, childList: true, subtree: true });
        try {
            action();
        } catch (error) {
            console.warn('Geri tuşu katmanı kapatamadı:', error);
        }
        const changed = observer.takeRecords().length > 0;
        observer.disconnect();
        return changed;
    }

    function closeLayer(layer) {
        const target = layer.contains(document.activeElement) ? document.activeElement : layer;
        const pressEscape = () => target.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true
        }));
        if (changesPage(pressEscape)) return true;

        const root = layer.closest('div[id$="Modal"]') || layer.closest('.rk-sheet-backdrop') || layer;
        const closeButton = Array.from(root.querySelectorAll(CLOSE_BUTTON_SELECTOR)).find(isShown);
        if (closeButton && changesPage(() => closeButton.click())) return true;
        // Arka plana dokunma: eski pencereler `event.target === modal` ile kapanır.
        return changesPage(() => root.click());
    }

    // WebView, ekrana hiç dokunulmadan eklenmiş geçmiş kayıtlarını `canGoBack` saymayabilir (kısayolla açılan kitabın
    // altındaki Kitaplık/Tesbihat, shell-router.js); `rotakipArticles` işareti altta uygulamanın kendi sayfası olduğunu bildirir.
    function goBack(canGoBack) {
        if (canGoBack || window.history.state?.rotakipArticles) {
            window.history.back();
            return;
        }
        minimizeApp();
    }

    function minimizeApp() {
        const App = getPlugin('App');
        if (typeof App?.minimizeApp === 'function') App.minimizeApp().catch(() => App.exitApp?.());
        else App?.exitApp?.();
    }

    function setupBackButton() {
        const App = getPlugin('App');
        if (!App || typeof App.addListener !== 'function') return;
        App.addListener('backButton', ({ canGoBack }) => {
            const layer = topmostLayer();
            // Giriş kapısı gibi kapatılamayan tam ekran katmanlar: geri tuşu uygulamayı arka plana alır.
            if (layer?.closest('[data-back-minimizes]')) {
                minimizeApp();
                return;
            }
            if (layer && closeLayer(layer)) return;
            goBack(canGoBack);
        });
    }

    setupBackButton();

    if (getPlugin('Share')) {
        try {
            Object.defineProperty(navigator, 'share', { value: nativeShare, configurable: true, writable: true });
            Object.defineProperty(navigator, 'canShare', { value: hasShareableData, configurable: true, writable: true });
        } catch (error) {
            console.warn('Native paylaşım bağlanamadı:', error);
        }
    }
})();

// Dosya indirme: tarayıcıda `<a download>`, uygulamada (WebView indirmeyi desteklemez) paylaşım menüsü
// açılır; kullanıcı görseli oradan Galeri/Drive/WhatsApp'a kaydedebilir.
window.rotakipSaveBlob = async function rotakipSaveBlob(blob, fileName) {
    if (window.isNativeApp?.() && typeof navigator.share === 'function') {
        const file = blob instanceof File ? blob : new File([blob], fileName, { type: blob.type || 'image/png' });
        try {
            await navigator.share({ title: 'Kaydet', files: [file] });
        } catch (error) {
            if (error?.name !== 'AbortError') console.warn('Dosya kaydedilemedi:', error);
        }
        return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
