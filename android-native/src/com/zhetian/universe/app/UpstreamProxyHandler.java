package com.zhetian.universe.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 独立上游 AI 接口代理处理器（解耦自 LocalAssetServer）
 * 负责 SillyTavern 兼容的 /api/backends/chat-completions/generate 与 /status 转发，
 * 支持流式 SSE 逐块透传、custom_include_headers/body、Last-Event-ID / X-Resume-Id 断点续传头透传。
 */
public class UpstreamProxyHandler {
    public static final int PROXY_TIMEOUT_MS = 600000;
    private static final Set<String> ST_INTERNAL_KEYS = new HashSet<>(Arrays.asList(
            "chat_completion_source",
            "reverse_proxy",
            "proxy_password",
            "custom_url",
            "custom_include_headers",
            "custom_include_body",
            "custom_prompt_post_processing",
            "custom_model_id",
            "stream_openai",
            "type",
            "_dl_main_gen"
    ));

    private static String validateUpstreamUrl(URL url) {
        String proto = url.getProtocol();
        if (!"http".equalsIgnoreCase(proto) && !"https".equalsIgnoreCase(proto)) {
            return "Unsupported protocol: " + proto;
        }
        String host = url.getHost();
        if (host == null || host.trim().isEmpty()) {
            return "Empty upstream host";
        }
        int port = url.getPort() > 0 ? url.getPort() : ("https".equalsIgnoreCase(proto) ? 443 : 80);
        try {
            for (InetAddress addr : InetAddress.getAllByName(host)) {
                if (addr.isLinkLocalAddress() || addr.isAnyLocalAddress() || addr.isMulticastAddress()) {
                    return "Blocked restricted upstream address: " + host;
                }
                if (addr.isLoopbackAddress() && (port == LocalAssetServer.PREFERRED_PORT || port == LocalAssetServer.getActivePort())) {
                    return "Blocked loopback self-proxy port: " + port;
                }
            }
        } catch (Exception ignored) {
            // DNS failures will surface on connect()
        }
        return null;
    }

    public void handleChatCompletionsStatus(OutputStream out, byte[] body) throws IOException {
        long t0 = System.currentTimeMillis();
        String logHost = "status";
        HttpURLConnection conn = null;
        boolean headersSent = false;
        try {
            String rawBodyStr = new String(body, StandardCharsets.UTF_8);
            JSONObject json = new JSONObject(rawBodyStr);
            String explicitModelsUrl = json.optString("models_url", "").trim();
            URL url;
            if (!explicitModelsUrl.isEmpty()) {
                url = new URL(explicitModelsUrl);
            } else {
                String baseUrl = json.optString("reverse_proxy", "").trim();
                if (baseUrl.isEmpty()) baseUrl = json.optString("custom_url", "").trim();
                if (baseUrl.isEmpty()) {
                    LocalAssetServer.sendJsonError(out, 400, "Missing reverse_proxy or custom_url");
                    return;
                }
                baseUrl = trimTrailingSlashes(baseUrl);
                if (baseUrl.toLowerCase(Locale.US).endsWith("/chat/completions")) {
                    baseUrl = baseUrl.substring(0, baseUrl.length() - "/chat/completions".length());
                }
                url = new URL(baseUrl + "/models");
            }
            logHost = url.getHost();
            String urlErr = validateUpstreamUrl(url);
            if (urlErr != null) {
                LocalAssetServer.sendJsonError(out, 403, urlErr);
                return;
            }
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(30000);
            conn.setReadTimeout(PROXY_TIMEOUT_MS);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "SillyTavern/1.19.1");
            String apiKey = json.optString("proxy_password", "").trim();
            if (!apiKey.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + apiKey);
            }
            applyCustomHeaders(conn, json.optString("custom_include_headers", ""));

