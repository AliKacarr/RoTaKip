package net.rotakip.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.NumberFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

// "Alışkanlıklarım" ana ekran aracının verisi ve sunucuyla konuşması (src/server/modules/habit-widget).
//
// Araç WebView dışında çalıştığı için sitenin oturum çerezini kendisi taşımaz. Kurulumda (ve anahtar
// geçersizleşince) uygulamanın kendi WebView çereziyle (CookieManager) bir kez /api/habit-widget/tokens'tan o
// grup için anahtar alır; sonra yalnız bu anahtarla (Authorization: Bearer) bugünün alışkanlıklarını okur ve
// seçimleri yazar. Anahtar hesap + gruba özeldir, uygulamadan çıkışta silinir (setAccount).
//
// Saklananlar (SharedPreferences):
//   group_<widgetId>  aracın grubu          token_<groupId>   grubun anahtarı
//   state_<groupId>   son sunucu durumu     drafts_<groupId>  henüz gönderilmemiş seçimler { date, values }
//   error_<groupId>   "auth" | "member" | "network" | "" (+ message_<groupId>)
//   page_<widgetId>   aracın gösterdiği sayfa   account   anahtarların ait olduğu hesap
//
// Seçimler önce taslağa yazılır, araç hemen çizilir, sonra gönderilir. Grupta zorunlu alışkanlık varsa ve
// gün yarım kalacaksa (sunucu REQUIRED_FIELDS_MISSING der) taslak bekletilir; eksikler de seçilince hepsi
// birlikte gider. İnternet yoksa taslak kalır ve sonra yeniden denenir. Gün değişince (İstanbul saati, sunucu
// ile aynı) eski günün değerleri gösterilmez: araç boş başlar.
final class HabitWidgetData {

    private static final String PREFS = "rotakip_habit_widget";
    private static final Object LOCK = new Object();
    static final String ERROR_AUTH = "auth";
    static final String ERROR_MEMBER = "member";
    static final String ERROR_NETWORK = "network";

    private HabitWidgetData() {}

    static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---- Gün -------------------------------------------------------------------------------------------

    static String todayKey(long now) {
        Calendar calendar = Calendar.getInstance(PrayerWidgetData.ZONE, Locale.ROOT);
        calendar.setTimeInMillis(now);
        return String.format(Locale.ROOT, "%04d-%02d-%02d", calendar.get(Calendar.YEAR),
            calendar.get(Calendar.MONTH) + 1, calendar.get(Calendar.DAY_OF_MONTH));
    }

    // İstanbul saatiyle bir sonraki gece yarısı.
    static long nextMidnight(long now) {
        Calendar calendar = Calendar.getInstance(PrayerWidgetData.ZONE, Locale.ROOT);
        calendar.setTimeInMillis(now);
        calendar.add(Calendar.DAY_OF_MONTH, 1);
        calendar.set(Calendar.HOUR_OF_DAY, 0);
        calendar.set(Calendar.MINUTE, 0);
        calendar.set(Calendar.SECOND, 0);
        calendar.set(Calendar.MILLISECOND, 0);
        return calendar.getTimeInMillis();
    }

    private static final String[] MONTHS = {
        "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"
    };

    // "16 Aralık"
    static String dayLabel(String dateKey) {
        try {
            int month = Integer.parseInt(dateKey.substring(5, 7));
            int day = Integer.parseInt(dateKey.substring(8, 10));
            return day + " " + MONTHS[month - 1];
        } catch (Exception error) {
            return "";
        }
    }

    // ---- Araç ↔ grup ------------------------------------------------------------------------------------

    static String groupOf(Context context, int widgetId) {
        return prefs(context).getString("group_" + widgetId, null);
    }

    static void setGroup(Context context, int widgetId, String groupId, String groupName) {
        SharedPreferences.Editor editor = prefs(context).edit().putString("group_" + widgetId, groupId).putInt("page_" + widgetId, 0);
        if (groupName != null && !groupName.isEmpty()) editor.putString("name_" + groupId, groupName);
        editor.apply();
    }

