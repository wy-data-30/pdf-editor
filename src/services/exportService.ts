import { PDFDocument, rgb, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  destroyPdfDocument,
  extractPageTextBlocks,
  loadPdfDocumentFromBytes,
  renderPageToCanvas,
} from './pdfRenderService';
import {
  computeTextOverlayLayout,
  getTextOverlayPadding,
} from '../utils/textLayout';
import type {
  DocxExportOptions,
  ExportFormat,
  ExportProgress,
  ExportResult,
  ExportSourceInput,
  IExportService,
  ImageExportOptions,
  PdfExportOptions,
  TextExportOptions,
  TextOverlayEdit,
} from '../types/pdf';

export { getTextOverlayPadding };

export type {
  DocxExportOptions,
  ExportFormat,
  ExportResult,
  ExportSourceInput,
  IExportService,
  ImageExportOptions,
  PdfExportOptions,
  TextExportOptions,
};

/**
 * 导出服务后端类型：
 * - 'local-browser': 纯前端浏览器本地导出实现（Phase 3 已支持 PDF / 图片 / TXT / DOCX）
 * - 'local-placeholder': 纯占位实现
 * - 'remote-api': 未来可选的后端 API 转换实现
 */
export type ExportServiceMode =
  | 'local-browser'
  | 'local-placeholder'
  | 'remote-api';

export interface ExportServiceConfig {
  mode?: ExportServiceMode;
  /** 未来切换至后端导出 API 时配置的基础 URL */
  apiBaseUrl?: string;
}

export class ExportNotImplementedError extends Error {
  readonly format: ExportFormat;

  constructor(format: ExportFormat, detail?: string) {
    super(detail ?? `导出为 ${format.toUpperCase()} 功能暂未实现。`);
    this.name = 'ExportNotImplementedError';
    this.format = format;
  }
}

const FONT_RELATIVE_PATH = './fonts/NotoSansSC-Regular.ttf';

interface CachedFontResources {
  bytes: ArrayBuffer;
  fkFont: ReturnType<typeof fontkit.create>;
}

let cachedChineseFontPromise: Promise<CachedFontResources> | null = null;

function resolveRelativeUrl(relativePath: string): string {
  if (typeof document !== 'undefined' && document.baseURI) {
    return new URL(relativePath, document.baseURI).href;
  }
  return relativePath;
}

function isValidFontHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const isTtf =
    bytes[0] === 0x00 &&
    bytes[1] === 0x01 &&
    bytes[2] === 0x00 &&
    bytes[3] === 0x00;
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  return isTtf || tag === 'OTTO' || tag === 'true' || tag === 'ttcf';
}

/**
 * 按需懒加载中文字体（首次导出含文字修改的 PDF/图片时再拉取并缓存，不打入首屏 JS）
 */
async function loadChineseFontResources(
  signal?: AbortSignal,
): Promise<CachedFontResources> {
  if (!cachedChineseFontPromise) {
    const fontUrl = resolveRelativeUrl(FONT_RELATIVE_PATH);
    cachedChineseFontPromise = (async () => {
      const response = await fetch(fontUrl, { signal });
      if (!response.ok) {
        throw new Error(
          `无法加载中文字体文件 (${response.status} ${response.statusText})`,
        );
      }
      const bytes = await response.arrayBuffer();
      const uint8 = new Uint8Array(bytes);
      if (!isValidFontHeader(uint8)) {
        throw new Error(
          '中文字体文件格式无效（可能返回了 404 页面），请确认 public/fonts/NotoSansSC-Regular.ttf 存在。',
        );
      }
      const fkFont = fontkit.create(uint8);
      return { bytes, fkFont };
    })().catch((error) => {
      cachedChineseFontPromise = null;
      throw error;
    });
  }
  return cachedChineseFontPromise;
}

/**
 * 判断字符是否属于不可见修饰符/连接符（如 Emoji 变体选择符、零宽连接符、肤色修饰符）
 */
