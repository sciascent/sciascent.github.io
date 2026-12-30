package android.os;
import java.io.File;
public class Environment {
    public static String DIRECTORY_DOCUMENTS = "Documents";
    public static File getExternalStorageDirectory() { return android.content.ContentResolver.root; }
    public static File getExternalStoragePublicDirectory(String n) { return new File(android.content.ContentResolver.root, n); }
}
