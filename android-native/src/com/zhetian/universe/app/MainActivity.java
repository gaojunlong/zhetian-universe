package com.zhetian.universe.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.Window;
import android.view.WindowManager;
import android.os.Message;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import java.io.OutputStream;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQ = 1001;
    private static final int FILE_EXPORT_REQ = 1002;

    private LocalAssetServer assetServer;
    private OtaUpdateManager otaManager;
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private byte[] pendingExportBytes = null;
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    public static volatile boolean isForeground = false;
    public static volatile boolean hasWindowFocus = false;
    private volatile boolean isGenerating = false;
    private static final String KEEPALIVE_PREFS = "douluo_keepalive_prefs";
    private static final String KEY_KEEPALIVE_ENABLED = "keepalive_enabled";
    private static final String KEY_FLOATING_ENABLED = "floating_enabled";
    private static final String KEY_POWER_SAVE_MODE = "power_save_mode";
    private static final int NOTIF_PERM_REQ = 1003;
    private long lastBackPressMs = 0L;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyWindowRefreshRatePolicy(isPowerSaveMode());

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#111319"));
        webView = new WebView(this) {
            @Override
            protected void onWindowVisibilityChanged(int visibility) {
                // AI 生成期间启用前台保活时，向 Chromium 屏蔽 View.GONE 避免后台冻结 JS 线程与落盘
                if (visibility != View.VISIBLE && isGenerating && isKeepAliveEnabled()) {
                    super.onWindowVisibilityChanged(View.VISIBLE);
                    return;
                }
                super.onWindowVisibilityChanged(visibility);
            }
        };
        webView.setBackgroundColor(Color.parseColor("#111319"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setHorizontalScrollBarEnabled(false);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setJavaScriptCanOpenWindowsAutomatically(true);
        // 必须开启多窗口支持，才能通过 onCreateWindow 拦截创意工坊 iframe 内的 Discord 登录弹窗并唤起系统浏览器
        ws.setSupportMultipleWindows(true);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        // 固定 100% 文本缩放，防止系统大字体设置把创意工坊等外部页面撑出屏幕右侧
        ws.setTextZoom(100);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);

        // 允许创意工坊等外部 iframe 保存登录态 Cookie
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(webView, true);
        webView.addJavascriptInterface(new AndroidBridge(), "DouluoAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri != null ? uri.getHost() : "";
                if ("127.0.0.1".equals(host) || "localhost".equals(host)) {
                    return false;
                }
                if (uri != null && ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))) {
                    openInExternalBrowser(uri);
                    return true;
                }
                return false;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                if (uri != null
                        && ("douluo.730107129.xyz".equalsIgnoreCase(uri.getHost()) || "dlcygf.gcecilia.cn".equalsIgnoreCase(uri.getHost()))
                        && "/css/app.css".equals(uri.getPath())) {
                    WebResourceResponse patched = fetchWorkshopCssWithMobilePatch(uri.toString());
                    if (patched != null) return patched;
                }
                return super.shouldInterceptRequest(view, request);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                // 拦截 window.open / target="_blank"（如创意工坊 Discord OAuth 登录），直接唤起系统浏览器
                WebView transportView = new WebView(MainActivity.this);
                AtomicBoolean destroyed = new AtomicBoolean(false);
                Runnable safeDestroy = () -> {
                    if (destroyed.compareAndSet(false, true)) {
                        try {
                            transportView.stopLoading();
                            transportView.destroy();
                        } catch (Throwable ignored) {}
                    }
                };
                // 兜底超时销毁，防止未触发导航回调时泄漏 WebView 实例
                transportView.postDelayed(safeDestroy, 15000);
                transportView.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                        Uri uri = request != null ? request.getUrl() : null;
                        if (uri != null) {
                            openInExternalBrowser(uri);
                        }
                        safeDestroy.run();
                        return true;
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, String url) {
                        if (url != null && !url.isEmpty()) {
                            openInExternalBrowser(Uri.parse(url));
                        }
                        safeDestroy.run();
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(transportView);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择预设 / 世界书 / 工坊文件"), FILE_CHOOSER_REQ);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "无法打开文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setPositiveButton("确定", (d, w) -> result.confirm())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setPositiveButton("确定", (d, w) -> result.confirm())
                        .setNegativeButton("取消", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result) {
                EditText input = new EditText(MainActivity.this);
                input.setText(defaultValue != null ? defaultValue : "");
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setView(input)
                        .setPositiveButton("确定", (d, w) -> result.confirm(input.getText().toString()))
                        .setNegativeButton("取消", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }
        });

        otaManager = new OtaUpdateManager(this);
        if (OtaUpdateManager.syncWithInstalledApk(this)) {
            try { webView.clearCache(true); } catch (Throwable ignored) {}
        }
        assetServer = LocalAssetServer.getSharedInstance(this);
        try {
            int port = assetServer.start();
            if (port != LocalAssetServer.PREFERRED_PORT) {
                new AlertDialog.Builder(this)
                        .setTitle("检测到临时端口 (" + port + ")")
                        .setMessage("主存档端口 " + LocalAssetServer.PREFERRED_PORT + " 暂时被占用。你的原存档与设置完整保留在主端口，请勿卸载重装，彻底划掉后台重新打开即可恢复。")
                        .setPositiveButton("我知道了", null)
                        .show();
            }
            webView.loadUrl("http://127.0.0.1:" + port + "/index.html");
        } catch (IOException e) {
            Toast.makeText(this, "本地服务启动失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void openInExternalBrowser(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "无法唤起外部浏览器：" + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    private boolean isKeepAliveEnabled() {
        return getSharedPreferences(KEEPALIVE_PREFS, MODE_PRIVATE).getBoolean(KEY_KEEPALIVE_ENABLED, true);
    }

    private boolean isFloatingEnabled() {
        return getSharedPreferences(KEEPALIVE_PREFS, MODE_PRIVATE).getBoolean(KEY_FLOATING_ENABLED, true);
    }

    private boolean isPowerSaveMode() {
        return getSharedPreferences(KEEPALIVE_PREFS, MODE_PRIVATE).getBoolean(KEY_POWER_SAVE_MODE, false);
    }

    private boolean hasOverlayPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try { return Settings.canDrawOverlays(this); } catch (Throwable ignored) { return false; }
    }

    private boolean hasNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) return true;
        try {
            return checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable ignored) {
            return true;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        isForeground = true;
        KeepAliveService.notifyAppForeground(this);
        if (webView != null) {
            webView.onResume();
            try {
                webView.evaluateJavascript("window.__dlOnNativeResume && window.__dlOnNativeResume();", null);
            } catch (Throwable ignored) {}
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        hasWindowFocus = hasFocus;
        if (!hasFocus) {
            KeepAliveService.notifyAppBackground();
        }
    }

    @Override
    protected void onPause() {
        isForeground = false;
        hasWindowFocus = false;
        KeepAliveService.notifyAppBackground();
        if (webView != null) {
            try {
                webView.evaluateJavascript("window.__dlFlushStorage && window.__dlFlushStorage();", null);
            } catch (Throwable ignored) {}
            // AI 生成期间启用前台保活时不暂停 WebView，防止切后台/锁屏冻结流式输出与 MVU 更新
            if (!(isGenerating && isKeepAliveEnabled())) {
                webView.onPause();
            }
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        isForeground = false;
        hasWindowFocus = false;
        KeepAliveService.notifyAppBackground();
        super.onStop();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQ) {
            if (filePathCallback == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        } else if (requestCode == FILE_EXPORT_REQ) {
            byte[] payload = pendingExportBytes;
            pendingExportBytes = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && payload != null) {
                final Uri targetUri = data.getData();
                ioExecutor.execute(() -> {
                    try (OutputStream os = getContentResolver().openOutputStream(targetUri)) {
                        if (os != null) {
                            os.write(payload);
                            os.flush();
                            runOnUiThread(() -> Toast.makeText(MainActivity.this, "文件已保存", Toast.LENGTH_SHORT).show());
                        }
                    } catch (Exception e) {
                        final String msg = e.getMessage();
                        runOnUiThread(() -> Toast.makeText(MainActivity.this, "保存失败：" + msg, Toast.LENGTH_LONG).show());
                    }
                });
            }
        }
    }

    private class AndroidBridge {
        @JavascriptInterface
        public void saveFile(String filename, String mimeType, String base64Data) {
            final String safeName = (filename != null && !filename.trim().isEmpty()) ? filename.trim() : ("douluo-export-" + System.currentTimeMillis() + ".json");
            final String safeMime = (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType.trim() : "application/octet-stream";
            final String rawB64 = base64Data != null ? base64Data : "";
            ioExecutor.execute(() -> {
                try {
                    final byte[] decoded = Base64.decode(rawB64, Base64.DEFAULT);
                    runOnUiThread(() -> {
                        try {
                            pendingExportBytes = decoded;
                            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                            intent.addCategory(Intent.CATEGORY_OPENABLE);
                            intent.setType(safeMime);
                            intent.putExtra(Intent.EXTRA_TITLE, safeName);
                            startActivityForResult(intent, FILE_EXPORT_REQ);
                        } catch (Exception e) {
                            pendingExportBytes = null;
                            Toast.makeText(MainActivity.this, "无法调起保存窗口：" + e.getMessage(), Toast.LENGTH_SHORT).show();
                        }
                    });
                } catch (Exception e) {
                    final String msg = e.getMessage();
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, "导出数据解码失败：" + msg, Toast.LENGTH_SHORT).show());
                }
            });
        }

        @JavascriptInterface
        public void setGenerationState(String state) {
            final String s = (state == null) ? KeepAliveService.STATE_IDLE : state.trim().toLowerCase();
            isGenerating = KeepAliveService.STATE_GENERATING.equals(s);
            if (!isKeepAliveEnabled() && !KeepAliveService.STATE_IDLE.equals(s)) {
                KeepAliveService.dispatchState(MainActivity.this, KeepAliveService.STATE_IDLE, false);
                return;
            }
            KeepAliveService.dispatchState(MainActivity.this, s, isFloatingEnabled());
        }

        @JavascriptInterface
        public String getKeepAliveStatus() {
            return "{"
                    + "\"supported\":true,"
                    + "\"keepAliveEnabled\":" + isKeepAliveEnabled() + ","
                    + "\"floatingEnabled\":" + isFloatingEnabled() + ","
                    + "\"powerSaveMode\":" + isPowerSaveMode() + ","
                    + "\"hasOverlayPermission\":" + hasOverlayPermission() + ","
                    + "\"hasNotificationPermission\":" + hasNotificationPermission()
                    + "}";
        }

        @JavascriptInterface
        public void setKeepAliveOptions(boolean keepAliveEnabled, boolean floatingEnabled) {
            getSharedPreferences(KEEPALIVE_PREFS, MODE_PRIVATE).edit()
                    .putBoolean(KEY_KEEPALIVE_ENABLED, keepAliveEnabled)
                    .putBoolean(KEY_FLOATING_ENABLED, floatingEnabled)
                    .apply();
            if (!keepAliveEnabled) {
                KeepAliveService.dispatchState(MainActivity.this, KeepAliveService.STATE_IDLE, false);
            } else if (isGenerating) {
                KeepAliveService.dispatchState(MainActivity.this, KeepAliveService.STATE_GENERATING, floatingEnabled);
            }
        }

        @JavascriptInterface
        public void setPowerSaveMode(boolean enabled) {
            getSharedPreferences(KEEPALIVE_PREFS, MODE_PRIVATE).edit()
                    .putBoolean(KEY_POWER_SAVE_MODE, enabled)
                    .apply();
            runOnUiThread(() -> applyWindowRefreshRatePolicy(enabled));
            KeepAliveService.setPowerSaveMode(MainActivity.this, enabled);
        }

        @JavascriptInterface
        public void requestOverlayPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(MainActivity.this)) {
                    try {
                        Intent intent = new Intent(
                                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                Uri.parse("package:" + getPackageName())
                        );
                        startActivity(intent);
                    } catch (Throwable e) {
                        Toast.makeText(MainActivity.this, "请到系统设置中开启悬浮窗权限", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && !hasNotificationPermission()) {
                    try {
                        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, NOTIF_PERM_REQ);
                    } catch (Throwable e) {
                        Toast.makeText(MainActivity.this, "请到系统设置中开启通知权限", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public String getOtaStatus() {
            try {
                return otaManager != null ? otaManager.getStatusJson().toString() : "{\"supported\":false}";
            } catch (Throwable ignored) {
                return "{\"supported\":false}";
            }
        }

        @JavascriptInterface
        public String setOtaBaseUrl(String url) {
            if (otaManager == null) return OtaUpdateManager.DEFAULT_BASE_URL;
            return otaManager.setBaseUrl(url);
        }

        @JavascriptInterface
        public void checkOtaUpdate() {
            if (otaManager == null) return;
            ioExecutor.execute(() -> {
                org.json.JSONObject res = otaManager.checkUpdate();
                try { res.put("event", "check"); } catch (Throwable ignored) {}
                emitOtaEventToWeb(res.toString());
            });
        }

        @JavascriptInterface
        public void applyWebOtaUpdate(String bundleUrl, String sha256, String webVersion, String webBuild) {
            if (otaManager == null) return;
            ioExecutor.execute(() -> {
                org.json.JSONObject res = otaManager.downloadAndApplyWebUpdate(
                        bundleUrl, sha256, webVersion, webBuild,
                        (stage, loaded, total, percent) -> {
                            try {
                                org.json.JSONObject prog = new org.json.JSONObject();
                                prog.put("event", "progress");
                                prog.put("stage", stage);
                                prog.put("loadedBytes", loaded);
                                prog.put("totalBytes", total);
                                prog.put("percent", percent);
                                emitOtaEventToWeb(prog.toString());
                            } catch (Throwable ignored) {}
                        }
                );
                try { res.put("event", "apply"); } catch (Throwable ignored) {}
                emitOtaEventToWeb(res.toString());
                if (res.optBoolean("ok", false)) {
                    runOnUiThread(() -> {
                        if (webView != null) {
                            try { webView.clearCache(true); } catch (Throwable ignored) {}
                            webView.postDelayed(() -> {
                                if (webView != null) webView.reload();
                            }, 500);
                        }
                    });
                }
            });
        }

        @JavascriptInterface
        public void resetOtaToBuiltin() {
            if (otaManager == null) return;
            ioExecutor.execute(() -> {
                otaManager.resetToBuiltin();
                runOnUiThread(() -> {
                    Toast.makeText(MainActivity.this, "已恢复内置版本，正在重新加载…", Toast.LENGTH_SHORT).show();
                    if (webView != null) {
                        try { webView.clearCache(true); } catch (Throwable ignored) {}
                        webView.reload();
                    }
                });
            });
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            if (url == null || url.trim().isEmpty()) return;
            final String u = url.trim();
            if (!u.startsWith("http://") && !u.startsWith("https://")) return;
            runOnUiThread(() -> openInExternalBrowser(Uri.parse(u)));
        }
    }

    private void emitOtaEventToWeb(String jsonPayload) {
        final String safeStr = org.json.JSONObject.quote(jsonPayload != null ? jsonPayload : "{}");
        final String js = "window.__dlOnOtaEvent && window.__dlOnOtaEvent(JSON.parse(" + safeStr + "));";
        runOnUiThread(() -> {
            if (webView != null) {
                try { webView.evaluateJavascript(js, null); } catch (Throwable ignored) {}
            }
        });
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript("(window.__dlHandleBack && window.__dlHandleBack()) ? '1' : '0'", val -> {
                if ("\"1\"".equals(val) || "1".equals(val)) {
                    return;
                }
                long now = System.currentTimeMillis();
                if (now - lastBackPressMs < 2000) {
                    MainActivity.super.onBackPressed();
                } else {
                    lastBackPressMs = now;
                    Toast.makeText(MainActivity.this, "再按一次返回键退出遮天宇宙", Toast.LENGTH_SHORT).show();
                }
            });
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        isForeground = false;
        hasWindowFocus = false;
        isGenerating = false;
        KeepAliveService.dispatchState(this, KeepAliveService.STATE_IDLE, false);
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        ioExecutor.shutdownNow();
        if (assetServer != null && isFinishing()) {
            assetServer.stop();
        }
        if (webView != null) {
            ViewParent parent = webView.getParent();
            if (parent instanceof ViewGroup) {
                ((ViewGroup) parent).removeView(webView);
            }
            webView.stopLoading();
            webView.loadUrl("about:blank");
            webView.removeAllViews();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private static final String WORKSHOP_MOBILE_CSS =
            "\n/* === Douluo Android App: Mobile Responsive Override v2 === */\n" +
            "html, body, main#view, .w-body, .page { max-width: 100vw !important; overflow-x: hidden !important; box-sizing: border-box !important; }\n" +
            "@media (max-width: 680px) {\n" +
            "  .w-body, .page { width: 100% !important; padding: 10px 12px 48px !important; }\n" +
            "  .w-top { padding: 6px 10px !important; gap: 6px !important; max-width: 100vw !important; overflow: visible !important; flex-wrap: wrap !important; }\n" +
            "  .w-brand { gap: 7px !important; font-size: 15px !important; min-width: 0 !important; flex-shrink: 1 !important; }\n" +
            "  .w-topnav { gap: 6px !important; margin-left: auto !important; flex-shrink: 0 !important; }\n" +
            "  .w-topnav .w-btn, .w-topnav .btn { min-height: 32px !important; height: 32px !important; min-width: 32px !important; padding: 0 8px !important; }\n" +
            "  .w-user { display: inline-flex !important; align-items: center !important; height: 32px !important; flex-shrink: 0 !important; }\n" +
            "  .w-user .ava { display: block !important; width: 28px !important; height: 28px !important; flex-shrink: 0 !important; }\n" +
            "  .w-hero { flex-direction: column !important; align-items: stretch !important; padding: 12px 0 14px !important; gap: 10px !important; }\n" +
            "  .w-hero small { font-size: 10.5px !important; letter-spacing: 0.24em !important; }\n" +
            "  .w-hero h1 { font-size: 24px !important; margin: 2px 0 6px !important; letter-spacing: 0.06em !important; }\n" +
            "  .w-hero p { font-size: 13px !important; line-height: 1.65 !important; max-width: 100% !important; }\n" +
            "  .w-hero .btns { display: grid !important; grid-template-columns: 1fr 1fr !important; gap: 8px !important; margin-top: 8px !important; width: 100% !important; }\n" +
            "  .w-hero .btns > * { width: 100% !important; min-width: 0 !important; border-radius: 8px !important; height: 34px !important; min-height: 34px !important; padding: 0 8px !important; font-size: 12.5px !important; letter-spacing: 0.04em !important; white-space: nowrap !important; }\n" +
            "  .w-hero .btns > *:nth-child(1) { order: 1; }\n" +
            "  .w-hero .btns > *:nth-child(3) { order: 2; }\n" +
            "  .w-hero .btns > *:nth-child(2) { order: 3; grid-column: 1 / -1 !important; }\n" +
            "  .w-nums { display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)) !important; width: 100% !important; max-width: 100% !important; border-radius: 8px !important; overflow: hidden !important; }\n" +
            "  .w-nums > div { min-width: 0 !important; padding: 8px 4px !important; }\n" +
            "  .w-nums b { font-size: 18px !important; }\n" +
            "  .w-nums span { font-size: 11px !important; letter-spacing: 0.02em !important; }\n" +
            "  .w-home { display: flex !important; flex-direction: column !important; gap: 10px !important; width: 100% !important; }\n" +
            "  .w-home > *, .w-side, .w-aside, .w-main { width: 100% !important; max-width: 100% !important; min-width: 0 !important; box-sizing: border-box !important; }\n" +
            "  .w-zones { display: flex !important; flex-direction: row !important; flex-wrap: nowrap !important; align-items: center !important; gap: 8px !important; width: 100% !important; max-width: 100% !important; min-width: 0 !important; overflow-x: auto !important; overflow-y: hidden !important; -webkit-overflow-scrolling: touch !important; touch-action: pan-x pan-y !important; scrollbar-width: none !important; margin: 0 !important; padding: 6px 2px 10px !important; border-bottom: 1px solid var(--rule2) !important; box-sizing: border-box !important; }\n" +
            "  .w-zones::-webkit-scrollbar { display: none !important; }\n" +
            "  .w-zones li { flex: 0 0 auto !important; width: auto !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: none !important; }\n" +
            "  .w-zones a, .w-zones .sub a { display: inline-flex !important; align-items: center !important; gap: 5px !important; width: auto !important; height: 30px !important; padding: 0 11px !important; border: 1px solid var(--rule2) !important; border-radius: 999px !important; background: var(--paper2) !important; font-size: 13px !important; line-height: 1 !important; letter-spacing: 0.04em !important; white-space: nowrap !important; }\n" +
            "  .w-zones a::before { content: none !important; }\n" +
            "  .w-zones a em, .w-zones .sub a em { flex: none !important; border: 0 !important; padding: 0 !important; font-size: 11.5px !important; }\n" +
            "  .w-zones a.on, .w-zones .sub a.on { border-color: var(--navy) !important; background: var(--navy) !important; color: var(--paper2) !important; }\n" +
            "  .w-zones a.on em, .w-zones .sub a.on em { color: rgba(246, 241, 226, 0.85) !important; }\n" +
            "  .w-opts { display: flex !important; flex-wrap: wrap !important; gap: 6px 12px !important; padding: 8px 0 4px !important; font-size: 12.5px !important; }\n" +
            "  .w-bar { display: flex !important; flex-wrap: wrap !important; align-items: center !important; justify-content: space-between !important; padding: 8px 0 10px !important; gap: 6px 10px !important; font-size: 13px !important; }\n" +
            "  .w-list { display: flex !important; flex-direction: column !important; gap: 10px !important; }\n" +
            "  .w-card { grid-template-columns: 74px minmax(0, 1fr) !important; gap: 10px !important; padding: 12px !important; width: 100% !important; max-width: 100% !important; background: var(--paper2) !important; border: 1px solid var(--rule2) !important; border-radius: 10px !important; }\n" +
            "  .w-card > *:first-child { width: 74px !important; height: 74px !important; border-radius: 6px !important; overflow: hidden !important; }\n" +
            "  .w-info { display: flex !important; flex-direction: column !important; gap: 5px !important; min-width: 0 !important; width: 100% !important; }\n" +
            "  .w-info h3, .w-info p, .w-marks, .w-meta { min-width: 0 !important; max-width: 100% !important; }\n" +
            "  .w-info h3 { font-size: 14.5px !important; line-height: 1.35 !important; white-space: normal !important; word-break: break-word !important; }\n" +
            "  .w-info p { font-size: 12.5px !important; line-height: 1.45 !important; white-space: normal !important; word-break: break-word !important; }\n" +
            "  .w-meta { display: flex !important; flex-wrap: wrap !important; align-items: center !important; gap: 6px 12px !important; padding: 4px 0 0 !important; border: 0 !important; }\n" +
            "  .w-whead { grid-template-columns: 1fr !important; gap: 12px !important; padding: 10px 0 16px !important; }\n" +
            "  .w-wgrid { grid-template-columns: 1fr !important; gap: 16px !important; }\n" +
            "  .w-guide-banner > div:first-child { flex: 1 1 100% !important; }\n" +
            "  .w-foot { padding: 14px 12px !important; font-size: 12px !important; }\n" +
            "}\n";

    private WebResourceResponse fetchWorkshopCssWithMobilePatch(String urlStr) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("Accept", "text/css,*/*;q=0.1");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return null;
            ByteArrayOutputStream baos = new ByteArrayOutputStream(65536);
            try (InputStream is = conn.getInputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) > 0) baos.write(buf, 0, n);
            }
            baos.write(WORKSHOP_MOBILE_CSS.getBytes(StandardCharsets.UTF_8));
            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse(
                    "text/css",
                    "UTF-8",
                    200,
                    "OK",
                    headers,
                    new ByteArrayInputStream(baos.toByteArray())
            );
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }


    /**
     * 主动向系统申请当前分辨率下最高刷新率的 Display.Mode（90Hz / 120Hz / 144Hz），
     * 避免自签包名在部分国产 ROM 上被默认锁定为 60Hz。
     */
    private void applyWindowRefreshRatePolicy(boolean powerSave) {
        if (!powerSave) {
            requestHighestRefreshRate();
            return;
        }
        try {
            Window window = getWindow();
            if (window == null) return;
            WindowManager.LayoutParams lp = window.getAttributes();
            if (lp != null) {
                // 省电降温模式解除 120Hz/144Hz 锁帧，优先上限 60Hz 并允许 LTPO 面板自由回落低刷
                lp.preferredDisplayModeId = 0;
                lp.preferredRefreshRate = 60.0f;
                window.setAttributes(lp);
            }
        } catch (Throwable ignored) {}
    }

    private void requestHighestRefreshRate() {
        try {
            Window window = getWindow();
            if (window == null) return;
            Display display = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
                    ? getDisplay()
                    : getWindowManager().getDefaultDisplay();
            if (display == null) return;
            Display.Mode current = display.getMode();
            Display.Mode[] modes = display.getSupportedModes();
            if (current == null || modes == null || modes.length == 0) return;

            Display.Mode best = current;
            for (Display.Mode m : modes) {
                if (m.getPhysicalWidth() == current.getPhysicalWidth()
                        && m.getPhysicalHeight() == current.getPhysicalHeight()
                        && m.getRefreshRate() > best.getRefreshRate()) {
                    best = m;
                }
            }
            WindowManager.LayoutParams lp = window.getAttributes();
            if (lp != null) {
                lp.preferredDisplayModeId = best.getModeId();
                lp.preferredRefreshRate = best.getRefreshRate();
                window.setAttributes(lp);
            }
        } catch (Throwable ignored) {
            // 忽略不支持高刷模式切换的旧设备或定制 ROM
        }
    }

}
