package io.researchsuites.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/** A reminder was tapped: opens Main at the page the reminder is about. Shows nothing itself. Closed to other apps. */
public final class NoticeActivity extends Activity {
    static final String OPEN = "io.researchsuites.app.OPEN";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state == null) {
            String open = getIntent() == null ? null : getIntent().getStringExtra(OPEN);
            open = Remind.page(open == null ? "" : open);
            SuitesApp app = (SuitesApp) getApplication();
            LocalServer server = app.server();
            Intent i = new Intent(this, SummitActivity.class);
            if (server != null && !open.isEmpty()) {
                i.putExtra(WebActivity.EXTRA_URL, server.origin() + "/control-center.html#open=" + Uri.encode(open));
                i.putExtra(WebActivity.EXTRA_TOKEN, app.token());
            }
            try {
                OneApp.share(this, i);
            } catch (RuntimeException e) {
                /* the icon still opens it */
            }
        }
        finish();
    }
}
