package net.rotakip.app;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsAnimationCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import java.util.List;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private static final int BARS = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
    private static final int IME = WindowInsetsCompat.Type.ime();

    private View decorView;
    private Insets bars = Insets.NONE;
    // WebView'in altında şu an bırakılan klavye yüksekliği (piksel). Klavye animasyonu sürerken bu
    // değer bilinçli olarak animasyon sonundaki değerden farklı tutulur (bkz. keepWebViewInsideSystemBars).
    private int appliedImeBottom = 0;
    private boolean imeAnimating = false;
    private Boolean lastImeVisible = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Uygulamaya özel eklentiler super.onCreate'ten önce kaydedilmelidir.
        registerPlugin(LocationSettingsPlugin.class);
        // Önce BridgeActivity açılış temasından uygulama temasına geçer; kenardan kenara çizim ondan
        // sonra açılmalıdır. Daha önce açılırsa pencere açılış temasıyla (başlık çubuğu + gerilmiş
        // açılış görseli) kurulur.
        super.onCreate(savedInstanceState);
        // window.alert/confirm düğmeleri Türkçe ("Tamam"/"Vazgeç") olsun.
        getBridge().getWebView().setWebChromeClient(new TurkishDialogsChromeClient(getBridge()));
        EdgeToEdge.enable(this);
        keepWebViewInsideSystemBars();
    }

    // Site tarayıcıda hiçbir zaman durum çubuğunun altına çizilmediği için üst kısmında o boşluğu bırakmaz.
    // Sayfa, tarayıcıdaki gibi durum çubuğu ile alt sistem çubuğu (açıksa klavye) arasına yerleştirilir;
    // bantlar pencere zemin rengiyle (styles.xml, #f4f4f9) boyanır. WebView'e kenar boşluğu verilmediği
    // için sitede env(safe-area-inset-*) 0 olur. Capacitor'ın kendi hesabı kapalıdır
    // (capacitor.config.json → SystemBars.insetsHandling: "disable").
    //
    // Klavye: WebView'i her karede yeniden boyutlandırmak sayfayı kastırır. Bu yüzden boyut tek seferde
    // değişir ve hareketi sayfa (native-app.js) GPU'da transform ile yapar:
    //  - Açılırken WebView animasyon boyunca tam boyda kalır (klavye altını örter), sayfaya klavyenin
    //    yüksekliği ve süresi bildirilir; panel klavyeyle birlikte yukarı kayar. Animasyon bitince WebView
    //    klavyenin üstüne kadar kısalır.
    //  - Kapanırken önce sayfaya haber verilir (panelin yeri ölçülür), sonra WebView hemen tam boya döner;
    //    açılan alan hâlâ klavyenin altındadır ve panel klavyeyle birlikte aşağı kayar.
    private void keepWebViewInsideSystemBars() {
        decorView = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decorView, (view, insets) -> {
            bars = insets.getInsets(BARS);
            if (!imeAnimating) {
                appliedImeBottom = insets.getInsets(IME).bottom;
                notifyKeyboard(insets.isVisible(IME), 0, 0, null);
            }
            applyPadding();
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.setWindowInsetsAnimationCallback(decorView,
            new WindowInsetsAnimationCompat.Callback(WindowInsetsAnimationCompat.Callback.DISPATCH_MODE_STOP) {
                @Override
                public void onPrepare(@NonNull WindowInsetsAnimationCompat animation) {
                    if (isImeAnimation(animation)) imeAnimating = true;
                }

                @NonNull
                @Override
                public WindowInsetsAnimationCompat.BoundsCompat onStart(@NonNull WindowInsetsAnimationCompat animation,
                                                                       @NonNull WindowInsetsAnimationCompat.BoundsCompat bounds) {
                    if (!isImeAnimation(animation)) return bounds;
                    WindowInsetsCompat endInsets = ViewCompat.getRootWindowInsets(decorView);
                    if (endInsets == null) return bounds;
                    boolean visible = endInsets.isVisible(IME);
                    int endImeBottom = endInsets.getInsets(IME).bottom;
                    long duration = animation.getDurationMillis();
                    if (visible) {
                        int shrink = Math.max(bars.bottom, endImeBottom) - Math.max(bars.bottom, appliedImeBottom);
                        notifyKeyboard(true, shrink, duration, null);
                    } else {
                        notifyKeyboard(false, 0, duration, () -> {
                            appliedImeBottom = endImeBottom;
                            applyPadding();
                        });
                    }
                    return bounds;
                }

                @NonNull
                @Override
                public WindowInsetsCompat onProgress(@NonNull WindowInsetsCompat insets,
                                                     @NonNull List<WindowInsetsAnimationCompat> runningAnimations) {
                    return insets;
                }

                @Override
                public void onEnd(@NonNull WindowInsetsAnimationCompat animation) {
                    if (!isImeAnimation(animation)) return;
                    imeAnimating = false;
                    // Son durum (klavyenin tam yüksekliği ya da 0) kesin olarak uygulanır.
                    ViewCompat.requestApplyInsets(decorView);
                }
            });
        ViewCompat.requestApplyInsets(decorView);
    }

    private static boolean isImeAnimation(WindowInsetsAnimationCompat animation) {
        return (animation.getTypeMask() & IME) != 0;
    }

    private void applyPadding() {
        int bottom = Math.max(bars.bottom, appliedImeBottom);
        if (decorView.getPaddingLeft() != bars.left || decorView.getPaddingTop() != bars.top
            || decorView.getPaddingRight() != bars.right || decorView.getPaddingBottom() != bottom) {
            decorView.setPadding(bars.left, bars.top, bars.right, bottom);
        }
    }

    // Sayfaya `rotakip:keyboard` olayı gönderilir: { open, height (CSS px, WebView'in kısalacağı miktar),
    // duration (ms) }. `then` verilirse sayfa olayı işledikten sonra çalışır.
    private void notifyKeyboard(boolean open, int shrinkPx, long durationMs, Runnable then) {
        boolean changed = lastImeVisible == null || lastImeVisible != open;
        lastImeVisible = open;
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView == null || (!changed && then == null && durationMs == 0)) {
            if (then != null) then.run();
            return;
        }
        float density = getResources().getDisplayMetrics().density;
        String script = String.format(Locale.ROOT,
            "window.dispatchEvent(new CustomEvent('rotakip:keyboard',{detail:{open:%b,height:%.1f,duration:%d}}));",
            open, Math.max(0, shrinkPx) / density, durationMs);
        if (then == null) {
            webView.evaluateJavascript(script, null);
            return;
        }
        // Sayfa yanıt vermezse (yükleniyor vb.) WebView yine de en geç 120 ms sonra tam boya döner.
        final boolean[] done = { false };
        Runnable runOnce = () -> {
            if (done[0]) return;
            done[0] = true;
            then.run();
        };
        webView.evaluateJavascript(script, value -> runOnce.run());
        webView.postDelayed(runOnce, 120);
    }
}
