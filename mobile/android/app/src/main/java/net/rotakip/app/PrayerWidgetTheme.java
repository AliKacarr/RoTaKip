package net.rotakip.app;

import android.content.Context;
import android.content.SharedPreferences;

// Aracın hazır temaları ve araç başına (appWidgetId) seçilen tema + arka plan opaklığı.
final class PrayerWidgetTheme {

    static final String[] KEYS = { "koyu", "acik", "yesil", "mavi" };
    static final String[] LABELS = { "Koyu", "Açık", "Yeşil", "Mavi" };
    static final int DEFAULT_OPACITY = 100;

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

    // Renkli zemin (Yeşil, Mavi): yeşil "yapıldı" rengi burada seçilmez, yerine beyaz kullanılır.
    boolean colored() {
        return "yesil".equals(key) || "mavi".equals(key);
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
            case "mavi":
                // Tesbihat mavisinin koyusu: beyaz ve sarı yazı rahat okunur.
                return new PrayerWidgetTheme(key, 0xFF1F56AD, 0xFFFFFFFF, 0xCCFFFFFF, 0xFFFFD166, clamped);
            case "koyu":
            default:
                // Zemin tamamen saydamken soluk yazı duvar kâğıdı üstünde okunsun diye belirginleşir.
                return new PrayerWidgetTheme("koyu", 0xFF14181D, 0xFFFFFFFF, clamped == 0 ? 0xDDFFFFFF : 0xB3FFFFFF, 0xFFFFA63D, clamped);
        }
    }

    static PrayerWidgetTheme load(Context context, int appWidgetId) {
        SharedPreferences store = prefs(context);
        String key = store.getString("theme_" + appWidgetId, "koyu");
        // Kaldırılan "Şeffaf" teması (1.5.9 ve öncesi): aynı görünüm Koyu tema + %0 opaklıktır.
        if ("seffaf".equals(key)) return of("koyu", 0);
        int opacity = store.getInt("opacity_" + appWidgetId, DEFAULT_OPACITY);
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
