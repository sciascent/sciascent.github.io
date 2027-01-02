package io.researchsuites.app;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * A newer version, when the person asks for it (src/lib/update.js): fetched from the releases of the project, compared with its
 * fingerprint, and handed to Android, which asks the person and then replaces the app. Android refuses a file that does not carry
 * the key of the app that is installed, whoever made it and wherever it came from.
 *
 * The address is made here and only from a version number, so a page cannot have anything else installed.
 */
final class Updater {
    static final String STATUS = "io.researchsuites.app.UPDATE";
    static final String BASE = "https://github.com/sciascent/sciascent.github.io/releases/download/";
    private static final long MAX = 200L * 1024 * 1024;

    private static volatile String state = "", why = "";
    private static volatile double part;
    private static Thread work;

    static String url(String version) { return BASE + "v" + version + "/SciAscent.apk"; }

    static boolean good(String version, String sha) { return version != null && version.matches("\\d{1,4}(\\.\\d{1,4}){1,3}") && sha != null && sha.matches("[0-9a-f]{64}"); }

    /** GitHub passes the download on to its store of files. */
    static boolean known(String host) { return host != null && (host.equals("github.com") || host.endsWith(".githubusercontent.com") || BASE.contains("//" + host + "/") || BASE.contains("//" + host + ":")); }

    static String say() throws IOException {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("state", state);
        m.put("part", Double.valueOf(part));
        m.put("why", why);
        return MiniJson.stringify(m);
    }

    private static void fail(String t) { why = t; state = "failed"; }

    static synchronized void start(final Context c, final String version, final String sha, final long size) {
        if (work != null && work.isAlive()) return;
        part = 0;
        why = "";
        if (!good(version, sha)) { fail("That is not a version of SciAscent."); return; }
        state = "loading";
        work = new Thread(new Runnable() {
            @Override
            public void run() {
                File f = new File(c.getCacheDir(), "update.apk");
                try {
                    String got = fetch(url(version), f, size);
                    if (!got.equals(sha)) { fail("The file did not arrive whole. Try again."); return; }
                    c.getSharedPreferences("update", 0).edit().putString("to", version).apply();
                    install(c, f);
                } catch (IOException e) {
                    fail("No connection to GitHub, or it broke off. Try again.");
                } catch (RuntimeException e) {
                    fail("Android did not take it: " + e.getMessage());
                } finally {
                    f.delete();
                }
            }
        }, "update");
        work.start();
    }

    private static String fetch(String from, File to, long size) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(from).openConnection();
        h.setConnectTimeout(20000);
        h.setReadTimeout(30000);
        try {
            if (h.getResponseCode() != 200 || !known(h.getURL().getHost())) throw new IOException("answer " + h.getResponseCode());
            long all = h.getContentLength() > 0 ? h.getContentLength() : size, n = 0;
            MessageDigest d;
            try {
                d = MessageDigest.getInstance("SHA-256");
            } catch (java.security.NoSuchAlgorithmException e) {
                throw new IOException(e);
            }
            InputStream in = h.getInputStream();
            OutputStream out = new FileOutputStream(to);
            try {
                byte[] b = new byte[65536];
                int k;
                while ((k = in.read(b)) > 0) {
                    out.write(b, 0, k);
                    d.update(b, 0, k);
                    n += k;
                    if (n > MAX) throw new IOException("too large");
                    part = all > 0 ? Math.min(1.0, (double) n / all) : 0;
                }
            } finally {
                out.close();
                in.close();
            }
            StringBuilder s = new StringBuilder();
            for (byte x : d.digest()) s.append(Character.forDigit((x >> 4) & 15, 16)).append(Character.forDigit(x & 15, 16));
            return s.toString();
        } finally {
            h.disconnect();
        }
    }

    private static void install(Context c, File f) throws IOException {
        PackageInstaller p = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams s = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        s.setAppPackageName(c.getPackageName());
        s.setSize(f.length());
        int id = p.createSession(s);
        PackageInstaller.Session to = p.openSession(id);
        boolean done = false;
        try {
            InputStream in = new FileInputStream(f);
            OutputStream out = to.openWrite("SciAscent", 0, f.length());
            try {
                byte[] b = new byte[65536];
                int k;
                while ((k = in.read(b)) > 0) out.write(b, 0, k);
                to.fsync(out);
            } finally {
                out.close();
                in.close();
            }
            /* Android adds to this what it has to say, so it cannot be immutable; it is for this app's own receiver only */
            Intent i = new Intent(c, NoticeReceiver.class).setAction(STATUS);
            PendingIntent back = PendingIntent.getBroadcast(c, 3, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
            to.commit(back.getIntentSender());
            done = true;
        } finally {
            if (!done) to.abandon();
            to.close();
        }
    }

    /** NoticeReceiver: Android wants to ask the person, or says how it ended. */
    static void status(Context c, Intent in) {
        int s = in.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Object o = in.getParcelableExtra(Intent.EXTRA_INTENT);
            state = "asking";
            if (o instanceof Intent) try {
                c.startActivity(((Intent) o).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return;
            } catch (RuntimeException e) {
                /* below */
            }
            fail("Android could not ask for it.");
            return;
        }
        if (s == PackageInstaller.STATUS_SUCCESS) { state = "done"; return; }
        c.getSharedPreferences("update", 0).edit().remove("to").apply();
        if (s == PackageInstaller.STATUS_FAILURE_ABORTED) fail("It was not installed. Press Update to try again.");
        else if (s == PackageInstaller.STATUS_FAILURE_STORAGE) fail("There is not enough free space on this phone.");
        else if (s == PackageInstaller.STATUS_FAILURE_BLOCKED) fail("Android or a security app on this phone blocked it.");
        else {
            String t = in.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            fail("Android did not install it" + (t == null || t.isEmpty() ? "." : ": " + t));
        }
    }

    /** The new version is there. It was closed for that, so a note leads back to it. */
    static void arrived(Context c) {
        SharedPreferences p = c.getSharedPreferences("update", 0);
        String to = p.getString("to", "");
        if (to.isEmpty()) return;
        p.edit().remove("to").apply();
        Remind.updated(c, to);
    }

    private Updater() { }
}
