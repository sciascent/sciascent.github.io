package android.app;

/** Only its name and what extends what: Java looks at that when it loads Remind. */
public class Notification {
    public abstract static class Style { }
    public static class BigTextStyle extends Style { }
}
