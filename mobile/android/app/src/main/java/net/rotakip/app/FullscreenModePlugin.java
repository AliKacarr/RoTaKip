package net.rotakip.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Tam ekran iki yerden gelir: YouTube videosunun büyütme düğmesi (yatay çevrilmeli) ve Shorts'taki
// "Tam ekran" menüsü (sayfanın kendisi tam ekran olur, cihaz dikeyken dikey kalmalı). WebView ikisini de
// aynı onShowCustomView çağrısıyla bildirdiği için Shorts, tam ekranı açmadan önce bu eklentiyle
// "dikey kal" bayrağını işaretler.
@CapacitorPlugin(name = "FullscreenMode")
public class FullscreenModePlugin extends Plugin {

    @PluginMethod
    public void setKeepPortrait(PluginCall call) {
        TurkishDialogsChromeClient.keepPortraitFullscreen = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        call.resolve();
    }
}
