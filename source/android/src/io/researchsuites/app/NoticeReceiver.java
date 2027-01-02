package io.researchsuites.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** What Android tells the app while it is closed: an alarm is due, the phone was started, the app was updated; and how an update goes. */
public final class NoticeReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent in) {
        String a = in == null ? null : in.getAction();
        if (Updater.STATUS.equals(a)) { Updater.status(c, in); return; }
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) Updater.arrived(c);
        if (Remind.FIRE.equals(a) || Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) Remind.run(c);
    }
}
