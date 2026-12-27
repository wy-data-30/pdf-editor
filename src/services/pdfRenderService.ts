import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  LoadedPdfSession,
  PdfAppError,
  PdfDocumentMeta,
  PdfPageDimensions,
  PdfPageTextContent,
  PdfTextBlock,
  PdfTextItem,
} from '../types/pdf';

// 通过 Vite 标准的 ?url 静态导入绑定本地 pdfjs-dist Worker，确保开发环境与 GitHub Pages 子路径打包均正常
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/** 单边最大物理像素上限，防止超高缩放 + 高 DPR 下触发浏览器 Canvas 显存限制 */
const MAX_CANVAS_SIDE_PX = 8192;

/**
 * 基于当前页面基路径解析相对静态资源路径（兼容本地 dev 与 GitHub Pages 仓库子路径部署）
 */
function resolveRelativeAssetUrl(relativePath: string): string {
  if (typeof document !== 'undefined' && document.baseURI) {
    return new URL(relativePath, document.baseURI).href;
  }
  return relativePath;
}

export class PdfServiceError extends Error implements PdfAppError {
  readonly code: PdfAppError['code'];
  readonly title: string;
  readonly cause?: unknown;

  constructor(error: PdfAppError) {
    super(error.message);
    this.name = 'PdfServiceError';
    this.code = error.code;
    this.title = error.title;
    this.cause = error.cause;
  }
}

export interface RenderPageOptions {
  scale: number;
  rotation?: number;
  /** 默认取 window.devicePixelRatio */
  dpr?: number;
}

export interface CancellableRenderHandle {
  promise: Promise<PdfPageDimensions>;
  cancel: () => void;
}

/**
 * 校验文件头部是否包含标准 PDF 魔数 "%PDF-"（规范允许前 1024 字节内出现）
 */
