#!/usr/bin/env bash
set -euo pipefail

# Mermaid Studio — macOS Apple Silicon (arm64) one-click .dmg builder
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

VERSION="${APP_VERSION:-}"
if [[ -z "$VERSION" && -f "$ROOT_DIR/package.json" ]]; then
  VERSION="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT_DIR/package.json" | head -n 1 || true)"
fi
VERSION="${VERSION:-1.1.0}"
APP_NAME="Mermaid Studio"
EXECUTABLE_NAME="MermaidStudio"
APP_DIR="$ROOT_DIR/build/macos/${APP_NAME}.app"
STAGING_DIR="$ROOT_DIR/build/macos/dmg-staging"
ICONSET_DIR="$ROOT_DIR/build/macos/AppIcon.iconset"
DMG_PATH="$ROOT_DIR/release/Mermaid-Studio-${VERSION}-arm64.dmg"

REBUILD_FRONTEND=0
for arg in "$@"; do
  case "$arg" in
    --rebuild-frontend)
      REBUILD_FRONTEND=1
      ;;
    -h|--help)
      echo "用法: bash scripts/build-macos.sh [--rebuild-frontend]"
      echo "  默认直接复用预构建的 dist/（无需安装 Node.js / npm）。"
      exit 0
      ;;
    *)
      echo "未知参数: $arg" >&2
      exit 1
      ;;
  esac
done

# 1. 环境校验
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "错误：此脚本需要在 macOS 上运行。" >&2
  exit 1
fi

if ! command -v swiftc >/dev/null 2>&1; then
  echo "错误：未检测到 swiftc 编译器。" >&2
  echo "请在终端执行以下命令安装 Xcode Command Line Tools 后重试：" >&2
  echo "  xcode-select --install" >&2
  exit 1
fi

if ! command -v hdiutil >/dev/null 2>&1 || ! command -v codesign >/dev/null 2>&1; then
  echo "错误：缺少 macOS 打包工具（hdiutil 或 codesign）。" >&2
  exit 1
fi

# 2. 前端静态资源准备（默认复用预构建 dist/）
if [[ "$REBUILD_FRONTEND" -eq 1 || ! -f "$ROOT_DIR/dist/index.html" ]]; then
  if ! command -v npm >/dev/null 2>&1; then
    echo "错误：需要构建前端 dist/，但未检测到 npm。请先安装 Node.js 或保留项目内预构建的 dist/ 目录。" >&2
    exit 1
  fi
  echo "==> [1/5] 安装前端依赖并构建 dist/ ..."
  npm install --no-audit --no-fund
  npm run build
else
  echo "==> [1/5] 复用已预构建的 dist/（无需 Node.js / npm）"
fi

# 3. 准备应用图标 AppIcon.icns
echo "==> [2/5] 生成 AppIcon.icns ..."
rm -rf "$ROOT_DIR/build/macos"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources" "$STAGING_DIR" "$ROOT_DIR/release"

