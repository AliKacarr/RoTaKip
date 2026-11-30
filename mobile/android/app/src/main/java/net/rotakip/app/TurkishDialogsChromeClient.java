package net.rotakip.app;

import android.app.AlertDialog;
import android.webkit.JsResult;
import android.webkit.WebView;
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
