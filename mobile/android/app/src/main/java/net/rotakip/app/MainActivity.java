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

public class MainActivity extends BridgeActivity {
    private static final int BARS = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
    private static final int IME = WindowInsetsCompat.Type.ime();

    // Klavye animasyonu sürerken WebView'in alt boşluğu kare kare güncellenir; bu sırada gelen
    // (animasyon sonu) inset'leri alt boşluğu bir anda değiştirmesin.
    private boolean imeAnimating = false;
    private int animatedImeBottom = 0;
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
    // Klavye açılıp kapanırken alt boşluk tek seferde değil, klavyenin kayma animasyonuyla birlikte
    // kare kare değişir; sayfadaki öğeler klavyeyle beraber yumuşakça yukarı/aşağı kayar.
    private void keepWebViewInsideSystemBars() {
        View decorView = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decorView, (view, insets) -> {
            Insets bars = insets.getInsets(BARS);
            int imeBottom = imeAnimating ? animatedImeBottom : insets.getInsets(IME).bottom;
            if (!imeAnimating) animatedImeBottom = imeBottom;
            view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, imeBottom));
            // Animasyon başlarken bu dinleyici animasyon sonundaki inset'lerle çağrılır; sayfaya
            // klavyenin açılacağı/kapanacağı hemen bildirilir (alt menü baştan gizlenir/gösterilir).
            notifyKeyboardVisibility(insets.isVisible(IME));
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.setWindowInsetsAnimationCallback(decorView,
            new WindowInsetsAnimationCompat.Callback(WindowInsetsAnimationCompat.Callback.DISPATCH_MODE_STOP) {
                @Override
                public void onPrepare(@NonNull WindowInsetsAnimationCompat animation) {
                    if ((animation.getTypeMask() & IME) != 0) imeAnimating = true;
                }

                @NonNull
                @Override
                public WindowInsetsCompat onProgress(@NonNull WindowInsetsCompat insets,
                                                     @NonNull List<WindowInsetsAnimationCompat> runningAnimations) {
                    if (!imeAnimating) return insets;
                    Insets bars = insets.getInsets(BARS);
                    animatedImeBottom = insets.getInsets(IME).bottom;
                    int bottom = Math.max(bars.bottom, animatedImeBottom);
                    if (decorView.getPaddingBottom() != bottom || decorView.getPaddingTop() != bars.top) {
                        decorView.setPadding(bars.left, bars.top, bars.right, bottom);
                    }
                    return insets;
                }

                @Override
                public void onEnd(@NonNull WindowInsetsAnimationCompat animation) {
                    if ((animation.getTypeMask() & IME) == 0) return;
                    imeAnimating = false;
                    // Son durum (klavyenin tam yüksekliği ya da 0) kesin olarak uygulanır.
                    ViewCompat.requestApplyInsets(decorView);
                }
            });
        ViewCompat.requestApplyInsets(decorView);
    }

    private void notifyKeyboardVisibility(boolean visible) {
        if (lastImeVisible != null && lastImeVisible == visible) return;
        lastImeVisible = visible;
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView == null) return;
        webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('rotakip:keyboard',{detail:{open:" + visible + "}}));",
            null
        );
    }
}
