(function () {
    const ns = window.RoTaKipTefekkur;
    const VOLUME_STORAGE_KEY = 'rotakip:tefekkur-radio-volume';

    const STATUS_TEXT = Object.freeze({
        idle: 'Dinlemek için oynat düğmesine dokunun',
        loading: 'Yayına bağlanılıyor…',
        playing: 'Canlı yayında',
        paused: 'Duraklatıldı',
        error: 'Yayına bağlanılamadı. Daha sonra tekrar deneyin.',
        unavailable: 'Bu radyonun yayın adresi henüz eklenmedi.'
    });

    const state = {
        elements: null,
        radiosPromise: null,
        radios: new Map(),
        audio: null,
        // Çalan (ya da en son çalınan) radyo; ekranda açık olan radyodan farklı olabilir.
        activeKey: null,
        status: 'idle',
        viewKey: null,
        supportsVolume: true,
        // iOS gibi `audio.volume` değişmeyen cihazlarda ses düzeyi Web Audio GainNode ile ayarlanır.
        useGain: false,
        audioContext: null,
        gainNode: null,
        volume: 1
    };

    function queryElements() {
        return {
            view: document.querySelector('.tefekkur-view[data-view="radio"]'),
            title: document.getElementById('tefekkurRadioTitle'),
            card: document.getElementById('tefekkurRadioCard'),
            icon: document.getElementById('tefekkurRadioIcon'),
            name: document.getElementById('tefekkurRadioName'),
            play: document.getElementById('tefekkurRadioPlay'),
            status: document.getElementById('tefekkurRadioStatus'),
            volumeRow: document.getElementById('tefekkurRadioVolumeRow'),
            volume: document.getElementById('tefekkurRadioVolume'),
            nowPlaying: document.getElementById('tefekkurNowPlaying'),
            nowPlayingName: document.getElementById('tefekkurNowPlayingName'),
            nowPlayingStatus: document.getElementById('tefekkurNowPlayingStatus'),
            nowPlayingToggle: document.getElementById('tefekkurNowPlayingToggle'),
            nowPlayingStop: document.getElementById('tefekkurNowPlayingStop')
        };
    }

    // iOS'ta ses düzeyi yalnız donanım tuşlarıyla değişir; `volume` salt okunur davranır.
    function detectVolumeSupport() {
        try {
            const probe = document.createElement('audio');
            probe.volume = 0.5;
            return probe.volume === 0.5;
        } catch (_error) {
            return false;
        }
    }

    function detectGainSupport() {
        return Boolean(window.AudioContext || window.webkitAudioContext);
    }

    function applyVolume() {
        if (state.gainNode) state.gainNode.gain.value = state.volume;
        else if (state.audio && !state.useGain) state.audio.volume = state.volume;
    }

    // Ses düzeyi GainNode ile ayarlanacaksa yayın CORS ile açılır; aksi halde Safari sesi sessize alır.
    // Kullanıcı hareketi içinde (oynat düğmesi) çağrılır.
    function connectGain(audio) {
        if (!state.useGain || state.gainNode) return;
        try {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            const context = new AudioContextClass();
            const source = context.createMediaElementSource(audio);
            const gain = context.createGain();
            gain.gain.value = state.volume;
            source.connect(gain);
            gain.connect(context.destination);
            state.audioContext = context;
            state.gainNode = gain;
        } catch (error) {
            console.warn('Ses düzeyi ayarı başlatılamadı:', error);
            disableGain();
        }
    }

    // Yayın CORS'a izin vermiyorsa ya da Web Audio kurulamıyorsa normal çalmaya dönülür (ses düzeyi donanım tuşlarıyla).
    function disableGain() {
        state.useGain = false;
        state.supportsVolume = false;
        if (state.audioContext) state.audioContext.close().catch(() => null);
        state.audioContext = null;
        state.gainNode = null;
        if (state.audio) {
            state.audio.pause();
            state.audio.removeAttribute('src');
            state.audio = null;
        }
    }

    function loadRadios() {
        if (!state.radiosPromise) {
            state.radiosPromise = ns.fetchJson('/api/tefekkur/radios')
                .then(data => {
                    (Array.isArray(data.radios) ? data.radios : []).forEach(radio => state.radios.set(radio.key, radio));
                    return state.radios;
                })
                .catch(error => {
                    state.radiosPromise = null;
                    throw error;
                });
        }
        return state.radiosPromise;
    }

    function ensureAudio() {
        if (state.audio) return state.audio;
        const audio = new Audio();
        audio.preload = 'none';
        if (state.useGain) audio.crossOrigin = 'anonymous';
        else audio.volume = state.volume;
        audio.addEventListener('playing', () => setStatus('playing'));
        audio.addEventListener('waiting', () => {
            if (!audio.paused) setStatus('loading');
        });
        audio.addEventListener('pause', () => {
            // Yayın adresi değişirken tarayıcı bir "pause" olayı da yollar; o sırada çalma
            // zaten yeniden başlatılmış olur (paused=false), bu olay yok sayılır.
            if (!audio.paused) return;
            if (state.status !== 'error' && state.status !== 'idle') setStatus('paused');
        });
        audio.addEventListener('error', () => {
            if (!audio.getAttribute('src')) return;
            if (state.useGain && state.activeKey) {
                // CORS'suz yayın: ses düzeyi ayarını bırakıp aynı yayını normal şekilde yeniden dene.
                const key = state.activeKey;
                disableGain();
                render();
                play(key);
                return;
            }
            console.warn('Radyo yayını açılamadı:', audio.error);
            setStatus('error');
        });
        state.audio = audio;
        return audio;
    }

    function sectionOf(key) {
        return ns.findSection(key);
    }

    function setStatus(status) {
        state.status = status;
        render();
        updateMediaSession();
        // Hata mini oynatıcıda değil radyo sayfasında gösterilir; kullanıcı o sayfada değilse kısa bir uyarı yeterli.
        if (status === 'error' && state.viewKey !== state.activeKey) ns.toast(STATUS_TEXT.error, 'error');
    }

    function updateMediaSession() {
        if (!('mediaSession' in navigator) || !state.activeKey) return;
        const section = sectionOf(state.activeKey);
        try {
            navigator.mediaSession.metadata = new window.MediaMetadata({
                title: section?.label || 'Radyo',
                artist: 'RoTaKip · Tefekkür',
                artwork: [{ src: '/images/app-logo.webp', type: 'image/webp' }]
            });
            navigator.mediaSession.playbackState = state.status === 'playing' ? 'playing' : state.status === 'paused' ? 'paused' : 'none';
            navigator.mediaSession.setActionHandler('play', () => play(state.activeKey));
            navigator.mediaSession.setActionHandler('pause', pause);
            navigator.mediaSession.setActionHandler('stop', stop);
        } catch (_error) {
            // Media Session desteği kısmi olabilir; yayın etkilenmez.
        }
    }

    async function play(key) {
        let radios;
        try {
            radios = await loadRadios();
        } catch (error) {
            console.warn('Radyo listesi alınamadı:', error);
            state.activeKey = key;
            setStatus('error');
            return;
        }
        const radio = radios.get(key);
        if (!radio?.streamUrl) {
            if (state.viewKey === key) render();
            ns.toast(STATUS_TEXT.unavailable, 'error');
            return;
        }
        const audio = ensureAudio();
        // Tek ses kuralı: radyo başlayınca çalan ilahi / Kur'an / seri / video (ve köşedeki mini oynatıcıları) kapatılır.
        ns.ilahi?.dispose();
        ns.kuran?.dispose();
        ns.seri?.dispose();
        ns.nurListe?.dispose();
        ns.canli?.dispose();
        ns.gunun?.dispose();
        window.RoTaKipVideoMini?.close();
        state.activeKey = key;
        setStatus('loading');
        // Canlı yayında duraklatıp devam edince eski tampondan değil, güncel yayından başlanır.
        audio.src = radio.streamUrl;
        connectGain(audio);
        if (state.audioContext?.state === 'suspended') state.audioContext.resume().catch(() => null);
        try {
            await audio.play();
        } catch (error) {
            if (error?.name === 'AbortError') return;
            console.warn('Radyo başlatılamadı:', error);
            setStatus(error?.name === 'NotAllowedError' ? 'paused' : 'error');
        }
    }

    function pause() {
        if (!state.audio) return;
        state.audio.pause();
    }

    function stop() {
        const audio = state.audio;
        state.status = 'idle';
        if (audio) {
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
        }
        state.activeKey = null;
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none';
        render();
    }

    function toggle(key) {
        const isThisActive = state.activeKey === key;
        if (isThisActive && (state.status === 'playing' || state.status === 'loading')) {
            pause();
            return;
        }
        play(key);
    }

    function viewStatus() {
        const key = state.viewKey;
        if (!key) return 'idle';
        const radio = state.radios.get(key);
        if (state.radiosPromise && state.radios.size > 0 && !radio?.streamUrl) return 'unavailable';
        return state.activeKey === key ? state.status : 'idle';
    }

    function render() {
        const elements = state.elements;
        if (!elements) return;

        if (state.viewKey) {
            const section = sectionOf(state.viewKey);
            const status = viewStatus();
            elements.card.dataset.state = status;
            elements.card.dataset.radio = state.viewKey;
            elements.title.textContent = section?.label || 'Radyo';
            elements.name.textContent = section?.label || 'Radyo';
            elements.icon.className = section?.icon || 'fa-solid fa-tower-broadcast';
            const isRunning = status === 'playing' || status === 'loading';
            elements.play.disabled = status === 'unavailable';
            elements.play.setAttribute('aria-label', isRunning ? 'Duraklat' : 'Dinle');
            elements.play.querySelector('i').className = `fa-solid ${isRunning ? 'fa-pause' : 'fa-play'}`;
            elements.status.textContent = status === 'error' ? STATUS_TEXT.error : '';
            elements.status.hidden = status !== 'error';
        }

        elements.volumeRow.hidden = !state.supportsVolume;
        elements.volume.value = String(state.volume);

        // Bağlantı hatasında ana sayfadaki mini oynatıcı gösterilmez.
        const showMini = Boolean(state.activeKey) && state.status !== 'idle' && state.status !== 'error';
        elements.nowPlaying.hidden = !showMini;
        if (showMini) {
            const isRunning = state.status === 'playing' || state.status === 'loading';
            elements.nowPlaying.dataset.state = state.status;
            elements.nowPlaying.dataset.section = state.activeKey;
            elements.nowPlayingName.textContent = sectionOf(state.activeKey)?.label || 'Radyo';
            elements.nowPlayingStatus.textContent = state.status === 'playing' ? 'Canlı yayında'
                : state.status === 'loading' ? 'Bağlanılıyor…' : 'Duraklatıldı';
            elements.nowPlayingToggle.setAttribute('aria-label', isRunning ? 'Duraklat' : 'Devam et');
            elements.nowPlayingToggle.querySelector('i').className = `fa-solid ${isRunning ? 'fa-pause' : 'fa-play'}`;
        }
    }

    function bindEvents() {
        const { play: playButton, volume, nowPlayingToggle, nowPlayingStop } = state.elements;
        playButton.addEventListener('click', () => {
            if (state.viewKey) toggle(state.viewKey);
        });
        volume.addEventListener('input', () => {
            state.volume = Math.min(1, Math.max(0, Number(volume.value)));
            applyVolume();
            ns.writeStorage(VOLUME_STORAGE_KEY, state.volume);
        });
        nowPlayingToggle.addEventListener('click', () => {
            if (state.activeKey) toggle(state.activeKey);
        });
        nowPlayingStop.addEventListener('click', stop);
    }

    ns.radio = {
        init() {
            state.elements = queryElements();
            state.supportsVolume = detectVolumeSupport();
            if (!state.supportsVolume && detectGainSupport()) {
                state.useGain = true;
                state.supportsVolume = true;
            }
            const storedVolume = Number.parseFloat(ns.readStorage(VOLUME_STORAGE_KEY));
            if (Number.isFinite(storedVolume) && storedVolume >= 0 && storedVolume <= 1) state.volume = storedVolume;
            bindEvents();
            render();
        },
        async show(key) {
            state.viewKey = key;
            render();
            try {
                await loadRadios();
            } catch (error) {
                console.warn('Radyo listesi alınamadı:', error);
            }
            if (state.viewKey === key) render();
        },
        hide() {
            state.viewKey = null;
        },
        // Radyo listesi (yayın adresleri) arka planda hazırlanır; radyo sayfası anında açılır.
        preload() {
            return loadRadios().catch(() => null);
        },
        activeKey() {
            return state.activeKey;
        },
        stop,
        render
    };
})();