    static String groupName(Context context, String groupId) {
        JSONObject state = state(context, groupId);
        JSONObject group = state == null ? null : state.optJSONObject("group");
        String name = group == null ? "" : group.optString("name");
        return name.isEmpty() ? prefs(context).getString("name_" + groupId, "") : name;
    }

    static int page(Context context, int widgetId) {
        return prefs(context).getInt("page_" + widgetId, 0);
    }

    static void setPage(Context context, int widgetId, int page) {
        prefs(context).edit().putInt("page_" + widgetId, Math.max(0, page)).apply();
    }

    // Araç kaldırıldı: grubu başka araç göstermiyorsa (ve hatırlatması kapalıysa) anahtarı da sunucuda silinir (ağ isteği; arka planda).
    static void forgetWidget(Context context, int widgetId, int[] remainingIds) {
        String groupId = groupOf(context, widgetId);
        prefs(context).edit().remove("group_" + widgetId).remove("page_" + widgetId).apply();
        if (groupId == null) return;
        for (int id : remainingIds) {
            if (id != widgetId && groupId.equals(groupOf(context, id))) return;
        }
        if (!HabitReminders.has(context, groupId)) dropGroup(context, groupId);
    }

    // Hatırlatma kapatıldı (HabitReminders): grubu gösteren araç da yoksa anahtarı silinir.
    static void releaseGroup(Context context, String groupId) {
        for (int id : HabitWidgetRenderer.widgetIds(context)) {
            if (groupId.equals(groupOf(context, id))) return;
        }
        dropGroup(context, groupId);
    }

    private static void dropGroup(Context context, String groupId) {
        String token = prefs(context).getString("token_" + groupId, null);
        clearGroup(context, groupId);
        if (token != null) revokeInBackground(token);
    }

    private static void clearGroup(Context context, String groupId) {
        prefs(context).edit()
            .remove("token_" + groupId)
            .remove("state_" + groupId)
            .remove("drafts_" + groupId)
            .remove("error_" + groupId)
            .remove("message_" + groupId)
            .apply();
    }

    // Uygulamadaki hesap değişti (çıkış: null). Önceki hesabın anahtarları silinir; araçlar yeni hesabın
    // oturumuyla (varsa) yeniden anahtar alır. true: bir şey değişti, araçlar yeniden çizilmeli.
    static boolean setAccount(Context context, String accountId) {
        SharedPreferences store = prefs(context);
        String previous = store.getString("account", null);
        String next = accountId == null || accountId.isEmpty() ? null : accountId;
        if (next != null && next.equals(previous)) return false;
        boolean signedOut = next == null;
        if (previous == null && !signedOut) {
            // İlk kez öğrenildi ya da çıkıştan sonra giriş yapıldı: eldeki anahtarlar (ayar ekranında bu oturumla
            // alınmış) kalır; "giriş yapın" diyen araç yeni oturumla anahtar alsın diye yeniden çizilir.
            store.edit().putString("account", next).apply();
            return true;
        }
        // Hatırlatmalar da önceki hesabındır.
        HabitReminders.clear(context);
        List<String> tokens = new ArrayList<>();
        SharedPreferences.Editor editor = store.edit();
        for (String key : store.getAll().keySet()) {
            if (key.startsWith("token_")) {
                String token = store.getString(key, null);
                if (token != null) tokens.add(token);
                editor.remove(key);
            } else if (key.startsWith("state_") || key.startsWith("drafts_") || key.startsWith("error_") || key.startsWith("message_")) {
                editor.remove(key);
            }
        }
        if (signedOut) editor.remove("account");
        else editor.putString("account", next);
        editor.apply();
        for (String token : tokens) revokeInBackground(token);
        return true;
    }

