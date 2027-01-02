package io.researchsuites.app;

import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * window.SuitesPhone, beside the older SuitesAndroid (Bridge): what the phone does by itself, reminders and updates.
 *
 *   info()                  {sdk, notify: may it show notifications}
 *   askNotify()             asks the person for that (Android 13 and newer; earlier ones allow it from the start)
 *   settings()              the page of Android's settings where it is changed
 *   remind(json)            the whole list of reminders, see Remind
 *   update(version, sha256, bytes), updating()     see Updater
 */
final class Phone {
    private final WebActivity act;

    Phone(WebActivity a) { act = a; }

    @JavascriptInterface
    public String info() throws IOException {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("sdk", Integer.valueOf(Build.VERSION.SDK_INT));
        m.put("notify", Boolean.valueOf(Remind.allowed(act)));
        return MiniJson.stringify(m);
    }

    @JavascriptInterface
    public void askNotify() {
        if (Build.VERSION.SDK_INT < 33) { settings(); return; }
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() { act.requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 4103); }
        });
    }

    @JavascriptInterface
    public void settings() {
        final Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, act.getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    act.startActivity(i);
                } catch (RuntimeException e) {
                    act.toast("Open Android's settings, Apps, SciAscent, Notifications");
                }
            }
        });
    }

    @JavascriptInterface
    public void remind(String json) { Remind.take(ctx(), json); }

    @JavascriptInterface
    public void update(String version, String sha256, String bytes) {
        long n = 0;
        try {
            n = Long.parseLong(bytes);
        } catch (NumberFormatException e) {
            /* only the bar needs it */
        }
        Updater.start(ctx(), version, sha256, n);
    }

    @JavascriptInterface
    public String updating() throws IOException { return Updater.say(); }

    private Context ctx() { return act.getApplicationContext(); }
}
