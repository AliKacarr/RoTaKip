// Kıble pusulasının hesapları (DOM'a dokunmaz; tests/unit/client/kible-math.test.js Node'da yükler):
// - Kâbe'ye büyük daire başlangıç açısı ve kuş uçuşu uzaklık
// - Manyetik sapma (deklinasyon): telefon pusulası manyetik kuzeyi verir; gerçek kuzeye çevirmek için
//   NOAA/NCEI Dünya Manyetik Modeli WMM2025 (kamu malı, 2025.0–2030.0 geçerli) katsayılarıyla hesaplanır.
// - Güneşin kıble yönünde / tam tersinde olduğu anlar (güneşle doğrulama)
// - deviceorientation açılarından (alpha/beta/gamma) telefonun üst kenarının ve arka yüzünün baktığı yön
(function () {
    const ns = window.RoTaKipTefekkur = window.RoTaKipTefekkur || {};

    const KAABA = Object.freeze({ latitude: 21.4225, longitude: 39.8262 });
    const EARTH_RADIUS_KM = 6371.0088;
    const DEG = Math.PI / 180;

    const normalizeDegrees = value => ((value % 360) + 360) % 360;
    // -180 < fark <= 180: pozitifse hedef sağda (saat yönünde), negatifse solda.
    const signedDelta = (target, heading) => {
        const delta = normalizeDegrees(target - heading);
        return delta > 180 ? delta - 360 : delta;
    };

    function qiblaBearing(latitude, longitude) {
        const phi1 = latitude * DEG;
        const phi2 = KAABA.latitude * DEG;
        const deltaLambda = (KAABA.longitude - longitude) * DEG;
        const y = Math.sin(deltaLambda);
        const x = Math.cos(phi1) * Math.tan(phi2) - Math.sin(phi1) * Math.cos(deltaLambda);
        return normalizeDegrees(Math.atan2(y, x) / DEG);
    }

    function kaabaDistanceKm(latitude, longitude) {
        const phi1 = latitude * DEG;
        const phi2 = KAABA.latitude * DEG;
        const a = Math.sin((phi2 - phi1) / 2) ** 2
            + Math.cos(phi1) * Math.cos(phi2) * Math.sin((KAABA.longitude - longitude) * DEG / 2) ** 2;
        return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
    }

    const COMPASS_POINTS = Object.freeze(['Kuzey', 'Kuzeydoğu', 'Doğu', 'Güneydoğu', 'Güney', 'Güneybatı', 'Batı', 'Kuzeybatı']);
    const compassPoint = degrees => COMPASS_POINTS[Math.round(normalizeDegrees(degrees) / 45) % 8];

    // ---- WMM2025 -------------------------------------------------------------------------------
    // Satırlar n = 1..12, m = 0..n sırasıyla: [g, h, ġ, ḣ] (nT, nT/yıl). Kaynak: WMM.COF, 2025.0, 11/13/2024.
    const WMM_EPOCH = 2025.0;
    const WMM_COEFFICIENTS = [
        [-29351.8, 0.0, 12.0, 0.0], [-1410.8, 4545.4, 9.7, -21.5],
        [-2556.6, 0.0, -11.6, 0.0], [2951.1, -3133.6, -5.2, -27.7], [1649.3, -815.1, -8.0, -12.1],
        [1361.0, 0.0, -1.3, 0.0], [-2404.1, -56.6, -4.2, 4.0], [1243.8, 237.5, 0.4, -0.3], [453.6, -549.5, -15.6, -4.1],
        [895.0, 0.0, -1.6, 0.0], [799.5, 278.6, -2.4, -1.1], [55.7, -133.9, -6.0, 4.1], [-281.1, 212.0, 5.6, 1.6], [12.1, -375.6, -7.0, -4.4],
        [-233.2, 0.0, 0.6, 0.0], [368.9, 45.4, 1.4, -0.5], [187.2, 220.2, 0.0, 2.2], [-138.7, -122.9, 0.6, 0.4], [-142.0, 43.0, 2.2, 1.7], [20.9, 106.1, 0.9, 1.9],
        [64.4, 0.0, -0.2, 0.0], [63.8, -18.4, -0.4, 0.3], [76.9, 16.8, 0.9, -1.6], [-115.7, 48.8, 1.2, -0.4], [-40.9, -59.8, -0.9, 0.9], [14.9, 10.9, 0.3, 0.7], [-60.7, 72.7, 0.9, 0.9],
        [79.5, 0.0, -0.0, 0.0], [-77.0, -48.9, -0.1, 0.6], [-8.8, -14.4, -0.1, 0.5], [59.3, -1.0, 0.5, -0.8], [15.8, 23.4, -0.1, 0.0], [2.5, -7.4, -0.8, -1.0], [-11.1, -25.1, -0.8, 0.6], [14.2, -2.3, 0.8, -0.2],
        [23.2, 0.0, -0.1, 0.0], [10.8, 7.1, 0.2, -0.2], [-17.5, -12.6, 0.0, 0.5], [2.0, 11.4, 0.5, -0.4], [-21.7, -9.7, -0.1, 0.4], [16.9, 12.7, 0.3, -0.5], [15.0, 0.7, 0.2, -0.6], [-16.8, -5.2, -0.0, 0.3], [0.9, 3.9, 0.2, 0.2],
        [4.6, 0.0, -0.0, 0.0], [7.8, -24.8, -0.1, -0.3], [3.0, 12.2, 0.1, 0.3], [-0.2, 8.3, 0.3, -0.3], [-2.5, -3.3, -0.3, 0.3], [-13.1, -5.2, 0.0, 0.2], [2.4, 7.2, 0.3, -0.1], [8.6, -0.6, -0.1, -0.2], [-8.7, 0.8, 0.1, 0.4], [-12.9, 10.0, -0.1, 0.1],
        [-1.3, 0.0, 0.1, 0.0], [-6.4, 3.3, 0.0, 0.0], [0.2, 0.0, 0.1, -0.0], [2.0, 2.4, 0.1, -0.2], [-1.0, 5.3, -0.0, 0.1], [-0.6, -9.1, -0.3, -0.1], [-0.9, 0.4, 0.0, 0.1], [1.5, -4.2, -0.1, 0.0], [0.9, -3.8, -0.1, -0.1], [-2.7, 0.9, -0.0, 0.2], [-3.9, -9.1, -0.0, -0.0],
        [2.9, 0.0, 0.0, 0.0], [-1.5, 0.0, -0.0, -0.0], [-2.5, 2.9, 0.0, 0.1], [2.4, -0.6, 0.0, -0.0], [-0.6, 0.2, 0.0, 0.1], [-0.1, 0.5, -0.1, -0.0], [-0.6, -0.3, 0.0, -0.0], [-0.1, -1.2, -0.0, 0.1], [1.1, -1.7, -0.1, -0.0], [-1.0, -2.9, -0.1, 0.0], [-0.2, -1.8, -0.1, 0.0], [2.6, -2.3, -0.1, 0.0],
        [-2.0, 0.0, 0.0, 0.0], [-0.2, -1.3, 0.0, -0.0], [0.3, 0.7, -0.0, 0.0], [1.2, 1.0, -0.0, -0.1], [-1.3, -1.4, -0.0, 0.1], [0.6, -0.0, -0.0, -0.0], [0.6, 0.6, 0.1, -0.0], [0.5, -0.1, -0.0, -0.0], [-0.1, 0.8, 0.0, 0.0], [-0.4, 0.1, 0.0, -0.0], [-0.2, -1.0, -0.1, -0.0], [-1.3, 0.1, -0.0, 0.0], [-0.7, 0.2, -0.1, -0.1]
    ];
    const WMM_DEGREE = 12;
    const WGS84_A = 6378.137;
    const WGS84_E2 = 0.0066943799901413165;
    const GEOMAGNETIC_RADIUS = 6371.2;

    // Schmidt yarı-normalleştirme çarpanları (Gauss normalli Legendre değerlerine uygulanır).
    const SCHMIDT = (() => {
        const factors = [[1]];
        for (let n = 1; n <= WMM_DEGREE; n++) {
            factors[n] = [factors[n - 1][0] * (2 * n - 1) / n];
            for (let m = 1; m <= n; m++) {
                factors[n][m] = factors[n][m - 1] * Math.sqrt(((n - m + 1) * (m === 1 ? 2 : 1)) / (n + m));
            }
        }
        return factors;
    })();

    function decimalYear(date) {
        const year = date.getUTCFullYear();
        const start = Date.UTC(year, 0, 1);
        return year + (date.getTime() - start) / (Date.UTC(year + 1, 0, 1) - start);
    }

    // Manyetik sapma (derece, doğu +). Deniz seviyesi varsayılır; birkaç km yükseklik sonucu 0,1°'den az değiştirir.
    function magneticDeclination(latitude, longitude, date = new Date(), altitudeKm = 0) {
        const dt = decimalYear(date) - WMM_EPOCH;
        const phi = latitude * DEG;
        const lambda = longitude * DEG;
        // Jeodezik (WGS84) → küresel (yer merkezli) koordinat.
        const radiusOfCurvature = WGS84_A / Math.sqrt(1 - WGS84_E2 * Math.sin(phi) ** 2);
        const p = (radiusOfCurvature + altitudeKm) * Math.cos(phi);
        const z = (radiusOfCurvature * (1 - WGS84_E2) + altitudeKm) * Math.sin(phi);
        const r = Math.hypot(p, z);
        const phiPrime = Math.asin(z / r);
        const cosTheta = Math.sin(phiPrime);
        const sinTheta = Math.cos(phiPrime);

        // Gauss normalli birleşik Legendre fonksiyonları ve θ'ya göre türevleri.
        const P = [[1]];
        const dP = [[0]];
        for (let n = 1; n <= WMM_DEGREE; n++) {
            P[n] = [];
            dP[n] = [];
            for (let m = 0; m <= n; m++) {
                if (n === m) {
                    P[n][m] = sinTheta * P[n - 1][m - 1];
                    dP[n][m] = sinTheta * dP[n - 1][m - 1] + cosTheta * P[n - 1][m - 1];
                } else if (n === 1) {
                    P[n][m] = cosTheta * P[0][0];
                    dP[n][m] = cosTheta * dP[0][0] - sinTheta * P[0][0];
                } else {
                    const k = (n - 1 > m) ? (((n - 1) ** 2 - m ** 2) / ((2 * n - 1) * (2 * n - 3))) : 0;
                    P[n][m] = cosTheta * P[n - 1][m] - k * (P[n - 2]?.[m] ?? 0);
                    dP[n][m] = cosTheta * dP[n - 1][m] - sinTheta * P[n - 1][m] - k * (dP[n - 2]?.[m] ?? 0);
                }
            }
        }

        let bRadial = 0;
        let bTheta = 0;
        let bPhi = 0;
        let row = 0;
        for (let n = 1; n <= WMM_DEGREE; n++) {
            const ratio = (GEOMAGNETIC_RADIUS / r) ** (n + 2);
            for (let m = 0; m <= n; m++, row++) {
                const [g0, h0, gDot, hDot] = WMM_COEFFICIENTS[row];
                const g = g0 + dt * gDot;
                const h = h0 + dt * hDot;
                const cosM = Math.cos(m * lambda);
                const sinM = Math.sin(m * lambda);
                const schmidtP = SCHMIDT[n][m] * P[n][m];
                const schmidtDP = SCHMIDT[n][m] * dP[n][m];
                bRadial += ratio * (n + 1) * (g * cosM + h * sinM) * schmidtP;
                bTheta -= ratio * (g * cosM + h * sinM) * schmidtDP;
                bPhi += ratio * m * (g * sinM - h * cosM) * schmidtP;
            }
        }
        // Kutup noktasında sinθ = 0 olur; sapma orada tanımsızdır.
        if (sinTheta < 1e-9) return 0;
        bPhi /= sinTheta;

        const northPrime = -bTheta;
        const east = bPhi;
        const downPrime = -bRadial;
        const psi = phi - phiPrime;
        const north = northPrime * Math.cos(psi) + downPrime * Math.sin(psi);
        return Math.atan2(east, north) / DEG;
    }

    // ---- Güneş ---------------------------------------------------------------------------------
    // Basit güneş konumu (NOAA/Meeus kısaltması, ~0,01° doğruluk): azimut (kuzeyden saat yönünde) ve yükseklik.
    function sunPosition(date, latitude, longitude) {
        const days = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
        const meanLongitude = normalizeDegrees(280.460 + 0.9856474 * days);
        const meanAnomaly = normalizeDegrees(357.528 + 0.9856003 * days) * DEG;
        const eclipticLongitude = (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.020 * Math.sin(2 * meanAnomaly)) * DEG;
        const obliquity = (23.439 - 0.0000004 * days) * DEG;
        const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLongitude), Math.cos(eclipticLongitude));
        const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));
        const siderealDegrees = normalizeDegrees(280.46061837 + 360.98564736629 * days + longitude);
        const hourAngle = siderealDegrees * DEG - rightAscension;
        const phi = latitude * DEG;
        const altitude = Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle));
        const azimuth = Math.atan2(-Math.sin(hourAngle), Math.tan(declination) * Math.cos(phi) - Math.sin(phi) * Math.cos(hourAngle));
        return { azimuth: normalizeDegrees(azimuth / DEG), altitude: altitude / DEG };
    }

    // Güneşe dönmek ya da gölgeye bakmak ufka çok yakın (gölge belirsiz) ve başucuna çok yakın (azimut hızla
    // değişir, gölge kısalır) anlarda güvenilmez; bu aralığın dışındaki anlar verilmez.
    const SUN_MIN_ALTITUDE = 3;
    const SUN_MAX_ALTITUDE = 75;

    // `dayStart` cihazın yerel gece yarısıdır. O gün içinde güneş azimutunun kıble açısına (`sun`: güneşe dönen
    // kıbleye döner) ya da tam tersine (`shadow`: dik bir cismin gölgesi kıbleyi gösterir) eşit olduğu anlar.
    function sunAlignments(dayStart, latitude, longitude, qibla) {
        const results = [];
        const targets = [
            { type: 'sun', azimuth: qibla },
            { type: 'shadow', azimuth: normalizeDegrees(qibla + 180) }
        ];
        const stepMs = 60000;
        const start = dayStart.getTime();
        // Yaz saati günlerinde gün 23/25 saat olsa da gece yarısı civarında güneş anı olmaz; 24 saat taranır.
        const end = start + 24 * 3600 * 1000;
        let previous = null;
        for (let time = start; time <= end; time += stepMs) {
            const position = sunPosition(new Date(time), latitude, longitude);
            const deltas = targets.map(target => signedDelta(position.azimuth, target.azimuth));
            if (previous) {
                targets.forEach((target, index) => {
                    const before = previous.deltas[index];
                    const after = deltas[index];
                    // İşaret değişimi ±180 sıçramasından değil, gerçek bir geçişten gelmeli.
                    if (Math.sign(before) === Math.sign(after) || Math.abs(before - after) > 90) return;
                    const fraction = before === after ? 0 : before / (before - after);
                    const at = new Date(previous.time + fraction * stepMs);
                    const altitude = sunPosition(at, latitude, longitude).altitude;
                    if (altitude < SUN_MIN_ALTITUDE || altitude > SUN_MAX_ALTITUDE) return;
                    results.push({ type: target.type, at, altitude });
                });
            }
            previous = { time, deltas };
        }
        return results.sort((a, b) => a.at - b.at);
    }

    // ---- Cihaz yönü ----------------------------------------------------------------------------
    // W3C deviceorientation: R = Rz(alpha)·Rx(beta)·Ry(gamma); dünya ekseni X doğu, Y kuzey, Z yukarı.
    // `top`: telefonun üst kenarının yönü (yere paralel tutuş), `back`: arka yüzün baktığı yön (dik tutuş),
    // `tilt`: ekran normalinin dikeyle açısı (0 = yere paralel, 90 = dik).
    function orientationHeadings(alpha, beta, gamma) {
        const a = alpha * DEG;
        const b = beta * DEG;
        const g = gamma * DEG;
        const sa = Math.sin(a), ca = Math.cos(a);
        const sb = Math.sin(b), cb = Math.cos(b);
        const sg = Math.sin(g), cg = Math.cos(g);
        const topEast = -sa * cb;
        const topNorth = ca * cb;
        const backEast = -ca * sg - sa * sb * cg;
        const backNorth = -sa * sg + ca * sb * cg;
        const screenUp = cb * cg;
        return {
            top: normalizeDegrees(Math.atan2(topEast, topNorth) / DEG),
            back: normalizeDegrees(Math.atan2(backEast, backNorth) / DEG),
            tilt: Math.acos(Math.max(-1, Math.min(1, screenUp))) / DEG
        };
    }

    ns.kibleMath = {
        KAABA,
        normalizeDegrees,
        signedDelta,
        qiblaBearing,
        kaabaDistanceKm,
        compassPoint,
        magneticDeclination,
        sunPosition,
        sunAlignments,
        orientationHeadings
    };
})();
