import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { useHistory } from './history-store';
import { findWorktree, revertStartBlockReason, useWorkbench } from './store';
import { toWorktree, type NativeRepository } from './native-git';
import type { GitOperation, GitRevertPreview, GitRevertResult } from './types';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => true }));

const mockedInvoke = vi.mocked(invoke);
const metadata = { path: '/test/revert', name: 'revert', branch: 'main', detached: false, bare: false, isMain: true, locked: null, prunable: null, available: true };
const preview: GitRevertPreview = {
  targetRef: 'refs/heads/main', targetBranch: 'main', targetOid: 'a'.repeat(40),
  oid: 'b'.repeat(40), parents: ['c'.repeat(40), 'd'.repeat(40)],
};
const operation: GitOperation = {
  kind: 'revert', head: preview.targetOid, revertHead: preview.oid, message: 'Revert "old change"', mergeHeads: [], source: null,
};
const success: GitRevertResult = { outcome: 'reverted', commitId: 'e'.repeat(40), warning: null };
const file = { path: 'theme.ts', originalPath: null, statusIndex: 'U', statusWorktree: 'U', conflicted: true };
let repository: NativeRepository;
let tip: string;

function currentWorktree() {
  const { repositories, activeWorktreeId } = useWorkbench.getState();
  return findWorktree(repositories, activeWorktreeId)!;
}

async function reply(command: string) {
  if (command === 'git_open' || command === 'git_status') return repository;
  if (command === 'git_revert_preview') return { ...preview, targetOid: tip };
  if (command === 'git_branches') return [];
  if (command === 'git_history_ref') return { oid: tip, outgoing: { upstream: 'refs/remotes/origin/main', oids: [tip] } };
  if (command === 'git_history') return { commits: [], nextCursor: null };
  if (command === 'git_diff') return { original: 'before', modified: 'after', notice: null };
  throw new Error('意外调用 ' + command);
}

beforeEach(async () => {
  useWorkbench.getState().reset();
  useHistory.getState().reset();
  tip = preview.targetOid;
  repository = {
    ...metadata, commonDir: metadata.path + '/.git', repositoryName: metadata.name, worktrees: [metadata],
    hasHead: true, operation: null, files: [],
    remote: { remotes: ['origin'], upstream: 'origin/main', upstreamRemote: 'origin', upstreamBranch: 'main', defaultRemote: 'origin', ahead: 3, behind: 0 },
  };
  mockedInvoke.mockReset().mockImplementation(reply);
  await useWorkbench.getState().openRepository(repository.path);
  useWorkbench.getState().setView('history');
  useWorkbench.getState().setDraft({ message: '保留本地草稿' });
  await useHistory.getState().ensure(currentWorktree());
  mockedInvoke.mockClear();
});

