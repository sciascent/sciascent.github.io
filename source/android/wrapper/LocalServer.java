package io.researchsuites.app;

import io.researchsuites.app.Inbox;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.MalformedURLException;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;

final class LocalServer {
    private static final long HEAD_DEADLINE_MS = 10000;
    private static final int MAX_BODY = 52428800;
    private static final int MAX_HEAD = 65536;
    private static final int MAX_REDIRECTS = 4;
    private static final int RELAY_MAX = 31457280;
    private static final int THREADS = 16;
    private final AssetSource assets;
    private final Log log;
    private ExecutorService pool;
    final int port;
    private final Set<String> relayHosts;
    private volatile ServerSocket socket;
    private final BackupStore store;
    private final String token;
    static final Set<String> DEFAULT_RELAY = Collections.unmodifiableSet(new TreeSet(Arrays.asList("search.rcsb.org", "data.rcsb.org", "files.rcsb.org", "rest.uniprot.org", "alphafold.ebi.ac.uk")));
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final Map<String, String> TYPES = new HashMap();

    interface Log {
        void log(String str);
    }

    static {
        TYPES.put("html", "text/html; charset=utf-8");
        TYPES.put("js", "text/javascript; charset=utf-8");
        TYPES.put("css", "text/css; charset=utf-8");
        TYPES.put("json", "application/json; charset=utf-8");
        TYPES.put("webmanifest", "application/manifest+json; charset=utf-8");
        TYPES.put("png", "image/png");
        TYPES.put("svg", "image/svg+xml");
        TYPES.put("ico", "image/x-icon");
        TYPES.put("txt", "text/plain; charset=utf-8");
        TYPES.put("md", "text/markdown; charset=utf-8");
    }

    LocalServer(int i, String str, AssetSource assetSource, BackupStore backupStore, Set<String> set, Log log) {
        this.port = i;
        this.token = str;
        this.assets = assetSource;
        this.store = backupStore;
        this.relayHosts = set;
        this.log = log;
    }

    String origin() {
        return "http://127.0.0.1:" + this.port;
    }

