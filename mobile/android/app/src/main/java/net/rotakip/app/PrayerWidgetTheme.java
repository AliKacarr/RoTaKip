package net.rotakip.app;

import android.content.Context;
import android.content.SharedPreferences;

// Aracın hazır temaları ve araç başına (appWidgetId) seçilen tema + arka plan opaklığı.
final class PrayerWidgetTheme {

    static final String[] KEYS = { "koyu", "acik", "yesil", "seffaf" };
    static final String[] LABELS = { "Koyu", "Açık", "Yeşil", "Şeffaf" };
    private static final int[] DEFAULT_OPACITY = { 80, 92, 92, 0 };

    private static final String PREFS = "rotakip_prayer_widget_themes";

    final String key;
    final int background;  // opak renk; opaklık ayrıca uygulanır
    final int text;
    final int muted;
    final int accent;
    final int opacity;     // 0–100

    private PrayerWidgetTheme(String key, int background, int text, int muted, int accent, int opacity) {
        this.key = key;
        this.background = background;
        this.text = text;
        this.muted = muted;
        this.accent = accent;
        this.opacity = opacity;
    }

    static int indexOf(String key) {
        for (int i = 0; i < KEYS.length; i++) {
            if (KEYS[i].equals(key)) return i;
        }
        return 0;
    }

    static int defaultOpacity(String key) {
        return DEFAULT_OPACITY[indexOf(key)];
    }

    static boolean hasOpacity(String key) {
        return !"seffaf".equals(key);
    }

    static PrayerWidgetTheme of(String key, int opacity) {
        int clamped = Math.max(0, Math.min(100, opacity));
        switch (key) {
            case "acik":
                // Tesbihat sayfasının mavisi (--tb-primary).
                return new PrayerWidgetTheme(key, 0xFFFFFFFF, 0xFF1F2937, 0xFF6B7280, 0xFF2B67C4, clamped);
            case "yesil":
                // Uygulama simgesinin yeşili.
                return new PrayerWidgetTheme(key, 0xFF16805A, 0xFFFFFFFF, 0xCCFFFFFF, 0xFFFFD166, clamped);
            case "seffaf":
                return new PrayerWidgetTheme(key, 0xFF000000, 0xFFFFFFFF, 0xDDFFFFFF, 0xFFFFB547, 0);
            case "koyu":
            default:
                return new PrayerWidgetTheme("koyu", 0xFF14181D, 0xFFFFFFFF, 0xB3FFFFFF, 0xFFFFA63D, clamped);
        }
    }

    static PrayerWidgetTheme load(Context context, int appWidgetId) {
        SharedPreferences store = prefs(context);
        String key = store.getString("theme_" + appWidgetId, "koyu");
        int opacity = store.getInt("opacity_" + appWidgetId, defaultOpacity(key));
        return of(key, opacity);
    }

    static void save(Context context, int appWidgetId, String key, int opacity) {
        prefs(context).edit()
            .putString("theme_" + appWidgetId, key)
            .putInt("opacity_" + appWidgetId, opacity)
            .apply();
    }

    static void delete(Context context, int appWidgetId) {
        prefs(context).edit()
            .remove("theme_" + appWidgetId)
            .remove("opacity_" + appWidgetId)
            .apply();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
