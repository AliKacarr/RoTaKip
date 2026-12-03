// ==================== Videolar: yorum emoji seçicisinin verisi ====================
// Kategoriler ve emojiler (cihazın emoji yazı tipiyle çizilir). Her emojinin Türkçe anahtar sözcükleri
// seçicideki arama kutusu içindir. Biçim: ['emoji', 'anahtar sözcükler'].

(function () {
    const ns = window.RoTaKipVideos;

    ns.emojiCategories = [
        {
            title: 'YÜZLER', icon: 'fa-regular fa-face-smile', items: [
                ['😀', 'gülen yüz mutlu'], ['😃', 'gülen yüz mutlu'], ['😄', 'gülen yüz mutlu'], ['😁', 'sırıtan yüz'], ['😆', 'kahkaha gülmek'],
                ['😅', 'ter gülmek rahatlama'], ['😂', 'sevinç gözyaşı kahkaha'], ['🤣', 'yerde yuvarlanıp gülmek'], ['🙂', 'hafif gülümseme'], ['🙃', 'ters yüz'],
                ['😉', 'göz kırpmak'], ['😊', 'gülümseyen yüz mahcup'], ['😇', 'melek hale'], ['🥰', 'aşık kalp sevgi'], ['😍', 'kalpli gözler aşık'],
                ['🤩', 'yıldız gözler hayran'], ['😘', 'öpücük'], ['😗', 'öpücük'], ['😚', 'öpücük'], ['😋', 'lezzetli yemek'],
                ['😛', 'dil çıkarmak'], ['😜', 'dil göz kırpmak'], ['🤪', 'çılgın'], ['😝', 'dil çıkarmak'], ['🤗', 'sarılmak kucaklama'],
                ['🤭', 'elle ağzı kapatmak kıkırdamak'], ['🤫', 'sus sessiz'], ['🤔', 'düşünmek merak'], ['🤨', 'şüphe kaş'], ['😐', 'ifadesiz'],
                ['😑', 'ifadesiz'], ['😶', 'ağızsız sessiz'], ['🙄', 'göz devirmek'], ['😏', 'kurnaz sırıtış'], ['😒', 'memnuniyetsiz'],
                ['😞', 'üzgün hayal kırıklığı'], ['😔', 'düşünceli üzgün'], ['😟', 'endişeli'], ['😕', 'kafası karışık'], ['🙁', 'kaşları çatık'],
                ['😣', 'sabırsız'], ['😖', 'şaşkın'], ['😫', 'yorgun'], ['😩', 'bıkkın'], ['🥺', 'yalvaran gözler'],
                ['😢', 'ağlamak gözyaşı'], ['😭', 'hıçkırarak ağlamak'], ['😤', 'öfke burun'], ['😠', 'kızgın'], ['😡', 'çok kızgın öfke'],
                ['🤬', 'küfür'], ['😱', 'korku çığlık'], ['😨', 'korkmuş'], ['😰', 'endişe soğuk ter'], ['😳', 'kızarmış utanmak'],
                ['🥵', 'sıcak bunaltı'], ['🥶', 'soğuk üşümek'], ['😴', 'uyumak uykulu'], ['🥱', 'esnemek'], ['😪', 'uykulu'],
                ['🤒', 'hasta ateş'], ['🤕', 'yaralı sargı'], ['🤢', 'mide bulantısı'], ['🤧', 'hapşırmak'], ['😷', 'maske'],
                ['😎', 'güneş gözlüğü havalı'], ['🤓', 'inek gözlük'], ['🧐', 'tek gözlük inceleme'], ['🤠', 'kovboy'], ['🥳', 'parti kutlama'],
                ['🤯', 'patlayan kafa şaşkınlık'], ['😮', 'şaşkın ağız açık'], ['😲', 'hayret'], ['😬', 'gergin diş']
            ]
        },
        {
            title: 'EL VE İNSANLAR', icon: 'fa-regular fa-hand', items: [
                ['👍', 'beğen başparmak iyi'], ['👎', 'beğenme başparmak kötü'], ['👏', 'alkış'], ['🙌', 'eller havada sevinç'], ['🤲', 'avuç dua'],
                ['🙏', 'dua rica teşekkür eller'], ['🤝', 'el sıkışmak anlaşma'], ['💪', 'güçlü kas'], ['👌', 'tamam'], ['✌️', 'zafer barış'],
                ['🤞', 'parmak çapraz şans'], ['🤟', 'seviyorum'], ['🤘', 'rock'], ['🤙', 'ara'], ['👋', 'el sallamak merhaba'],
                ['🖐️', 'açık el'], ['✋', 'dur el'], ['👆', 'yukarı işaret'], ['👇', 'aşağı işaret'], ['👈', 'sola işaret'],
                ['👉', 'sağa işaret'], ['☝️', 'bir parmak'], ['✍️', 'yazmak'], ['🧎', 'diz çökmek'], ['🚶', 'yürümek'],
                ['👀', 'gözler bakmak'], ['👁️', 'göz'], ['👶', 'bebek'], ['👦', 'oğlan çocuk'], ['👧', 'kız çocuk'],
                ['👨', 'adam erkek'], ['👩', 'kadın'], ['🧔', 'sakallı'], ['👴', 'yaşlı adam dede'], ['👵', 'yaşlı kadın nine']
            ]
        },
        {
            title: 'KALPLER VE SEMBOLLER', icon: 'fa-regular fa-heart', items: [
                ['❤️', 'kırmızı kalp aşk sevgi'], ['🧡', 'turuncu kalp'], ['💛', 'sarı kalp'], ['💚', 'yeşil kalp'], ['💙', 'mavi kalp'],
                ['💜', 'mor kalp'], ['🖤', 'siyah kalp'], ['🤍', 'beyaz kalp'], ['💔', 'kırık kalp'], ['💕', 'iki kalp'],
                ['💖', 'parlayan kalp'], ['💗', 'büyüyen kalp'], ['💝', 'kurdeleli kalp hediye'], ['💯', 'yüz tam puan'], ['🔥', 'ateş alev'],
                ['✨', 'parıltı yıldız'], ['⭐', 'yıldız'], ['🌟', 'parlayan yıldız'], ['💫', 'baş dönmesi yıldız'], ['⚡', 'şimşek yıldırım'],
                ['💥', 'patlama'], ['💢', 'öfke'], ['💤', 'uyku'], ['💬', 'konuşma balonu yorum'], ['✅', 'onay tamam'],
                ['❌', 'çarpı iptal'], ['❗', 'ünlem'], ['❓', 'soru işareti'], ['⚠️', 'uyarı'], ['➕', 'artı']
            ]
        },
        {
            title: 'DOĞA VE HAYVANLAR', icon: 'fa-solid fa-paw', items: [
                ['🐶', 'köpek'], ['🐱', 'kedi'], ['🐭', 'fare'], ['🐰', 'tavşan'], ['🦊', 'tilki'],
                ['🐻', 'ayı'], ['🐼', 'panda'], ['🦁', 'aslan'], ['🐯', 'kaplan'], ['🐮', 'inek'],
                ['🐷', 'domuz'], ['🐵', 'maymun'], ['🐔', 'tavuk'], ['🐧', 'penguen'], ['🐦', 'kuş'],
                ['🕊️', 'güvercin barış'], ['🦅', 'kartal'], ['🦉', 'baykuş'], ['🐢', 'kaplumbağa'], ['🐍', 'yılan'],
                ['🐟', 'balık'], ['🐬', 'yunus'], ['🐳', 'balina'], ['🦋', 'kelebek'], ['🐝', 'arı'],
                ['🌹', 'gül'], ['🌸', 'kiraz çiçeği'], ['🌷', 'lale'], ['🌻', 'ayçiçeği'], ['🍀', 'yonca şans'],
                ['🌳', 'ağaç'], ['🌴', 'palmiye'], ['🍁', 'yaprak sonbahar'], ['🌈', 'gökkuşağı'], ['☀️', 'güneş'],
                ['🌙', 'ay hilal'], ['⛅', 'bulut'], ['☔', 'yağmur şemsiye'], ['❄️', 'kar'], ['🌊', 'dalga deniz']
            ]
        },
        {
            title: 'YİYECEK VE İÇECEK', icon: 'fa-solid fa-cake-candles', items: [
                ['🍎', 'elma'], ['🍌', 'muz'], ['🍇', 'üzüm'], ['🍓', 'çilek'], ['🍉', 'karpuz'],
                ['🍊', 'portakal'], ['🍋', 'limon'], ['🍑', 'şeftali'], ['🥑', 'avokado'], ['🍅', 'domates'],
                ['🥕', 'havuç'], ['🌽', 'mısır'], ['🍞', 'ekmek'], ['🧀', 'peynir'], ['🍳', 'yumurta kahvaltı'],
                ['🍔', 'hamburger'], ['🍕', 'pizza'], ['🌯', 'dürüm'], ['🍟', 'patates kızartması'], ['🍰', 'pasta'],
                ['🎂', 'doğum günü pasta'], ['🍫', 'çikolata'], ['🍬', 'şeker'], ['🍪', 'kurabiye'], ['🍯', 'bal'],
                ['☕', 'kahve çay sıcak'], ['🍵', 'çay'], ['🥛', 'süt'], ['💧', 'su damla'], ['🧃', 'meyve suyu']
            ]
        },
        {
            title: 'ETKİNLİK', icon: 'fa-solid fa-futbol', items: [
                ['🎉', 'kutlama parti'], ['🎊', 'konfeti'], ['🎈', 'balon'], ['🎁', 'hediye'], ['🏆', 'kupa ödül'],
                ['🥇', 'altın madalya birinci'], ['🏅', 'madalya'], ['⚽', 'futbol top'], ['🏀', 'basketbol'], ['🏐', 'voleybol'],
                ['🎯', 'hedef'], ['🎮', 'oyun'], ['🎵', 'müzik nota'], ['🎶', 'müzik'], ['🎤', 'mikrofon'],
                ['🎧', 'kulaklık'], ['🎬', 'film klaket'], ['📺', 'televizyon'], ['📷', 'fotoğraf makinesi'], ['🎨', 'sanat palet']
            ]
        },
        {
            title: 'SEYAHAT VE MEKÂN', icon: 'fa-solid fa-car', items: [
                ['🚗', 'araba'], ['🚕', 'taksi'], ['🚌', 'otobüs'], ['🚆', 'tren'], ['✈️', 'uçak'],
                ['🚀', 'roket'], ['🚲', 'bisiklet'], ['⛵', 'yelkenli'], ['🏠', 'ev'], ['🏙️', 'şehir'],
                ['⛰️', 'dağ'], ['🏖️', 'plaj'], ['🌍', 'dünya'], ['🗺️', 'harita'], ['🇹🇷', 'türkiye bayrak'],
                ['🕋', 'kâbe'], ['🕌', 'cami'], ['☪️', 'hilal yıldız'], ['⛺', 'çadır'], ['🌅', 'gün doğumu']
            ]
        },
        {
            title: 'NESNELER', icon: 'fa-regular fa-lightbulb', items: [
                ['📿', 'tesbih'], ['📖', 'kitap açık okumak'], ['📚', 'kitaplar'], ['📝', 'not yazmak'], ['✏️', 'kalem'],
                ['💡', 'ampul fikir'], ['🔔', 'zil bildirim'], ['🔑', 'anahtar'], ['🔒', 'kilit'], ['📱', 'telefon'],
                ['💻', 'bilgisayar'], ['⏰', 'saat alarm'], ['⌛', 'kum saati'], ['📌', 'raptiye'], ['📎', 'ataç'],
                ['💰', 'para'], ['🎒', 'sırt çantası'], ['🕯️', 'mum'], ['🧿', 'nazar boncuğu'], ['🪔', 'kandil lamba']
            ]
        }
    ];
})();
