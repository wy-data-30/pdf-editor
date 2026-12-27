import { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { AlertTriangle, BoxSelect, FileUp, Loader2, Pipette } from 'lucide-react';
import {
  extractPageTextBlocks,
  getPageDimensions,
  normalizePdfError,
  renderPageToCanvas,
} from '../services/pdfRenderService';
import {
  DEFAULT_LINE_HEIGHT_RATIO,
  computeTextOverlayLayout,
  measureBrowserTextWidth,
} from '../utils/textLayout';
import type {
  PdfAppError,
  PdfPageDimensions,
  PdfTextBlock,
  TextEditToolMode,
  TextOverlayEdit,
  ZoomMode,
} from '../types/pdf';

export interface ParagraphSelectionPayload {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  originalText: string;
  fontSize: number;
  lineHeight: number;
}

interface PdfCanvasViewProps {
  doc: PDFDocumentProxy;
  currentPage: number;
  scale: number;
  minScale: number;
  maxScale: number;
  zoomMode: ZoomMode;
  isEditMode: boolean;
  editToolMode: TextEditToolMode;
  isEyedropperActive: boolean;
  pageEdits: TextOverlayEdit[];
  selectedEditId: string | null;
  onFitWidthScaleChange: (computedScale: number) => void;
  onPageDimensionsChange: (dims: PdfPageDimensions) => void;
  onCreateCoverEdit: (block: PdfTextBlock, maxAutoWidth: number) => void;
  onCreateParagraphEdit: (payload: ParagraphSelectionPayload) => void;
  onCreateFreeEdit: (
    xPt: number,
    yPt: number,
    size?: { width: number; height: number },
  ) => void;
  onSelectEdit: (id: string | null) => void;
  onUpdateEdit: (id: string, patch: Partial<TextOverlayEdit>) => void;
  onPickBackgroundColor: (hexColor: string) => void;
  onRenderError: (error: PdfAppError) => void;
  onDropFile: (file: File) => void;
}

interface PtRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 适应宽度时预留的左右留白总宽度（px） */
const HORIZONTAL_PADDING_PX = 64;

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (value: number) => value.toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * 计算单行遮盖文本框允许向右自动扩展的最大宽度（pt）：
 * 优先止步于同行右侧下一个文本块之前，否则延伸至页面右侧安全留白。
 */
function computeSingleLineMaxAutoWidth(
  block: PdfTextBlock,
  allBlocks: PdfTextBlock[],
  pageWidth: number,
): number {
  let maxRightX = Math.max(block.x + block.width, pageWidth - 24);
  for (const other of allBlocks) {
    if (other.id === block.id) continue;
    const overlapsY =
      other.y < block.y + block.height - 1 &&
      other.y + other.height > block.y + 1;
    if (overlapsY && other.x >= block.x + block.width - 2) {
      maxRightX = Math.min(maxRightX, other.x - 4);
    }
  }
  return Number(Math.max(block.width, maxRightX - block.x).toFixed(2));
}

/**
 * 判断文本块是否命中框选区域（中心点落在选区内或重叠面积达到 20% 以上）
 */
function blockIntersectsMarquee(block: PdfTextBlock, marquee: PtRect): boolean {
  const bRight = block.x + block.width;
  const bBottom = block.y + block.height;
  const mRight = marquee.x + marquee.width;
  const mBottom = marquee.y + marquee.height;

  const interW = Math.min(bRight, mRight) - Math.max(block.x, marquee.x);
  const interH = Math.min(bBottom, mBottom) - Math.max(block.y, marquee.y);
  if (interW <= 0 || interH <= 0) return false;

  const centerX = block.x + block.width / 2;
  const centerY = block.y + block.height / 2;
  if (
    centerX >= marquee.x &&
    centerX <= mRight &&
    centerY >= marquee.y &&
    centerY <= mBottom
  ) {
    return true;
  }

  const blockArea = Math.max(block.width * block.height, 1);
  return (interW * interH) / blockArea >= 0.2;
}

function isAsciiWordChar(ch: string): boolean {
  return /[A-Za-z0-9]/.test(ch);
}

/**
 * 将框选命中的多个文本块按“从上到下、从左到右”聚类排序，
 * 智能拼接为可自然重排的完整段落文本，并自动推断平均行高（lineHeight 倍数）。
 */
function buildParagraphFromBlocks(
  matchedBlocks: PdfTextBlock[],
  marquee: PtRect,
  pageDims: PdfPageDimensions,
): ParagraphSelectionPayload {
  // 按视觉行聚类
  const sortedByY = [...matchedBlocks].sort((a, b) => a.y - b.y || a.x - b.x);
  interface VisualLine {
    blocks: PdfTextBlock[];
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    avgCenterY: number;
    avgFontSize: number;
    text: string;
  }

  const lines: VisualLine[] = [];
  for (const block of sortedByY) {
    const blockCenterY = block.y + block.height / 2;
    const targetLine = lines.find((line) => {
      const refSize = Math.max(line.avgFontSize, block.fontSize, 8);
      return Math.abs(line.avgCenterY - blockCenterY) <= refSize * 0.55;
    });

    if (targetLine) {
      targetLine.blocks.push(block);
      targetLine.minX = Math.min(targetLine.minX, block.x);
      targetLine.maxX = Math.max(targetLine.maxX, block.x + block.width);
      targetLine.minY = Math.min(targetLine.minY, block.y);
      targetLine.maxY = Math.max(targetLine.maxY, block.y + block.height);
      const count = targetLine.blocks.length;
      targetLine.avgCenterY =
        targetLine.blocks.reduce((sum, item) => sum + item.y + item.height / 2, 0) /
        count;
      targetLine.avgFontSize =
        targetLine.blocks.reduce((sum, item) => sum + item.fontSize, 0) / count;
    } else {
      lines.push({
        blocks: [block],
        minX: block.x,
        maxX: block.x + block.width,
        minY: block.y,
        maxY: block.y + block.height,
        avgCenterY: blockCenterY,
        avgFontSize: block.fontSize,
        text: '',
      });
    }
  }

  // 行间从上到下排序，行内从左到右排序并拼接文本
  lines.sort((a, b) => a.minY - b.minY);
  for (const line of lines) {
    line.blocks.sort((a, b) => a.x - b.x);
    let joined = '';
    for (let i = 0; i < line.blocks.length; i += 1) {
      const current = line.blocks[i];
      const text = current.text.trim();
      if (!text) continue;
      if (joined.length > 0) {
        const prev = line.blocks[i - 1];
        const gap = current.x - (prev.x + prev.width);
        const needsSpace =
          gap > current.fontSize * 0.35 ||
          (isAsciiWordChar(joined[joined.length - 1]) && isAsciiWordChar(text[0]));
        joined += (needsSpace ? ' ' : '') + text;
      } else {
        joined = text;
      }
    }
    line.text = joined;
  }

  // 估算原段落平均字号与平均行高倍数
  const totalFontSize = matchedBlocks.reduce((sum, b) => sum + b.fontSize, 0);
  const avgFontSize = Number(
    Math.min(Math.max(totalFontSize / matchedBlocks.length, 6), 72).toFixed(1),
  );

  const lineSpacings: number[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const deltaY = lines[i].avgCenterY - lines[i - 1].avgCenterY;
    if (deltaY > avgFontSize * 0.8) {
      lineSpacings.push(deltaY);
    }
  }

  const avgSpacing =
    lineSpacings.length > 0
      ? lineSpacings.reduce((sum, d) => sum + d, 0) / lineSpacings.length
      : avgFontSize * DEFAULT_LINE_HEIGHT_RATIO;

  const inferredLineHeight =
    lineSpacings.length > 0
      ? Number(
          Math.min(Math.max(avgSpacing / avgFontSize, 1.1), 2.2).toFixed(2),
        )
      : DEFAULT_LINE_HEIGHT_RATIO;

  // 智能拼接段落文本：连续自动折行直接无缝拼接以便自然重排；显式段落分隔则保留换行
  const maxLineWidth = Math.max(...lines.map((l) => l.maxX - l.minX), 1);
  let paragraphText = '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.text) continue;
    if (paragraphText.length === 0) {
      paragraphText = line.text;
      continue;
    }

    const prevLine = lines[i - 1];
    const prevWidth = prevLine.maxX - prevLine.minX;
    const verticalGap = line.avgCenterY - prevLine.avgCenterY;
    const endsParagraphPunct = /[。！？!?：:]$/.test(prevLine.text);
    const isShortParagraphEnd =
      endsParagraphPunct && prevWidth < maxLineWidth * 0.78;
    const isLargeParagraphGap =
      lineSpacings.length > 0 && verticalGap > avgSpacing * 1.4;

    if (isShortParagraphEnd || isLargeParagraphGap) {
      paragraphText += `\n${line.text}`;
    } else {
      const lastChar = paragraphText[paragraphText.length - 1];
      const firstChar = line.text[0];
      const needsSpace = isAsciiWordChar(lastChar) && isAsciiWordChar(firstChar);
      paragraphText += (needsSpace ? ' ' : '') + line.text;
    }
  }

  // 合并命中文本块边界与用户拖拽选区边界（保证既完整盖住原字，又尊重用户预留的多余重排空间）
  const blocksMinX = Math.min(...matchedBlocks.map((b) => b.x));
  const blocksMinY = Math.min(...matchedBlocks.map((b) => b.y));
  const blocksMaxX = Math.max(...matchedBlocks.map((b) => b.x + b.width));
  const blocksMaxY = Math.max(...matchedBlocks.map((b) => b.y + b.height));

  const x = Math.max(0, Math.min(blocksMinX - 1.5, marquee.x));
  const y = Math.max(0, Math.min(blocksMinY - 1.5, marquee.y));
  const maxX = Math.min(
    pageDims.width,
    Math.max(blocksMaxX + 2, marquee.x + marquee.width),
  );
  const maxY = Math.min(
    pageDims.height,
    Math.max(blocksMaxY + 2, marquee.y + marquee.height),
  );

  const width = Math.max(maxX - x, 40);
  const minLinesHeight = lines.length * avgFontSize * inferredLineHeight + 4;
  const height = Math.min(
    pageDims.height - y,
    Math.max(maxY - y, minLinesHeight),
  );

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(width.toFixed(2)),
    height: Number(height.toFixed(2)),
    text: paragraphText,
    originalText: paragraphText,
    fontSize: avgFontSize,
    lineHeight: inferredLineHeight,
  };
}

