package io.researchsuites.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class BackupStore {
    final File dir;
    final int keep;
    private final Mirror mirror;
    static final Pattern SLUG = Pattern.compile("^[a-z0-9][a-z0-9-]{0,47}$");
    static final Pattern FILE = Pattern.compile("^(\\d{4}-\\d{2}-\\d{2})_([a-z0-9-]+)_([a-z0-9-]+?)(?:_(pre-restore))?\\.json$");

    interface Mirror {
        void delete(String str);

        String where();

        void write(String str, byte[] bArr) throws IOException;
    }

    BackupStore(File file, int i, Mirror mirror) {
        this.dir = file;
        this.keep = i;
        this.mirror = mirror;
        file.mkdirs();
    }

    String where() {
        return this.mirror != null ? this.mirror.where() : this.dir.getAbsolutePath();
    }

    static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    synchronized String save(String str, String str2, String str3, byte[] bArr) throws IOException {
        String str4;
        if (!SLUG.matcher(str).matches() || !SLUG.matcher(str2).matches() || (!str3.isEmpty() && !str3.equals("pre-restore"))) {
            throw new IllegalArgumentException("bad suite, app or tag");
        }
        str4 = today() + "_" + str + "_" + str2 + (str3.isEmpty() ? "" : "_" + str3) + ".json";
        File file = new File(this.dir, str4);
        File createTempFile = File.createTempFile(".backup-", ".tmp", this.dir);
        try {
            FileOutputStream fileOutputStream = new FileOutputStream(createTempFile);
            try {
                fileOutputStream.write(bArr);
                fileOutputStream.getFD().sync();
                fileOutputStream.close();
                boolean renameTo = createTempFile.renameTo(file);
                if (!renameTo) {
                    throw new IOException("could not write " + str4);
                }
                if (!renameTo) {
                    createTempFile.delete();
                }
                if (this.mirror != null) {
                    try {
                        this.mirror.write(str4, bArr);
                    } catch (IOException e) {
                    } catch (RuntimeException e2) {
                    }
                }
                prune(str, str2);
            } catch (Throwable th) {
                fileOutputStream.close();
                throw th;
            }
        } catch (Throwable th2) {
            if (0 == 0) {
                createTempFile.delete();
            }
            throw th2;
        }
        return str4;
    }

    synchronized List<Map<String, Object>> list(String str, String str2) {
        ArrayList arrayList;
        arrayList = new ArrayList();
        File[] listFiles = this.dir.listFiles();
        if (listFiles != null) {
            for (File file : listFiles) {
                Matcher matcher = FILE.matcher(file.getName());
                if (matcher.matches() && matcher.group(2).equals(str) && (str2 == null || matcher.group(3).equals(str2))) {
                    LinkedHashMap linkedHashMap = new LinkedHashMap();
                    linkedHashMap.put("file", file.getName());
                    linkedHashMap.put("date", matcher.group(1));
                    linkedHashMap.put("app", matcher.group(3));
                    linkedHashMap.put("tag", matcher.group(4) == null ? "" : matcher.group(4));
                    linkedHashMap.put("bytes", Long.valueOf(file.length()));
                    linkedHashMap.put("mtime", Long.valueOf(file.lastModified()));
                    arrayList.add(linkedHashMap);
                }
            }
            Collections.sort(arrayList, new Comparator<Map<String, Object>>() {
                @Override
                public int compare(Map<String, Object> map, Map<String, Object> map2) {
                    int compareTo = ((String) map2.get("date")).compareTo((String) map.get("date"));
                    return compareTo != 0 ? compareTo : Long.compare(((Long) map2.get("mtime")).longValue(), ((Long) map.get("mtime")).longValue());
                }
            });
        }
        return arrayList;
    }

    synchronized byte[] read(String str) throws IOException {
        byte[] bArr = null;
        synchronized (this) {
            if (FILE.matcher(str).matches()) {
                File file = new File(this.dir, str);
                if (file.isFile()) {
                    FileInputStream fileInputStream = new FileInputStream(file);
                    try {
                        bArr = readAll(fileInputStream);
                    } finally {
                        fileInputStream.close();
                    }
                }
            }
        }
        return bArr;
    }

    static byte[] readAll(InputStream inputStream) throws IOException {
        ByteArrayOutputStream byteArrayOutputStream = new ByteArrayOutputStream();
        byte[] bArr = new byte[16384];
        while (true) {
            int read = inputStream.read(bArr);
            if (read <= 0) {
                return byteArrayOutputStream.toByteArray();
            }
            byteArrayOutputStream.write(bArr, 0, read);
        }
    }

    private void prune(String str, String str2) {
        if (this.keep > 0) {
            for (boolean z : new boolean[]{false, true}) {
                int i = 0;
                for (Map<String, Object> map : list(str, str2)) {
                    if (((String) map.get("tag")).isEmpty() != z) {
                        int i2 = i + 1;
                        if (i2 <= this.keep) {
                            i = i2;
                        } else {
                            String str3 = (String) map.get("file");
                            new File(this.dir, str3).delete();
                            if (this.mirror != null) {
                                this.mirror.delete(str3);
                            }
                            i = i2;
                        }
                    }
                }
            }
        }
    }
}
