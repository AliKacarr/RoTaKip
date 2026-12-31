'use strict';

const moment = require('moment');
const { SiteActivityLog } = require('./activity.models');
const { isSafeGroupId } = require('../../shared/group-id');

// Ortak kural: `<sekme>_görüntüleme` sekmeye dışarıdan girildiğinde kabuk (shell-router.js) tarafından, ayrıntılı eylemler
// ise sekme içinde bir bölüm/içerik açıldığında o sekme tarafından kaydedilir. Yeni eylem eklenince admin.html'deki
// süzgece ve site-activity-admin.js'teki okunur metinlere de eklenir (bir test bunu doğrular).

/** Tesbihat sekmesinde bir araç, ayar sayfası ya da vakit tesbihatı açıldığında (sekmenin kendi açılışı 'tesbihat_görüntüleme') */
const TESBIHAT_SECTION_ACTION = 'tesbihat_bölüm_görüntüleme';
/** Tefekkür sekmesinde ana listeden bir bölüm açıldığında (sekmenin kendi açılışı 'tefekkur_görüntüleme') */
const TEFEKKUR_SECTION_ACTION = 'tefekkur_bölüm_görüntüleme';
/** Kitaplık sekmesinde bir makale kategorisi sayfası açıldığında (sekmenin kendi açılışı 'makaleler_görüntüleme') */
const ARTICLE_CATEGORY_ACTION = 'makaleler_kategori_görüntüleme';
const BOOK_OPEN_ACTION = 'kitaplik_kitap_açma';
const ARTICLE_OPEN_ACTION = 'kitaplik_makale_açma';
/** Videolar sekmesinde bir bölüm (izleme, shorts, hesabım, arama) açıldığında (sekmenin kendi açılışı 'videolar_görüntüleme') */
const VIDEO_SECTION_ACTION = 'videolar_bölüm_görüntüleme';
const ALLOWED_SITE_ACTIONS = new Set([
  'grup_görüntüleme',
  // Gruplar sayfası (/gruplar); adı eski kayıtlarla aynı kalsın diye değişmedi.
  'ana_sayfa_görüntüleme',
  'sayfam_görüntüleme',
  'grup_oluşturma',
  'grup_silme',
  'tesbihat_görüntüleme',
  TESBIHAT_SECTION_ACTION,
  'videolar_görüntüleme',
  'tefekkur_görüntüleme',
  TEFEKKUR_SECTION_ACTION,
  'makaleler_görüntüleme',
  ARTICLE_CATEGORY_ACTION,
  BOOK_OPEN_ACTION,
  ARTICLE_OPEN_ACTION,
  VIDEO_SECTION_ACTION
]);
/** Tesbihat sekmesindeki .tesbihat-view / .tesbihat-tool-view[data-view] değerleri (ana ekran 'home' kaydedilmez); 'namaz' 5te5 Namaz panelidir */
const TESBIHAT_VIEWS = new Set(['location', 'settings', 'health', 'reader', 'namaz', 'zikirmatik', 'kible', 'imsakiye', 'camiler', 'dini-gunler', 'kazalar', 'asri-serifler']);
const TESBIHAT_VAKITS = new Set(['sabah', 'ogle', 'ikindi', 'aksam', 'yatsi']);
const TESBIHAT_TURS = new Set(['kisa', 'uzun', 'arapca-kisa', 'arapca-uzun']);
/** Tefekkür sekmesindeki .tefekkur-view[data-view] değerleri (ana liste 'home' kaydedilmez) */
const TEFEKKUR_VIEWS = new Set(['slider', 'radio', 'ilahi', 'kuran', 'seri', 'risale', 'belgesel', 'iman', 'pencereler', 'pencere', 'canli', 'anlik', 'nur', 'nur-liste']);
const TEFEKKUR_SECTIONS = new Set([
  'kainat-kitabi', 'ayet', 'hadis', 'dua', 'risale', 'esma', 'kuran', 'ilahi', 'kuran-radyo', 'risalet-radyo', 'asr-i-saadet', 'podcast', '40lar', 'esma-izle', 'siyer', 'dort-halife', 'riyazus-salihin',
  'kirmizi-asa', 'iman-sartlari', 'belgesel', 'mekke-medine', 'nur-penceresi', 'risale-dinle', 'anlik-tefekkur', 'kaydedilenler'
]);
/** Dinle › Risale-i Nur kitapları (tefekkur-core.js 'risale-dinle' kitaplar anahtarlarıyla aynı kalmalıdır) */
const TEFEKKUR_BOOKS = [
  'sozler', 'mektubat', 'lemalar', 'sualar', 'tarihce-i-hayat', 'mesnevi-i-nuriye', 'isaratul-icaz', 'asa-yi-musa',
  'sikke-i-tasdik-i-gaybi', 'barla-lahikasi', 'kastamonu-lahikasi', 'emirdag-lahikasi-1', 'emirdag-lahikasi-2',
  'muhakemat', 'iman-ve-kufur-muvazeneleri'
];
/** İzle › Yaratılış Mucizeleri grupları (tefekkur-core.js 'belgesel' gruplar anahtarlarıyla aynı kalmalıdır) */
const TEFEKKUR_DOCUMENTARIES = [
  'alemdeki-mucizeler', 'uzay', 'evren-ve-dunya', 'turlerin-izinde', 'antarktika', 'insandaki-mucizeler',
  'hayvanlardaki-mucizeler', 'yok-olmadan-kesfet', 'deniz', 'leylekler', 'afrika', 'yaban-hayvanlari', 'bukalemun', 'sincaplar',
  'karda-hayat', 'suyun-izinde', 'kucuk-akbaba', 'bitkilerdeki-mucizeler', 'ari-orkideleri'
];
/** İzle › İmanın Şartları (tefekkur-core.js 'iman-sartlari' sartlar anahtarlarıyla aynı kalmalıdır) */
const TEFEKKUR_TENETS = ['allah', 'melekler', 'kitaplar', 'peygamberler', 'ahiret', 'kader'];
/** Dinle › 40'lar (tefekkur-core.js '40lar' seriler anahtarlarıyla aynı kalmalıdır) */
const TEFEKKUR_FORTIES = ['40-hadis', '40-hadise', '40-oncu'];
/** Dinle › Asr-ı Saadet'in sekmeleri (tefekkur-core.js 'asr-i-saadet' seriler anahtarlarıyla aynı kalmalıdır) */
const TEFEKKUR_SAADET = ['canli', 'bolumler'];
/** İzle › Siyer'in sekmeleri (tefekkur-core.js 'siyer' seriler anahtarlarıyla aynı kalmalıdır) */
const TEFEKKUR_SIYER = ['siyer', 'dort-halife'];
/** Risale-i Nur Metin/Resim, Kur'an-ı Kerim Sureler/Cüzler, dinlenen Risale-i Nur kitabı, açılan belgesel grubu, iman şartı, 40'lar serisi, Kâinat Kitabı'nın dersleri ve canlı yayın */
const TEFEKKUR_MODES = new Set(['metin', 'resim', 'sure', 'cuz', 'dersler', 'mekke', 'medine', ...TEFEKKUR_BOOKS, ...TEFEKKUR_DOCUMENTARIES, ...TEFEKKUR_TENETS, ...TEFEKKUR_FORTIES, ...TEFEKKUR_SAADET, ...TEFEKKUR_SIYER]);
/** Kitaplık sekmesindeki .articles-view[data-view] değeri (kategori listesi 'home' kaydedilmez) */
const ARTICLE_VIEWS = new Set(['category']);
/** public/fragments/library.html içindeki kategori kartlarının data-slug değerleri; birebir aynı kalmalıdır. */
const ARTICLE_CATEGORY_SLUGS = new Set([
  'dusun', 'anla', 'kader', 'allahin-varliginin-delilleri', 'sen-kimsin', 'islamda-adalet', 'hadisler',
  'ahiretin-varliginin-delilleri', 'kainat-rehberi', 'gayeli-ve-planli-yaratilis', 'temel-sorgulama', 'evrim',
  'ozgurluk-dini', 'kaydedilenler'
]);

