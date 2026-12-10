package net.rotakip.app;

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
    // Sayfa, tarayıcıdaki gibi durum çubuğu ile alt sistem çubuğu arasına yerleştirilir; bantlar pencere
    // zemin rengiyle (styles.xml, #f4f4f9) boyanır. WebView'e kenar boşluğu verilmediği için sitede
    // env(safe-area-inset-*) 0 olur. Capacitor'ın kendi hesabı kapalıdır
    // (capacitor.config.json → SystemBars.insetsHandling: "disable").
    //
    // Klavye sayfanın üstüne açılır: WebView klavyeye göre küçültülmez, pencere de kaydırılmaz
    // (AndroidManifest → windowSoftInputMode="adjustNothing"). Klavyenin örttüğü öğeler altında kalır;
    // sayfa yeniden dizilmediği için klavye açılıp kapanırken takılma olmaz.
    private void keepWebViewInsideSystemBars() {
        View decorView = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decorView, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(decorView);
    }
}
