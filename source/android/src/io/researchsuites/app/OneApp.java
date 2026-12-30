package io.researchsuites.app;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;

/**
 * One app: Main and the five suites are screens of one task, with one icon and one card among the recent apps.
 *
 * Each suite keeps an activity and a page of its own, so going to another suite and back finds it exactly as it was left: the
 * structure that is open, how far a list was scrolled. The screen that is there already comes to the front, without a transition,
 * and nothing is started twice. Back leads to the screen one came from and, from Main, out of the app. Up to the first 5.8.0 every
 * suite was a task with an icon of its own; the cards that are left of those are cleared away.
 *
 * hooks.py calls this from WebActivity (stray, here, go, back); ShareActivity calls share.
 */
final class OneApp {
    static final int STAY = Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_NO_ANIMATION;

    /** the screens one has come through, the one in front last; it starts again at Main */
    private static final List<String> TRAIL = new ArrayList<String>();
    private static WeakReference<Activity> last = new WeakReference<Activity>(null);

    private static boolean main(Activity a) { return a instanceof SummitActivity; }

    /** WebActivity.onResume: this screen is in front now. */
    static void here(Activity a) {
        String n = a.getClass().getName();
        if (main(a)) TRAIL.clear();
        TRAIL.remove(n);
        TRAIL.add(n);
        last = new WeakReference<Activity>(a);
    }

    /** WebActivity.route: to the page of another suite. The sheet that was tapped is closed already, but not yet on the screen; wait
     *  for that, or it would be seen again on coming back. */
    static void go(final WebActivity a, final WebView web, final Intent to) {
        to.addFlags(STAY);
        final Runnable start = new Runnable() {
            private boolean done;

            @Override
            public void run() {
                if (done || a.isFinishing() || a.isDestroyed()) return;
                done = true;
                try {
                    a.startActivity(to);
                } catch (RuntimeException e) {
                    a.toast("Could not open that page");
                }
            }
        };
        if (web == null) { start.run(); return; }
        final Runnable drawn = new Runnable() {            // ready to be drawn: the next frame draws it, and the one after that may leave
            @Override
            public void run() { web.postOnAnimation(start); }
        };
        web.postVisualStateCallback(1, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long id) { web.postOnAnimation(drawn); }
        });
        new Handler(Looper.getMainLooper()).postDelayed(start, 1000);            // should no answer come
    }

    /** Back, when nothing on the page is left to close or to go back to. */
    static void back(WebActivity a) {
        TRAIL.remove(a.getClass().getName());
        if (main(a)) { a.moveTaskToBack(true); return; }
        String to = TRAIL.isEmpty() ? SummitActivity.class.getName() : TRAIL.get(TRAIL.size() - 1);
        a.startActivity(new Intent().setClassName(a, to).addFlags(STAY));
    }

    /** WebActivity.onCreate, before anything else. True: this one is not needed and is closing. */
    static boolean stray(Activity a, Bundle state) {
        try {
            Intent in = a.getIntent();
            if (main(a)) {
                if (a.isTaskRoot()) clear(a);
                /* some installers and launchers start the app anew while it is open; what is open is underneath */
                boolean again = state == null && !a.isTaskRoot() && in != null && Intent.ACTION_MAIN.equals(in.getAction());
                if (again) a.finish();
                return again;
            }
            ComponentName base = base(task(a, a.getTaskId()));
            if (base == null || SummitActivity.class.getName().equals(base.getClassName())) return false;
            /* opened from a card of an earlier version, which was this suite alone: Main begins the one task, and clears away the other
               cards when it starts */
            a.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setClass(a, SummitActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_MULTIPLE_TASK));
            a.finishAndRemoveTask();
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    /** ShareActivity: Main, with the share, in the task there is. */
    static void share(Activity from, Intent to) {
        Activity a = last.get();
        if (a != null && !a.isFinishing() && !a.isDestroyed()) {
            a.startActivity(to.addFlags(STAY));
            return;
        }
        to.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (task(from, 0) == null) to.setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);      // as the icon does, so that the icon finds it again
        else if (Build.VERSION.SDK_INT >= 30) to.addFlags(STAY);
        from.startActivity(to);
    }

    private static List<ActivityManager.AppTask> tasks(Context c) {
        ActivityManager m = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
        List<ActivityManager.AppTask> l = m == null ? null : m.getAppTasks();
        return l == null ? new ArrayList<ActivityManager.AppTask>() : l;
    }

    private static ComponentName base(ActivityManager.AppTask t) {
        ActivityManager.RecentTaskInfo i = t == null ? null : t.getTaskInfo();
        return i == null || i.baseIntent == null ? null : i.baseIntent.getComponent();
    }

    /** The task with this number; 0: the one of the app, which Main began. */
    private static ActivityManager.AppTask task(Context c, int id) {
        try {
            for (ActivityManager.AppTask t : tasks(c)) {
                if (id == 0) {
                    ComponentName b = base(t);
                    if (b != null && SummitActivity.class.getName().equals(b.getClassName())) return t;
                } else if (t.getTaskInfo().persistentId == id) return t;
            }
        } catch (RuntimeException e) {
            return null;                                   // a task that has just gone
        }
        return null;
    }

    /** The cards beside this one, left by an earlier version. */
    private static void clear(Activity a) {
        for (ActivityManager.AppTask t : tasks(a)) {
            ComponentName b = base(t);
            if (b == null || b.getClassName().equals(ShareActivity.class.getName()) || t.getTaskInfo().persistentId == a.getTaskId()) continue;
            t.finishAndRemoveTask();
        }
    }

    private OneApp() { }
}
