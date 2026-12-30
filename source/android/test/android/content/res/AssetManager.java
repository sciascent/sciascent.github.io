package android.content.res;
public class AssetManager {
    public static java.io.File root;
    public java.io.InputStream open(String n, int mode) throws java.io.IOException { return new java.io.FileInputStream(new java.io.File(root, n)); }
}
