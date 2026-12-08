#!/usr/bin/env bash
# 一键拆包并编译签名「斗罗宇宙」安卓 APK
# 用法：
#   bash android-native/build_apk.sh                      # 直接用当前 public/ 打包
#   bash android-native/build_apk.sh 新版角色卡.json       # 先自动拆包新角色卡（含防递归元数据与旧文件清理），再打包 APK
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
CARD_JSON="${1:-}"
WORK_DIR="$SCRIPT_DIR/build_tmp"
AAPT2="${AAPT2:-aapt2}"
ANDROID_JAR="${ANDROID_JAR:-/tmp/android-34.jar}"
R8_JAR="${R8_JAR:-/tmp/r8.jar}"
KEYSTORE="${KEYSTORE:-$SCRIPT_DIR/release.keystore}"
VER_NAME="$(python3 -c "import json; print(json.load(open('$ROOT_DIR/version.json'))['versionName'])")"
OUT_APK="${OUT_APK:-$ROOT_DIR/zhetian-universe-v${VER_NAME}.apk}"

if [ -n "$CARD_JSON" ]; then
  echo ">>> 正在拆包新角色卡：$CARD_JSON"
  python3 "$ROOT_DIR/tools/unpack_card.py" "$CARD_JSON" -o "$ROOT_DIR/public"
fi

rm -rf "$WORK_DIR"
mkdir -p "$WORK_DIR"/{gen,classes,dex,assets}
cp -r "$ROOT_DIR/public" "$WORK_DIR/assets/public"
rm -f "$WORK_DIR/assets/public/data/wb_content.sqlite"

# 遮天独立版脚本已在 public/data/scripts/z00..z08.js 均为纯 ASCII，无需中文路径重命名


# 轻度混淆打包期框架 JS（仅处理 build_tmp 临时副本，源码目录保持可读，角色卡 scripts/ 与 vendor/ 保持原样）
if command -v terser >/dev/null 2>&1; then
  echo ">>> 正在对构建副本执行轻度 JS 压缩与变量名混淆 (terser)..."
  for f in \
    "$WORK_DIR/assets/public/app.js" \
    "$WORK_DIR/assets/public/app"/*.js \
    "$WORK_DIR/assets/public/compat"/*.js \
    "$WORK_DIR/assets/public/core"/*.js \
    "$WORK_DIR/assets/public/shim"/*.js \
    "$WORK_DIR/assets/public/shim/tavern"/*.js \
    "$WORK_DIR/assets/public/shim/worldbook"/*.js \
    "$WORK_DIR/assets/public/ui"/*.js; do
    [ -f "$f" ] && terser "$f" --module --compress --mangle --output "$f"
  done
  [ -f "$WORK_DIR/assets/public/sw.js" ] && terser "$WORK_DIR/assets/public/sw.js" --compress --mangle --output "$WORK_DIR/assets/public/sw.js"
fi

"$AAPT2" compile --dir "$SCRIPT_DIR/res" -o "$WORK_DIR/res.zip"
"$AAPT2" link -o "$WORK_DIR/unsigned.apk" -I "$ANDROID_JAR" --manifest "$SCRIPT_DIR/AndroidManifest.xml"   -A "$WORK_DIR/assets" --java "$WORK_DIR/gen" --min-sdk-version 24 --target-sdk-version 34 "$WORK_DIR/res.zip"
javac --release 8 -cp "$ANDROID_JAR" -d "$WORK_DIR/classes"   "$SCRIPT_DIR"/src/com/zhetian/universe/app/*.java "$WORK_DIR"/gen/com/zhetian/universe/app/R.java
java -cp "$R8_JAR" com.android.tools.r8.R8 --release --min-api 24 --lib "$ANDROID_JAR" --pg-conf "$SCRIPT_DIR/proguard-rules.pro" --output "$WORK_DIR/dex" "$WORK_DIR"/classes/com/zhetian/universe/app/*.class
python3 -c "import zipfile; z=zipfile.ZipFile('$WORK_DIR/unsigned.apk','a',zipfile.ZIP_DEFLATED); z.write('$WORK_DIR/dex/classes.dex','classes.dex'); z.close()"
zipalign -f -p 4 "$WORK_DIR/unsigned.apk" "$WORK_DIR/aligned.apk"

if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -storetype PKCS12 -alias zhetian     -keyalg RSA -keysize 2048 -validity 10000 -storepass zhetian2026 -keypass zhetian2026     -dname "CN=ZhetianUniverse, OU=App, O=Zhetian, L=City, ST=State, C=CN"
fi

apksigner sign --ks "$KEYSTORE" --ks-type PKCS12 --ks-key-alias zhetian   --ks-pass pass:zhetian2026 --key-pass pass:zhetian2026   --v2-signing-enabled true --v3-signing-enabled true   --out "$OUT_APK" "$WORK_DIR/aligned.apk"
echo "Build complete: $OUT_APK"