function isIgnorableInvisibleModifier(cp: number): boolean {
  return (
    cp === 0xfe0e ||
    cp === 0xfe0f ||
    cp === 0x200d ||
    cp === 0x200b ||
    cp === 0xfeff ||
    (cp >= 0x1f3fb && cp <= 0x1f3ff)
  );
}

/**
 * 双重校验当前嵌入字体是否支持某个字符（fontkit 字形表 + pdf-lib 编码尝试）
 */
function isCharSupportedByFont(
  char: string,
  embeddedFont: PDFFont,
  fkFont: ReturnType<typeof fontkit.create>,
): boolean {
  const cp = char.codePointAt(0);
  if (cp === undefined) return false;
  if (
    'hasGlyphForCodePoint' in fkFont &&
    typeof fkFont.hasGlyphForCodePoint === 'function' &&
    !fkFont.hasGlyphForCodePoint(cp)
  ) {
    return false;
  }
  try {
    embeddedFont.encodeText(char);
    return true;
  } catch {
    return false;
  }
}

/**
 * 过滤/替换当前字体不支持的字符（如 Emoji、生僻字、特殊符号），防止 pdf-lib 编码抛错导致导出中断
 */
function sanitizeTextForEmbeddedFont(
  text: string,
  embeddedFont: PDFFont,
  fkFont: ReturnType<typeof fontkit.create>,
  unsupportedCollector: Set<string>,
): { sanitizedText: string; placeholder: string } {
  const placeholder = isCharSupportedByFont('□', embeddedFont, fkFont)
    ? '□'
    : '?';

  let result = '';
  for (const ch of Array.from(text)) {
    if (ch === '\r') {
      continue;
    }
    if (ch === '\n' || ch === ' ') {
      result += ch;
      continue;
    }
    if (ch === '\t') {
      result += '  ';
      continue;
    }

    const cp = ch.codePointAt(0);
    if (cp !== undefined && isIgnorableInvisibleModifier(cp)) {
      continue;
    }

    if (isCharSupportedByFont(ch, embeddedFont, fkFont)) {
      result += ch;
    } else {
      unsupportedCollector.add(ch);
      result += placeholder;
    }
  }

  return { sanitizedText: result, placeholder };
}

/**
 * 将 #rgb / #rrggbb 转换为 pdf-lib rgb(0..1) 颜色对象
 */
function parseHexToPdfRgb(hex: string) {
  const cleaned = hex.trim().replace(/^#/, '');
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : cleaned;

  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return rgb(0, 0, 0);
  }

  const r = Number.parseInt(full.slice(0, 2), 16) / 255;
  const g = Number.parseInt(full.slice(2, 4), 16) / 255;
  const b = Number.parseInt(full.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

function getBaseFileName(originalName: string, override?: string): string {
  const raw =
    override && override.trim().length > 0 ? override.trim() : originalName;
  return raw.replace(/\.(pdf|png|jpe?g|zip|txt|docx)$/i, '');
}

function resolveTargetPages(
  totalPages: number,
  pageRange?: number[],
): number[] {
  if (pageRange && pageRange.length > 0) {
    const valid = Array.from(
      new Set(pageRange.filter((p) => p >= 1 && p <= totalPages)),
    ).sort((a, b) => a - b);
    if (valid.length > 0) {
      return valid;
    }
  }
  return Array.from({ length: totalPages }, (_, index) => index + 1);
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('浏览器无法将页面画布编码为图片。'));
        }
      },
      mimeType,
      quality,
    );
  });
}

/**
 * 触发浏览器下载 Blob 文件
 */
export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface SynthesizedPdfOutput {
  bytes: Uint8Array;
  pageCount: number;
  warnings: string[];
  unsupportedChars: string[];
}

/**
 * 将 Phase 2 的文字遮盖/新增修改合成写入原 PDF 副本，返回最新 PDF 二进制与字符告警。
 * 供 exportToPdf 与 exportToImages（编辑态同步）复用。
 */
