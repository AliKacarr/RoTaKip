package net.rotakip.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

// "Tefekkür" ana ekran araçlarının (Bir Ayet / Bir Hadis / Bir Vecize / Karışık) metinleri. Her tür için sunucudan
// (/api/widget-texts, inspiration.service.js getWidgetTexts) 48 metinlik bir liste indirilir ve
// SharedPreferences'ta tutulur; araç her saat başı listede bir sonrakine geçer (listenin başladığı saatten bu yana
// geçen saat = sıra). Liste bitmek üzereyken yenisi indirilir; internet yoksa liste başa sarar. Aynı türü gösteren
// iki araç aynı metni gösterir; Karışık, aynı saatte tekli araçla çakışmasın diye listeyi sondan okur.
final class TefekkurWidgetData {

    static final String[] TYPES = { "ayet", "hadis", "vecize" };
    static final String[] HEADINGS = { "Bir Ayet", "Bir Hadis", "Bir Vecize" };
    // Uygulamada açılacak Tefekkür bölümü (?bolum=…); Risale-i Nur vecizeleri "risale" bölümünün metin kipindedir.
    static final String[] SECTIONS = { "ayet", "hadis", "risale&mod=metin" };

    private static final String PREFS = "rotakip_tefekkur_widget";
    private static final long HOUR = 60 * 60 * 1000L;
    private static final int FETCH_COUNT = 48;
    // Araca (4x2) en küçük yazı boyutunda da sığan en uzun metin (kaynak dahil).
    private static final int MAX_LENGTH = 260;
    // Listede bu kadar saatlik metin kalınca yenisi indirilir.
    private static final int REFRESH_WHEN_LEFT = 12;
    private static final long RETRY_AFTER_MS = HOUR;
    private static final long RETRY_EMPTY_AFTER_MS = 5 * 60 * 1000L;

    private TefekkurWidgetData() {}

    static final class Item {
        final int typeIndex;
        final String id;      // Tefekkür kartının kimliği (Mongo _id); eski indirilmiş listelerde boş
        final String text;
        final String source;

        Item(int typeIndex, String id, String text, String source) {
            this.typeIndex = typeIndex;
            this.id = id;
            this.text = text;
            this.source = source;
        }
    }

    static int typeIndex(String type) {
        for (int i = 0; i < TYPES.length; i++) {
            if (TYPES[i].equals(type)) return i;
        }
        return -1;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // Yerel saate göre saat sırası: saat başında bir artar.
    static long hourIndex(long now) {
        return Math.floorDiv(now + TimeZone.getDefault().getOffset(now), HOUR);
    }

    static long nextHourAt(long now) {
        long offset = TimeZone.getDefault().getOffset(now);
        return (hourIndex(now) + 1) * HOUR - offset;
    }

    // Karışık araç sırayla ayet, hadis, vecize gösterir.
    static int mixedTypeIndex(long now) {
        return (int) Math.floorMod(hourIndex(now), (long) TYPES.length);
    }

    private static JSONArray stored(Context context, String type) {
        String raw = prefs(context).getString("texts_" + type, null);
        if (raw == null) return new JSONArray();
        try {
            return new JSONArray(raw);
        } catch (Exception error) {
            return new JSONArray();
        }
    }

    static boolean hasTexts(Context context, String type) {
        return stored(context, type).length() > 0;
    }

    // `reversed`: Karışık araç listeyi sondan okur.
    static Item current(Context context, int typeIndex, long now, boolean reversed) {
        String type = TYPES[typeIndex];
        JSONArray texts = stored(context, type);
        int length = texts.length();
        if (length == 0) return null;
        long hour = hourIndex(now);
        long start = prefs(context).getLong("start_" + type, hour);
        int index = (int) Math.floorMod(hour - start, (long) length);
        if (reversed) index = length - 1 - index;
        JSONObject row = texts.optJSONObject(index);
        if (row == null) return null;
        return new Item(typeIndex, row.optString("id"), row.optString("text"), row.optString("source"));
    }

    static boolean needsFetch(Context context, String type, long now) {
        SharedPreferences store = prefs(context);
        long lastAttempt = store.getLong("attempt_" + type, 0L);
        JSONArray texts = stored(context, type);
        int length = texts.length();
        if (length == 0) return now - lastAttempt >= RETRY_EMPTY_AFTER_MS;
        if (now - lastAttempt < RETRY_AFTER_MS) return false;
        // Kart kimliği olmayan eski liste (araca dokununca ilgili kartı açamaz) yenisiyle değiştirilir.
        JSONObject first = texts.optJSONObject(0);
        if (first == null || first.optString("id").isEmpty()) return true;
        long start = store.getLong("start_" + type, hourIndex(now));
        return start + length - hourIndex(now) < REFRESH_WHEN_LEFT;
    }

    // Ağ isteğidir: ana iş parçacığında çağrılmaz. Yeni liste bu saatten başlar.
    static boolean fetch(Context context, String type) {
        prefs(context).edit().putLong("attempt_" + type, System.currentTimeMillis()).apply();
        HttpURLConnection connection = null;
        try {
            URL url = new URL(PrayerWidgetData.BASE_URL + "/api/widget-texts?type=" + type
                + "&count=" + FETCH_COUNT + "&maxLength=" + MAX_LENGTH);
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(10000);
            connection.setRequestProperty("Accept", "application/json");
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) return false;
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
                JSONObject body = new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
                JSONArray texts = body.optJSONArray("texts");
                if (texts == null) return false;
                JSONArray clean = new JSONArray();
                for (int i = 0; i < texts.length(); i++) {
                    JSONObject row = texts.optJSONObject(i);
                    String text = row == null ? "" : row.optString("text").trim();
                    if (text.isEmpty()) continue;
                    JSONObject copy = new JSONObject();
                    copy.put("id", row.optString("id").trim());
                    copy.put("text", text);
                    copy.put("source", row.optString("source").trim());
                    clean.put(copy);
                }
                if (clean.length() == 0) return false;
                prefs(context).edit()
                    .putString("texts_" + type, clean.toString())
                    .putLong("start_" + type, hourIndex(System.currentTimeMillis()))
                    .apply();
                return true;
            }
        } catch (Exception error) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
