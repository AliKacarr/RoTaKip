package net.rotakip.app;

import android.content.Intent;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Bundle;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuInflater;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Uygulamaya özel eklentiler super.onCreate'ten önce kaydedilmelidir.
        registerPlugin(LocationSettingsPlugin.class);
        registerPlugin(FullscreenModePlugin.class);
        registerPlugin(SystemBarsThemePlugin.class);
        registerPlugin(BookReaderGesturesPlugin.class);
        registerPlugin(PrayerWidgetPlugin.class);
        // Önce BridgeActivity açılış temasından uygulama temasına geçer; kenardan kenara çizim ondan
        // sonra açılmalıdır. Daha önce açılırsa pencere açılış temasıyla (başlık çubuğu + gerilmiş
        // açılış görseli) kurulur.
        super.onCreate(savedInstanceState);
        // window.alert/confirm düğmeleri Türkçe ("Tamam"/"Vazgeç") olsun.
        getBridge().getWebView().setWebChromeClient(new TurkishDialogsChromeClient(getBridge()));
        EdgeToEdge.enable(this);
        keepWebViewInsideSystemBars();
        // Uygulama bir rotakip.net linkiyle açıldıysa (App Links, AndroidManifest) /tesbihat yerine o adres
        // yüklenir. Capacitor açılış adresini (server.url) super.onCreate içinde yüklemeye başlar; bu çağrı
        // onu hemen değiştirir, böylece Tesbihat boşuna açılıp kapanmaz. Yeniden kurulan aktivitede
        // (savedInstanceState) link tekrar açılmaz.
        if (savedInstanceState == null && getBridge().isMinimumWebViewInstalled()) {
            String deepLink = appLinkUrl(getIntent());
            if (deepLink != null) getBridge().getWebView().loadUrl(deepLink);
        }
        // Eski 1x1 Tesbihat aracı hiç eklenmemişse araç listesinden kaldırılır (yerine gerçek kısayol var).
        TesbihatShortcut.retireLegacyWidget(this);
    }

    private static final String SITE_HOST = "rotakip.net";

    // Gelen VIEW isteğinden yalnızca https://rotakip.net adresini kabul eder (etkinlik dışa açık olduğu için
    // başka uygulamalar her türlü veri gönderebilir) ve kullanıcı adı/port gibi parçaları atarak yeniden kurar.
    static String appLinkUrl(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return null;
        Uri uri = intent.getData();
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme()) || !SITE_HOST.equalsIgnoreCase(uri.getHost())) {
            return null;
        }
        String path = uri.getEncodedPath();
        if (path == null || !path.startsWith("/")) path = "/";
        StringBuilder url = new StringBuilder("https://").append(SITE_HOST).append(path);
        if (uri.getEncodedQuery() != null) url.append('?').append(uri.getEncodedQuery());
        if (uri.getEncodedFragment() != null) url.append('#').append(uri.getEncodedFragment());
        return url.toString();
    }

    // Namaz vakti aracına dokunulunca (PrayerWidgetRenderer.ACTION_OPEN_TESBIHAT) açık uygulama Tesbihat'a geçer.
    // Soğuk açılışta gerek yok: uygulama zaten /tesbihat ile açılır (capacitor.config.json → server.url).
    // Uygulama açıkken bir rotakip.net linkine (App Links) basılırsa o adrese geçilir: shell sayfasındaysa
    // window.navigateRoTaKip ile sayfa yenilenmeden (shell'in bilmediği /katil/… gibi adreslerde router
    // kendisi tam yükleme yapar), değilse (ör. çevrimdışı sayfası) adres doğrudan yüklenir. Arka planda kapatılmış
    // uygulama geri gelirken sayfa henüz boştur ve Capacitor açılış adresini yüklemektedir: sayfanın içinden
    // (location.href) yapılan geçiş ona yenilir, loadUrl onun yerine geçer.
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (getBridge() == null) return;
        String deepLink = appLinkUrl(intent);
        if (deepLink != null) {
            String target = JSONObject.quote(deepLink);
            getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(
                "(function(u){try{var t=new URL(u);"
                    + "if(location.origin===t.origin&&typeof window.navigateRoTaKip==='function'){"
                    + "window.navigateRoTaKip(t.pathname+t.search+t.hash);return true;}}catch(e){}"
                    + "return false;})(" + target + ");",
                handled -> {
                    if (!"true".equals(handled)) getBridge().getWebView().loadUrl(deepLink);
                }));
            return;
        }
        if (intent == null || !PrayerWidgetRenderer.ACTION_OPEN_TESBIHAT.equals(intent.getAction())) return;
        getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(
            "(function(){if(location.pathname+location.search==='/tesbihat')return;"
                + "if(typeof window.navigateRoTaKip==='function')window.navigateRoTaKip('/tesbihat');"
                + "else location.href='/tesbihat';})();",
            null));
    }

    private boolean hideSelectionMenu;

    void setSelectionMenuHidden(boolean hidden) {
        hideSelectionMenu = hidden;
    }

    // Kitap okuyucuda metin seçimi sitenin kendi araç çubuğuyla yönetilir. WebView'in yüzen
    // Kopyala/Paylaş paneli için gerçek bir ActionMode açılmaz, yerine boş bir kabuk verilir:
    // null dönmek WebView'in seçimi hemen silmesine yol açar, boş kabukta ise seçim ve tutamaçlar kalır.
    @Override
    public ActionMode onWindowStartingActionMode(ActionMode.Callback callback, int type) {
        if (hideSelectionMenu && type == ActionMode.TYPE_FLOATING) return new HiddenActionMode(callback);
        return super.onWindowStartingActionMode(callback, type);
    }

    private static final class HiddenActionMode extends ActionMode {
        private final ActionMode.Callback callback;
        private CharSequence title;
        private CharSequence subtitle;
        private View customView;
        private boolean finished;

        HiddenActionMode(ActionMode.Callback callback) {
            this.callback = callback;
        }

        @Override public int getType() { return TYPE_FLOATING; }
        @Override public void setTitle(CharSequence value) { title = value; }
        @Override public void setTitle(int resId) { }
        @Override public void setSubtitle(CharSequence value) { subtitle = value; }
        @Override public void setSubtitle(int resId) { }
        @Override public void setCustomView(View view) { customView = view; }
        @Override public void invalidate() { }
        @Override public Menu getMenu() { return null; }
        @Override public CharSequence getTitle() { return title; }
        @Override public CharSequence getSubtitle() { return subtitle; }
        @Override public View getCustomView() { return customView; }
        @Override public MenuInflater getMenuInflater() { return null; }

        @Override
        public void finish() {
            if (finished) return;
            finished = true;
            callback.onDestroyActionMode(this);
        }
    }

    private boolean bookReader;
    private int readerCutoutCss = -1;

    void setBookReader(boolean enabled, WindowInsetsControllerCompat controller) {
        if (bookReader == enabled) return;
        bookReader = enabled;
        readerCutoutCss = -1;
        if (enabled) controller.hide(WindowInsetsCompat.Type.statusBars());
        else controller.show(WindowInsetsCompat.Type.statusBars());
        ViewCompat.requestApplyInsets(getWindow().getDecorView());
    }

    // Ortadaki çentiğin iki yanında menü düğmeleri kalır. Çentik bir düğmeye
    // denk geliyorsa tüm menüyü güvenli alanda tut.
    private int readerTop(View view, WindowInsetsCompat insets, int top) {
        float density = getResources().getDisplayMetrics().density;
        int cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout()).top;
        boolean fits = cutout > 0 && insets.getDisplayCutout() != null;
        if (fits) {
            for (Rect rect : insets.getDisplayCutout().getBoundingRects()) {
                if (rect.top < cutout && (rect.left < 60 * density || rect.right > view.getWidth() - 110 * density)) {
                    fits = false;
                    break;
                }
            }
        }
        int css = fits ? (int) Math.ceil(cutout / density) : 0;
        if (css != readerCutoutCss) {
            readerCutoutCss = css;
            getBridge().getWebView().evaluateJavascript(
                "document.documentElement.style.setProperty('--reader-cutout', '" + css + "px')", null);
        }
        return fits ? 0 : top;
    }

    // Kitap dışında üstte durum çubuğuna yer bırakılır.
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
            int top = bookReader ? readerTop(view, insets, bars.top) : bars.top;
            view.setPadding(bars.left, top, bars.right, bars.bottom);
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