function hasPdfSignature(bytes: Uint8Array): boolean {
  const headerLength = Math.min(bytes.length, 1024);
  const signature = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

  for (let i = 0; i <= headerLength - signature.length; i += 1) {
    let matched = true;
    for (let j = 0; j < signature.length; j += 1) {
      if (bytes[i + j] !== signature[j]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return true;
    }
  }
  return false;
}

/**
 * 将 pdfjs-dist 或底层异常规范化为中文 PdfServiceError
 */
export function normalizePdfError(error: unknown): PdfServiceError {
  if (error instanceof PdfServiceError) {
    return error;
  }

  const errObj = error as { name?: string; message?: string } | null;
  const errName = errObj?.name ?? '';
  const errMessage = errObj?.message ?? '';

  if (errName === 'PasswordException' || /password/i.test(errMessage)) {
    return new PdfServiceError({
      code: 'ENCRYPTED_PDF',
      title: '无法打开加密 PDF',
      message: '该文档受密码保护或已加密。当前版本暂不支持密码解密，请先解除文档密码后再试。',
      cause: error,
    });
  }

  if (
    errName === 'InvalidPDFException' ||
    errName === 'FormatError' ||
    errName === 'MissingPDFException' ||
    /invalid pdf/i.test(errMessage)
  ) {
    return new PdfServiceError({
      code: 'CORRUPTED_PDF',
      title: 'PDF 文件损坏或格式异常',
      message: '无法解析该 PDF 文件的内部结构，文件可能已损坏、下载不完整或并非标准 PDF。',
      cause: error,
    });
  }

  return new PdfServiceError({
    code: 'UNKNOWN_ERROR',
    title: '文档加载失败',
    message: errMessage
      ? `解析 PDF 时发生异常：${errMessage}`
      : '解析 PDF 时发生未知错误，请重试或更换文件。',
    cause: error,
  });
}

function isRenderingCancelledError(error: unknown): boolean {
  const errObj = error as { name?: string } | null;
  return errObj?.name === 'RenderingCancelledException';
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : undefined;
}

/**
 * 纯本地加载用户上传的 PDF 文件（仅在浏览器内存中读取，不发送任何网络请求）
 */
export async function loadPdfFromFile(file: File): Promise<LoadedPdfSession> {
  const hasPdfExt = file.name.toLowerCase().endsWith('.pdf');
  const hasPdfMime =
    file.type === 'application/pdf' ||
    file.type === 'application/x-pdf' ||
    file.type === '';

  if (!hasPdfExt && !hasPdfMime) {
    throw new PdfServiceError({
      code: 'INVALID_FILE_TYPE',
      title: '不支持的文件格式',
      message: `文件 “${file.name}” 不是 PDF 格式，请选择扩展名为 .pdf 的文件。`,
    });
  }

  if (file.size === 0) {
    throw new PdfServiceError({
      code: 'CORRUPTED_PDF',
      title: '文件内容为空',
      message: `文件 “${file.name}” 大小为 0 字节，无法作为 PDF 打开。`,
    });
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch (error) {
    throw new PdfServiceError({
      code: 'UNKNOWN_ERROR',
      title: '读取本地文件失败',
      message: '浏览器无法读取所选文件，请确认文件未被占用并重新选择。',
      cause: error,
    });
  }

  const headerProbe = new Uint8Array(buffer);
  if (!hasPdfSignature(headerProbe)) {
    throw new PdfServiceError({
      code: 'INVALID_FILE_TYPE',
      title: '非有效 PDF 文件',
      message: `文件 “${file.name}” 缺少标准 PDF 文件头标识（%PDF-），请确认文件格式正确。`,
    });
  }

  // 独立保留一份原始未分离的 ArrayBuffer 副本，避免被 Worker 转移导致后续导出失败
  const originalPdfBytes = buffer.slice(0);
  const workerData = new Uint8Array(buffer.slice(0));

  const loadingTask = pdfjsLib.getDocument({
    data: workerData,
    // 配置本地相对路径 cMaps，保障 CJK/中文 PDF 渲染不缺字
    cMapUrl: resolveRelativeAssetUrl('./cmaps/'),
    cMapPacked: true,
    // 禁用不必要的外链脚本求值，确保纯本地安全运行
    isEvalSupported: false,
  });

  try {
    const doc = await loadingTask.promise;

    if (doc.numPages <= 0) {
      await doc.destroy();
      throw new PdfServiceError({
        code: 'EMPTY_DOCUMENT',
        title: '空白 PDF 文档',
        message: '该 PDF 文档不包含任何可渲染页面。',
      });
    }

    const [firstPageDimensions, metadataResult] = await Promise.all([
      getPageDimensions(doc, 1),
      doc.getMetadata().catch(() => null),
    ]);

    const info = (metadataResult?.info ?? {}) as Record<string, unknown>;
    const meta: PdfDocumentMeta = {
      fileName: file.name,
      fileSize: file.size,
      numPages: doc.numPages,
      title: readOptionalString(info.Title),
      author: readOptionalString(info.Author),
      subject: readOptionalString(info.Subject),
      creator: readOptionalString(info.Creator),
      loadedAt: Date.now(),
    };

    return {
      doc,
      file,
      originalPdfBytes,
      meta,
      firstPageDimensions,
    };
  } catch (error) {
    await loadingTask.destroy().catch(() => undefined);
    throw normalizePdfError(error);
  }
}

/**
 * 从二进制数据创建临时 PDFDocumentProxy（供多格式导出服务基于最新修改后的 PDF 渲染图片或提取文本）
 */
export async function loadPdfDocumentFromBytes(
  bytes: ArrayBuffer | Uint8Array,
): Promise<PDFDocumentProxy> {
  const dataCopy =
    bytes instanceof Uint8Array
      ? new Uint8Array(bytes.slice(0))
      : new Uint8Array(bytes.slice(0));

  const loadingTask = pdfjsLib.getDocument({
    data: dataCopy,
    cMapUrl: resolveRelativeAssetUrl('./cmaps/'),
    cMapPacked: true,
    isEvalSupported: false,
  });

  try {
    return await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy().catch(() => undefined);
    throw normalizePdfError(error);
  }
}

/**
 * 释放 PDFDocumentProxy 占用的 Worker 与内存资源
 */
export async function destroyPdfDocument(
  doc: PDFDocumentProxy | null | undefined,
): Promise<void> {
  if (!doc) return;
  try {
    await doc.destroy();
  } catch {
    // 忽略销毁期间的竞态异常
  }
}

/**
 * 获取指定页在 1.0 缩放下的原始尺寸信息（单位 pt）
 */
export async function getPageDimensions(
  doc: PDFDocumentProxy,
  pageNumber: number,
): Promise<PdfPageDimensions> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  return {
    pageNumber,
    width: viewport.width,
    height: viewport.height,
    rotation: viewport.rotation,
  };
}

/**
 * 高清渲染单页 PDF 到 Canvas（严格适配 window.devicePixelRatio，并支持快速取消）
 */
export function renderPageToCanvas(
  doc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  options: RenderPageOptions,
): CancellableRenderHandle {
  let cancelled = false;
  let activeRenderTask: RenderTask | null = null;

  const cancel = () => {
    cancelled = true;
    if (activeRenderTask) {
      activeRenderTask.cancel();
      activeRenderTask = null;
    }
  };

  const promise = (async (): Promise<PdfPageDimensions> => {
    const page = await doc.getPage(pageNumber);
    if (cancelled) {
      const baseVp = page.getViewport({ scale: 1 });
      return {
        pageNumber,
        width: baseVp.width,
        height: baseVp.height,
        rotation: baseVp.rotation,
      };
    }

    const baseViewport = page.getViewport({
      scale: 1,
      rotation: options.rotation,
    });
    const viewport = page.getViewport({
      scale: options.scale,
      rotation: options.rotation,
    });

    const requestedDpr = Math.max(
      options.dpr ??
        (typeof window !== 'undefined' ? window.devicePixelRatio : 1) ??
        1,
      1,
    );
    const maxAllowedDpr = Math.min(
      MAX_CANVAS_SIDE_PX / Math.max(viewport.width, 1),
      MAX_CANVAS_SIDE_PX / Math.max(viewport.height, 1),
    );
    const effectiveDpr = Math.max(1, Math.min(requestedDpr, maxAllowedDpr));

    const outputWidth = Math.max(1, Math.floor(viewport.width * effectiveDpr));
    const outputHeight = Math.max(1, Math.floor(viewport.height * effectiveDpr));

    const context = canvas.getContext('2d', {
      alpha: false,
      willReadFrequently: true,
    });
    if (!context) {
      throw new PdfServiceError({
        code: 'RENDER_ERROR',
        title: '画布初始化失败',
        message: '浏览器无法创建 Canvas 2D 渲染上下文。',
      });
    }

    // 物理像素按 DPR 放大，CSS 尺寸保持逻辑像素，确保高分屏下文字锐利不模糊
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;

    // 使用白色纸张底色清屏，避免透明 PDF 页面出现黑色背景
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, outputWidth, outputHeight);
    context.restore();

    const transform =
      effectiveDpr !== 1
        ? [effectiveDpr, 0, 0, effectiveDpr, 0, 0]
        : undefined;

    activeRenderTask = page.render({
      canvasContext: context,
      viewport,
      transform,
    });

    try {
      await activeRenderTask.promise;
    } catch (error) {
      if (cancelled || isRenderingCancelledError(error)) {
        return {
          pageNumber,
          width: baseViewport.width,
          height: baseViewport.height,
          rotation: baseViewport.rotation,
        };
      }
      throw new PdfServiceError({
        code: 'RENDER_ERROR',
        title: `第 ${pageNumber} 页渲染失败`,
        message: '渲染当前 PDF 页面时发生错误，请尝试重新加载文档。',
        cause: error,
      });
    } finally {
      activeRenderTask = null;
    }

    return {
      pageNumber,
      width: baseViewport.width,
      height: baseViewport.height,
      rotation: baseViewport.rotation,
    };
  })();

  return { promise, cancel };
}

