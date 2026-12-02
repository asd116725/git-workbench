import type { editor } from 'monaco-editor';
import { createDiffBlameLookup, type DiffSide } from '../lib/diff-blame';
import { t } from '../lib/i18n';
import { monaco } from '../lib/monaco';
import { nativeGit } from '../lib/native-git';
import type { GitDiffContent, GitLineCommit } from '../lib/types';
import { commitAge } from './branch-display';

interface LineHit {
  side: DiffSide;
  line: number;
  left: number;
  top: number;
  height: number;
  fontEditor: editor.ICodeEditor;
}

/** 内联删除行位于新版编辑器的视图区，行号仍取自旧版。仅接受能匹配到 Diff 区块的行。 */
function inlineDeletedLine(
  changes: readonly editor.ILineChange[],
  codeEditor: editor.ICodeEditor,
  node: HTMLElement,
  target: editor.IMouseTargetViewZone,
  y: number,
): LineHit | null {
  const zone = node.querySelector<HTMLElement>(`.line-delete-selectable[monaco-view-zone="${CSS.escape(target.detail.viewZoneId)}"]`);
  if (!zone) return null;
  const lineHeight = codeEditor.getOption(monaco.editor.EditorOption.lineHeight);
  const index = Math.floor((y - zone.getBoundingClientRect().top) / lineHeight);
  const row = zone.children[index];
  if (!row?.classList.contains('view-line')) return null;
  // 首行上方没有前置行，Monaco 返回的 afterLineNumber 会被钳到 1。
  const anchor = target.detail.positionBefore?.lineNumber ?? 0;
  const change = changes.find(item =>
    (item.modifiedEndLineNumber === 0 ? item.modifiedStartLineNumber : item.modifiedStartLineNumber - 1) === anchor
    && item.originalEndLineNumber > 0
    && item.originalEndLineNumber - item.originalStartLineNumber + 1 === zone.children.length);
  if (!change) return null;
  const bounds = row.getBoundingClientRect();
  return {
    side: 'original',
    line: change.originalStartLineNumber + index,
    left: (row.firstElementChild ?? row).getBoundingClientRect().right,
    top: bounds.top,
    height: lineHeight,
    fontEditor: codeEditor,
  };
}

