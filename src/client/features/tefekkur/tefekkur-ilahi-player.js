(function () {
    const ns = window.RoTaKipTefekkur;
    const edge = window.RoTaKipMiniEdge;

    // Oynatıcı sahnesi fabrikası (`ns.createStage`): İlahiler, Kur'an-ı Kerim ve seriler (Siyer, Dört Halife, Kırmızı Asa,
    // Risale-i Nur kitapları, Podcast) birer örnek kullanır. Sahnenin içindeki oynatıcıyı `engine` kurar: varsayılanı aşağıdaki
    // YouTube'dur, Podcast'inki Spotify'dır (tefekkur-podcast-player.js).
    // Her örnek tek bir iframe'i, `document.body`'ye bağlı kalıcı bir "sahne" içinde yaşatır.
    // Sekme görünümü DOM'dan sökülünce iframe taşınmaz (taşınan iframe baştan yüklenir). Sahne iki durumdadır:
    //  - full: İlahi sayfasındaki yer tutucunun (slot) üstüne oturur (`absolute`, belge koordinatı); kaydırma
    //    tarayıcıya bırakılır, konum yalnız yerleşim değişince eşitlenir.
    //  - mini: Sağ alt köşede küçülür; sürüklenebilir, dokununca bölümün sayfası açılır.
    // iframe fare/dokunma olaylarını yuttuğu için mini durumda üstüne şeffaf bir "kalkan" konur.
    const API_SRC = 'https://www.youtube.com/iframe_api';
    const PLAYER_HOST = 'https://www.youtube-nocookie.com';
    const API_TIMEOUT_MS = 8000;
    const STATES = Object.freeze({ UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 });
    const DRAG_THRESHOLD = 6;
    const EDGE_MARGIN = 8;
    const MINI_MARGIN = 12;

    let apiPromise = null;

    function loadApi() {
        if (window.YT && typeof window.YT.Player === 'function') return Promise.resolve(window.YT);
        if (apiPromise) return apiPromise;
        apiPromise = new Promise((resolve, reject) => {
            const timer = window.setTimeout(() => reject(new Error('YouTube oynatıcısı zamanında yüklenemedi')), API_TIMEOUT_MS);
            const previousReady = window.onYouTubeIframeAPIReady;
            window.onYouTubeIframeAPIReady = function onYouTubeIframeAPIReady() {
                window.clearTimeout(timer);
                if (typeof previousReady === 'function') {
                    try {
                        previousReady();
                    } catch (_error) {
                        // Başka bir modülün geri çağrısı oynatıcıyı engellememeli.
                    }
                }
                resolve(window.YT);
            };
            const load = typeof window.loadExternalScriptOnce === 'function'
                ? window.loadExternalScriptOnce(API_SRC)
                : Promise.reject(new Error('Betik yükleyici bulunamadı'));
            load.catch(error => {
                window.clearTimeout(timer);
                reject(error);
            });
        }).catch(error => {
            apiPromise = null;
            throw error;
        });
        return apiPromise;
    }

    // Motor: `load()` oynatıcının betiğini yükler; `create()` oynatıcıyı `host` öğesinin yerine kurar ve YT.Player'ın
    // sahnede kullanılan yöntemlerini, olaylarını ve durum kodlarını taşıyan bir nesne döndürür.
    const youtubeEngine = Object.freeze({
        load: loadApi,
        create(YT, host, { videoId, startSeconds, events }) {
            return new YT.Player(host, {
                host: PLAYER_HOST,
                videoId,
                width: '100%',
                height: '100%',
                playerVars: {
                    autoplay: 0,
                    controls: 1,
                    playsinline: 1,
                    rel: 0,
                    iv_load_policy: 3,
                    modestbranding: 1,
                    start: startSeconds,
                    enablejsapi: 1,
                    origin: window.location.origin
                },
                events
            });
        }
    });

    // `options`: id (sahne kimliği), className (renk vb. için ek sınıf), frameTitle, closeLabel, engine (yukarıda).
    function createStage({ id, className = '', frameTitle, closeLabel, engine = youtubeEngine }) {
        let stage = null;
        let player = null;
        let playerPromise = null;
        let ready = false;
        // Oynatıcı hazır olmadan Oynat'a basıldıysa istek hatırlanır, hazır olunca uygulanır.
        let pendingPlay = false;
        // Çalması istendi (Oynat, satır, otomatik geçiş); yalnız hazır bekletilende false. Hata olayıyla birlikte bildirilir.
        let playRequested = false;
        // Yüklü video hata verdi: YouTube artık Oynat'a yanıt vermez, video yeniden yüklenir. (Zamanında başlamayan podcast
        // bölümünü, `timeout`, Spotify motoru kendisi yeniden dener.)
        let failed = false;
        let currentVideoId = '';
        let currentStart = 0;
        let mode = 'hidden';
        let slot = null;
        let frameRequest = 0;
        let lastRect = '';
        let miniPosition = null;
        let miniEdge = null; // 'left' | 'right': ekran kenarına yaslanmış (yalnız sekme görünür)
        let miniDragging = false;
        let miniPlacement = null; // sürükleme sırasındaki son yerleşim (bkz. RoTaKipMiniEdge.dragPlacement)
        let edgeTab = null;
        let handlers = {};
        let info = { title: '', channel: '' };
        let color = '';
        let progressTimer = 0;

        // Mini oynatıcının altındaki başlık ve kanal satırı.
        function applyInfo(element = stage) {
            if (!element) return;
            element.querySelector('.tefekkur-ilahi-mini-info strong').textContent = info.title;
            element.querySelector('.tefekkur-ilahi-mini-info span').textContent = info.channel;
        }

        // Mini oynatıcının ilerleme çizgisinin rengi (birden çok bölüme hizmet eden sahnede bölümle değişir).
        function applyColor() {
            if (stage && color) stage.style.setProperty('--ilahi-color', color);
        }

        // Mini oynatıcının alt kenarındaki ilerleme çizgisi; yalnız mini hâldeyken izlenir.
        function updateProgress() {
            const bar = stage?.querySelector('.tefekkur-ilahi-mini-progress span');
            if (!bar || !ready) return;
            const duration = Number(player.getDuration()) || 0;
            const time = Number(player.getCurrentTime()) || 0;
            bar.style.width = duration > 0 ? `${Math.min(100, (time / duration) * 100)}%` : '0%';
        }

        function stopProgress() {
            window.clearInterval(progressTimer);
            progressTimer = 0;
        }

        function startProgress() {
            stopProgress();
            updateProgress();
            progressTimer = window.setInterval(updateProgress, 500);
        }

        function createElement() {
            const element = document.createElement('div');
            element.id = id;
            element.className = `tefekkur-ilahi-stage ${className}`.trim();
            element.hidden = true;
            element.innerHTML = `
                <div class="tefekkur-ilahi-frame">
                    <div class="tefekkur-ilahi-host"></div>
                    <div class="tefekkur-ilahi-shield" aria-hidden="true"></div>
                    <div class="tefekkur-ilahi-mini-controls">
                        <button type="button" class="is-corner" data-mini="close" aria-label="${closeLabel}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                        <button type="button" class="is-main" data-mini="toggle" aria-label="Duraklat"><i class="fa-solid fa-pause" aria-hidden="true"></i></button>
                    </div>
                    <div class="tefekkur-ilahi-mini-progress" aria-hidden="true"><span></span></div>
                </div>
                <div class="tefekkur-ilahi-mini-info">
                    <strong></strong>
                    <span></span>
                </div>
            `;
            element.querySelector('.tefekkur-ilahi-mini-controls').addEventListener('click', event => {
                const action = event.target.closest('[data-mini]')?.dataset.mini;
                if (action === 'close') handlers.onMiniClose?.();
                else if (action === 'toggle') handlers.onMiniToggle?.();
            });
            applyInfo(element);
            bindDrag(element.querySelector('.tefekkur-ilahi-shield'), element.querySelector('.tefekkur-ilahi-mini-info'));
            document.body.appendChild(element);
            edgeTab = edge.createTab({ label: 'Oynatıcıyı göster', onOpen: unfoldFromEdge, onPullStart: pullStart, onPull: pull, onPullEnd: pullEnd });
            return element;
        }

        function clampPosition(left, top) {
            const rect = stage.getBoundingClientRect();
            const area = edge.bounds();
            return {
                left: Math.min(Math.max(left, area.left + EDGE_MARGIN), Math.max(area.left + EDGE_MARGIN, area.right - rect.width - EDGE_MARGIN)),
                top: Math.min(Math.max(top, EDGE_MARGIN), Math.max(EDGE_MARGIN, window.innerHeight - rect.height - EDGE_MARGIN))
            };
        }

        // Varsayılan konum sağ alttır; alt menü ekranın altındaysa (mobil) onun, kitap açıksa okuyucunun düğmelerinin üstünde durur.
        function defaultMiniPosition() {
            const rect = stage.getBoundingClientRect();
            let bottom = MINI_MARGIN;
            const obstacles = [document.getElementById('appNavigation'), document.querySelector('.library-reader:not([hidden]) .book-shortcuts')];
            obstacles.filter(Boolean).forEach(obstacle => {
                const area = obstacle.getBoundingClientRect();
                if (area.height > 0 && area.top > window.innerHeight / 2) bottom = window.innerHeight - area.top + MINI_MARGIN;
            });
            return { left: edge.bounds().right - rect.width - MINI_MARGIN, top: window.innerHeight - rect.height - bottom };
        }

        function applyMiniPosition() {
            if (!stage || mode !== 'mini') return;
            const target = miniPosition || defaultMiniPosition();
            const position = clampPosition(target.left, target.top);
            const rect = stage.getBoundingClientRect();
            let left = position.left;
            let side = null;
            let progress = 1;
            if (miniDragging) {
                // Sürüklerken yerleşim parmağın ham konumundan çıkar: oynatıcı kenardan taşabilir; ekranda az
                // kısmı kalınca yanına sekme eklenir (bırakılırsa kenara yaslanır).
                const placement = edge.dragPlacement(target.left, rect.width, pullOrigin ? 0 : undefined);
                miniPlacement = placement;
                left = placement.left;
                side = placement.side;
                progress = placement.progress;
            } else if (miniEdge) {
                left = edge.hiddenLeft(miniEdge, rect.width);
                side = miniEdge;
            }
            stage.classList.toggle('is-edge', Boolean(miniEdge) && !miniDragging);
            stage.style.left = `${Math.round(left)}px`;
            stage.style.top = `${Math.round(position.top)}px`;
            // Sekme oynatıcıyla aynı yükseklikte; kenarda ya da kenara yaklaşan oynatıcının arkasında durur.
            if (side) edgeTab?.show(side, left, position.top, rect.width, rect.height, parseFloat(window.getComputedStyle(stage).borderTopLeftRadius) || 12, progress);
            else edgeTab?.hide();
        }

        // Kenardaki sekme içeri sürüklenince oynatıcı ekran kenarından parmakla birlikte dışarı çıkar
        // (gizlemenin tersi). Bırakınca yarısından fazlası görünüyorsa açık kalır, değilse kenara geri yaslanır.
        let pullOrigin = null;

        function pullStart() {
            if (!stage || !miniEdge) return;
            const rect = stage.getBoundingClientRect();
            pullOrigin = {
                left: miniEdge === 'right' ? edge.bounds().right : edge.bounds().left - rect.width,
                top: (miniPosition || defaultMiniPosition()).top
            };
            miniDragging = true;
            miniPlacement = null;
        }

        function pull(dx, dy) {
            if (!pullOrigin) return;
            miniPosition = { left: pullOrigin.left + dx, top: clampPosition(0, pullOrigin.top + dy).top };
            applyMiniPosition();
        }

        function pullEnd() {
            if (!pullOrigin) return;
            pullOrigin = null;
            miniDragging = false;
            miniEdge = miniPlacement ? miniPlacement.side : null;
            miniPlacement = null;
            if (!miniEdge) miniPosition = clampPosition(miniPosition.left, miniPosition.top);
            settleAll();
            applyMiniPosition();
        }

        // Konum geçişi (oynatıcı + kenar sekmesi birlikte kayar).
        function settleAll() {
            edge.settle(stage);
            if (edgeTab) edge.settle(edgeTab.element);
        }

        // Mini oynatıcı yeniden kurulurken önceki konum/yaslanma unutulur; varsayılan konum (sağ alt) kullanılır.
        function resetMiniPlacement() {
            miniPosition = null;
            miniEdge = null;
            miniDragging = false;
            miniPlacement = null;
            pullOrigin = null;
            edgeTab?.hide();
            stage?.classList.remove('is-edge', 'is-settling');
        }

        // Kenardaki sekmeye dokununca oynatıcı o kenardan içeri açılır.
        function unfoldFromEdge() {
            if (!stage || !miniEdge) return;
            const width = stage.getBoundingClientRect().width;
            miniPosition = { left: edge.openLeft(miniEdge, width, MINI_MARGIN), top: (miniPosition || defaultMiniPosition()).top };
            miniEdge = null;
            edge.settle(stage);
            applyMiniPosition();
        }

        // Sürükleme `pointer` olaylarıyla, dokunma (açma) ise `click` ile işlenir. Açma `pointerup`'ta yapılırsa
        // tarayıcının ardından ürettiği click, sayfa açıldıktan sonra parmağın altında kalan düğmeye (Önceki,
        // liste satırı vb.) düşer ve ilahi baştan başlar.
        // Video kalkanı ve altındaki başlık/kanal satırı aynı sürükleme ve açma davranışını paylaşır.
        function bindDrag(...handles) {
            let drag = null;
            let dragged = false;
            const fling = edge.createFlingTracker();
            handles.forEach(bindHandle);

            function bindHandle(shield) {
                shield.addEventListener('pointerdown', event => {
                    if (mode !== 'mini' || (event.pointerType === 'mouse' && event.button !== 0)) return;
                    const rect = stage.getBoundingClientRect();
                    dragged = false;
                    drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, left: rect.left, top: rect.top, width: rect.width };
                    fling.reset(event);
                    shield.setPointerCapture?.(event.pointerId);
                });
                shield.addEventListener('pointermove', event => {
                    if (!drag || event.pointerId !== drag.id) return;
                    fling.add(event);
                    const dx = event.clientX - drag.startX;
                    const dy = event.clientY - drag.startY;
                    if (!dragged && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
                    dragged = true;
                    miniDragging = true;
                    // Sol koordinat sınırlanmaz (ham); dikey sınırlanır.
                    miniPosition = { left: drag.left + dx, top: clampPosition(0, drag.top + dy).top };
                    applyMiniPosition();
                });
                const finish = event => {
                    if (!drag || event.pointerId !== drag.id) return;
                    shield.releasePointerCapture?.(event.pointerId);
                    drag = null;
                    if (!dragged) return;
                    // Oynatıcı kenara doğru fırlatıldıysa ya da yarısından fazlası ekran dışındaysa (sekme çıkmışsa)
                    // bırakınca kenara yaslanır.
                    miniDragging = false;
                    miniEdge = fling.side(event, stage.getBoundingClientRect()) || (miniPlacement ? miniPlacement.side : null);
                    miniPlacement = null;
                    if (!miniEdge) miniPosition = clampPosition(miniPosition.left, miniPosition.top);
                    settleAll();
                    applyMiniPosition();
                };
                shield.addEventListener('pointerup', finish);
                shield.addEventListener('pointercancel', finish);
                shield.addEventListener('click', () => {
                    if (dragged) {
                        dragged = false;
                        return;
                    }
                    if (mode === 'mini') handlers.onMiniOpen?.();
                });
            }
        }

        function syncToSlot() {
            frameRequest = 0;
            if (mode !== 'full' || !stage) return;
            if (slot && slot.isConnected) {
                const rect = slot.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) {
                    // Sahne `absolute` olduğundan konum belge koordinatındadır (görünüm + kaydırma).
                    const left = rect.left + window.scrollX;
                    const top = rect.top + window.scrollY;
                    const key = `${left}|${top}|${rect.width}|${rect.height}`;
                    if (key !== lastRect) {
                        lastRect = key;
                        stage.style.left = `${left}px`;
                        stage.style.top = `${top}px`;
                        stage.style.width = `${rect.width}px`;
                        stage.style.height = `${rect.height}px`;
                    }
                    stage.style.visibility = '';
                } else {
                    stage.style.visibility = 'hidden';
                }
            }
            frameRequest = window.requestAnimationFrame(syncToSlot);
        }

        function stopSync() {
            if (frameRequest) window.cancelAnimationFrame(frameRequest);
            frameRequest = 0;
        }

        function setToggleIcon(playing) {
            const button = stage?.querySelector('[data-mini="toggle"]');
            if (!button) return;
            button.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
            button.querySelector('i').className = `fa-solid ${playing ? 'fa-pause' : 'fa-play'}`;
        }

        // Oynatıcıyı (yoksa sahneyi de) kurar. `videoId` hazır olunca hazırlanır (otomatik başlamaz);
        // `startSeconds` verilirse video o saniyeden başlar (kaldığı yerden devam).
        function ensure(videoId, { startSeconds = 0 } = {}) {
            if (playerPromise) return playerPromise;
            currentVideoId = videoId;
            currentStart = Math.max(0, Math.floor(Number(startSeconds) || 0));
            const initialStart = currentStart;
            stage = stage || createElement();
            applyColor();
            const owner = stage;
            const attempt = engine.load().then(library => new Promise((resolve, reject) => {
                // Betik inerken sahne kapatıldıysa (yerine yenisi açılmış olabilir) oynatıcı kurulmaz.
                if (stage !== owner) {
                    reject(new Error('Oynatıcı hazırlanırken kapatıldı'));
                    return;
                }
                const timer = window.setTimeout(() => reject(new Error('Oynatıcı hazırlanamadı')), API_TIMEOUT_MS);
                player = engine.create(library, stage.querySelector('.tefekkur-ilahi-host'), {
                    videoId,
                    startSeconds: initialStart,
                    events: {
                        onReady() {
                            window.clearTimeout(timer);
                            ready = true;
                            const frame = player.getIframe();
                            frame.classList.add('tefekkur-ilahi-frame-element');
                            frame.title = frameTitle;
                            // Video gelince mini oynatıcının boyu değişebilir; altındaki düğmelere taşmasın.
                            applyMiniPosition();
                            // Hazır olmadan önce başka bir video istendiyse o hazırlanır.
                            const changed = currentVideoId && (currentVideoId !== videoId || currentStart !== initialStart);
                            if (pendingPlay) {
                                pendingPlay = false;
                                if (changed) player.loadVideoById({ videoId: currentVideoId, startSeconds: currentStart });
                                else player.playVideo();
                            } else if (changed) {
                                player.cueVideoById({ videoId: currentVideoId, startSeconds: currentStart });
                            }
                            resolve(api);
                        },
                        onStateChange(event) {
                            setToggleIcon(event.data === STATES.PLAYING || event.data === STATES.BUFFERING);
                            if (event.data === STATES.PLAYING) playRequested = true;
                            handlers.onState?.(event.data);
                        },
                        onError(event) {
                            failed = event.data !== 'timeout';
                            handlers.onError?.(event.data, playRequested);
                        }
                    }
                });
            }));
            playerPromise = attempt.catch(error => {
                if (stage === owner) destroy();
                throw error;
            });
            return playerPromise;
        }

        // Bölüm sayfası: sahne yer tutucunun üstüne oturur.
        function attach(slotElement) {
            if (!stage) return;
            slot = slotElement;
            mode = 'full';
            lastRect = '';
            resetMiniPlacement();
            stage.classList.remove('is-mini');
            stage.classList.add('is-full');
            stage.hidden = false;
            stage.style.visibility = '';
            stopProgress();
            stopSync();
            syncToSlot();
        }

        // Başka bir görünüm ya da sekme: sahne köşede küçülür.
        function dock() {
            if (!stage) return;
            stopSync();
            slot = null;
            mode = 'mini';
            stage.classList.remove('is-full');
            stage.classList.add('is-mini');
            stage.style.width = '';
            stage.style.height = '';
            stage.style.visibility = '';
            stage.hidden = false;
            applyMiniPosition();
            startProgress();
        }

        function hideStage() {
            stopSync();
            stopProgress();
            mode = 'hidden';
            slot = null;
            resetMiniPlacement();
            if (stage) stage.hidden = true;
        }

        function destroy() {
            stopSync();
            stopProgress();
            try {
                player?.destroy();
            } catch (_error) {
                // Oynatıcı zaten kaldırılmış.
            }
            stage?.remove();
            edgeTab?.remove();
            edgeTab = null;
            miniEdge = null;
            miniPosition = null;
            miniDragging = false;
            stage = null;
            player = null;
            playerPromise = null;
            ready = false;
            pendingPlay = false;
            playRequested = false;
            failed = false;
            currentVideoId = '';
            currentStart = 0;
            mode = 'hidden';
            slot = null;
        }

        function stateCode() {
            return ready ? player.getPlayerState() : STATES.UNSTARTED;
        }

        const api = {
            STATES,
            attach,
            configure(nextHandlers) {
                handlers = nextHandlers || {};
            },
            currentTime: () => (ready ? Number(player.getCurrentTime()) || 0 : 0),
            duration: () => (ready ? Number(player.getDuration()) || 0 : 0),
            destroy,
            dock,
            ensure,
            exists: () => Boolean(stage),
            hideStage,
            isDocked: () => mode === 'mini',
            isPlaying: () => stateCode() === STATES.PLAYING || stateCode() === STATES.BUFFERING,
            load(videoId, { autoplay = true, startSeconds = 0 } = {}) {
                currentVideoId = videoId;
                currentStart = Math.max(0, Math.floor(Number(startSeconds) || 0));
                playRequested = Boolean(autoplay);
                failed = false;
                if (!ready) {
                    pendingPlay = Boolean(autoplay);
                    return;
                }
                if (autoplay) player.loadVideoById({ videoId, startSeconds: currentStart });
                else player.cueVideoById({ videoId, startSeconds: currentStart });
            },
            pause() {
                pendingPlay = false;
                playRequested = false;
                if (ready) player.pauseVideo();
            },
            play() {
                if (ready && failed) {
                    api.load(currentVideoId, { startSeconds: api.currentTime() || currentStart });
                    return;
                }
                playRequested = true;
                if (ready) player.playVideo();
                else pendingPlay = true;
            },
            // Oynatıcı hazırlanırken Oynat'a basıldı; hazır olunca çalacak.
            isPendingPlay: () => pendingPlay && !ready,
            isReady: () => ready,
            // Videoyu verilen saniyeye sarar (çalma/duraklatma durumu korunur).
            seekTo(seconds) {
                if (ready) player.seekTo(Math.max(0, Number(seconds) || 0), true);
            },
            setColor(value) {
                color = value || '';
                applyColor();
            },
            setInfo(title, channel) {
                info = { title: title || '', channel: channel || '' };
                applyInfo();
            },
            state: stateCode,
            videoId: () => currentVideoId
        };

        window.addEventListener('resize', () => {
            if (mode === 'mini') applyMiniPosition();
        });
        // Alt menü ile kitabın alt düğmeleri farklı yüksekliktedir; sekme değişince varsayılan yer yeniden hesaplanır.
        window.addEventListener('rotakip:primary-content-ready', applyMiniPosition);

        return api;
    }

    ns.STAGE_STATES = STATES;
    ns.createStage = createStage;
    ns.ilahiPlayer = createStage({
        id: 'tefekkurIlahiStage',
        frameTitle: 'İlahi oynatıcısı',
        closeLabel: 'İlahiyi kapat'
    });
})();
