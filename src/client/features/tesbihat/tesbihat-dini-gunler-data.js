// Dinî günler (2026–2030) ve tarih hesapları (DOM'a dokunmaz; tests/unit/client/dini-gunler.test.js Node'da yükler).
// Tarihler Diyanet İşleri Başkanlığı'nın yıllık listelerinden alınmıştır, hesapla üretilmez:
// vakithesaplama.diyanet.gov.tr › Dini Günler Listesi. Yeni yıl eklemek için YEARS'a o yılın listesi yazılır.
(function () {
    const ns = window.RoTaKipTesbihat = window.RoTaKipTesbihat || {};

    const DAY_MS = 86400000;

    // `night`: kandil geceleri; tarih, gecenin başladığı akşamın günüdür (hicrî gün "11/12" biçiminde yazılır).
    // `days`: bayramların süresi (verilmezse tek gün).
    const TYPES = Object.freeze({
        ucAylar: { name: 'Üç Ayların Başlangıcı', month: 'Recep', description: 'Hicri Recep ayının ilk günüdür.' },
        regaib: { name: 'Regaib Kandili', month: 'Recep', night: true, description: 'Hicri Recep ayının ilk cuma gecesidir.' },
        mirac: { name: 'Miraç Kandili', month: 'Recep', night: true, description: 'Hicri Recep ayının 27. gecesidir.' },
        berat: { name: 'Berat Kandili', month: 'Şaban', night: true, description: 'Hicri Şaban ayının 15. gecesidir.' },
        ramazan: { name: 'Ramazan Başlangıcı', month: 'Ramazan', description: 'Hicri Ramazan ayının ilk günüdür.' },
        kadir: { name: 'Kadir Gecesi', month: 'Ramazan', night: true, description: 'Hicri Ramazan ayının 27. gecesidir.' },
        ramazanArefe: { name: 'Ramazan Bayramı Arefesi', month: 'Ramazan', description: 'Hicri Ramazan ayının son günüdür.' },
        ramazanBayrami: { name: 'Ramazan Bayramı', month: 'Şevval', days: 3, description: 'Hicri Şevval ayının ilk üç günüdür.' },
        kurbanArefe: { name: 'Kurban Bayramı Arefesi', month: 'Zilhicce', description: 'Hicri Zilhicce ayının 9. günüdür.' },
        kurbanBayrami: { name: 'Kurban Bayramı', month: 'Zilhicce', days: 4, description: 'Hicri Zilhicce ayının 10–13. günleridir.' },
        hicriYilbasi: { name: 'Hicri Yılbaşı', month: 'Muharrem', description: 'Hicri Muharrem ayının ilk günüdür.' },
        asure: { name: 'Aşure Günü', month: 'Muharrem', description: 'Hicri Muharrem ayının 10. günüdür.' },
        mevlid: { name: 'Mevlid Kandili', month: 'Rebiülevvel', night: true, description: 'Hicri Rebiülevvel ayının 12. gecesidir.' }
    });

    // [tür, ay-gün, hicrî gün, hicrî yıl]
    const YEARS = Object.freeze({
        2026: [
            ['mirac', '01-15', 26, 1447], ['berat', '02-02', 14, 1447], ['ramazan', '02-19', 1, 1447], ['kadir', '03-16', 26, 1447],
            ['ramazanArefe', '03-19', 29, 1447], ['ramazanBayrami', '03-20', 1, 1447], ['kurbanArefe', '05-26', 9, 1447], ['kurbanBayrami', '05-27', 10, 1447],
            ['hicriYilbasi', '06-16', 1, 1448], ['asure', '06-25', 10, 1448], ['mevlid', '08-24', 11, 1448],
            ['ucAylar', '12-10', 1, 1448], ['regaib', '12-10', 1, 1448]
        ],
        2027: [
            ['mirac', '01-04', 26, 1448], ['berat', '01-22', 14, 1448], ['ramazan', '02-08', 1, 1448], ['kadir', '03-05', 26, 1448],
            ['ramazanArefe', '03-08', 29, 1448], ['ramazanBayrami', '03-09', 1, 1448], ['kurbanArefe', '05-15', 9, 1448], ['kurbanBayrami', '05-16', 10, 1448],
            ['hicriYilbasi', '06-06', 1, 1449], ['asure', '06-15', 10, 1449], ['mevlid', '08-13', 11, 1449],
            ['ucAylar', '11-29', 1, 1449], ['regaib', '12-02', 4, 1449], ['mirac', '12-24', 26, 1449]
        ],
        2028: [
            ['berat', '01-11', 14, 1449], ['ramazan', '01-28', 1, 1449], ['kadir', '02-22', 26, 1449],
            ['ramazanArefe', '02-25', 29, 1449], ['ramazanBayrami', '02-26', 1, 1449], ['kurbanArefe', '05-04', 9, 1449], ['kurbanBayrami', '05-05', 10, 1449],
            ['hicriYilbasi', '05-25', 1, 1450], ['asure', '06-03', 10, 1450], ['mevlid', '08-02', 11, 1450],
            ['ucAylar', '11-18', 1, 1450], ['regaib', '11-23', 6, 1450], ['mirac', '12-13', 26, 1450], ['berat', '12-30', 14, 1450]
        ],
        2029: [
            ['ramazan', '01-16', 1, 1450], ['kadir', '02-10', 26, 1450],
            ['ramazanArefe', '02-13', 29, 1450], ['ramazanBayrami', '02-14', 1, 1450], ['kurbanArefe', '04-23', 9, 1450], ['kurbanBayrami', '04-24', 10, 1450],
            ['hicriYilbasi', '05-14', 1, 1451], ['asure', '05-23', 10, 1451], ['mevlid', '07-23', 11, 1451],
            ['ucAylar', '11-07', 1, 1451], ['regaib', '11-08', 2, 1451], ['mirac', '12-02', 26, 1451], ['berat', '12-20', 14, 1451]
        ],
        2030: [
            ['ramazan', '01-05', 1, 1451], ['kadir', '01-30', 26, 1451],
            ['ramazanArefe', '02-03', 30, 1451], ['ramazanBayrami', '02-04', 1, 1451], ['kurbanArefe', '04-12', 9, 1451], ['kurbanBayrami', '04-13', 10, 1451],
            ['hicriYilbasi', '05-03', 1, 1452], ['asure', '05-12', 10, 1452], ['mevlid', '07-12', 11, 1452],
            ['ucAylar', '10-28', 1, 1452], ['regaib', '10-31', 4, 1452], ['mirac', '11-22', 26, 1452], ['berat', '12-09', 14, 1452],
            ['ramazan', '12-26', 1, 1452]
        ]
    });

    // Gün numarası (UTC): saat dilimi ve yaz saati farkı gün sayısını etkilemez.
    const dayNumber = dateKey => Date.parse(`${dateKey}T00:00:00Z`) / DAY_MS;

    function toEntry(year, [type, monthDay, hijriDay, hijriYear]) {
        const info = TYPES[type];
        const days = info.days || 1;
        const startDay = dayNumber(`${year}-${monthDay}`);
        const lastHijriDay = hijriDay + (info.night ? 1 : days - 1);
        const separator = info.night ? '/' : '–';
        return {
            type,
            year,
            name: info.name,
            description: info.description,
            night: Boolean(info.night),
            days,
            startDay,
            endDay: startDay + days - 1,
            hijri: `${hijriDay}${lastHijriDay > hijriDay ? separator + lastHijriDay : ''} ${info.month} ${hijriYear}`
        };
    }

    const entries = Object.keys(YEARS).flatMap(year => YEARS[year].map(row => toEntry(Number(year), row)));

    // phase: past | today | upcoming. Çok günlü bayramlarda bayram sürerken "today" kalır.
    function status(entry, today) {
        if (today > entry.endDay) return { phase: 'past', label: 'Geçti' };
        if (today >= entry.startDay) {
            return { phase: 'today', label: entry.days > 1 ? `Bugün ${today - entry.startDay + 1}. günü` : entry.night ? 'Bu akşam' : 'Bugün' };
        }
        const remaining = entry.startDay - today;
        return { phase: 'upcoming', label: remaining === 1 ? (entry.night ? 'Yarın akşam' : 'Yarın') : `${remaining} gün` };
    }

    ns.diniGunler = {
        years: Object.keys(YEARS).map(Number),
        entries,
        dayNumber,
        status,
        next: today => entries.find(entry => entry.endDay >= today) || null
    };
})();
