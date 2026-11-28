package net.rotakip.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Önce BridgeActivity açılış temasından uygulama temasına geçer; kenardan kenara çizim ondan
        // sonra açılmalıdır. Daha önce açılırsa pencere açılış temasıyla (başlık çubuğu + gerilmiş
        // açılış görseli) kurulur. Çentik/alt çubuk boşlukları sitedeki env(safe-area-inset-*) ile karşılanır.
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