async function synthesizeEditedPdf(
  source: ExportSourceInput,
  options?: {
    signal?: AbortSignal;
    onProgress?: (progress: ExportProgress) => void;
  },
): Promise<SynthesizedPdfOutput> {
  const onProgress = options?.onProgress;
  const textEdits = source.editState?.textEdits ?? [];
  const hasTextContent = textEdits.some((item) => item.text.length > 0);

  onProgress?.({
    stage: 'preparing',
    progress: 10,
    message: hasTextContent ? '正在按需加载中文字体...' : '正在准备 PDF 文档...',
  });

  // 拷贝原始未修改的 PDF 二进制，确保无损反复编辑与多次导出
  const pdfDoc = await PDFDocument.load(source.originalPdfBytes.slice(0));

  let embeddedFont: PDFFont | null = null;
  let fkFont: ReturnType<typeof fontkit.create> | null = null;

  if (hasTextContent) {
    const fontRes = await loadChineseFontResources(options?.signal);
    pdfDoc.registerFontkit(fontkit);
    embeddedFont = await pdfDoc.embedFont(fontRes.bytes, { subset: true });
    fkFont = fontRes.fkFont;
  }

  onProgress?.({
    stage: 'processing',
    progress: 50,
    message: '正在合成页面修改内容...',
  });

  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  const unsupportedCollector = new Set<string>();
  let usedPlaceholder = '□';

  for (const edit of textEdits) {
    if (edit.pageNumber < 1 || edit.pageNumber > totalPages) {
      continue;
    }

    const page = pages[edit.pageNumber - 1];
    const cropBox = page.getCropBox();
    const pageHeight = cropBox.height;
    const originX = cropBox.x;
    const originY = cropBox.y;

    // 严格坐标系换算：pdfY = pageHeight - y - height（叠加 CropBox 偏移以兼容裁切页）
    const pdfX = originX + edit.x;
    const pdfY = originY + (pageHeight - edit.y - edit.height);

    // 1. 绘制背景遮罩矩形（非透明时绘制）
    if (edit.backgroundColor && edit.backgroundColor !== 'transparent') {
      page.drawRectangle({
        x: pdfX,
        y: pdfY,
        width: edit.width,
        height: edit.height,
        color: parseHexToPdfRgb(edit.backgroundColor),
      });
    }

    // 2. 校验异常字符并绘制新文字（复用与画布预览完全一致的折行、字号自适应与行高计算）
    if (edit.text.length > 0 && embeddedFont && fkFont) {
      const { sanitizedText, placeholder } = sanitizeTextForEmbeddedFont(
        edit.text,
        embeddedFont,
        fkFont,
        unsupportedCollector,
      );
      usedPlaceholder = placeholder;

      const safeEdit: TextOverlayEdit =
        sanitizedText === edit.text ? edit : { ...edit, text: sanitizedText };

      const fontRef = embeddedFont;
      const layout = computeTextOverlayLayout(safeEdit, (str, size) =>
        fontRef.widthOfTextAtSize(str, size),
      );
      const ascent = fontRef.heightAtSize(layout.effectiveFontSize, {
        descender: false,
      });
      const halfLeading = Math.max(
        0,
        (layout.lineHeightPt - layout.effectiveFontSize) / 2,
      );
      const textColor = parseHexToPdfRgb(edit.color);

      const firstBaselineY =
        originY + (pageHeight - edit.y - layout.paddingY - halfLeading - ascent);

      layout.lines.forEach((line, lineIndex) => {
        if (!line) return;
        const baselineY = firstBaselineY - lineIndex * layout.lineHeightPt;
        page.drawText(line, {
          x: pdfX + layout.paddingX,
          y: baselineY,
          size: layout.effectiveFontSize,
          font: fontRef,
          color: textColor,
        });
      });
    }
  }

  onProgress?.({
    stage: 'packaging',
    progress: 85,
    message: '正在生成新 PDF 文件...',
  });

  const savedBytes = await pdfDoc.save();
  const unsupportedChars = Array.from(unsupportedCollector);
  const warnings: string[] = [];

  if (unsupportedChars.length > 0) {
    const previewChars = unsupportedChars.slice(0, 12).join('、');
    const suffix = unsupportedChars.length > 12 ? ` 等 ${unsupportedChars.length} 个字符` : '';
    warnings.push(
      `检测到当前中文字体不支持以下字符，已自动替换为 “${usedPlaceholder}” 以保障导出成功：${previewChars}${suffix}`,
    );
  }

  return {
    bytes: savedBytes,
    pageCount: totalPages,
    warnings,
    unsupportedChars,
  };
}

