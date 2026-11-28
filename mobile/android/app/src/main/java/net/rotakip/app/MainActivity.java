package net.rotakip.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Sayfa ekranın tamamına çizilir; çentik/alt çubuk boşlukları sitedeki
        // env(safe-area-inset-*) ile karşılanır (viewport-fit=cover).
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
    }
}
