import { useRef, useState } from 'react';
import {
  AlertCircle,
  FileText,
  FileUp,
  Layers,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import type { PdfAppError } from '../types/pdf';

interface UploadDropzoneProps {
  isLoading: boolean;
  error: PdfAppError | null;
  onSelectFile: (file: File) => void;
  onDismissError: () => void;
}

export function UploadDropzone({
  isLoading,
  error,
  onSelectFile,
  onDismissError,
}: UploadDropzoneProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0 || isLoading) return;
    onSelectFile(files[0]);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isLoading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const related = event.relatedTarget as Node | null;
    if (!event.currentTarget.contains(related)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    handleFiles(event.dataTransfer.files);
  };

  const openFilePicker = () => {
    if (isLoading) return;
    fileInputRef.current?.click();
  };

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-slate-50 via-slate-100/80 to-slate-100">
      {/* 顶部简洁品牌栏 */}
      <header className="flex h-14 items-center justify-between border-b border-slate-200/80 bg-white/80 px-6 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
            <FileText className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-slate-900">
            PDF Studio
          </span>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-500">
            纯前端 PDF 工作台
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <span>纯前端本地解析 · 文件不上传服务器</span>
        </div>
      </header>

      {/* 主体上传区域 */}
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-xl">
          <div className="mb-7 text-center">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              在浏览器中即时阅读 PDF
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              高分屏锐利渲染、缩略图快速导航与自适应宽度阅读，所有文档仅在本地内存中处理。
            </p>
          </div>

          {/* 错误提示卡片 */}
          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50/90 p-4 text-left shadow-sm"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-red-900">
                  {error.title}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-red-700">
                  {error.message}
                </p>
              </div>
              <button
                type="button"
                onClick={onDismissError}
                className="rounded-md p-1 text-red-400 transition hover:bg-red-100 hover:text-red-700"
                aria-label="关闭错误提示"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* 拖拽与点击上传区域 */}
          <div
            role="button"
            tabIndex={0}
            aria-label="点击选择或拖拽 PDF 文件到此处"
            onClick={openFilePicker}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openFilePicker();
              }
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={[
              'group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-14 text-center transition-all duration-200',
              isDragging
                ? 'scale-[1.01] border-blue-500 bg-blue-50/70 shadow-lg shadow-blue-500/10'
                : 'border-slate-300 bg-white shadow-sm hover:border-blue-400 hover:bg-slate-50/60 hover:shadow-md',
              isLoading ? 'pointer-events-none opacity-80' : '',
            ].join(' ')}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={(event) => {
                handleFiles(event.target.files);
                event.target.value = '';
              }}
            />

            <div
              className={[
                'mb-4 flex h-14 w-14 items-center justify-center rounded-2xl transition-colors',
                isDragging
                  ? 'bg-blue-600 text-white'
                  : 'bg-blue-50 text-blue-600 group-hover:bg-blue-600 group-hover:text-white',
              ].join(' ')}
            >
              {isLoading ? (
                <Loader2 className="h-7 w-7 animate-spin" />
              ) : (
                <FileUp className="h-7 w-7" />
              )}
            </div>

            <p className="text-base font-medium text-slate-800">
              {isLoading
                ? '正在本地解析 PDF 文档...'
                : isDragging
                  ? '释放鼠标即可打开文档'
                  : '点击选择 PDF 文件，或直接拖拽到此处'}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              仅支持未加密的标准 <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-700">.pdf</code> 文档
            </p>

            {!isLoading && (
              <span className="mt-6 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-sm transition group-hover:bg-blue-600">
                <FileUp className="h-3.5 w-3.5" />
                选择本地 PDF
              </span>
            )}
          </div>

          {/* 能力概览 */}
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200/80 bg-white/80 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <ZoomIn className="h-4 w-4 text-blue-600" />
                <span>高清屏适配</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                按设备像素比精准渲染，放大缩放文字依然清晰锐利。
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white/80 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Layers className="h-4 w-4 text-blue-600" />
                <span>缩略图导航</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                侧栏懒加载页面预览，支持页码直达与快捷翻页。
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white/80 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Sparkles className="h-4 w-4 text-slate-400" />
                <span>编辑与多格式导出</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                支持遮盖改字、框选整段重排，以及同步导出 PDF、PNG/JPG、TXT 与 Word。
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
