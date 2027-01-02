package io.researchsuites.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Reminders. The pages work out what there is to remind of and hand over the whole list (src/lib/remind.js, through Phone); it is kept
 * here, in the folder Android leaves out of phone backups, and only the next one is given to Android's alarm clock. When it is
 * due, everything that is due is shown and the next one is set. After a restart of the phone and after an update Android has
 * forgotten the alarm; NoticeReceiver sets it again from the list.
 */
final class Remind {
    static final String FIRE = "io.researchsuites.app.REMIND";
    private static final String FILE = "remind.json", DAYS = "days", TIMERS = "timers", ABOUT = "about";
    private static final long LATE = 12 * 3600000L;          // a phone that was off: what is older than this is not news any more
    static final int MAX = 200;

    /** One thing: a morning's list, or a timer. */
    static final class Item {
        final String id, title, text, open;
        final long at;
        final boolean timer;

        Item(String id, long at, boolean timer, String title, String text, String open) {
            this.id = id;
            this.at = at;
            this.timer = timer;
            this.title = title;
            this.text = text;
            this.open = open;
        }
    }

    /* ---------------------------------------------------------------- the list: plain Java, tried without a phone */

    static List<Item> parse(String json) {
        List<Item> out = new ArrayList<Item>();
        Object all;
        try {
            all = MiniJson.parse(json == null ? "[]" : json);
        } catch (Exception e) {
            return out;
        }
        if (!(all instanceof List)) return out;
        for (Object o : (List<?>) all) {
            if (!(o instanceof Map) || out.size() >= MAX) continue;
            Map<?, ?> m = (Map<?, ?>) o;
            Object at = m.get("at");
            String id = str(m.get("id"), 80), title = str(m.get("title"), 200);
            if (!(at instanceof Number) || id.isEmpty() || title.isEmpty()) continue;
            out.add(new Item(id, ((Number) at).longValue(), "timer".equals(m.get("kind")), title, str(m.get("text"), 1500), page(str(m.get("open"), 400))));
        }
        Collections.sort(out, new Comparator<Item>() {
            @Override
            public int compare(Item a, Item b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; }
        });
        return out;
    }

    static String write(List<Item> list) throws IOException {
        List<Object> out = new ArrayList<Object>();
        for (Item i : list) {
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("id", i.id);
            m.put("at", Long.valueOf(i.at));
            m.put("kind", i.timer ? "timer" : "day");
            m.put("title", i.title);
            m.put("text", i.text);
            m.put("open", i.open);
            out.add(m);
        }
        return MiniJson.stringify(out);
    }

    /** What is due by now and still worth showing. */
    static List<Item> due(List<Item> list, long now) {
        List<Item> out = new ArrayList<Item>();
        for (Item i : list) if (i.at <= now && i.at > now - LATE) out.add(i);
        return out;
    }

    /** What is still to come. */
    static List<Item> ahead(List<Item> list, long now) {
        List<Item> out = new ArrayList<Item>();
        for (Item i : list) if (i.at > now) out.add(i);
        return out;
    }

    /** The new list, and with it what fell due a moment ago and has not been shown yet: the page leaves that out already. */
    static List<Item> join(List<Item> old, List<Item> now, long t) {
        List<Item> out = new ArrayList<Item>();
        for (Item i : old) if (i.at <= t && i.at > t - 60000) out.add(i);
        out.addAll(now);
        return out;
    }

    /** Only a page of our own. */
    static String page(String s) { return s.matches("[a-z-]+\\.html(\\?[^#\\s]*)?(#[a-z]*)?") ? s : ""; }

    private static String str(Object o, int max) {
        String s = o == null ? "" : String.valueOf(o).trim();
        return s.length() > max ? s.substring(0, max) : s;
    }

    /* ---------------------------------------------------------------- on the phone */

    private static File file(Context c) { return new File(c.getNoBackupFilesDir(), FILE); }