/**
 * 判断原始 PDF 文本块是否已被不透明编辑遮罩覆盖（避免 TXT/DOCX 导出出现“旧字+新字”重复）
 */
function isBlockCoveredByEdit(
  block: { x: number; y: number; width: number; height: number },
  edit: TextOverlayEdit,
): boolean {
  if (!edit.backgroundColor || edit.backgroundColor === 'transparent') {
    return false;
  }

  const cx = block.x + block.width / 2;
  const cy = block.y + block.height / 2;
  if (
    cx >= edit.x - 2 &&
    cx <= edit.x + edit.width + 2 &&
    cy >= edit.y - 2 &&
    cy <= edit.y + edit.height + 2
  ) {
    return true;
  }

  const interW =
    Math.min(block.x + block.width, edit.x + edit.width) -
    Math.max(block.x, edit.x);
  const interH =
    Math.min(block.y + block.height, edit.y + edit.height) -
    Math.max(block.y, edit.y);
  if (interW <= 0 || interH <= 0) return false;

  const blockArea = Math.max(block.width * block.height, 1);
  return (interW * interH) / blockArea >= 0.35;
}

interface ExtractedPageParagraphs {
  pageNumber: number;
  paragraphs: string[];
}

/**
 * 提取与当前编辑态同步的每页结构化段落列表（自动剔除被遮罩覆盖的原文，按坐标插入最新修改文本）
 */
