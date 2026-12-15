package net.rotakip.app;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Uygulamaya özel eklentiler super.onCreate'ten önce kaydedilmelidir.
        registerPlugin(LocationSettingsPlugin.class);
        registerPlugin(FullscreenModePlugin.class);
        registerPlugin(PrayerWidgetPlugin.class);
        // Önce BridgeActivity açılış temasından uygulama temasına geçer; kenardan kenara çizim ondan
        // sonra açılmalıdır. Daha önce açılırsa pencere açılış temasıyla (başlık çubuğu + gerilmiş
        // açılış görseli) kurulur.
        super.onCreate(savedInstanceState);
        // window.alert/confirm düğmeleri Türkçe ("Tamam"/"Vazgeç") olsun.
        getBridge().getWebView().setWebChromeClient(new TurkishDialogsChromeClient(getBridge()));
        EdgeToEdge.enable(this);
        keepWebViewInsideSystemBars();
    }

    // Namaz vakti aracına dokunulunca (PrayerWidgetRenderer.ACTION_OPEN_TESBIHAT) açık uygulama Tesbihat'a geçer.
    // Soğuk açılışta gerek yok: uygulama zaten /tesbihat ile açılır (capacitor.config.json → server.url).
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent == null || !PrayerWidgetRenderer.ACTION_OPEN_TESBIHAT.equals(intent.getAction())) return;
        if (getBridge() == null) return;
        getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(
            "(function(){if(location.pathname+location.search==='/tesbihat')return;"
                + "if(typeof window.navigateRoTaKip==='function')window.navigateRoTaKip('/tesbihat');"
                + "else location.href='/tesbihat';})();",
            null));
    }

    // Site tarayıcıda hiçbir zaman durum çubuğunun altına çizilmediği için üst kısmında o boşluğu bırakmaz.
    // Sayfa, tarayıcıdaki gibi durum çubuğu ile alt sistem çubuğu arasına yerleştirilir; bantlar pencere
    // zemin rengiyle (styles.xml, #f4f4f9) boyanır. WebView'e kenar boşluğu verilmediği için sitede
    // env(safe-area-inset-*) 0 olur. Capacitor'ın kendi hesabı kapalıdır
    // (capacitor.config.json → SystemBars.insetsHandling: "disable").
    //
    // Klavye sayfanın üstüne açılır: WebView klavyeye göre küçültülmez, pencere de kaydırılmaz
    // (AndroidManifest → windowSoftInputMode="adjustNothing"); sayfa yeniden dizilmediği için klavye
    // açılıp kapanırken takılma olmaz. Klavyenin WebView'i örten yüksekliği yalnızca değiştiğinde (açılış
    // ve kapanışta bir kez, kare kare değil) siteye bildirilir: native-app.js `RoTaKipKeyboard.setInset`
    // bunu `--keyboard-inset` yapar ve alta yaslı paneller yazı alanlarını klavyenin üstüne taşır.
    // Klavye yüksekliği Android 11+ (API 30) ile gelir; daha eskilerde 0 kalır.
    private int keyboardInsetCss = 0;

    private void keepWebViewInsideSystemBars() {
        View decorView = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decorView, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            int ime = insets.isVisible(WindowInsetsCompat.Type.ime())
                ? insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
                : 0;
            reportKeyboardInset(Math.max(0, ime - bars.bottom));
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(decorView);
    }

    private void reportKeyboardInset(int insetPx) {
        float density = getResources().getDisplayMetrics().density;
        int css = Math.round(insetPx / (density > 0 ? density : 1f));
        if (css == keyboardInsetCss || getBridge() == null) return;
        keyboardInsetCss = css;
        getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(
            "(function(v){window.__rotakipKeyboardInset=v;"
                + "if(window.RoTaKipKeyboard)window.RoTaKipKeyboard.setInset(v);})(" + css + ");",
            null));
    }
}
