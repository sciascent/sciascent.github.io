package io.researchsuites.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Small secrets of the pages, for now the key for GitHub, in the app's no-backup folder. Android copies an app's files and
 * the browser storage of its pages to the owner's cloud backup; what is in this folder stays on the phone.
 *
 *   GET  /api/keep?name=github                       {"ok": true, "value": "..."}, empty if there is none
 *   POST /api/keep?name=github   X-Keep: the value   keeps it; X-Keep: - forgets it
 *
 * The value travels in a header because the local server takes a body only for backups, and because another site cannot
 * send that header. Host name and session token are checked by LocalServer before it gets here. Pure Java.
 */
final class Keep {
    /** set when the app starts */
    static volatile File dir;

    static synchronized Inbox.Answer answer(String method, String query, String value) throws IOException {
        String q = query == null ? "" : query;
        if (dir == null || !q.matches("name=[a-z][a-z0-9-]{0,31}")) return say(404, "error", "not found");
        File f = new File(dir, "keep-" + q.substring(5));
        if ("GET".equals(method)) return say(200, "value", f.isFile() ? read(f) : "");
        if (!"POST".equals(method)) return say(405, "error", "method not allowed");
        String v = value == null ? "" : value.trim();
        if (v.isEmpty() || v.length() > 4000 || !v.matches("[\\x21-\\x7e]+")) return say(400, "error", "nothing to keep");
        if (v.equals("-")) {
            if (f.exists() && !f.delete()) return say(500, "error", "could not forget it");
            return say(200, "value", "");
        }
        if (!dir.isDirectory() && !dir.mkdirs()) return say(500, "error", "no place for it");
        File tmp = new File(dir, f.getName() + ".part");
        OutputStream out = new FileOutputStream(tmp);
        try {
            out.write(v.getBytes("US-ASCII"));
        } finally {
            out.close();
        }
        if (!tmp.renameTo(f)) { tmp.delete(); return say(500, "error", "could not keep it"); }
        return say(200, "value", "");
    }

    private static String read(File f) throws IOException {
        InputStream in = new FileInputStream(f);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[4096];
            int k;
            while ((k = in.read(b)) > 0) out.write(b, 0, k);
            return new String(out.toByteArray(), "US-ASCII");
        } finally {
            in.close();
        }
    }

    private static Inbox.Answer say(int code, String key, String value) throws IOException {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("ok", Boolean.valueOf(code == 200));
        m.put(key, value);
        return new Inbox.Answer(code, "application/json; charset=utf-8", MiniJson.stringify(m).getBytes("UTF-8"));
    }

    private Keep() { }
}