describe('单次撤销提交', () => {
  it('按完整提交和零基父提交下标执行，互斥且确认只能使用一次，刷新状态和历史时保留筛选、草稿', async () => {
    const state = useWorkbench.getState();
    const worktree = currentWorktree();
    await useHistory.getState().setReference(worktree, preview.targetRef);
    await useHistory.getState().setQuery(worktree, '主题');
    const selected = await state.previewRevert(preview.oid);
    expect(mockedInvoke).toHaveBeenCalledWith('git_revert_preview', { repoPath: worktree.path, oid: preview.oid });
    await expect(state.revertCommit(selected, 2)).rejects.toThrow('父提交不存在');
    mockedInvoke.mockClear().mockImplementation(async command => {
      if (command !== 'git_revert') return reply(command);
      tip = success.commitId!;
      repository.remote.ahead = 4;
      return success;
    });
    const running = state.revertCommit(selected, 1);
    expect(useWorkbench.getState().busy).toBe(true);
    await expect(state.revertCommit(selected, 1)).rejects.toThrow('正在进行');
    await expect(running).resolves.toEqual(success);
    expect(mockedInvoke).toHaveBeenCalledWith('git_revert', { repoPath: worktree.path, preview: selected, parentIndex: 1 });
    expect(mockedInvoke).toHaveBeenCalledWith('git_branches', { repoPath: worktree.path });
    expect(currentWorktree().remote?.ahead).toBe(4);
    expect(useHistory.getState().sessions[worktree.id]).toMatchObject({
      snapshot: tip, reference: preview.targetRef, query: '主题', outgoing: { oids: [tip] },
    });
    expect(useWorkbench.getState()).toMatchObject({ busy: false, view: 'history', drafts: state.drafts });
    await expect(state.revertCommit(selected, 1)).rejects.toThrow();
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_revert')).toHaveLength(1);
  });

  it('分离 HEAD、演示、未提交更改和未完成操作不允许开始；预览后切换到其他分支的历史也不能执行', async () => {
    const worktree = currentWorktree();
    for (const patch of [{ detached: true }, { source: undefined }, { operation }]) {
      expect(revertStartBlockReason({ ...worktree, ...patch }, null)).toBeTruthy();
    }
    const dirty = toWorktree({ ...repository, files: [{ ...file, statusIndex: '?', statusWorktree: '?', conflicted: false }] });
    expect(revertStartBlockReason(dirty, null)).toContain('暂存区干净');
    const state = useWorkbench.getState();
    const selected = await state.previewRevert(preview.oid);
    await useHistory.getState().setReference(worktree, 'refs/remotes/origin/main');
    await expect(state.revertCommit(selected, 0)).rejects.toThrow('当前分支的提交历史');
    await expect(state.previewRevert(preview.oid)).rejects.toThrow('当前分支的提交历史');
    expect(mockedInvoke).not.toHaveBeenCalledWith('git_revert', expect.anything());
  });

  it('同一仓库后台推送期间不能预览或执行撤销', async () => {
    const state = useWorkbench.getState();
    const selected = await state.previewRevert(preview.oid);
    mockedInvoke.mockResolvedValueOnce({ warning: null });
    const pushing = state.runRemote('push');
    expect(useWorkbench.getState().busy).toBe(false);
    const blocked = [state.previewRevert(preview.oid), state.revertCommit(selected, 0)];
    await Promise.all(blocked.map(request => expect(request).rejects.toThrow('正在进行')));
    await pushing;
    expect(mockedInvoke).not.toHaveBeenCalledWith('git_revert', expect.anything());
  });

  it('根提交允许使用下标 0，空撤销不切换视图或清空草稿', async () => {
    const state = useWorkbench.getState();
    mockedInvoke.mockResolvedValueOnce({ ...preview, parents: [] });
    const selected = await state.previewRevert(preview.oid);
    mockedInvoke.mockResolvedValueOnce({ outcome: 'empty', commitId: null, warning: null });
    await expect(state.revertCommit(selected, 0)).resolves.toMatchObject({ outcome: 'empty', commitId: null });
    expect(useWorkbench.getState()).toMatchObject({ view: 'history', error: null, drafts: state.drafts });
  });

  it('历史展示的 HEAD 落后于原生预览时要求重新读取', async () => {
    tip = 'f'.repeat(40);
    await expect(useWorkbench.getState().previewRevert(preview.oid)).rejects.toThrow('刷新提交历史');
  });

  it('切换仓库后旧确认和晚到的预览均失效，分支名和提交相同也不能复用', async () => {
    const state = useWorkbench.getState();
    const selected = await state.previewRevert(preview.oid);
    let resolve!: (preview: GitRevertPreview) => void;
    mockedInvoke.mockImplementationOnce(() => new Promise<GitRevertPreview>(done => { resolve = done; }));
    const pending = state.previewRevert(preview.oid);
    const other = { ...metadata, path: '/test/another' };
    repository = { ...repository, ...other, commonDir: other.path + '/.git', worktrees: [other] };
    await state.openRepository(other.path);
    resolve(preview);
    await expect(pending).rejects.toThrow('工作区状态已变化');
    await expect(state.revertCommit(selected, 0)).rejects.toThrow('工作区状态已变化');
    expect(mockedInvoke).not.toHaveBeenCalledWith('git_revert', expect.anything());
  });

  it('Git 报错后重读工作区、分支和历史，保留原始错误并消费确认', async () => {
    const state = useWorkbench.getState();
    const selected = await state.previewRevert(preview.oid);
    mockedInvoke.mockRejectedValueOnce('Git: index.lock');
    await expect(state.revertCommit(selected, 0)).rejects.toThrow('index.lock');
    for (const command of ['git_status', 'git_branches', 'git_history_ref']) expect(mockedInvoke).toHaveBeenCalledWith(command, expect.anything());
    expect(useWorkbench.getState()).toMatchObject({ busy: false, error: 'Git: index.lock' });
    await expect(state.revertCommit(selected, 0)).rejects.toThrow('工作区状态已变化');
  });
});

