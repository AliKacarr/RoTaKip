package net.rotakip.app;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;
import org.json.JSONTokener;

// Zikirmatik'in cihazdaki ortak kaydı: uygulamadaki Zikirmatik ekranı (tefekkur-zikirmatik.js) ve ana ekrandaki
// Zikirmatik aracı (ZikirmatikWidget*) aynı sayacı kullanır. Site her değişiklikte kaydın tamamını buraya yazar
// (PrayerWidgetPlugin.saveZikirmatik), ekran açılınca ve uygulamaya dönülünce buradan okur. Biçim sitedeki
// localStorage kaydıyla (rotakip:tefekkur-zikirmatik) aynıdır:
//   { preset, counters: { <zikir>: { target, count, laps, total } }, customText }
// Zikirler, varsayılan hedefleri ve hedef seçenekleri tefekkur-zikirmatik.js PRESETS / TARGETS ile aynı tutulmalıdır.
final class ZikirmatikWidgetData {

    static final String[] KEYS = {
        "serbest", "subhanallah", "elhamdulillah", "allahuekber", "tevhid", "yabaki", "istigfar"
    };
    static final String[] LABELS = {
        "Serbest zikir", "Sübhânallah", "Elhamdülillah", "Allâhü Ekber", "Lâ ilâhe illallah", "Yâ Bâkî, Entel Bâkî",
        "Estağfirullah"
    };
    private static final String[] ARABIC = {
        "", "سُبْحَانَ اللّٰهِ", "اَلْحَمْدُ لِلّٰهِ", "اَللّٰهُ اَكْبَرُ", "لَا اِلٰهَ اِلَّا اللّٰهُ",
        "يَا بَاقِي اَنْتَ الْبَاقِي", "اَسْتَغْفِرُ اللّٰهَ"
    };
    private static final int[] DEFAULT_TARGETS = { 33, 33, 33, 33, 100, 100, 100 };
    private static final int[] TARGETS = { 33, 99, 100, 500, 1000, 0 };
    // Serbest zikirde kullanıcı bir yazı girmediyse gösterilen hazır yazı.
    private static final String DEFAULT_CUSTOM_TEXT = "بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيمِ";
    private static final int CUSTOM_TEXT_MAX = 60;
    // Site kaydı bu boyuttan büyük gönderemez (7 zikir × 4 sayı + 60 harf); aşan veri kabul edilmez.
    private static final int MAX_RAW_LENGTH = 8 * 1024;

    // "Sıfırla" ilk dokunuşta bu süre boyunca "Sıfırla?" sorar; ikinci dokunuş sayacı sıfırlar.
    static final long RESET_CONFIRM_MS = 3000;
    // Tur tamamlanınca araçtaki "N. tur tamamlandı" yazısının görünme süresi.
    static final long LAP_MESSAGE_MS = 2500;

    private static final String PREFS = "rotakip_zikirmatik";
    private static final String KEY_STATE = "state";
    private static final String KEY_VIBRATION = "vibration";
    // Site ortak kayda en az bir kez yazdıysa true. Değilse kayıt yalnız araçta sayılarak oluşmuştur (uygulama yeni
    // sürümde henüz açılmadan); site o zaman kendi sayacını bununla toplar, yerine koymaz.
    private static final String KEY_FROM_APP = "from_app";
    private static final String KEY_RESET_UNTIL = "reset_confirm_until";
    private static final String KEY_LAP_UNTIL = "lap_message_until";

    private ZikirmatikWidgetData() {}

    static final class Counter {
        int target;
        int count;
        int laps;
        int total;
    }

    static final class State {
        int preset;
        String customText = "";
        // Zikir başına kayıt; hiç sayılmamış zikirde null.
        final Counter[] counters = new Counter[KEYS.length];

        // Seçili zikrin sayacı; kaydı yoksa zikrin varsayılan hedefiyle oluşturulur (sitedeki applyCounter).
        Counter counter() {
            if (counters[preset] == null) {
                Counter counter = new Counter();
                counter.target = DEFAULT_TARGETS[preset];
                counters[preset] = counter;
            }
            return counters[preset];
        }

        String label() {
            return LABELS[preset];
        }

        // Sayacın üstündeki yazı: hazır zikirde Arapçası, serbest zikirde kullanıcının yazısı ya da Besmele.
        String text() {
            if (preset != 0) return ARABIC[preset];
            return customText.isEmpty() ? DEFAULT_CUSTOM_TEXT : customText;
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized State load(Context context) {
        State state = new State();
        String raw = prefs(context).getString(KEY_STATE, null);
        if (raw != null) parseInto(state, raw);
        return state;
    }

    private static void store(Context context, State state) {
        prefs(context).edit().putString(KEY_STATE, serialize(state)).apply();
    }

    static synchronized String rawState(Context context) {
        return prefs(context).getString(KEY_STATE, null);
    }

    // Sitenin gönderdiği kayıt (JSON metni) denetlenip sitedeki kurallarla düzeltilerek saklanır.
    // Geçersizse false; vibration null ise titreşim ayarı değişmez.
    static synchronized boolean saveRaw(Context context, String raw, Boolean vibration) {
        if (raw == null || raw.length() > MAX_RAW_LENGTH) return false;
        State state = new State();
        if (!parseInto(state, raw)) return false;
        SharedPreferences.Editor editor = prefs(context).edit()
            .putString(KEY_STATE, serialize(state))
            .putBoolean(KEY_FROM_APP, true);
        if (vibration != null) editor.putBoolean(KEY_VIBRATION, vibration);
        editor.apply();
        return true;
    }

    static synchronized void setVibration(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_VIBRATION, enabled).apply();
    }