async function extractSyncedPagesParagraphs(
  source: ExportSourceInput,
  pageRange?: number[],
  onProgress?: (progress: ExportProgress) => void,
): Promise<ExtractedPageParagraphs[]> {
  onProgress?.({
    stage: 'preparing',
    progress: 10,
    message: '正在解析文档内容...',
  });

  const pdfDoc = await loadPdfDocumentFromBytes(source.originalPdfBytes);
  const allEdits = source.editState?.textEdits ?? [];

  try {
    const targetPages = resolveTargetPages(pdfDoc.numPages, pageRange);
    const results: ExtractedPageParagraphs[] = [];

    for (let idx = 0; idx < targetPages.length; idx += 1) {
      const pageNumber = targetPages[idx];
      onProgress?.({
        stage: 'processing',
        progress: Math.round(15 + ((idx + 1) / targetPages.length) * 65),
        currentPage: pageNumber,
        totalPages: targetPages.length,
        message: `正在提取第 ${pageNumber}/${targetPages.length} 页文本...`,
      });

      const originalBlocks = await extractPageTextBlocks(pdfDoc, pageNumber);
      const pageEdits = allEdits.filter((e) => e.pageNumber === pageNumber);

      // 保留未被不透明遮罩覆盖的原文块
      const unmaskedBlocks = originalBlocks.filter(
        (block) => !pageEdits.some((edit) => isBlockCoveredByEdit(block, edit)),
      );

      interface OrderedEntry {
        x: number;
        y: number;
        fontSize: number;
        text: string;
        isMultilineEdit: boolean;
      }

      const entries: OrderedEntry[] = [
        ...unmaskedBlocks.map((block) => ({
          x: block.x,
          y: block.y,
          fontSize: block.fontSize,
          text: block.text,
          isMultilineEdit: false,
        })),
        ...pageEdits
          .filter((edit) => edit.text.trim().length > 0)
          .map((edit) => ({
            x: edit.x,
            y: edit.y,
            fontSize: edit.fontSize,
            text: edit.text.trim(),
            isMultilineEdit:
              edit.sourceType === 'paragraph' || edit.text.includes('\n'),
          })),
      ];

      entries.sort((a, b) => a.y - b.y || a.x - b.x);

      // 聚类同行条目，多行段落修改项独立成段，输出自然阅读顺序的段落数组
      const paragraphs: string[] = [];
      let currentLineEntries: OrderedEntry[] = [];

      const flushLine = () => {
        if (currentLineEntries.length === 0) return;
        currentLineEntries.sort((a, b) => a.x - b.x);
        const lineText = currentLineEntries
          .map((item) => item.text)
          .join('  ')
          .trim();
        if (lineText) {
          paragraphs.push(lineText);
        }
        currentLineEntries = [];
      };

      for (const entry of entries) {
        if (entry.isMultilineEdit) {
          flushLine();
          const subParas = entry.text
            .replace(/\r\n/g, '\n')
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line.length > 0);
          paragraphs.push(...subParas);
          continue;
        }

        if (currentLineEntries.length === 0) {
          currentLineEntries.push(entry);
          continue;
        }

        const ref = currentLineEntries[0];
        const sameLineThreshold = Math.max(ref.fontSize, entry.fontSize, 8) * 0.55;
        if (Math.abs(entry.y - ref.y) <= sameLineThreshold) {
          currentLineEntries.push(entry);
        } else {
          flushLine();
          currentLineEntries.push(entry);
        }
      }
      flushLine();

      results.push({ pageNumber, paragraphs });
    }

    return results;
  } finally {
    await destroyPdfDocument(pdfDoc);
  }
}

/**
 * 纯前端浏览器导出服务实现（实现完整 IExportService：PDF / 图片 / TXT / DOCX）
 */
export class LocalBrowserExportService implements IExportService {
  readonly providerName = 'local-browser-full';

  async exportToPdf(
    source: ExportSourceInput,
    options?: PdfExportOptions,
  ): Promise<ExportResult> {
    const synthesized = await synthesizeEditedPdf(source, {
      signal: options?.signal,
      onProgress: options?.onProgress,
    });

    const baseName = getBaseFileName(source.meta.fileName, options?.fileName);
    const fileName = options?.fileName
      ? `${baseName}.pdf`
      : `${baseName}-edited.pdf`;
    const blob = new Blob([new Uint8Array(synthesized.bytes)], {
      type: 'application/pdf',
    });

    options?.onProgress?.({
      stage: 'completed',
      progress: 100,
      message: '导出完成',
    });

    return {
      format: 'pdf',
      fileName,
      mimeType: 'application/pdf',
      pageCount: synthesized.pageCount,
      blob,
      generatedBy: 'local',
      warnings: synthesized.warnings.length > 0 ? synthesized.warnings : undefined,
      unsupportedChars:
        synthesized.unsupportedChars.length > 0
          ? synthesized.unsupportedChars
          : undefined,
    };
  }

