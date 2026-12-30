package io.researchsuites.app;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.webkit.WebChromeClient;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * "Take photo" in a page (an input with the capture attribute) opens the phone's own camera app, which writes the
 * picture to Pictures/SciAscent in the gallery. No camera or storage permission is needed for that from Android 10;
 * on Android 8 and 9 the page gets the file picker instead.
 */
final class Camera {
    static final int SHOT = 0x1006;
    private static Uri shot;

    private Camera() { }

    /** True if the camera was opened; the picture then arrives in onActivityResult with the code SHOT. */
    static boolean start(Activity a, WebChromeClient.FileChooserParams p) {
        shot = null;
        if (p == null || !p.isCaptureEnabled() || Build.VERSION.SDK_INT < 29) return false;
        try {
            ContentValues v = new ContentValues();
            v.put("_display_name", "SciAscent " + new SimpleDateFormat("yyyy-MM-dd HH.mm.ss", Locale.ROOT).format(new Date()) + ".jpg");
            v.put("mime_type", "image/jpeg");
            v.put("relative_path", "Pictures/SciAscent/");
            shot = a.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
            if (shot == null) return false;
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            i.putExtra(MediaStore.EXTRA_OUTPUT, shot);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            a.startActivityForResult(i, SHOT);
            return true;
        } catch (RuntimeException e) {                         // no camera app, or none that may be used
            forget(a);
            return false;
        }
    }

    /** The picture just taken, or null (and nothing left behind in the gallery) if the user went back. */
    static Uri[] result(Activity a, int code) {
        Uri u = shot;
        if (code == Activity.RESULT_OK && u != null) {
            shot = null;
            return new Uri[]{u};
        }
        forget(a);
        return null;
    }

    private static void forget(Activity a) {
        Uri u = shot;
        shot = null;
        if (u == null) return;
        try {
            a.getContentResolver().delete(u, null, null);
        } catch (RuntimeException e) {
            return;
        }
    }

    /** What the file picker should offer: pictures only, when the page asks for nothing else. */
    static String type(WebChromeClient.FileChooserParams p) {
        String[] t = p == null ? null : p.getAcceptTypes();
        if (t == null || t.length == 0) return "*/*";
        for (String s : t) if (s == null || !s.startsWith("image/")) return "*/*";
        return "image/*";
    }
}
