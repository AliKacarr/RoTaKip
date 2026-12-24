(function () {
    const ns = window.RoTaKipTefekkur;
    const STATES = ns.STAGE_STATES;

    // Podcast'in oynatıcısı (`ns.spotifyEngine`): Spotify'ın gömülü kartı, resmî iFrame API'siyle yönetilir. Sahnenin
    // (tefekkur-ilahi-player.js, `engine`) beklediği yöntem ve durumları taşır; `videoId` burada Spotify bölüm kimliğidir.
    // Bölümün tamamı Spotify hesabı olmadan da çalar. API'nin ele alınan huyları:
    //   - Kart yüklenirken verilen "çal" komutu kaybolur: istek `wantsPlay`de tutulur, kart her hazır olduğunda yinelenir.
    //   - Bölüm açılırken verilen "duraklat" yok sayılır: bölüm çalmaya başlar başlamaz duraklatılır (`cancelStart`).
    //   - Ayrı bir "bitti" olayı yoktur: konum sürenin sonuna gelince bitmiş sayılır.
    //   - Sunucu ara sıra kartı göndermez (504) ve hata bildirmez: kart süresi içinde hazır olmazsa yeniden yüklenir.
    const API_SRC = 'https://open.spotify.com/embed/iframe-api/v1';
    const URI_PREFIX = 'spotify:episode:';
    const API_TIMEOUT_MS = 10000;
    const READY_TIMEOUT_MS = 8000;
    const MAX_RELOADS = 3;
    // Kart hazırken "çal" denip bu sürede ses gelmediyse (tarayıcı kendiliğinden başlatmaya izin vermedi, bağlantı koptu).
    const START_TIMEOUT_MS = 20000;
    const END_TOLERANCE_MS = 300;
    const SEEK_SETTLE_MS = 4000;
    const SEEK_TOLERANCE_S = 2;

    let library = null;
    let apiPromise = null;

    function loadApi() {
        // Betik, beklemekten vazgeçildikten sonra gelmiş olabilir.
        if (library) return Promise.resolve(library);
        if (apiPromise) return apiPromise;
        apiPromise = new Promise((resolve, reject) => {
            const timer = window.setTimeout(() => reject(new Error('Spotify oynatıcısı zamanında yüklenemedi')), API_TIMEOUT_MS);
            window.SpotifyIframeConfig = { ...window.SpotifyIframeConfig, locale: 'tr' };
            window.onSpotifyIframeApiReady = api => {
                window.clearTimeout(timer);
                library = api;
                resolve(api);
            };
            window.loadExternalScriptOnce(API_SRC).catch(error => {
                window.clearTimeout(timer);
                reject(error);
            });
        }).catch(error => {
            apiPromise = null;
            throw error;
        });
        return apiPromise;
    }

    function createPlayer(api, host, { videoId, startSeconds, events }) {
        const wrapper = host.parentElement;
        let controller = null;
        let uri = '';
        let state = STATES.UNSTARTED;
        let position = 0;
        let duration = 0;
        // Kart yüklendi ve komut alabiliyor.
        let loaded = false;
        // Kart bu yüklemede çalmaya başladı (sarma ancak bundan sonra işler).
        let started = false;
        // Bölüm açılamadı; Oynat yeniden yükler.
        let failed = false;
        let wantsPlay = false;
        let cancelStart = false;
        let reloads = 0;
        let seekTarget = null;
        let readyTimer = 0;
        let startTimer = 0;
        let destroyed = false;

        function currentId() {
            return uri.slice(URI_PREFIX.length);
        }

        function setState(next) {
            if (state === next) return;
            state = next;
            events.onStateChange({ data: next });
        }

        function clearTimers() {
            window.clearTimeout(readyTimer);
            window.clearTimeout(startTimer);
        }

        function fail() {
            clearTimers();
            failed = true;
            wantsPlay = false;
            setState(STATES.PAUSED);
            events.onError({ data: 'timeout' });
        }

        function openCard() {
            loaded = false;
            started = false;
            clearTimers();
            controller.loadEntity(uri, false, Math.floor(position));
            readyTimer = window.setTimeout(() => {
                if (reloads < MAX_RELOADS) {
                    reloads += 1;
                    openCard();
                } else {
                    fail();
                }
            }, READY_TIMEOUT_MS);
        }

        function start(command) {
            controller[command]();
            window.clearTimeout(startTimer);
            startTimer = window.setTimeout(fail, START_TIMEOUT_MS);
        }

        function open(id, seconds, autoplay) {
            uri = `${URI_PREFIX}${id}`;
            position = Math.max(0, Number(seconds) || 0);
            duration = 0;
            reloads = 0;
            failed = false;
            cancelStart = false;
            seekTarget = null;
            wantsPlay = autoplay;
            openCard();
            setState(autoplay ? STATES.BUFFERING : STATES.CUED);
        }

        function handleReady() {
            if (destroyed || !uri) return;
            loaded = true;
            window.clearTimeout(readyTimer);
            if (wantsPlay) start('resume');
        }

        // Sarma ve baştan başlatma sonrası kart bir süre eski konumu bildirir; yeni konuma yetişene dek istenen saniye geçerlidir.
        function settle(seconds) {
            if (!seekTarget) return true;
            if (Math.abs(seconds - seekTarget.seconds) > SEEK_TOLERANCE_S && Date.now() < seekTarget.until) return false;
            seekTarget = null;
            return true;
        }

        function aim(seconds) {
            position = seconds;
            seekTarget = { seconds, until: Date.now() + SEEK_SETTLE_MS };
        }

        function handleUpdate({ data }) {
            // Bölüm değişirken önceki kartın son bildirimleri gelebilir.
            if (destroyed || data.playingURI !== uri) return;
            if (data.duration > 0) duration = data.duration / 1000;
            if (settle(data.position / 1000)) {
                position = data.position / 1000;
                if (started && data.duration > 0 && data.position >= data.duration - END_TOLERANCE_MS) {
                    setState(STATES.ENDED);
                    return;
                }
            }
            if (data.isPaused) {
                // Bölüm açılırken de "duraklatıldı" bildirilir; o sırada beklenen çalmadır.
                if (!wantsPlay && !data.isBuffering) setState(STATES.PAUSED);
                return;
            }
            if (data.isBuffering) {
                if (!cancelStart) setState(STATES.BUFFERING);
                return;
            }
            clearTimers();
            started = true;
            failed = false;
            wantsPlay = false;
            if (cancelStart) {
                cancelStart = false;
                controller.pause();
                return;
            }
            setState(STATES.PLAYING);
        }

        // Denetleyici, betiğin verdiği öğenin yerine iframe'i koyar; bölüm ayrıca açılır.
        api.createController(host, { width: '100%', height: '100%' }, created => {
            controller = created;
            controller.addListener('ready', handleReady);
            controller.addListener('playback_update', handleUpdate);
            open(videoId, startSeconds, false);
            // Sahne, `create()` dönmeden hazır bildirimi beklemez.
            window.setTimeout(() => {
                if (!destroyed) events.onReady();
            }, 0);
        });

        return {
            getIframe: () => wrapper.querySelector('iframe'),
            getPlayerState: () => state,
            getCurrentTime: () => position,
            getDuration: () => duration,
            loadVideoById: request => open(request.videoId, request.startSeconds, true),
            cueVideoById: request => open(request.videoId, request.startSeconds, false),
            playVideo() {
                cancelStart = false;
                if (failed) {
                    open(currentId(), position, true);
                    return;
                }
                const ended = state === STATES.ENDED;
                wantsPlay = true;
                setState(STATES.BUFFERING);
                if (ended) aim(0);
                if (loaded) start(ended ? 'restart' : 'resume');
            },
            pauseVideo() {
                window.clearTimeout(startTimer);
                cancelStart = loaded && wantsPlay;
                wantsPlay = false;
                controller.pause();
                setState(STATES.PAUSED);
            },
            seekTo(seconds) {
                if (!started || state === STATES.ENDED) {
                    open(currentId(), seconds, wantsPlay);
                    return;
                }
                aim(seconds);
                controller.seek(Math.floor(seconds));
            },
            destroy() {
                destroyed = true;
                clearTimers();
                controller?.destroy();
            }
        };
    }

    ns.spotifyEngine = Object.freeze({ load: loadApi, create: createPlayer });
})();
