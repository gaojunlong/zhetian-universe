# 「斗罗宇宙」R8 轻度混淆与裁剪规则
-dontwarn android.**
-dontwarn java.**
-dontwarn javax.**

# 保留 AndroidManifest 引用的入口 Activity 与前台保活 Service
-keep public class com.zhetian.universe.app.MainActivity {
    public <init>();
    protected void onCreate(android.os.Bundle);
    protected void onResume();
    protected void onPause();
    protected void onDestroy();
    public void onBackPressed();
    protected void onActivityResult(int, int, android.content.Intent);
}

-keep public class com.zhetian.universe.app.KeepAliveService {
    public <init>();
    public void onCreate();
    public int onStartCommand(android.content.Intent, int, int);
    public void onDestroy();
    public android.os.IBinder onBind(android.content.Intent);
}

# 保留 WebView @JavascriptInterface 桥接方法名（window.DouluoAndroid.*）
-keepattributes *Annotation*
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# 保留自动生成的 R 资源索引类
-keepclassmembers class **.R$* {
    public static <fields>;
}
