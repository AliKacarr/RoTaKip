package net.rotakip.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

// Vakit ve erken uyarılar aynı sıradan birer metin alır. Günlük hatırlatmaların ayarlarından bağımsızdır.
final class PrayerAlertMessages {
    // Günlük bildirim API'sinde "soz", Risale-i Nur'un vecizeler koleksiyonudur.
    private static final String PATH = "/api/notifications/daily?count=120&types=ayet,hadis,dua,soz";
    private static final int REFILL_WHEN_LEFT = 12;
    private static final long RETRY_AFTER_MS = 15 * 60 * 1000L;
    private static final String PREFS = "rotakip_prayer_alert_messages";

    // İlk başarılı indirmeye kadar kullanılır. /api/notifications/daily yanıtındaki message
    // alanlarından her tür için beş örnek, kaynaklarıyla birlikte aynen alınmıştır.
    private static final List<String> FALLBACK = Arrays.asList(
        "“Şüphe yok ki ben Allah’ım. Benden başka hiçbir ilah yoktur. O halde bana ibadet et ve beni anmak için namaz kıl.” (Tâhâ sûresi, 20/14)",
        "Dua ibadetin özüdür. (Tirmizî, Deavât, 1)",
        "Allah’ım! Seni anmak, sana şükretmek, sana güzelce kulluk etmekte bana yardım et. (Ebu Dâvûd, Salât, 361)",
        "Ferşten Arşa, ezelden ebede kadar en geniş dairelerde insanın vazifesi, yalnız duadır. (Mesnevi-i Nuriye, Zeylû'l-Hubab)",
        "Öyleyse yalnız beni anın ki ben de sizi anayım. Bana şükredin, sakın nankörlük etmeyin. (Bakara sûresi, 2/152)",
        "Allah sizin dış görünüşlerinize ve mallarınıza bakmaz, bilakis kalplerinize ve amellerinize bakar. (Müslim, Birr, 34)",
        "Allah’ım! Sen affedicisin, Kerîm’sin, affı seversin, beni affet. (Tirmizî, Deavât, 84)",
        "Kadere iman eden, kederden emin olur. (Sözler, Yirmi Altıncı Söz, Üçüncü Mebhas)",
        "Ey iman edenler, rüku edin, secde edin, Rabbinize kulluk edin ve hayır işleyin ki kurtuluşa eresiniz. (Hac sûresi, 22/77)",
        "Büyük günah işlenmedikçe beş vakit namaz ve iki cuma, aralarındaki günahlara kefarettir. (Müslim, Tahâret, 14)",
        "Allah’ım! Yaratılışımı güzel yaptığın gibi ahlâkımı da güzelleştir. (İbn Hanbel, I, 403)",
        "İman muhabbeti, İslâmiyet uhuvveti istilzam eder. (Hutbe-i Şâmiye)",
        "Öyle ise Allah’a tevekkül et. Çünkü sen apaçık bir hak üzere bulunuyorsun. (Neml sûresi, 27/79)",
        "Allah’ım! Bana kendi sevgini ve senin yanında sevgisi bana fayda verecek kimsenin sevgisini ver. (Tirmizî, Deavât, 73)",
        "Ey kalpleri hâlden hâle çeviren Allah’ım, kalbimi dinin üzere sabit kıl. (Tirmizî, Deavât, 124)",
        "İki cihanın ve iki hayatın medar-ı saadeti yalnız imandır. (Şualar, On Birinci Şuâ, Sekizinci Mes'elenin bir Hülâsası)",
        "“Şüphesiz Rabbimiz Allah’tır” deyip sonra da dosdoğru olanlara hiçbir korku yoktur, onlar üzülmeyecekler de. (Ahkâf sûresi, 46/13)",
        "Müslüman, elinden ve dilinden Müslümanların selâmette olduğu (zarar görmediği) kimsedir. Muhacir de Allah’ın yasakladığını terk eden kimsedir. (Buhârî, Îmân, 4)",
        "Allah’ım, bana rahmetinin kapılarını aç. Allah’ım, senden senin lütfunu istiyorum. (Müslim, Müsâfirîn, 68)",
        "Sünnet-i Seniyyeye ittibâı kendine âdet eden, âdâtını ibadete çevirir, bütün ömrünü semeredar ve sevabdar yapabilir. (Lem'alar, On Birinci Lem'a, Birinci Nükte)"
    );

    private PrayerAlertMessages() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static List<String> stored(SharedPreferences prefs) {
        List<String> messages = new ArrayList<>();
        try {
            JSONArray array = new JSONArray(prefs.getString("messages", "[]"));
            for (int i = 0; i < array.length(); i++) {
                String message = array.optString(i).trim();
                if (!message.isEmpty()) messages.add(message);
            }
        } catch (org.json.JSONException ignored) {
            // Bozuk liste ilk fırsatta yeniden indirilir.
        }
        return messages;
    }

    // İnternetsizken indirilmiş liste bitse de kullanılmaya devam eder.
    static String messageAt(List<String> messages, int used) {
        List<String> available = messages.isEmpty() ? FALLBACK : messages;
        return available.get(used % available.size());
    }

    static synchronized String next(Context context) {
        SharedPreferences prefs = prefs(context);
        int used = prefs.getInt("used", 0);
        String message = messageAt(stored(prefs), used);
        prefs.edit().putInt("used", used + 1).apply();
        return message;
    }

    // Ayar değişiklikleri ve alarmlar aynı anda çalışabilir. Ağ isteği sırasında next() kilitlenmez.
    private static synchronized boolean beginRefresh(SharedPreferences prefs, long now) {
        long elapsed = now - prefs.getLong("attempt", 0L);
        if (elapsed >= 0 && elapsed < RETRY_AFTER_MS) return false;
        if (stored(prefs).size() - prefs.getInt("used", 0) > REFILL_WHEN_LEFT) return false;
        prefs.edit().putLong("attempt", now).apply();
        return true;
    }

    // Yalnız arka plan iş parçacığından, alarm kurulduktan sonra çağrılır.
    static void refreshIfNeeded(Context context) {
        if (!PrayerAlerts.anyEnabled(context)) return;
        SharedPreferences prefs = prefs(context);
        if (!beginRefresh(prefs, System.currentTimeMillis())) return;
        JSONObject body = PrayerWidgetData.fetchJson(PATH, 4000);
        JSONArray rows = body == null ? null : body.optJSONArray("notifications");
        if (rows != null) refill(prefs, rows);
    }

    // Kaynak bilgisi API'nin message alanında. Mevcut listedeki ve aynı yanıttaki tekrarları ele.
    static boolean refillList(List<String> current, int used, JSONArray rows) {
        Set<String> seen = new HashSet<>(current);
        int previousSize = current.size();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row == null || !(row.opt("message") instanceof String)) continue;
            String message = row.optString("message").trim();
            if (!message.isEmpty() && seen.add(message)) current.add(message);
        }
        if (current.size() == previousSize) return false;
        // İndirme sırasında gösterilenler dahil kullanılmış metinleri çıkar, kalanları önce göster.
        current.subList(0, Math.min(used, previousSize)).clear();
        return true;
    }

    private static synchronized void refill(SharedPreferences prefs, JSONArray rows) {
        List<String> current = stored(prefs);
        if (!refillList(current, prefs.getInt("used", 0), rows)) return;
        prefs.edit().putString("messages", new JSONArray(current).toString()).putInt("used", 0).apply();
    }
}
