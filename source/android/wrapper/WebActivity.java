package io.researchsuites.app;

import android.R;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.SystemClock;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public abstract class WebActivity extends Activity {
    private static final String CLOSE_DIALOG = "(function(){function vis(e){var s=e.ownerDocument.defaultView.getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none'&&!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)}function shut(d){try{var o=d.querySelectorAll('dialog[open]');for(var i=o.length-1;i>=0;i--){if(vis(o[i])){var ev=new Event('cancel',{cancelable:true});if(o[i].dispatchEvent(ev))o[i].close();return true}}var f=d.querySelectorAll('iframe');for(var j=0;j<f.length;j++){if(vis(f[j])&&f[j].contentDocument&&shut(f[j].contentDocument))return true}}catch(e){}return false}return shut(document)})()";
    private static final int DEFAULT_BG = -16777216;
    private static final int DEFAULT_HEAD = -10861728;
    static final String EXTRA_TOKEN = "io.researchsuites.app.TOKEN";
    static final String EXTRA_URL = "io.researchsuites.app.URL";
    private static final long GONE_WINDOW_MS = 60000;
    private static final int LIGHT_NAV = 16;
    private static final String LOOK = "look";
    static final int MAX_COPY = 200000;
    private static final int PICK_FILES = 4101;
    private static final long POPUP_LIFETIME_MS = 15000;
    private String lastUrl;
    private boolean light;
    private String origin;
    private String pendingUrl;
    private ValueCallback<Uri[]> picking;
    private boolean ready;
    private boolean rebuildOnStart;
    private boolean resumed;
    private boolean started;
    private String token;
    private WebView web;
    private static final Map<String, long[]> GONE = new HashMap();
    private static final Set<String> FRESH = new HashSet();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<WebView> popups = new ArrayList();

    protected abstract String startPage();

    static Class<? extends WebActivity> ownerOf(String str) {
        if (str == null) {
            str = "";
        }
        int lastIndexOf = str.lastIndexOf(47);
        if (lastIndexOf >= 0) {
            str = str.substring(lastIndexOf + 1);
        }
        if (str.isEmpty() || str.equals("index.html") || str.equals("control-center.html")) {
            return SummitActivity.class;
        }
        if (str.equals("lab-notebook.html")) {
            return LogbookActivity.class;
        }
        if (str.equals("literature-hub.html")) {
            return ReadingActivity.class;
        }
        if (str.equals("hpc-workbench.html")) {
            return WorkshopActivity.class;
        }
        if (str.equals("structure-studio.html")) {
            return MoleculesActivity.class;
        }
        if (str.equals("paper-kit.html")) {
            return WritingActivity.class;
        }
        return null;
    }

    @Override
    protected void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        if (OneApp.stray(this, bundle)) {
            return;
        }
        BackupFolder.ask(this);
        SharedPreferences sharedPreferences = getSharedPreferences(LOOK, 0);
        int i = sharedPreferences.getInt("head", DEFAULT_HEAD);
        int i2 = sharedPreferences.getInt("bg", DEFAULT_BG);
        this.light = sharedPreferences.getBoolean("light", false);
        applyBars(i, i2);
        SuitesApp suitesApp = (SuitesApp) getApplication();
        LocalServer server = suitesApp.server();
        if (server != null) {
            this.origin = server.origin();
            this.token = suitesApp.token();
        }
        try {
            this.web = new WebView(this);
            CookieManager cookieManager = CookieManager.getInstance();
            this.web.setBackgroundColor(i2);
            setContentView(this.web);
            configure(this.web);
            if (server == null) {
                showError(suitesApp.startError());
                return;
            }
            boolean remove = FRESH.remove(getClass().getName());
            String string = (remove || bundle == null) ? null : bundle.getString("url");
            if (!ours(string)) {
                string = remove ? null : target(getIntent());
            }
            if (string == null) {
                string = this.origin + "/" + startPage();
            }
            this.pendingUrl = string;
            cookieManager.setAcceptCookie(true);
            cookieManager.setCookie(this.origin, "suites_token=" + this.token + "; Path=/; HttpOnly; SameSite=Strict", new ValueCallback<Boolean>() {
                @Override
                public void onReceiveValue(Boolean bool) {
                    WebActivity.this.ready = true;
                    if (WebActivity.this.web != null && WebActivity.this.pendingUrl != null) {
                        WebActivity.this.web.loadUrl(WebActivity.this.pendingUrl);
                    }
                    WebActivity.this.pendingUrl = null;
                }
            });
        } catch (RuntimeException e) {
            this.web = null;
            showNativeError("SciAscent needs Android System WebView, which is missing or being updated. Install or update it from the Play Store (or wait for the update to finish), then open the app again.");
        }
    }

    private void configure(WebView webView) {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setUserAgentString(settings.getUserAgentString() + " SciAscent/" + versionName());
        if ((getApplicationInfo().flags & 2) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        webView.addJavascriptInterface(new Bridge(this), "SuitesAndroid");
        webView.setWebViewClient(new Client());
        webView.setWebChromeClient(new Chrome());
        webView.setDownloadListener(new Downloads());
    }

    String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "";
        }
    }
    public boolean ours(String str) {
        return (str == null || this.origin == null || (!str.equals(this.origin) && !str.startsWith(new StringBuilder().append(this.origin).append("/").toString()))) ? false : true;
    }

    /* JADX WARN: Code restructure failed: missing block: B:9:0x0020, code lost:
    
        if (r4.token.equals(r5.getStringExtra(io.researchsuites.app.WebActivity.EXTRA_TOKEN)) != false) goto L11;
     */
    /*
        Code decompiled incorrectly, please refer to instructions dump.
    */
    private String target(Intent intent) {
        if (intent == null || this.token == null) {
            return null;
        }
        try {
            String stringExtra = intent.getStringExtra(EXTRA_URL);
            if (ours(stringExtra)) {
            }
            stringExtra = null;
            return stringExtra;
        } catch (RuntimeException e) {
            return null;
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String target = target(intent);
        if (target != null) {
            if (this.web == null || !this.ready) {
                this.pendingUrl = target;
                return;
            }
            String url = this.web.getUrl();
            Uri parse = Uri.parse(target);
            Uri parse2 = url == null ? null : Uri.parse(url);
            if (parse2 != null && same(parse.getPath(), parse2.getPath()) && parse.getQuery() == null) {
                String fragment = parse.getFragment();
                if (fragment != null && !fragment.isEmpty() && !fragment.equals(parse2.getFragment())) {
                    this.web.evaluateJavascript("location.hash=" + MiniJson.stringify("#" + fragment) + ";", null);
                    return;
                }
                return;
            }
            this.web.loadUrl(target);
        }
    }

    private static boolean same(String str, String str2) {
        if (str == null || str.isEmpty()) {
            str = "/";
        }
        if (str2 == null || str2.isEmpty()) {
            str2 = "/";
        }
        return str.equals(str2);
    }

    boolean route(String str) {
        if (str == null) {
            return true;
        }
        if (ours(str)) {
            Class<? extends WebActivity> ownerOf = ownerOf(Uri.parse(str).getPath());
            if (ownerOf == null || ownerOf == getClass()) {
                return false;
            }
            Intent intent = new Intent(this, ownerOf);
            intent.putExtra(EXTRA_URL, str);
            intent.putExtra(EXTRA_TOKEN, this.token);
            try {
                OneApp.go(this, this.web, intent);
                return true;
            } catch (RuntimeException e) {
                toast("Could not open " + str);
                return true;
            }
        }
        String scheme = Uri.parse(str).getScheme();
        String lowerCase = scheme == null ? "" : scheme.toLowerCase(Locale.ROOT);
        if (lowerCase.equals("http") || lowerCase.equals("https") || lowerCase.equals("mailto") || lowerCase.equals("tel")) {
            openOutside(str);
            return true;
        }
        return (lowerCase.equals("about") || lowerCase.equals("data") || lowerCase.equals("blob") || lowerCase.equals("javascript")) ? false : true;
    }
    public void openOutside(String str) {
        try {
            Intent intent = new Intent("android.intent.action.VIEW", Uri.parse(str));
            intent.addCategory("android.intent.category.BROWSABLE");
            intent.addFlags(268435456);
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            toast("No app on this phone can open " + str);
        } catch (RuntimeException e2) {
            toast("Could not open " + str);
        }
    }

    @Override
    public void onBackPressed() {
        if (this.web != null && this.ready) {
            this.web.evaluateJavascript(CLOSE_DIALOG, new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String str) {
                    if (!"true".equals(str) && !WebActivity.this.backToOtherPage()) {
                        OneApp.back(WebActivity.this);
                    }
                }
            });
        } else {
            OneApp.back(this);
        }
    }
    public boolean backToOtherPage() {
        WebBackForwardList copyBackForwardList;
        int currentIndex;
        if (this.web == null || (currentIndex = (copyBackForwardList = this.web.copyBackForwardList()).getCurrentIndex()) <= 0 || copyBackForwardList.getCurrentItem() == null) {
            return false;
        }
        String url = copyBackForwardList.getCurrentItem().getUrl();
        for (int i = currentIndex - 1; i >= 0; i--) {
            String url2 = copyBackForwardList.getItemAtIndex(i).getUrl();
            if (url2 != null && !url2.equals(url)) {
                this.web.goBackOrForward(i - currentIndex);
                return true;
            }
        }
        return false;
    }

    @Override
    protected void onStart() {
        super.onStart();
        this.started = true;
        if (this.rebuildOnStart) {
            this.rebuildOnStart = false;
            recreate();
        }
    }

    @Override
    protected void onStop() {
        this.started = false;
        super.onStop();
    }

    @Override
    protected void onPause() {
        this.resumed = false;
        if (this.web != null) {
            this.web.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        this.resumed = true;
        if (this.web != null) {
            this.web.onResume();
        }
        OneApp.here(this);
    }

    @Override
    protected void onSaveInstanceState(Bundle bundle) {
        super.onSaveInstanceState(bundle);
        String url = (this.web == null || !this.ready) ? null : this.web.getUrl();
        if (!ours(url)) {
            url = ours(this.pendingUrl) ? this.pendingUrl : this.lastUrl;
        }
        if (ours(url)) {
            bundle.putString("url", url);
        }
    }

    @Override
    protected void onDestroy() {
        dropWebView();
        super.onDestroy();
    }

    private void dropWebView() {
        Iterator it = new ArrayList(this.popups).iterator();
        while (it.hasNext()) {
            destroyPopup((WebView) it.next());
        }
        if (this.web != null) {
            String url = this.web.getUrl();
            if (ours(url)) {
                this.lastUrl = url;
            }
            ViewGroup viewGroup = (ViewGroup) this.web.getParent();
            if (viewGroup != null) {
                viewGroup.removeView(this.web);
            }
            this.web.stopLoading();
            this.web.destroy();
            this.web = null;
            this.ready = false;
        }
    }
    public void destroyPopup(final WebView webView) {
        if (this.popups.remove(webView)) {
            this.main.post(new Runnable() {
                @Override
                public void run() {
                    webView.stopLoading();
                    webView.destroy();
                }
            });
        }
    }

    @Override
    protected void onActivityResult(int i, int i2, Intent intent) {
        Uri[] uriArr = null;
        if (i == 4102) {
            ValueCallback<Uri[]> valueCallback = this.picking;
            this.picking = null;
            Uri[] result = Camera.result(this, i2);
            if (valueCallback != null) {
                valueCallback.onReceiveValue(result);
                return;
            }
            return;
        }
        if (i == 4102) {
            ValueCallback<Uri[]> valueCallback2 = this.picking;
            this.picking = null;
            Uri[] result2 = Camera.result(this, i2);
            if (valueCallback2 != null) {
                valueCallback2.onReceiveValue(result2);
                return;
            }
            return;
        }
        if (i != PICK_FILES) {
            super.onActivityResult(i, i2, intent);
            return;
        }
        ValueCallback<Uri[]> valueCallback3 = this.picking;
        this.picking = null;
        if (valueCallback3 != null) {
            if (i2 == -1 && intent != null) {
                ClipData clipData = intent.getClipData();
                if (clipData != null && clipData.getItemCount() > 0) {
                    Uri[] uriArr2 = new Uri[clipData.getItemCount()];
                    int i3 = 0;
                    for (int i4 = 0; i4 < uriArr2.length; i4++) {
                        Uri uri = clipData.getItemAt(i4).getUri();
                        if (uri != null) {
                            uriArr2[i3] = uri;
                            i3++;
                        }
                    }
                    uriArr = new Uri[i3];
                    System.arraycopy(uriArr2, 0, uriArr, 0, i3);
                } else if (intent.getData() != null) {
                    uriArr = new Uri[]{intent.getData()};
                }
            }
            valueCallback3.onReceiveValue(uriArr);
        }
    }

    void toast(final String str) {
        if (str == null) {
            str = "";
        }
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(WebActivity.this.getApplicationContext(), str, 1).show();
            }
        });
    }

    boolean copy(final String str) {
        if (str == null) {
            str = "";
        }
        if (str.length() > MAX_COPY) {
            toast("Too long to copy (" + str.length() + " characters). Save it as a file instead.");
            return false;
        }
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    ClipboardManager clipboardManager = (ClipboardManager) WebActivity.this.getSystemService("clipboard");
                    if (clipboardManager != null) {
                        clipboardManager.setPrimaryClip(ClipData.newPlainText("SciAscent", str));
                    }
                } catch (RuntimeException e) {
                    WebActivity.this.toast("Could not copy: " + e.getMessage());
                }
            }
        });
        return true;
    }

    void setBars(String str, String str2, final boolean z) {
        final int color = color(str, DEFAULT_HEAD);
        final int color2 = color(str2, DEFAULT_BG);
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                WebActivity.this.light = z;
                WebActivity.this.applyBars(color, color2);
                if (WebActivity.this.web != null) {
                    WebActivity.this.web.setBackgroundColor(color2);
                }
                WebActivity.this.getSharedPreferences(WebActivity.LOOK, 0).edit().putInt("head", color).putInt("bg", color2).putBoolean("light", z).apply();
            }
        });
    }

    private static int color(String str, int i) {
        String trim;
        if (str == null) {
            trim = "";
        } else {
            try {
                trim = str.trim();
            } catch (RuntimeException e) {
                return i;
            }
        }
        i = DEFAULT_BG | Color.parseColor(trim);
        return i;
    }

    private static boolean bright(int i) {
        double lin = (0.2126d * lin(Color.red(i))) + (0.7152d * lin(Color.green(i))) + (0.0722d * lin(Color.blue(i)));
        return (lin + 0.05d) / 0.05d > 1.05d / (lin + 0.05d);
    }

    private static double lin(int i) {
        double d = i / 255.0d;
        return d <= 0.04045d ? d / 12.92d : Math.pow((d + 0.055d) / 1.055d, 2.4d);
    }
    public void applyBars(int i, int i2) {
        Window window = getWindow();
        window.clearFlags(201326592);
        window.addFlags(Integer.MIN_VALUE);
        window.setStatusBarColor(i);
        window.setNavigationBarColor(i2);
        window.setBackgroundDrawable(new ColorDrawable(i2));
        View decorView = window.getDecorView();
        int systemUiVisibility = decorView.getSystemUiVisibility() & (-8209);
        if (bright(i)) {
            systemUiVisibility |= 8192;
        }
        if (bright(i2)) {
            systemUiVisibility |= LIGHT_NAV;
        }
        decorView.setSystemUiVisibility(systemUiVisibility);
        setTaskDescription(new ActivityManager.TaskDescription(String.valueOf(getTitle()), (Bitmap) null, i));
    }
    public AlertDialog.Builder dialog() {
        int i;
        if (this.light) {
            i = R.style.Theme.Material.Light.Dialog.Alert;
        } else {
            i = R.style.Theme.Material.Dialog.Alert;
        }
        return new AlertDialog.Builder(this, i);
    }

    private void showError(String str) {
        this.web.loadDataWithBaseURL(null, "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><body style='font:16px/1.5 sans-serif;background:#000;color:#ddd;padding:24px'><h2 style='color:#fff'>SciAscent could not start</h2><p>The app's built-in server did not start" + (str == null ? "" : " (" + escape(str) + ")") + ".</p><p>Close the app from the recent apps screen and open it again. If this keeps happening, restart the phone. Your data is not affected.</p>", "text/html", "utf-8", null);
    }

    private void showNativeError(String str) {
        TextView textView = new TextView(this);
        int round = Math.round(24.0f * getResources().getDisplayMetrics().density);
        textView.setPadding(round, round, round, round);
        textView.setGravity(LIGHT_NAV);
        textView.setTextSize(2, 17.0f);
        textView.setTextColor(-2236963);
        textView.setBackgroundColor(DEFAULT_BG);
        textView.setText(str);
        setContentView(textView);
    }

    private static String escape(String str) {
        return str.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("'", "&#39;").replace("\"", "&quot;");
    }
    public void saveBytes(final String str, final String str2, final byte[] bArr) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    WebActivity.this.toast("Saved to " + new DownloadsMirror(WebActivity.this, "").save(str, str2, bArr));
                } catch (Exception e) {
                    WebActivity.this.toast("Could not save " + str + ": " + e.getMessage());
                }
            }
        }, "save").start();
    }
    public void saveBlob(String str, String str2) {
        if (this.web != null) {
            this.web.evaluateJavascript("(function(u,n){fetch(u).then(function(r){return r.blob()}).then(function(b){var f=new FileReader();f.onload=function(){var s=String(f.result);SuitesAndroid.saveFile(n,b.type||'application/octet-stream',s.slice(s.indexOf(',')+1))};f.readAsDataURL(b)}).catch(function(){SuitesAndroid.toast('Could not save '+n)})})(" + MiniJson.stringify(str) + "," + MiniJson.stringify(str2) + ")", null);
        }
    }
    public void saveData(final String str, final String str2, final String str3) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                int indexOf = str.indexOf(44);
                if (indexOf >= 0) {
                    String substring = str.substring(5, indexOf);
                    String substring2 = str.substring(indexOf + 1);
                    try {
                        byte[] decode = substring.endsWith(";base64") ? Base64.decode(substring2, 0) : Uri.decode(substring2).getBytes("UTF-8");
                        if (substring.contains(";")) {
                            substring = substring.substring(0, substring.indexOf(59));
                        }
                        try {
                            WebActivity webActivity = WebActivity.this;
                            StringBuilder append = new StringBuilder().append("Saved to ");
                            DownloadsMirror downloadsMirror = new DownloadsMirror(WebActivity.this, "");
                            String str4 = str2;
                            if (substring.isEmpty()) {
                                substring = str3;
                            }
                            webActivity.toast(append.append(downloadsMirror.save(str4, substring, decode)).toString());
                        } catch (Exception e) {
                            WebActivity.this.toast("Could not save " + str2 + ": " + e.getMessage());
                        }
                    } catch (Exception e2) {
                        WebActivity.this.toast("Could not save " + str2);
                    }
                }
            }
        }, "save").start();
    }
    public void saveOwn(final String str, final String str2, final String str3) {
        final String str4 = "suites_token=" + this.token;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    HttpURLConnection httpURLConnection = (HttpURLConnection) new URL(str).openConnection(Proxy.NO_PROXY);
                    httpURLConnection.setRequestProperty("Cookie", str4);
                    httpURLConnection.setConnectTimeout(10000);
                    httpURLConnection.setReadTimeout(60000);
                    InputStream inputStream = httpURLConnection.getInputStream();
                    String contentType = httpURLConnection.getContentType();
                    if (contentType != null && contentType.contains(";")) {
                        contentType = contentType.substring(0, contentType.indexOf(59));
                    }
                    try {
                        byte[] readAll = BackupStore.readAll(inputStream);
                        inputStream.close();
                        httpURLConnection.disconnect();
                        WebActivity.this.saveBytes(str2, contentType == null ? str3 : contentType, readAll);
                    } catch (Throwable th) {
                        inputStream.close();
                        httpURLConnection.disconnect();
                        throw th;
                    }
                } catch (Exception e) {
                    WebActivity.this.toast("Could not save " + str2 + ": " + e.getMessage());
                }
            }
        }, "download").start();
    }

    private final class Downloads implements DownloadListener {
        private Downloads() {
        }

        @Override
        public void onDownloadStart(String str, String str2, String str3, String str4, long j) {
            String guessFileName = URLUtil.guessFileName(str, str3, str4);
            if (str.startsWith("blob:")) {
                WebActivity.this.saveBlob(str, guessFileName);
                return;
            }
            if (str.startsWith("data:")) {
                WebActivity.this.saveData(str, guessFileName, str4);
            } else if (WebActivity.this.ours(str)) {
                WebActivity.this.saveOwn(str, guessFileName, str4);
            } else {
                WebActivity.this.openOutside(str);
            }
        }
    }
    public void pageGone() {
        String name = getClass().getName();
        long elapsedRealtime = SystemClock.elapsedRealtime();
        long[] jArr = GONE.get(name);
        if (jArr == null || elapsedRealtime - jArr[0] > GONE_WINDOW_MS) {
            jArr = new long[]{elapsedRealtime, 0};
            GONE.put(name, jArr);
        }
        jArr[1] = jArr[1] + 1;
        dropWebView();
        if (jArr[1] >= 3) {
            showNativeError("This page stopped working several times in a row. Close this window from the recent apps screen and open it again. Your data is not affected.");
            return;
        }
        if (!isFinishing() && !isDestroyed()) {
            if (jArr[1] == 2) {
                FRESH.add(name);
            }
            if (!this.started) {
                this.rebuildOnStart = true;
            } else {
                recreate();
            }
        }
    }

    private final class Client extends WebViewClient {
        private Client() {
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView webView, WebResourceRequest webResourceRequest) {
            return WebActivity.this.route(webResourceRequest.getUrl().toString());
        }

        @Override
        public void doUpdateVisitedHistory(WebView webView, String str, boolean z) {
            if (WebActivity.this.ours(str)) {
                WebActivity.this.lastUrl = str;
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail renderProcessGoneDetail) {
            if (webView == WebActivity.this.web) {
                WebActivity.this.pageGone();
                return true;
            }
            webView.destroy();
            return true;
        }
    }

    private final class PopupClient extends WebViewClient {
        private boolean done;
        private final WebView popup;

        PopupClient(WebView webView) {
            this.popup = webView;
        }

        private void take(String str) {
            if (!this.done && str != null && !str.isEmpty() && !str.equals("about:blank")) {
                this.done = true;
                if (str.startsWith("blob:")) {
                    WebActivity.this.saveBlob(str, "download");
                } else if (!WebActivity.this.route(str) && WebActivity.this.web != null && WebActivity.this.ours(str)) {
                    WebActivity.this.web.loadUrl(str);
                }
                WebActivity.this.destroyPopup(this.popup);
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView webView, WebResourceRequest webResourceRequest) {
            take(webResourceRequest.getUrl().toString());
            return true;
        }

        @Override
        public void onPageStarted(WebView webView, String str, Bitmap bitmap) {
            take(str);
        }

        @Override
        public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail renderProcessGoneDetail) {
            this.done = true;
            WebActivity.this.destroyPopup(this.popup);
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        private Chrome() {
        }

        @Override
        public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> valueCallback, WebChromeClient.FileChooserParams fileChooserParams) {
            if (WebActivity.this.picking != null) {
                WebActivity.this.picking.onReceiveValue(null);
            }
            WebActivity.this.picking = valueCallback;
            if (!Camera.start(WebActivity.this, fileChooserParams)) {
                Intent intent = new Intent("android.intent.action.OPEN_DOCUMENT");
                intent.addCategory("android.intent.category.OPENABLE");
                intent.setType(Camera.type(fileChooserParams));
                if (fileChooserParams != null && fileChooserParams.getMode() == 1) {
                    intent.putExtra("android.intent.extra.ALLOW_MULTIPLE", true);
                }
                try {
                    WebActivity.this.startActivityForResult(intent, WebActivity.PICK_FILES);
                } catch (ActivityNotFoundException e) {
                    WebActivity.this.picking = null;
                    valueCallback.onReceiveValue(null);
                    WebActivity.this.toast("No app on this phone can pick files");
                }
            }
            return true;
        }

        @Override
        public boolean onJsAlert(WebView webView, String str, String str2, final JsResult jsResult) {
            if (WebActivity.this.isFinishing() || WebActivity.this.isDestroyed()) {
                jsResult.cancel();
            } else {
                WebActivity.this.dialog().setMessage(str2).setPositiveButton(R.string.ok, new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialogInterface, int i) {
                        jsResult.confirm();
                    }
                }).setOnCancelListener(new DialogInterface.OnCancelListener() {
                    @Override
                    public void onCancel(DialogInterface dialogInterface) {
                        jsResult.confirm();
                    }
                }).show();
            }
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView webView, String str, String str2, final JsResult jsResult) {
            if (WebActivity.this.isFinishing() || WebActivity.this.isDestroyed()) {
                jsResult.cancel();
            } else {
                WebActivity.this.dialog().setMessage(str2).setPositiveButton(R.string.ok, new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialogInterface, int i) {
                        jsResult.confirm();
                    }
                }).setNegativeButton(R.string.cancel, new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialogInterface, int i) {
                        jsResult.cancel();
                    }
                }).setOnCancelListener(new DialogInterface.OnCancelListener() {
                    @Override
                    public void onCancel(DialogInterface dialogInterface) {
                        jsResult.cancel();
                    }
                }).show();
            }
            return true;
        }

        @Override
        public boolean onJsPrompt(WebView webView, String str, String str2, String str3, final JsPromptResult jsPromptResult) {
            if (WebActivity.this.isFinishing() || WebActivity.this.isDestroyed()) {
                jsPromptResult.cancel();
            } else {
                final EditText editText = new EditText(WebActivity.this);
                editText.setSingleLine(true);
                if (str3 == null) {
                    str3 = "";
                }
                editText.setText(str3);
                editText.selectAll();
                FrameLayout frameLayout = new FrameLayout(WebActivity.this);
                int round = Math.round(20.0f * WebActivity.this.getResources().getDisplayMetrics().density);
                frameLayout.setPadding(round, round / 2, round, 0);
                frameLayout.addView(editText);
                AlertDialog create = WebActivity.this.dialog().setMessage(str2).setView(frameLayout).setPositiveButton(R.string.ok, new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialogInterface, int i) {
                        jsPromptResult.confirm(editText.getText().toString());
                    }
                }).setNegativeButton(R.string.cancel, new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialogInterface, int i) {
                        jsPromptResult.cancel();
                    }
                }).setOnCancelListener(new DialogInterface.OnCancelListener() {
                    @Override
                    public void onCancel(DialogInterface dialogInterface) {
                        jsPromptResult.cancel();
                    }
                }).create();
                Window window = create.getWindow();
                if (window != null) {
                    window.setSoftInputMode(4);
                }
                create.show();
                editText.requestFocus();
            }
            return true;
        }

        @Override
        public boolean onCreateWindow(WebView webView, boolean z, boolean z2, Message message) {
            if (!WebActivity.this.resumed || WebActivity.this.web == null) {
                return false;
            }
            try {
                final WebView webView2 = new WebView(WebActivity.this);
                WebActivity.this.popups.add(webView2);
                webView2.setWebViewClient(WebActivity.this.new PopupClient(webView2));
                ((WebView.WebViewTransport) message.obj).setWebView(webView2);
                message.sendToTarget();
                WebActivity.this.main.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        WebActivity.this.destroyPopup(webView2);
                    }
                }, WebActivity.POPUP_LIFETIME_MS);
                return true;
            } catch (RuntimeException e) {
                return false;
            }
        }

        @Override
        public void onCloseWindow(WebView webView) {
            if (webView != WebActivity.this.web) {
                WebActivity.this.destroyPopup(webView);
            }
        }
    }
}
