package com.zhetian.universe.app;

import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.animation.ValueAnimator;
import android.app.ActivityManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * 「斗罗宇宙」生成期前台服务保活 + 可拖拽表情差分悬浮球
 * - 生成中：前台通知「咕咕咕……正在努力码字中 ✍️」+ 短期 PARTIAL_WAKE_LOCK + 思考/咕咕表情悬浮球（轻柔呼吸动效）
 * - 已完成：通知更新为「写好啦！快回来翻新剧情吧 ✨」+ 悬浮球切换开心闪亮表情（轻弹动效）；
 *   在后台时保持显示直到点击回 App，在前台时展示 2.5 秒后自动收起
 * - 通过 activeInstance + mainHandler 直接投递状态变更，彻底规避 Android 12+ 后台调用 startForegroundService 抛 ForegroundServiceStartNotAllowedException
 */
public class KeepAliveService extends Service {
    public static final String ACTION_UPDATE_STATE = "com.zhetian.universe.app.ACTION_UPDATE_STATE";
    public static final String ACTION_APP_FOREGROUND = "com.zhetian.universe.app.ACTION_APP_FOREGROUND";
    public static final String ACTION_STOP = "com.zhetian.universe.app.ACTION_STOP";

    public static final String EXTRA_STATE = "state";
    public static final String EXTRA_FLOATING = "floating";

    public static final String STATE_GENERATING = "generating";
    public static final String STATE_DONE = "done";
    public static final String STATE_IDLE = "idle";

    private static final String CHANNEL_ID = "douluo_keepalive_gen_v1";
    private static final int NOTIF_ID = 10421;
    private static final String PREFS_NAME = "douluo_keepalive_prefs";
    private static final String KEY_POS_Y = "float_y";
    private static final String KEY_SIDE_RIGHT = "float_right";
    private static final String KEY_POWER_SAVE_MODE = "power_save_mode";
    private static final long WAKE_LOCK_TIMEOUT_MS = 12L * 60L * 1000L; // 12 分钟安全上限（覆盖 10 分钟假流式长考）
    private static final long FOREGROUND_DONE_DISMISS_MS = 2500L;

    private static volatile KeepAliveService activeInstance = null;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable autoDismissDoneTask = () -> {
        if (STATE_DONE.equals(this.currentState) && isAppActivelyForeground()) {
            stopSelfSafely();
        }
    };

    private PowerManager.WakeLock wakeLock;
    private WindowManager windowManager;
    private WindowManager.LayoutParams floatParams;
    private LinearLayout floatRoot;
    private ImageView floatAvatar;
    private TextView floatBadge;
    private ObjectAnimator pulseAnimator;

