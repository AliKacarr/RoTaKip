package net.rotakip.app;

import android.app.Activity;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// MainActivity.keepWebViewInsideSystemBars sistem çubuklarına yer ayırır.
// Kitap okurken üst çubuk ve sayfa farklı tonlarda olabilir.
@CapacitorPlugin(name = "SystemBarsTheme")
public class SystemBarsThemePlugin extends Plugin {
    private static final int LIGHT_BACKGROUND = Color.parseColor("#F4F4F9");
    private StatusStripBackground background;

    // Pencere zemini bir kez kurulur ve rengi yerinde güncellenir. Her geçişte yeni bir Drawable atamak
    // kök görünümü baştan çizdirip kaydırma sırasında alt bilgi ve kısayolların titremesine yol açıyordu.
    // Üst şerit (statusColor) yalnız görünürken, yani üst dolgu varken yeniden çizilir.
    private static final class StatusStripBackground extends ColorDrawable {
        private final View decor;
        private int status;

        StatusStripBackground(View decor, int color, int status) {
            super(color);
            this.decor = decor;
            this.status = status;
        }

        void update(int color, int status) {
            boolean stripChanged = this.status != status;
            this.status = status;
            if (getColor() != color) setColor(color);
            else if (stripChanged && decor.getPaddingTop() > 0) invalidateSelf();
        }

        @Override
        public void draw(Canvas canvas) {
            super.draw(canvas);
            if (status == getColor()) return;
            int save = canvas.save();
            canvas.clipRect(0, 0, decor.getWidth(), decor.getPaddingTop());
            canvas.drawColor(status);
            canvas.restoreToCount(save);
        }
    }

    @PluginMethod
    public void setTheme(PluginCall call) {
        final boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        final int color = parseColor(call.getString("color"), dark ? Color.parseColor("#3F3F3F") : LIGHT_BACKGROUND);
        final int status = parseColor(call.getString("statusColor"), color);
        final int percent = call.getInt("brightness", 0);
        final boolean bookReader = Boolean.TRUE.equals(call.getBoolean("bookReader", false));
        final Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            Window window = activity.getWindow();
            View decor = window.getDecorView();
            if (background == null || background.decor != decor) {
                background = new StatusStripBackground(decor, color, status);
                // Android zemin değişince kök görünümün dolgusunu sıfırlar (DecorView.drawableChanged). Sistem çubuğu
                // payı aynı anda geri verilmezse açılışta sayfa kısa süre durum çubuğunun altına kayıp geri iner.
                int left = decor.getPaddingLeft();
                int top = decor.getPaddingTop();
                int right = decor.getPaddingRight();
                int bottom = decor.getPaddingBottom();
                window.setBackgroundDrawable(background);
                decor.setPadding(left, top, right, bottom);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    window.setNavigationBarContrastEnforced(false);
                }
            } else {
                background.update(color, status);
            }
            // Yalnız bu etkinliğin parlaklığı değişir. Otomatik mod ve okuyucudan çıkış sistem ayarını kullanır.
            WindowManager.LayoutParams params = window.getAttributes();
            float brightness = percent > 0 ? Math.min(100, Math.max(5, percent)) / 100f
                : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
            if (params.screenBrightness != brightness) {
                params.screenBrightness = brightness;
                window.setAttributes(params);
            }
            WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(window, decor);
            if (activity instanceof MainActivity) {
                ((MainActivity) activity).setBookReader(bookReader, controller);
            }
            // "Light" çubuk = koyu simgeler (açık zemin için); koyu temada açık simgeler kullanılır.
            controller.setAppearanceLightStatusBars(!dark);
            controller.setAppearanceLightNavigationBars(!dark);
            JSObject result = new JSObject();
            result.put("brightnessSupported", true);
            call.resolve(result);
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
