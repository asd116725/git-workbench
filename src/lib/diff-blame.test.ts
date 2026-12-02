import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDiffBlameLookup } from './diff-blame';
import type { GitLineCommit } from './types';

const commit = { oid: 'abc', authorName: '作者', authoredAt: 1_700_000_000, subject: '修复滚动' };

afterEach(() => vi.useRealTimers());

describe('行归属查询', () => {
  it('连续移动只查询停留行，并缓存未提交的结果', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => null);
    const show = vi.fn();
    const lookup = createDiffBlameLookup(read, show);
    lookup.select('original', 2);
    lookup.select('modified', 3);
    expect(read).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(read).toHaveBeenCalledExactlyOnceWith('modified', 3);
    expect(show).toHaveBeenLastCalledWith(null);

    lookup.clear();
    lookup.select('modified', 3);
    expect(show).toHaveBeenLastCalledWith(null);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('旧行的响应不覆盖新行，释放后也不更新视图', async () => {
    vi.useFakeTimers();
    const pending: Array<(commit: GitLineCommit) => void> = [];
    const read = vi.fn(() => new Promise<GitLineCommit>(resolve => pending.push(resolve)));
    const show = vi.fn();
    const lookup = createDiffBlameLookup(read, show);
    lookup.select('original', 2);
    await vi.runAllTimersAsync();
    lookup.select('modified', 2);
    await vi.runAllTimersAsync();
    expect(read).toHaveBeenCalledTimes(1);
    pending[0](commit);
    await vi.runAllTimersAsync();
    expect(show).not.toHaveBeenCalledWith(commit);
    expect(read).toHaveBeenLastCalledWith('modified', 2);
    lookup.dispose();
    pending[1](commit);
    await vi.runAllTimersAsync();
    expect(show).not.toHaveBeenCalledWith(commit);
  });
});