            int status = conn.getResponseCode();
            LocalAssetServer.logNative(status >= 400 ? "warn" : "info", "UpstreamProxy", "GET /models status=" + status + " (" + (System.currentTimeMillis() - t0) + "ms)");
            String respMime = conn.getContentType();
            if (respMime == null || respMime.isEmpty()) respMime = "application/json; charset=utf-8";
            InputStream respIn = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (respIn == null) {
                LocalAssetServer.sendResponse(out, status, LocalAssetServer.httpStatusText(status), respMime, new byte[0], "no-store");
                return;
            }
            try (InputStream is = respIn) {
                headersSent = true;
                LocalAssetServer.sendHeaders(out, status, LocalAssetServer.httpStatusText(status), respMime, -1, "no-store", true);
                LocalAssetServer.copyStreamChunked(is, out, false);
            }
            out.flush();
        } catch (Exception e) {
            LocalAssetServer.logNative("error", "UpstreamProxy", "GET /models " + logHost + " failed (" + (System.currentTimeMillis() - t0) + "ms): " + (e.getMessage() != null ? e.getMessage() : e.toString()));
            if (!headersSent) {
                LocalAssetServer.sendJsonError(out, 502, e.getMessage() != null ? e.getMessage() : e.toString());
            }
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    public void handleChatCompletionsGenerate(OutputStream out, Map<String, String> reqHeaders, byte[] body) throws IOException {
        long t0 = System.currentTimeMillis();
        String logHost = "unknown";
        HttpURLConnection conn = null;
        boolean headersSent = false;
        try {
            String rawBodyStr = new String(body, StandardCharsets.UTF_8);
            JSONObject json = new JSONObject(rawBodyStr);
            boolean isMainGen = (reqHeaders != null && "1".equals(reqHeaders.get("x-douluo-main-gen"))) || json.optBoolean("_dl_main_gen", false);
            String baseUrl = json.optString("reverse_proxy", "").trim();
            if (baseUrl.isEmpty()) baseUrl = json.optString("custom_url", "").trim();
            if (baseUrl.isEmpty()) {
                LocalAssetServer.sendJsonError(out, 400, "Missing reverse_proxy or custom_url");
                return;
            }
            baseUrl = trimTrailingSlashes(baseUrl);
            String endpoint = baseUrl.toLowerCase(Locale.US).endsWith("/chat/completions")
                    ? baseUrl
                    : (baseUrl + "/chat/completions");

            JSONObject upstream = new JSONObject();
            Iterator<String> keys = json.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                if (!ST_INTERNAL_KEYS.contains(k)) {
                    upstream.put(k, json.get(k));
                }
            }
            // 对齐 SillyTavern：仅当 tools 非空时才透传 tool_choice
            JSONArray toolsArr = upstream.optJSONArray("tools");
            if (toolsArr == null || toolsArr.length() == 0) {
                upstream.remove("tool_choice");
            }
            // 透传 custom_include_body（如柏宝书传入的 reasoning_effort）
            String extraBodyStr = json.optString("custom_include_body", "").trim();
            if (!extraBodyStr.isEmpty()) {
                try {
                    JSONObject extraBody = new JSONObject(extraBodyStr);
                    Iterator<String> ek = extraBody.keys();
                    while (ek.hasNext()) {
                        String k = ek.next();
                        upstream.put(k, extraBody.get(k));
                    }
                } catch (Exception ignored) {}
            }

            boolean isStream = upstream.optBoolean("stream", false);
            byte[] payloadBytes = serializePreservingWireUnicode(upstream, rawBodyStr).getBytes(StandardCharsets.UTF_8);

            URL url = new URL(endpoint);
            logHost = url.getHost();
            String urlErr = validateUpstreamUrl(url);
            if (urlErr != null) {
                LocalAssetServer.sendJsonError(out, 403, urlErr);
                return;
            }
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(30000);
            conn.setReadTimeout(PROXY_TIMEOUT_MS);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", isStream ? "text/event-stream, application/json" : "application/json");
            if (isStream) {
                conn.setRequestProperty("Accept-Encoding", "identity");
            }
            conn.setRequestProperty("User-Agent", "SillyTavern/1.19.1");
            String apiKey = json.optString("proxy_password", "").trim();
            if (!apiKey.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + apiKey);
            }
            applyCustomHeaders(conn, json.optString("custom_include_headers", ""));
            String lastEvId = reqHeaders.get("last-event-id");
            if (lastEvId != null && !lastEvId.isEmpty()) {
                conn.setRequestProperty("Last-Event-ID", lastEvId);
            }
            String resumeId = reqHeaders.get("x-resume-id");
            if (resumeId != null && !resumeId.isEmpty()) {
                conn.setRequestProperty("X-Resume-Id", resumeId);
            }

            try (OutputStream cos = conn.getOutputStream()) {
                cos.write(payloadBytes);
                cos.flush();
            }

            int status = conn.getResponseCode();
            long headerMs = System.currentTimeMillis() - t0;
            String modelName = upstream.optString("model", "");
            boolean hasResume = (lastEvId != null && !lastEvId.isEmpty()) || (resumeId != null && !resumeId.isEmpty());
            String respMime = conn.getContentType();
            if (respMime == null || respMime.isEmpty()) {
                respMime = isStream ? "text/event-stream; charset=utf-8" : "application/json; charset=utf-8";
            }
            InputStream respIn = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (respIn == null) {
                LocalAssetServer.logNative(status >= 400 ? "warn" : "info", "AUDIT:Proxy", "POST " + logHost + " model=" + modelName + " stream=" + isStream + " status=" + status + " req=" + (payloadBytes.length / 1024) + "KB resp=0KB ttfb=" + headerMs + "ms total=" + headerMs + "ms" + (hasResume ? " resume=1" : ""));
                LocalAssetServer.sendResponse(out, status, LocalAssetServer.httpStatusText(status), respMime, new byte[0], "no-store");
                return;
            }
            long[] metrics;
            try (InputStream is = respIn) {
                headersSent = true;
                LocalAssetServer.sendHeaders(out, status, LocalAssetServer.httpStatusText(status), respMime, -1, "no-store", true);
                metrics = LocalAssetServer.copyStreamChunkedTimed(is, out, isStream);
            }
            out.flush();
            long totalMs = System.currentTimeMillis() - t0;
            long ttfbMs = metrics[0] > 0L ? Math.max(headerMs, metrics[0] - t0) : headerMs;
            long respKb = metrics[1] / 1024L;
            LocalAssetServer.logNative(status >= 400 ? "warn" : "info", "AUDIT:Proxy", "POST " + logHost + " model=" + modelName + " stream=" + isStream + " status=" + status + " req=" + (payloadBytes.length / 1024) + "KB resp=" + respKb + "KB ttfb=" + ttfbMs + "ms total=" + totalMs + "ms" + (hasResume ? " resume=1" : ""));
            if (isMainGen && status >= 200 && status < 300) {
                KeepAliveService.notifyNativeMainGenDone();
            }
        } catch (Exception e) {
            LocalAssetServer.logNative("error", "UpstreamProxy", "POST " + logHost + " failed (" + (System.currentTimeMillis() - t0) + "ms): " + (e.getMessage() != null ? e.getMessage() : e.toString()));
            if (!headersSent) {
                LocalAssetServer.sendJsonError(out, 502, e.getMessage() != null ? e.getMessage() : e.toString());
            }
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void applyCustomHeaders(HttpURLConnection conn, String rawHeaders) {
        if (rawHeaders == null) return;
        String trimmed = rawHeaders.trim();
        if (trimmed.isEmpty()) return;
        if (trimmed.startsWith("{")) {
            try {
                JSONObject obj = new JSONObject(trimmed);
                Iterator<String> it = obj.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    String v = obj.optString(k, "");
                    if (!k.isEmpty() && !v.isEmpty()) {
                        conn.setRequestProperty(k, v);
                    }
                }
                return;
            } catch (Exception ignored) {}
        }
        String[] lines = trimmed.split("\r?\n");
        for (String line : lines) {
            String t = line.trim();
            if (t.isEmpty() || t.startsWith("#")) continue;
            int colon = t.indexOf(':');
            if (colon <= 0) continue;
            String k = t.substring(0, colon).trim().replaceAll("^[\"']|[\"']$", "");
            String v = t.substring(colon + 1).trim();
            if (v.length() >= 2 && ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("'") && v.endsWith("'")))) {
                v = v.substring(1, v.length() - 1).replace("\\\"", "\"");
            }
            if (!k.isEmpty() && !v.isEmpty()) {
                conn.setRequestProperty(k, v);
            }
        }
    }

    private static boolean containsWireUnicodeEscape(String s) {
        if (s == null || s.length() < 6) return false;
        int idx = s.indexOf("\\u");
        while (idx >= 0 && idx + 5 < s.length()) {
            boolean hex = true;
            for (int i = idx + 2; i < idx + 6; i++) {
                char c = s.charAt(i);
                if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'))) {
                    hex = false;
                    break;
                }
            }
            if (hex) return true;
            idx = s.indexOf("\\u", idx + 2);
        }
        return false;
    }

    private static String serializePreservingWireUnicode(JSONObject upstream, String rawBodyStr) {
        String out = upstream.toString();
        if (!containsWireUnicodeEscape(rawBodyStr)) return out;
        StringBuilder sb = new StringBuilder(out.length() + 128);
        for (int i = 0; i < out.length(); i++) {
            char c = out.charAt(i);
            if (c > 0x7F) {
                sb.append(String.format(Locale.US, "\\u%04x", (int) c));
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    private static String trimTrailingSlashes(String s) {
        int end = s.length();
        while (end > 0 && s.charAt(end - 1) == '/') end--;
        return s.substring(0, end);
    }
}