  async exportToImages(
    source: ExportSourceInput,
    options?: ImageExportOptions,
  ): Promise<ExportResult> {
    const onProgress = options?.onProgress;
    const format = options?.imageFormat === 'jpeg' ? 'jpeg' : 'png';
    const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const ext = format === 'jpeg' ? 'jpg' : 'png';
    const scale = options?.scale ?? (options?.dpi ? options.dpi / 72 : 1.5);
    const quality = options?.quality ?? (format === 'jpeg' ? 0.92 : undefined);

    const hasEdits = (source.editState?.textEdits?.length ?? 0) > 0;
    let warnings: string[] = [];
    let unsupportedChars: string[] = [];
    let pdfSourceBytes: ArrayBuffer | Uint8Array = source.originalPdfBytes;

    // 编辑态同步：存在修改时先合成最新 PDF 再渲染为图片，确保所改即所得
    if (hasEdits) {
      const synthesized = await synthesizeEditedPdf(source, {
        signal: options?.signal,
        onProgress: (p) =>
          onProgress?.({
            ...p,
            progress: Math.round(p.progress * 0.35),
          }),
      });
      pdfSourceBytes = synthesized.bytes;
      warnings = synthesized.warnings;
      unsupportedChars = synthesized.unsupportedChars;
    } else {
      onProgress?.({
        stage: 'preparing',
        progress: 15,
        message: '正在准备渲染页面...',
      });
    }

    const pdfDoc = await loadPdfDocumentFromBytes(pdfSourceBytes);
    const baseName = getBaseFileName(source.meta.fileName, options?.fileName);

    try {
      const targetPages = resolveTargetPages(pdfDoc.numPages, options?.pageRange);
      const shouldZip = Boolean(options?.bundleAsZip) || targetPages.length > 1;
      const canvas = document.createElement('canvas');

      if (!shouldZip) {
        const pageNum = targetPages[0];
        onProgress?.({
          stage: 'processing',
          progress: 65,
          currentPage: pageNum,
          totalPages: 1,
          message: `正在渲染第 ${pageNum} 页图片...`,
        });

        await renderPageToCanvas(pdfDoc, pageNum, canvas, {
          scale,
          dpr: 1,
        }).promise;
        const blob = await canvasToBlob(canvas, mimeType, quality);

        onProgress?.({
          stage: 'completed',
          progress: 100,
          message: '图片导出完成',
        });

        return {
          format: 'images',
          fileName: `${baseName}-p${pageNum}.${ext}`,
          mimeType,
          pageCount: 1,
          blob,
          generatedBy: 'local',
          warnings: warnings.length > 0 ? warnings : undefined,
          unsupportedChars:
            unsupportedChars.length > 0 ? unsupportedChars : undefined,
        };
      }

      // 动态按需加载 JSZip，不阻塞首屏
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const padWidth = String(pdfDoc.numPages).length;

      for (let idx = 0; idx < targetPages.length; idx += 1) {
        const pageNum = targetPages[idx];
        onProgress?.({
          stage: 'processing',
          progress: Math.round(35 + ((idx + 1) / targetPages.length) * 45),
          currentPage: pageNum,
          totalPages: targetPages.length,
          message: `正在渲染第 ${idx + 1}/${targetPages.length} 页图片...`,
        });

        await renderPageToCanvas(pdfDoc, pageNum, canvas, {
          scale,
          dpr: 1,
        }).promise;
        const pageBlob = await canvasToBlob(canvas, mimeType, quality);
        const pageFileName = `${baseName}-p${String(pageNum).padStart(padWidth, '0')}.${ext}`;
        zip.file(pageFileName, pageBlob);
      }

      onProgress?.({
        stage: 'packaging',
        progress: 90,
        message: '正在打包 ZIP 压缩包...',
      });

      const zipBlob = await zip.generateAsync({ type: 'blob' });

      onProgress?.({
        stage: 'completed',
        progress: 100,
        message: '图片打包完成',
      });

      return {
        format: 'images',
        fileName: `${baseName}-images.zip`,
        mimeType: 'application/zip',
        pageCount: targetPages.length,
        blob: zipBlob,
        generatedBy: 'local',
        warnings: warnings.length > 0 ? warnings : undefined,
        unsupportedChars:
          unsupportedChars.length > 0 ? unsupportedChars : undefined,
      };
    } finally {
      await destroyPdfDocument(pdfDoc);
    }
  }