/** Videolar sekmesindeki bölüm değerleri; ana akış kaydedilmez (src/client/features/videos/videos-tab.js ile aynı kalmalıdır) */
const VIDEO_SECTIONS = new Set(['izle', 'shorts', 'hesabim', 'arama']);

function createActivityService({ getSessionAccount, getArticle, getBook }) {
  function getTurkeyMinuteBounds(at = new Date()) {
    const m = moment(at).utcOffset(3);
    const start = m.clone().startOf('minute').toDate();
    const end = m.clone().add(1, 'minute').startOf('minute').toDate();
    return { start, end };
  }

  /** timestamp aynı TR dakikasında ve alanlar eşleşiyorsa true */
  async function hasLogInSameTurkeyMinute(Model, matchFields) {
    const { start, end } = getTurkeyMinuteBounds();
    const found = await Model.findOne({
      ...matchFields,
      timestamp: { $gte: start, $lt: end }
    })
      .select('_id')
      .lean();
    return !!found;
  }

  /** trDate: YYYY-MM-DD (İstanbul takvim günü) — o günün [00:00, ertesi gün 00:00) aralığı UTC Date olarak */
  function getTurkeyDayBoundsFromTrDateString(trDate) {
    const parts = String(trDate).split('-').map((x) => parseInt(x, 10));
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
      return null;
    }
    const [y, mo, d] = parts;
    const start = moment({ year: y, month: mo - 1, date: d, hour: 0, minute: 0, second: 0, millisecond: 0 }).utcOffset(3, true);
    const end = start.clone().add(1, 'day');
    return { start: start.toDate(), end: end.toDate() };
  }

  function extractClientIp(req) {
    return req.ip || req.socket?.remoteAddress || '';
  }

  function buildDeviceInfo(req, fallbackDeviceInfo = {}) {
    const width = Number(fallbackDeviceInfo?.screenWidth);
    const height = Number(fallbackDeviceInfo?.screenHeight);
    return {
      userAgent: String(req.headers['user-agent'] || 'unknown').slice(0, 500),
      screenWidth: Number.isFinite(width) && width > 0 && width <= 20000 ? Math.round(width) : null,
      screenHeight: Number.isFinite(height) && height > 0 && height <= 20000 ? Math.round(height) : null
    };
  }

  // Eski kayıtlarla uyum için her iki değer de ipAddress alanında tutulur.
  async function resolveLogActor(req) {
    const account = await getSessionAccount(req);
    if (!account) return extractClientIp(req);
    const username = typeof account.username === 'string' && account.username.trim();
    if (!username) throw new Error('Oturumdaki hesabın kullanıcı adı bulunamadı.');
    return username;
  }

  async function logSiteActivity({ action, req, groupId, deviceInfo, actor, view, vakit, tur, section, mode }) {
    try {
      const normalizedAction = typeof action === 'string' ? action.trim() : '';
      // Tanımsız eylemler (ör. istemcinin gönderdiği serbest metinler) kaydedilmez.
      if (!ALLOWED_SITE_ACTIONS.has(normalizedAction)) return;

      const storedGroupId = isSafeGroupId(groupId) ? String(groupId) : null;
      const storedActor = actor || await resolveLogActor(req);
      // Ayrıntılar yalnızca ait oldukları eylemde, doğrulanmış değerlerle saklanır.
      const activityDetails = {};
      const contentTitle = {};
      if (normalizedAction === TESBIHAT_SECTION_ACTION && TESBIHAT_VIEWS.has(view)) {
        activityDetails.view = view;
        if (TESBIHAT_VAKITS.has(vakit)) activityDetails.vakit = vakit;
        if (TESBIHAT_TURS.has(tur)) activityDetails.tur = tur;
      }
      if (normalizedAction === TEFEKKUR_SECTION_ACTION && TEFEKKUR_VIEWS.has(view) && TEFEKKUR_SECTIONS.has(section)) {
        activityDetails.view = view;
        activityDetails.section = section;
        if (TEFEKKUR_MODES.has(mode)) activityDetails.mode = mode;
      }
      if (normalizedAction === ARTICLE_CATEGORY_ACTION && ARTICLE_VIEWS.has(view) && ARTICLE_CATEGORY_SLUGS.has(section)) {
        activityDetails.view = view;
        activityDetails.section = section;
      }
      if (normalizedAction === BOOK_OPEN_ACTION) {
        const book = await getBook(section);
        if (!book) return;
        activityDetails.section = book.slug;
        contentTitle.bookTitle = book.title;
      }
      if (normalizedAction === ARTICLE_OPEN_ACTION) {
        const article = await getArticle(section);
        if (!article) return;
        activityDetails.section = article.slug || article.id;
        contentTitle.articleTitle = article.title;
      }
      if (normalizedAction === VIDEO_SECTION_ACTION && VIDEO_SECTIONS.has(section)) {
        activityDetails.section = section;
      }
      // Ayrıntısız bölüm/kategori kaydı anlamsızdır (aynı dakikadaki tüm kayıtlarla eşleşip tekrarı da bastırır).
      if ((normalizedAction === TEFEKKUR_SECTION_ACTION
        || normalizedAction === ARTICLE_CATEGORY_ACTION
        || normalizedAction === VIDEO_SECTION_ACTION)
        && !activityDetails.section) return;
      if (normalizedAction === TESBIHAT_SECTION_ACTION && !activityDetails.view) return;

      if (await hasLogInSameTurkeyMinute(SiteActivityLog, {
        groupId: storedGroupId,
        action: normalizedAction,
        ipAddress: storedActor,
        ...activityDetails
      })) {
        return;
      }

      const log = new SiteActivityLog({
        action: normalizedAction,
        timestamp: new Date(),
        deviceInfo: buildDeviceInfo(req, deviceInfo),
        ipAddress: storedActor,
        groupId: storedGroupId,
        ...contentTitle,
        ...activityDetails
      });

      await log.save();
    } catch (error) {
      console.error('Error writing site activity log:', error);
    }
  }



  return {
    buildDeviceInfo,
    getTurkeyDayBoundsFromTrDateString,
    hasLogInSameTurkeyMinute,
    logSiteActivity,
    resolveLogActor
  };
}

module.exports = {
  ALLOWED_SITE_ACTIONS,
  ARTICLE_CATEGORY_ACTION,
  ARTICLE_CATEGORY_SLUGS,
  TEFEKKUR_BOOKS,
  TEFEKKUR_DOCUMENTARIES,
  TEFEKKUR_SECTIONS,
  TEFEKKUR_FORTIES,
  TEFEKKUR_MODES,
  TEFEKKUR_SIYER,
  TEFEKKUR_TENETS,
  VIDEO_SECTION_ACTION,
  VIDEO_SECTIONS,
  createActivityService
};
