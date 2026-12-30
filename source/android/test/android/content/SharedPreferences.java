package android.content;
public interface SharedPreferences {
    interface Editor { Editor putBoolean(String k, boolean v); void apply(); }
    boolean getBoolean(String k, boolean d);
    Editor edit();
}
