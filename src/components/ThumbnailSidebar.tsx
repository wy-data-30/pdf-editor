import { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { renderThumbnailToCanvas } from '../services/pdfRenderService';

interface ThumbnailSidebarProps {
  doc: PDFDocumentProxy;
  numPages: number;
  currentPage: number;
  isOpen: boolean;
  onSelectPage: (page: number) => void;
}

interface ThumbnailItemProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  isActive: boolean;
  scrollRoot: HTMLDivElement | null;
  onSelect: (page: number) => void;
}

const THUMBNAIL_WIDTH = 152;

function ThumbnailItem({
  doc,
  pageNumber,
  isActive,
  scrollRoot,
  onSelect,
}: ThumbnailItemProps) {
  const itemRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isRendered, setIsRendered] = useState(false);

  // 文档切换时重置渲染状态
  useEffect(() => {
    setIsRendered(false);
  }, [doc, pageNumber]);

  // 懒加载监听：仅渲染可视区域附近的缩略图
  useEffect(() => {
    const el = itemRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      {
        root: scrollRoot,
        rootMargin: '280px 0px',
        threshold: 0.01,
      },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRoot, doc]);

  // 渲染缩略图
  useEffect(() => {
    if (!isVisible || isRendered) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let active = true;
    const handle = renderThumbnailToCanvas(doc, pageNumber, canvas, THUMBNAIL_WIDTH);

    handle.promise
      .then(() => {
        if (active) {
          setIsRendered(true);
        }
      })
      .catch(() => {
        // 缩略图渲染异常静默兜底，不影响主画布阅读
      });

    return () => {
      active = false;
      handle.cancel();
    };
  }, [doc, pageNumber, isVisible, isRendered]);

  // 当前页变化时确保对应缩略图滚动至可视范围
  useEffect(() => {
    if (isActive && itemRef.current) {
      itemRef.current.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  }, [isActive]);

  return (
    <button
      ref={itemRef}
      type="button"
      onClick={() => onSelect(pageNumber)}
      aria-current={isActive ? 'page' : undefined}
      className={[
        'group flex w-full flex-col items-center rounded-xl p-2.5 transition-all outline-none',
        isActive
          ? 'bg-blue-50/90 ring-2 ring-blue-500/80'
          : 'hover:bg-slate-100/90 focus-visible:ring-2 focus-visible:ring-blue-400',
      ].join(' ')}
    >
      <div
        className={[
          'relative flex min-h-[196px] w-[152px] items-center justify-center overflow-hidden rounded-md bg-white shadow-sm ring-1 transition',
          isActive
            ? 'ring-blue-300 shadow-md'
            : 'ring-slate-200/90 group-hover:ring-slate-300',
        ].join(' ')}
      >
        <canvas
          ref={canvasRef}
          className={[
            'block max-w-full transition-opacity duration-200',
            isRendered ? 'opacity-100' : 'opacity-0',
          ].join(' ')}
        />
        {!isRendered && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-50">
            <span className="text-xs font-medium text-slate-300">
              {pageNumber}
            </span>
          </div>
        )}
      </div>

      <span
        className={[
          'mt-2 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums transition',
          isActive
            ? 'bg-blue-600 text-white'
            : 'text-slate-500 group-hover:text-slate-800',
        ].join(' ')}
      >
        第 {pageNumber} 页
      </span>
    </button>
  );
}

export function ThumbnailSidebar({
  doc,
  numPages,
  currentPage,
  isOpen,
  onSelectPage,
}: ThumbnailSidebarProps) {
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);

  const pages = useMemo(
    () => Array.from({ length: numPages }, (_, index) => index + 1),
    [numPages],
  );

  return (
    <aside
      aria-label="页面缩略图导航"
      className={[
        'flex shrink-0 flex-col border-r border-slate-200/90 bg-slate-50/95 transition-[width,opacity] duration-200 ease-out',
        isOpen ? 'w-56 opacity-100' : 'w-0 overflow-hidden border-r-0 opacity-0',
      ].join(' ')}
    >
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-slate-200/80 px-3.5">
        <span className="text-xs font-semibold tracking-wide text-slate-600">
          页面缩略图
        </span>
        <span className="text-[11px] tabular-nums text-slate-400">
          {numPages} 页
        </span>
      </div>

      <div
        ref={setScrollRoot}
        className="flex-1 space-y-2 overflow-y-auto px-3 py-3"
      >
        {isOpen &&
          pages.map((pageNumber) => (
            <ThumbnailItem
              key={pageNumber}
              doc={doc}
              pageNumber={pageNumber}
              isActive={pageNumber === currentPage}
              scrollRoot={scrollRoot}
              onSelect={onSelectPage}
            />
          ))}
      </div>
    </aside>
  );
}
