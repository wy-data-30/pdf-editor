import type { TextOverlayEdit } from '../types/pdf';

export const DEFAULT_LINE_HEIGHT_RATIO = 1.25;
export const MIN_AUTO_FONT_SIZE = 6;
export const DEFAULT_PADDING_X = 2;

export type TextWidthMeasurer = (text: string, fontSizePt: number) => number;

export interface ComputedTextLayout {
  lines: string[];
  effectiveFontSize: number;
  lineHeightRatio: number;
  lineHeightPt: number;
  paddingX: number;
  paddingY: number;
  contentHeight: number;
  isOverflowing: boolean;
}

/**
 * 计算文本框内边距（预览与 PDF 导出共用）
 */
export function getTextOverlayPadding(
  edit: Pick<TextOverlayEdit, 'height' | 'fontSize'>,
): {
  paddingX: number;
  paddingY: number;
} {
  const paddingX = DEFAULT_PADDING_X;
  const paddingY = Math.min(2, Math.max(0, (edit.height - edit.fontSize) / 2));
  return { paddingX, paddingY };
}

/**
 * 按最大可用宽度将文本折行（兼容中文逐字折行与显式换行符）
 */
export function wrapTextLines(
  text: string,
  fontSizePt: number,
  maxWidthPt: number,
  measureWidth: TextWidthMeasurer,
): string[] {
  const safeMaxWidth = Math.max(maxWidthPt, fontSizePt);
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const wrappedLines: string[] = [];

  for (const paragraph of paragraphs) {
    if (paragraph.length === 0) {
      wrappedLines.push('');
      continue;
    }

    let currentLine = '';
    for (const char of Array.from(paragraph)) {
      const candidate = currentLine + char;
      const width = measureWidth(candidate, fontSizePt);
      if (width > safeMaxWidth && currentLine.length > 0) {
        wrappedLines.push(currentLine);
        currentLine = char;
      } else {
        currentLine = candidate;
      }
    }
    if (currentLine.length > 0) {
      wrappedLines.push(currentLine);
    }
  }

  return wrappedLines;
}

/**
 * 统一计算文本框的有效字号、折行结果、总内容高度与溢出状态。
 * 预览层（传入 Canvas measureText）与导出层（传入 pdf-lib embeddedFont.widthOfTextAtSize）共用此算法，
 * 确保折行宽度、字号、行高完全一致。
 */
export function computeTextOverlayLayout(
  edit: Pick<
    TextOverlayEdit,
    | 'text'
    | 'width'
    | 'height'
    | 'initialHeight'
    | 'fontSize'
    | 'lineHeight'
    | 'autoFitSingleLine'
  >,
  measureWidth: TextWidthMeasurer,
): ComputedTextLayout {
  const lineHeightRatio = edit.lineHeight ?? DEFAULT_LINE_HEIGHT_RATIO;
  const { paddingX, paddingY } = getTextOverlayPadding(edit);
  const availableWidth = Math.max(edit.width - paddingX * 2, 4);

  let effectiveFontSize = edit.fontSize;
  let lines: string[];

  if (edit.autoFitSingleLine) {
    // 单行字号自适应：把显式换行按原样保留，按最长行宽度同比缩小字号避免自动折行
    const rawLines = edit.text.replace(/\r\n/g, '\n').split('\n');
    const widestLine = rawLines.reduce(
      (longest, line) => (line.length > longest.length ? line : longest),
      '',
    );

    if (widestLine.length > 0) {
      const measured = measureWidth(widestLine, edit.fontSize);
      if (measured > availableWidth) {
        let fitted = Math.max(
          MIN_AUTO_FONT_SIZE,
          Number(((edit.fontSize * availableWidth) / measured).toFixed(2)),
        );
        // 微调确保浮点舍入或字距误差下也不会触发折行（加最大步数保护）
        let guard = 0;
        while (
          guard < 60 &&
          fitted > MIN_AUTO_FONT_SIZE &&
          measureWidth(widestLine, fitted) > availableWidth
        ) {
          guard += 1;
          fitted = Math.max(
            MIN_AUTO_FONT_SIZE,
            Number((fitted - 0.25).toFixed(2)),
          );
        }
        effectiveFontSize = fitted;
      }
    }
    lines = rawLines;
  } else {
    lines = wrapTextLines(edit.text, effectiveFontSize, availableWidth, measureWidth);
  }

  const lineCount = Math.max(lines.length, 1);
  const lineHeightPt = effectiveFontSize * lineHeightRatio;
  const contentHeight = paddingY * 2 + lineCount * lineHeightPt;

  // 当内容高度超出初始遮罩高度（或当前框高）时触发溢出预警
  const referenceHeight = edit.initialHeight ?? edit.height;
  const isOverflowing =
    edit.text.length > 0 &&
    (contentHeight > referenceHeight + 2 || contentHeight > edit.height + 2);

  return {
    lines,
    effectiveFontSize,
    lineHeightRatio,
    lineHeightPt,
    paddingX,
    paddingY,
    contentHeight: Number(contentHeight.toFixed(2)),
    isOverflowing,
  };
}

let cachedMeasureContext: CanvasRenderingContext2D | null = null;

/**
 * 浏览器端 Canvas 2D 文本宽度测量器（复用离屏 Canvas，零 DOM 重排开销）
 */
export function measureBrowserTextWidth(
  text: string,
  fontSizePt: number,
): number {
  if (!text) return 0;
  if (typeof document === 'undefined') {
    return text.length * fontSizePt;
  }
  if (!cachedMeasureContext) {
    const canvas = document.createElement('canvas');
    cachedMeasureContext = canvas.getContext('2d');
  }
  if (!cachedMeasureContext) {
    return text.length * fontSizePt;
  }
  cachedMeasureContext.font = `${fontSizePt}px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;
  return cachedMeasureContext.measureText(text).width;
}