    // Yeni gün: önceki günün "Kaydedilemedi" gibi yazıları silinir.
    static void clearMessages(Context context) {
        SharedPreferences store = prefs(context);
        SharedPreferences.Editor editor = store.edit();
        for (String key : store.getAll().keySet()) {
            if (key.startsWith("message_")) editor.remove(key);
        }
        editor.apply();
    }

    // ---- Durum ve taslak --------------------------------------------------------------------------------

    static JSONObject state(Context context, String groupId) {
        return readObject(prefs(context).getString("state_" + groupId, null));
    }

    static String error(Context context, String groupId) {
        return prefs(context).getString("error_" + groupId, "");
    }

    static String message(Context context, String groupId) {
        return prefs(context).getString("message_" + groupId, "");
    }

    // Grubun araçta görünen her şeyi (durum, taslak, hata, uyarı, ad): değişmediyse araç yeniden çizilmez.
    static String contentKey(Context context, String groupId) {
        SharedPreferences store = prefs(context);
        StringBuilder key = new StringBuilder();
        for (String name : new String[] { "state_", "drafts_", "error_", "message_", "name_" }) {
            key.append(store.getString(name + groupId, "")).append('|');
        }
        return key.toString();
    }

    static boolean hasToken(Context context, String groupId) {
        return prefs(context).getString("token_" + groupId, null) != null;
    }

    // Bugünün taslak değerleri (anahtar → değer; JSONObject.NULL = temizle). Eski günün taslağı boş sayılır.
    static JSONObject drafts(Context context, String groupId, String today) {
        JSONObject drafts = readObject(prefs(context).getString("drafts_" + groupId, null));
        if (drafts == null || !today.equals(drafts.optString("date"))) return new JSONObject();
        JSONObject values = drafts.optJSONObject("values");
        return values == null ? new JSONObject() : values;
    }

    private static JSONObject rawDrafts(Context context, String groupId) {
        return readObject(prefs(context).getString("drafts_" + groupId, null));
    }

    // Seçim: taslağa yazılır (araç hemen çizilir); gönderimi çağıran arka planda yapar (sync).
    static void setDraft(Context context, String groupId, String key, Object value) {
        synchronized (LOCK) {
            String today = todayKey(System.currentTimeMillis());
            JSONObject raw = rawDrafts(context, groupId);
            JSONObject values = raw != null && today.equals(raw.optString("date")) ? raw.optJSONObject("values") : null;
            if (values == null) values = new JSONObject();
            try {
                values.put(key, value == null ? JSONObject.NULL : value);
                JSONObject next = new JSONObject().put("date", today).put("values", values);
                prefs(context).edit()
                    .putString("drafts_" + groupId, next.toString())
                    .remove("message_" + groupId)
                    .apply();
            } catch (Exception error) {
                // JSON yazılamazsa seçim yok sayılır.
            }
        }
    }

