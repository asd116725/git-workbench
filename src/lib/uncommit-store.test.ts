import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { useHistory } from './history-store';
import type { HistoryOutgoing } from './history-types';
import type { NativeRepository } from './native-git';
import { findWorktree, uncommitUpstreamBlockReason, useWorkbench } from './store';
import type { GitUncommitPreview, GitUncommitResult } from './types';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => true }));

const mockedInvoke = vi.mocked(invoke);
const metadata = { path: '/test/undo', name: 'undo', branch: 'main', detached: false, bare: false, isMain: true, locked: null, prunable: null, available: true };
const original = 'a'.repeat(40);
const reversal = 'b'.repeat(40);
const base = 'c'.repeat(40);
const upstream = 'refs/remotes/origin/main';
const success: GitUncommitResult = { message: 'feat: 新增功能\n\n保留正文和空行。\n第二行', warning: null };
const staged = { path: 'example.ts', originalPath: null, statusIndex: 'M', statusWorktree: ' ', conflicted: false };
let repository: NativeRepository;
let head: string;
let outgoing: HistoryOutgoing;

function currentWorktree() {
  const { repositories, activeWorktreeId } = useWorkbench.getState();
  return findWorktree(repositories, activeWorktreeId)!;
}

function preview(): GitUncommitPreview {
  return {
    targetRef: 'refs/heads/main', targetBranch: 'main', targetOid: head, oid: original, baseOid: base,
    upstreamRef: upstream, upstreamOid: base, upstreamRemote: 'origin', upstreamBranch: 'main',
  };
}

async function reply(command: string) {
  if (command === 'git_open' || command === 'git_status') return repository;
  if (command === 'git_branches') return [];
  if (command === 'git_history_ref') return { oid: head, outgoing };
  if (command === 'git_history') return { commits: [], nextCursor: null };
  if (command === 'git_diff') return { original: 'old', modified: 'new', notice: null };
  if (command === 'git_uncommit_preview') return preview();
  if (command === 'git_uncommit') {
    head = base;
    outgoing = { upstream, oids: [] };
    repository = { ...repository, files: [staged], remote: { ...repository.remote, ahead: 0 } };
    return success;
  }
  throw new Error('意外调用 ' + command);
}

async function openHistory(paired = false) {
  head = paired ? reversal : original;
  outgoing = paired ? { upstream, oids: [head, original], recoveryOid: original } : { upstream, oids: [head] };
  const state = useWorkbench.getState();
  await state.openRepository(repository.path);
  state.setView('history');
  await useHistory.getState().ensure(currentWorktree());
  mockedInvoke.mockClear();
  return useWorkbench.getState();
}

beforeEach(() => {
  useWorkbench.getState().reset();
  useHistory.getState().reset();
  repository = {
    ...metadata, commonDir: metadata.path + '/.git', repositoryName: metadata.name, worktrees: [metadata],
    hasHead: true, operation: null, files: [],
    remote: { remotes: ['origin'], upstream: 'origin/main', upstreamRemote: 'origin', upstreamBranch: 'main', upstreamRef: upstream, defaultRemote: 'origin', ahead: 1, behind: 0 },
  };
  mockedInvoke.mockReset().mockImplementation(reply);
});

