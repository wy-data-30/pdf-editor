import type { PDFDocumentProxy } from 'pdfjs-dist';

/**
 * 统一的 PDF 应用错误码
 */
export type PdfErrorCode =
  | 'INVALID_FILE_TYPE'
  | 'ENCRYPTED_PDF'
  | 'CORRUPTED_PDF'
  | 'EMPTY_DOCUMENT'
  | 'RENDER_ERROR'
  | 'EXPORT_ERROR'
  | 'UNKNOWN_ERROR';

/**
 * 面向 UI 展示的结构化错误信息
 */
export interface PdfAppError {
  code: PdfErrorCode;
  title: string;
  message: string;
  cause?: unknown;
}

/**
 * 单页基础尺寸信息（PDF 用户空间点，scale = 1.0，单位 pt）
 */
export interface PdfPageDimensions {
  pageNumber: number;
  width: number;
  height: number;
  rotation: number;
}

/**
 * 文档元信息
 */
export interface PdfDocumentMeta {
  fileName: string;
  fileSize: number;
  numPages: number;
  title?: string;
  author?: string;
  subject?: string;
  creator?: string;
  loadedAt: number;
}

/**
 * 缩放模式
 */
export type ZoomMode = 'fit-width' | 'custom';

/**
 * 文档加载状态
 */
export type PdfLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * 已加载的文档会话对象
 */
export interface LoadedPdfSession {
  doc: PDFDocumentProxy;
  file: File;
  /** 未被 PDF.js Worker 分离的原始 PDF 二进制副本，保障多次编辑与重复无损导出 */
  originalPdfBytes: ArrayBuffer;
  meta: PdfDocumentMeta;
  firstPageDimensions: PdfPageDimensions;
}

/**
 * 文本层单条文本项及坐标（同时保留像素坐标和 0~1 归一化坐标）
 */
export interface PdfTextItem {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  normalizedX: number;
  normalizedY: number;
  normalizedWidth: number;
  normalizedHeight: number;
  fontSize: number;
  fontName: string;
  hasEOL: boolean;
  transform: number[];
}

/**
 * 单页提取的文本层结果
 */
export interface PdfPageTextContent {
  pageNumber: number;
  viewportWidth: number;
  viewportHeight: number;
  scale: number;
  items: PdfTextItem[];
  fullText: string;
}

/**
 * 可点击编辑的页面原始文本块（严格使用 PDF 原始未缩放 pt 坐标，原点为页面左上角）
 */
export interface PdfTextBlock {
  id: string;
  pageNumber: number;
  text: string;
  /** 距离页面左边缘的距离（pt） */
  x: number;
  /** 距离页面顶部的距离（pt） */
  y: number;
  /** 文本块宽度（pt） */
  width: number;
  /** 文本块高度（pt） */
  height: number;
  /** 估算字号（pt） */
  fontSize: number;
}

/* ============================================================================
 * Phase 2：遮盖改字与自由文本叠加层数据结构
 * 所有几何尺寸统一使用“PDF 原始未缩放尺寸（单位 pt，左上角原点）”
 * 导出时统一按 pdfY = pageHeight - y - height 换算至 PDF 底部坐标系
 * ========================================================================== */

/** 编辑子模式：单行点选 vs 框选整段 */
export type TextEditToolMode = 'single' | 'paragraph';

export interface TextOverlayEdit {
  id: string;
  pageNumber: number;
  /** 'cover'：单行遮盖改字；'paragraph'：框选整段重排；'free'：空白处自由添加 */
  sourceType: 'cover' | 'paragraph' | 'free';
  /** 左上角 X 坐标（pt） */
  x: number;
  /** 左上角 Y 坐标（pt） */
  y: number;
  /** 宽度（pt） */
  width: number;
  /** 高度（pt） */
  height: number;
  /** 初始遮罩高度（pt），用于判断多行折行是否超出原行高/原段落高度 */
  initialHeight?: number;
  /** 单行向右自动扩展的上限宽度（pt，至页面右留白或同行下一文本块前） */
  maxAutoWidth?: number;
  /** 展示与写入的文字内容 */
  text: string;
  /** 字号（pt） */
  fontSize: number;
  /** 行高倍数（默认 1.25，框选整段时自动根据原段落行距推断） */
  lineHeight?: number;
  /** 单行字号自适应：文本超出框宽时自动按比例缩小字号以保持单行不折行 */
  autoFitSingleLine?: boolean;
  /** 字体颜色（#rrggbb） */
  color: string;
  /** 遮罩背景色（#rrggbb 或 'transparent'） */
  backgroundColor: string;
  /** 点击原文字或框选段落时记录原始文本，便于对照恢复 */
  originalText?: string;
  createdAt: number;
  updatedAt: number;
}

