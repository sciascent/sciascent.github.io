package android.database;
public interface Cursor { boolean moveToFirst(); long getLong(int c); String getString(int c); void close(); }
