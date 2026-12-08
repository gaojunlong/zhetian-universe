package com.zhetian.universe.app;

import android.content.Context;
import android.content.res.AssetManager;
import android.util.Base64;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.Calendar;
import java.util.Date;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * 轻量本地 HTTP 静态资源与图片存储服务器（固定绑定 127.0.0.1:18923，保证 localStorage / IndexedDB 域名持久化）
 * 上游 AI 代理路由已解耦委托至 UpstreamProxyHandler。
 */
public class LocalAssetServer {
    public static final int PREFERRED_PORT = 18925;
    private static final int STREAM_BUF_SIZE = 16384;

    private final Context context;
    private static final int MAX_NATIVE_LOGS = 200;
    private static final Deque<JSONObject> NATIVE_LOGS = new ArrayDeque<>();

    public static void logNative(String level, String tag, String text) {
        try {
            Calendar cal = Calendar.getInstance();
            Date now = cal.getTime();
            int min10 = (cal.get(Calendar.MINUTE) / 10) * 10;
            String bucketId = String.format(Locale.US, "%04d-%02d-%02d_%02d-%02d",
                    cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH),
                    cal.get(Calendar.HOUR_OF_DAY), min10);
            String timeStr = new SimpleDateFormat("HH:mm:ss", Locale.US).format(now);
            JSONObject item = new JSONObject();
            item.put("bucketId", bucketId);
            item.put("time", timeStr);
            item.put("level", level != null ? level : "info");
            item.put("tag", tag != null ? tag : "Native");
            item.put("text", text != null ? text : "");
            synchronized (NATIVE_LOGS) {
                NATIVE_LOGS.addLast(item);
                while (NATIVE_LOGS.size() > MAX_NATIVE_LOGS) {
                    NATIVE_LOGS.removeFirst();
                }
            }
        } catch (Exception ignored) {}
    }

    private static byte[] exportNativeLogsJson() {
        try {
            org.json.JSONArray arr = new org.json.JSONArray();
            synchronized (NATIVE_LOGS) {
                for (JSONObject o : NATIVE_LOGS) arr.put(o);
            }
            JSONObject root = new JSONObject();
            root.put("logs", arr);
            return root.toString().getBytes(StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "{\"logs\":[]}".getBytes(StandardCharsets.UTF_8);
        }
    }

    private final AssetManager assets;
    private final File userImagesRoot;
    private final UpstreamProxyHandler proxyHandler = new UpstreamProxyHandler();
    private ServerSocket serverSocket;
    private ExecutorService pool;
    private ThreadPoolExecutor proxyPool;
    private static volatile int activePort = PREFERRED_PORT;
    private static volatile LocalAssetServer sharedInstance = null;
    private volatile boolean running = false;
    private int boundPort = PREFERRED_PORT;

    public static synchronized LocalAssetServer getSharedInstance(Context context) {
        if (sharedInstance == null) {
            sharedInstance = new LocalAssetServer(context.getApplicationContext());
        }
        return sharedInstance;
    }

    public LocalAssetServer(Context context) {
        this.context = context.getApplicationContext();
        this.assets = this.context.getAssets();
        this.userImagesRoot = new File(this.context.getFilesDir(), "user_images");
        if (!this.userImagesRoot.exists()) {
            this.userImagesRoot.mkdirs();
        }
    }

    public synchronized int start() throws IOException {
        if (running && serverSocket != null && !serverSocket.isClosed()) {
            return boundPort;
        }
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        ServerSocket ss = null;
        IOException lastBindErr = null;
        // 最多退避重试 6 次绑定固定主端口 18923，避免覆盖安装/热重启瞬间 TIME_WAIT 或旧连接未释放导致回退随机端口
        for (int attempt = 1; attempt <= 6; attempt++) {
            ServerSocket candidate = new ServerSocket();
            candidate.setReuseAddress(true);
            try {
                candidate.bind(new InetSocketAddress(loopback, PREFERRED_PORT), 64);
                ss = candidate;
                break;
            } catch (IOException busy) {
                lastBindErr = busy;
                try { candidate.close(); } catch (IOException ignored) {}
                if (attempt < 6) {
                    try { Thread.sleep(150L * attempt); } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
            }
        }
        if (ss == null) {
            ss = new ServerSocket();
            ss.setReuseAddress(true);
            ss.bind(new InetSocketAddress(loopback, 0), 64);
            logNative("warn", "LocalServer", "主端口 " + PREFERRED_PORT + " 持续被占用，已临时回退至端口 " + ss.getLocalPort()
                    + (lastBindErr != null ? (" (" + lastBindErr.getMessage() + ")") : ""));
        } else {
            logNative("info", "LocalServer", "本地服务已绑定主端口 " + PREFERRED_PORT);
        }
        serverSocket = ss;
        boundPort = serverSocket.getLocalPort();
        activePort = boundPort;
        running = true;
        pool = Executors.newFixedThreadPool(6);
        proxyPool = new ThreadPoolExecutor(
                4, 24, 60L, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>(32)
        );
        proxyPool.allowCoreThreadTimeOut(true);

        Thread acceptThread = new Thread(() -> {
            while (running && serverSocket != null && !serverSocket.isClosed()) {
                try {
                    Socket client = serverSocket.accept();
                    pool.execute(() -> handleClient(client));
                } catch (IOException ignored) {
                    if (!running) break;
                }
            }
        }, "DouluoLocalServer");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return boundPort;
    }

    public void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {}
        if (pool != null) pool.shutdownNow();
        if (proxyPool != null) proxyPool.shutdownNow();
    }

    public int getPort() {
        return boundPort;
    }

    public static int getActivePort() {
        return activePort;
    }

    private void handleClient(Socket socket) {
        boolean handedOff = false;
        Socket s = socket;
        try {
            s.setSoTimeout(30000);
            BufferedInputStream in = new BufferedInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();

            String requestLine = readLine(in);
            if (requestLine == null || requestLine.isEmpty()) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0].toUpperCase(Locale.US);
            String rawTarget = parts[1];

            Map<String, String> headers = new HashMap<>();
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon > 0) {
                    headers.put(line.substring(0, colon).trim().toLowerCase(Locale.US),
                            line.substring(colon + 1).trim());
                }
            }

            String reqOrigin = headers.get("origin");
            if (reqOrigin != null && !reqOrigin.isEmpty() && !isAllowedOrigin(reqOrigin, boundPort)) {
                sendJsonError(out, 403, "Forbidden origin");
                return;
            }

            if ("OPTIONS".equals(method)) {
                sendResponse(out, 204, "No Content", "text/plain", new byte[0], "no-store");
                return;
            }

            int qIdx = rawTarget.indexOf('?');
            String pathOnly = qIdx >= 0 ? rawTarget.substring(0, qIdx) : rawTarget;
            String decodedPath = URLDecoder.decode(pathOnly, "UTF-8");

            if ("/api/native-logs".equals(decodedPath) && ("GET".equals(method) || "POST".equals(method))) {
                sendResponse(out, 200, "OK", "application/json; charset=utf-8", exportNativeLogsJson(), "no-store");
                return;
            }

            if ("POST".equals(method)) {
                if ("/api/images/upload".equals(decodedPath)) {
                    byte[] body = readPostBody(in, headers, 20 * 1024 * 1024);
                    handleImageUpload(out, body);
                    return;
                }
                if ("/api/images/delete".equals(decodedPath)) {
                    byte[] body = readPostBody(in, headers, 1024 * 1024);
                    handleImageDelete(out, body);
                    return;
                }
                if ("/api/backends/chat-completions/generate".equals(decodedPath)
                        || "/api/backends/chat-completions/status".equals(decodedPath)) {
                    final boolean isGen = "/api/backends/chat-completions/generate".equals(decodedPath);
                    s.setSoTimeout(UpstreamProxyHandler.PROXY_TIMEOUT_MS);
                    final byte[] body = readPostBody(in, headers, isGen ? (20 * 1024 * 1024) : (2 * 1024 * 1024));
                    final Socket proxySock = s;
                    final OutputStream proxyOut = out;
                    final Map<String, String> proxyHeaders = headers;
                    try {
                        proxyPool.execute(() -> {
                            try (Socket ps = proxySock) {
                                if (isGen) {
                                    proxyHandler.handleChatCompletionsGenerate(proxyOut, proxyHeaders, body);
                                } else {
                                    proxyHandler.handleChatCompletionsStatus(proxyOut, body);
                                }
                            } catch (Throwable ignored) {}
                        });
                        handedOff = true;
                    } catch (RejectedExecutionException full) {
                        sendJsonError(out, 503, "Upstream proxy queue saturated");
                    }
                    return;
                }
            }

            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendResponse(out, 405, "Method Not Allowed", "text/plain", "Method Not Allowed".getBytes(StandardCharsets.UTF_8), "no-store");
                return;
            }

            if ("/".equals(decodedPath)) {
                decodedPath = "/index.html";
            }

            if (decodedPath.contains("..")) {
                sendResponse(out, 403, "Forbidden", "text/plain", "Forbidden".getBytes(StandardCharsets.UTF_8), "no-store");
                return;
            }

            if (decodedPath.startsWith("/user/images/")) {
                String rel = decodedPath.substring("/user/images/".length());
                File target = new File(userImagesRoot, rel);
                String rootCanon = userImagesRoot.getCanonicalPath();
                String targetCanon = target.getCanonicalPath();
                if (targetCanon.startsWith(rootCanon + File.separator) && target.isFile()) {
                    serveLocalFile(method, headers, out, target, guessMime(rel), "public, max-age=3600");
                    return;
                }
            }

            String assetRel = decodedPath.startsWith("/") ? decodedPath.substring(1) : decodedPath;
            String cacheCtrl = guessCacheControl(assetRel);
            File otaFile = OtaUpdateManager.resolveOtaFile(context, assetRel);
            if (otaFile != null && otaFile.isFile()) {
                serveLocalFile(method, headers, out, otaFile, guessMime(assetRel), "no-cache");
                return;
            }
            String assetPath = "public/" + assetRel;
            try (InputStream ais = assets.open(assetPath)) {
                if ("HEAD".equals(method)) {
                    sendHeaders(out, 200, "OK", guessMime(assetRel), -1, cacheCtrl, false);
                } else {
                    sendHeaders(out, 200, "OK", guessMime(assetRel), -1, cacheCtrl, true);
                    copyStreamChunked(ais, out, false);
                }
                out.flush();
            } catch (IOException notFound) {
                if (!"/favicon.ico".equals(decodedPath)) logNative("warn", "AssetServer", "404 " + decodedPath);
                sendResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Not Found".getBytes(StandardCharsets.UTF_8), "no-store");
            }
        } catch (Throwable ignored) {
        } finally {
            if (!handedOff && s != null) {
                try { s.close(); } catch (IOException ignored) {}
            }
        }
    }

    private byte[] readPostBody(InputStream in, Map<String, String> headers, int maxBytes) throws IOException {
        int contentLen = 0;
        try {
            contentLen = Integer.parseInt(headers.getOrDefault("content-length", "0"));
        } catch (NumberFormatException ignored) {}
        return readFixedBytes(in, Math.max(0, Math.min(contentLen, maxBytes)));
    }

    private static String normalizeImageFormat(String rawFmt) {
        String lower = sanitizeSegment(rawFmt).toLowerCase(Locale.US);
        if ("png".equals(lower) || "jpg".equals(lower) || "jpeg".equals(lower)
                || "webp".equals(lower) || "gif".equals(lower) || "avif".equals(lower)) {
            return lower;
        }
        return "webp";
    }

    private void handleImageUpload(OutputStream out, byte[] body) throws IOException {
        try {
            JSONObject json = new JSONObject(new String(body, StandardCharsets.UTF_8));
            String chName = sanitizeSegment(json.optString("ch_name", "douluo"));
            String filename = sanitizeSegment(json.optString("filename", "img_" + System.currentTimeMillis()));
            String format = normalizeImageFormat(json.optString("format", "webp"));
            String b64 = json.optString("image", "");
            int comma = b64.indexOf(',');
            if (comma >= 0) b64 = b64.substring(comma + 1);
            byte[] imgBytes = Base64.decode(b64, Base64.DEFAULT);

            String rootCanon = userImagesRoot.getCanonicalPath();
            File dir = new File(userImagesRoot, chName);
            String dirCanon = dir.getCanonicalPath();
            if (!dirCanon.startsWith(rootCanon + File.separator)) {
                sendJsonError(out, 403, "Forbidden path");
                return;
            }
            if (!dir.exists()) dir.mkdirs();
            String finalName = filename.endsWith("." + format) ? filename : (filename + "." + format);
            File target = new File(dir, finalName);
            String targetCanon = target.getCanonicalPath();
            if (!targetCanon.startsWith(rootCanon + File.separator)) {
                sendJsonError(out, 403, "Forbidden path");
                return;
            }
            try (FileOutputStream fos = new FileOutputStream(target)) {
                fos.write(imgBytes);
            }
            JSONObject resp = new JSONObject();
            resp.put("path", "user/images/" + chName + "/" + finalName);
            sendResponse(out, 200, "OK", "application/json; charset=utf-8", resp.toString().getBytes(StandardCharsets.UTF_8), "no-store");
        } catch (Exception e) {
            sendJsonError(out, 500, e.getMessage() != null ? e.getMessage() : "upload_failed");
        }
    }

    private void handleImageDelete(OutputStream out, byte[] body) throws IOException {
        try {
            JSONObject json = new JSONObject(new String(body, StandardCharsets.UTF_8));
            String rawPath = json.optString("path", "").trim();
            while (rawPath.startsWith("/")) rawPath = rawPath.substring(1);
            if (rawPath.startsWith("user/images/")) {
                rawPath = rawPath.substring("user/images/".length());
            }
            if (rawPath.isEmpty() || rawPath.contains("..")) {
                sendJsonError(out, 400, "Invalid image path");
                return;
            }
            File target = new File(userImagesRoot, rawPath);
            String rootCanon = userImagesRoot.getCanonicalPath();
            String targetCanon = target.getCanonicalPath();
            if (!targetCanon.startsWith(rootCanon + File.separator)) {
                sendJsonError(out, 403, "Forbidden image path");
                return;
            }
            boolean deleted = !target.exists() || target.delete();
            JSONObject resp = new JSONObject();
            resp.put("ok", true);
            resp.put("deleted", deleted);
            sendResponse(out, 200, "OK", "application/json; charset=utf-8", resp.toString().getBytes(StandardCharsets.UTF_8), "no-store");
        } catch (Exception e) {
            sendJsonError(out, 500, e.getMessage() != null ? e.getMessage() : "delete_failed");
        }
    }

    static String httpStatusText(int code) {
        switch (code) {
            case 200: return "OK";
            case 201: return "Created";
            case 204: return "No Content";
            case 400: return "Bad Request";
            case 401: return "Unauthorized";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            case 429: return "Too Many Requests";
            case 500: return "Internal Server Error";
            case 502: return "Bad Gateway";
            case 503: return "Service Unavailable";
            case 504: return "Gateway Timeout";
            default: return code >= 200 && code < 300 ? "OK" : "Error";
        }
    }

    static void sendJsonError(OutputStream out, int code, String message) throws IOException {
        String errJson;
        try {
            JSONObject errObj = new JSONObject();
            JSONObject inner = new JSONObject();
            inner.put("message", message);
            errObj.put("error", inner);
            errJson = errObj.toString();
        } catch (Exception ignored) {
            errJson = "{\"error\":{\"message\":\"request_failed\"}}";
        }
        sendResponse(out, code, httpStatusText(code), "application/json; charset=utf-8", errJson.getBytes(StandardCharsets.UTF_8), "no-store");
    }

    private static String guessCacheControl(String assetRel) {
        String lower = assetRel.toLowerCase(Locale.US);
        if (lower.startsWith("vendor/")
                || lower.endsWith(".png")
                || lower.endsWith(".jpg")
                || lower.endsWith(".jpeg")
                || lower.endsWith(".webp")
                || lower.endsWith(".avif")
                || lower.endsWith(".svg")
                || lower.endsWith(".woff2")
                || lower.endsWith(".woff")
                || lower.endsWith(".ttf")) {
            return "public, max-age=3600";
        }
        return "no-cache, must-revalidate";
    }

    private static String sanitizeSegment(String s) {
        String clean = s == null ? "" : s.replaceAll("[^a-zA-Z0-9_.\\-]", "_");
        while (clean.contains("..")) {
            clean = clean.replace("..", "_");
        }
        clean = clean.replaceAll("^\\.+|\\.+$", "");
        return clean.isEmpty() ? "file" : clean;
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b;
        while ((b = in.read()) != -1) {
            if (b == '\n') break;
            if (b != '\r') buf.write(b);
        }
        if (b == -1 && buf.size() == 0) return null;
        return buf.toString("UTF-8");
    }

    private static byte[] readFixedBytes(InputStream in, int length) throws IOException {
        byte[] buf = new byte[length];
        int offset = 0;
        while (offset < length) {
            int r = in.read(buf, offset, length - offset);
            if (r == -1) break;
            offset += r;
        }
        if (offset == length) return buf;
        byte[] trimmed = new byte[offset];
        System.arraycopy(buf, 0, trimmed, 0, offset);
        return trimmed;
    }

    private static void serveLocalFile(String method, Map<String, String> headers, OutputStream out, File file, String mime, String cacheCtrl) throws IOException {
        long totalLen = file.length();
        String rangeHdr = headers != null ? headers.get("range") : null;
        long start = 0L;
        long end = totalLen - 1L;
        boolean partial = false;

        if (totalLen > 0 && rangeHdr != null && rangeHdr.startsWith("bytes=")) {
            String spec = rangeHdr.substring(6).trim();
            int dash = spec.indexOf('-');
            if (dash >= 0 && spec.indexOf(',') < 0) {
                try {
                    String left = spec.substring(0, dash).trim();
                    String right = spec.substring(dash + 1).trim();
                    if (left.isEmpty() && !right.isEmpty()) {
                        long suffix = Long.parseLong(right);
                        if (suffix > 0) {
                            start = Math.max(0L, totalLen - suffix);
                            end = totalLen - 1L;
                            partial = true;
                        }
                    } else if (!left.isEmpty()) {
                        start = Long.parseLong(left);
                        end = right.isEmpty() ? (totalLen - 1L) : Math.min(totalLen - 1L, Long.parseLong(right));
                        if (start >= 0L && start <= end && start < totalLen) {
                            partial = true;
                        } else {
                            String hdr416 = "HTTP/1.1 416 Range Not Satisfiable\r\n"
                                    + "Content-Range: bytes */" + totalLen + "\r\n"
                                    + "Content-Length: 0\r\n"
                                    + "Connection: close\r\n\r\n";
                            out.write(hdr416.getBytes(StandardCharsets.US_ASCII));
                            out.flush();
                            return;
                        }
                    }
                } catch (NumberFormatException ignored) {
                    start = 0L;
                    end = totalLen - 1L;
                    partial = false;
                }
            }
        }

        long sendLen = partial ? (end - start + 1L) : totalLen;
        StringBuilder sb = new StringBuilder(320);
        sb.append("HTTP/1.1 ").append(partial ? "206 Partial Content" : "200 OK").append("\r\n");
        sb.append("Content-Type: ").append(mime).append("\r\n");
        sb.append("Accept-Ranges: bytes\r\n");
        if (partial) {
            sb.append("Content-Range: bytes ").append(start).append('-').append(end).append('/').append(totalLen).append("\r\n");
        }
        sb.append("Content-Length: ").append(sendLen).append("\r\n");
        sb.append("Cache-Control: ").append(cacheCtrl).append("\r\n");
        sb.append("X-Content-Type-Options: nosniff\r\n");
        sb.append("Vary: Origin\r\n");
        sb.append("Access-Control-Allow-Origin: http://127.0.0.1:").append(activePort).append("\r\n");
        sb.append("Access-Control-Allow-Headers: Content-Type, Authorization, Range, Last-Event-ID, X-Resume-Id, X-CSRF-Token\r\n");
        sb.append("Access-Control-Allow-Methods: GET, POST, HEAD, OPTIONS\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.US_ASCII));

        if (!"HEAD".equals(method) && sendLen > 0L) {
            try (FileInputStream fis = new FileInputStream(file)) {
                long skipped = 0L;
                while (skipped < start) {
                    long s = fis.skip(start - skipped);
                    if (s <= 0L) {
                        if (fis.read() == -1) break;
                        skipped += 1L;
                    } else {
                        skipped += s;
                    }
                }
                byte[] buf = new byte[STREAM_BUF_SIZE];
                long remaining = sendLen;
                while (remaining > 0L) {
                    int r = fis.read(buf, 0, (int) Math.min(buf.length, remaining));
                    if (r == -1) break;
                    out.write(buf, 0, r);
                    remaining -= r;
                }
            }
        }
        out.flush();
    }

    private static void copyStream(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[STREAM_BUF_SIZE];
        int r;
        while ((r = in.read(buf)) != -1) {
            out.write(buf, 0, r);
        }
    }

    static void copyStreamChunked(InputStream in, OutputStream out, boolean flushEachChunk) throws IOException {
        copyStreamChunkedTimed(in, out, flushEachChunk);
    }

    /** 流式分块转发并返回 [firstByteAtMs, totalBytes]，供上游代理记录 TTFB 与吞吐 */
    static long[] copyStreamChunkedTimed(InputStream in, OutputStream out, boolean flushEachChunk) throws IOException {
        byte[] buf = new byte[flushEachChunk ? 4096 : STREAM_BUF_SIZE];
        int r;
        long firstByteAt = 0L;
        long totalBytes = 0L;
        while ((r = in.read(buf)) != -1) {
            if (r > 0) {
                if (firstByteAt == 0L) firstByteAt = System.currentTimeMillis();
                totalBytes += r;
                out.write((Integer.toHexString(r) + "\r\n").getBytes(StandardCharsets.US_ASCII));
                out.write(buf, 0, r);
                out.write("\r\n".getBytes(StandardCharsets.US_ASCII));
                if (flushEachChunk) out.flush();
            }
        }
        out.write("0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
        return new long[]{ firstByteAt, totalBytes };
    }

    static void sendHeaders(OutputStream out, int code, String status, String mime, long contentLen, String cacheCtrl, boolean chunked) throws IOException {
        StringBuilder sb = new StringBuilder(256);
        sb.append("HTTP/1.1 ").append(code).append(' ').append(status).append("\r\n");
        sb.append("Content-Type: ").append(mime).append("\r\n");
        if (chunked) {
            sb.append("Transfer-Encoding: chunked\r\n");
        } else if (contentLen >= 0) {
            sb.append("Content-Length: ").append(contentLen).append("\r\n");
        }
        sb.append("Cache-Control: ").append(cacheCtrl).append("\r\n");
        sb.append("X-Content-Type-Options: nosniff\r\n");
        sb.append("Vary: Origin\r\n");
        sb.append("Access-Control-Allow-Origin: http://127.0.0.1:").append(activePort).append("\r\n");
        sb.append("Access-Control-Allow-Headers: Content-Type, Authorization, Last-Event-ID, X-Resume-Id, X-CSRF-Token\r\n");
        sb.append("Access-Control-Allow-Methods: GET, POST, HEAD, OPTIONS\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.US_ASCII));
    }

    static boolean isAllowedOrigin(String origin, int port) {
        if (origin == null || origin.isEmpty() || "null".equals(origin)) return true;
        String o = origin.trim().toLowerCase(Locale.US);
        return o.equals("http://127.0.0.1:" + port)
                || o.equals("http://localhost:" + port);
    }

    static void sendResponse(OutputStream out, int code, String status, String mime, byte[] body, String cacheCtrl) throws IOException {
        sendHeaders(out, code, status, mime, body.length, cacheCtrl, false);
        if (body.length > 0) {
            out.write(body);
        }
        out.flush();
    }

    private static String guessMime(String path) {
        String lower = path.toLowerCase(Locale.US);
        if (lower.endsWith(".m4a")) return "audio/mp4";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".ogg")) return "audio/ogg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".mp4")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html; charset=utf-8";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (lower.endsWith(".css")) return "text/css; charset=utf-8";
        if (lower.endsWith(".json")) return "application/json; charset=utf-8";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".avif")) return "image/avif";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }
}