/** 覆盖层只占代码行尾的剩余空间，避免注释改变 Monaco 的布局、滚动宽度与复制结果。 */
export function attachDiffBlame(
  instance: editor.IStandaloneDiffEditor,
  repoPath: string,
  sources: NonNullable<GitDiffContent['blame']>,
  contents: Record<DiffSide, string>,
  mode: 'split' | 'inline',
) {
  const container = instance.getContainerDomNode();
  const editors = {
    original: instance.getOriginalEditor(),
    modified: instance.getModifiedEditor(),
  };
  const visibleSides: DiffSide[] = mode === 'split' ? ['original', 'modified'] : ['modified'];
  const annotation = document.createElement('span');
  annotation.className = 'code-diff-blame';
  annotation.hidden = true;
  container.appendChild(annotation);
  let pointer: { x: number; y: number } | null = null;
  let hit: LineHit | null = null;
  let displayed: GitLineCommit | null | undefined;
  let refreshFrame: number | undefined;
  let lineChanges: editor.ILineChange[] | undefined;

  function locateLine(x: number, y: number): LineHit | null {
    const types = monaco.editor.MouseTargetType;
    for (const side of visibleSides) {
      const codeEditor = editors[side];
      const node = codeEditor.getDomNode();
      const bounds = node?.getBoundingClientRect();
      if (!node || !bounds || x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) continue;
      const target = codeEditor.getTargetAtClientPoint(x, y);
      if (!target) return null;
      if (mode === 'inline' && (target.type === types.CONTENT_VIEW_ZONE || target.type === types.GUTTER_VIEW_ZONE)) {
        lineChanges ??= instance.getLineChanges() ?? [];
        return inlineDeletedLine(lineChanges, codeEditor, node, target, y);
      }
      if (target.type !== types.CONTENT_TEXT && target.type !== types.CONTENT_EMPTY
        && target.type !== types.GUTTER_LINE_NUMBERS && target.type !== types.GUTTER_LINE_DECORATIONS) return null;
      if ('isAfterLines' in target.detail && target.detail.isAfterLines) return null;
      const model = codeEditor.getModel();
      if (!model) return null;
      const line = target.position.lineNumber;
      const end = codeEditor.getScrolledVisiblePosition({ lineNumber: line, column: model.getLineMaxColumn(line) });
      if (!end) return null;
      const layout = codeEditor.getLayoutInfo();
      return {
        side, line, fontEditor: codeEditor, top: bounds.top + end.top, height: end.height,
        left: bounds.left + Math.max(end.left, layout.contentLeft),
      };
    }
    return null;
  }

  function paint() {
    annotation.hidden = true;
    if (!hit || displayed === undefined) return;
    const bounds = container.getBoundingClientRect();
    const pane = hit.fontEditor.getDomNode()?.getBoundingClientRect();
    if (!pane) return;
    const layout = hit.fontEditor.getLayoutInfo();
    const contentLeft = pane.left + layout.contentLeft;
    const contentRight = contentLeft + layout.contentWidth - 8;
    const inlineLeft = Math.max(hit.left, contentLeft) + 20;
    if (contentRight <= contentLeft || hit.top < pane.top || hit.top >= pane.bottom) return;
    hit.fontEditor.applyFontInfo(annotation);
    annotation.classList.remove('code-diff-blame-popover');
    annotation.style.left = `${inlineLeft - bounds.left}px`;
    annotation.style.top = `${hit.top - bounds.top}px`;
    annotation.style.maxWidth = `${Math.max(0, contentRight - inlineLeft)}px`;
    annotation.textContent = displayed
      ? `${displayed.authorName} · ${commitAge(displayed.authoredAt)}${displayed.subject ? ` • ${displayed.subject}` : ''}`
      : t('尚未提交');
    annotation.hidden = false;
    if (annotation.scrollWidth > annotation.clientWidth) {
      // 行尾放不下完整信息时显示浮层，保留悬停行的代码可见。
      const left = Math.max(contentLeft, contentRight - 440);
      annotation.classList.add('code-diff-blame-popover');
      annotation.style.left = `${left - bounds.left}px`;
      annotation.style.maxWidth = `${contentRight - left}px`;
      const below = hit.top + hit.height + 2;
      const height = annotation.offsetHeight;
      const bottom = pane.bottom - layout.horizontalScrollbarHeight;
      const top = below + height <= bottom ? below : Math.max(pane.top, hit.top - height - 2);
      annotation.style.top = `${top - bounds.top}px`;
    }
  }

  const lookup = createDiffBlameLookup((side, line) => {
    const source = sources[side]!;
    return nativeGit.blameLine(repoPath, source, line, source.useContents ? contents[side] : null);
  }, commit => {
    displayed = commit;
    paint();
  });

  function updateHover(refresh = false) {
    const next = pointer ? locateLine(pointer.x, pointer.y) : null;
    const model = next && editors[next.side].getModel();
    const text = next && contents[next.side];
    // Monaco 会在结尾换行后附加空行，Git 只对实际文件行提供归属。
    if (!next || !model || !text || !sources[next.side]
      || (next.line === model.getLineCount() && /[\r\n]$/.test(text))) {
      if (hit) lookup.clear();
      hit = null;
      return;
    }
    const sameLine = hit?.side === next.side && hit.line === next.line;
    hit = next;
    lookup.select(next.side, next.line);
    if (sameLine && refresh) paint();
  }

  /** 滚动或分栏布局变化后按原鼠标位置重新命中，防止结果留在已经移走的行上。 */
  function scheduleRefresh() {
    if (!pointer || refreshFrame !== undefined) return;
    annotation.hidden = true;
    refreshFrame = requestAnimationFrame(() => {
      refreshFrame = undefined;
      updateHover(true);
    });
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerType === 'touch') return;
    pointer = { x: event.clientX, y: event.clientY };
    updateHover();
  }

  function onPointerLeave() {
    pointer = null;
    updateHover();
  }

  container.addEventListener('pointermove', onPointerMove);
  container.addEventListener('pointerleave', onPointerLeave);
  const subscriptions = visibleSides.flatMap(side => [
    editors[side].onDidScrollChange(scheduleRefresh),
    editors[side].onDidLayoutChange(scheduleRefresh),
  ]);
  subscriptions.push(instance.onDidUpdateDiff(() => {
    lineChanges = undefined;
    scheduleRefresh();
  }));
  return () => {
    if (refreshFrame !== undefined) cancelAnimationFrame(refreshFrame);
    for (const subscription of subscriptions) subscription.dispose();
    container.removeEventListener('pointermove', onPointerMove);
    container.removeEventListener('pointerleave', onPointerLeave);
    lookup.dispose();
    annotation.remove();
  };
}