describe('撤销冲突和恢复', () => {
  it.each(['continue', 'abort'])('冲突切入本地更改，%s 复核 HEAD、撤销目标和分支，保留普通草稿', async action => {
    const state = useWorkbench.getState();
    const selected = await state.previewRevert(preview.oid);
    repository = { ...repository, operation, files: [file] };
    mockedInvoke.mockResolvedValueOnce({ outcome: 'conflicts', commitId: null, warning: null });
    await state.revertCommit(selected, 0);
    expect(useWorkbench.getState()).toMatchObject({ view: 'changes', selection: { fileId: file.path } });
    await expect(state.continueRevert()).rejects.toThrow('解决冲突');
    if (action === 'continue') {
      repository.files = [{ ...file, statusIndex: 'M', statusWorktree: 'M', conflicted: false }];
      await state.refresh();
      await expect(state.continueRevert()).rejects.toThrow('修改未暂存');
      repository.files[0].statusWorktree = ' ';
      await state.refresh();
    }
    repository = { ...repository, operation: null, files: [] };
    const result = action === 'continue' ? success : { outcome: 'aborted', commitId: null, warning: null };
    mockedInvoke.mockResolvedValueOnce(result);
    await expect(action === 'continue' ? state.continueRevert() : state.abortRevert()).resolves.toEqual(result);
    expect(mockedInvoke).toHaveBeenCalledWith('git_revert_' + action, {
      repoPath: repository.path, expectedRef: preview.targetRef, expectedHead: operation.head, expectedRevertHead: operation.revertHead,
    });
    expect(currentWorktree().operation).toBeNull();
    expect(useWorkbench.getState().drafts).toEqual(state.drafts);
  });

  it('多步撤销不能从应用接管', async () => {
    repository.operation = { ...operation, revertHead: null };
    const state = useWorkbench.getState();
    await state.refresh();
    await expect(state.continueRevert()).rejects.toThrow('工作区状态已变化');
    await expect(state.abortRevert()).rejects.toThrow('工作区状态已变化');
    expect(mockedInvoke.mock.calls.some(([command]) => command.startsWith('git_revert'))).toBe(false);
  });

  it('挂起后可以继续，完成后的读取问题作为警告返回，清除已结束的操作状态', async () => {
    const state = useWorkbench.getState();
    const selected = await state.previewRevert(preview.oid);
    repository.operation = operation;
    mockedInvoke.mockResolvedValueOnce({ outcome: 'pending', commitId: null, warning: '检查失败' });
    await state.revertCommit(selected, 0);
    expect(useWorkbench.getState()).toMatchObject({ view: 'changes', error: '检查失败' });
    mockedInvoke.mockResolvedValueOnce(success).mockRejectedValueOnce('目录不可用');
    await expect(state.continueRevert()).resolves.toMatchObject({ outcome: 'reverted', warning: '操作已完成，但刷新失败：目录不可用' });
    expect(currentWorktree().operation).toBeNull();
    expect(currentWorktree().remote).toBeUndefined();
    expect(useWorkbench.getState().busy).toBe(false);
  });
});
