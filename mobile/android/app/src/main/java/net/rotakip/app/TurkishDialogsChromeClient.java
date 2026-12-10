package net.rotakip.app;

import android.app.AlertDialog;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JsResult;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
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

    public TurkishDialogsChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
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