    private String currentState = STATE_IDLE;
    private boolean floatingEnabled = true;
    private boolean powerSaveMode = false;
    private boolean foregroundStarted = false;

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        try {
            powerSaveMode = getSharedPreferences(PREFS_NAME, MODE_PRIVATE).getBoolean(KEY_POWER_SAVE_MODE, false);
        } catch (Throwable ignored) {}
        ensureNotificationChannel();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelfSafely();
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopSelfSafely();
            return START_NOT_STICKY;
        }
        if (ACTION_APP_FOREGROUND.equals(action)) {
            handleAppForeground();
            return START_NOT_STICKY;
        }
        if (ACTION_UPDATE_STATE.equals(action)) {
            String nextState = intent.getStringExtra(EXTRA_STATE);
            if (nextState == null) nextState = STATE_IDLE;
            boolean nextFloating = intent.getBooleanExtra(EXTRA_FLOATING, true);
            applyState(nextState, nextFloating);
        }
        return START_NOT_STICKY;
    }

    private void handleAppForeground() {
        if (STATE_DONE.equals(currentState) || STATE_IDLE.equals(currentState)) {
            stopSelfSafely();
        } else if (STATE_GENERATING.equals(currentState)) {
            updateFloatingView();
        }
    }

    private void applyState(String nextState, boolean nextFloating) {
        mainHandler.removeCallbacks(autoDismissDoneTask);
        currentState = nextState;
        floatingEnabled = nextFloating;
        if (STATE_GENERATING.equals(nextState)) {
            acquireWakeLock();
            Notification notif = buildNotification(
                    "咕咕咕……正在努力码字中 ✍️",
                    "遮天宇宙后台保活中，切出去也不会断流哦～点我随时回去",
                    true
            );
            startOrUpdateNotification(notif);
            updateFloatingView();
        } else if (STATE_DONE.equals(nextState)) {
            releaseWakeLock();
            Notification notif = buildNotification(
                    "写好啦！快回来翻新剧情吧 ✨",
                    "新回合已生成完毕，点击回到「遮天宇宙」",
                    false
            );
            startOrUpdateNotification(notif);
            updateFloatingView();
            if (isAppActivelyForeground()) {
                // 仅在 App 确实处于前台且拥有窗口焦点时，展示 2.5 秒开心表情差分后自动收起；
                // 在 App 界面外（桌面/其他应用/息屏/小窗失焦）则持续保留，直到用户点击悬浮球或切回 App
                mainHandler.postDelayed(autoDismissDoneTask, FOREGROUND_DONE_DISMISS_MS);
            }
        } else {
            stopSelfSafely();
        }
    }

    private void startOrUpdateNotification(Notification notif) {
        if (foregroundStarted) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIF_ID, notif);
                return;
            } catch (Throwable ignored) {}
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIF_ID, notif);
            }
            foregroundStarted = true;
        } catch (Throwable t) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIF_ID, notif);
            } catch (Throwable ignored) {}
        }
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "遮天宇宙后台生成保活",
                    NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("AI 生成回复期间在通知栏显示可爱的保活状态，防止切后台断流");
            ch.setShowBadge(false);
            ch.enableVibration(false);
            ch.setSound(null, null);
            nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification(String title, String content, boolean ongoing) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        Notification.Builder b = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        b.setContentTitle(title)
                .setContentText(content)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(pi)
                .setOngoing(ongoing)
                .setOnlyAlertOnce(true)
                .setAutoCancel(!ongoing);
        return b.build();
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DouluoUniverse:GenKeepAlive");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
            }
        } catch (Throwable ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Throwable ignored) {}
    }

    private boolean canDrawOverlay() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try {
            return Settings.canDrawOverlays(this);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()
        ));
    }

    private void updateFloatingView() {
        boolean inForeground = isAppActivelyForeground();
        boolean suppressForegroundOverlay = powerSaveMode
                && inForeground
                && STATE_GENERATING.equals(currentState);
        boolean shouldShow = floatingEnabled
                && !suppressForegroundOverlay
                && canDrawOverlay()
                && (STATE_GENERATING.equals(currentState) || STATE_DONE.equals(currentState));
        if (!shouldShow) {
            removeFloatingView();
            return;
        }
        ensureFloatingView();
        if (floatRoot == null || floatAvatar == null || floatBadge == null) return;

        if (STATE_GENERATING.equals(currentState)) {
            floatAvatar.setImageResource(R.drawable.ic_float_generating);
            floatBadge.setText("推演中…");
            styleBadge(Color.parseColor("#E6354741"), Color.parseColor("#E8F5EE"));
            // 前台或省电模式下不跑无限缩放动画，避免 SurfaceFlinger 叠加双层透明窗口持续满帧合成
            if (powerSaveMode || inForeground) {
                stopPulseAnimation();
            } else {
                startPulseAnimation();
            }
        } else {
            stopPulseAnimation();
            floatAvatar.setImageResource(R.drawable.ic_float_done);
            floatBadge.setText("写好啦 ✨");
            styleBadge(Color.parseColor("#F0C88626"), Color.parseColor("#FFFDF7"));
            if (!powerSaveMode) {
                playPopAnimation();
            }
        }
        floatAvatar.invalidate();
        floatBadge.invalidate();
        floatRoot.invalidate();
    }

    private void styleBadge(int bgColor, int textColor) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(bgColor);
        bg.setCornerRadius(dp(10));
        bg.setStroke(dp(1), Color.parseColor("#55FFFFFF"));
        floatBadge.setBackground(bg);
        floatBadge.setTextColor(textColor);
    }

    private void startPulseAnimation() {
        stopPulseAnimation();
        if (floatAvatar == null) return;
        pulseAnimator = ObjectAnimator.ofPropertyValuesHolder(
                floatAvatar,
                PropertyValuesHolder.ofFloat(View.SCALE_X, 1.0f, 1.06f, 1.0f),
                PropertyValuesHolder.ofFloat(View.SCALE_Y, 1.0f, 1.06f, 1.0f)
        );
        pulseAnimator.setDuration(1500);
        pulseAnimator.setRepeatCount(5);
        pulseAnimator.start();
    }

    private void stopPulseAnimation() {
        if (pulseAnimator != null) {
            try { pulseAnimator.cancel(); } catch (Throwable ignored) {}
            pulseAnimator = null;
        }
        if (floatAvatar != null) {
            floatAvatar.setScaleX(1.0f);
            floatAvatar.setScaleY(1.0f);
        }
    }

    private void playPopAnimation() {
        if (floatAvatar == null) return;
        ObjectAnimator pop = ObjectAnimator.ofPropertyValuesHolder(
                floatAvatar,
                PropertyValuesHolder.ofFloat(View.SCALE_X, 0.85f, 1.14f, 1.0f),
                PropertyValuesHolder.ofFloat(View.SCALE_Y, 0.85f, 1.14f, 1.0f)
        );
        pop.setDuration(420);
        pop.start();
    }

    private void ensureFloatingView() {
        if (floatRoot != null || windowManager == null) return;
        try {
            LinearLayout root = new LinearLayout(this);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setGravity(Gravity.CENTER_HORIZONTAL);
            int pad = dp(2);
            root.setPadding(pad, pad, pad, pad);

            ImageView avatar = new ImageView(this);
            int avatarPx = dp(58);
            LinearLayout.LayoutParams avLp = new LinearLayout.LayoutParams(avatarPx, avatarPx);
            avatar.setScaleType(ImageView.ScaleType.FIT_CENTER);
            avatar.setElevation(dp(5));
            root.addView(avatar, avLp);

            TextView badge = new TextView(this);
            badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
            badge.setGravity(Gravity.CENTER);
            badge.setPadding(dp(7), dp(2), dp(7), dp(2));
            LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
            );
            bLp.topMargin = dp(-6);
            badge.setElevation(dp(6));
            root.addView(badge, bLp);

            int type = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                    ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;
            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                            | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT
            );
            lp.gravity = Gravity.TOP | Gravity.START;

            DisplayMetrics dm = getResources().getDisplayMetrics();
            SharedPreferences sp = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            boolean onRight = sp.getBoolean(KEY_SIDE_RIGHT, true);
            int savedY = sp.getInt(KEY_POS_Y, dm.heightPixels / 3);
            int margin = dp(8);
            lp.x = onRight ? Math.max(margin, dm.widthPixels - dp(68) - margin) : margin;
            lp.y = Math.max(dp(48), Math.min(savedY, dm.heightPixels - dp(140)));

            final int touchSlop = dp(10);
            root.setOnTouchListener(new View.OnTouchListener() {
                private int startX, startY;
                private float downRawX, downRawY;
                private boolean dragged;

                @Override
                public boolean onTouch(View v, MotionEvent ev) {
                    switch (ev.getActionMasked()) {
                        case MotionEvent.ACTION_DOWN:
                            startX = lp.x;
                            startY = lp.y;
                            downRawX = ev.getRawX();
                            downRawY = ev.getRawY();
                            dragged = false;
                            return true;
                        case MotionEvent.ACTION_MOVE: {
                            float dx = ev.getRawX() - downRawX;
                            float dy = ev.getRawY() - downRawY;
                            if (!dragged && (Math.abs(dx) > touchSlop || Math.abs(dy) > touchSlop)) {
                                dragged = true;
                            }
                            if (dragged) {
                                DisplayMetrics curDm = getResources().getDisplayMetrics();
                                lp.x = Math.max(0, Math.min(Math.round(startX + dx), curDm.widthPixels - v.getWidth()));
                                lp.y = Math.max(dp(24), Math.min(Math.round(startY + dy), curDm.heightPixels - v.getHeight() - dp(24)));
                                try { windowManager.updateViewLayout(root, lp); } catch (Throwable ignored) {}
                            }
                            return true;
                        }
                        case MotionEvent.ACTION_UP:
                        case MotionEvent.ACTION_CANCEL:
                            if (dragged) {
                                DisplayMetrics curDm = getResources().getDisplayMetrics();
                                int centerX = lp.x + v.getWidth() / 2;
                                boolean snapRight = centerX >= curDm.widthPixels / 2;
                                lp.x = snapRight
                                        ? Math.max(margin, curDm.widthPixels - v.getWidth() - margin)
                                        : margin;
                                try { windowManager.updateViewLayout(root, lp); } catch (Throwable ignored) {}
                                sp.edit()
                                        .putBoolean(KEY_SIDE_RIGHT, snapRight)
                                        .putInt(KEY_POS_Y, lp.y)
                                        .apply();
                            } else {
                                bringAppToFront();
                            }
                            return true;
                        default:
                            return false;
                    }
                }
            });

            windowManager.addView(root, lp);
            floatRoot = root;
            floatAvatar = avatar;
            floatBadge = badge;
            floatParams = lp;
        } catch (Throwable ignored) {
            removeFloatingView();
        }
    }

    private void bringAppToFront() {
        try {
            Intent intent = new Intent(this, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            startActivity(intent);
        } catch (Throwable ignored) {}
        if (STATE_DONE.equals(currentState)) {
            stopSelfSafely();
        }
    }

    private void removeFloatingView() {
        stopPulseAnimation();
        if (floatRoot != null && windowManager != null) {
            try { windowManager.removeView(floatRoot); } catch (Throwable ignored) {}
        }
        floatRoot = null;
        floatAvatar = null;
        floatBadge = null;
        floatParams = null;
    }

    private void stopSelfSafely() {
        mainHandler.removeCallbacks(autoDismissDoneTask);
        currentState = STATE_IDLE;
        releaseWakeLock();
        removeFloatingView();
        if (foregroundStarted) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } else {
                    stopForeground(true);
                }
            } catch (Throwable ignored) {}
            foregroundStarted = false;
        }
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIF_ID);
        } catch (Throwable ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(autoDismissDoneTask);
        if (activeInstance == this) {
            activeInstance = null;
        }
        releaseWakeLock();
        removeFloatingView();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    public static void dispatchState(Context ctx, String state, boolean floating) {
        if (ctx == null) return;
        KeepAliveService inst = activeInstance;
        if (inst != null) {
            // 服务已在运行：直接切到主线程更新状态，彻底避免 Android 12+ 后台调用 startForegroundService 被系统拦截
            inst.mainHandler.post(() -> {
                if (STATE_IDLE.equals(state)) {
                    inst.stopSelfSafely();
                } else {
                    inst.applyState(state, floating);
                }
            });
            return;
        }
        if (STATE_IDLE.equals(state) || STATE_DONE.equals(state)) {
            // 服务已停止或用户已切回前台收起悬浮球时，不再为延迟到达的 done/idle 重新拉起前台服务
            if (STATE_IDLE.equals(state)) {
                Intent stop = new Intent(ctx, KeepAliveService.class);
                stop.setAction(ACTION_STOP);
                try { ctx.stopService(stop); } catch (Throwable ignored) {}
            }
            return;
        }
        Intent intent = new Intent(ctx, KeepAliveService.class);
        intent.setAction(ACTION_UPDATE_STATE);
        intent.putExtra(EXTRA_STATE, state);
        intent.putExtra(EXTRA_FLOATING, floating);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent);
            } else {
                ctx.startService(intent);
            }
        } catch (Throwable ignored) {}
    }

    public static void notifyNativeMainGenDone() {
        KeepAliveService inst = activeInstance;
        if (inst != null) {
            inst.mainHandler.post(() -> {
                if (STATE_GENERATING.equals(inst.currentState)) {
                    inst.applyState(STATE_DONE, inst.floatingEnabled);
                }
            });
        }
    }

    private boolean isAppActivelyForeground() {
        if (!MainActivity.isForeground || !MainActivity.hasWindowFocus) {
            return false;
        }
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                return false;
            }
        } catch (Throwable ignored) {}
        try {
            ActivityManager.RunningAppProcessInfo info = new ActivityManager.RunningAppProcessInfo();
            ActivityManager.getMyMemoryState(info);
            if (info.importance != ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) {
                return false;
            }
        } catch (Throwable ignored) {}
        return true;
    }

    public static void notifyAppForeground(Context ctx) {
        if (ctx == null) return;
        KeepAliveService inst = activeInstance;
        if (inst != null) {
            inst.mainHandler.post(inst::handleAppForeground);
        }
    }

    public static void setPowerSaveMode(Context ctx, boolean enabled) {
        KeepAliveService inst = activeInstance;
        if (inst != null) {
            inst.mainHandler.post(() -> {
                inst.powerSaveMode = enabled;
                inst.updateFloatingView();
            });
        }
    }

    public static void notifyAppBackground() {
        KeepAliveService inst = activeInstance;
        if (inst != null) {
            inst.mainHandler.post(() -> {
                inst.mainHandler.removeCallbacks(inst.autoDismissDoneTask);
                if (STATE_GENERATING.equals(inst.currentState)) {
                    inst.updateFloatingView();
                }
            });
        }
    }
}
