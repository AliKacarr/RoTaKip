package net.rotakip.app;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class PrayerWidgetRendererTest {
    private static final long MINUTE = 60_000L;

    @Test
    public void redrawsWhenTheRemainingMinuteChanges() {
        assertEquals(20_300L, PrayerWidgetRenderer.minuteDelay(35 * MINUTE + 20_000L, false));
        assertEquals(MINUTE + 300L, PrayerWidgetRenderer.minuteDelay(35 * MINUTE, false));
        assertEquals(5_300L, PrayerWidgetRenderer.minuteDelay(5_000L, false));
    }

    @Test
    public void limitedQuotaRedrawsEveryTenMinutesButNeverSkipsThePrayerTime() {
        assertEquals(9 * MINUTE + 20_300L, PrayerWidgetRenderer.minuteDelay(35 * MINUTE + 20_000L, true));
        assertEquals(4 * MINUTE + 20_300L, PrayerWidgetRenderer.minuteDelay(4 * MINUTE + 20_000L, true));
        assertEquals(5_300L, PrayerWidgetRenderer.minuteDelay(5_000L, true));
    }
}
