# Mermaid Studio

超轻量离线跨平台桌面端 **Mermaid** 图表样式定制与无损导出工具（支持 **macOS Apple Silicon** 与 **Windows x64**）。

- **macOS 版（Apple Silicon）**：原生 `Swift + WKWebView`（零第三方依赖，面向 `arm64-apple-macos12.0`），启动迅速、体积小巧。
- **Windows 版（x64）**：Go 原生宿主 + 系统 WebView2（纯 Go `CGO_ENABLED=0`），单文件便携版约 `8 MB`，零临时解压、秒开。

![Mermaid Studio 主工作台（商务蓝主题）](docs/screenshots/workbench-overview.png)

## 核心能力
- **三栏可拖动工作台**：左侧 CodeMirror 6 代码编辑器（语法高亮、行号、模板切换、历史快照、导入/导出 `.mmd`/`.md`），中间缩放/平移实时画布（支持点击任意节点或箭头连线），右侧「样式 / 定制 / 导出」面板。
- **7 套内置主题预设**：简约白、商务蓝、科技深色、森林青、柔光暖色、学术黑白、手绘草稿（自动适配 macOS `PingFang SC` / `Songti SC` / `Kaiti SC` 与 Windows `Microsoft YaHei UI` / `SimSun` / `KaiTi`）。
- **全局样式调节**：经典矢量 / 手绘草稿风格切换、流程图方向切换（自动 / `LR` / `RL` / `TD` / `BT`，不改动源代码）、本机中英文字体、字号、节点与菱形配色/圆角/边框粗细、连线曲直/颜色/粗细/标签底色与文字色、节点间距/层级间距/画布留白/背景色/透明底/外框描边/分组底色。
- **轻度定制（B 档）**：
  - 点击画布中任意节点或连线单独修改颜色、粗细、实/虚/点线、文字色、加粗与字号（内置快捷语义色盘，修改连线颜色自动克隆对应颜色箭头）。
  - 标题与副标题、矢量平铺/右下角水印、图例、自定义预设保存与 JSON 导入/导出。
- **全格式无损导出**：
  - **PDF**：自适应画布单页真矢量 PDF（尺寸随图表与装饰自动调整，文字可选中、放大不糊）。
  - **PNG / JPG / WebP**：支持 `1x–4x` 倍率、质量调节、PNG/WebP 真 RGBA 透明底（超 16000px 自动等比降倍率防空白）；macOS 下优先使用本机 `cwebp`，未安装时自动通过内置 `@jsquash/webp` WASM 离线编码真 WebP。
  - **SVG**：支持保真模式与「PPT / Figma 兼容模式」（纯 SVG `<text>`，零 `<foreignObject>`）。
  - **一键复制 PNG 到剪贴板**：macOS 写入 `.png` + `.tiff`，Windows 写入 `"PNG"` + `CF_DIB`，默认填充背景色防止粘贴黑底。
- **排版细节保障**：自动转义标签中的未知尖括号占位符（如 `release/<version>`），避免被 Mermaid HTML 渲染器吞掉；边标签开启 `overflow="visible"` 防止中文与长文本裁切。

## 界面预览

### 科技深色主题 & 单节点/连线轻度定制
![科技深色主题与单元素定制](docs/screenshots/customize-dark.png)

### 手绘草稿风格 & 全格式无损导出面板
![手绘草稿风格与导出面板](docs/screenshots/sketch-export.png)

### 实际导出成品示例（含标题、图例与语义高亮）
![实际导出成品示例](docs/screenshots/exported-diagram-sample.png)

## 下载与安装
前往本仓库 **Releases** 页面或 **Actions** 构建产物下载：
- **macOS（Apple Silicon M1–M4）**：`Mermaid-Studio-<version>-arm64.dmg`
  1. 双击打开 DMG，将 `Mermaid Studio.app` 拖入 `Applications`。
  2. 因采用 ad-hoc 签名未配置 Apple Developer 公证，首次打开若提示“无法验证开发者”或“已损坏”，请在终端执行：
     ```bash
     xattr -cr "/Applications/Mermaid Studio.app"
     ```
     或在「系统设置 → 隐私与安全性」中点击「仍要打开」。
- **Windows（x64 便携版）**：`Mermaid-Studio-<version>-portable.exe`（双击即开，免安装；依赖 Windows 10/11 自带的 Microsoft Edge WebView2 运行时）。

### GitHub Actions 自动云端构建
本仓库已配置 `.github/workflows/release.yml`：
- 在仓库 **Actions → Build and Release** 页面点击 **Run workflow**，即可在云端自动产出 macOS `.dmg` 与 Windows `.exe` 供下载；
- 推送形如 `v1.1.1` 的 Git tag 时，会自动构建并发布对应版本的 GitHub Release。

## 数据存储路径
- **macOS**：`~/Library/Application Support/MermaidStudio/state.json`
- **Windows**：`%APPDATA%\mermaid-studio\state.json`（WebView2 缓存位于 `%LOCALAPPDATA%\MermaidStudio\WebView2`）

## 从源码本地构建

### 开发预览
```bash
npm install
npm run dev
```

### macOS（Apple Silicon）打包 `.dmg`
```bash
# 如未安装命令行工具，先执行一次：
xcode-select --install

# 若已有预构建 dist/ 可直接执行（无需 Node.js）；从 Git 克隆源码请加上 --rebuild-frontend：
bash scripts/build-macos.sh --rebuild-frontend
```
产物位于 `release/Mermaid-Studio-<version>-arm64.dmg`（在 Finder 中也可直接双击 `scripts/build-macos.command`）。

### Windows（x64）打包便携 `.exe`
```powershell
npm install
npm run build
python scripts/pack-dist.py
Set-Location native
$env:CGO_ENABLED="0"
go run github.com/tc-hib/go-winres@v0.3.3 make --in winres.json --arch amd64
go build -trimpath -ldflags="-H windowsgui -s -w" -o "..\release\Mermaid-Studio-1.1.1-portable.exe" .
```

## 开源协议
本项目基于 [MIT License](LICENSE) 开源。
