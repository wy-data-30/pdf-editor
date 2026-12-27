import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  BoxSelect,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCode2,
  FileImage,
  FileText,
  FileType2,
  FolderOpen,
  Info,
  Loader2,
  Maximize2,
  MousePointerClick,
  PanelLeftClose,
  PanelLeftOpen,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PdfDocumentMeta, TextEditToolMode, ZoomMode } from '../types/pdf';

export interface ImageExportRequest {
  imageFormat: 'png' | 'jpeg';
  scale: 1.5 | 2;
  scope: 'current' | 'all';
}

interface ToolbarProps {
  meta: PdfDocumentMeta;
  currentPage: number;
  scale: number;
  minScale: number;
  maxScale: number;
  zoomMode: ZoomMode;
  isSidebarOpen: boolean;
  isEditMode: boolean;
  editToolMode: TextEditToolMode;
  editCount: number;
  isExporting: boolean;
  exportStatusText: string | null;
  onToggleSidebar: () => void;
  onToggleEditMode: () => void;
  onChangeEditToolMode: (mode: TextEditToolMode) => void;
  onExportPdf: () => void;
  onExportImages: (request: ImageExportRequest) => void;
  onExportText: () => void;
  onExportDocx: () => void;
  onPageChange: (page: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitWidth: () => void;
  onSelectFile: (file: File) => void;
  onCloseDocument: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function Toolbar({
  meta,
  currentPage,
  scale,
  minScale,
  maxScale,
  zoomMode,
  isSidebarOpen,
  isEditMode,
  editToolMode,
  editCount,
  isExporting,
  exportStatusText,
  onToggleSidebar,
  onToggleEditMode,
  onChangeEditToolMode,
  onExportPdf,
  onExportImages,
  onExportText,
  onExportDocx,
  onPageChange,
  onZoomIn,
  onZoomOut,
  onFitWidth,
  onSelectFile,
  onCloseDocument,
}: ToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const [pageInput, setPageInput] = useState(String(currentPage));
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [imageFormat, setImageFormat] = useState<'png' | 'jpeg'>('png');
  const [imageScale, setImageScale] = useState<1.5 | 2>(1.5);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // 点击外部或按 Esc 关闭导出下拉菜单
  useEffect(() => {
    if (!isExportMenuOpen) return;

    const handleMouseDown = (event: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(event.target as Node)
      ) {
        setIsExportMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsExportMenuOpen(false);
      }
    };

    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isExportMenuOpen]);

  const commitPageInput = () => {
    const parsed = Number.parseInt(pageInput.trim(), 10);
    if (Number.isNaN(parsed)) {
      setPageInput(String(currentPage));
      return;
    }
    const clamped = Math.min(Math.max(parsed, 1), meta.numPages);
    setPageInput(String(clamped));
    if (clamped !== currentPage) {
      onPageChange(clamped);
    }
  };

  const canGoPrev = currentPage > 1;
  const canGoNext = currentPage < meta.numPages;
  const canZoomOut = scale > minScale + 0.01;
  const canZoomIn = scale < maxScale - 0.01;
  const zoomPercent = Math.round(scale * 100);

  return (
    <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200/90 bg-white/95 px-3 backdrop-blur sm:px-4">
      {/* 左侧：侧边栏开关 + 文档信息 */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={isSidebarOpen ? '收起缩略图栏' : '展开缩略图栏'}
          aria-label={isSidebarOpen ? '收起缩略图栏' : '展开缩略图栏'}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
        >
          {isSidebarOpen ? (
            <PanelLeftClose className="h-4 w-4" />
          ) : (
            <PanelLeftOpen className="h-4 w-4" />
          )}
        </button>

        <div className="h-5 w-px shrink-0 bg-slate-200" />

        <div className="flex min-w-0 items-center gap-2">
          <div className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-600 sm:flex">
            <FileText className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p
              title={meta.fileName}
              className="truncate text-sm font-medium text-slate-800"
            >
              {meta.fileName}
            </p>
            <p className="hidden text-[11px] text-slate-400 lg:block">
              {formatFileSize(meta.fileSize)} · 共 {meta.numPages} 页
            </p>
          </div>
        </div>
      </div>

      {/* 中间：翻页、缩放与适应宽度 */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="flex items-center gap-1 rounded-lg border border-slate-200/90 bg-slate-50/80 px-1.5 py-1">
          <button
            type="button"
            disabled={!canGoPrev}
            onClick={() => onPageChange(currentPage - 1)}
            title="上一页 (←)"
            aria-label="上一页"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-700 transition hover:bg-white hover:shadow-xs disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:shadow-none"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-1 px-1 text-xs text-slate-600">
            <input
              type="text"
              inputMode="numeric"
              aria-label="当前页码"
              value={pageInput}
              onChange={(event) => {
                const onlyDigits = event.target.value.replace(/[^\d]/g, '');
                setPageInput(onlyDigits);
              }}
              onFocus={(event) => event.currentTarget.select()}
              onBlur={commitPageInput}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  commitPageInput();
                  event.currentTarget.blur();
                } else if (event.key === 'Escape') {
                  setPageInput(String(currentPage));
                  event.currentTarget.blur();
                }
              }}
              className="h-6 w-10 rounded border border-slate-200 bg-white px-1 text-center text-xs font-medium text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
            <span className="select-none text-slate-400">/</span>
            <span className="min-w-[1.25rem] select-none font-medium text-slate-600">
              {meta.numPages}
            </span>
          </div>

          <button
            type="button"
            disabled={!canGoNext}
            onClick={() => onPageChange(currentPage + 1)}
            title="下一页 (→)"
            aria-label="下一页"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-700 transition hover:bg-white hover:shadow-xs disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:shadow-none"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="hidden items-center gap-0.5 rounded-lg border border-slate-200/90 bg-slate-50/80 px-1 py-1 sm:flex">
          <button
            type="button"
            disabled={!canZoomOut}
            onClick={onZoomOut}
            title="缩小 (Ctrl -)"
            aria-label="缩小"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-700 transition hover:bg-white hover:shadow-xs disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ZoomOut className="h-4 w-4" />
          </button>

          <span
            className="min-w-[3rem] select-none text-center text-xs font-medium tabular-nums text-slate-700"
            title="当前缩放比例"
          >
            {zoomPercent}%
          </span>

          <button
            type="button"
            disabled={!canZoomIn}
            onClick={onZoomIn}
            title="放大 (Ctrl +)"
            aria-label="放大"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-700 transition hover:bg-white hover:shadow-xs disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={onFitWidth}
          title="适应宽度 (Ctrl 0)"
          className={[
            'hidden h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition md:inline-flex',
            zoomMode === 'fit-width'
              ? 'border-blue-200 bg-blue-50 text-blue-700'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
          ].join(' ')}
        >
          <Maximize2 className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">适应宽度</span>
        </button>
      </div>

      {/* 右侧：编辑文字开关、多格式导出下拉菜单与文件操作 */}
      <div className="flex flex-1 items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={onToggleEditMode}
          aria-pressed={isEditMode}
          title={
            isEditMode
              ? '退出编辑文字模式'
              : '开启编辑文字模式（遮盖改字 / 框选整段）'
          }
          className={[
            'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition',
            isEditMode
              ? 'border-blue-600 bg-blue-600 text-white shadow-xs hover:bg-blue-700'
              : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700',
          ].join(' ')}
        >
          <Type className="h-3.5 w-3.5" />
          <span>编辑文字</span>
          {editCount > 0 && (
            <span
              className={[
                'rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums',
                isEditMode
                  ? 'bg-white/20 text-white'
                  : 'bg-blue-100 text-blue-700',
              ].join(' ')}
            >
              {editCount}
            </span>
          )}
        </button>

        {isEditMode && (
          <div
            role="group"
            aria-label="编辑方式切换"
            className="inline-flex h-8 shrink-0 items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeEditToolMode('single')}
              title="点选单行改字或空白处新增"
              className={[
                'inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition',
                editToolMode === 'single'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900',
              ].join(' ')}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">单行</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeEditToolMode('paragraph')}
              title="拖拽框选多行文字，合并为自然重排的段落"
              className={[
                'inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition',
                editToolMode === 'paragraph'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900',
              ].join(' ')}
            >
              <BoxSelect className="h-3.5 w-3.5" />
              <span>框选整段</span>
            </button>
          </div>
        )}

        {/* 多格式导出下拉菜单 */}
        <div ref={exportMenuRef} className="relative shrink-0">
          <button
            type="button"
            disabled={isExporting}
            aria-haspopup="menu"
            aria-expanded={isExportMenuOpen}
            data-testid="export-menu-trigger"
            onClick={() => setIsExportMenuOpen((prev) => !prev)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 text-xs font-medium text-white shadow-xs transition hover:bg-blue-600 disabled:cursor-wait disabled:opacity-70"
          >
            {isExporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>{isExporting ? exportStatusText || '导出中...' : '导出'}</span>
            {!isExporting && (
              <ChevronDown
                className={[
                  'h-3.5 w-3.5 transition-transform',
                  isExportMenuOpen ? 'rotate-180' : '',
                ].join(' ')}
              />
            )}
          </button>

          {isExportMenuOpen && !isExporting && (
            <div
              role="menu"
              data-testid="export-dropdown-menu"
              className="absolute right-0 mt-2 w-76 origin-top-right rounded-xl border border-slate-200 bg-white p-2 shadow-xl ring-1 ring-slate-900/5"
            >
              {editCount > 0 && (
                <div className="mb-2 rounded-lg bg-blue-50/80 px-2.5 py-1.5 text-[11px] font-medium text-blue-700">
                  已同步当前 {editCount} 处文字修改，所有格式均基于最新内容导出
                </div>
              )}

              {/* 1. 导出为新 PDF */}
              <button
                type="button"
                role="menuitem"
                data-testid="export-option-pdf"
                onClick={() => {
                  setIsExportMenuOpen(false);
                  onExportPdf();
                }}
                className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-slate-100"
              >
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-red-50 text-red-600">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800">
                    导出为新 PDF (.pdf)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    将修改合成写入原 PDF 并下载
                  </p>
                </div>
              </button>

              <div className="my-2 h-px bg-slate-100" />

              {/* 2. 导出为图片 (PNG / JPG + 1.5x / 2x + 单页 / 全部 ZIP) */}
              <div className="rounded-lg bg-slate-50/90 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <FileImage className="h-3.5 w-3.5 text-emerald-600" />
                    <span>导出为图片</span>
                  </div>

                  {/* 格式与清晰度切换 */}
                  <div className="flex items-center gap-1">
                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[10px]">
                      <button
                        type="button"
                        data-testid="export-img-format-png"
                        onClick={() => setImageFormat('png')}
                        className={[
                          'rounded px-1.5 py-0.5 font-medium transition',
                          imageFormat === 'png'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        PNG
                      </button>
                      <button
                        type="button"
                        data-testid="export-img-format-jpg"
                        onClick={() => setImageFormat('jpeg')}
                        className={[
                          'rounded px-1.5 py-0.5 font-medium transition',
                          imageFormat === 'jpeg'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        JPG
                      </button>
                    </div>

                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[10px]">
                      <button
                        type="button"
                        data-testid="export-img-scale-1.5"
                        onClick={() => setImageScale(1.5)}
                        className={[
                          'rounded px-1.5 py-0.5 font-medium transition',
                          imageScale === 1.5
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        1.5x
                      </button>
                      <button
                        type="button"
                        data-testid="export-img-scale-2"
                        onClick={() => setImageScale(2)}
                        className={[
                          'rounded px-1.5 py-0.5 font-medium transition',
                          imageScale === 2
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        2x 高清
                      </button>
                    </div>
                  </div>
                </div>

                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="export-option-image-current"
                    onClick={() => {
                      setIsExportMenuOpen(false);
                      onExportImages({
                        imageFormat,
                        scale: imageScale,
                        scope: 'current',
                      });
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  >
                    <FileImage className="h-3 w-3" />
                    <span>当前页（单图）</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    data-testid="export-option-image-all"
                    onClick={() => {
                      setIsExportMenuOpen(false);
                      onExportImages({
                        imageFormat,
                        scale: imageScale,
                        scope: 'all',
                      });
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  >
                    <Archive className="h-3 w-3" />
                    <span>全部页面 (ZIP)</span>
                  </button>
                </div>
              </div>

              <div className="my-2 h-px bg-slate-100" />

              {/* 3. 导出为纯文本 (.txt) */}
              <button
                type="button"
                role="menuitem"
                data-testid="export-option-txt"
                onClick={() => {
                  setIsExportMenuOpen(false);
                  onExportText();
                }}
                className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-slate-100"
              >
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-700">
                  <FileCode2 className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800">
                    导出为纯文本 (.txt)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    按页提取全文并附带页码分隔符
                  </p>
                </div>
              </button>

              {/* 4. 导出为基础 Word (.docx) */}
              <button
                type="button"
                role="menuitem"
                data-testid="export-option-docx"
                onClick={() => {
                  setIsExportMenuOpen(false);
                  onExportDocx();
                }}
                className="mt-1 flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-slate-100"
              >
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-600">
                  <FileType2 className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800">
                    导出为基础 Word (.docx)
                  </p>
                  <p className="mt-0.5 flex items-start gap-1 text-[10px] leading-snug text-amber-700">
                    <Info className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
                    <span>
                      纯前端导出仅保留文字内容，复杂表格与版式可能存在偏差
                    </span>
                  </p>
                </div>
              </button>
            </div>
          )}
        </div>

        <div className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:block" />

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              onSelectFile(file);
            }
            event.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="打开其他 PDF 文件"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">打开文件</span>
        </button>

        <button
          type="button"
          onClick={onCloseDocument}
          title="关闭当前文档"
          aria-label="关闭当前文档"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
