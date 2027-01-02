// ==================== Sayfam › Zinciri Kırma: yıllık zincir resimleri ====================
// Fikirler Barış Özcan'ın "Zinciri Kırma" takvimlerinden esinlenir (barisozcan.com/zinciri-kirma); çizimler bize aittir,
// takvim dosyaları kullanılmaz. Her resim yalnız geometri verir, doluluğu `svg` işler:
//   build(key, year, { portrait }) → { box: [x, y, en, boy], cells, texts, back }
//     cells: [{ date | week, x, y, r, n, d?, color?, kind? }]   x, y, r: yeri ve yaklaşık yarıçapı; n: üstündeki sayı;
//            d: daire değilse çizgisi; week: haftalık resimde haftanın pazartesisi; kind: 'bead' | 'week'
//     texts: [{ x, y, text, size, color?, anchor?, rotate?, slot?, fit? }]   slot 'name' alışkanlığın adıyla doldurulur:
//            en çok `size` boyunda, `fit` yarıçaplı dairenin içine sığacak kadar büyük yazılır
//     back: hücrelerin arkasına çizilen süs (SVG metni)
// Resim adları ve kuralları sayfam-chain-data.js'teki SHAPES listesindedir.
(function () {
    if (window.RoTaKipChainShapes) return;

    const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const SHORT_MONTHS = MONTHS.map(name => name.slice(0, 3));
    const WEEKDAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];
    // Gökkuşağı resimlerinde ayların rengi; dolu halkada sayı beyaz okunur.
    const MONTH_COLORS = ['#e11d48', '#db2777', '#a21caf', '#6d28d9', '#4338ca', '#1d4ed8', '#0369a1', '#0e7490', '#15803d', '#4d7c0f', '#b45309', '#c2410c'];
    const DAY_MS = 86400000;
    const TAU = Math.PI * 2;
    const WEEK_GOAL = 4;

    const fix = value => Number(value.toFixed(2));
    const point = (x, y) => `${fix(x)} ${fix(y)}`;
    const keyOf = time => new Date(time).toISOString().slice(0, 10);

    function daysOf(year) {
        const list = [];
        for (let time = Date.UTC(year, 0, 1); new Date(time).getUTCFullYear() === year; time += DAY_MS) {
            const date = new Date(time);
            list.push({ date: keyOf(time), month: date.getUTCMonth(), day: date.getUTCDate(), weekday: (date.getUTCDay() + 6) % 7 });
        }
        return list;
    }

    // Pazartesisi bu yıla düşen haftalar: 52 ya da 53.
    function weeksOf(year) {
        return daysOf(year).filter(item => item.weekday === 0);
    }

    function byMonth(year) {
        const months = Array.from({ length: 12 }, () => []);
        daysOf(year).forEach(item => months[item.month].push(item));
        return months;
    }

    function polygon(points) {
        return `M${points.map(([x, y]) => point(x, y)).join('L')}Z`;
    }

    // ---------- Sonsuzluk (telefonda dik durur: kum saati) ----------
    // İlk hafta kesişmede durur; kalanlar yılın ilk yarısında bir, ikinci yarısında öbür ilmeği dolanır.
    function buildInfinity(year, { portrait }) {
        const R = 100;
        const centre = R * Math.SQRT2;
        const loopLength = 2 * R + 1.5 * Math.PI * R;
        // İlmeğin başından `u` uzaklıktaki nokta ve dışa bakan yön (sol ilmek; sağdaki onun aynasıdır).
        const onLoop = u => {
            const half = Math.SQRT1_2;
            if (u < R) return { x: -u * half, y: -u * half, nx: half, ny: -half };
            if (u > loopLength - R) {
                const rest = loopLength - u;
                return { x: -rest * half, y: rest * half, nx: half, ny: half };
            }
            const angle = -Math.PI / 4 - (u - R) / R;
            return { x: -centre + R * Math.cos(angle), y: R * Math.sin(angle), nx: Math.cos(angle), ny: Math.sin(angle) };
        };
        const turn = ({ x, y, nx, ny }) => (portrait ? { x: -y, y: x, nx: -ny, ny: nx } : { x, y, nx, ny });
        const mirror = ({ x, y, nx, ny }) => ({ x: -x, y, nx: -nx, ny });

        const weeks = weeksOf(year);
        const first = Math.ceil((weeks.length - 1) / 2);
        const second = weeks.length - 1 - first;
        const cells = [];
        const texts = [];
        weeks.forEach((week, index) => {
            let place = { x: 0, y: 0, nx: 0, ny: -1 };
            if (index > first) place = mirror(onLoop((index - first) * loopLength / (second + 1)));
            else if (index) place = onLoop(index * loopLength / (first + 1));
            place = turn(place);
            cells.push({ week: week.date, x: place.x, y: place.y, r: 8.8, n: week.day, kind: 'week', angle: Math.atan2(place.ny, place.nx) });
            if (week.day <= 7) {
                // Ay adı ilmeğin içinde, ilk haftasının yanında durur. Kesişmede dört ayın halkası buluştuğu için
                // Ocak'ın adı ikinci ve üçüncü haftasının arasına yazılır.
                const beside = index ? place : turn(onLoop(1.5 * loopLength / (first + 1)));
                texts.push({ x: beside.x - beside.nx * 19, y: beside.y - beside.ny * 19, text: SHORT_MONTHS[week.month], size: 8 });
            }
        });
        const curve = Array.from({ length: 121 }, (_item, step) => onLoop(step * loopLength / 120));
        const line = list => `<path class="sc-line" d="${polygon(list.map(turn).map(({ x, y }) => [x, y]))}"/>`;
        const name = turn({ x: -centre, y: 0, nx: 0, ny: 0 });
        const label = turn({ x: centre, y: 0, nx: 0, ny: 0 });
        texts.push({ x: name.x, y: name.y, text: '', size: 24, slot: 'name', fit: 66 });
        texts.push({ x: label.x, y: label.y, text: String(year), size: 24, slot: 'year' });
        return { cells, texts, back: line(curve) + line(curve.map(mirror)), pad: 8 };
    }

    // ---------- Kıvrılan zincir ----------
    function buildSnake(year) {
        const straight = 264;
        const turnRadius = 20;
        const spacing = 15;
        const rowLength = straight + Math.PI * turnRadius;
        const cells = [];
        const texts = [];
        daysOf(year).forEach((item, index) => {
            const distance = index * spacing;
            const row = Math.floor(distance / rowLength);
            const rest = distance - row * rowLength;
            const forward = row % 2 === 0;
            let x = rest;
            let y = row * turnRadius * 2;
            if (rest > straight) {
                const angle = (rest - straight) / turnRadius;
                x = straight + turnRadius * Math.sin(angle);
                y += turnRadius * (1 - Math.cos(angle));
            }
            if (!forward) x = straight - x;
            cells.push({ date: item.date, x, y, r: 8.3, n: item.day, color: MONTH_COLORS[item.month] });
            if (item.day === 1) {
                const label = { text: MONTHS[item.month], size: 9, color: MONTH_COLORS[item.month] };
                // Ayın ilki dönüşe gelirse adı dönüşün içinde, iki satırın arasında durur.
                if (rest > straight) texts.push({ ...label, x: forward ? straight + 6 : -6, y: (row * 2 + 1) * turnRadius, anchor: forward ? 'end' : 'start' });
                else texts.push({ ...label, x: Math.min(Math.max(x, 8), straight - 8), y: y - 14 });
            }
        });
        return { cells, texts };
    }

    // ---------- Sarmal ----------
    function buildSpiral(year) {
        const inner = 46;
        const outer = 168;
        const turns = 6;
        const days = daysOf(year);
        const radiusAt = t => inner + (outer - inner) * t;
        // Eşit aralık: yarıçap büyüdükçe açı küçülür; eğri küçük adımlarla ölçülür.
        const steps = 6000;
        const lengths = [0];
        for (let step = 1; step <= steps; step++) {
            lengths.push(lengths[step - 1] + Math.hypot((outer - inner) / steps, radiusAt((step - 0.5) / steps) * turns * TAU / steps));
        }
        const cells = [];
        let step = 0;
        days.forEach((item, index) => {
            const target = index * lengths[steps] / (days.length - 1);
            while (step < steps && lengths[step] < target) step += 1;
            const t = step / steps;
            const angle = -Math.PI / 2 + t * turns * TAU;
            cells.push({
                date: item.date, x: radiusAt(t) * Math.cos(angle), y: radiusAt(t) * Math.sin(angle), r: 6.1, color: MONTH_COLORS[item.month]
            });
        });
        // Halkalar arasında yazıya yer yoktur: renklerin hangi ay olduğu resmin altında yazar.
        const texts = MONTHS.map((name, month) => ({
            x: -150 + (month % 6) * 60, y: 194 + Math.floor(month / 6) * 16, text: name, size: 10, color: MONTH_COLORS[month]
        }));
        texts.push({ x: 0, y: 0, text: String(year), size: 24, slot: 'year' });
        return { cells, texts };
    }

    // ---------- Girdap ----------
    function buildWhirl(year) {
        const inner = 52;
        const outer = 172;
        const sweep = 1.8;
        const cells = [];
        const texts = [];
        byMonth(year).forEach((days, month) => {
            const start = -Math.PI / 2 + month * TAU / 12;
            days.forEach((item, index) => {
                const t = index / 30;
                const radius = inner + (outer - inner) * t;
                const angle = start + sweep * t;
                cells.push({ date: item.date, x: radius * Math.cos(angle), y: radius * Math.sin(angle), r: 5, color: MONTH_COLORS[month] });
            });
            texts.push({ x: 38 * Math.cos(start), y: 38 * Math.sin(start), text: SHORT_MONTHS[month], size: 8, color: MONTH_COLORS[month] });
        });
        texts.push({ x: 0, y: 0, text: String(year), size: 15, slot: 'year' });
        return { cells, texts };
    }

    // ---------- Yelpaze ----------
    function buildFan(year) {
        const cells = [];
        const texts = [];
        byMonth(year).forEach((days, month) => {
            const radius = 172 - month * 10.6;
            days.forEach((item, index) => {
                const angle = -Math.PI / 2 + index * 9.2 / radius;
                cells.push({ date: item.date, x: radius * Math.cos(angle), y: radius * Math.sin(angle), r: 4.9, color: MONTH_COLORS[month] });
            });
            texts.push({ x: -10, y: -radius, text: MONTHS[month], size: 9, color: MONTH_COLORS[month], anchor: 'end' });
        });
        texts.push({ x: 0, y: 0, text: String(year), size: 24, slot: 'year' });
        return { cells, texts };
    }

    // ---------- Tablo ve boncuk dizisi: iki haftalık satırlar ----------
    function fortnights(year, place) {
        const days = daysOf(year);
        const offset = days[0].weekday;
        const cells = [];
        const texts = [];
        days.forEach((item, index) => {
            const slot = offset + index;
            const row = Math.floor(slot / 14);
            cells.push(place(item, slot % 14, row));
            if (item.day === 1) texts.push({ x: -16, y: row * 22, text: SHORT_MONTHS[item.month], size: 9.5, anchor: 'end' });
        });
        return { cells, texts };
    }

    function buildTable(year) {
        const width = 21;
        const shape = fortnights(year, (item, column, row) => {
            const x = column * width;
            const y = row * 22;
            return {
                date: item.date, x, y, r: 10, n: item.day, alt: item.month % 2 === 1,
                d: `M${point(x - 9.6, y - 7)}q0 -3 3 -3h13.2q3 0 3 3v14q0 3 -3 3h-13.2q-3 0 -3 -3Z`
            };
        });
        for (let column = 0; column < 14; column++) {
            shape.texts.push({ x: column * width, y: -19, text: WEEKDAYS[column % 7], size: 8.5 });
        }
        return shape;
    }

    function buildBeads(year) {
        return fortnights(year, (item, column, row) => ({
            date: item.date, x: column * 20.4 + (row % 2) * 10.2, y: row * 22, r: 9.7, n: item.day, kind: 'bead',
            alt: item.weekday > 4, mark: item.day === 1
        }));
    }

    // ---------- 13 aylı takvim: 28 günlük 13 sütun ----------
    function buildThirteen(year) {
        const columnWidth = 25;
        const rowHeight = 21;
        const cells = [];
        const texts = [];
        let back = '';
        for (let column = 0; column < 13; column++) {
            const color = MONTH_COLORS[(column * 12 / 13) | 0];
            back += `<rect class="sc-band" style="--c:${color}" x="${fix(column * columnWidth - 11)}" y="-11" width="22" height="${27 * rowHeight + 22}" rx="11"/>`;
            texts.push({ x: column * columnWidth, y: -20, text: String(column + 1), size: 10, color });
        }
        daysOf(year).forEach((item, index) => {
            // 364 günden artan bir (artık yılda iki) gün son sütunun altında durur.
            const column = Math.min(12, Math.floor(index / 28));
            const row = index - column * 28;
            cells.push({
                date: item.date, x: column * columnWidth, y: row * rowHeight + (row > 27 ? 8 : 0), r: 8.8,
                n: item.day === 1 ? SHORT_MONTHS[item.month] : item.day, color: MONTH_COLORS[(column * 12 / 13) | 0]
            });
        });
        for (let row = 0; row < 28; row++) {
            texts.push({ x: -17, y: row * rowHeight, text: WEEKDAYS[(daysOf(year)[0].weekday + row) % 7], size: 8, anchor: 'end' });
        }
        return { cells, texts, back };
    }

    // ---------- Petek ----------
    // Ay, köşeleri eksik 37'lik bir petektir: tam 31 göz. Aylar ortadaki yedi peteğin çevresinde saat yönünde dizilir.
    function buildHoneycomb(year) {
        const big = 47;
        const small = 6.3;
        const hexagon = (x, y, radius, start) => polygon(Array.from({ length: 6 }, (_item, index) => {
            const angle = start + index * TAU / 6;
            return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
        }));
        const grid = [];
        for (let row = -3; row <= 3; row++) {
            const length = 7 - Math.abs(row);
            for (let index = 0; index < length; index++) {
                if (row % 3 === 0 && (index === 0 || index === length - 1)) continue;
                grid.push([(index - (length - 1) / 2) * small * Math.sqrt(3), row * small * 1.5]);
            }
        }
        // Yatay kenarlı büyük peteklerin merkezleri; iki adım uzaktakiler dış halkadır.
        const centres = [];
        for (let q = -2; q <= 2; q++) {
            for (let r = Math.max(-2, -q - 2); r <= Math.min(2, -q + 2); r++) {
                centres.push({ x: big * 1.5 * q, y: big * Math.sqrt(3) * (r + q / 2), ring: Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) });
            }
        }
        const clockwise = item => (Math.atan2(item.x, -item.y) + TAU) % TAU;
        const outer = centres.filter(item => item.ring === 2).sort((a, b) => clockwise(a) - clockwise(b));
        const back = centres.map(item => `<path class="sc-comb${item.ring < 2 ? ' is-inner' : ''}" d="${hexagon(item.x, item.y, big - 1, 0)}"/>`).join('');
        const cells = [];
        const texts = [];
        byMonth(year).forEach((days, month) => {
            const centre = outer[month];
            days.forEach((item, index) => {
                const [dx, dy] = grid[index];
                cells.push({ date: item.date, x: centre.x + dx, y: centre.y + dy, r: 5.5, n: item.day, d: hexagon(centre.x + dx, centre.y + dy, small - 0.5, Math.PI / 6) });
            });
            const distance = Math.hypot(centre.x, centre.y);
            const scale = (distance + big + 4) / distance;
            texts.push({ x: centre.x * scale, y: centre.y * scale, text: SHORT_MONTHS[month], size: 10 });
        });
        texts.push({ x: 0, y: 0, text: String(year), size: 22, slot: 'year' });
        return { cells, texts, back };
    }

    // ---------- Hayat ağacı: 13 dilim × 4 çiçek × 7 yaprak ----------
    function buildTree(year) {
        const sectors = 13;
        const sectorAngle = TAU / sectors;
        const flowers = [[68, 0], [99, -13], [126, 14], [151, -15]];
        const at = (radius, angle) => [radius * Math.cos(angle), radius * Math.sin(angle)];
        const days = daysOf(year);
        const cells = [];
        const texts = [];
        let back = '<circle class="sc-tree-rim" r="184"/><circle class="sc-tree-field" r="170"/>';
        for (let sector = 0; sector < sectors; sector++) {
            const edge = -Math.PI / 2 + sector * sectorAngle;
            const middle = edge + sectorAngle / 2;
            back += `<path class="sc-tree-edge" d="M${point(...at(46, edge))}L${point(...at(170, edge))}"/>`;
            const centres = flowers.map(([radius, side]) => {
                const [x, y] = at(radius, middle);
                return [x - side * Math.sin(middle), y + side * Math.cos(middle)];
            });
            const vine = [at(46, middle), ...centres];
            back += `<path class="sc-tree-vine" d="M${point(...vine[0])}${vine.slice(1).map(([x, y], index) => {
                const [px, py] = vine[index];
                const bend = index % 2 ? 0.22 : -0.22;
                return `Q${point((px + x) / 2 - (y - py) * bend, (py + y) / 2 + (x - px) * bend)} ${point(x, y)}`;
            }).join('')}"/>`;
            centres.forEach(([x, y], flower) => {
                for (let petal = 0; petal < 7; petal++) {
                    const item = days[sector * 28 + flower * 7 + petal];
                    const angle = middle + petal * TAU / 7;
                    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
                    const spot = (along, across) => point(x + along * cos - across * sin, y + along * sin + across * cos);
                    cells.push({
                        date: item.date, x: x + 8 * cos, y: y + 8 * sin, r: 5,
                        d: `M${spot(1.6, 0)}C${spot(4.5, 4.6)} ${spot(10, 4.6)} ${spot(14, 0)}C${spot(10, -4.6)} ${spot(4.5, -4.6)} ${spot(1.6, 0)}Z`
                    });
                }
            });
        }
        // Artan bir (artık yılda iki) gün, gövdenin yanındaki meyvedir.
        days.slice(364).forEach((item, index) => cells.push({ date: item.date, x: index ? 15 : -15, y: 23, r: 5 }));
        byMonth(year).forEach((list, month) => {
            const first = days.findIndex(item => item.date === list[0].date);
            const angle = -Math.PI / 2 + (first + list.length / 2) / 364 * TAU;
            const [x, y] = at(177, angle);
            const degrees = angle * 360 / TAU + 90;
            texts.push({ x, y, text: MONTHS[month], size: 9, color: '#ffffff', rotate: Math.sin(angle) > 0 ? degrees + 180 : degrees });
        });
        back += '<circle class="sc-tree-core" r="46"/><path class="sc-tree-trunk" d="M0 32V-6M0 14C-3 2 -16 2 -20 -8M0 14C3 2 16 2 20 -8M0 2C-2 -8 -10 -12 -11 -22M0 2C2 -8 10 -12 11 -22M0 -6V-26M0 32C-4 32 -10 34 -14 38M0 32C4 32 10 34 14 38"/>'
            + [[-22, -12], [22, -12], [-13, -25], [13, -25], [0, -31], [-28, -3], [28, -3], [-7, -14], [7, -14]].map(([x, y]) => `<circle class="sc-tree-leaf" cx="${x}" cy="${y}" r="5"/>`).join('');
        return { cells, texts, back };
    }

    // ---------- Zaman haritası: her ay bir Voronoi haritası ----------
    // Sabit tohumlu rastgele sayı: resim her açılışta aynı çıkar.
    function randomFrom(seed) {
        let value = seed >>> 0;
        return () => {
            value = (value + 0x6d2b79f5) >>> 0;
            let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
            mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
            return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
        };
    }

    // `site`e, diğer noktalardan daha yakın olan bölge: kare, her komşuyla ortadaki doğrudan kesilir.
    function regionOf(site, sites, size) {
        let region = [[0, 0], [size, 0], [size, size], [0, size]];
        sites.forEach(other => {
            if (other === site) return;
            const nx = other[0] - site[0];
            const ny = other[1] - site[1];
            const limit = (other[0] ** 2 + other[1] ** 2 - site[0] ** 2 - site[1] ** 2) / 2;
            const side = ([x, y]) => x * nx + y * ny - limit;
            region = region.flatMap((current, index) => {
                const next = region[(index + 1) % region.length];
                const a = side(current);
                const b = side(next);
                const kept = a <= 0 ? [current] : [];
                if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
                    const t = a / (a - b);
                    kept.push([current[0] + (next[0] - current[0]) * t, current[1] + (next[1] - current[1]) * t]);
                }
                return kept;
            });
        });
        return region;
    }

    function centroid(region) {
        let area = 0;
        let x = 0;
        let y = 0;
        region.forEach(([ax, ay], index) => {
            const [bx, by] = region[(index + 1) % region.length];
            const cross = ax * by - bx * ay;
            area += cross;
            x += (ax + bx) * cross;
            y += (ay + by) * cross;
        });
        return [x / (3 * area), y / (3 * area)];
    }

    function buildVoronoi(year) {
        const size = 112;
        const gap = 12;
        const cells = [];
        const texts = [];
        byMonth(year).forEach((days, month) => {
            const left = (month % 3) * (size + gap);
            const top = Math.floor(month / 3) * (size + gap);
            const random = randomFrom(month * 7919 + 2026);
            // Günlerden bir fazla bölge: ortadakine ayın adı yazılır.
            let sites = Array.from({ length: days.length + 1 }, () => [random() * size, random() * size]);
            for (let round = 0; round < 4; round++) sites = sites.map(site => centroid(regionOf(site, sites, size)));
            const middle = sites.reduce((best, site) => (
                Math.hypot(site[0] - size / 2, site[1] - size / 2) < Math.hypot(best[0] - size / 2, best[1] - size / 2) ? site : best
            ));
            const band = site => Math.min(5, Math.floor(site[1] / size * 6));
            const ordered = sites.filter(site => site !== middle).sort((a, b) => band(a) - band(b) || a[0] - b[0]);
            days.forEach((item, index) => {
                const region = regionOf(ordered[index], sites, size).map(([x, y]) => [x + left, y + top]);
                const [x, y] = ordered[index];
                cells.push({ date: item.date, x: x + left, y: y + top, r: 9, n: item.day, d: polygon(region), kind: 'map' });
            });
            texts.push({ x: middle[0] + left, y: middle[1] + top, text: SHORT_MONTHS[month], size: 9 });
        });
        return { cells, texts };
    }

    const BUILDERS = {
        sonsuzluk: buildInfinity,
        kivrilan: buildSnake,
        sarmal: buildSpiral,
        'hayat-agaci': buildTree,
        petek: buildHoneycomb,
        'zaman-haritasi': buildVoronoi,
        girdap: buildWhirl,
        yelpaze: buildFan,
        boncuk: buildBeads,
        'on-uc-ay': buildThirteen,
        tablo: buildTable
    };

    // ---------- Ortak çizim ----------
    const cache = new Map();

    function boxOf({ cells, texts, pad = 0 }) {
        let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
        const include = (x0, y0, x1, y1) => {
            left = Math.min(left, x0);
            top = Math.min(top, y0);
            right = Math.max(right, x1);
            bottom = Math.max(bottom, y1);
        };
        cells.forEach(({ x, y, r }) => include(x - r - pad, y - r - pad, x + r + pad, y + r + pad));
        texts.forEach(({ x, y, text, size, anchor }) => {
            const width = text.length * size * 0.62;
            const start = x - width * ({ start: 0, end: 1 }[anchor] ?? 0.5);
            include(start, y - size * 0.6, start + width, y + size * 0.6);
        });
        return [left - 3, top - 3, right - left + 6, bottom - top + 6].map(fix);
    }

    function build(key, year, { portrait = false } = {}) {
        const name = `${key}:${year}:${key === 'sonsuzluk' && portrait}`;
        if (!cache.has(name)) {
            const shape = { back: '', ...BUILDERS[key](year, { portrait }) };
            shape.box = key === 'hayat-agaci' ? [-186, -186, 372, 372] : boxOf(shape);
            cache.set(name, shape);
        }
        return cache.get(name);
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    }

    // Kalın yazının, yazı boyuna oranla yaklaşık genişliği.
    function textWidth(text) {
        return [...text].reduce((width, char) => width + (/[ıiljtfr.,:;'’!|() ]/.test(char) ? 0.38 : /[mwşğ]/.test(char) || !/[a-zçöü0-9]/.test(char) ? 0.8 : 0.61), 0);
    }

    function wrap(words, length) {
        return words.reduce((lines, word) => {
            const last = lines.length - 1;
            if (last >= 0 && `${lines[last]} ${word}`.length <= length) lines[last] += ` ${word}`;
            else lines.push(word);
            return lines;
        }, []);
    }

    // Adı en çok dört satıra bölmenin yollarından yazının en büyük çıktığını seçer. Sığmayacak kadar uzun kelime kısaltılır.
    function fitName(name, radius, maxSize) {
        const words = String(name).split(/\s+/).filter(Boolean);
        const best = list => Array.from({ length: 40 }, (_item, index) => wrap(list, index + 1))
            .filter(lines => lines.length <= 4)
            .map(lines => ({ lines, size: Math.min(maxSize, radius / Math.hypot(Math.max(...lines.map(textWidth)) / 2, lines.length * 0.6)) }))
            .reduce((top, option) => (!top || option.size >= top.size ? option : top), null) || { lines: [], size: maxSize };
        const whole = best(words);
        return whole.size >= 11 ? whole : best(words.map(word => (word.length > 15 ? `${word.slice(0, 14)}…` : word)));
    }

    function textSvg(item, name) {
        const { lines, size } = item.slot === 'name' ? fitName(name, item.fit, item.size) : { lines: [item.text], size: item.size };
        const attributes = `class="sc-text${item.slot ? ` is-${item.slot}` : ''}" font-size="${fix(size)}" text-anchor="${item.anchor || 'middle'}"${item.color ? ` style="fill:${item.color}"` : ''}`;
        return lines.map((line, index) => {
            const y = item.y + (index - (lines.length - 1) / 2) * size * 1.2;
            const rotate = item.rotate ? ` transform="rotate(${fix(item.rotate)} ${point(item.x, y)})"` : '';
            return `<text ${attributes} x="${fix(item.x)}" y="${fix(y)}" dy="0.35em"${rotate}>${escapeHtml(line)}</text>`;
        }).join('');
    }

    // Halkanın dört dilimi: her gün bir dilim kapanır; dördüncüde içi boyanır, sonrakiler ışın olur.
    function weekSvg(cell, count) {
        const { x, y, r, angle } = cell;
        const spot = (radius, at) => point(x + radius * Math.cos(at), y + radius * Math.sin(at));
        const closed = count >= WEEK_GOAL;
        let svg = `<circle class="sc-week-face" cx="${fix(x)}" cy="${fix(y)}" r="${r}"/>`;
        for (let quarter = 0; quarter < WEEK_GOAL; quarter++) {
            const from = -Math.PI / 2 + quarter * Math.PI / 2 + (closed ? 0 : 0.14);
            const to = -Math.PI / 2 + (quarter + 1) * Math.PI / 2 - (closed ? 0 : 0.14);
            svg += `<path class="sc-week-part${quarter < count ? ' is-on' : ''}" d="M${spot(r, from)}A${r} ${r} 0 0 1 ${spot(r, to)}"/>`;
        }
        [0, -0.62, 0.62].forEach((shift, index) => {
            svg += `<path class="sc-week-ray${index < count - WEEK_GOAL ? ' is-on' : ''}" d="M${spot(r + 2.6, angle + shift)}L${spot(r + 6, angle + shift)}"/>`;
        });
        return svg;
    }

    function cellSvg(cell, count, { current, popped }) {
        const key = cell.week || cell.date;
        const done = cell.week ? count >= WEEK_GOAL : count > 0;
        const classes = ['sc-cell', cell.kind && `is-${cell.kind}`, cell.alt && 'is-alt', cell.mark && 'is-first', done && 'is-done', key === current && 'is-current', key === popped && 'is-popped'];
        let body = '';
        if (cell.kind === 'week') body = weekSvg(cell, count);
        else if (cell.d) body = `<path d="${cell.d}"/>`;
        else body = `<circle cx="${fix(cell.x)}" cy="${fix(cell.y)}" r="${cell.r}"/>`;
        if (cell.kind === 'bead') body += `<ellipse class="sc-shine" cx="${fix(cell.x - 2.6)}" cy="${fix(cell.y - 4.6)}" rx="3.4" ry="2"/>`;
        if (cell.n) {
            const size = cell.r * (String(cell.n).length > 2 ? 0.72 : 0.9);
            body += `<text x="${fix(cell.x)}" y="${fix(cell.y)}" dy="0.35em" font-size="${fix(size)}">${cell.n}</text>`;
        }
        return `<g class="${classes.filter(Boolean).join(' ')}"${cell.color ? ` style="--c:${cell.color}"` : ''}>${body}</g>`;
    }

    // `counts`: günlük resimde gün → 1, haftalık resimde haftanın pazartesisi → yapılan gün sayısı. `current`: bugün (bu hafta),
    // `popped`: az önce işaretlenen gün (hafta); küçük bir canlandırmayla belirir.
    function svg(key, year, { counts, current = null, popped = null, name = '', label = '', portrait = false }) {
        const shape = build(key, year, { portrait });
        return `<svg class="sc-picture" data-shape="${key}" viewBox="${shape.box.join(' ')}" role="img" aria-label="${escapeHtml(label)}">${shape.back}${
            shape.cells.map(cell => cellSvg(cell, counts.get(cell.week || cell.date) || 0, { current, popped })).join('')
        }${shape.texts.map(item => textSvg(item, name)).join('')}</svg>`;
    }

    // Seçim ekranındaki küçük örnek: aynı geometri, yarısı dolu. Hücreler renk başına tek çizgide toplanır ki 11 resim hafif kalsın.
    function thumbnail(key, year) {
        const shape = build(key, year);
        const groups = new Map();
        shape.cells.forEach((cell, index) => {
            const done = index < shape.cells.length * 0.55;
            const name = `${cell.color || ''}|${done}`;
            const { x, y, r } = cell;
            const d = cell.d || `M${point(x - r, y)}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;
            groups.set(name, (groups.get(name) || '') + d);
        });
        const paths = [...groups].map(([name, d]) => {
            const [color, done] = name.split('|');
            return `<path class="sc-thumb-cell${done === 'true' ? ' is-done' : ''}"${color ? ` style="--c:${color}"` : ''} d="${d}"/>`;
        }).join('');
        return `<svg class="sc-thumb" data-shape="${key}" viewBox="${shape.box.join(' ')}" aria-hidden="true">${shape.back}${paths}</svg>`;
    }

    window.RoTaKipChainShapes = Object.freeze({ MONTHS, build, svg, thumbnail });
})();