    // Alanların bugünkü değeri: sunucu durumu (bugüne aitse) + taslak. Değeri olmayan alan listede yoktur.
    static JSONObject effectiveValues(JSONObject state, JSONObject drafts, String today) {
        JSONObject values = new JSONObject();
        JSONArray fields = state == null ? null : state.optJSONArray("fields");
        boolean sameDay = state != null && today.equals(state.optString("date"));
        if (fields != null && sameDay) {
            for (int i = 0; i < fields.length(); i++) {
                JSONObject field = fields.optJSONObject(i);
                if (field == null) continue;
                Object value = field.opt("value");
                if (value != null && value != JSONObject.NULL) put(values, field.optString("key"), value);
            }
        }
        Iterator<String> keys = drafts.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            Object value = drafts.opt(key);
            if (value == null || value == JSONObject.NULL) values.remove(key);
            else put(values, key, value);
        }
        return values;
    }

    // Sunucunun missingRequiredFields kuralı: günde en az bir değer varsa zorunluların hepsi dolu olmalı.
    static List<String> missingRequired(JSONObject state, JSONObject values) {
        List<String> missing = new ArrayList<>();
        JSONArray fields = state == null ? null : state.optJSONArray("fields");
        if (fields == null || values.length() == 0) return missing;
        for (int i = 0; i < fields.length(); i++) {
            JSONObject field = fields.optJSONObject(i);
            if (field != null && field.optBoolean("required") && !values.has(field.optString("key"))) {
                missing.add(field.optString("label"));
            }
        }
        return missing;
    }

    // ---- Değer biçimi (sitedeki cetele-store.js habitOf / sameValue ile aynı) -------------------------------

    static boolean sameValue(Object a, Object b) {
        if (a == null || b == null || a == JSONObject.NULL || b == JSONObject.NULL) return false;
        if (a instanceof Number && b instanceof Number) return ((Number) a).doubleValue() == ((Number) b).doubleValue();
        if (a instanceof JSONObject && b instanceof JSONObject) {
            JSONObject x = (JSONObject) a;
            JSONObject y = (JSONObject) b;
            if (x.optBoolean("done") != y.optBoolean("done")) return false;
            if (!amountOf(x).equals(amountOf(y))) return false;
            return x.optString("choice").equals(y.optString("choice"));
        }
        return false;
    }

    private static String amountOf(JSONObject value) {
        if (!value.has("amount") || value.isNull("amount")) return "";
        return String.valueOf(value.optDouble("amount"));
    }

    // Değer "yapıldı" mı (sayı > 0, metin, { done: true }).
    static boolean isDone(Object value) {
        if (value instanceof Number) return ((Number) value).doubleValue() > 0;
        if (value instanceof String) return !((String) value).isEmpty();
        if (value instanceof JSONObject) return ((JSONObject) value).optBoolean("done");
        return Boolean.TRUE.equals(value);
    }

    // Seçeneklerde karşılığı olmayan değerin hap adı (okumalar-today.js valueLabel).
    static String valueLabel(JSONObject field, Object value) {
        if (value instanceof Number) return formatNumber(((Number) value).doubleValue());
        if (value instanceof String) return (String) value;
        if (value instanceof JSONObject) {
            JSONObject habit = (JSONObject) value;
            String choice = habit.optString("choice");
            if (!choice.isEmpty()) return choice;
            if (habit.has("amount") && !habit.isNull("amount")) return formatNumber(habit.optDouble("amount"));
            boolean done = habit.optBoolean("done");
            if (field.optBoolean("isRead")) return done ? "Okudum" : "Okumadım";
            return done ? "Yapıldı" : "Yapılmadı";
        }
        return "";
    }

    static String formatNumber(double value) {
        NumberFormat format = NumberFormat.getNumberInstance(new Locale("tr", "TR"));
        format.setMaximumFractionDigits(2);
        format.setGroupingUsed(false);
        return format.format(value);
    }

    // ---- Ağ ---------------------------------------------------------------------------------------------

    // Taslağı gönderir (tamamsa) ve bugünün durumunu çeker. Ağ isteğidir: ana iş parçacığında çağrılmaz.
    static void sync(Context context, String groupId) {
        synchronized (LOCK) {
            if (!ensureToken(context, groupId)) return;
            if (!sendDrafts(context, groupId)) return;
            fetchState(context, groupId);
        }
    }

    // Anahtar yoksa uygulamanın oturumuyla alınır. Oturum yoksa "auth" hatası yazılır.
    private static boolean ensureToken(Context context, String groupId) {
        if (hasToken(context, groupId)) return true;
        return issueToken(context, groupId);
    }

    private static boolean issueToken(Context context, String groupId) {
        String cookie = sessionCookie();
        if (cookie == null) {
            setError(context, groupId, ERROR_AUTH, "");
            return false;
        }
        Response response = request("POST", "/api/habit-widget/tokens", null, cookie,
            jsonOf("groupId", groupId));
        if (response == null) {
            setError(context, groupId, ERROR_NETWORK, "");
            return false;
        }
        if (response.status == 200 && response.body != null && !response.body.optString("token").isEmpty()) {
            prefs(context).edit().putString("token_" + groupId, response.body.optString("token")).apply();
            return true;
        }
        String code = response.body == null ? "" : response.body.optString("code");
        setError(context, groupId, "NOT_MEMBER".equals(code) || response.status == 404 ? ERROR_MEMBER : ERROR_AUTH, "");
        return false;
    }

    // true: sırada gönderilecek bir şey kalmadı (ya da bekletilmesi gerekiyor), durum çekilebilir.
    private static boolean sendDrafts(Context context, String groupId) {
        JSONObject raw = rawDrafts(context, groupId);
        JSONObject values = raw == null ? null : raw.optJSONObject("values");
        if (values == null || values.length() == 0) return true;
        String date = raw.optString("date");
        String today = todayKey(System.currentTimeMillis());
        JSONObject state = state(context, groupId);
        if (date.equals(today)) {
            // Zorunlu alışkanlıklar eksikse bekletilir (araç "Eksik: …" yazar).
            if (!missingRequired(state, effectiveValues(state, values, today)).isEmpty()) return true;
        } else if (state == null || !date.equals(state.optString("date"))
            || !missingRequired(state, effectiveValues(state, values, date)).isEmpty()) {
            // Dünden kalan yarım ya da eşleştirilemeyen taslak artık gönderilmez.
            prefs(context).edit().remove("drafts_" + groupId).apply();
            return true;
        }
        JSONObject body = new JSONObject();
        try {
            body.put("date", date).put("values", values);
        } catch (Exception error) {
            return true;
        }
        Response response = authorized(context, groupId, "PUT", "/api/habit-widget/entry", body);
        if (response == null) return false;
        if (response.status == 200) {
            removeSentDrafts(context, groupId, date, values);
            JSONObject next = response.body == null ? null : response.body.optJSONObject("state");
            if (next != null) saveState(context, groupId, next);
            return true;
        }
        if (response.status == 401) return false;
        // Sunucu reddetti (gün kilitli, geçersiz değer, zorunlu eksik…): taslak atılır, sebebi bir süre görünür.
        prefs(context).edit()
            .remove("drafts_" + groupId)
            .putString("message_" + groupId, response.body == null ? "Kaydedilemedi" : response.body.optString("error", "Kaydedilemedi"))
            .apply();
        return true;
    }

    // Gönderim sırasında aynı alan yeniden seçildiyse yeni seçim taslakta kalır.
    private static void removeSentDrafts(Context context, String groupId, String date, JSONObject sent) {
        JSONObject raw = rawDrafts(context, groupId);
        if (raw == null || !date.equals(raw.optString("date"))) return;
        JSONObject values = raw.optJSONObject("values");
        if (values == null) return;
        Iterator<String> keys = sent.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            Object current = values.opt(key);
            Object sentValue = sent.opt(key);
            if (current == null) continue;
            boolean same = current == JSONObject.NULL ? sentValue == JSONObject.NULL
                : String.valueOf(current).equals(String.valueOf(sentValue));
            if (same) values.remove(key);
        }
        if (values.length() == 0) prefs(context).edit().remove("drafts_" + groupId).apply();
        else prefs(context).edit().putString("drafts_" + groupId, raw.toString()).apply();
    }

    private static void fetchState(Context context, String groupId) {
        Response response = authorized(context, groupId, "GET", "/api/habit-widget/state", null);
        if (response != null && response.status == 200 && response.body != null) saveState(context, groupId, response.body);
    }

    private static void saveState(Context context, String groupId, JSONObject state) {
        prefs(context).edit()
            .putString("state_" + groupId, state.toString())
            .putString("error_" + groupId, "")
            .apply();
    }

    // Anahtarla istek. Anahtar geçersizse (sunucuda silindi/süresi doldu) oturumla yenisi alınıp bir kez
    // daha denenir. null: bağlantı yok ya da yetki yok (hata yazılmıştır).
    private static Response authorized(Context context, String groupId, String method, String path, JSONObject body) {
        for (int attempt = 0; attempt < 2; attempt++) {
            String token = prefs(context).getString("token_" + groupId, null);
            if (token == null) return null;
            Response response = request(method, path, token, null, body);
            if (response == null) {
                setError(context, groupId, ERROR_NETWORK, "");
                return null;
            }
            if (response.status != 401) return response;
            String code = response.body == null ? "" : response.body.optString("code");
            prefs(context).edit().remove("token_" + groupId).apply();
            if ("NOT_MEMBER".equals(code)) {
                setError(context, groupId, ERROR_MEMBER, "");
                return null;
            }
            if (attempt == 0 && issueToken(context, groupId)) continue;
            return null;
        }
        return null;
    }

    private static void setError(Context context, String groupId, String error, String message) {
        prefs(context).edit().putString("error_" + groupId, error).putString("message_" + groupId, message).apply();
    }

    // Uygulamanın oturum çerezi (WebView'un çerez deposu; aynı süreçte okunur). Giriş yoksa null.
    private static String sessionCookie() {
        try {
            String cookie = CookieManager.getInstance().getCookie(PrayerWidgetData.BASE_URL);
            return cookie == null || cookie.trim().isEmpty() ? null : cookie;
        } catch (Exception error) {
            // WebView yüklenemiyorsa (güncelleme sürüyor vb.) oturum yok sayılır.
            return null;
        }
    }

    // Ayar ekranının grup listesi: [{ groupId, name }]. null: giriş yok; boş: üye olunan grup yok.
    // Bağlantı yoksa IllegalStateException.
    static List<String[]> listGroups() {
        String cookie = sessionCookie();
        if (cookie == null) return null;
        Response response = request("GET", "/api/habit-widget/groups", null, cookie, null);
        if (response == null) throw new IllegalStateException("network");
        if (response.status == 401) return null;
        List<String[]> groups = new ArrayList<>();
        JSONArray rows = response.body == null ? null : response.body.optJSONArray("groups");
        if (rows == null) return groups;
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row != null && !row.optString("groupId").isEmpty()) {
                groups.add(new String[] { row.optString("groupId"), row.optString("name", row.optString("groupId")) });
            }
        }
        return groups;
    }

    private static void revokeInBackground(String token) {
        new Thread(() -> request("DELETE", "/api/habit-widget/token", token, null, null), "HabitWidgetRevoke").start();
    }

    static final class Response {
        final int status;
        final JSONObject body;

        Response(int status, JSONObject body) {
            this.status = status;
            this.body = body;
        }
    }

    // null: bağlantı kurulamadı.
    private static Response request(String method, String path, String token, String cookie, JSONObject body) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(PrayerWidgetData.BASE_URL + path).openConnection();
            connection.setRequestMethod(method);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(10000);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept", "application/json");
            if (token != null) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (cookie != null) connection.setRequestProperty("Cookie", cookie);
            if (body != null) {
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(bytes);
                }
            }
            int status = connection.getResponseCode();
            InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            JSONObject json = null;
            if (stream != null) {
                try (InputStream input = stream; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                    byte[] buffer = new byte[8192];
                    int read;
                    while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
                    json = readObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
                }
            }
            return new Response(status, json);
        } catch (Exception error) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    // ---- Yardımcılar ------------------------------------------------------------------------------------

    private static JSONObject readObject(String raw) {
        if (raw == null || raw.isEmpty()) return null;
        try {
            return new JSONObject(raw);
        } catch (Exception error) {
            return null;
        }
    }

    private static JSONObject jsonOf(String key, String value) {
        JSONObject object = new JSONObject();
        put(object, key, value);
        return object;
    }

    private static void put(JSONObject object, String key, Object value) {
        try {
            object.put(key, value);
        } catch (Exception error) {
            // Anahtar boşsa yazılmaz.
        }
    }
}