/**
 * 按目标宽度渲染左侧导航缩略图（同样适配高分屏 DPR）
 */
export function renderThumbnailToCanvas(
  doc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  targetWidth = 148,
): CancellableRenderHandle {
  let cancelled = false;
  let innerHandle: CancellableRenderHandle | null = null;

  const cancel = () => {
    cancelled = true;
    innerHandle?.cancel();
  };

  const promise = (async (): Promise<PdfPageDimensions> => {
    const dims = await getPageDimensions(doc, pageNumber);
    if (cancelled) {
      return dims;
    }
    const scale = targetWidth / Math.max(dims.width, 1);
    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      2,
    );
    innerHandle = renderPageToCanvas(doc, pageNumber, canvas, { scale, dpr });
    return innerHandle.promise;
  })();

  return { promise, cancel };
}

function isPdfTextItem(item: unknown): item is TextItem {
  return (
    typeof item === 'object' &&
    item !== null &&
    'str' in item &&
    'transform' in item
  );
}

/**
 * 提取指定页的原始文本层项及坐标信息
 */
export async function extractPageTextWithCoordinates(
  doc: PDFDocumentProxy,
  pageNumber: number,
  scale = 1,
): Promise<PdfPageTextContent> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const textContent = await page.getTextContent();

  const items: PdfTextItem[] = [];
  const textParts: string[] = [];

  textContent.items.forEach((rawItem, index) => {
    if (!isPdfTextItem(rawItem)) {
      return;
    }

    const tx = pdfjsLib.Util.transform(viewport.transform, rawItem.transform);
    const fontHeight =
      Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 12 * scale;
    const width = Math.max(rawItem.width * scale, 0);
    const height = rawItem.height > 0 ? rawItem.height * scale : fontHeight;
    // PDF.js 文本 transform 的 ty 位于基线，向上回退约 0.85 * height 贴合文字字形上边界
    const x = tx[4];
    const y = tx[5] - height * 0.86;

    const safeViewportWidth = Math.max(viewport.width, 1);
    const safeViewportHeight = Math.max(viewport.height, 1);

    items.push({
      id: `p${pageNumber}-t${index}`,
      text: rawItem.str,
      x,
      y,
      width,
      height,
      normalizedX: x / safeViewportWidth,
      normalizedY: y / safeViewportHeight,
      normalizedWidth: width / safeViewportWidth,
      normalizedHeight: height / safeViewportHeight,
      fontSize: fontHeight,
      fontName: rawItem.fontName,
      hasEOL: Boolean(rawItem.hasEOL),
      transform: Array.from(tx),
    });

    textParts.push(rawItem.str);
    if (rawItem.hasEOL) {
      textParts.push('\n');
    }
  });

  return {
    pageNumber,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    scale,
    items,
    fullText: textParts.join(''),
  };
}

