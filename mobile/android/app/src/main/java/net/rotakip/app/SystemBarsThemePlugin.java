package net.rotakip.app;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.view.Window;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Durum çubuğu ve alt sistem çubuğu (geri / ana ekran / geçmiş) bantları pencere zemin rengiyle boyanır
// (styles.xml, #f4f4f9; MainActivity.keepWebViewInsideSystemBars). Shorts siyah bir sayfa olduğundan
// site bu bantları o sayfadayken koyu gri (#3f3f3f, açık simgeler) yapar, ayrılınca açık haline döndürür.
@CapacitorPlugin(name = "SystemBarsTheme")
public class SystemBarsThemePlugin extends Plugin {
    private static final int LIGHT_BACKGROUND = Color.parseColor("#F4F4F9");

    @PluginMethod
    public void setTheme(PluginCall call) {
        final boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        final int color = parseColor(call.getString("color"), dark ? Color.parseColor("#3F3F3F") : LIGHT_BACKGROUND);
        final Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            Window window = activity.getWindow();
            window.setBackgroundDrawable(new ColorDrawable(color));
            WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(window, window.getDecorView());
            // "Light" çubuk = koyu simgeler (açık zemin için); koyu temada açık simgeler kullanılır.
            controller.setAppearanceLightStatusBars(!dark);
            controller.setAppearanceLightNavigationBars(!dark);
            call.resolve();
        });
    }

    private static int parseColor(String value, int fallback) {
        if (value == null) return fallback;
        try {
            return Color.parseColor(value);
        } catch (IllegalArgumentException error) {
            return fallback;
        }
    }
}
