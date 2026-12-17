import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { revertParentLabel } from '../lib/revert-view';
import { commitBlockReason } from '../lib/merge-view';
import type { GitOperation, Worktree } from '../lib/types';
import { MergeStatusBanner } from './MergeStatusBanner';

const operation: GitOperation = {
  kind: 'revert', head: 'a'.repeat(40), revertHead: 'b'.repeat(40), mergeHeads: [], message: 'Revert', source: null,
};
const worktree: Worktree = {
  id: 'work', name: 'work', path: '/test/work', branch: 'main', source: 'native', operation, commits: [], files: [],
};

describe('撤销提交的展示与恢复操作', () => {
  it('合并说明只标注明确的两个分支，不从当前分支猜测历史主线', () => {
    const subject = "Merge branch 'topic' into gray";
    expect(revertParentLabel(subject, 0)).toBe('合并前的 gray');
    expect(revertParentLabel(subject, 1)).toBe('topic');
    expect(revertParentLabel(subject, 2)).toBe('合入的提交');
    expect(revertParentLabel('Merge pull request #8', 0)).toBe('合并前的主线');
  });

  it('单次撤销通过顶部继续，普通提交仍被阻止', () => {
    const html = renderToStaticMarkup(<MergeStatusBanner worktree={worktree} />);
    expect(html).toContain('正在撤销提交 bbbbbbb');
    expect(html).toContain('中止撤销');
    expect(html).toContain('继续撤销');
    expect(html).not.toContain('外部工具');
    expect(commitBlockReason(worktree, '草稿')).toContain('顶部操作栏');
  });

  it('冲突未解决时仅允许中止', () => {
    const target: Worktree = { ...worktree, files: [{
      id: 'file', path: 'file', language: 'plaintext', head: null, index: null, working: null,
      git: { statusIndex: 'U', statusWorktree: 'U', originalPath: null, conflicted: true },
    }] };
    const html = renderToStaticMarkup(<MergeStatusBanner worktree={target} />);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>继续撤销/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>中止撤销/);
  });

  it('批量撤销和分离 HEAD 沿用外部恢复提示', () => {
    for (const target of [{ ...worktree, detached: true }, { ...worktree, operation: { ...operation, revertHead: null } }]) {
      const html = renderToStaticMarkup(<MergeStatusBanner worktree={target} />);
      expect(html).toContain('请在外部工具中完成或中止');
      expect(html).not.toContain('继续撤销');
    }
  });
});
