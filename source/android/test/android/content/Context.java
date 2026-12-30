package android.content;
import java.io.File;
public class Context {
    public static File data;                     // the app's own folder
    public static ContentResolver cr = new ContentResolver();
    public static boolean granted;
    static final java.util.Map<String, Object> prefs = new java.util.HashMap<String, Object>();
    private static File dir(String n) { File f = new File(data, n); f.mkdirs(); return f; }
    public File getFilesDir() { return dir("files"); }
    public File getNoBackupFilesDir() { return dir("no_backup"); }
    public File getExternalFilesDir(String t) { return dir("external"); }
    public Context getApplicationContext() { return this; }
    public ContentResolver getContentResolver() { return cr; }
    public android.content.res.AssetManager getAssets() { return new android.content.res.AssetManager(); }
    public int checkSelfPermission(String p) { return granted ? 0 : -1; }
    public SharedPreferences getSharedPreferences(String n, int m) { return new SharedPreferences() {
        public boolean getBoolean(String k, boolean d) { return prefs.containsKey(k) ? (Boolean) prefs.get(k) : d; }
        public Editor edit() { return new Editor() { public Editor putBoolean(String k, boolean v) { prefs.put(k, v); return this; } public void apply() { } }; }
    }; }
}
