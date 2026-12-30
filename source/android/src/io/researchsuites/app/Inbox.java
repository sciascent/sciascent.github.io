package io.researchsuites.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * What another app shared, on its way to Main.
 *
 * ShareActivity writes one share into its own folder under files/inbox (the pictures first, meta.json last, so a
 * half-written share is never seen). The page then asks the local server for it, on the same terms as every other
 * /api/ address (host name and session token checked by LocalServer before it gets here):
 *
 *   GET  /api/inbox          {"ok": true, "id": "...", "text": "...", "subject": "...", "files": [{"name", "type", "bytes"}]}
 *                            with an empty id when nothing is waiting
 *   GET  /api/inbox/0        the first picture, and so on
 *   POST /api/inbox/done     forgets the share named by ?id=
 *
 * Pure Java, so it runs (and is tested) outside Android too.
 */
final class Inbox {
    static final int MAX_FILES = 10;
    static final int MAX_FILE = 30 * 1024 * 1024;
    static final int MAX_TEXT = 200000;
    static final String[] TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp", "image/heic", "image/heif", "image/avif"};

    final File dir;
    private final String id;
    private final File into;
    private final List<Object> files = new ArrayList<Object>();
    private String text = "";
    private String subject = "";

    /** A new share, to be filled with say() and add() and finished with close(). */
    Inbox(File dir, long now) throws IOException {
        this.dir = dir;
        this.id = Long.toString(now);
        this.into = new File(dir, id);
        if (!into.isDirectory() && !into.mkdirs()) throw new IOException("could not make " + into);
    }

    String id() { return id; }

    boolean isEmpty() { return files.isEmpty() && text.isEmpty() && subject.isEmpty(); }

    void say(CharSequence t, CharSequence s) {
        text = cut(t, MAX_TEXT);
        subject = cut(s, 1000);
    }

    private static String cut(CharSequence s, int n) {
        String t = s == null ? "" : s.toString().trim();
        return t.length() > n ? t.substring(0, n) : t;
    }

    /** Copies one picture; false if it is not a picture, too large, or one too many. */
    boolean add(String name, String type, InputStream in) throws IOException {
        if (files.size() >= MAX_FILES || in == null || known(type) == null) return false;
        File f = new File(into, Integer.toString(files.size()));
        long n = 0;
        boolean whole = false;
        OutputStream out = new FileOutputStream(f);
        try {
            byte[] b = new byte[65536];
            int k;
            while ((k = in.read(b)) > 0) {
                n += k;
                if (n > MAX_FILE) break;
                out.write(b, 0, k);
            }
            whole = n > 0 && n <= MAX_FILE;
        } finally {
            out.close();
            if (!whole) f.delete();
        }
        if (!whole) return false;
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("name", cut(name, 200));
        m.put("type", known(type));
        m.put("bytes", Long.valueOf(n));
        files.add(m);
        return true;
    }

    private static String known(String type) {
        String t = type == null ? "" : type.toLowerCase(java.util.Locale.ROOT).trim();
        if (t.equals("image/jpg") || t.equals("image/*")) return "image/jpeg";
        for (String k : TYPES) if (k.equals(t)) return k;
        return null;
    }

    /** Makes the share visible to the page and drops older ones. */
    void close() throws IOException {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("ok", Boolean.TRUE);
        m.put("id", id);
        m.put("text", text);
        m.put("subject", subject);
        m.put("files", files);
        File tmp = new File(into, "meta.tmp");
        OutputStream out = new FileOutputStream(tmp);
        try {
            out.write(MiniJson.stringify(m).getBytes("UTF-8"));
        } finally {
            out.close();
        }
        if (!tmp.renameTo(new File(into, "meta.json"))) throw new IOException("could not finish the share");
        sweep(dir, id);
    }

    void discard() { drop(into); }

    // ------------------------------------------------------------------ the page's side

    /** An answer for LocalServer to send. */
    static final class Answer {
        final int status;
        final String type;
        final byte[] body;

        Answer(int status, String type, byte[] body) {
            this.status = status;
            this.type = type;
            this.body = body;
        }
    }

    /** path starts with /api/inbox; backups is the backup folder, the inbox lies beside it. */
    static Answer answer(String method, String path, String query, File backups) throws IOException {
        File dir = new File(backups.getParentFile(), "inbox");
        String p = path.substring("/api/inbox".length());
        File now = newest(dir);
        if (p.isEmpty() || p.equals("/")) {
            if (!"GET".equals(method)) return say(405, "error", "method not allowed");
            if (now == null) return say(200, "id", "");
            return new Answer(200, JSON, read(new File(now, "meta.json")));
        }
        if (p.equals("/done")) {
            if (!"POST".equals(method)) return say(405, "error", "method not allowed");
            /* only the share the page has seen: another may have come in since */
            String q = query == null ? "" : query;
            if (q.matches("id=[0-9]{1,18}")) drop(new File(dir, q.substring(3)));
            return say(200, "id", "");
        }
        if (now != null && "GET".equals(method) && p.matches("/[0-9]")) {
            File f = new File(now, p.substring(1));
            /* the page knows the type from the list; sent as plain bytes it can never be shown as a page */
            if (f.isFile()) return new Answer(200, "application/octet-stream", read(f));
        }
        return say(404, "error", "not found");
    }

    private static final String JSON = "application/json; charset=utf-8";

    private static Answer say(int code, String key, String value) throws IOException {
        Map<String, Object> m = new HashMap<String, Object>();
        m.put("ok", Boolean.valueOf(code == 200));
        m.put(key, value);
        return new Answer(code, JSON, MiniJson.stringify(m).getBytes("UTF-8"));
    }

    private static File newest(File dir) {
        String[] names = dir.list();
        File best = null;
        long t = -1;
        if (names != null) for (String n : names) {
            if (!n.matches("[0-9]{1,18}") || !new File(new File(dir, n), "meta.json").isFile()) continue;
            long v = Long.parseLong(n);
            if (v > t) { t = v; best = new File(dir, n); }
        }
        return best;
    }

    static void sweep(File dir, String keep) {
        String[] names = dir.list();
        if (names != null) for (String n : names) if (!n.equals(keep)) drop(new File(dir, n));
    }

    private static void drop(File d) {
        File[] in = d.listFiles();
        if (in != null) for (File f : in) f.delete();
        d.delete();
    }

    private static byte[] read(File f) throws IOException {
        InputStream in = new FileInputStream(f);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream((int) Math.max(1024, f.length()));
            byte[] b = new byte[65536];
            int k;
            while ((k = in.read(b)) > 0) out.write(b, 0, k);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }
}
