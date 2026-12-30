package io.researchsuites.app;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Where people find the copies of their backups: Documents/SciAscent, made if it is not there. If that cannot be written,
 * SciAscent in the home folder of the phone's storage; if that cannot either, Download/SciAscent/backups as before 3.7.0.
 *
 * Android 10 and later let an app put files of its own in Documents without asking, and make the folder; they do not let it
 * make a folder in the home folder, so there the second place only counts on phones that allow it. Android 9 and earlier
 * have one permission for all of it, which ask() requests once.
 *
 * BackupStore keeps its own copy inside the app and calls write() and delete() after it, so nothing here can lose a backup.
 */
final class BackupFolder implements BackupStore.Mirror {
    /** One folder backups can go to. */
    interface Place {
        /** as shown to people */
        String where();
        /** false if it is known that nothing can be written there */
        boolean open();
        boolean has(String name);
        void write(String name, byte[] data) throws IOException;
        void delete(String name);
    }

    static final long AGAIN = 60000;
    private final Place[] places;
    private int at = 0;
    private long until = 0;
    private BackupStore.Mirror before;
    private File mark;

    BackupFolder(Place... places) { this.places = places; }

    /** The first place that takes it. One that fails is left alone for a minute: a permission may come, or a card. */
    @Override
    public synchronized void write(String name, byte[] data) throws IOException {
        if (at > 0 && System.currentTimeMillis() > until) at = 0;
        String why = "no folder for backups";
        for (int i = at; i < places.length; i++) {
            try {
                places[i].write(name, data);
                if (i != at) { at = i; until = System.currentTimeMillis() + AGAIN; }
                return;
            } catch (IOException e) {
                why = String.valueOf(e.getMessage());
            } catch (RuntimeException e) {
                why = String.valueOf(e.getMessage());
            }
        }
        throw new IOException(why);
    }

    /** An old backup goes wherever it was written, in good times and bad. */
    @Override
    public synchronized void delete(String name) {
        for (Place p : places) {
            try { p.delete(name); } catch (RuntimeException e) { /* not there, or not ours */ }
        }
    }

    @Override
    public synchronized String where() {
        for (int i = at; i < places.length - 1; i++) if (places[i].open()) return places[i].where();
        return places[places.length - 1].where();
    }

    /** The place in use, by its number. */
    synchronized int place() { return at; }

    /**
     * Once after an update from an earlier version: every backup the app has goes to the new folder, and its copy in the
     * old one is taken away when the new one is there. Files the app did not write, or no longer has, stay where they are.
     * Returns how many were moved; stops at the first failure and goes on at the next start.
     */
    int settle(BackupStore store, BackupStore.Mirror old, File done) {
        if (done.exists()) return 0;
        String[] names = store.dir.list();
        int n = 0;
        if (names != null) {
            for (String name : names) {
                if (!BackupStore.FILE.matcher(name).matches()) continue;
                try {
                    synchronized (store) {                               /* as save() does: a newer copy must not be overwritten */
                        byte[] b = store.read(name);
                        if (b == null) continue;
                        if (!places[0].has(name)) write(name, b);
                        if (place() == places.length - 1) return n;      /* only the old folder can be written */
                        old.delete(name);
                    }
                    n++;
                } catch (IOException e) {
                    return n;
                } catch (RuntimeException e) {
                    return n;
                }
            }
        }
        try {
            new FileOutputStream(done).close();
        } catch (IOException e) {
            /* it will look once more */
        }
        return n;
    }

    // ------------------------------------------------------------------ on a phone

