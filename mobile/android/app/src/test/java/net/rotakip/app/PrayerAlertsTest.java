package net.rotakip.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class PrayerAlertsTest {
    @Test
    public void newAndRemovedSoundsUsePhoneNotificationWhileExplicitChoicesArePreserved() {
        String[] removed = {
            "ezan_mardin", "ezan_mardin_kisa", "ezan_alanya", "ezan_uzun",
            "ezan_kisa", "kanun", "ahenk_canlari", "ramazan_topu"
        };
        for (String key : removed) {
            assertEquals("telefon", PrayerAlerts.resolveSoundKey(null, key));
        }
        assertEquals("telefon", PrayerAlerts.resolveSoundKey(null, null));
        assertEquals("ding_dong", PrayerAlerts.resolveSoundKey(null, "ding_dong"));
        for (PrayerAlerts.Sound sound : PrayerAlerts.SOUNDS) {
            assertEquals(sound.key, PrayerAlerts.resolveSoundKey(null, sound.key));
        }
    }

    @Test
    public void atTimeTitlesUseIstanbulTimeAndDistinguishSunriseAndImsak() {
        String[] times = { "05:03", "06:27", "12:24", "14:48", "17:10", "18:35" };
        String[] expected = {
            "05:03 İmsak Vakti", "06:27 Güneşin Doğuşu", "12:24 Öğle Ezanı Vakti",
            "14:48 İkindi Ezanı Vakti", "17:10 Akşam Ezanı Vakti", "18:35 Yatsı Ezanı Vakti"
        };
        for (int i = 0; i < PrayerWidgetData.KEYS.length; i++) {
            long at = PrayerWidgetData.timeAt("2026-12-20", times[i]);
            assertEquals(expected[i], PrayerAlerts.notificationTitle(i, at, 0));
        }
    }

    @Test
    public void earlyWarningShowsMinutesWithoutRepeatingTheTime() {
        long noon = PrayerWidgetData.timeAt("2026-12-20", "12:24");
        assertEquals("Öğle vaktine 2 dakika kaldı.", PrayerAlerts.notificationTitle(2, noon, 2));
        long sunrise = PrayerWidgetData.timeAt("2026-12-20", "06:27");
        assertEquals("Güneşin doğmasına 1 dakika kaldı.", PrayerAlerts.notificationTitle(1, sunrise, 1));
    }

    @Test
    public void offlineFirstRunCyclesThroughAllSourcedMessages() {
        Set<String> seen = new HashSet<>();
        List<String> empty = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            String message = PrayerAlertMessages.messageAt(empty, i);
            assertTrue(message.contains(" (") && message.endsWith(")"));
            assertTrue(seen.add(message));
        }
        assertEquals(PrayerAlertMessages.messageAt(empty, 0), PrayerAlertMessages.messageAt(empty, 20));
    }

    @Test
    public void usesEntireBatchFromAllFourSourcesAndKeepsReferences() throws JSONException {
        JSONArray rows = new JSONArray();
        String[] sources = { "ayet", "hadis", "dua", "vecize" };
        for (int i = 0; i < 120; i++) {
            String source = sources[i % sources.length];
            rows.put(new JSONObject().put("source", source).put("message", source + " " + i + " (Kaynak)"));
        }
        List<String> messages = new ArrayList<>();
        assertTrue(PrayerAlertMessages.refillList(messages, 3, rows));
        assertEquals(120, messages.size());
        for (int i = 0; i < 120; i++) {
            assertEquals(rows.getJSONObject(i).getString("message"), PrayerAlertMessages.messageAt(messages, i));
        }
        assertEquals("vecize 119 (Kaynak)", PrayerAlertMessages.messageAt(messages, 119));
        assertEquals(messages.get(0), PrayerAlertMessages.messageAt(messages, 120));
    }

    @Test
    public void refillRetainsUnreadMessagesAndSkipsDuplicatesAndInvalidRows() throws JSONException {
        List<String> messages = new ArrayList<>(Arrays.asList("Önceki", "Sıradaki"));
        JSONArray rows = new JSONArray()
            .put(new JSONObject().put("message", "Önceki"))
            .put(new JSONObject().put("message", " Sıradaki "))
            .put(new JSONObject().put("message", " "))
            .put(new JSONObject().put("message", 123))
            .put(new JSONObject());
        assertFalse(PrayerAlertMessages.refillList(messages, 1, rows));
        assertEquals(Arrays.asList("Önceki", "Sıradaki"), messages);
        rows.put(new JSONObject().put("message", " Vecize (Sözler) "));
        rows.put(new JSONObject().put("message", "Vecize (Sözler)"));
        assertTrue(PrayerAlertMessages.refillList(messages, 1, rows));
        assertEquals(Arrays.asList("Sıradaki", "Vecize (Sözler)"), messages);
    }

    @Test
    public void newBatchAfterLongOfflinePeriodStartsWithFreshContent() throws JSONException {
        List<String> messages = new ArrayList<>(Arrays.asList("İlk", "İkinci"));
        assertEquals("İkinci", PrayerAlertMessages.messageAt(messages, 9));
        JSONArray rows = new JSONArray().put(new JSONObject().put("message", "Yeni"));
        assertTrue(PrayerAlertMessages.refillList(messages, 10, rows));
        assertEquals("Yeni", PrayerAlertMessages.messageAt(messages, 0));
    }
}
