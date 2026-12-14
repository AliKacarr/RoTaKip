package net.rotakip.app;

import android.Manifest;
import android.app.AlertDialog;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.JsResult;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

// Capacitor'ın window.alert/confirm diyalogları düğme yazılarını sabit İngilizce ("OK"/"Cancel") koyar.
// Dosya seçici, izinler vb. davranışlar BridgeWebChromeClient'ten aynen gelir; yalnızca bu iki diyalog
// Türkçe yazılarla yeniden çizilir. window.prompt değişmez (sitede kullanılmıyor).
public class TurkishDialogsChromeClient extends BridgeWebChromeClient {
    private final Bridge bridge;

    // Konum yalnızca Tesbihat'ta şehri bulmak (namaz vakitleri) için kullanılır; yaklaşık konum yeterlidir,
    // manifestte ACCESS_FINE_LOCATION yoktur (Play konum izinleri beyanı gerekmesin). Capacitor'ın köprüsü
    // her seferinde FINE + COARSE ister ve FINE verilmeyince Android 12 öncesinde konumu reddeder; burada
    // yalnızca COARSE istenir.
    private final ActivityResultLauncher<String> coarseLocationLauncher;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;

    public TurkishDialogsChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
        this.coarseLocationLauncher = bridge.registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                if (pendingGeoCallback != null) {
                    pendingGeoCallback.invoke(pendingGeoOrigin, Boolean.TRUE.equals(granted), false);
                }
                pendingGeoCallback = null;
                pendingGeoOrigin = null;
            }
        );
    }

    @Override
    public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
        if (
            ContextCompat.checkSelfPermission(bridge.getContext(), Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            callback.invoke(origin, true, false);
            return;
        }
        if (pendingGeoCallback != null) {
            // Önceki istek yanıtsız kaldıysa onu reddet; izin sonucu en son isteğe verilir.
            pendingGeoCallback.invoke(pendingGeoOrigin, false, false);
        }
        pendingGeoCallback = callback;
        pendingGeoOrigin = origin;
        coarseLocationLauncher.launch(Manifest.permission.ACCESS_COARSE_LOCATION);
    }

    // Video tam ekranı (YouTube iframe'inin büyütme düğmesi): Capacitor özel görünümü hemen kapattığı için
    // video yalnızca WebView alanını (durum/gezinme çubukları arasını) kaplıyordu. Burada görünüm pencerenin
    // üstüne eklenir, sistem çubukları gizlenir ve ekran yatay çevrilir; kapanınca hepsi geri alınır.
    static volatile boolean keepPortraitFullscreen = false;
    private View customView;
    private CustomViewCallback customViewCallback;
    private int previousOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
    private final OnBackPressedCallback exitFullscreenOnBack = new OnBackPressedCallback(false) {
        @Override
        public void handleOnBackPressed() {
            onHideCustomView();
        }
    };

    @Override
    public void onShowCustomView(View view, CustomViewCallback callback) {
        AppCompatActivity activity = bridge.getActivity();
        if (customView != null || activity.isFinishing()) {
            callback.onCustomViewHidden();
            return;
        }
        customView = view;
        customViewCallback = callback;
        previousOrientation = activity.getRequestedOrientation();

        ((ViewGroup) activity.getWindow().getDecorView()).addView(
            view,
            new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        );
        view.setBackgroundColor(Color.BLACK);
        // Shorts sayfasının kendi tam ekranında (FullscreenModePlugin) yön değiştirilmez.
        if (!keepPortraitFullscreen) {
            activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        }
        setSystemBarsHidden(activity, true);
        exitFullscreenOnBack.setEnabled(true);
        activity.getOnBackPressedDispatcher().addCallback(activity, exitFullscreenOnBack);
    }

    @Override
    public void onHideCustomView() {
        AppCompatActivity activity = bridge.getActivity();
        if (customView == null) {
            return;
        }
        exitFullscreenOnBack.setEnabled(false);
        exitFullscreenOnBack.remove();
        ((ViewGroup) activity.getWindow().getDecorView()).removeView(customView);
        customView = null;
        setSystemBarsHidden(activity, false);
        activity.setRequestedOrientation(previousOrientation);
        if (customViewCallback != null) {
            customViewCallback.onCustomViewHidden();
            customViewCallback = null;
        }
    }

    private void setSystemBarsHidden(AppCompatActivity activity, boolean hidden) {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
            activity.getWindow(),
            activity.getWindow().getDecorView()
        );
        if (hidden) {
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars());
        }
    }

    @Override
    public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
        if (bridge.getActivity().isFinishing()) {
            return true;
        }
        new AlertDialog.Builder(view.getContext())
            .setMessage(message)
            .setPositiveButton("Tamam", (dialog, which) -> {
                dialog.dismiss();
                result.confirm();
            })
            .setOnCancelListener(dialog -> {
                dialog.dismiss();
                result.cancel();
            })
            .show();
        return true;
    }

    @Override
    public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
        if (bridge.getActivity().isFinishing()) {
            return true;
        }
        new AlertDialog.Builder(view.getContext())
            .setMessage(message)
            .setPositiveButton("Tamam", (dialog, which) -> {
                dialog.dismiss();
                result.confirm();
            })
            .setNegativeButton("Vazgeç", (dialog, which) -> {
                dialog.dismiss();
                result.cancel();
            })
            .setOnCancelListener(dialog -> {
                dialog.dismiss();
                result.cancel();
            })
            .show();
        return true;
    }
}