    void start() throws IOException {
        ServerSocket serverSocket = new ServerSocket();
        serverSocket.setReuseAddress(true);
        serverSocket.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), this.port), 64);
        this.socket = serverSocket;
        this.pool = Executors.newFixedThreadPool(THREADS, new ThreadFactory() {
            @Override
            public Thread newThread(Runnable runnable) {
                Thread thread = new Thread(runnable, "suites-http");
                thread.setDaemon(true);
                return thread;
            }
        });
        Thread thread = new Thread(new Runnable() {
            @Override
            public void run() {
                LocalServer.this.acceptLoop();
            }
        }, "suites-accept");
        thread.setDaemon(true);
        thread.start();
    }

    void stop() {
        try {
            if (this.socket != null) {
                this.socket.close();
            }
        } catch (IOException e) {
        }
        if (this.pool != null) {
            this.pool.shutdownNow();
        }
    }
    public void acceptLoop() {
        while (this.socket != null && !this.socket.isClosed()) {
            try {
                final Socket accept = this.socket.accept();
                this.pool.execute(new Runnable() {
                    @Override
                    public void run() {
                        LocalServer.this.handle(accept);
                    }
                });
            } catch (IOException e) {
                if (this.socket == null || this.socket.isClosed()) {
                    return;
                }
            }
        }
    }

    private static final class Request {
        byte[] body;
        final Map<String, String> headers;
        String method;
        String path;
        String query;

        private Request() {
            this.method = "";
            this.path = "";
            this.query = "";
            this.headers = new HashMap();
            this.body = new byte[0];
        }

        String header(String str) {
            String str2 = this.headers.get(str.toLowerCase(Locale.US));
            return str2 == null ? "" : str2;
        }

        long declared() {
            String header = header("content-length");
            if (header.isEmpty()) {
                return 0L;
            }
            try {
                long parseLong = Long.parseLong(header);
                if (parseLong >= 0) {
                    return parseLong;
                }
                return -1L;
            } catch (NumberFormatException e) {
                return -1L;
            }
        }
    }

    private static final class Response {
        byte[] body;
        final Map<String, String> extra;
        int status;
        String type;

        private Response() {
            this.status = 200;
            this.type = "application/json; charset=utf-8";
            this.body = new byte[0];
            this.extra = new LinkedHashMap();
        }

        static Response json(int i, Object obj) {
            Response response = new Response();
            response.status = i;
            response.body = MiniJson.stringify(obj).getBytes(LocalServer.UTF8);
            return response;
        }
    }
    public void handle(Socket socket) {
        try {
            try {
                socket.setSoTimeout(10000);
                BufferedInputStream bufferedInputStream = new BufferedInputStream(socket.getInputStream());
                BufferedOutputStream bufferedOutputStream = new BufferedOutputStream(socket.getOutputStream());
                Request readHead = readHead(bufferedInputStream);
                if (readHead == null) {
                    try {
                        socket.close();
                        return;
                    } catch (IOException e) {
                        return;
                    }
                }
                Response refuseEarly = refuseEarly(readHead);
                if (refuseEarly == null) {
                    socket.setSoTimeout(30000);
                    if (!readBody(bufferedInputStream, readHead)) {
                        try {
                            socket.close();
                            return;
                        } catch (IOException e2) {
                            return;
                        }
                    } else {
                        try {
                            refuseEarly = route(readHead);
                        } catch (Exception e3) {
                            refuseEarly = Response.json(500, err(String.valueOf(e3.getMessage())));
                        } catch (OutOfMemoryError e4) {
                            refuseEarly = Response.json(500, err("not enough memory for this request"));
                        }
                    }
                }
                write(bufferedOutputStream, readHead, refuseEarly);
                bufferedOutputStream.flush();
                socket.shutdownOutput();
                try {
                    socket.close();
                } catch (IOException e5) {
                }
            } catch (OutOfMemoryError e6) {
                try {
                    socket.close();
                } catch (IOException e7) {
                }
            }
        } catch (IOException e8) {
            try {
                socket.close();
            } catch (IOException e9) {
            }
        } catch (RuntimeException e10) {
            try {
                socket.close();
            } catch (IOException e11) {
            }
        } catch (Throwable th) {
            try {
                socket.close();
            } catch (IOException e12) {
            }
            throw th;
        }
    }

    private Response refuseEarly(Request request) {
        if (!hostOk(request)) {
            return Response.json(403, err("unknown host name"));
        }
        long declared = request.declared();
        if (declared == 0) {
            return null;
        }
        if (!request.method.equals("POST") || !request.path.equals("/api/backup/save")) {
            return Response.json(413, err("unexpected request body"));
        }
        if (!authorized(request)) {
            return Response.json(403, err("not allowed"));
        }
        if (declared < 0 || declared > 52428800) {
            return Response.json(413, err("empty or too large"));
        }
        return null;
    }

    private static boolean readBody(InputStream inputStream, Request request) throws IOException {
        int declared = (int) request.declared();
        if (declared <= 0) {
            return true;
        }
        byte[] bArr = new byte[declared];
        int i = 0;
        while (i < declared) {
            int read = inputStream.read(bArr, i, declared - i);
            if (read < 0) {
                return false;
            }
            i += read;
        }
        request.body = bArr;
        return true;
    }

    private static Request readHead(InputStream inputStream) throws IOException {
        ByteArrayOutputStream byteArrayOutputStream = new ByteArrayOutputStream();
        long currentTimeMillis = System.currentTimeMillis() + HEAD_DEADLINE_MS;
        int i = 0;
        while (i < MAX_REDIRECTS) {
            int read = inputStream.read();
            if (read < 0 || System.currentTimeMillis() > currentTimeMillis) {
                return null;
            }
            byteArrayOutputStream.write(read);
            if (byteArrayOutputStream.size() > MAX_HEAD) {
                return null;
            }
            if ((i == 0 || i == 2) && read == 13) {
                i++;
            } else if ((i == 1 || i == 3) && read == 10) {
                i++;
            } else {
                i = read == 13 ? 1 : 0;
            }
        }
        String[] split = new String(byteArrayOutputStream.toByteArray(), UTF8).split("\r\n");
        String[] split2 = split[0].split(" ");
        if (split2.length < 2) {
            return null;
        }
        Request request = new Request();
        request.method = split2[0].toUpperCase(Locale.US);
        String str = split2[1];
        int indexOf = str.indexOf(63);
        request.path = indexOf < 0 ? str : str.substring(0, indexOf);
        request.query = indexOf < 0 ? "" : str.substring(indexOf + 1);
        for (int i2 = 1; i2 < split.length; i2++) {
            int indexOf2 = split[i2].indexOf(58);
            if (indexOf2 > 0) {
                request.headers.put(split[i2].substring(0, indexOf2).trim().toLowerCase(Locale.US), split[i2].substring(indexOf2 + 1).trim());
            }
        }
        return request;
    }

    private static String reason(int i) {
        switch (i) {
            case 200:
                return "OK";
            case 204:
                return "No Content";
            case 301:
                return "Moved Permanently";
            case 302:
                return "Found";
            case 304:
                return "Not Modified";
            case 400:
                return "Bad Request";
            case 403:
                return "Forbidden";
            case 404:
                return "Not Found";
            case 405:
                return "Method Not Allowed";
            case 413:
                return "Payload Too Large";
            case 502:
                return "Bad Gateway";
            default:
                return i >= 500 ? "Server Error" : "Status";
        }
    }

    private static void write(OutputStream outputStream, Request request, Response response) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(response.status).append(' ').append(reason(response.status)).append("\r\n");
        if (response.status != 204) {
            sb.append("Content-Type: ").append(response.type).append("\r\n");
            sb.append("Content-Length: ").append(response.body.length).append("\r\n");
        }
        sb.append("Cache-Control: no-cache\r\n");
        sb.append("X-Content-Type-Options: nosniff\r\n");
        for (Map.Entry<String, String> entry : response.extra.entrySet()) {
            sb.append(entry.getKey()).append(": ").append(entry.getValue()).append("\r\n");
        }
        sb.append("Connection: close\r\n\r\n");
        outputStream.write(sb.toString().getBytes(UTF8));
        if (request.method.equals("HEAD") || response.status == 204) {
            return;
        }
        outputStream.write(response.body);
    }

    private static Map<String, Object> err(String str) {
        LinkedHashMap linkedHashMap = new LinkedHashMap();
        linkedHashMap.put("ok", Boolean.FALSE);
        linkedHashMap.put("error", str);
        return linkedHashMap;
    }

    private static Map<String, String> params(String str) {
        HashMap hashMap = new HashMap();
        if (str.isEmpty()) {
            return hashMap;
        }
        for (String str2 : str.split("&")) {
            int indexOf = str2.indexOf(61);
            String decode = decode(indexOf < 0 ? str2 : str2.substring(0, indexOf), true);
            String decode2 = indexOf < 0 ? "" : decode(str2.substring(indexOf + 1), true);
            if (!hashMap.containsKey(decode)) {
                hashMap.put(decode, decode2);
            }
        }
        return hashMap;
    }

    static String decode(String str, boolean z) {
        ByteArrayOutputStream byteArrayOutputStream = new ByteArrayOutputStream();
        int i = 0;
        while (i < str.length()) {
            char charAt = str.charAt(i);
            if (charAt == '%' && i + 2 < str.length()) {
                try {
                    byteArrayOutputStream.write(Integer.parseInt(str.substring(i + 1, i + 3), THREADS));
                    i += 3;
                } catch (NumberFormatException e) {
                }
            }
            if (charAt == '+' && z) {
                byteArrayOutputStream.write(32);
                i++;
            } else {
                int codePointAt = str.codePointAt(i);
                byte[] bytes = new String(Character.toChars(codePointAt)).getBytes(UTF8);
                byteArrayOutputStream.write(bytes, 0, bytes.length);
                i += Character.charCount(codePointAt);
            }
        }
        return new String(byteArrayOutputStream.toByteArray(), UTF8);
    }

    private boolean hostOk(Request request) {
        String lowerCase = request.header("host").toLowerCase(Locale.US);
        int lastIndexOf = lowerCase.lastIndexOf(58);
        if (lastIndexOf > 0 && lowerCase.indexOf(93) < lastIndexOf) {
            lowerCase = lowerCase.substring(0, lastIndexOf);
        }
        return lowerCase.equals("127.0.0.1") || lowerCase.equals("localhost");
    }

    private boolean authorized(Request request) {
        for (String str : request.header("cookie").split(";")) {
            String trim = str.trim();
            if (trim.startsWith("suites_token=") && constantTimeEquals(trim.substring(13), this.token)) {
                return true;
            }
        }
        return false;
    }

    private static boolean constantTimeEquals(String str, String str2) {
        if (str.length() != str2.length()) {
            return false;
        }
        int i = 0;
        for (int i2 = 0; i2 < str.length(); i2++) {
            i |= str.charAt(i2) ^ str2.charAt(i2);
        }
        return i == 0;
    }

    private boolean sameOrigin(Request request) {
        String header = request.header("origin");
        return header.isEmpty() || header.equals("null") || header.equals(origin()) || header.equals(new StringBuilder().append("http://localhost:").append(this.port).toString());
    }

    private Response route(Request request) throws IOException {
        if (!hostOk(request)) {
            return Response.json(403, err("unknown host name"));
        }
        String str = request.path;
        if (str.startsWith("/api/")) {
            if (!authorized(request)) {
                return Response.json(403, err("not allowed"));
            }
            if (str.startsWith("/api/inbox")) {
                Inbox.Answer answer = Inbox.answer(request.method, str, request.query, this.store.dir);
                Response json = Response.json(answer.status, "");
                json.type = answer.type;
                json.body = answer.body;
                return json;
            }
            if (str.equals("/api/keep")) {
                Inbox.Answer answer2 = Keep.answer(request.method, request.query, request.header("x-keep"));
                Response json2 = Response.json(answer2.status, "");
                json2.type = answer2.type;
                json2.body = answer2.body;
                return json2;
            }
            if (str.startsWith("/api/inbox")) {
                Inbox.Answer answer3 = Inbox.answer(request.method, str, request.query, this.store.dir);
                Response json3 = Response.json(answer3.status, "");
                json3.type = answer3.type;
                json3.body = answer3.body;
                return json3;
            }
            if (!str.equals("/api/keep")) {
                return (str.equals("/api/backup/ping") && (request.method.equals("GET") || request.method.equals("HEAD"))) ? ping() : (str.equals("/api/backup/list") && request.method.equals("GET")) ? list(params(request.query)) : (str.equals("/api/backup/save") && request.method.equals("POST")) ? save(request) : (str.equals("/api/relay") && request.method.equals("GET")) ? relay(request, params(request.query)) : Response.json(404, err("not found"));
            }
            Inbox.Answer answer4 = Keep.answer(request.method, request.query, request.header("x-keep"));
            Response json4 = Response.json(answer4.status, "");
            json4.type = answer4.type;
            json4.body = answer4.body;
            return json4;
        }
        if (str.startsWith("/")) {
            str = str.substring(1);
        }
        String decode = decode(str, false);
        if (BackupStore.FILE.matcher(decode).matches()) {
            if (!authorized(request)) {
                return Response.json(403, err("not allowed"));
            }
            byte[] read = this.store.read(decode);
            if (read == null) {
                return Response.json(404, err("not found"));
            }
            Response response = new Response();
            response.body = read;
            return response;
        }
        if (!request.method.equals("GET") && !request.method.equals("HEAD")) {
            return Response.json(405, err("method not allowed"));
        }
        if (decode.isEmpty()) {
            decode = "index.html";
        }
        if (decode.contains("..") || decode.contains("\\") || decode.startsWith("/") || decode.indexOf(0) >= 0) {
            return Response.json(404, err("not found"));
        }
        byte[] read2 = this.assets.read(decode);
        if (read2 == null) {
            Response response2 = new Response();
            response2.status = 404;
            response2.type = "text/plain; charset=utf-8";
            response2.body = ("Not found: " + decode).getBytes(UTF8);
            return response2;
        }
        Response response3 = new Response();
        int lastIndexOf = decode.lastIndexOf(46);
        String lowerCase = lastIndexOf < 0 ? "" : decode.substring(lastIndexOf + 1).toLowerCase(Locale.US);
        response3.type = TYPES.containsKey(lowerCase) ? TYPES.get(lowerCase) : "application/octet-stream";
        response3.body = read2;
        return response3;
    }

    private Response ping() {
        LinkedHashMap linkedHashMap = new LinkedHashMap();
        linkedHashMap.put("ok", Boolean.TRUE);
        linkedHashMap.put("dir", this.store.where());
        linkedHashMap.put("keep", Long.valueOf(this.store.keep));
        linkedHashMap.put("relay", Boolean.valueOf(!this.relayHosts.isEmpty()));
        linkedHashMap.put("relay_hosts", new ArrayList(new TreeSet(this.relayHosts)));
        linkedHashMap.put("app", "android");
        return Response.json(200, linkedHashMap);
    }

    private Response list(Map<String, String> map) {
        String str = map.containsKey("suite") ? map.get("suite") : "";
        String str2 = map.get("app");
        if (!BackupStore.SLUG.matcher(str).matches() || (str2 != null && !BackupStore.SLUG.matcher(str2).matches())) {
            return Response.json(400, err("bad suite or app"));
        }
        LinkedHashMap linkedHashMap = new LinkedHashMap();
        linkedHashMap.put("ok", Boolean.TRUE);
        linkedHashMap.put("files", new ArrayList(this.store.list(str, str2)));
        return Response.json(200, linkedHashMap);
    }

    private Response save(Request request) throws IOException {
        if (!sameOrigin(request)) {
            return Response.json(403, err("wrong origin"));
        }
        if (request.body.length == 0) {
            return Response.json(413, err("empty or too large"));
        }
        try {
            Object parse = MiniJson.parse(new String(request.body, UTF8));
            if (!(parse instanceof Map)) {
                return Response.json(400, err("not a backup request"));
            }
            Map map = (Map) parse;
            Object obj = map.get("suite");
            Object obj2 = map.get("app");
            String str = map.containsKey("tag") ? map.get("tag") : "";
            Object obj3 = map.get("payload");
            if (!(obj instanceof String) || !(obj2 instanceof String) || !(str instanceof String) || !(obj3 instanceof Map) || !BackupStore.SLUG.matcher((String) obj).matches() || !BackupStore.SLUG.matcher((String) obj2).matches() || (!((String) str).isEmpty() && !str.equals("pre-restore"))) {
                return Response.json(400, err("bad suite, app or payload"));
            }
            String save = this.store.save((String) obj, (String) obj2, (String) str, MiniJson.stringify(obj3).getBytes(UTF8));
            LinkedHashMap linkedHashMap = new LinkedHashMap();
            linkedHashMap.put("ok", Boolean.TRUE);
            linkedHashMap.put("file", save);
            linkedHashMap.put("bytes", Long.valueOf(r0.length));
            if (this.log != null) {
                this.log.log("backup " + save);
            }
            return Response.json(200, linkedHashMap);
        } catch (IllegalArgumentException e) {
            return Response.json(400, err("not JSON"));
        }
    }

    private boolean relayAllowed(URL url) {
        return url != null && "https".equals(url.getProtocol()) && url.getHost() != null && this.relayHosts.contains(url.getHost().toLowerCase(Locale.US)) && url.getUserInfo() == null && url.getPort() == -1;
    }

    /* JADX WARN: Multi-variable type inference failed */
    /* JADX WARN: Type inference failed for: r2v19, types: [java.util.Map, java.util.Map<java.lang.String, java.lang.String>] */
    /* JADX WARN: Type inference failed for: r2v23, types: [java.lang.Object, java.util.Map] */
    /* JADX WARN: Type inference failed for: r2v25, types: [java.lang.Object, java.util.Map] */
    /* JADX WARN: Unsupported multi-entry loop pattern (BACK_EDGE: B:98:0x020e -> B:37:0x0018). Please report as a decompilation issue!!! */
    /* JADX WARN: Unsupported multi-entry loop pattern (BACK_EDGE: B:99:0x0210 -> B:37:0x0018). Please report as a decompilation issue!!! */
    private Response relay(Request request, Map<String, String> map) throws IOException {
        IOException e;
        Throwable th;
        HttpURLConnection httpURLConnection;
        HttpURLConnection httpURLConnection2;
        Response json;
        HttpURLConnection httpURLConnection3;
        int responseCode;
        byte[] bArr;
        HttpURLConnection httpURLConnection4 = null;
        httpURLConnection4 = null;
        httpURLConnection4 = null;
        httpURLConnection4 = null;
        httpURLConnection4 = null;
        httpURLConnection4 = null;
        httpURLConnection4 = null;
        httpURLConnection4 = null;
        if (this.relayHosts.isEmpty()) {
            return Response.json(404, err("relay is off"));
        }
        if (request.header("sec-fetch-site").equals("cross-site")) {
            return Response.json(403, err("wrong origin"));
        }
        try {
            URL url = new URI(map.containsKey("url") ? map.get("url") : "").toURL();
            if (!relayAllowed(url)) {
                return Response.json(403, err("address not allowed"));
            }
            int i = 0;
            URL url2 = url;
            while (true) {
                try {
                    try {
                        httpURLConnection3 = (HttpURLConnection) url2.openConnection();
                    } catch (Throwable th2) {
                        th = th2;
                        httpURLConnection = httpURLConnection4;
                    }
                } catch (IOException e2) {
                    e = e2;
                    httpURLConnection2 = httpURLConnection4;
                }
                try {
                    httpURLConnection3.setConnectTimeout(30000);
                    httpURLConnection3.setReadTimeout(30000);
                    httpURLConnection3.setInstanceFollowRedirects(false);
                    httpURLConnection3.setRequestProperty("Accept", request.header("accept").isEmpty() ? "application/json" : request.header("accept"));
                    httpURLConnection3.setRequestProperty("User-Agent", "SciAscent relay");
                    responseCode = httpURLConnection3.getResponseCode();
                    if (responseCode < 300 || responseCode > 399 || responseCode == 304) {
                        break;
                    }
                    String headerField = httpURLConnection3.getHeaderField("Location");
                    httpURLConnection3.disconnect();
                    if (headerField == null) {
                        json = Response.json(502, err("redirect without an address"));
                        if (0 != 0) {
                            httpURLConnection4.disconnect();
                        }
                    } else if (i >= MAX_REDIRECTS) {
                        json = Response.json(502, err("too many redirects"));
                        if (0 != 0) {
                            httpURLConnection4.disconnect();
                        }
                    } else {
                        URL url3 = new URL(url2, headerField);
                        if (relayAllowed(url3)) {
                            i++;
                            url2 = url3;
                        } else {
                            json = Response.json(403, err("redirected to an address that is not allowed"));
                            if (0 != 0) {
                                httpURLConnection4.disconnect();
                            }
                        }
                    }
                } catch (IOException e3) {
                    e = e3;
                    httpURLConnection2 = httpURLConnection3;
                    json = Response.json(502, err("could not reach " + url2.getHost() + ": " + e.getMessage()));
                    httpURLConnection4 = httpURLConnection2;
                    if (httpURLConnection2 != null) {
                        httpURLConnection2.disconnect();
                        httpURLConnection4 = httpURLConnection2;
                    }
                    return json;
                } catch (Throwable th3) {
                    th = th3;
                    httpURLConnection = httpURLConnection3;
                    if (httpURLConnection == null) {
                        throw th;
                    }
                    httpURLConnection.disconnect();
                    throw th;
                }
            }
            InputStream errorStream = responseCode >= 400 ? httpURLConnection3.getErrorStream() : httpURLConnection3.getInputStream();
            byte[] bArr2 = new byte[0];
            if (errorStream != null) {
                int contentLength = httpURLConnection3.getContentLength();
                if (contentLength > RELAY_MAX) {
                    errorStream.close();
                    ?? err = err("response too large");
                    Response json2 = Response.json(502, err);
                    if (httpURLConnection3 != null) {
                        httpURLConnection3.disconnect();
                    }
                    json = json2;
                    httpURLConnection4 = err;
                } else {
                    if (contentLength <= 0) {
                        contentLength = MAX_HEAD;
                    }
                    ByteArrayOutputStream byteArrayOutputStream = new ByteArrayOutputStream(contentLength);
                    byte[] bArr3 = new byte[16384];
                    do {
                        int read = errorStream.read(bArr3);
                        if (read > 0) {
                            byteArrayOutputStream.write(bArr3, 0, read);
                        } else {
                            errorStream.close();
                            bArr = byteArrayOutputStream.toByteArray();
                        }
                    } while (byteArrayOutputStream.size() <= RELAY_MAX);
                    ?? err2 = err("response too large");
                    Response json3 = Response.json(502, err2);
                    if (httpURLConnection3 != null) {
                        httpURLConnection3.disconnect();
                    }
                    json = json3;
                    httpURLConnection4 = err2;
                }
                return json;
            }
            bArr = bArr2;
            Response response = new Response();
            response.status = responseCode;
            response.type = httpURLConnection3.getContentType() == null ? "application/octet-stream" : httpURLConnection3.getContentType();
            response.body = bArr;
            for (String str : new String[]{"X-Total-Results", "Link"}) {
                String headerField2 = httpURLConnection3.getHeaderField(str);
                if (headerField2 != null) {
                    response.extra.put(str, headerField2);
                }
            }
            ?? r2 = response.extra;
            r2.put("Content-Security-Policy", "sandbox");
            if (httpURLConnection3 != null) {
                httpURLConnection3.disconnect();
            }
            json = response;
            httpURLConnection4 = r2;
            return json;
        } catch (IllegalArgumentException e4) {
            return Response.json(403, err("address not allowed"));
        } catch (MalformedURLException e5) {
            return Response.json(403, err("address not allowed"));
        } catch (URISyntaxException e6) {
            return Response.json(403, err("address not allowed"));
        }
    }

    List<String> describe() {
        ArrayList arrayList = new ArrayList();
        arrayList.add("origin " + origin());
        arrayList.add("backups " + this.store.where());
        return arrayList;
    }
}
