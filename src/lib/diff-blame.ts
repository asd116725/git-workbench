import type { GitLineCommit } from './types';

export type DiffSide = 'original' | 'modified';

/** 每个 Diff 快照独立缓存；同时最多查询一行，只向当前行展示结果。 */
export function createDiffBlameLookup(
  read: (side: DiffSide, line: number) => Promise<GitLineCommit | null>,
  show: (commit: GitLineCommit | null | undefined) => void,
) {
  const cache = new Map<string, GitLineCommit | null>();
  let selected: { side: DiffSide; line: number; key: string } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reading = false;
  let disposed = false;

  async function flush() {
    if (!selected || timer !== undefined) return;
    const { side, line, key } = selected;
    if (cache.has(key)) {
      show(cache.get(key));
      return;
    }
    if (reading) return;
    reading = true;
    try {
      const commit = await read(side, line);
      if (disposed) return;
      if (cache.size >= 256) cache.delete(cache.keys().next().value!);
      cache.set(key, commit);
      if (selected?.key === key) show(commit);
    } catch {
      // 归属查询失败时保持 Diff 可读，下次悬停仍可重试。
    } finally {
      reading = false;
      if (selected?.key !== key) void flush();
    }
  }

  function clear() {
    clearTimeout(timer);
    timer = undefined;
    selected = null;
    show(undefined);
  }

  return {
    select(side: DiffSide, line: number) {
      const key = `${side}:${line}`;
      if (selected?.key === key) return;
      clear();
      selected = { side, line, key };
      if (cache.has(key)) {
        show(cache.get(key));
        return;
      }
      timer = setTimeout(() => {
        timer = undefined;
        void flush();
      }, 150);
    },
    clear,
    dispose() {
      disposed = true;
      clear();
    },
  };
}
