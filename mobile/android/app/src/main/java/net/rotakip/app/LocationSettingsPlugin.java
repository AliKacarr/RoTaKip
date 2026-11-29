package net.rotakip.app;

import android.content.Context;
import android.content.Intent;
import android.location.LocationManager;
import android.provider.Settings;
import androidx.appcompat.app.AlertDialog;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Uygulama izni verilse bile telefonun konum servisi (GPS anahtarı) kapalıysa tarayıcı API'si konum
// veremez ve kullanıcıya bir şey sormaz. Bu eklenti, konum almadan önce anahtarı denetler; kapalıysa
// "Konumu aç" penceresi gösterip sistem konum ayarlarını açar.
@CapacitorPlugin(name = "LocationSettings")
public class LocationSettingsPlugin extends Plugin {

    private boolean isLocationEnabled() {
        LocationManager manager = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        // minSdk 24: LocationManager.isLocationEnabled() API 28'den başlar, Compat sürümü eskileri de kapsar.
        return manager != null && LocationManagerCompat.isLocationEnabled(manager);
    }

    @PluginMethod
    public void isEnabled(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", isLocationEnabled());
        call.resolve(result);
    }

    // Konum açıksa hemen { enabled: true } döner. Kapalıysa pencere açılır; kullanıcı "Ayarları aç"
    // derse sistem konum ayarları açılır, vazgeçerse { enabled: false, opened } döner.
    @PluginMethod
    public void ensureEnabled(PluginCall call) {
        if (isLocationEnabled()) {
            JSObject result = new JSObject();
            result.put("enabled", true);
            call.resolve(result);
            return;
        }

        getActivity().runOnUiThread(() -> new AlertDialog.Builder(getActivity())
            .setTitle("Konum kapalı")
            .setMessage("Konumunuzu bulabilmemiz için telefonunuzun konum servisini açmanız gerekiyor.")
            .setPositiveButton("Ayarları aç", (dialog, which) -> {
                getActivity().startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                JSObject result = new JSObject();
                result.put("enabled", false);
                result.put("opened", true);
                call.resolve(result);
            })
            .setNegativeButton("Vazgeç", (dialog, which) -> {
                JSObject result = new JSObject();
                result.put("enabled", false);
                result.put("opened", false);
                call.resolve(result);
            })
            .setOnCancelListener(dialog -> {
                JSObject result = new JSObject();
                result.put("enabled", false);
                result.put("opened", false);
                call.resolve(result);
            })
            .show());
    }
}
