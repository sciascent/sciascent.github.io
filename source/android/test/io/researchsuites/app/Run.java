package io.researchsuites.app;

import android.content.ContentResolver;
import android.content.Context;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.*;

/** Runs the app's own Android code (from its classes.dex) on a computer, with the few Android classes beside this one.
 *  Started by tests/test_android.py: Run CASE FOLDER SITE [SDK] */
public final class Run {
    static int bad = 0;
    static File top, store, phone;
    static void ok(String name, boolean c, Object info) { System.out.println((c ? "ok   " : "FAIL ") + name + (c ? "" : "  " + info)); if (!c) bad++; }
    static void put(File f, String t) throws IOException { f.getParentFile().mkdirs(); Files.write(f.toPath(), t.getBytes(StandardCharsets.UTF_8)); }
    static String get(File f) throws IOException { return f.isFile() ? new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8) : null; }
    static List<String> ls(String d) { String[] n = new File(phone, d).list(); List<String> l = new ArrayList<String>(); if (n != null) for (String x : n) if (new File(new File(phone, d), x).isFile()) l.add(x); Collections.sort(l); return l; }

    static String token;
    static String[] http(String method, String path, String body, String... head) throws IOException {
        Socket s = new Socket("127.0.0.1", 38765); s.setSoTimeout(5000); StringBuilder b = new StringBuilder(method + " " + path + " HTTP/1.1\r\n"); boolean host = false, cookie = false;
        for (String h : head) { if (h.startsWith("Host:")) host = true; if (h.startsWith("Cookie:")) cookie = true; b.append(h).append("\r\n"); }
        if (!host) b.append("Host: 127.0.0.1:38765\r\n"); if (!cookie) b.append("Cookie: suites_token=" + token + "\r\n");
        byte[] B = body == null ? new byte[0] : body.getBytes(StandardCharsets.UTF_8); if (B.length > 0) b.append("Content-Length: " + B.length + "\r\n"); b.append("\r\n");
        s.getOutputStream().write(b.toString().getBytes(StandardCharsets.UTF_8)); s.getOutputStream().write(B); s.getOutputStream().flush();
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] k = new byte[8192]; int n; while ((n = s.getInputStream().read(k)) > 0) o.write(k, 0, n); s.close();
        String t = new String(o.toByteArray(), StandardCharsets.UTF_8); int i = t.indexOf("\r\n\r\n"); return new String[] {t.split(" ")[1], t.substring(i + 4)};
    }
    static String save(String app, String text) throws IOException { return http("POST", "/api/backup/save", "{\"suite\":\"lab-notebook\",\"app\":\"" + app + "\",\"tag\":\"\",\"payload\":{\"t\":\"" + text + "\"}}")[1]; }
    static String name(String app) { return BackupStore.today() + "_lab-notebook_" + app + ".json"; }

    /** Reminders and updates: everything of them that is plain Java. */
    static void notices() throws Exception {
        long h = 3600000L, now = 1800000000000L; String P = "lab-notebook.html?f=1#deadlines";
        List<Remind.Item> l = Remind.parse("[{\"id\":\"b\",\"at\":" + (now + h) + ",\"kind\":\"timer\",\"title\":\"Timer\",\"text\":\"x\",\"open\":\"lab-notebook.html#protocols\"},{\"id\":\"a\",\"at\":" + (now - h) + ",\"kind\":\"day\",\"title\":\"Caf\u00e9 \\u2026\",\"text\":\"a\\nb\",\"open\":\"" + P + "\"},{\"id\":\"old\",\"at\":" + (now - 13 * h) + ",\"title\":\"Yesterday\"},{\"id\":\"\",\"at\":1,\"title\":\"no name\"},{\"id\":\"q\",\"title\":\"no time\"},7]");
        ok("reminders: read in the order of time, what is not one is left out", l.size() == 3 && l.get(0).id.equals("old") && l.get(2).timer && !l.get(1).timer && l.get(1).open.equals(P), l.size());
        List<Remind.Item> due = Remind.due(l, now), ahead = Remind.ahead(l, now);
        ok("reminders: an hour late is shown, half a day late is not, the rest waits", due.size() == 1 && due.get(0).id.equals("a") && ahead.size() == 1 && ahead.get(0).id.equals("b"), due.size() + " " + ahead.size());
        List<Remind.Item> back = Remind.parse(Remind.write(l)); ok("reminders: written and read again they are the same", back.size() == 3 && back.get(1).title.equals(l.get(1).title) && back.get(1).text.equals("a\nb") && back.get(2).at == l.get(2).at, Remind.write(l));
        ok("reminders: a new list does not lose what fell due this minute", Remind.join(Remind.parse("[{\"id\":\"z\",\"at\":" + (now - 5000) + ",\"title\":\"t\"},{\"id\":\"y\",\"at\":" + (now + 5000) + ",\"title\":\"t\"}]"), ahead, now).size() == 2, "");
        StringBuilder b = new StringBuilder("["); for (int i = 0; i < 1000; i++) b.append(i > 0 ? "," : "").append("{\"id\":\"i" + i + "\",\"at\":" + (now + i) + ",\"title\":\"t\"}"); ok("reminders: not without end", Remind.parse(b + "]").size() == Remind.MAX, "");
        ok("reminders: rubbish is an empty list", Remind.parse("{").isEmpty() && Remind.parse("null").isEmpty() && Remind.parse(null).isEmpty(), "");
        ok("reminders: they open pages of the app and nothing else", Remind.page("https://evil.example/").isEmpty() && Remind.page("javascript:alert(1)").isEmpty() && Remind.page("../x.html").isEmpty() && Remind.page("lab-notebook.html#protocols").length() > 0 && Remind.page(P).equals(P), "");
        String sha = new String(new char[64]).replace('\0', 'a');
        ok("update: the address is made from the version only", Updater.url("5.11.0").equals("https://github.com/sciascent/sciascent.github.io/releases/download/v5.11.0/SciAscent.apk") && Updater.good("5.11.0", sha) && !Updater.good("5.11.0/../../x", sha) && !Updater.good("", sha) && !Updater.good("5.11.0", "abc") && !Updater.good(null, null), "");
        ok("update: and only GitHub is asked", Updater.known("github.com") && Updater.known("release-assets.githubusercontent.com") && Updater.known("objects.githubusercontent.com") && !Updater.known("github.com.evil.example") && !Updater.known("evilgithubusercontent.com") && !Updater.known(null), "");
    }

    public static void main(String[] a) throws Exception {
        top = new File(a[1]); phone = new File(top, "phone"); phone.mkdirs(); store = new File(top, "data/files/backups");
        Context.data = new File(top, "data"); ContentResolver.root = phone; android.content.res.AssetManager.root = new File(a[2]).getParentFile();
        if (a.length > 3) android.os.Build.VERSION.SDK_INT = Integer.parseInt(a[3]);
        String D = "Documents/SciAscent", O = "Download/SciAscent/backups"; String c = a[0];
        if (c.equals("notices")) { notices(); System.exit(bad > 0 ? 1 : 0); }
        SuitesApp app = new SuitesApp();

        if (c.equals("moving")) {                /* what a phone with an earlier version looks like */
            DownloadsMirror old = new DownloadsMirror(app, "backups"); BackupStore s = new BackupStore(store, 60, old);
            s.save("lab-notebook", "ideas", "", "{\"v\":1}".getBytes()); s.save("photos", "p1", "", "{\"v\":2}".getBytes());
            put(new File(store, "2026-11-01_lab-notebook_ideas.json"), "{\"v\":0}"); old.write("2026-11-01_lab-notebook_ideas.json", "{\"v\":0}".getBytes());
            put(new File(phone, O + "/2025-01-01_lab-notebook_ideas.json"), "from an earlier installation"); put(new File(phone, "Download/SciAscent/plot.png"), "a plot");
        }
        if (c.equals("home") || c.equals("downloads")) { ContentResolver.closed.add("Documents"); if (android.os.Build.VERSION.SDK_INT < 29) put(new File(phone, "Documents"), "in the way"); }
        if (c.equals("downloads")) { put(new File(phone, "SciAscent"), "in the way"); put(new File(store, "2026-11-01_lab-notebook_ideas.json"), "{}"); }
        if (c.equals("taken")) put(new File(phone, D + "/" + name("ideas")), "from an earlier installation");

        app.onCreate(); token = app.token(); if (app.startError() != null) { System.out.println("FAIL the server did not start: " + app.startError()); System.exit(1); }
        String dir = http("GET", "/api/backup/ping", null)[1];
        ok(c + ": the pages are served", http("GET", "/control-center.html", null)[1].contains("SciAscent"), "no page");

        if (c.equals("plain") || c.equals("old-android")) {
            ok(c + ": the page is told where", dir.contains("\"dir\":\"Documents/SciAscent\""), dir);
            save("ideas", "one"); ok(c + ": the folder is made and the file is in it", get(new File(phone, D + "/" + name("ideas"))).contains("one"), ls(D));
            save("ideas", "two"); ok(c + ": a later change replaces the day's file", ls(D).size() == 1 && get(new File(phone, D + "/" + name("ideas"))).contains("two"), ls(D));
            ok(c + ": the app has its own copy", get(new File(store, name("ideas"))).contains("two"), "none"); ok(c + ": nothing goes to Download any more", !new File(phone, "Download").exists(), ls(O));
            new File(phone, D + "/" + name("ideas")).delete(); save("ideas", "three"); ok(c + ": deleted by hand, it is made again", get(new File(phone, D + "/" + name("ideas"))).contains("three"), ls(D));
            for (int i = 1; i <= 70; i++) { String n = String.format("2026-%02d-%02d_lab-notebook_many.json", 1 + i / 28, 1 + i % 28); put(new File(store, n), "{}"); }
            save("many", "x"); ok(c + ": the last 60 stay in the app", store.list().length == 61, store.list().length);
        }
        if (c.equals("prune")) {
            BackupStore s = new BackupStore(store, 3, BackupFolder.open(app)); BackupFolder f = BackupFolder.open(app);
            for (int i = 1; i <= 5; i++) { String n = "2026-01-0" + i + "_lab-notebook_many.json"; put(new File(store, n), "{}"); f.write(n, "{}".getBytes()); }
            s.save("lab-notebook", "many", "", "{}".getBytes()); ok("prune: old copies leave Documents too", ls(D).size() == 3 && ls(D).get(0).startsWith("2026-01-04"), ls(D));
        }
        if (c.equals("moving")) {
            for (int i = 0; i < 100 && !new File(top, "data/files/backups-in-documents").exists(); i++) Thread.sleep(50);
            ok("moving: every backup the app has is in Documents", ls(D).size() == 3 && get(new File(phone, D + "/2026-11-01_lab-notebook_ideas.json")).equals("{\"v\":0}"), ls(D));
            ok("moving: its old copies are gone, files that are not its own are left alone", ls(O).equals(Arrays.asList("2025-01-01_lab-notebook_ideas.json")) && ls("Download/SciAscent").equals(Arrays.asList("plot.png")), ls(O));
            ok("moving: done once", new File(top, "data/files/backups-in-documents").exists(), "no mark"); new File(phone, D + "/2026-11-01_lab-notebook_ideas.json").delete();
            BackupFolder.open(app).settle(new BackupStore(store, 60, null)); Thread.sleep(200); ok("moving: and not again", ls(D).size() == 2, ls(D));
        }
        if (c.equals("home")) {
            save("ideas", "one"); ok("home: without Documents it goes to SciAscent in the home folder", get(new File(phone, "SciAscent/" + name("ideas"))).contains("one") && ls(O).isEmpty(), ls("SciAscent"));
            dir = http("GET", "/api/backup/ping", null)[1]; ok("home: and the page says so", dir.contains("SciAscent in the home folder"), dir);
        }
        if (c.equals("downloads")) {
            save("ideas", "one"); boolean m = android.os.Build.VERSION.SDK_INT >= 29; File f = m ? new File(phone, O + "/" + name("ideas")) : new File(top, "data/external/SciAscent/backups/" + name("ideas"));
            ok("downloads: with neither, where it went before", get(f) != null && get(f).contains("one"), ls(O)); dir = http("GET", "/api/backup/ping", null)[1]; ok("downloads: and the page says so", dir.contains("SciAscent/backups"), dir);
            Thread.sleep(300); ok("downloads: the move waits for a better day", !new File(top, "data/files/backups-in-documents").exists(), "marked");
        }
        if (c.equals("taken")) {
            save("ideas", "one"); save("ideas", "two"); ok("taken: a file of an earlier installation is not overwritten, and there is one new one, not many", ls(D).size() == 2 && "from an earlier installation".equals(get(new File(phone, D + "/" + name("ideas")))), ls(D));
        }
        if (c.equals("keep")) {
            String K = "/api/keep?name=github"; ok("keep: empty at first", http("GET", K, null)[1].contains("\"value\":\"\""), http("GET", K, null)[1]);
            ok("keep: kept", http("POST", K, null, "X-Keep: ghp_abc_DEF9")[0].equals("200") && http("GET", K, null)[1].contains("ghp_abc_DEF9"), http("GET", K, null)[1]);
            ok("keep: in the folder Android leaves out of phone backups, and nowhere else", "ghp_abc_DEF9".equals(get(new File(top, "data/no_backup/keep-github"))) && !new File(top, "data/files").toString().isEmpty() && new File(top, "data/files").list().length <= 2, Arrays.toString(new File(top, "data/files").list()));
            ok("keep: not without the session", http("GET", K, null, "Cookie: suites_token=x")[0].equals("403"), "let in"); ok("keep: not under another host name", http("GET", K, null, "Host: evil.example")[0].equals("403"), "let in");
            ok("keep: a POST without the header changes nothing", http("POST", K, null)[0].equals("400") && http("GET", K, null)[1].contains("ghp_abc_DEF9"), "changed"); ok("keep: no odd names", http("GET", "/api/keep?name=../x", null)[0].equals("404") && http("POST", "/api/keep?name=a/b", null, "X-Keep: x")[0].equals("404"), "accepted");
            http("POST", K, null, "X-Keep: -"); ok("keep: forgotten", !new File(top, "data/no_backup/keep-github").exists() && http("GET", K, null)[1].contains("\"value\":\"\""), "still there");
            ok("keep: the inbox still answers", http("GET", "/api/inbox", null)[1].contains("\"ok\""), http("GET", "/api/inbox", null)[1]);
        }
        if (c.equals("asking")) {
            android.app.Activity w = new android.app.Activity(); BackupFolder.ask(w); boolean m = android.os.Build.VERSION.SDK_INT >= 29;
            ok("asking: Android " + (m ? "10 and later is asked nothing" : "9 is asked for storage"), m ? w.asked == null : w.asked != null && w.asked[0].endsWith("WRITE_EXTERNAL_STORAGE"), Arrays.toString(w.asked)); w.asked = null; BackupFolder.ask(w); ok("asking: once", w.asked == null, "again");
        }
        if (c.equals("serve")) { System.out.println("token " + token); System.out.flush(); Thread.sleep(3600000L); }
        System.exit(bad > 0 ? 1 : 0);
    }
}