/* ============================================================================
 * 后续阶段预留：更多标注与页面操作数据结构
 * ========================================================================== */

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type AnnotationType =
  | 'text'
  | 'highlight'
  | 'draw'
  | 'image'
  | 'signature'
  | 'redaction';

export interface BaseAnnotation {
  id: string;
  pageNumber: number;
  type: AnnotationType;
  createdAt: number;
  updatedAt: number;
  opacity?: number;
}

export interface TextAnnotation extends BaseAnnotation {
  type: 'text';
  rect: NormalizedRect;
  content: string;
  fontSize: number;
  color: string;
  fontFamily?: string;
}

export interface HighlightAnnotation extends BaseAnnotation {
  type: 'highlight';
  rects: NormalizedRect[];
  color: string;
}

export interface DrawingAnnotation extends BaseAnnotation {
  type: 'draw';
  strokes: NormalizedPoint[][];
  strokeColor: string;
  strokeWidth: number;
}

export interface ImageAnnotation extends BaseAnnotation {
  type: 'image' | 'signature';
  rect: NormalizedRect;
  imageDataUrl: string;
}

export interface RedactionAnnotation extends BaseAnnotation {
  type: 'redaction';
  rect: NormalizedRect;
  fillColor: string;
}

export type PdfAnnotation =
  | TextAnnotation
  | HighlightAnnotation
  | DrawingAnnotation
  | ImageAnnotation
  | RedactionAnnotation;

export interface PageEditOperation {
  type: 'rotate' | 'delete' | 'reorder';
  pageNumber: number;
  rotationDelta?: 90 | 180 | 270;
  targetIndex?: number;
}

export interface DocumentEditState {
  textEdits: TextOverlayEdit[];
  annotations: PdfAnnotation[];
  pageOperations: PageEditOperation[];
  isDirty: boolean;
}

/* ============================================================================
 * 导出与格式转换服务数据结构（支持未来无缝切换为后端 API）
 * ========================================================================== */

export type ExportFormat = 'pdf' | 'images' | 'text' | 'docx';

export interface ExportProgress {
  stage: 'preparing' | 'processing' | 'packaging' | 'completed';
  /** 0 ~ 100 */
  progress: number;
  currentPage?: number;
  totalPages?: number;
  message?: string;
}

export interface ExportSourceInput {
  file: File;
  originalPdfBytes: ArrayBuffer;
  meta: PdfDocumentMeta;
  editState?: DocumentEditState;
}

export interface BaseExportOptions {
  fileName?: string;
  /** 指定导出的页码列表（1-based），为空则导出全部页面 */
  pageRange?: number[];
  onProgress?: (progress: ExportProgress) => void;
  signal?: AbortSignal;
}

export interface PdfExportOptions extends BaseExportOptions {
  flattenAnnotations?: boolean;
  compress?: boolean;
}

export interface ImageExportOptions extends BaseExportOptions {
  imageFormat?: 'png' | 'jpeg' | 'webp';
  quality?: number;
  dpi?: number;
  /** 导出清晰度倍率（如 1.5 表示标准 1.5x，2 表示高清 2x） */
  scale?: number;
  /** 是否强制打包为 ZIP（全部页面导出时使用） */
  bundleAsZip?: boolean;
}

export interface TextExportOptions extends BaseExportOptions {
  preserveLayout?: boolean;
  includePageBreaks?: boolean;
}

export interface DocxExportOptions extends BaseExportOptions {
  preserveLayout?: boolean;
  includeImages?: boolean;
}

export interface ExportResult {
  format: ExportFormat;
  fileName: string;
  mimeType: string;
  pageCount: number;
  blob?: Blob;
  /** 远程 API 模式可扩展返回下载地址 */
  downloadUrl?: string;
  generatedBy: 'local' | 'remote-api';
  /** 导出期间的非阻断告警（例如字体不支持的字符已自动替换） */
  warnings?: string[];
  /** 被过滤或替换的不支持字符清单 */
  unsupportedChars?: string[];
}

export interface IExportService {
  readonly providerName: string;
  exportToPdf(
    source: ExportSourceInput,
    options?: PdfExportOptions,
  ): Promise<ExportResult>;
  exportToImages(
    source: ExportSourceInput,
    options?: ImageExportOptions,
  ): Promise<ExportResult>;
  exportToText(
    source: ExportSourceInput,
    options?: TextExportOptions,
  ): Promise<ExportResult>;
  exportToDocx(
    source: ExportSourceInput,
    options?: DocxExportOptions,
  ): Promise<ExportResult>;
}