    static synchronized boolean fromApp(Context context) {
        return prefs(context).getBoolean(KEY_FROM_APP, false);
    }

    static synchronized boolean vibration(Context context) {
        return prefs(context).getBoolean(KEY_VIBRATION, true);
    }

    // Seçili zikri bir artırır. Hedefe ulaşıldıysa sayaç sıfırlanır, tur artar ve tamamlanan turun numarası
    // döner; ulaşılmadıysa 0.
    static synchronized int increment(Context context) {
        State state = load(context);
        Counter counter = state.counter();
        counter.count += 1;
        counter.total += 1;
        int lap = 0;
        if (counter.target > 0 && counter.count >= counter.target) {
            counter.count = 0;
            counter.laps += 1;
            lap = counter.laps;
        }
        store(context, state);
        return lap;
    }

    // Yalnız seçili zikrin o anki turunu sıfırlar; tur ve toplam korunur (sitedeki reset).
    static synchronized boolean resetCount(Context context) {
        State state = load(context);
        Counter counter = state.counter();
        if (counter.count == 0) return false;
        counter.count = 0;
        store(context, state);
        return true;
    }

    // Araçtaki oklar: zikirler arasında döner (sitedeki zikir seçimiyle aynı kayıt).
    static synchronized void shiftPreset(Context context, int delta) {
        State state = load(context);
        state.preset = ((state.preset + delta) % KEYS.length + KEYS.length) % KEYS.length;
        state.counter();
        store(context, state);
    }

    static synchronized long resetConfirmUntil(Context context) {
        return prefs(context).getLong(KEY_RESET_UNTIL, 0);
    }

    static synchronized void setResetConfirmUntil(Context context, long until) {
        prefs(context).edit().putLong(KEY_RESET_UNTIL, until).apply();
    }

    static synchronized long lapMessageUntil(Context context) {
        return prefs(context).getLong(KEY_LAP_UNTIL, 0);
    }

    static synchronized void setLapMessageUntil(Context context, long until) {
        prefs(context).edit().putLong(KEY_LAP_UNTIL, until).apply();
    }

    // Sitedeki loadState ile aynı kurallar: bilinmeyen zikir → Serbest; listede olmayan hedef → zikrin varsayılanı;
    // hedefe ulaşmış sayaç → 0; sayı olmayan ya da eksi değerler → 0. Eski tek sayaçlı kayıt seçili zikre aktarılır.
    private static boolean parseInto(State state, String raw) {
        try {
            Object parsed = new JSONTokener(raw).nextValue();
            if (!(parsed instanceof JSONObject)) return false;
            JSONObject json = (JSONObject) parsed;
            int preset = indexOf(json.opt("preset"));
            state.preset = preset < 0 ? 0 : preset;
            state.customText = normalizeText(json.opt("customText"));
            JSONObject counters = json.optJSONObject("counters");
            if (counters != null) {
                for (int i = 0; i < KEYS.length; i++) {
                    JSONObject counter = counters.optJSONObject(KEYS[i]);
                    if (counter != null) state.counters[i] = normalizeCounter(counter, i);
                }
            } else {
                state.counters[state.preset] = normalizeCounter(json, state.preset);
            }
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    private static Counter normalizeCounter(JSONObject raw, int preset) {
        Counter counter = new Counter();
        int target = isWholeNumber(raw.opt("target")) ? ((Number) raw.opt("target")).intValue() : -1;
        counter.target = isTarget(target) ? target : DEFAULT_TARGETS[preset];
        counter.count = toCount(raw.opt("count"));
        if (counter.target > 0 && counter.count >= counter.target) counter.count = 0;
        counter.laps = toCount(raw.opt("laps"));
        counter.total = toCount(raw.opt("total"));
        return counter;
    }

    private static String serialize(State state) {
        try {
            JSONObject counters = new JSONObject();
            for (int i = 0; i < KEYS.length; i++) {
                Counter counter = state.counters[i];
                if (counter == null) continue;
                counters.put(KEYS[i], new JSONObject()
                    .put("target", counter.target)
                    .put("count", counter.count)
                    .put("laps", counter.laps)
                    .put("total", counter.total));
            }
            return new JSONObject()
                .put("preset", KEYS[state.preset])
                .put("counters", counters)
                .put("customText", state.customText)
                .toString();
        } catch (Exception error) {
            return "{}";
        }
    }

    private static int indexOf(Object key) {
        if (!(key instanceof String)) return -1;
        for (int i = 0; i < KEYS.length; i++) {
            if (KEYS[i].equals(key)) return i;
        }
        return -1;
    }

    private static boolean isTarget(int value) {
        for (int target : TARGETS) {
            if (target == value) return true;
        }
        return false;
    }

    private static boolean isWholeNumber(Object value) {
        if (!(value instanceof Number)) return false;
        double number = ((Number) value).doubleValue();
        return number >= 0 && number <= Integer.MAX_VALUE && number == Math.floor(number);
    }

    private static int toCount(Object value) {
        return isWholeNumber(value) ? ((Number) value).intValue() : 0;
    }

    private static String normalizeText(Object value) {
        if (!(value instanceof String)) return "";
        String text = ((String) value).replaceAll("\\s+", " ").trim();
        return text.length() > CUSTOM_TEXT_MAX ? text.substring(0, CUSTOM_TEXT_MAX) : text;
    }
}
