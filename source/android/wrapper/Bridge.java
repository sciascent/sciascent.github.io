package io.researchsuites.app;

import android.util.Base64;
import android.webkit.JavascriptInterface;

final class Bridge {
    static final int MAX_BASE64 = 41943040;
    private final WebActivity act;

    Bridge(WebActivity webActivity) {
        this.act = webActivity;
    }

    @JavascriptInterface
    public String saveFile(String str, String str2, String str3) {
        String trim = str == null ? "" : str.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").trim();
        String str4 = (trim.isEmpty() || trim.startsWith(".")) ? "download" + trim : trim;
        if (str3 != null && str3.length() > MAX_BASE64) {
            this.act.toast(str4 + " is too large to save from here");
            return "";
        }
        if (str3 == null) {
            str3 = "";
        }
        try {
            String save = new DownloadsMirror(this.act, "").save(str4, str2, Base64.decode(str3, 0));
            this.act.toast("Saved to " + save);
            return save;
        } catch (Exception e) {
            this.act.toast("Could not save " + str4 + ": " + e.getMessage());
            return "";
        } catch (OutOfMemoryError e2) {
            this.act.toast(str4 + " is too large to save on this phone");
            return "";
        }
    }

    @JavascriptInterface
    public void setBars(String str, String str2, boolean z) {
        this.act.setBars(str, str2, z);
    }

    @JavascriptInterface
    public boolean copy(String str) {
        return this.act.copy(str);
    }

    @JavascriptInterface
    public void toast(String str) {
        this.act.toast(str);
    }

    @JavascriptInterface
    public String version() {
        return this.act.versionName();
    }
}