/**
 * 提取面向“遮盖改字”交互的页面文本块（统一使用 PDF 原始未缩放 pt 坐标）
 * 自动将同一行内紧密相邻的文本片段合并为自然的词句/行块，提升点击选区体验。
 */
export async function extractPageTextBlocks(
  doc: PDFDocumentProxy,
  pageNumber: number,
): Promise<PdfTextBlock[]> {
  const content = await extractPageTextWithCoordinates(doc, pageNumber, 1);
  const pageW = content.viewportWidth;
  const pageH = content.viewportHeight;

  interface MutableGroup {
    text: string;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    fontSize: number;
    lastHasEOL: boolean;
  }

  const groups: MutableGroup[] = [];

  for (const item of content.items) {
    if (!item.text || item.text.trim().length === 0) {
      if (groups.length > 0 && item.hasEOL) {
        groups[groups.length - 1].lastHasEOL = true;
      }
      continue;
    }

    const itemRight = item.x + Math.max(item.width, item.fontSize * 0.5);
    const itemBottom = item.y + Math.max(item.height, item.fontSize);

    const prev = groups[groups.length - 1];
    if (prev && !prev.lastHasEOL) {
      const refSize = Math.max(prev.fontSize, item.fontSize, 8);
      const prevCenterY = (prev.minY + prev.maxY) / 2;
      const itemCenterY = (item.y + itemBottom) / 2;
      const sameLine = Math.abs(prevCenterY - itemCenterY) <= refSize * 0.45;
      const similarSize = Math.abs(prev.fontSize - item.fontSize) <= refSize * 0.35;
      const gap = item.x - prev.maxX;
      const adjacent = gap >= -refSize * 0.5 && gap <= refSize * 1.1;

      if (sameLine && similarSize && adjacent) {
        const needsSpace = gap > refSize * 0.22 && !prev.text.endsWith(' ');
        prev.text += (needsSpace ? ' ' : '') + item.text;
        prev.minX = Math.min(prev.minX, item.x);
        prev.minY = Math.min(prev.minY, item.y);
        prev.maxX = Math.max(prev.maxX, itemRight);
        prev.maxY = Math.max(prev.maxY, itemBottom);
        prev.fontSize = (prev.fontSize + item.fontSize) / 2;
        prev.lastHasEOL = item.hasEOL;
        continue;
      }
    }

    groups.push({
      text: item.text,
      minX: item.x,
      minY: item.y,
      maxX: itemRight,
      maxY: itemBottom,
      fontSize: item.fontSize,
      lastHasEOL: item.hasEOL,
    });
  }

  return groups.map((group, index) => {
    // 适当留出微小外扩边距（pt），让遮罩能完整盖住原字形的上下延展部分
    const padX = 2;
    const padTop = 1.5;
    const padBottom = Math.max(2.5, group.fontSize * 0.22);

    const x = Math.max(0, group.minX - padX);
    const y = Math.max(0, group.minY - padTop);
    const maxX = Math.min(pageW, group.maxX + padX * 2);
    const maxY = Math.min(pageH, group.maxY + padBottom);

    return {
      id: `p${pageNumber}-block-${index}`,
      pageNumber,
      text: group.text.trim(),
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      width: Number(Math.max(maxX - x, 18).toFixed(2)),
      height: Number(Math.max(maxY - y, group.fontSize * 1.25).toFixed(2)),
      fontSize: Number(Math.min(Math.max(group.fontSize, 6), 72).toFixed(1)),
    };
  });
}
