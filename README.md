# PDF Studio · 纯前端 PDF 查看、轻量编辑与格式转换工具

> **在线体验**：https://wy-data-30.github.io/pdf-editor/

纯浏览器本地运行的 PDF 工具箱，无需后端服务，所有文件仅在本地内存中解析与导出，支持直接托管至 GitHub Pages。

## 核心功能

- **高清 PDF 阅读器**：基于 `pdfjs-dist` 与本地 `cMaps`（支持中文 PDF 不缺字），Canvas 自动适配 `devicePixelRatio`，支持缩放、适应宽度、页码跳转与可折叠缩略图懒加载导航。
- **轻量文字编辑（遮盖改字 + 框选整段）**：
  - 点击已有文字自动生成背景遮罩并预填原文，支持向右自动扩展、单行字号自适应与溢出预警。
  - 支持「框选整段」拖拽合并多行段落并自动推断原行高，实现段落内自然重排。
  - 支持自由添加文本、颜色/背景色/页面吸色、拖拽与 `pt` 坐标微调。
- **多格式同步导出**（自动同步最新文字编辑结果）：
  - **导出新 PDF（`.pdf`）**：基于 `pdf-lib` + `@pdf-lib/fontkit` 按需懒加载开源简体中文字体 `NotoSansSC-Regular.ttf`，并对字体不支持字符（如 Emoji/生僻字）自动安全替换与提示。
  - **导出图片（PNG / JPG）**：支持标准 `1.5x` / 高清 `2x`，支持单页单图下载与全部页面 `ZIP` 打包下载。
  - **导出纯文本（`.txt`）**：按页提取全文并附带页码分隔符。
  - **导出基础 Word（`.docx`）**：按页/按段提取文本生成 `.docx`（纯前端导出仅保留文字内容，复杂表格与版式可能存在偏差）。

## 本地开发

环境要求：Node.js >= 20

```bash
# 安装依赖
npm install

# 启动本地开发服务器
npm run dev

# 类型检查与生产构建（输出至 dist/）
npm run build

# 本地预览生产构建产物
npm run preview
```

## 部署到 GitHub Pages

本项目已内置相对路径配置（`vite.config.ts` 中 `base: './'`）、本地打包的 PDF.js Worker / cMaps / 字体资源以及 GitHub Actions 工作流（`.github/workflows/deploy.yml`）。

1. 将本仓库代码推送到 GitHub 仓库的 `main` 分支：
   ```bash
   git init
   git add .
   git commit -m "feat: initial PDF Studio"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git push -u origin main
   ```
2. 在 GitHub 仓库页面打开 **Settings → Pages**。
3. 在 **Build and deployment → Source** 中选择 **GitHub Actions**。
4. 之后每次向 `main` 分支推送代码，Actions 会自动执行 `npm ci && npm run build` 并将 `dist/` 部署到 GitHub Pages（也可在 **Actions** 页面手动点击 **Run workflow** 触发）。
