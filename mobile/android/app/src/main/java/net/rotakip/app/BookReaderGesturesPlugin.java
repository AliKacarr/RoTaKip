package net.rotakip.app;

import android.graphics.Rect;
import android.os.Build;
import android.view.View;
import androidx.activity.BackEventCompat;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.view.ViewCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;

@CapacitorPlugin(name = "BookReaderGestures")
public class BookReaderGesturesPlugin extends Plugin {
    private boolean reading;
    private OnBackPressedCallback backCallback;
    private final View.OnLayoutChangeListener resize = (view, left, top, right, bottom,
            oldLeft, oldTop, oldRight, oldBottom) -> updateExclusion(view);

    @PluginMethod
    public void setReading(PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled"));
        getActivity().runOnUiThread(() -> {
            if (reading != enabled) {
                reading = enabled;
                if (Build.VERSION.SDK_INT >= 34) {
                    if (backCallback == null) registerBackCallback();
                    backCallback.setEnabled(reading);
                } else if (Build.VERSION.SDK_INT >= 29) {
                    View webView = getBridge().getWebView();
                    if (reading) webView.addOnLayoutChangeListener(resize);
                    else webView.removeOnLayoutChangeListener(resize);
                    updateExclusion(webView);
                }
            }
            call.resolve();
        });
    }

    // Okuyucuda metin seçilince cihazın Kopyala/Paylaş/Tümünü seç paneli yerine sitenin kendi
    // araç çubuğu görünür; seçim tutamaçları açık kalır (MainActivity.onWindowStartingActionMode).
    @PluginMethod
    public void setSelectionMenu(PluginCall call) {
        final boolean hidden = Boolean.TRUE.equals(call.getBoolean("hidden"));
        getActivity().runOnUiThread(() -> {
            if (getActivity() instanceof MainActivity) ((MainActivity) getActivity()).setSelectionMenuHidden(hidden);
            call.resolve();
        });
    }

    private void registerBackCallback() {
        backCallback = new OnBackPressedCallback(false) {
            private boolean fromLeft;

            @Override
            public void handleOnBackStarted(@NonNull BackEventCompat event) {
                fromLeft = event.getSwipeEdge() == BackEventCompat.EDGE_LEFT;
            }

            @Override
            public void handleOnBackCancelled() {
                fromLeft = false;
            }

            @Override
            public void handleOnBackPressed() {
                boolean openDrawer = fromLeft;
                fromLeft = false;
                if (!openDrawer) {
                    dispatchNormalBack();
                    return;
                }
                getBridge().getWebView().evaluateJavascript(
                    "Boolean(window.RoTaKipLibraryBooks?.tools?.openFromEdge())",
                    handled -> { if (!"true".equals(handled)) dispatchNormalBack(); }
                );
            }

            private void dispatchNormalBack() {
                setEnabled(false);
                try {
                    getActivity().getOnBackPressedDispatcher().onBackPressed();
                } finally {
                    setEnabled(reading);
                }
            }
        };
        getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), backCallback);
    }

    private void updateExclusion(View view) {
        if (!reading || view.getHeight() == 0) {
            ViewCompat.setSystemGestureExclusionRects(view, Collections.emptyList());
            return;
        }
        // Android 10–13 geri hareketinin yönünü bildirmez. Sol kenarın ortasındaki
        // en fazla 200 dp'lik alanda yatay hareketi WebView algılar.
        float density = view.getResources().getDisplayMetrics().density;
        int height = Math.min(view.getHeight(), Math.round(200 * density));
        int top = (view.getHeight() - height) / 2;
        int edge = Math.min(view.getWidth(), Math.round(24 * density));
        ViewCompat.setSystemGestureExclusionRects(view, Collections.singletonList(new Rect(0, top, edge, top + height)));
    }
}
