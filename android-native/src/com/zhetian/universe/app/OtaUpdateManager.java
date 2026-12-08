package com.zhetian.universe.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * 「斗罗宇宙」自建服务器 OTA 热更新与 APK 版本检测管理器
 * - 默认更新源（正式主通道）：https://ota.00520.cc.cd/
 * - 热更新：校验 SHA-256 + 防 Zip-Slip 解压到 staging 目录后原子切换至 ota_public/
 * - 安全护栏：若覆盖安装了更新的 APK（versionCode 变大），自动失效并清理旧热更目录；支持一键恢复内置版本
 */
public class OtaUpdateManager {
    public static final String DEFAULT_BASE_URL = "https://gaojunlong.github.io/zhetian-universe/ota/";
    private static final String LEGACY_DEFAULT_BASE_URL = "https://ota.00520.cc.cd/";
    private static final String PREFS_NAME = "douluo_ota_prefs";
    private static final String KEY_BASE_URL = "ota_base_url";
    private static final String KEY_LAST_APK_CODE = "last_apk_version_code";
    private static final String KEY_LAST_APK_UPDATED_AT = "last_apk_updated_at";
    private static final String DIR_OTA_PUBLIC = "ota_public";
    private static final String DIR_OTA_STAGING = "ota_staging";
    private static final String DIR_OTA_BACKUP = "ota_backup";
    private static final String FILE_OTA_META = "ota_meta.json";
    private static final int TIMEOUT_MS = 15000;
    private static final int DOWNLOAD_TIMEOUT_MS = 120000;

    public interface ProgressListener {
        void onProgress(String stage, long loadedBytes, long totalBytes, int percent);
    }
    private static final long MAX_BUNDLE_BYTES = 40L * 1024L * 1024L;

    private static volatile boolean metaChecked = false;
    private static volatile boolean otaActive = false;
    private static volatile boolean otaInvalidatedOnBoot = false;

    private final Context context;

    public OtaUpdateManager(Context context) {
        this.context = context.getApplicationContext();
        ensureOtaConsistency(this.context);
    }

    public static String normalizeBaseUrl(String raw) {
        String s = raw == null ? "" : raw.trim();
        if (s.isEmpty()) return "";
        if (!s.startsWith("http://") && !s.startsWith("https://")) {
            s = "https://" + s;
        }
        if (!s.endsWith("/")) s = s + "/";
        return s;
    }

    public String getBaseUrl() {
        SharedPreferences sp = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String saved = sp.getString(KEY_BASE_URL, "");
        if (saved == null || saved.trim().isEmpty() || LEGACY_DEFAULT_BASE_URL.equals(normalizeBaseUrl(saved))) {
            return DEFAULT_BASE_URL;
        }
        return normalizeBaseUrl(saved);
    }