describe('撤回到暂存区', () => {
  it.each([false, true])('配对恢复 %s，撤回后选中暂存文件、回填原始说明并刷新待推送状态', async paired => {
    repository.remote.ahead = paired ? 2 : 1;
    const state = await openHistory(paired);
    const worktree = currentWorktree();
    await useHistory.getState().setQuery(worktree, '新增功能');
    const selected = await state.previewUncommit(original, head);
    expect(mockedInvoke).toHaveBeenCalledWith('git_uncommit_preview', { repoPath: metadata.path, oid: original, expectedHead: paired ? reversal : original });
    const running = state.uncommit(selected);
    expect(useWorkbench.getState().busy).toBe(true);
    await expect(state.uncommit(selected)).rejects.toThrow('正在进行');
    await expect(running).resolves.toEqual(success);
    expect(mockedInvoke).toHaveBeenCalledWith('git_uncommit', { repoPath: metadata.path, preview: selected });
    expect(mockedInvoke).toHaveBeenCalledWith('git_diff', { repoPath: metadata.path, path: staged.path, area: 'staged' });
    expect(mockedInvoke).toHaveBeenCalledWith('git_branches', { repoPath: metadata.path });
    expect(currentWorktree().remote?.ahead).toBe(0);
    expect(useWorkbench.getState()).toMatchObject({
      busy: false, view: 'changes', selection: { fileId: staged.path, area: 'staged' },
      drafts: { [worktree.id]: { message: success.message } },
    });
    expect(useHistory.getState().sessions[worktree.id]).toMatchObject({ snapshot: base, query: '新增功能', outgoing: { oids: [] } });
    expect(mockedInvoke).not.toHaveBeenCalledWith('git_revert', expect.anything());
  });

  it('原有草稿和预览期间写入的内容都不能被覆盖', async () => {
    const state = await openHistory(true);
    state.setDraft({ message: '原草稿' });
    const selected = await state.previewUncommit(original, head);
    const draft = { message: '原草稿\n\n保留这些修改' };
    state.setDraft(draft);
    await state.uncommit(selected);
    expect(useWorkbench.getState().drafts[state.activeWorktreeId]).toEqual(draft);
  });

  it('单条必须是当前 HEAD，已抵消的两条必须同时待推送且只能成对恢复', async () => {
    const state = await openHistory(true);
    await expect(state.previewUncommit(reversal, head)).rejects.toThrow('刷新提交历史');
    await expect(state.previewUncommit(original, original)).rejects.toThrow('刷新提交历史');
    const selected = await state.previewUncommit(original, head);
    outgoing = { upstream, oids: [reversal], recoveryOid: original };
    await useHistory.getState().checkForUpdates(currentWorktree());
    await expect(state.uncommit(selected)).rejects.toThrow('刷新提交历史');
    outgoing = { upstream, oids: [reversal, original] };
    await useHistory.getState().checkForUpdates(currentWorktree());
    await expect(state.previewUncommit(original, head)).rejects.toThrow('刷新提交历史');
    expect(mockedInvoke).not.toHaveBeenCalledWith('git_uncommit', expect.anything());
  });

  it('无法确认上游、已暂存其他文件、仅筛选其他分支时均不写入', async () => {
    const state = await openHistory();
    const worktree = currentWorktree();
    expect(uncommitUpstreamBlockReason(worktree, upstream)).toBeNull();
    for (const ref of [undefined, 'refs/heads/main', 'refs/remotes/another/main']) {
      expect(uncommitUpstreamBlockReason(worktree, ref)).toContain('远程上游');
    }
    const selected = await state.previewUncommit(original, head);
    repository = { ...repository, files: [staged] };
    await state.refresh();
    await expect(state.uncommit(selected)).rejects.toThrow('暂存区干净');
    repository = { ...repository, files: [], remote: { ...repository.remote, upstreamRemote: '.' } };
    await state.refresh();
    await expect(state.uncommit(selected)).rejects.toThrow('远程上游');
    await useHistory.getState().setReference(currentWorktree(), 'refs/remotes/origin/main');
    await expect(state.uncommit(selected)).rejects.toThrow('当前分支的提交历史');
    expect(mockedInvoke).not.toHaveBeenCalledWith('git_uncommit', expect.anything());
  });

  it('切换仓库后，即使分支与 HEAD 相同也不能复用旧确认和晚到的预览', async () => {
    const state = await openHistory();
    const selected = await state.previewUncommit(original, head);
    let resolve!: (preview: GitUncommitPreview) => void;
    mockedInvoke.mockImplementationOnce(() => new Promise<GitUncommitPreview>(done => { resolve = done; }));
    const pending = state.previewUncommit(original, head);
    const other = { ...metadata, path: '/test/other' };
    repository = { ...repository, ...other, commonDir: other.path + '/.git', worktrees: [other] };
    await openHistory();
    resolve(preview());
    await expect(pending).rejects.toThrow('工作区状态已变化');
    await expect(state.uncommit(selected)).rejects.toThrow('工作区状态已变化');
    expect(mockedInvoke).not.toHaveBeenCalledWith('git_uncommit', expect.anything());
  });

  it('原生核对失败时保留草稿和历史视图，消耗旧确认且不降级为反向提交', async () => {
    const state = await openHistory();
    state.setDraft({ message: '未完成' });
    const selected = await state.previewUncommit(original, head);
    mockedInvoke.mockRejectedValueOnce('远端已更新');
    await expect(state.uncommit(selected)).rejects.toThrow('远端已更新');
    expect(useWorkbench.getState()).toMatchObject({
      busy: false, error: '远端已更新', view: 'history', drafts: { [state.activeWorktreeId]: { message: '未完成' } },
    });
    for (const command of ['git_status', 'git_branches', 'git_history_ref']) expect(mockedInvoke).toHaveBeenCalledWith(command, expect.anything());
    await expect(state.uncommit(selected)).rejects.toThrow('工作区状态已变化');
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_uncommit')).toHaveLength(1);
    expect(mockedInvoke).not.toHaveBeenCalledWith('git_revert', expect.anything());
  });

  it('操作成功但状态读取失败时仍回填原说明并返回警告', async () => {
    const state = await openHistory();
    const selected = await state.previewUncommit(original, head);
    mockedInvoke.mockResolvedValueOnce(success).mockRejectedValueOnce('无法读取');
    await expect(state.uncommit(selected)).resolves.toEqual({ ...success, warning: '操作已完成，但刷新失败：无法读取' });
    expect(currentWorktree().remote).toBeUndefined();
    expect(useWorkbench.getState()).toMatchObject({ busy: false, view: 'changes', drafts: { [state.activeWorktreeId]: { message: success.message } } });
  });
});
