// Kaydır: okuyucu kendiliğinden kayar. Hız ya alt çubuktaki kaydırıcıyla ("Ekrana dokunarak") ya da
// telefonun eğimiyle ("Telefonu yatırarak") ayarlanır. Oynarken çubuk birkaç saniye sonra sol alttaki küçük
// düğmeye iner; ona ya da metne dokunmak kaydırmayı duraklatıp çubuğu geri getirir.
(function () {
    'use strict';

    const MIN_SPEED = 0.5;
    const MAX_SPEED = 5;
    // Hız 1 iken, yazı boyutu 20'deyken saniyede bu kadar piksel; yazı büyüdükçe orantılı artar.
    const PIXELS_PER_SECOND = 25;
    // Oynatmaya basıldıktan (ya da hız değiştikten) bu kadar sonra çubuk küçülür (CSS geri sayımıyla aynı).
    const COLLAPSE_MS = 4000;
    // Eğim: başlangıç açısının çevresinde bu kadar derece boyunca hız değişmez (el titremesi).
    const DEAD_ZONE = 3;
    // Telefon başlangıca göre bu kadar geri kaldırılınca kayma durur.
    const STOP_TILT = 12;
    // Yere paralel tutulunca varılan en yüksek hız; ekrandan ayarlanabilen en yüksek hızdan büyüktür.
    const TILT_MAX_SPEED = 12;
    // Elde tam 0° tutturulamaz: yere bu kadar derece kala paralel sayılır.
    const FLAT_PITCH = 3;
    // En yüksek hıza varmak için gereken yatırma: neredeyse yatay başlanınca çok kısa, dik başlanınca çok uzun olmasın.
    const MIN_FULL_TILT = 12;
    const MAX_FULL_TILT = 45;
    // Bu süre içinde eğim okunamazsa cihazda algılayıcı yok sayılır.
    const SENSOR_WAIT_MS = 1500;

    const clampSpeed = value => Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(value * 10) / 10));
    const formatSpeed = value => value.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

    // Ekranın üst kenarının dikliği: telefon yatırıldıkça (üst kenar kullanıcıdan uzaklaştıkça) değer küçülür.
    function screenPitch(event) {
        const angle = window.screen?.orientation?.angle ?? window.orientation ?? 0;
        if (angle === 90) return -event.gamma;
        if (angle === 270 || angle === -90) return event.gamma;
        if (angle === 180) return -event.beta;
        return event.beta;
    }

    // Duruş → hız. Başlangıç duruşunda `start` hızıyla kayar; telefon yatırıldıkça hızlanıp yere paralelken en
    // yüksek hıza varır, geri kaldırıldıkça yavaşlayıp durur (yukarı kaymaz). Küçük eğimde ince ayar
    // yapılabilsin diye hızlanma açıyla doğrusal değil, yavaş başlayarak artar.
    function tiltSpeed(baseline, pitch, start) {
        const tilt = baseline - pitch;
        if (Math.abs(tilt) <= DEAD_ZONE) return start;
        if (tilt < 0) return start * Math.max(0, 1 - (-tilt - DEAD_ZONE) / (STOP_TILT - DEAD_ZONE));
        const full = Math.min(MAX_FULL_TILT, Math.max(MIN_FULL_TILT, baseline - FLAT_PITCH));
        const ratio = Math.min(1, (tilt - DEAD_ZONE) / (full - DEAD_ZONE));
        return start + (TILT_MAX_SPEED - start) * ratio ** 1.5;
    }

    function tiltAvailable() {
        return Boolean(window.DeviceOrientationEvent) && window.matchMedia?.('(pointer: coarse)').matches === true;
    }

    // iOS izni yalnız dokunuşun içinde isteyebildiğinden bu, tıklama olayında hemen çağrılır.
    function requestTilt() {
        const request = window.DeviceOrientationEvent?.requestPermission;
        if (typeof request !== 'function') return Promise.resolve(Boolean(window.DeviceOrientationEvent));
        return request.call(window.DeviceOrientationEvent).then(state => state === 'granted', () => false);
    }

    function create({ host, body, root, settings, saveSpeed, toast, blocked, waiting }) {
        const bar = root.querySelector('.book-autoscroll-bar');
        const toggle = root.querySelector('[data-autoscroll="toggle"]');
        const toggleIcon = toggle.querySelector('i');
        const range = root.querySelector('input[type="range"]');
        const track = range.parentElement;
        const output = root.querySelector('output');
        const slower = root.querySelector('[data-autoscroll="slower"]');
        const faster = root.querySelector('[data-autoscroll="faster"]');
        const collapseButton = root.querySelector('[data-autoscroll="collapse"]');
        const bubble = root.querySelector('[data-autoscroll="bubble"]');
        let mode = 'touch';
        let active = false;
        let playing = false;
        let frameId = 0;
        let time = 0;
        let offset = 0;
        let held = false;
        let collapseTimer = 0;
        let sensorTimer = 0;
        let pitch = null;
        let baseline = null;
        let tiltCurrent = 0;
        let wakeLock = null;
        let opening = 0;

        const speed = () => clampSpeed(Number(settings().scrollSpeed) || 1);
        const fontScale = () => (Number(settings().latin) || 20) / 20;

        function showSpeed(value) {
            range.value = String(value);
            output.value = formatSpeed(value);
            track.style.setProperty('--p', String((value - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)));
            slower.disabled = value <= MIN_SPEED;
            faster.disabled = value >= MAX_SPEED;
        }

        function setSpeed(value, persist) {
            const next = clampSpeed(value);
            settings().scrollSpeed = next;
            showSpeed(next);
            if (persist) saveSpeed(next);
            if (playing) countdown();
        }

        function syncHost() {
            host.classList.toggle('has-autoscroll', active);
            host.classList.toggle('has-autoscroll-bar', active && !root.classList.contains('is-collapsed'));
        }

        function expand() {
            window.clearTimeout(collapseTimer);
            collapseTimer = 0;
            const refocus = root.contains(document.activeElement);
            root.classList.remove('is-collapsed');
            syncHost();
            if (refocus && document.activeElement === bubble) toggle.focus({ preventScroll: true });
        }

        function collapse() {
            window.clearTimeout(collapseTimer);
            collapseTimer = 0;
            if (!playing) return;
            const refocus = bar.contains(document.activeElement);
            root.classList.add('is-collapsed');
            syncHost();
            if (refocus) bubble.focus({ preventScroll: true });
        }

        // Halka her seferinde baştan dolar; süre bitince çubuk küçülür.
        function countdown() {
            expand();
            collapseButton.classList.remove('is-counting');
            void collapseButton.getBoundingClientRect();
            collapseButton.classList.add('is-counting');
            collapseTimer = window.setTimeout(collapse, COLLAPSE_MS);
        }

        async function keepAwake() {
            if (wakeLock || !navigator.wakeLock?.request) return;
            try {
                const lock = await navigator.wakeLock.request('screen');
                if (playing && !wakeLock) {
                    wakeLock = lock;
                    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
                } else lock.release().catch(() => {});
            } catch (_error) { /* Pil tasarrufu veya desteklenmeyen tarayıcı: ekran yine kendi süresinde kararır. */ }
        }

        function releaseAwake() {
            const lock = wakeLock;
            wakeLock = null;
            lock?.release().catch(() => {});
        }

        function onOrientation(event) {
            if (event.beta == null || event.gamma == null) return;
            const value = screenPitch(event);
            pitch = pitch == null ? value : pitch + (value - pitch) * 0.2;
            if (playing && baseline == null) baseline = pitch;
            if (sensorTimer) {
                window.clearTimeout(sensorTimer);
                sensorTimer = 0;
            }
        }

        // Ekran dönünce eksen değişir: yeni duruş yeni başlangıç olur.
        function onRotate() {
            pitch = null;
            baseline = null;
            tiltCurrent = speed();
        }

        function watchTilt(enabled) {
            window.removeEventListener('deviceorientation', onOrientation);
            window.screen?.orientation?.removeEventListener?.('change', onRotate);
            if (!enabled) return;
            window.addEventListener('deviceorientation', onOrientation);
            window.screen?.orientation?.addEventListener?.('change', onRotate);
        }

        function sensorMissing() {
            sensorTimer = 0;
            if (!active || mode !== 'tilt' || pitch != null) return;
            setMode('touch');
            pause();
            toast('Telefonun eğimi okunamadı; hızı ekrandan ayarlayabilirsiniz.');
        }

        // Tarayıcı yalnız tam piksel kaydırır; yavaş hızda bu, saniyede birkaç sıçrama yapıp yazıyı titretir.
        // Kaydırılamayan kesir metnin katmanına verilir, böylece yazı her karede eşit ilerler.
        function shiftText() {
            body.style.transform = `translate3d(0, ${-Math.min(1, offset)}px, 0)`;
        }

        // Sayfayı `offset` kadar ilerletir, kaydırılamayan kesri sonraki kareye bırakır; kitabın sonunda false döner.
        function advance() {
            const ratio = window.devicePixelRatio || 1;
            const step = Math.floor(offset * ratio + 0.001) / ratio;
            if (step > 0) {
                const before = window.scrollY;
                window.scrollBy(0, step);
                // Tarayıcı adımı yuvarlayabilir: istenen değil, gerçekten kayılan miktar düşülür.
                offset -= window.scrollY - before;
            }
            const limit = 2 + 1 / ratio;
            if (offset >= limit) {
                if (!waiting()) return false;
                offset = limit;
            }
            shiftText();
            return true;
        }

        function frame(now) {
            frameId = 0;
            if (!playing) return;
            if (blocked()) {
                pause();
                return;
            }
            const elapsed = Math.min(100, Math.max(0, now - time));
            time = now;
            let current = speed();
            if (mode === 'tilt') {
                const target = pitch == null || baseline == null ? current : tiltSpeed(baseline, pitch, current);
                tiltCurrent += (target - tiltCurrent) * Math.min(1, elapsed / 200);
                current = tiltCurrent;
            }
            if (!held) {
                offset += elapsed / 1000 * current * PIXELS_PER_SECOND * fontScale();
                if (!advance()) {
                    pause();
                    return;
                }
            }
            frameId = window.requestAnimationFrame(frame);
        }

        function play() {
            if (!active || playing) return;
            playing = true;
            root.dataset.state = 'playing';
            toggle.setAttribute('aria-label', 'Duraklat');
            toggleIcon.className = 'fa-solid fa-pause';
            offset = 0;
            held = false;
            tiltCurrent = speed();
            time = performance.now();
            if (mode === 'tilt') {
                baseline = pitch;
                window.clearTimeout(sensorTimer);
                sensorTimer = pitch == null ? window.setTimeout(sensorMissing, SENSOR_WAIT_MS) : 0;
            }
            host.classList.add('is-quiet', 'is-autoscrolling');
            keepAwake();
            countdown();
            frameId = window.requestAnimationFrame(frame);
        }

        function pause() {
            window.cancelAnimationFrame(frameId);
            frameId = 0;
            window.clearTimeout(sensorTimer);
            sensorTimer = 0;
            if (!playing) return;
            playing = false;
            host.classList.remove('is-autoscrolling');
            body.style.transform = '';
            root.dataset.state = 'paused';
            toggle.setAttribute('aria-label', 'Başlat');
            toggleIcon.className = 'fa-solid fa-play';
            collapseButton.classList.remove('is-counting');
            releaseAwake();
            expand();
        }

        function setMode(next) {
            mode = next === 'tilt' ? 'tilt' : 'touch';
            root.dataset.mode = mode;
            watchTilt(active && mode === 'tilt');
        }

        function onVisibility() {
            if (document.hidden) pause();
        }

        // Parmak metnin üstünde durdukça kaydırma bekler: elle kaydırırken çekişmesin.
        function onPointerDown(event) {
            if (playing && event.isPrimary && !event.target.closest?.('.book-controls, .library-reader-bar')) held = true;
        }

        function onPointerUp() {
            held = false;
        }

        function listen(enabled) {
            const method = enabled ? 'addEventListener' : 'removeEventListener';
            document[method]('visibilitychange', onVisibility);
            window[method]('pointerdown', onPointerDown, true);
            window[method]('pointerup', onPointerUp, true);
            window[method]('pointercancel', onPointerUp, true);
        }

        async function open(nextMode, permission) {
            const sequence = ++opening;
            let wanted = nextMode;
            let autoplay = true;
            if (wanted === 'tilt' && !(await (permission || requestTilt()))) {
                if (sequence !== opening) return;
                toast('Eğim algılayıcısına izin verilmedi; hızı ekrandan ayarlayabilirsiniz.');
                wanted = 'touch';
                autoplay = false;
            }
            if (sequence !== opening) return;
            pause();
            if (!active) {
                active = true;
                root.hidden = false;
                listen(true);
            }
            setMode(wanted);
            showSpeed(speed());
            syncHost();
            host.classList.add('is-quiet');
            if (autoplay) play();
            else toggle.focus({ preventScroll: true });
        }

        function exit() {
            opening++;
            pause();
            if (!active) return;
            active = false;
            watchTilt(false);
            listen(false);
            pitch = null;
            baseline = null;
            root.hidden = true;
            root.classList.remove('is-collapsed');
            syncHost();
            // Kaydırma bitince Fihrist ve üst çubuk (sakin kipte çekilmişlerdi) geri gelir.
            host.classList.remove('is-quiet');
        }

        // Okuyucunun tıklama yöneticisinden gelir; çubuk dışındaki tıklamalarda false döner.
        function handleClick(target) {
            const action = target.closest('[data-autoscroll]')?.dataset.autoscroll;
            if (!root.contains(target)) return false;
            if (action === 'toggle') {
                if (playing) pause();
                else play();
            } else if (action === 'bubble') pause();
            else if (action === 'collapse') collapse();
            else if (action === 'exit') exit();
            else if (action === 'slower' || action === 'faster') setSpeed(speed() + (action === 'faster' ? 0.1 : -0.1), true);
            else if (playing) countdown();
            return true;
        }

        range.addEventListener('input', () => setSpeed(range.valueAsNumber, false));
        range.addEventListener('change', () => setSpeed(range.valueAsNumber, true));
        range.min = String(MIN_SPEED);
        range.max = String(MAX_SPEED);
        range.step = '0.1';
        showSpeed(speed());

        return {
            open, exit, pause, handleClick, requestTilt,
            isActive: () => active,
            isPlaying: () => playing
        };
    }

    window.RoTaKipBookAutoscroll = { create, tiltAvailable, requestTilt };
})();