export function PdfCanvasView({
  doc,
  currentPage,
  scale,
  minScale,
  maxScale,
  zoomMode,
  isEditMode,
  editToolMode,
  isEyedropperActive,
  pageEdits,
  selectedEditId,
  onFitWidthScaleChange,
  onPageDimensionsChange,
  onCreateCoverEdit,
  onCreateParagraphEdit,
  onCreateFreeEdit,
  onSelectEdit,
  onUpdateEdit,
  onPickBackgroundColor,
  onRenderError,
  onDropFile,
}: PdfCanvasViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageWrapperRef = useRef<HTMLDivElement>(null);

  const [containerWidth, setContainerWidth] = useState(0);
  const [pageDims, setPageDims] = useState<PdfPageDimensions | null>(null);
  const [textBlocks, setTextBlocks] = useState<PdfTextBlock[]>([]);
  const [isRendering, setIsRendering] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [marqueeRect, setMarqueeRect] = useState<PtRect | null>(null);

  // 监听阅读区容器宽度变化（窗口缩放、侧栏展开/收起时自动联动 Fit Width）
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateWidth = () => {
      setContainerWidth(container.clientWidth);
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(container);

    return () => observer.disconnect();
  }, []);

  // 获取当前页原始尺寸（单位 pt）
  useEffect(() => {
    let active = true;
    getPageDimensions(doc, currentPage)
      .then((dims) => {
        if (active) {
          setPageDims(dims);
          onPageDimensionsChange(dims);
        }
      })
      .catch((error) => {
        if (active) {
          onRenderError(normalizePdfError(error));
        }
      });

    return () => {
      active = false;
    };
  }, [doc, currentPage, onPageDimensionsChange, onRenderError]);

  // 编辑模式开启时提取当前页可点击/可框选的原始文本块（PDF 未缩放 pt 坐标）
  useEffect(() => {
    if (!isEditMode) {
      setTextBlocks([]);
      setMarqueeRect(null);
      return;
    }

    let active = true;
    extractPageTextBlocks(doc, currentPage)
      .then((blocks) => {
        if (active) {
          setTextBlocks(blocks);
        }
      })
      .catch(() => {
        if (active) {
          setTextBlocks([]);
        }
      });

    return () => {
      active = false;
    };
  }, [doc, currentPage, isEditMode]);

  // 适应宽度模式下自动计算最优缩放比例
  useEffect(() => {
    if (zoomMode !== 'fit-width' || !pageDims || containerWidth <= 0) {
      return;
    }

    const availableWidth = Math.max(containerWidth - HORIZONTAL_PADDING_PX, 240);
    const rawFitScale = availableWidth / Math.max(pageDims.width, 1);
    const clampedScale = Math.min(Math.max(rawFitScale, minScale), maxScale);
    onFitWidthScaleChange(clampedScale);
  }, [
    zoomMode,
    pageDims,
    containerWidth,
    minScale,
    maxScale,
    onFitWidthScaleChange,
  ]);

  // 切换页码时将阅读区滚动回页面顶部
  useEffect(() => {
    containerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentPage, doc]);

  // 高清渲染当前页 Canvas（内部自动适配 window.devicePixelRatio）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let active = true;
    setIsRendering(true);

    const handle = renderPageToCanvas(doc, currentPage, canvas, { scale });

    handle.promise
      .then(() => {
        if (active) {
          setIsRendering(false);
        }
      })
      .catch((error) => {
        if (active) {
          setIsRendering(false);
          onRenderError(normalizePdfError(error));
        }
      });

    return () => {
      active = false;
      handle.cancel();
    };
  }, [doc, currentPage, scale, onRenderError]);

  // 框选拖拽过程中实时高亮命中的文本块
  const marqueeHitIds = useMemo(() => {
    if (!marqueeRect) return new Set<string>();
    const ids = new Set<string>();
    for (const block of textBlocks) {
      if (blockIntersectsMarquee(block, marqueeRect)) {
        ids.add(block.id);
      }
    }
    return ids;
  }, [marqueeRect, textBlocks]);

  // 框选整段模式：在页面上按下拖拽框选区域
  const handleOverlayPointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (
      !isEditMode ||
      isEyedropperActive ||
      editToolMode !== 'paragraph' ||
      event.button !== 0 ||
      !pageDims
    ) {
      return;
    }

    const wrapper = pageWrapperRef.current;
    if (!wrapper) return;

    event.preventDefault();
    const rect = wrapper.getBoundingClientRect();
    const startXPt = Math.min(
      Math.max((event.clientX - rect.left) / scale, 0),
      pageDims.width,
    );
    const startYPt = Math.min(
      Math.max((event.clientY - rect.top) / scale, 0),
      pageDims.height,
    );

    let latestRect: PtRect = { x: startXPt, y: startYPt, width: 0, height: 0 };
    setMarqueeRect(latestRect);

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const currentXPt = Math.min(
        Math.max((moveEvent.clientX - rect.left) / scale, 0),
        pageDims.width,
      );
      const currentYPt = Math.min(
        Math.max((moveEvent.clientY - rect.top) / scale, 0),
        pageDims.height,
      );
      latestRect = {
        x: Math.min(startXPt, currentXPt),
        y: Math.min(startYPt, currentYPt),
        width: Math.abs(currentXPt - startXPt),
        height: Math.abs(currentYPt - startYPt),
      };
      setMarqueeRect(latestRect);
    };

    const handlePointerUp = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      setMarqueeRect(null);

      // 忽略极小的误触点击
      if (latestRect.width < 8 && latestRect.height < 8) {
        return;
      }

      const matched = textBlocks.filter((block) =>
        blockIntersectsMarquee(block, latestRect),
      );

      if (matched.length > 0) {
        const payload = buildParagraphFromBlocks(matched, latestRect, pageDims);
        onCreateParagraphEdit(payload);
      } else if (latestRect.width >= 18 && latestRect.height >= 12) {
        onCreateFreeEdit(latestRect.x, latestRect.y, {
          width: Number(latestRect.width.toFixed(2)),
          height: Number(latestRect.height.toFixed(2)),
        });
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  // 页面空白处点击：吸色模式采样像素，否则在单行编辑模式下自由新增文本框
  const handleOverlayClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const wrapper = pageWrapperRef.current;
    const canvas = canvasRef.current;
    if (!wrapper || !pageDims) return;

    const rect = wrapper.getBoundingClientRect();
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;

    if (isEyedropperActive && canvas) {
      event.stopPropagation();
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx && rect.width > 0 && rect.height > 0) {
        const px = Math.min(
          Math.max(Math.floor((offsetX / rect.width) * canvas.width), 0),
          canvas.width - 1,
        );
        const py = Math.min(
          Math.max(Math.floor((offsetY / rect.height) * canvas.height), 0),
          canvas.height - 1,
        );
        const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
        onPickBackgroundColor(rgbToHex(r, g, b));
      }
      return;
    }

    if (!isEditMode || editToolMode !== 'single') return;

    const xPt = offsetX / scale;
    const yPt = offsetY / scale;
    onCreateFreeEdit(xPt, yPt);
  };

  // 拖拽微调文本框位置（所有计算均换算回 PDF 原始 pt 坐标）
  const handleStartDragEdit = (
    event: React.PointerEvent<HTMLDivElement>,
    edit: TextOverlayEdit,
  ) => {
    if (!isEditMode || isEyedropperActive || !pageDims) return;
    if (event.button !== 0) return;

    event.stopPropagation();
    onSelectEdit(edit.id);

    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const startX = edit.x;
    const startY = edit.y;
    const maxX = Math.max(0, pageDims.width - edit.width);
    const maxY = Math.max(0, pageDims.height - edit.height);

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const dxPt = (moveEvent.clientX - startClientX) / scale;
      const dyPt = (moveEvent.clientY - startClientY) / scale;
      const nextX = Math.min(Math.max(0, startX + dxPt), maxX);
      const nextY = Math.min(Math.max(0, startY + dyPt), maxY);
      onUpdateEdit(edit.id, {
        x: Number(nextX.toFixed(2)),
        y: Number(nextY.toFixed(2)),
      });
    };

    const handlePointerUp = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  // 拖拽右下角手柄微调文本框宽高（单位 pt）
  const handleStartResizeEdit = (
    event: React.PointerEvent<HTMLDivElement>,
    edit: TextOverlayEdit,
  ) => {
    if (!isEditMode || isEyedropperActive || !pageDims) return;
    if (event.button !== 0) return;

    event.stopPropagation();
    onSelectEdit(edit.id);

    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const startWidth = edit.width;
    const startHeight = edit.height;
    const maxWidth = Math.max(24, pageDims.width - edit.x);
    const maxHeight = Math.max(16, pageDims.height - edit.y);

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const dwPt = (moveEvent.clientX - startClientX) / scale;
      const dhPt = (moveEvent.clientY - startClientY) / scale;
      const nextWidth = Math.min(Math.max(24, startWidth + dwPt), maxWidth);
      const nextHeight = Math.min(Math.max(14, startHeight + dhPt), maxHeight);
      onUpdateEdit(edit.id, {
        width: Number(nextWidth.toFixed(2)),
        height: Number(nextHeight.toFixed(2)),
      });
    };

    const handlePointerUp = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const related = event.relatedTarget as Node | null;
    if (!event.currentTarget.contains(related)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      onDropFile(file);
    }
  };

  return (
    <main
      ref={containerRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex-1 overflow-auto bg-[#e9edf2] px-6 py-8"
    >
      {/* 顶部模式浮动提示（吸色模式 / 框选整段模式） */}
      {isEyedropperActive ? (
        <div className="sticky top-0 z-30 mb-3 flex justify-center">
          <div className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-1.5 text-xs font-medium text-white shadow-lg">
            <Pipette className="h-3.5 w-3.5" />
            <span>吸色模式：请点击 PDF 页面任意区域采样背景颜色（按 Esc 取消）</span>
          </div>
        </div>
      ) : (
        isEditMode &&
        editToolMode === 'paragraph' && (
          <div className="sticky top-0 z-30 mb-3 flex justify-center">
            <div className="inline-flex items-center gap-2 rounded-full bg-slate-900/85 px-4 py-1.5 text-xs font-medium text-white shadow-md backdrop-blur-xs">
              <BoxSelect className="h-3.5 w-3.5 text-blue-300" />
              <span>框选整段模式：按住鼠标左键拖选多行文字，松开后合并为自然重排段落</span>
            </div>
          </div>
        )
      )}

      {/* 阅读界面内拖拽替换 PDF 提示浮层 */}
      {isDragOver && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px]">
          <div className="flex flex-col items-center rounded-2xl border-2 border-dashed border-blue-400 bg-white px-10 py-8 shadow-2xl">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <FileUp className="h-6 w-6" />
            </div>
            <p className="text-base font-semibold text-slate-800">
              释放鼠标以打开新 PDF 文件
            </p>
            <p className="mt-1 text-xs text-slate-500">
              将在浏览器本地替换当前文档
            </p>
          </div>
        </div>
      )}

      {/* 居中 PDF 纸张画布与覆盖编辑层 */}
      <div className="flex min-h-full min-w-fit items-start justify-center">
        <div
          ref={pageWrapperRef}
          className="relative rounded-[2px] bg-white shadow-[0_6px_28px_rgba(15,23,42,0.12)] ring-1 ring-slate-900/8"
        >
          <canvas ref={canvasRef} className="block" />

          {/* 交互覆盖层（承载原文字点击区、框选整段拖拽、已编辑文本框预览与溢出预警） */}
          <div
            data-testid="pdf-overlay-layer"
            onPointerDown={handleOverlayPointerDown}
            onClick={handleOverlayClick}
            className={[
              'absolute inset-0 select-none',
              isEyedropperActive || (isEditMode && editToolMode === 'paragraph')
                ? 'cursor-crosshair'
                : isEditMode
                  ? 'cursor-text'
                  : 'pointer-events-none',
            ].join(' ')}
          >
            {/* 1. 编辑模式下：原 PDF 文本块热区（单行模式可点击，框选模式实时高亮命中项） */}
            {isEditMode &&
              !isEyedropperActive &&
              textBlocks.map((block) => {
                const isHit = marqueeHitIds.has(block.id);
                if (editToolMode === 'paragraph') {
                  return (
                    <div
                      key={block.id}
                      data-testid="pdf-text-block"
                      data-text={block.text}
                      style={{
                        left: `${block.x * scale}px`,
                        top: `${block.y * scale}px`,
                        width: `${block.width * scale}px`,
                        height: `${block.height * scale}px`,
                      }}
                      className={[
                        'pointer-events-none absolute rounded-[2px] border transition-colors',
                        isHit
                          ? 'border-blue-500 bg-blue-500/20'
                          : 'border-dashed border-slate-300/60 bg-transparent',
                      ].join(' ')}
                    />
                  );
                }

                return (
                  <button
                    key={block.id}
                    type="button"
                    data-testid="pdf-text-block"
                    data-text={block.text}
                    title={`点击遮盖修改：“${block.text}”`}
                    onClick={(event) => {
                      event.stopPropagation();
                      const maxAutoWidth = computeSingleLineMaxAutoWidth(
                        block,
                        textBlocks,
                        pageDims?.width ?? 595,
                      );
                      onCreateCoverEdit(block, maxAutoWidth);
                    }}
                    style={{
                      left: `${block.x * scale}px`,
                      top: `${block.y * scale}px`,
                      width: `${block.width * scale}px`,
                      height: `${block.height * scale}px`,
                    }}
                    className="absolute rounded-[2px] border border-transparent bg-transparent transition hover:border-dashed hover:border-blue-500/80 hover:bg-blue-500/12"
                  />
                );
              })}

            {/* 2. 框选整段拖拽选框 */}
            {marqueeRect && (
              <div
                data-testid="paragraph-marquee-box"
                style={{
                  left: `${marqueeRect.x * scale}px`,
                  top: `${marqueeRect.y * scale}px`,
                  width: `${marqueeRect.width * scale}px`,
                  height: `${marqueeRect.height * scale}px`,
                }}
                className="pointer-events-none absolute z-30 rounded-[2px] border-2 border-dashed border-blue-600 bg-blue-500/10"
              />
            )}

            {/* 3. 已创建的遮盖改字 / 框选整段 / 自由文本框（与导出排版共用 computeTextOverlayLayout） */}
            {pageEdits.map((edit) => {
              const isSelected = isEditMode && edit.id === selectedEditId;
              const layout = computeTextOverlayLayout(
                edit,
                measureBrowserTextWidth,
              );
              const showOverflowWarning = isEditMode && layout.isOverflowing;

              return (
                <div
                  key={edit.id}
                  data-testid="text-overlay-edit"
                  data-edit-id={edit.id}
                  data-source-type={edit.sourceType}
                  data-overflowing={layout.isOverflowing ? 'true' : 'false'}
                  onClick={(event) => {
                    if (isEyedropperActive) {
                      return;
                    }
                    event.stopPropagation();
                    if (isEditMode) {
                      onSelectEdit(edit.id);
                    }
                  }}
                  onPointerDown={(event) => handleStartDragEdit(event, edit)}
                  style={{
                    left: `${edit.x * scale}px`,
                    top: `${edit.y * scale}px`,
                    width: `${edit.width * scale}px`,
                    height: `${edit.height * scale}px`,
                    backgroundColor: edit.backgroundColor,
                  }}
                  className={[
                    'absolute box-border',
                    isEditMode && !isEyedropperActive
                      ? 'pointer-events-auto cursor-move'
                      : 'pointer-events-none',
                    showOverflowWarning
                      ? isSelected
                        ? 'z-20 ring-2 ring-red-500 shadow-sm'
                        : 'z-15 ring-2 ring-orange-500'
                      : isSelected
                        ? 'z-20 ring-2 ring-blue-600 shadow-sm'
                        : isEditMode
                          ? 'z-10 ring-1 ring-dashed ring-blue-400/75 hover:ring-blue-500'
                          : 'z-10',
                  ].join(' ')}
                >
                  <div
                    style={{
                      color: edit.color,
                      fontSize: `${layout.effectiveFontSize * scale}px`,
                      lineHeight: layout.lineHeightRatio,
                      padding: `${layout.paddingY * scale}px ${layout.paddingX * scale}px`,
                      fontFamily:
                        '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
                    }}
                    className="h-full w-full overflow-hidden whitespace-pre"
                  >
                    {edit.text ? (
                      layout.lines.join('\n')
                    ) : (
                      isEditMode && (
                        <span className="text-slate-400/80">输入文字...</span>
                      )
                    )}
                  </div>

                  {/* 溢出预警小字提示 */}
                  {showOverflowWarning && (
                    <div
                      data-testid="overflow-warning-badge"
                      className="pointer-events-none absolute top-full left-0 z-30 mt-1 inline-flex items-center gap-1 whitespace-nowrap rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm"
                    >
                      <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                      <span>内容已超出原行高，可能遮挡下方文字</span>
                    </div>
                  )}

                  {/* 选中态右下角尺寸缩放手柄（外置角标，不遮挡框内文字） */}
                  {isSelected && !isEyedropperActive && (
                    <div
                      role="presentation"
                      title="拖拽调整文本框大小"
                      onPointerDown={(event) =>
                        handleStartResizeEdit(event, edit)
                      }
                      className="absolute -right-1.5 -bottom-1.5 h-2.5 w-2.5 cursor-nwse-resize rounded-xs bg-blue-600 ring-1 ring-white shadow-xs"
                    />
                  )}
                </div>
              );
            })}
          </div>

          {isRendering && (
            <div className="pointer-events-none absolute top-3 right-3 z-30 inline-flex items-center gap-1.5 rounded-full bg-slate-900/75 px-2.5 py-1 text-[11px] font-medium text-white shadow-sm backdrop-blur-xs">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>渲染中</span>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