    public String setBaseUrl(String raw) {
        String norm = normalizeBaseUrl(raw);
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_BASE_URL, norm)
                .apply();
        return norm;
    }

    public static int getInstalledApkVersionCode(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return (int) pi.getLongVersionCode();
            }
            return pi.versionCode;
        } catch (Throwable ignored) {
            return 1;
        }
    }

    public static String getInstalledApkVersionName(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return pi.versionName != null ? pi.versionName : "1.0";
        } catch (Throwable ignored) {
            return "1.0";
        }
    }

    private static synchronized void ensureOtaConsistency(Context ctx) {
        if (metaChecked) return;
        metaChecked = true;
        File otaDir = new File(ctx.getFilesDir(), DIR_OTA_PUBLIC);
        File metaFile = new File(ctx.getFilesDir(), FILE_OTA_META);
        if (!otaDir.isDirectory() || !metaFile.isFile()) {
            otaActive = false;
            return;
        }
        try {
            JSONObject meta = new JSONObject(readFileText(metaFile));
            int baseCode = meta.optInt("baseApkVersionCode", 0);
            int curCode = getInstalledApkVersionCode(ctx);
            long installedAt = meta.optLong("installedAt", meta.optLong("appliedAt", 0L));
            long apkUpdatedAt = 0L;
            try {
                apkUpdatedAt = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).lastUpdateTime;
            } catch (Throwable ignored) {}
            File idx = new File(otaDir, "index.html");
            if (curCode > baseCode || (installedAt > 0L && apkUpdatedAt > installedAt + 2000L) || !idx.isFile()) {
                // 用户覆盖安装了新版/重新打包的 APK 或热更目录不完整：自动清理旧热更缓存，切换回 APK 默认内置版本
                deleteRecursively(otaDir);
                deleteRecursively(new File(ctx.getFilesDir(), DIR_OTA_STAGING));
                deleteRecursively(new File(ctx.getFilesDir(), DIR_OTA_BACKUP));
                metaFile.delete();
                otaActive = false;
                otaInvalidatedOnBoot = true;
                LocalAssetServer.logNative("info", "OTA", "检测到新版 APK，已自动清理旧热更并切换为 App 默认版本");
                return;
            }
            otaActive = true;
        } catch (Throwable t) {
            otaActive = false;
        }
    }

    /** 启动时校验 APK 是否发生更新/覆盖安装；若已更新或自动清理了旧 OTA，返回 true 以便清空 WebView 缓存 */
    public static synchronized boolean syncWithInstalledApk(Context ctx) {
        if (ctx == null) return false;
        ensureOtaConsistency(ctx);
        boolean shouldClearCache = otaInvalidatedOnBoot;
        otaInvalidatedOnBoot = false;
        try {
            int curCode = getInstalledApkVersionCode(ctx);
            long curUpdatedAt = 0L;
            try {
                curUpdatedAt = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).lastUpdateTime;
            } catch (Throwable ignored) {}
            SharedPreferences sp = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            int prevCode = sp.getInt(KEY_LAST_APK_CODE, -1);
            long prevUpdatedAt = sp.getLong(KEY_LAST_APK_UPDATED_AT, -1L);
            if (prevCode != curCode || (curUpdatedAt > 0L && prevUpdatedAt != curUpdatedAt)) {
                if (prevCode != -1 || prevUpdatedAt != -1L) {
                    shouldClearCache = true;
                }
                sp.edit()
                        .putInt(KEY_LAST_APK_CODE, curCode)
                        .putLong(KEY_LAST_APK_UPDATED_AT, curUpdatedAt)
                        .apply();
            }
        } catch (Throwable ignored) {}
        return shouldClearCache;
    }

    public static File resolveOtaFile(Context ctx, String assetRel) {
        if (ctx == null || assetRel == null || assetRel.isEmpty()) return null;
        ensureOtaConsistency(ctx);
        if (!otaActive) return null;
        try {
            File root = new File(ctx.getFilesDir(), DIR_OTA_PUBLIC);
            File target = new File(root, assetRel);
            String rootCanon = root.getCanonicalPath();
            String targetCanon = target.getCanonicalPath();
            if (targetCanon.startsWith(rootCanon + File.separator) && target.isFile()) {
                return target;
            }
        } catch (Throwable ignored) {}
        return null;
    }

    public JSONObject getStatusJson() {
        ensureOtaConsistency(context);
        JSONObject out = new JSONObject();
        try {
            String builtinName = getInstalledApkVersionName(context);
            int apkCode = getInstalledApkVersionCode(context);
            out.put("supported", true);
            out.put("baseUrl", getBaseUrl());
            out.put("builtinVersion", builtinName);
            out.put("apkVersionCode", apkCode);
            out.put("usingOta", otaActive);
            if (otaActive) {
                File metaFile = new File(context.getFilesDir(), FILE_OTA_META);
                if (metaFile.isFile()) {
                    JSONObject meta = new JSONObject(readFileText(metaFile));
                    out.put("otaVersion", meta.optString("webVersion", builtinName));
                    out.put("otaBuild", meta.optString("webBuild", ""));
                    out.put("otaInstalledAt", meta.optLong("installedAt", 0L));
                }
            }
        } catch (Throwable ignored) {}
        return out;
    }

    public JSONObject checkUpdate() {
        JSONObject res = new JSONObject();
        try {
            String baseUrl = getBaseUrl();
            if (baseUrl.isEmpty()) {
                JSONObject status = getStatusJson();
                res.put("ok", true);
                res.put("hasWebUpdate", false);
                res.put("hasApkUpdate", false);
                res.put("noManifest", true);
                res.put("currentWebVersion", status.optString("builtinVersion", "1.0.0"));
                res.put("currentApkVersionCode", status.optInt("apkVersionCode", 1));
                return res;
            }
            String manifestUrl = baseUrl + "manifest.json?t=" + System.currentTimeMillis();
            byte[] raw = httpGetBytes(manifestUrl, TIMEOUT_MS, 2 * 1024 * 1024);
            JSONObject manifest = new JSONObject(new String(raw, StandardCharsets.UTF_8));

            String remoteWebVer = manifest.optString("webVersion", "").trim();
            String remoteWebBuild = manifest.optString("webBuild", "").trim();
            String remoteBundle = resolveUrl(baseUrl, manifest.optString("webBundleUrl", "").trim());
            String remoteSha256 = manifest.optString("webBundleSha256", "").trim().toLowerCase(Locale.US);
            long remoteSize = manifest.optLong("webBundleSize", 0L);

            int remoteApkCode = manifest.optInt("apkVersionCode", 0);
            String remoteApkName = manifest.optString("apkVersionName", "").trim();
            String remoteApkUrl = resolveUrl(baseUrl, manifest.optString("apkUrl", "").trim());
            String notes = manifest.optString("notes", "").trim();

            JSONObject status = getStatusJson();
            int curApkCode = status.optInt("apkVersionCode", 1);
            String curWebVer = status.optBoolean("usingOta", false)
                    ? status.optString("otaVersion", status.optString("builtinVersion", "1.0"))
                    : status.optString("builtinVersion", "1.0");
            String curWebBuild = status.optBoolean("usingOta", false)
                    ? status.optString("otaBuild", "")
                    : "";

            int minApkCode = manifest.optInt("minApkVersionCode", 0);
            int maxApkCode = manifest.optInt("maxApkVersionCode", 0);
            boolean apkCompatible = (minApkCode <= 0 || curApkCode >= minApkCode)
                    && (maxApkCode <= 0 || curApkCode <= maxApkCode)
                    && (remoteApkCode <= 0 || curApkCode <= remoteApkCode);
            int verCmp = compareVersion(remoteWebVer, curWebVer);

            boolean hasApkUpdate = remoteApkCode > curApkCode && !remoteApkUrl.isEmpty();
            boolean hasWebUpdate = !hasApkUpdate && apkCompatible && !remoteBundle.isEmpty() && !remoteWebVer.isEmpty() && (
                    verCmp > 0
                            || (verCmp == 0 && !remoteWebBuild.isEmpty() && !remoteWebBuild.equals(curWebBuild))
            );

            res.put("ok", true);
            res.put("hasWebUpdate", hasWebUpdate);
            res.put("hasApkUpdate", hasApkUpdate);
            res.put("currentWebVersion", curWebVer);
            res.put("currentApkVersionCode", curApkCode);
            res.put("webVersion", remoteWebVer);
            res.put("webBuild", remoteWebBuild);
            res.put("webBundleUrl", remoteBundle);
            res.put("webBundleSha256", remoteSha256);
            res.put("webBundleSize", remoteSize);
            res.put("apkVersionCode", remoteApkCode);
            res.put("apkVersionName", remoteApkName);
            res.put("apkUrl", remoteApkUrl);
            res.put("notes", notes);
            LocalAssetServer.logNative("info", "OTA",
                    "检查更新成功 web=" + remoteWebVer + " (cur=" + curWebVer + "), apk=" + remoteApkCode + " (cur=" + curApkCode + ")");
        } catch (Throwable t) {
            String msg = t.getMessage() != null ? t.getMessage() : String.valueOf(t);
            if ("HTTP 404".equals(msg.trim())) {
                try {
                    JSONObject status = getStatusJson();
                    int curApkCode = status.optInt("apkVersionCode", 1);
                    String curWebVer = status.optBoolean("usingOta", false)
                            ? status.optString("otaVersion", status.optString("builtinVersion", "1.0"))
                            : status.optString("builtinVersion", "1.0");
                    res.put("ok", true);
                    res.put("hasWebUpdate", false);
                    res.put("hasApkUpdate", false);
                    res.put("noManifest", true);
                    res.put("currentWebVersion", curWebVer);
                    res.put("currentApkVersionCode", curApkCode);
                } catch (Throwable ignored) {}
                LocalAssetServer.logNative("info", "OTA", "更新目录暂无 manifest.json (404)，视为暂无可用更新");
                return res;
            }
            try {
                res.put("ok", false);
                res.put("error", msg);
            } catch (Throwable ignored) {}
            LocalAssetServer.logNative("warn", "OTA", "检查更新失败: " + msg);
        }
        return res;
    }

    public JSONObject downloadAndApplyWebUpdate(String bundleUrl, String expectedSha256, String webVersion, String webBuild, ProgressListener listener) {
        JSONObject res = new JSONObject();
        File tmpZip = new File(context.getCacheDir(), "douluo_ota_bundle.zip");
        File stagingDir = new File(context.getFilesDir(), DIR_OTA_STAGING);
        File publicDir = new File(context.getFilesDir(), DIR_OTA_PUBLIC);
        File backupDir = new File(context.getFilesDir(), DIR_OTA_BACKUP);
        try {
            if (bundleUrl == null || bundleUrl.trim().isEmpty()) {
                throw new IOException("热更新包地址为空");
            }
            if (tmpZip.exists()) tmpZip.delete();
            deleteRecursively(stagingDir);
            deleteRecursively(backupDir);

            if (listener != null) listener.onProgress("download", 0, 0, 0);
            String actualSha256 = downloadFileWithSha256(bundleUrl.trim(), tmpZip, DOWNLOAD_TIMEOUT_MS, MAX_BUNDLE_BYTES, listener);
            String exp = expectedSha256 != null ? expectedSha256.trim().toLowerCase(Locale.US) : "";
            if (!exp.isEmpty() && !exp.equals(actualSha256)) {
                throw new IOException("更新包 SHA-256 校验失败，已中止覆盖");
            }

            if (!stagingDir.mkdirs()) {
                throw new IOException("无法创建热更新暂存目录");
            }
            if (listener != null) listener.onProgress("extract", tmpZip.length(), tmpZip.length(), 100);
            extractZipSafely(tmpZip, stagingDir);

            File checkIdx = new File(stagingDir, "index.html");
            if (!checkIdx.isFile()) {
                throw new IOException("更新包缺少 index.html，已中止应用");
            }

            synchronized (OtaUpdateManager.class) {
                if (publicDir.exists() && !publicDir.renameTo(backupDir)) {
                    deleteRecursively(publicDir);
                }
                if (!stagingDir.renameTo(publicDir)) {
                    if (backupDir.exists()) backupDir.renameTo(publicDir);
                    throw new IOException("热更新目录切换失败");
                }
                JSONObject meta = new JSONObject();
                meta.put("webVersion", webVersion != null ? webVersion : "");
                meta.put("webBuild", webBuild != null ? webBuild : "");
                meta.put("sha256", actualSha256);
                meta.put("baseApkVersionCode", getInstalledApkVersionCode(context));
                long nowMs = System.currentTimeMillis();
                meta.put("installedAt", nowMs);
                meta.put("appliedAt", nowMs);
                writeFileText(new File(context.getFilesDir(), FILE_OTA_META), meta.toString());
                otaActive = true;
                metaChecked = true;
            }
            deleteRecursively(backupDir);
            if (tmpZip.exists()) tmpZip.delete();

            res.put("ok", true);
            res.put("webVersion", webVersion != null ? webVersion : "");
            res.put("sha256", actualSha256);
            LocalAssetServer.logNative("info", "OTA", "热更新已生效: " + webVersion);
        } catch (Throwable t) {
            deleteRecursively(stagingDir);
            if (tmpZip.exists()) tmpZip.delete();
            try {
                res.put("ok", false);
                res.put("error", t.getMessage() != null ? t.getMessage() : String.valueOf(t));
            } catch (Throwable ignored) {}
            LocalAssetServer.logNative("error", "OTA", "热更新失败: " + t.getMessage());
        }
        return res;
    }

    public boolean resetToBuiltin() {
        synchronized (OtaUpdateManager.class) {
            deleteRecursively(new File(context.getFilesDir(), DIR_OTA_PUBLIC));
            deleteRecursively(new File(context.getFilesDir(), DIR_OTA_STAGING));
            deleteRecursively(new File(context.getFilesDir(), DIR_OTA_BACKUP));
            File metaFile = new File(context.getFilesDir(), FILE_OTA_META);
            if (metaFile.exists()) metaFile.delete();
            otaActive = false;
            metaChecked = true;
        }
        LocalAssetServer.logNative("info", "OTA", "已恢复 APK 内置前端资源");
        return true;
    }

    private static String resolveUrl(String baseUrl, String target) {
        if (target == null || target.isEmpty()) return "";
        if (target.startsWith("http://") || target.startsWith("https://")) return target;
        String clean = target.startsWith("/") ? target.substring(1) : target;
        return normalizeBaseUrl(baseUrl) + clean;
    }

    private static byte[] httpGetBytes(String urlStr, int timeoutMs, int maxBytes) throws IOException {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("Accept", "application/json,*/*;q=0.1");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("HTTP " + code);
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream(8192);
            try (InputStream is = new BufferedInputStream(conn.getInputStream())) {
                byte[] buf = new byte[8192];
                int n;
                int total = 0;
                while ((n = is.read(buf)) > 0) {
                    total += n;
                    if (total > maxBytes) throw new IOException("响应体过大");
                    baos.write(buf, 0, n);
                }
            }
            return baos.toByteArray();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String downloadFileWithSha256(String urlStr, File dest, int timeoutMs, long maxBytes, ProgressListener listener) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("Cache-Control", "no-cache");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("下载更新包失败 (HTTP " + code + ")");
            }
            long contentLen = conn.getContentLengthLong();
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            long total = 0;
            long lastEmitMs = 0L;
            try (InputStream is = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream fos = new FileOutputStream(dest)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) > 0) {
                    total += n;
                    if (total > maxBytes) throw new IOException("更新包超出大小上限");
                    md.update(buf, 0, n);
                    fos.write(buf, 0, n);
                    if (listener != null) {
                        long now = System.currentTimeMillis();
                        if (now - lastEmitMs >= 300L || (contentLen > 0 && total >= contentLen)) {
                            lastEmitMs = now;
                            int pct = contentLen > 0 ? (int) Math.min(100, (total * 100L) / contentLen) : -1;
                            listener.onProgress("download", total, contentLen, pct);
                        }
                    }
                }
                fos.flush();
            }
            byte[] digest = md.digest();
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.US, "%02x", b & 0xff));
            }
            return sb.toString();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void extractZipSafely(File zipFile, File destDir) throws IOException {
        String destCanon = destDir.getCanonicalPath();
        byte[] buf = new byte[16384];
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                String name = entry.getName().replace('\\', '/');
                while (name.startsWith("/")) name = name.substring(1);
                if (name.startsWith("public/")) name = name.substring("public/".length());
                if (name.isEmpty() || name.contains("..")) {
                    zis.closeEntry();
                    continue;
                }
                File outFile = new File(destDir, name);
                String outCanon = outFile.getCanonicalPath();
                if (!outCanon.startsWith(destCanon + File.separator)) {
                    throw new IOException("检测到非法压缩包路径: " + name);
                }
                if (entry.isDirectory()) {
                    outFile.mkdirs();
                } else {
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        int n;
                        while ((n = zis.read(buf)) > 0) {
                            fos.write(buf, 0, n);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private static void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) {
                for (File k : kids) deleteRecursively(k);
            }
        }
        f.delete();
    }

    private static String readFileText(File f) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (FileInputStream fis = new FileInputStream(f)) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) > 0) baos.write(buf, 0, n);
        }
        return new String(baos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void writeFileText(File f, String content) throws IOException {
        try (FileOutputStream fos = new FileOutputStream(f)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
            fos.flush();
        }
    }

    private static int compareVersion(String a, String b) {
        String[] pa = (a == null ? "" : a.trim()).split("[^0-9]+");
        String[] pb = (b == null ? "" : b.trim()).split("[^0-9]+");
        int n = Math.max(pa.length, pb.length);
        for (int i = 0; i < n; i++) {
            int va = (i < pa.length && !pa[i].isEmpty()) ? safeParseInt(pa[i]) : 0;
            int vb = (i < pb.length && !pb[i].isEmpty()) ? safeParseInt(pb[i]) : 0;
            if (va != vb) return Integer.compare(va, vb);
        }
        return 0;
    }

    private static int safeParseInt(String s) {
        try { return Integer.parseInt(s); } catch (Throwable ignored) { return 0; }
    }
}