    static BackupFolder open(Context c) {
        Keep.dir = c.getNoBackupFilesDir();
        File home = Environment.getExternalStorageDirectory();
        Place docs = Build.VERSION.SDK_INT >= 29 ? new Shared(c.getContentResolver(), "Documents/SciAscent/")
                : new Plain(new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS), "SciAscent"), home);
        BackupStore.Mirror old = new DownloadsMirror(c, "backups");
        BackupFolder f = new BackupFolder(docs, new Plain(new File(home, "SciAscent"), home), new Before(old));
        f.before = old;
        f.mark = new File(c.getFilesDir(), "backups-in-documents");
        return f;
    }

    /** settle(), in the background and out of the way. */
    void settle(final BackupStore store) {
        if (mark.exists()) return;
        Thread t = new Thread("suites-move") {
            @Override
            public void run() { settle(store, before, mark); }
        };
        t.setPriority(Thread.MIN_PRIORITY);
        t.setDaemon(true);
        t.start();
    }

    /** Android 9 and earlier: may the app write to the phone's storage? Asked once; without it the third place is used. */
    static void ask(Activity a) {
        if (Build.VERSION.SDK_INT >= 29 || a.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED) return;
        SharedPreferences p = a.getSharedPreferences("look", 0);
        if (p.getBoolean("asked-storage", false)) return;
        p.edit().putBoolean("asked-storage", true).apply();
        a.requestPermissions(new String[] {Manifest.permission.WRITE_EXTERNAL_STORAGE}, 0x1007);
    }

    /** A folder by its path. */
    static final class Plain implements Place {
        private final File dir;
        private final File home;

        Plain(File dir, File home) { this.dir = dir; this.home = home; }

        @Override
        public String where() {
            String d = dir.getPath(), h = home.getPath() + "/";
            if (!d.startsWith(h)) return d;
            String in = d.substring(h.length());
            return in.indexOf('/') < 0 ? in + " in the home folder" : in;
        }

        @Override
        public boolean open() { return (dir.isDirectory() || dir.mkdirs()) && dir.canWrite(); }

        @Override
        public boolean has(String name) { return new File(dir, name).isFile(); }

        @Override
        public void write(String name, byte[] data) throws IOException {
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("could not make " + dir);
            File to = new File(dir, name), tmp = new File(dir, name + ".part");
            OutputStream out = new FileOutputStream(tmp);
            boolean ok = false;
            try {
                out.write(data);
                ok = true;
            } finally {
                out.close();
                if (!ok) tmp.delete();
            }
            if (!tmp.renameTo(to)) { tmp.delete(); throw new IOException("could not write " + to); }
        }

        @Override
        public void delete(String name) { new File(dir, name).delete(); }
    }

    /** A folder in the phone's shared storage, for Android 10 and later. The system makes it with the first file. */
    static final class Shared implements Place {
        private static final Uri FILES = Uri.parse("content://media/external/file");
        private final ContentResolver cr;
        private final String rel;
        /** files the system gave another name, because one with ours was there from an earlier installation */
        private final Map<String, Uri> other = new HashMap<String, Uri>();

        Shared(ContentResolver cr, String rel) { this.cr = cr; this.rel = rel; }

        @Override
        public String where() { return rel.substring(0, rel.length() - 1); }

        @Override
        public boolean open() { return true; }

        @Override
        public boolean has(String name) { return find(name) != null; }

        private Uri find(String name) {
            Uri u = other.get(name);
            if (u != null) return u;
            Cursor c = cr.query(FILES, new String[] {"_id"}, "relative_path=? AND _display_name=?", new String[] {rel, name}, null);
            if (c == null) return null;
            try {
                return c.moveToFirst() ? ContentUris.withAppendedId(FILES, c.getLong(0)) : null;
            } finally {
                c.close();
            }
        }

        @Override
        public void write(String name, byte[] data) throws IOException {
            Uri u = find(name);
            if (u != null) {
                try {
                    fill(u, data, "wt");
                    return;
                } catch (IOException e) {
                    drop(u);                                  /* listed, but someone deleted the file: make it again */
                } catch (RuntimeException e) {
                    drop(u);
                }
                other.remove(name);
            }
            ContentValues v = new ContentValues();
            v.put("_display_name", name);
            v.put("mime_type", "application/json");
            v.put("relative_path", rel);
            v.put("is_pending", Integer.valueOf(1));
            u = cr.insert(FILES, v);
            if (u == null) throw new IOException("could not create " + name);
            boolean ok = false;
            try {
                fill(u, data, "w");
                ContentValues done = new ContentValues();
                done.put("is_pending", Integer.valueOf(0));
                cr.update(u, done, null, null);
                ok = true;
            } finally {
                if (!ok) drop(u);
            }
            if (find(name) == null) other.put(name, u);
        }

        private void fill(Uri u, byte[] data, String mode) throws IOException {
            OutputStream out = cr.openOutputStream(u, mode);
            if (out == null) throw new IOException("cannot write " + u);
            try {
                out.write(data);
            } finally {
                out.close();
            }
        }

        private void drop(Uri u) {
            try { cr.delete(u, null, null); } catch (RuntimeException e) { /* gone already */ }
        }

        @Override
        public void delete(String name) {
            Uri u = find(name);
            if (u != null) drop(u);
            other.remove(name);
        }
    }

    /** Where backups went before 3.7.0. */
    static final class Before implements Place {
        private final BackupStore.Mirror m;

        Before(BackupStore.Mirror m) { this.m = m; }

        @Override
        public String where() { return m.where(); }

        @Override
        public boolean open() { return true; }

        @Override
        public boolean has(String name) { return false; }

        @Override
        public void write(String name, byte[] data) throws IOException { m.write(name, data); }

        @Override
        public void delete(String name) { m.delete(name); }
    }
}
