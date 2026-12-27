import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { EditPropertyPanel } from './components/EditPropertyPanel';
import {
  PdfCanvasView,
  type ParagraphSelectionPayload,
} from './components/PdfCanvasView';
import { ThumbnailSidebar } from './components/ThumbnailSidebar';
import { Toolbar, type ImageExportRequest } from './components/Toolbar';
import { UploadDropzone } from './components/UploadDropzone';
import { exportService, triggerBlobDownload } from './services/exportService';
import {
  destroyPdfDocument,
  loadPdfFromFile,
  normalizePdfError,
} from './services/pdfRenderService';
import {
  DEFAULT_LINE_HEIGHT_RATIO,
  DEFAULT_PADDING_X,
  measureBrowserTextWidth,
} from './utils/textLayout';
import type {
  ExportResult,
  ExportSourceInput,
  LoadedPdfSession,
  PdfAppError,
  PdfPageDimensions,
  PdfTextBlock,
  TextEditToolMode,
  TextOverlayEdit,
  ZoomMode,
} from './types/pdf';

const MIN_SCALE = 0.25;
const MAX_SCALE = 4.0;
const ZOOM_STEPS = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0];

function getNextZoomInScale(current: number): number {
  const next = ZOOM_STEPS.find((step) => step > current + 0.02);
  return next ?? MAX_SCALE;
}

function getNextZoomOutScale(current: number): number {
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i -= 1) {
    if (ZOOM_STEPS[i] < current - 0.02) {
      return ZOOM_STEPS[i];
    }
  }
  return MIN_SCALE;
}

