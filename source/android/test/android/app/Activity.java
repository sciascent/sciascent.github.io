package android.app;
public class Activity extends android.content.Context {
    public String[] asked;
    public void requestPermissions(String[] p, int code) { asked = p; }
}
