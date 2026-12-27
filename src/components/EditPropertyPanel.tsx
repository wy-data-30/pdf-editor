import { useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BoxSelect,
  MousePointerClick,
  Pipette,
  Plus,
  RotateCcw,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import {
  DEFAULT_LINE_HEIGHT_RATIO,
  computeTextOverlayLayout,
  measureBrowserTextWidth,
} from '../utils/textLayout';
import type {
  PdfPageDimensions,
  TextEditToolMode,
  TextOverlayEdit,
} from '../types/pdf';

interface EditPropertyPanelProps {
  currentPage: number;
  pageDimensions: PdfPageDimensions | null;
  pageEdits: TextOverlayEdit[];
  totalEditCount: number;
  selectedEdit: TextOverlayEdit | null;
  editToolMode: TextEditToolMode;
  isEyedropperActive: boolean;
  onChangeEditToolMode: (mode: TextEditToolMode) => void;
  onSelectEdit: (id: string | null) => void;
  onUpdateEdit: (id: string, patch: Partial<TextOverlayEdit>) => void;
  onDeleteEdit: (id: string) => void;
  onToggleEyedropper: () => void;
}

const TEXT_COLOR_PRESETS = [
  { label: '纯黑', value: '#111827' },
  { label: '深灰', value: '#334155' },
  { label: '红色', value: '#dc2626' },
  { label: '蓝色', value: '#2563eb' },
  { label: '绿色', value: '#15803d' },
];

const BG_COLOR_PRESETS = [
  { label: '纯白', value: '#ffffff' },
  { label: '米白', value: '#fafaf9' },
  { label: '浅灰', value: '#f1f5f9' },
  { label: '淡黄', value: '#fef9c3' },
];

function getSourceTypeMeta(sourceType: TextOverlayEdit['sourceType']) {
  if (sourceType === 'paragraph') {
    return {
      label: '框选整段重排',
      shortLabel: '段落',
      badgeClass: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200',
    };
  }
  if (sourceType === 'cover') {
    return {
      label: '单行遮盖改字',
      shortLabel: '单行',
      badgeClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    };
  }
  return {
    label: '自由新增文本',
    shortLabel: '新增',
    badgeClass: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200',
  };
}

export function EditPropertyPanel({
  currentPage,
  pageDimensions,
  pageEdits,
  totalEditCount,
  selectedEdit,
  editToolMode,
  isEyedropperActive,
  onChangeEditToolMode,
  onSelectEdit,
  onUpdateEdit,
  onDeleteEdit,
  onToggleEyedropper,
}: EditPropertyPanelProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // 新选中文本框时自动聚焦文本输入框，便于直接改字
  useEffect(() => {
    if (selectedEdit && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [selectedEdit?.id]);

  const selectedLayout = useMemo(() => {
    if (!selectedEdit) return null;
    return computeTextOverlayLayout(selectedEdit, measureBrowserTextWidth);
  }, [selectedEdit]);

  const maxPageW = pageDimensions?.width ?? 595;
  const maxPageH = pageDimensions?.height ?? 842;

  const nudgePosition = (dx: number, dy: number) => {
    if (!selectedEdit) return;
    const nextX = Math.min(
      Math.max(0, Number((selectedEdit.x + dx).toFixed(1))),
      Math.max(0, maxPageW - selectedEdit.width),
    );
    const nextY = Math.min(
      Math.max(0, Number((selectedEdit.y + dy).toFixed(1))),
      Math.max(0, maxPageH - selectedEdit.height),
    );
    onUpdateEdit(selectedEdit.id, { x: nextX, y: nextY });
  };

  return (
    <aside
      aria-label="文字编辑属性面板"
      className="flex w-72 shrink-0 flex-col border-l border-slate-200/90 bg-white"
    >
      {/* 面板头部 */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200/80 px-4">
        <div className="flex items-center gap-2">
          <Type className="h-4 w-4 text-blue-600" />
          <span className="text-xs font-semibold text-slate-800">
            {selectedEdit ? '文本框属性' : '文字编辑模式'}
          </span>
        </div>

        {selectedEdit ? (
          <button
            type="button"
            onClick={() => onSelectEdit(null)}
            title="取消选中 (Esc)"
            aria-label="取消选中"
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
            共 {totalEditCount} 处修改
          </span>
        )}
      </div>

      {/* 面板内容 */}
      {!selectedEdit ? (
        <div className="flex flex-1 flex-col overflow-y-auto p-4">
          {/* 编辑工具子模式快捷切换 */}
          <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => onChangeEditToolMode('single')}
              className={[
                'flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition',
                editToolMode === 'single'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900',
              ].join(' ')}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              <span>点选单行</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeEditToolMode('paragraph')}
              className={[
                'flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition',
                editToolMode === 'paragraph'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900',
              ].join(' ')}
            >
              <BoxSelect className="h-3.5 w-3.5" />
              <span>框选整段</span>
            </button>
          </div>

          <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3.5 text-xs text-slate-700">
            <p className="font-semibold text-blue-900">操作指引</p>
            <ul className="mt-2 space-y-2 text-[11px] leading-relaxed text-slate-600">
              <li className="flex items-start gap-2">
                <MousePointerClick className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span>
                  <strong>点选单行：</strong>
                  点击已有文字生成单行遮罩（支持向右自动扩展或字号自适应）；点击空白处自由添加文本。
                </span>
              </li>
              <li className="flex items-start gap-2">
                <BoxSelect className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span>
                  <strong>框选整段：</strong>
                  拖拽框选多行段落，自动拼接文本与推断行高，实现段落内自然重排不重叠。
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Plus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span>
                  <strong>溢出预警：</strong>
                  内容超出原行高时将自动标红提醒，避免遮挡下方原文。
                </span>
              </li>
            </ul>
          </div>

          <div className="mt-5 flex-1">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">
                第 {currentPage} 页修改列表
              </span>
              <span className="text-[11px] tabular-nums text-slate-400">
                {pageEdits.length} 项
              </span>
            </div>

            {pageEdits.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-3 py-8 text-center text-xs text-slate-400">
                当前页尚未添加任何文字修改
              </div>
            ) : (
              <div className="space-y-2">
                {pageEdits.map((item, idx) => {
                  const typeMeta = getSourceTypeMeta(item.sourceType);
                  return (
                    <div
                      key={item.id}
                      className="group flex items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-slate-50/70 px-2.5 py-2 transition hover:border-blue-300 hover:bg-blue-50/40"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectEdit(item.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
                            {typeMeta.shortLabel} #{idx + 1}
                          </span>
                          <span className="text-[10px] tabular-nums text-slate-400">
                            {item.fontSize}pt
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-medium text-slate-700">
                          {item.text || '(空白文本)'}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteEdit(item.id)}
                        title="删除"
                        aria-label="删除此文本框"
                        className="rounded p-1 text-slate-400 opacity-70 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-y-auto p-4">
          <div className="space-y-4">
            {/* 类型标签与原文还原 */}
            <div className="flex items-center justify-between">
              <span
                className={[
                  'rounded-full px-2 py-0.5 text-[11px] font-medium',
                  getSourceTypeMeta(selectedEdit.sourceType).badgeClass,
                ].join(' ')}
              >
                {getSourceTypeMeta(selectedEdit.sourceType).label}
              </span>

              {selectedEdit.originalText !== undefined &&
                selectedEdit.text !== selectedEdit.originalText && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateEdit(selectedEdit.id, {
                        text: selectedEdit.originalText ?? '',
                      })
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 transition hover:text-blue-600"
                  >
                    <RotateCcw className="h-3 w-3" />
                    还原原文
                  </button>
                )}
            </div>

            {/* 文字内容 */}
            <div>
              <label
                htmlFor="edit-text-content"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                文字内容
              </label>
              <textarea
                id="edit-text-content"
                ref={textareaRef}
                rows={selectedEdit.sourceType === 'paragraph' ? 5 : 3}
                value={selectedEdit.text}
                placeholder="输入要显示的新文字..."
                onChange={(event) =>
                  onUpdateEdit(selectedEdit.id, { text: event.target.value })
                }
                className="w-full resize-y rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs leading-relaxed text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              />

              {/* 溢出预警提示卡 */}
              {selectedLayout?.isOverflowing && (
                <div
                  role="alert"
                  className="mt-2 rounded-lg border border-orange-200 bg-orange-50 p-2.5 text-[11px] text-orange-900"
                >
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" />
                    <div className="flex-1">
                      <p className="font-semibold">
                        内容已超出原行高，可能遮挡下方文字
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {!selectedEdit.autoFitSingleLine &&
                          selectedEdit.sourceType !== 'paragraph' && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateEdit(selectedEdit.id, {
                                  autoFitSingleLine: true,
                                })
                              }
                              className="rounded bg-orange-600 px-2 py-0.5 text-[10px] font-medium text-white transition hover:bg-orange-700"
                            >
                              开启单行字号自适应
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateEdit(selectedEdit.id, {
                              height: Number(
                                Math.min(
                                  maxPageH - selectedEdit.y,
                                  Math.ceil(selectedLayout.contentHeight + 2),
                                ).toFixed(1),
                              ),
                            })
                          }
                          className="rounded border border-orange-300 bg-white px-2 py-0.5 text-[10px] font-medium text-orange-800 transition hover:bg-orange-100"
                        >
                          撑开遮罩高度
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 单行字号自适应开关 */}
            <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <label
                    htmlFor="toggle-autofit-single-line"
                    className="block cursor-pointer text-xs font-medium text-slate-800"
                  >
                    单行字号自适应
                  </label>
                  <p className="mt-0.5 text-[10px] leading-snug text-slate-500">
                    文本超出框宽时自动缩小字号，保持单行不折行
                  </p>
                </div>

                <button
                  id="toggle-autofit-single-line"
                  type="button"
                  role="switch"
                  aria-checked={Boolean(selectedEdit.autoFitSingleLine)}
                  onClick={() =>
                    onUpdateEdit(selectedEdit.id, {
                      autoFitSingleLine: !selectedEdit.autoFitSingleLine,
                    })
                  }
                  className={[
                    'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors',
                    selectedEdit.autoFitSingleLine
                      ? 'bg-blue-600'
                      : 'bg-slate-300',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform',
                      selectedEdit.autoFitSingleLine
                        ? 'translate-x-4.5'
                        : 'translate-x-1',
                    ].join(' ')}
                  />
                </button>
              </div>

              {selectedEdit.autoFitSingleLine &&
                selectedLayout &&
                selectedLayout.effectiveFontSize < selectedEdit.fontSize && (
                  <p className="mt-1.5 text-[10px] font-medium text-blue-700">
                    已自动缩放至 {selectedLayout.effectiveFontSize}pt（原设定{' '}
                    {selectedEdit.fontSize}pt）
                  </p>
                )}
            </div>

            {/* 字号与行高调整 */}
            <div className="space-y-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="edit-font-size"
                    className="text-xs font-medium text-slate-700"
                  >
                    字号 (pt)
                  </label>
                  <input
                    id="edit-font-size"
                    type="number"
                    min={6}
                    max={72}
                    step={0.5}
                    value={selectedEdit.fontSize}
                    onChange={(event) => {
                      const value = Number.parseFloat(event.target.value);
                      if (!Number.isNaN(value)) {
                        onUpdateEdit(selectedEdit.id, {
                          fontSize: Math.min(Math.max(value, 6), 72),
                        });
                      }
                    }}
                    className="h-6 w-16 rounded border border-slate-200 px-1.5 text-right text-xs font-medium tabular-nums text-slate-800 outline-none focus:border-blue-500"
                  />
                </div>
                <input
                  type="range"
                  min={6}
                  max={48}
                  step={0.5}
                  value={Math.min(selectedEdit.fontSize, 48)}
                  onChange={(event) =>
                    onUpdateEdit(selectedEdit.id, {
                      fontSize: Number.parseFloat(event.target.value),
                    })
                  }
                  className="w-full accent-blue-600"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="edit-line-height"
                    className="text-xs font-medium text-slate-700"
                  >
                    行高倍数
                  </label>
                  <input
                    id="edit-line-height"
                    type="number"
                    min={1.0}
                    max={2.4}
                    step={0.05}
                    value={Number(
                      (
                        selectedEdit.lineHeight ?? DEFAULT_LINE_HEIGHT_RATIO
                      ).toFixed(2),
                    )}
                    onChange={(event) => {
                      const value = Number.parseFloat(event.target.value);
                      if (!Number.isNaN(value)) {
                        onUpdateEdit(selectedEdit.id, {
                          lineHeight: Math.min(Math.max(value, 1.0), 2.4),
                        });
                      }
                    }}
                    className="h-6 w-16 rounded border border-slate-200 px-1.5 text-right text-xs font-medium tabular-nums text-slate-800 outline-none focus:border-blue-500"
                  />
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={2.2}
                  step={0.05}
                  value={Math.min(
                    selectedEdit.lineHeight ?? DEFAULT_LINE_HEIGHT_RATIO,
                    2.2,
                  )}
                  onChange={(event) =>
                    onUpdateEdit(selectedEdit.id, {
                      lineHeight: Number.parseFloat(event.target.value),
                    })
                  }
                  className="w-full accent-blue-600"
                />
              </div>
            </div>

            {/* 字体颜色 */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700">
                  字体颜色
                </span>
                <span className="font-mono text-[11px] uppercase text-slate-400">
                  {selectedEdit.color}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <label className="relative flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-slate-300 shadow-xs">
                  <input
                    type="color"
                    aria-label="选择字体颜色"
                    value={selectedEdit.color}
                    onChange={(event) =>
                      onUpdateEdit(selectedEdit.id, { color: event.target.value })
                    }
                    className="h-10 w-10 cursor-pointer border-0 p-0"
                  />
                </label>
                <div className="flex flex-1 items-center gap-1.5">
                  {TEXT_COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      title={preset.label}
                      onClick={() =>
                        onUpdateEdit(selectedEdit.id, { color: preset.value })
                      }
                      style={{ backgroundColor: preset.value }}
                      className={[
                        'h-6 w-6 rounded-full border transition',
                        selectedEdit.color.toLowerCase() === preset.value
                          ? 'scale-110 border-blue-500 ring-2 ring-blue-500/30'
                          : 'border-slate-300 hover:scale-105',
                      ].join(' ')}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* 遮罩背景色 + 页面吸色 */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700">
                  遮罩背景色
                </span>
                <span className="font-mono text-[11px] uppercase text-slate-400">
                  {selectedEdit.backgroundColor === 'transparent'
                    ? '透明无遮罩'
                    : selectedEdit.backgroundColor}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <label className="relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-slate-300 shadow-xs">
                  <input
                    type="color"
                    aria-label="选择遮罩背景色"
                    value={
                      selectedEdit.backgroundColor === 'transparent'
                        ? '#ffffff'
                        : selectedEdit.backgroundColor
                    }
                    onChange={(event) =>
                      onUpdateEdit(selectedEdit.id, {
                        backgroundColor: event.target.value,
                      })
                    }
                    className="h-10 w-10 cursor-pointer border-0 p-0"
                  />
                </label>

                {BG_COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    title={preset.label}
                    onClick={() =>
                      onUpdateEdit(selectedEdit.id, {
                        backgroundColor: preset.value,
                      })
                    }
                    style={{ backgroundColor: preset.value }}
                    className={[
                      'h-6 w-6 rounded-full border transition',
                      selectedEdit.backgroundColor.toLowerCase() === preset.value
                        ? 'scale-110 border-blue-500 ring-2 ring-blue-500/30'
                        : 'border-slate-300 hover:scale-105',
                    ].join(' ')}
                  />
                ))}

                <button
                  type="button"
                  title="设为透明（不遮盖底图）"
                  onClick={() =>
                    onUpdateEdit(selectedEdit.id, {
                      backgroundColor: 'transparent',
                    })
                  }
                  className={[
                    'h-6 rounded-md border px-1.5 text-[11px] font-medium transition',
                    selectedEdit.backgroundColor === 'transparent'
                      ? 'border-blue-500 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                  ].join(' ')}
                >
                  透明
                </button>
              </div>

              <button
                type="button"
                onClick={onToggleEyedropper}
                className={[
                  'mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition',
                  isEyedropperActive
                    ? 'border-blue-500 bg-blue-600 text-white shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-700',
                ].join(' ')}
              >
                <Pipette className="h-3.5 w-3.5" />
                <span>
                  {isEyedropperActive
                    ? '吸色中：点击页面取色 (Esc 退出)'
                    : '从 PDF 页面吸取背景色'}
                </span>
              </button>
            </div>

            {/* 坐标与尺寸微调（单位 pt） */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700">
                  位置与尺寸 (pt)
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => nudgePosition(-1, 0)}
                    title="左移 1pt"
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ArrowLeft className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgePosition(0, -1)}
                    title="上移 1pt"
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgePosition(0, 1)}
                    title="下移 1pt"
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgePosition(1, 0)}
                    title="右移 1pt"
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50/70 px-2 py-1 text-[11px] text-slate-500">
                  <span>X</span>
                  <input
                    type="number"
                    step={0.5}
                    value={Number(selectedEdit.x.toFixed(1))}
                    onChange={(event) => {
                      const val = Number.parseFloat(event.target.value);
                      if (!Number.isNaN(val)) {
                        onUpdateEdit(selectedEdit.id, {
                          x: Math.min(Math.max(0, val), maxPageW - 10),
                        });
                      }
                    }}
                    className="w-14 bg-transparent text-right font-mono text-xs text-slate-800 outline-none"
                  />
                </label>

                <label className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50/70 px-2 py-1 text-[11px] text-slate-500">
                  <span>Y</span>
                  <input
                    type="number"
                    step={0.5}
                    value={Number(selectedEdit.y.toFixed(1))}
                    onChange={(event) => {
                      const val = Number.parseFloat(event.target.value);
                      if (!Number.isNaN(val)) {
                        onUpdateEdit(selectedEdit.id, {
                          y: Math.min(Math.max(0, val), maxPageH - 10),
                        });
                      }
                    }}
                    className="w-14 bg-transparent text-right font-mono text-xs text-slate-800 outline-none"
                  />
                </label>

                <label className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50/70 px-2 py-1 text-[11px] text-slate-500">
                  <span>宽</span>
                  <input
                    type="number"
                    min={16}
                    step={1}
                    value={Number(selectedEdit.width.toFixed(1))}
                    onChange={(event) => {
                      const val = Number.parseFloat(event.target.value);
                      if (!Number.isNaN(val)) {
                        onUpdateEdit(selectedEdit.id, {
                          width: Math.min(Math.max(16, val), maxPageW),
                        });
                      }
                    }}
                    className="w-14 bg-transparent text-right font-mono text-xs text-slate-800 outline-none"
                  />
                </label>

                <label className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50/70 px-2 py-1 text-[11px] text-slate-500">
                  <span>高</span>
                  <input
                    type="number"
                    min={12}
                    step={1}
                    value={Number(selectedEdit.height.toFixed(1))}
                    onChange={(event) => {
                      const val = Number.parseFloat(event.target.value);
                      if (!Number.isNaN(val)) {
                        onUpdateEdit(selectedEdit.id, {
                          height: Math.min(Math.max(12, val), maxPageH),
                        });
                      }
                    }}
                    className="w-14 bg-transparent text-right font-mono text-xs text-slate-800 outline-none"
                  />
                </label>
              </div>
              <p className="mt-1.5 text-[10px] text-slate-400">
                也可在画布中直接拖拽文本框或右下角手柄调整。
              </p>
            </div>
          </div>

          {/* 底部删除操作 */}
          <div className="mt-auto pt-5">
            <button
              type="button"
              onClick={() => onDeleteEdit(selectedEdit.id)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-xs font-medium text-red-700 transition hover:bg-red-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除此文本框
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
