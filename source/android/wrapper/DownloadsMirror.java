package io.researchsuites.app;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.webkit.MimeTypeMap;
import io.researchsuites.app.BackupStore;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;

final class DownloadsMirror implements BackupStore.Mirror {
    private static final String COL_MIME = "mime_type";
    private static final String COL_NAME = "_display_name";
    private static final String COL_PATH = "relative_path";
    private static final String COL_PENDING = "is_pending";
    private static final Uri DOWNLOADS = Uri.parse("content://media/external/downloads");
    static final String FOLDER = "SciAscent";
    private final Context ctx;
    private final String sub;

    DownloadsMirror(Context context, String str) {
        this.ctx = context.getApplicationContext();
        this.sub = str;
    }

    private static boolean modern() {
        return Build.VERSION.SDK_INT >= 29;
    }

    private String relPath() {
        return "Download/SciAscent/" + (this.sub.isEmpty() ? "" : this.sub + "/");
    }

    private File legacyDir() {
        File externalFilesDir = this.ctx.getExternalFilesDir(null);
        if (externalFilesDir == null) {
            externalFilesDir = this.ctx.getFilesDir();
        }
        return new File(externalFilesDir, FOLDER + (this.sub.isEmpty() ? "" : "/" + this.sub));
    }

    @Override
    public String where() {
        if (!modern()) {
            return legacyDir().getAbsolutePath();
        }
        return relPath().substring(0, r0.length() - 1);
    }

    @Override
    public void write(String str, byte[] bArr) throws IOException {
        save(str, "application/json", bArr);
    }

    static String storeType(String str) {
        int lastIndexOf = str.lastIndexOf(46);
        String lowerCase = lastIndexOf >= 0 ? str.substring(lastIndexOf + 1).toLowerCase(Locale.ROOT) : "";
        String mimeTypeFromExtension = lowerCase.isEmpty() ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(lowerCase);
        return mimeTypeFromExtension == null ? "application/octet-stream" : mimeTypeFromExtension;
    }

    String save(String str, String str2, byte[] bArr) throws IOException {
        if (modern()) {
            String storeType = storeType(str);
            ContentResolver contentResolver = this.ctx.getContentResolver();
            Uri find = find(contentResolver, str);
            if (find == null) {
                ContentValues contentValues = new ContentValues();
                contentValues.put(COL_NAME, str);
                contentValues.put(COL_MIME, storeType);
                contentValues.put(COL_PATH, relPath());
                contentValues.put(COL_PENDING, (Integer) 1);
                find = contentResolver.insert(DOWNLOADS, contentValues);
                if (find == null) {
                    throw new IOException("could not create " + str);
                }
                try {
                    writeTo(contentResolver, find, bArr, "w");
                    ContentValues contentValues2 = new ContentValues();
                    contentValues2.put(COL_PENDING, (Integer) 0);
                    contentResolver.update(find, contentValues2, null, null);
                } catch (IOException e) {
                    dropQuietly(contentResolver, find);
                    throw e;
                } catch (RuntimeException e2) {
                    dropQuietly(contentResolver, find);
                    throw e2;
                }
            } else {
                writeTo(contentResolver, find, bArr, "wt");
            }
            return relPath() + nameOf(contentResolver, find, str);
        }
        File legacyDir = legacyDir();
        legacyDir.mkdirs();
        File file = new File(legacyDir, str);
        FileOutputStream fileOutputStream = new FileOutputStream(file);
        try {
            fileOutputStream.write(bArr);
            fileOutputStream.close();
            return file.getAbsolutePath();
        } catch (Throwable th) {
            fileOutputStream.close();
            throw th;
        }
    }

    @Override
    public void delete(String str) {
        if (modern()) {
            try {
                ContentResolver contentResolver = this.ctx.getContentResolver();
                Uri find = find(contentResolver, str);
                if (find != null) {
                    contentResolver.delete(find, null, null);
                    return;
                }
                return;
            } catch (RuntimeException e) {
                return;
            }
        }
        new File(legacyDir(), str).delete();
    }

    private static void dropQuietly(ContentResolver contentResolver, Uri uri) {
        try {
            contentResolver.delete(uri, null, null);
        } catch (RuntimeException e) {
        }
    }

    private static String nameOf(ContentResolver contentResolver, Uri uri, String str) {
        try {
            Cursor query = contentResolver.query(uri, new String[]{COL_NAME}, null, null, null);
            if (query != null) {
                try {
                    String string = (!query.moveToFirst() || query.getString(0) == null) ? str : query.getString(0);
                    query.close();
                    return string;
                } catch (Throwable th) {
                    query.close();
                    throw th;
                }
            }
            return str;
        } catch (RuntimeException e) {
            return str;
        }
    }

    private Uri find(ContentResolver contentResolver, String str) {
        Cursor query = contentResolver.query(DOWNLOADS, new String[]{"_id"}, "relative_path=? AND _display_name=?", new String[]{relPath(), str}, null);
        if (query != null) {
            try {
                r5 = query.moveToFirst() ? ContentUris.withAppendedId(DOWNLOADS, query.getLong(0)) : null;
            } finally {
                query.close();
            }
        }
        return r5;
    }

    private static void writeTo(ContentResolver contentResolver, Uri uri, byte[] bArr, String str) throws IOException {
        OutputStream openOutputStream = contentResolver.openOutputStream(uri, str);
        if (openOutputStream == null) {
            throw new IOException("cannot write " + uri);
        }
        try {
            openOutputStream.write(bArr);
        } finally {
            openOutputStream.close();
        }
    }
}
