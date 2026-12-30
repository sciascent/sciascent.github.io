package io.researchsuites.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

import java.io.File;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * "SciAscent" in Android's share menu: takes text, a link or pictures from another app, keeps them in the app's
 * private folder (Inbox) and opens Main, where the user says what to make of them. It shows nothing
 * itself and runs only while it copies.
 */
public final class ShareActivity extends Activity implements Runnable {
    private String id;
    private boolean done;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) { finish(); return; }              // rebuilt by Android after the share was dealt with
        new Thread(this, "share").start();
    }

    /** First on its own thread, to copy; then on the main one, to open Main. */
    @Override
    public void run() {
        if (!done) {
            String got = null;
            try {
                got = receive(getIntent());
            } catch (Exception e) {
                got = null;                                    // a malformed share, or a picture that cannot be read
            } catch (OutOfMemoryError e) {
                got = null;
            }
            id = got;
            done = true;
            runOnUiThread(this);
            return;
        }
        if (isFinishing()) return;
        if (id == null) Toast.makeText(this, "SciAscent can take text, links and pictures", Toast.LENGTH_LONG).show();
        else open();
        finish();
    }

    private void open() {
        SuitesApp app = (SuitesApp) getApplication();
        LocalServer server = app.server();
        Intent i = new Intent(this, SummitActivity.class);
        if (server != null) {
            i.putExtra(WebActivity.EXTRA_URL, server.origin() + "/control-center.html#import-" + id);
            i.putExtra(WebActivity.EXTRA_TOKEN, app.token());
        }
        try {
            OneApp.share(this, i);
        } catch (RuntimeException e) {
            Toast.makeText(this, "Could not open SciAscent", Toast.LENGTH_LONG).show();
        }
    }

    private String receive(Intent in) throws Exception {
        if (in == null) return null;
        String action = in.getAction();
        boolean many = Intent.ACTION_SEND_MULTIPLE.equals(action);
        if (!many && !Intent.ACTION_SEND.equals(action)) return null;
        Inbox box = new Inbox(new File(getFilesDir(), "inbox"), System.currentTimeMillis());
        boolean kept = false;
        try {
            CharSequence s = in.getCharSequenceExtra(Intent.EXTRA_SUBJECT);
            box.say(in.getCharSequenceExtra(Intent.EXTRA_TEXT), s != null ? s : in.getCharSequenceExtra(Intent.EXTRA_TITLE));
            ContentResolver cr = getContentResolver();
            for (Uri u : pictures(in, many)) {
                /* only what another app hands over through Android: never a path, which could name this app's own files */
                if (u == null || !"content".equals(u.getScheme())) continue;
                try {
                    String type = cr.getType(u);
                    if (type == null) type = in.getType();
                    InputStream s1 = cr.openInputStream(u);
                    if (s1 == null) continue;
                    try {
                        box.add(u.getLastPathSegment(), type, s1);
                    } finally {
                        s1.close();
                    }
                } catch (java.io.IOException e) {
                    continue;                                  // this one is gone; take the others
                } catch (SecurityException e) {
                    continue;
                }
            }
            if (box.isEmpty()) return null;
            box.close();
            kept = true;
            return box.id();
        } finally {
            if (!kept) box.discard();
        }
    }

    private static List<Uri> pictures(Intent in, boolean many) {
        List<Uri> out = new ArrayList<Uri>();
        if (many) {
            ArrayList<?> l = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (l != null) for (Object o : l) if (o instanceof Uri) out.add((Uri) o);
        } else {
            Object o = in.getParcelableExtra(Intent.EXTRA_STREAM);
            if (o instanceof Uri) out.add((Uri) o);
        }
        if (out.isEmpty() && in.getClipData() != null) {
            ClipData c = in.getClipData();
            for (int i = 0; i < c.getItemCount(); i++) if (c.getItemAt(i).getUri() != null) out.add(c.getItemAt(i).getUri());
        }
        return out;
    }
}
