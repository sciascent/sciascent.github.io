package android.content;
import android.database.Cursor;
import android.net.Uri;
import java.io.*;
import java.util.*;
/** The part of Android's MediaStore the app uses, on a folder: files of one's own only, Documents and Download only, and
 *  another name when the wanted one is taken. */
public class ContentResolver {
    public static File root;                     // the phone's shared storage
    public static final Set<String> closed = new HashSet<String>();
    static final class Row { String dir, name; int pending; }
    final Map<Long, Row> rows = new TreeMap<Long, Row>();
    long next = 1;

    File file(Row r) { return new File(root, r.dir + r.name); }
    Row row(Uri u) { return rows.get(Long.valueOf(u.toString().substring(u.toString().lastIndexOf('/') + 1))); }

    public synchronized Uri insert(Uri u, ContentValues v) {
        Row r = new Row(); r.dir = (String) v.m.get("relative_path"); r.name = (String) v.m.get("_display_name"); r.pending = v.m.containsKey("is_pending") ? (Integer) v.m.get("is_pending") : 0;
        String top = r.dir.substring(0, r.dir.indexOf('/'));
        List<String> ok = u.toString().endsWith("/downloads") ? Arrays.asList("Download") : Arrays.asList("Download", "Documents");
        if (!ok.contains(top)) throw new IllegalArgumentException("Primary directory " + top + " not allowed for " + u + "; allowed directories are " + ok);
        if (closed.contains(top)) throw new IllegalStateException("Failed to build unique file: " + r.dir);
        new File(root, r.dir).mkdirs();
        String n = r.name; int dot = n.lastIndexOf('.');
        for (int i = 1; file(r).exists(); i++) r.name = n.substring(0, dot) + " (" + i + ")" + n.substring(dot);
        try { file(r).createNewFile(); } catch (IOException e) { throw new IllegalStateException(e); }
        rows.put(next, r); return ContentUris.withAppendedId(u, next++);
    }
    public synchronized Cursor query(Uri u, String[] what, String where, String[] a, String sort) {
        final List<String[]> out = new ArrayList<String[]>();
        if (where == null) { Row r = row(u); if (r != null) out.add(new String[] {r.name}); }
        else for (Map.Entry<Long, Row> e : rows.entrySet()) if (e.getValue().dir.equals(a[0]) && e.getValue().name.equals(a[1]) && !(u.toString().endsWith("/downloads") && !a[0].startsWith("Download/"))) out.add(new String[] {"" + e.getKey()});
        return new Cursor() {
            int i = -1;
            public boolean moveToFirst() { i = 0; return !out.isEmpty(); }
            public long getLong(int c) { return Long.parseLong(out.get(i)[c]); }
            public String getString(int c) { return out.get(i)[c]; }
            public void close() { }
        };
    }
    public synchronized int update(Uri u, ContentValues v, String w, String[] a) { Row r = row(u); if (r == null) return 0; r.pending = (Integer) v.m.get("is_pending"); return 1; }
    public synchronized int delete(Uri u, String w, String[] a) { Row r = row(u); if (r == null) return 0; file(r).delete(); rows.values().remove(r); return 1; }
    public OutputStream openOutputStream(Uri u, String mode) throws FileNotFoundException {
        Row r = row(u); if (r == null || !file(r).exists()) throw new FileNotFoundException("open failed: ENOENT");
        return new FileOutputStream(file(r));
    }
}