    private static List<Item> load(Context c) {
        File f = file(c);
        if (!f.isFile()) return new ArrayList<Item>();
        try {
            FileInputStream in = new FileInputStream(f);
            try {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] x = new byte[8192];
                int k;
                while ((k = in.read(x)) > 0) b.write(x, 0, k);
                return parse(new String(b.toByteArray(), "UTF-8"));
            } finally {
                in.close();
            }
        } catch (IOException e) {
            return new ArrayList<Item>();
        }
    }

    private static void store(Context c, List<Item> list) {
        File f = file(c), t = new File(f.getPath() + ".part");
        try {
            FileOutputStream out = new FileOutputStream(t);
            try {
                out.write(write(list).getBytes("UTF-8"));
            } finally {
                out.close();
            }
            if (!t.renameTo(f)) t.delete();
        } catch (IOException e) {
            t.delete();                                       // no room: the old list stays
        }
    }

    static synchronized void take(Context c, String json) {
        store(c, join(load(c), parse(json), System.currentTimeMillis()));
        set(c);
    }

    /** Shows what is due and sets the next one: when the alarm goes off, after a restart, after an update. */
    static synchronized void run(Context c) {
        List<Item> all = load(c);
        long now = System.currentTimeMillis() + 2000;
        List<Item> due = due(all, now);
        store(c, ahead(all, now));
        for (Item i : due) show(c, i.id, i.timer ? TIMERS : DAYS, i.title, i.text, i.open);
        set(c);
    }

    private static void set(Context c) {
        AlarmManager a = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (a == null) return;
        Intent i = new Intent(c, NoticeReceiver.class).setAction(FIRE);
        PendingIntent p = PendingIntent.getBroadcast(c, 1, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        List<Item> all = load(c);
        a.cancel(p);
        if (all.isEmpty() || !allowed(c)) return;
        Item n = all.get(0);
        try {
            if (Build.VERSION.SDK_INT >= 31 && !a.canScheduleExactAlarms()) a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, n.at, p);
            /* a phone that lies still saves power and lets ordinary alarms wait; the one of an alarm clock it keeps to the minute */
            else if (n.timer) a.setAlarmClock(new AlarmManager.AlarmClockInfo(n.at, tap(c, n.id, n.open)), p);
            else a.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, n.at, p);
        } catch (SecurityException e) {
            a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, n.at, p);
        }
    }

    static boolean allowed(Context c) {
        NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        return m != null && m.areNotificationsEnabled();
    }

    private static PendingIntent tap(Context c, String id, String open) {
        Intent i = new Intent(c, NoticeActivity.class).setAction("open:" + id).putExtra(NoticeActivity.OPEN, open);
        return PendingIntent.getActivity(c, 2, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void updated(Context c, String version) { show(c, "updated", ABOUT, "SciAscent " + version + " is installed", "Tap to open it.", ""); }

    private static void show(Context c, String id, String channel, String title, String text, String open) {
        NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (m == null || !m.areNotificationsEnabled()) return;
        channels(m);
        int icon = c.getResources().getIdentifier("ic_control_center_mono", "mipmap", c.getPackageName());
        Notification.Builder b = new Notification.Builder(c, channel).setSmallIcon(icon != 0 ? icon : android.R.drawable.ic_popup_reminder)
                .setContentTitle(title).setContentIntent(tap(c, id, open)).setAutoCancel(true).setShowWhen(true).setColor(0xFFC9B6EF)
                .setCategory(channel.equals(TIMERS) ? Notification.CATEGORY_ALARM : Notification.CATEGORY_REMINDER);
        if (!text.isEmpty()) b.setContentText(text.replace('\n', ' ')).setStyle(new Notification.BigTextStyle().bigText(text));
        /* on the lock screen only that there is something, if the person hides what is private there */
        b.setVisibility(Notification.VISIBILITY_PRIVATE);
        m.notify(id, 7, b.build());
    }

    private static void channels(NotificationManager m) {
        if (m.getNotificationChannel(TIMERS) != null) return;
        NotificationChannel t = new NotificationChannel(TIMERS, "Protocol timers", NotificationManager.IMPORTANCE_HIGH);
        t.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        t.enableVibration(true);
        t.setVibrationPattern(new long[] {0, 400, 200, 400, 200, 400});
        m.createNotificationChannel(new NotificationChannel(DAYS, "To-dos and deadlines", NotificationManager.IMPORTANCE_DEFAULT));
        m.createNotificationChannel(new NotificationChannel(ABOUT, "New versions", NotificationManager.IMPORTANCE_LOW));
        m.createNotificationChannel(t);
    }

    private Remind() { }
}