function createEditId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `edit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function App() {
  const [session, setSession] = useState<LoadedPdfSession | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<PdfAppError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [exportWarnings, setExportWarnings] = useState<string[]>([]);

  const [currentPage, setCurrentPage] = useState(1);
  const [currentPageDims, setCurrentPageDims] =
    useState<PdfPageDimensions | null>(null);
  const [scale, setScale] = useState(1);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit-width');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  // Phase 2 编辑与导出状态
  const [isEditMode, setIsEditMode] = useState(false);
  const [editToolMode, setEditToolMode] = useState<TextEditToolMode>('single');
  const [textEdits, setTextEdits] = useState<TextOverlayEdit[]>([]);
  const [selectedEditId, setSelectedEditId] = useState<string | null>(null);
  const [isEyedropperActive, setIsEyedropperActive] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatusText, setExportStatusText] = useState<string | null>(null);

  const activeDocRef = useRef(session?.doc ?? null);
  activeDocRef.current = session?.doc ?? null;

  // 卸载时销毁 PDFDocumentProxy 防止内存泄漏
  useEffect(() => {
    return () => {
      void destroyPdfDocument(activeDocRef.current);
    };
  }, []);

  // 自动关闭成功通知条
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const currentPageEdits = useMemo(
    () => textEdits.filter((item) => item.pageNumber === currentPage),
    [textEdits, currentPage],
  );

  const selectedEdit = useMemo(
    () =>
      currentPageEdits.find((item) => item.id === selectedEditId) ?? null,
    [currentPageEdits, selectedEditId],
  );

  const handleSelectFile = useCallback(async (file: File) => {
    setIsLoading(true);
    setError(null);
    setNotice(null);
    setExportWarnings([]);

    try {
      const nextSession = await loadPdfFromFile(file);
      const previousDoc = activeDocRef.current;

      setSession(nextSession);
      setCurrentPage(1);
      setCurrentPageDims(nextSession.firstPageDimensions);
      setZoomMode('fit-width');
      setTextEdits([]);
      setSelectedEditId(null);
      setIsEditMode(false);
      setEditToolMode('single');
      setIsEyedropperActive(false);

      if (previousDoc && previousDoc !== nextSession.doc) {
        void destroyPdfDocument(previousDoc);
      }
    } catch (err) {
      setError(normalizePdfError(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleCloseDocument = useCallback(() => {
    const previousDoc = activeDocRef.current;
    setSession(null);
    setCurrentPage(1);
    setCurrentPageDims(null);
    setScale(1);
    setZoomMode('fit-width');
    setTextEdits([]);
    setSelectedEditId(null);
    setIsEditMode(false);
    setIsEyedropperActive(false);
    setError(null);
    setNotice(null);
    setExportWarnings([]);

    if (previousDoc) {
      void destroyPdfDocument(previousDoc);
    }
  }, []);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      if (!session) return;
      const clamped = Math.min(Math.max(nextPage, 1), session.meta.numPages);
      setCurrentPage(clamped);
      setSelectedEditId(null);
      setIsEyedropperActive(false);
    },
    [session],
  );

  const handleZoomIn = useCallback(() => {
    setZoomMode('custom');
    setScale((prev) => getNextZoomInScale(prev));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoomMode('custom');
    setScale((prev) => getNextZoomOutScale(prev));
  }, []);

  const handleFitWidth = useCallback(() => {
    setZoomMode('fit-width');
  }, []);

  const handleFitWidthScaleChange = useCallback((computedScale: number) => {
    setScale((prev) =>
      Math.abs(prev - computedScale) > 0.005 ? computedScale : prev,
    );
  }, []);

  const handleRenderError = useCallback((renderError: PdfAppError) => {
    setError(renderError);
  }, []);

  const handleToggleEditMode = useCallback(() => {
    setIsEditMode((prev) => {
      const next = !prev;
      if (!next) {
        setSelectedEditId(null);
        setIsEyedropperActive(false);
      }
      return next;
    });
  }, []);

  // 点击已有文字区域 -> 在原坐标生成白色遮罩文本框并预填原文（记录向右自动扩展边界）
  const handleCreateCoverEdit = useCallback(
    (block: PdfTextBlock, maxAutoWidth: number) => {
      const now = Date.now();
      const newEdit: TextOverlayEdit = {
        id: createEditId(),
        pageNumber: currentPage,
        sourceType: 'cover',
        x: block.x,
        y: block.y,
        width: block.width,
        height: block.height,
        initialHeight: block.height,
        maxAutoWidth,
        text: block.text,
        originalText: block.text,
        fontSize: block.fontSize,
        lineHeight: DEFAULT_LINE_HEIGHT_RATIO,
        autoFitSingleLine: false,
        color: '#111827',
        backgroundColor: '#ffffff',
        createdAt: now,
        updatedAt: now,
      };
      setTextEdits((prev) => [...prev, newEdit]);
      setSelectedEditId(newEdit.id);
      setIsEyedropperActive(false);
    },
    [currentPage],
  );

  // 框选整段 -> 生成覆盖整个选区的多行段落文本框与统一遮罩，并自动沿用推断的行高
  const handleCreateParagraphEdit = useCallback(
    (payload: ParagraphSelectionPayload) => {
      const now = Date.now();
      const newEdit: TextOverlayEdit = {
        id: createEditId(),
        pageNumber: currentPage,
        sourceType: 'paragraph',
        x: payload.x,
        y: payload.y,
        width: payload.width,
        height: payload.height,
        initialHeight: payload.height,
        text: payload.text,
        originalText: payload.originalText,
        fontSize: payload.fontSize,
        lineHeight: payload.lineHeight,
        autoFitSingleLine: false,
        color: '#111827',
        backgroundColor: '#ffffff',
        createdAt: now,
        updatedAt: now,
      };
      setTextEdits((prev) => [...prev, newEdit]);
      setSelectedEditId(newEdit.id);
      setIsEyedropperActive(false);
    },
    [currentPage],
  );

  // 点击空白处 -> 自由添加新文本框（按 PDF 原始 pt 坐标存储）
  const handleCreateFreeEdit = useCallback(
    (
      xPt: number,
      yPt: number,
      customSize?: { width: number; height: number },
    ) => {
      const pageW = currentPageDims?.width ?? 595;
      const pageH = currentPageDims?.height ?? 842;
      const defaultWidth =
        customSize?.width ?? Math.min(220, Math.max(110, pageW * 0.38));
      const defaultHeight = customSize?.height ?? 28;

      const clampedX = Math.min(
        Math.max(0, xPt),
        Math.max(0, pageW - defaultWidth),
      );
      const clampedY = Math.min(
        Math.max(0, customSize ? yPt : yPt - defaultHeight / 2),
        Math.max(0, pageH - defaultHeight),
      );

      const now = Date.now();
      const newEdit: TextOverlayEdit = {
        id: createEditId(),
        pageNumber: currentPage,
        sourceType: 'free',
        x: Number(clampedX.toFixed(2)),
        y: Number(clampedY.toFixed(2)),
        width: Number(defaultWidth.toFixed(2)),
        height: Number(defaultHeight.toFixed(2)),
        initialHeight: Number(defaultHeight.toFixed(2)),
        text: '新文本',
        fontSize: 14,
        lineHeight: DEFAULT_LINE_HEIGHT_RATIO,
        autoFitSingleLine: false,
        color: '#111827',
        backgroundColor: '#ffffff',
        createdAt: now,
        updatedAt: now,
      };

      setTextEdits((prev) => [...prev, newEdit]);
      setSelectedEditId(newEdit.id);
      setIsEyedropperActive(false);
    },
    [currentPage, currentPageDims],
  );

  const handleUpdateEdit = useCallback(
    (id: string, patch: Partial<TextOverlayEdit>) => {
      setTextEdits((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;

          const next: TextOverlayEdit = {
            ...item,
            ...patch,
            updatedAt: Date.now(),
          };

          // 单行防重叠优化：当单行遮盖文字变长且右侧仍有可用空白时，优先向右扩展宽度以减少折行
          const textOrSizeChanged =
            patch.text !== undefined || patch.fontSize !== undefined;
          if (
            textOrSizeChanged &&
            patch.width === undefined &&
            next.sourceType === 'cover' &&
            !next.autoFitSingleLine &&
            !next.text.includes('\n') &&
            next.maxAutoWidth &&
            next.width < next.maxAutoWidth
          ) {
            const neededWidth =
              measureBrowserTextWidth(next.text, next.fontSize) +
              DEFAULT_PADDING_X * 2 +
              4;
            if (neededWidth > next.width) {
              next.width = Number(
                Math.min(next.maxAutoWidth, neededWidth).toFixed(2),
              );
            }
          }

          return next;
        }),
      );
    },
    [],
  );

  const handleDeleteEdit = useCallback((id: string) => {
    setTextEdits((prev) => prev.filter((item) => item.id !== id));
    setSelectedEditId((prev) => (prev === id ? null : prev));
    setIsEyedropperActive(false);
  }, []);

  const handlePickBackgroundColor = useCallback(
    (hexColor: string) => {
      if (selectedEditId) {
        handleUpdateEdit(selectedEditId, { backgroundColor: hexColor });
      }
      setIsEyedropperActive(false);
    },
    [selectedEditId, handleUpdateEdit],
  );

  const buildExportSource = useCallback((): ExportSourceInput | null => {
    if (!session) return null;
    return {
      file: session.file,
      originalPdfBytes: session.originalPdfBytes,
      meta: session.meta,
      editState: {
        textEdits,
        annotations: [],
        pageOperations: [],
        isDirty: textEdits.length > 0,
      },
    };
  }, [session, textEdits]);

  const runExportTask = useCallback(
    async (
      taskLabel: string,
      executor: (source: ExportSourceInput) => Promise<ExportResult>,
      buildSuccessMessage: (result: ExportResult) => string,
    ) => {
      const source = buildExportSource();
      if (!source || isExporting) return;

      setIsExporting(true);
      setError(null);
      setNotice(null);
      setExportWarnings([]);
      setExportStatusText('准备中...');

      try {
        const result = await executor(source);

        if (result.blob) {
          triggerBlobDownload(result.blob, result.fileName);
          setNotice(buildSuccessMessage(result));
        }
        if (result.warnings && result.warnings.length > 0) {
          setExportWarnings(result.warnings);
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : `${taskLabel}时发生未知错误`;
        setError({
          code: 'EXPORT_ERROR',
          title: `${taskLabel}失败`,
          message,
          cause: err,
        });
      } finally {
        setIsExporting(false);
        setExportStatusText(null);
      }
    },
    [buildExportSource, isExporting],
  );

  // 1. 导出新 PDF（含异常字符兜底与懒加载中文字体）
  const handleExportPdf = useCallback(async () => {
    await runExportTask(
      '导出 PDF',
      (source) =>
        exportService.exportToPdf(source, {
          onProgress: (progress) => {
            if (progress.stage === 'preparing') {
              setExportStatusText('加载字体...');
            } else if (progress.stage === 'processing') {
              setExportStatusText('写入修改...');
            } else if (progress.stage === 'packaging') {
              setExportStatusText('生成 PDF...');
            }
          },
        }),
      (result) =>
        `已成功导出 ${result.fileName}（包含 ${textEdits.length} 处文字修改）`,
    );
  }, [runExportTask, textEdits.length]);

  // 2. 导出图片（PNG / JPG，当前页单图或全部页面 ZIP）
  const handleExportImages = useCallback(
    async (request: ImageExportRequest) => {
      await runExportTask(
        '导出图片',
        (source) =>
          exportService.exportToImages(source, {
            imageFormat: request.imageFormat,
            scale: request.scale,
            pageRange: request.scope === 'current' ? [currentPage] : undefined,
            bundleAsZip: request.scope === 'all',
            onProgress: (progress) => {
              if (progress.stage === 'preparing') {
                setExportStatusText('准备渲染...');
              } else if (progress.stage === 'processing') {
                setExportStatusText(
                  progress.totalPages && progress.totalPages > 1
                    ? `渲染 ${progress.currentPage}/${progress.totalPages}...`
                    : '渲染图片...',
                );
              } else if (progress.stage === 'packaging') {
                setExportStatusText('打包 ZIP...');
              }
            },
          }),
        (result) =>
          `已成功导出 ${result.fileName}（${request.imageFormat.toUpperCase()} · ${request.scale}x · 共 ${result.pageCount} 页）`,
      );
    },
    [runExportTask, currentPage],
  );

  // 3. 导出纯文本 (.txt)
  const handleExportText = useCallback(async () => {
    await runExportTask(
      '导出纯文本',
      (source) =>
        exportService.exportToText(source, {
          includePageBreaks: true,
          onProgress: (progress) => {
            if (progress.stage === 'processing') {
              setExportStatusText('提取文本...');
            } else if (progress.stage === 'packaging') {
              setExportStatusText('生成 TXT...');
            }
          },
        }),
      (result) =>
        `已成功导出 ${result.fileName}（共提取 ${result.pageCount} 页文本）`,
    );
  }, [runExportTask]);

  // 4. 导出基础 Word (.docx)
  const handleExportDocx = useCallback(async () => {
    await runExportTask(
      '导出 Word',
      (source) =>
        exportService.exportToDocx(source, {
          onProgress: (progress) => {
            if (progress.stage === 'processing') {
              setExportStatusText('提取内容...');
            } else if (progress.stage === 'packaging') {
              setExportStatusText('生成 Word...');
            }
          },
        }),
      (result) =>
        `已成功导出 ${result.fileName}（共 ${result.pageCount} 页）`,
    );
  }, [runExportTask]);

  // 键盘快捷键：翻页、缩放、Esc 退出吸色/选区、Delete 删除选中文本框、方向键微调
  useEffect(() => {
    if (!session) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isFormField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (event.key === 'Escape') {
        if (isEyedropperActive) {
          event.preventDefault();
          setIsEyedropperActive(false);
          return;
        }
        if (selectedEditId) {
          event.preventDefault();
          setSelectedEditId(null);
          return;
        }
      }

      if (isFormField) {
        return;
      }

      if (event.ctrlKey || event.metaKey) {
        if (event.key === '=' || event.key === '+') {
          event.preventDefault();
          handleZoomIn();
        } else if (event.key === '-') {
          event.preventDefault();
          handleZoomOut();
        } else if (event.key === '0') {
          event.preventDefault();
          handleFitWidth();
        }
        return;
      }

      if (isEditMode && selectedEdit) {
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          handleDeleteEdit(selectedEdit.id);
          return;
        }

        const step = event.shiftKey ? 5 : 1;
        const maxW = currentPageDims?.width ?? 595;
        const maxH = currentPageDims?.height ?? 842;

        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          handleUpdateEdit(selectedEdit.id, {
            x: Math.max(0, Number((selectedEdit.x - step).toFixed(1))),
          });
          return;
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          handleUpdateEdit(selectedEdit.id, {
            x: Math.min(
              Math.max(0, maxW - selectedEdit.width),
              Number((selectedEdit.x + step).toFixed(1)),
            ),
          });
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          handleUpdateEdit(selectedEdit.id, {
            y: Math.max(0, Number((selectedEdit.y - step).toFixed(1))),
          });
          return;
        }
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          handleUpdateEdit(selectedEdit.id, {
            y: Math.min(
              Math.max(0, maxH - selectedEdit.height),
              Number((selectedEdit.y + step).toFixed(1)),
            ),
          });
          return;
        }
      }

      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        handlePageChange(currentPage - 1);
      } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        handlePageChange(currentPage + 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    session,
    currentPage,
    currentPageDims,
    isEditMode,
    isEyedropperActive,
    selectedEditId,
    selectedEdit,
    handlePageChange,
    handleZoomIn,
    handleZoomOut,
    handleFitWidth,
    handleDeleteEdit,
    handleUpdateEdit,
  ]);

  if (!session) {
    return (
      <UploadDropzone
        isLoading={isLoading}
        error={error}
        onSelectFile={handleSelectFile}
        onDismissError={() => setError(null)}
      />
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-100">
      <Toolbar
        meta={session.meta}
        currentPage={currentPage}
        scale={scale}
        minScale={MIN_SCALE}
        maxScale={MAX_SCALE}
        zoomMode={zoomMode}
        isSidebarOpen={isSidebarOpen}
        isEditMode={isEditMode}
        editToolMode={editToolMode}
        editCount={textEdits.length}
        isExporting={isExporting}
        exportStatusText={exportStatusText}
        onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
        onToggleEditMode={handleToggleEditMode}
        onChangeEditToolMode={setEditToolMode}
        onExportPdf={handleExportPdf}
        onExportImages={handleExportImages}
        onExportText={handleExportText}
        onExportDocx={handleExportDocx}
        onPageChange={handlePageChange}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onFitWidth={handleFitWidth}
        onSelectFile={handleSelectFile}
        onCloseDocument={handleCloseDocument}
      />

      {/* 错误提示条 */}
      {error && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span className="font-semibold">{error.title}：</span>
            <span>{error.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="关闭错误提示"
            className="rounded p-0.5 text-red-500 transition hover:bg-red-100 hover:text-red-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 导出成功提示条 */}
      {notice && !error && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="关闭提示"
            className="rounded p-0.5 text-emerald-600 transition hover:bg-emerald-100 hover:text-emerald-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 导出告警提示条（例如字体不支持的 Emoji/生僻字已替换、或 Word 纯前端版式说明） */}
      {exportWarnings.length > 0 && !error && (
        <div
          role="alert"
          data-testid="export-warning-banner"
          className="flex shrink-0 items-start justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="space-y-0.5">
              {exportWarnings.map((warningText, index) => (
                <p key={index}>{warningText}</p>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setExportWarnings([])}
            aria-label="关闭告警提示"
            className="rounded p-0.5 text-amber-600 transition hover:bg-amber-100 hover:text-amber-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ThumbnailSidebar
          doc={session.doc}
          numPages={session.meta.numPages}
          currentPage={currentPage}
          isOpen={isSidebarOpen}
          onSelectPage={handlePageChange}
        />

        <PdfCanvasView
          doc={session.doc}
          currentPage={currentPage}
          scale={scale}
          minScale={MIN_SCALE}
          maxScale={MAX_SCALE}
          zoomMode={zoomMode}
          isEditMode={isEditMode}
          editToolMode={editToolMode}
          isEyedropperActive={isEyedropperActive}
          pageEdits={currentPageEdits}
          selectedEditId={selectedEditId}
          onFitWidthScaleChange={handleFitWidthScaleChange}
          onPageDimensionsChange={setCurrentPageDims}
          onCreateCoverEdit={handleCreateCoverEdit}
          onCreateParagraphEdit={handleCreateParagraphEdit}
          onCreateFreeEdit={handleCreateFreeEdit}
          onSelectEdit={setSelectedEditId}
          onUpdateEdit={handleUpdateEdit}
          onPickBackgroundColor={handlePickBackgroundColor}
          onRenderError={handleRenderError}
          onDropFile={handleSelectFile}
        />

        {isEditMode && (
          <EditPropertyPanel
            currentPage={currentPage}
            pageDimensions={currentPageDims}
            pageEdits={currentPageEdits}
            totalEditCount={textEdits.length}
            selectedEdit={selectedEdit}
            editToolMode={editToolMode}
            isEyedropperActive={isEyedropperActive}
            onChangeEditToolMode={setEditToolMode}
            onSelectEdit={(id) => {
              setSelectedEditId(id);
              setIsEyedropperActive(false);
            }}
            onUpdateEdit={handleUpdateEdit}
            onDeleteEdit={handleDeleteEdit}
            onToggleEyedropper={() => setIsEyedropperActive((prev) => !prev)}
          />
        )}
      </div>
    </div>
  );
}

export default App;