  async exportToText(
    source: ExportSourceInput,
    options?: TextExportOptions,
  ): Promise<ExportResult> {
    const pages = await extractSyncedPagesParagraphs(
      source,
      options?.pageRange,
      options?.onProgress,
    );

    options?.onProgress?.({
      stage: 'packaging',
      progress: 90,
      message: '正在生成纯文本文件...',
    });

    const includePageBreaks = options?.includePageBreaks ?? true;
    const sections = pages.map((page) => {
      const body = page.paragraphs.join('\n');
      return includePageBreaks
        ? `--- 第 ${page.pageNumber} 页 ---\n${body}`
        : body;
    });

    const fullText = sections.join('\n\n');
    const baseName = getBaseFileName(source.meta.fileName, options?.fileName);
    const blob = new Blob([fullText], {
      type: 'text/plain;charset=utf-8',
    });

    options?.onProgress?.({
      stage: 'completed',
      progress: 100,
      message: '纯文本导出完成',
    });

    return {
      format: 'text',
      fileName: `${baseName}.txt`,
      mimeType: 'text/plain;charset=utf-8',
      pageCount: pages.length,
      blob,
      generatedBy: 'local',
    };
  }

  async exportToDocx(
    source: ExportSourceInput,
    options?: DocxExportOptions,
  ): Promise<ExportResult> {
    const pages = await extractSyncedPagesParagraphs(
      source,
      options?.pageRange,
      options?.onProgress,
    );

    options?.onProgress?.({
      stage: 'packaging',
      progress: 85,
      message: '正在生成 Word (.docx) 文档...',
    });

    // 动态按需加载 docx，保持首屏体积精简
    const { Document, HeadingLevel, PageBreak, Packer, Paragraph, TextRun } =
      await import('docx');

    const children: InstanceType<typeof Paragraph>[] = [];

    pages.forEach((page, pageIndex) => {
      if (pageIndex > 0) {
        children.push(
          new Paragraph({
            children: [new PageBreak()],
          }),
        );
      }

      if (pages.length > 1) {
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_3,
            spacing: { after: 160 },
            children: [
              new TextRun({
                text: `第 ${page.pageNumber} 页`,
                font: 'Microsoft YaHei',
                color: '64748B',
              }),
            ],
          }),
        );
      }

      if (page.paragraphs.length === 0) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: '',
                font: 'Microsoft YaHei',
              }),
            ],
          }),
        );
        return;
      }

      for (const text of page.paragraphs) {
        children.push(
          new Paragraph({
            spacing: { after: 120, line: 300 },
            children: [
              new TextRun({
                text,
                font: 'Microsoft YaHei',
                size: 22, // 11pt (half-points)
              }),
            ],
          }),
        );
      }
    });

    const wordDoc = new Document({
      creator: 'PDF Studio',
      title: source.meta.title ?? getBaseFileName(source.meta.fileName),
      sections: [
        {
          properties: {},
          children,
        },
      ],
    });

    const blob = await Packer.toBlob(wordDoc);
    const baseName = getBaseFileName(source.meta.fileName, options?.fileName);

    options?.onProgress?.({
      stage: 'completed',
      progress: 100,
      message: 'Word 导出完成',
    });

    return {
      format: 'docx',
      fileName: `${baseName}.docx`,
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      pageCount: pages.length,
      blob,
      generatedBy: 'local',
      warnings: [
        '纯前端 Word 导出仅保留文字内容，复杂表格与原版式可能存在偏差。',
      ],
    };
  }
}

/**
 * 导出服务工厂函数。
 * 未来切换到后端导出 API 时仅需在此返回 RemoteApiExportService 适配器，业务层无需改动。
 */
export function createExportService(
  config: ExportServiceConfig = {},
): IExportService {
  const mode = config.mode ?? 'local-browser';

  switch (mode) {
    case 'local-browser':
    case 'local-placeholder':
    case 'remote-api':
    default:
      return new LocalBrowserExportService();
  }
}

/** 默认导出的服务实例 */
export const exportService: IExportService = createExportService({
  mode: 'local-browser',
});