ICNS_TARGET="$APP_DIR/Contents/Resources/AppIcon.icns"
if [[ -f "$ROOT_DIR/build/icon_1024.png" ]] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  rm -rf "$ICONSET_DIR"
  mkdir -p "$ICONSET_DIR"
  ICON_SRC="$ROOT_DIR/build/icon_1024.png"
  if sips -z 16 16     "$ICON_SRC" --out "$ICONSET_DIR/icon_16x16.png"      >/dev/null 2>&1 && \
     sips -z 32 32     "$ICON_SRC" --out "$ICONSET_DIR/icon_16x16@2x.png"   >/dev/null 2>&1 && \
     sips -z 32 32     "$ICON_SRC" --out "$ICONSET_DIR/icon_32x32.png"      >/dev/null 2>&1 && \
     sips -z 64 64     "$ICON_SRC" --out "$ICONSET_DIR/icon_32x32@2x.png"   >/dev/null 2>&1 && \
     sips -z 128 128   "$ICON_SRC" --out "$ICONSET_DIR/icon_128x128.png"    >/dev/null 2>&1 && \
     sips -z 256 256   "$ICON_SRC" --out "$ICONSET_DIR/icon_128x128@2x.png" >/dev/null 2>&1 && \
     sips -z 256 256   "$ICON_SRC" --out "$ICONSET_DIR/icon_256x256.png"    >/dev/null 2>&1 && \
     sips -z 512 512   "$ICON_SRC" --out "$ICONSET_DIR/icon_256x256@2x.png" >/dev/null 2>&1 && \
     sips -z 512 512   "$ICON_SRC" --out "$ICONSET_DIR/icon_512x512.png"    >/dev/null 2>&1 && \
     cp "$ICON_SRC" "$ICONSET_DIR/icon_512x512@2x.png" && \
     iconutil -c icns "$ICONSET_DIR" -o "$ICNS_TARGET" >/dev/null 2>&1; then
    echo "    已使用 sips + iconutil 生成 AppIcon.icns"
  elif [[ -f "$ROOT_DIR/build/icon.icns" ]]; then
    cp "$ROOT_DIR/build/icon.icns" "$ICNS_TARGET"
    echo "    iconutil 失败，已回退复制预生成的 build/icon.icns"
  else
    echo "警告：未能生成 AppIcon.icns，将使用系统默认图标。" >&2
  fi
elif [[ -f "$ROOT_DIR/build/icon.icns" ]]; then
  cp "$ROOT_DIR/build/icon.icns" "$ICNS_TARGET"
  echo "    已复制预生成的 build/icon.icns"
fi

# 4. 编译 Apple Silicon (arm64) 原生 Swift 二进制
echo "==> [3/5] 编译 Swift 原生应用 (arm64-apple-macos12.0) ..."
swiftc \
  -O \
  -swift-version 5 \
  -target arm64-apple-macos12.0 \
  -framework Cocoa \
  -framework WebKit \
  -framework UniformTypeIdentifiers \
  "$ROOT_DIR"/macos/Sources/*.swift \
  -o "$APP_DIR/Contents/MacOS/$EXECUTABLE_NAME"

chmod +x "$APP_DIR/Contents/MacOS/$EXECUTABLE_NAME"
cp "$ROOT_DIR/macos/Info.plist" "$APP_DIR/Contents/Info.plist"
cp -R "$ROOT_DIR/dist" "$APP_DIR/Contents/Resources/dist"

# 5. ad-hoc 签名（Apple Silicon 必需）
echo "==> [4/5] 执行 ad-hoc 签名并校验 ..."
codesign --force --deep --sign - "$APP_DIR"
codesign --verify --deep --strict "$APP_DIR"

# 6. 封装标准拖拽安装 .dmg
echo "==> [5/5] 封包 DMG 安装镜像并校验 ..."
rm -f "$DMG_PATH"
cp -R "$APP_DIR" "$STAGING_DIR/${APP_NAME}.app"
ln -s /Applications "$STAGING_DIR/Applications"

hdiutil create \
  -volname "$APP_NAME" \
  -srcfolder "$STAGING_DIR" \
  -ov \
  -format UDZO \
  "$DMG_PATH" >/dev/null
hdiutil verify "$DMG_PATH" >/dev/null

# 清理中间目录
rm -rf "$ROOT_DIR/build/macos"

DMG_BYTES="$(stat -f%z "$DMG_PATH")"
DMG_MB="$(awk "BEGIN { printf \"%.2f\", $DMG_BYTES / 1048576 }")"

echo ""
echo "打包完成！"
echo "  产物路径：$DMG_PATH"
echo "  文件体积：${DMG_MB} MB"
echo ""
echo "安装与首次打开说明："
echo "  1. 双击打开 DMG，将「${APP_NAME}.app」拖入「Applications（应用程序）」。"
echo "  2. 因未配置 Apple Developer 付费公证签名，首次打开若提示“已损坏”或“无法验证开发者”，请在终端执行："
echo "       xattr -cr \"/Applications/${APP_NAME}.app\""
echo "     或在「系统设置 → 隐私与安全性」中点击「仍要打开」。"
