import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { findWorktree, useWorkbench } from './store';
import { useHistory } from './history-store';
import type { NativeRepository } from './native-git';
import type { GitMergePreview, GitRemoteResult } from './types';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: vi.fn(() => true) }));

const metadata = { path: '/test/remote', name: 'remote', branch: 'main', detached: false, bare: false, isMain: true, locked: null, prunable: null, available: true };
const initial: NativeRepository = {
  path: metadata.path, name: metadata.name, branch: metadata.branch, commonDir: `${metadata.path}/.git`,
  repositoryName: 'remote', worktrees: [metadata], hasHead: true, operation: null, files: [],
  remote: { remotes: ['origin'], upstream: 'origin/main', upstreamRemote: 'origin', upstreamBranch: 'main', defaultRemote: 'origin', ahead: 3, behind: 0 },
};
const mockedInvoke = vi.mocked(invoke);
let repository: NativeRepository;

function currentWorktree() {
  const state = useWorkbench.getState();
  return findWorktree(state.repositories, state.activeWorktreeId)!;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function reply(command: string) {
  if (command === 'git_open' || command === 'git_status') return repository;
  if (command === 'git_branches') return [];
  if (command === 'git_history_ref') return { oid: null };
  if (command === 'git_commit') return { commitId: 'new-commit' };
  if (command === 'git_diff') return { original: 'before', modified: 'after', notice: null };
  if (['git_fetch', 'git_pull', 'git_push'].includes(command)) return { warning: null };
}

beforeEach(() => {
  vi.mocked(isTauri).mockReturnValue(true);
  useWorkbench.getState().reset();
  useHistory.getState().reset();
  repository = { ...initial, remote: { ...initial.remote } };
  mockedInvoke.mockReset();
  mockedInvoke.mockImplementation(reply);
});

describe('远程操作与状态刷新', () => {
  it.each(['fetch', 'pull', 'push'] as const)('%s 调用真实接口并刷新计数、分支和已打开的历史，保留草稿', async action => {
    await useWorkbench.getState().openRepository(repository.path);
    useWorkbench.getState().setDraft({ message: '保留草稿' });
    await useHistory.getState().ensure(currentWorktree());
    mockedInvoke.mockClear();
    repository = { ...repository, remote: { ...repository.remote, ahead: 0 } };
    await expect(useWorkbench.getState().runRemote(action)).resolves.toEqual({ warning: null });
    expect(mockedInvoke).toHaveBeenCalledWith(`git_${action}`, action === 'push' ? {
      repoPath: repository.path, remote: null,
      expected: { commonDir: repository.commonDir, branch: 'main', remote: 'origin', targetBranch: 'main', setUpstream: false },
    } : { repoPath: repository.path });
    expect(mockedInvoke).toHaveBeenCalledWith('git_status', { repoPath: repository.path });
    expect(mockedInvoke).toHaveBeenCalledWith('git_branches', { repoPath: repository.path });
    expect(mockedInvoke).toHaveBeenCalledWith('git_history_ref', { repoPath: repository.path, reference: null });
    expect(currentWorktree().remote?.ahead).toBe(0);
    expect(useWorkbench.getState().drafts[currentWorktree().id].message).toBe('保留草稿');
    expect(useWorkbench.getState()).toMatchObject({ busy: false, remoteOperation: null });
  });

  it('无上游时传递用户选定的远程，读取建立后的跟踪信息', async () => {
    repository = { ...repository, remote: { remotes: ['backup', 'team'], upstream: null, upstreamRemote: null, upstreamBranch: null, defaultRemote: null, ahead: null, behind: null } };
    await useWorkbench.getState().openRepository(repository.path);
    repository = { ...repository, remote: { ...repository.remote, upstream: 'team/main', upstreamRemote: 'team', upstreamBranch: 'main', defaultRemote: 'team', ahead: 0, behind: 0 } };
    await useWorkbench.getState().runRemote('push', 'team');
    expect(mockedInvoke).toHaveBeenCalledWith('git_push', {
      repoPath: repository.path, remote: 'team',
      expected: { commonDir: repository.commonDir, branch: 'main', remote: 'team', targetBranch: 'main', setUpstream: true },
    });
    expect(currentWorktree().remote?.upstream).toBe('team/main');
  });

  it.each([false, true])('另一个仓库可提交，推送结果只回写原仓库（失败：%s）', async failed => {
    const otherPath = '/test/other';
    const otherMetadata = { ...metadata, path: otherPath, name: 'other', branch: 'topic' };
    let other: NativeRepository = {
      ...initial, ...otherMetadata, commonDir: `${otherPath}/.git`, repositoryName: 'other',
      worktrees: [otherMetadata], files: [{ path: 'other.ts', statusIndex: 'M', statusWorktree: ' ', originalPath: null, conflicted: false }],
    };
    const push = deferred<GitRemoteResult>();
    const commit = deferred<{ commitId: string }>();
    mockedInvoke.mockImplementation((command, args) => {
      if (command === 'git_open' || command === 'git_status') {
        const target = args as { path?: string; repoPath?: string };
        return Promise.resolve((target.path ?? target.repoPath) === otherPath ? other : repository);
      }
      if (command === 'git_push') return push.promise;
      if (command === 'git_commit') return commit.promise;
      return reply(command);
    });
    const state = useWorkbench.getState();
    await state.openRepository(otherPath);
    const otherId = currentWorktree().id;
    await state.openRepository(metadata.path);
    const sourceId = currentWorktree().id;
    const pendingPush = state.runRemote('push');
    let pendingCommit: Promise<string> | undefined;
    try {
      state.selectWorktree(otherId);
      expect(currentWorktree().id).toBe(otherId);
      await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));

      state.setDraft({ message: '另一个仓库的提交' });
      pendingCommit = state.commit();
      expect(mockedInvoke).toHaveBeenCalledWith('git_commit', { repoPath: otherPath, summary: '另一个仓库的提交', description: '' });
      if (failed) {
        push.reject('连接失败');
        await expect(pendingPush).rejects.toThrow('连接失败');
      } else {
        repository = { ...repository, remote: { ...repository.remote, ahead: 0 } };
        push.resolve({ warning: null });
        await pendingPush;
      }

      const afterPush = useWorkbench.getState();
      expect(afterPush).toMatchObject({
        activeWorktreeId: otherId, busy: false, error: null,
        drafts: { [otherId]: { message: '另一个仓库的提交' } },
        repositoryOperations: { [`native-repository:${other.commonDir}`]: { kind: 'commit', worktreeId: otherId } },
      });
      expect(afterPush.repositoryOperationIssues[sourceId]?.message).toBe(failed ? '连接失败' : undefined);
      expect(afterPush.repositoryOperationIssues[otherId]).toBeUndefined();
      expect(findWorktree(afterPush.repositories, sourceId)?.remote?.ahead).toBe(failed ? 3 : 0);
      expect(currentWorktree().files[0]?.id).toBe('other.ts');
      other = { ...other, files: [] };
      commit.resolve({ commitId: 'other-commit' });
      await expect(pendingCommit).resolves.toBe('other-commit');
      expect(currentWorktree().id).toBe(otherId);
    } finally {
      push.resolve({ warning: null });
      commit.resolve({ commitId: 'other-commit' });
      await Promise.allSettled([pendingPush, pendingCommit]);
    }
  });

  it.each(['push', 'commit'] as const)('%s 期间可查看同仓库的关联工作树，结束后原地刷新', async kind => {
    const linkedPath = '/test/linked';
    const linkedMetadata = { ...metadata, path: linkedPath, name: 'linked', branch: 'linked', isMain: false };
    repository = { ...repository, worktrees: [metadata, linkedMetadata] };
    let linked: NativeRepository = {
      ...repository, ...linkedMetadata,
      files: [{ path: 'linked.ts', statusIndex: ' ', statusWorktree: 'M', originalPath: null, conflicted: false }],
    };
    const operation = deferred<void>();
    mockedInvoke.mockImplementation((command, args) => {
      if (command === 'git_open' || command === 'git_status') {
        const target = args as { path?: string; repoPath?: string };
        return Promise.resolve((target.path ?? target.repoPath) === linkedPath ? linked : repository);
      }
      if (command === 'git_push') return operation.promise.then(() => ({ warning: null }));
      if (command === 'git_commit') return operation.promise.then(() => ({ commitId: 'new-commit' }));
      return reply(command);
    });
    const state = useWorkbench.getState();
    await state.openRepository(linkedPath);
    const linkedId = currentWorktree().id;
    await state.openRepository(metadata.path);
    if (kind === 'commit') {
      repository = { ...repository, files: [{
        path: 'source.ts', statusIndex: 'A', statusWorktree: ' ', originalPath: null, conflicted: false,
      }] };
      await state.refresh();
      state.setDraft({ message: '提交源工作树' });
    }
    const pending = kind === 'push' ? state.runRemote('push') : state.commit();
    try {
      mockedInvoke.mockClear();
      state.selectWorktree(linkedId);
      expect(currentWorktree()).toMatchObject({ id: linkedId, files: [{ id: 'linked.ts' }] });
      expect(mockedInvoke).not.toHaveBeenCalledWith('git_status', { repoPath: linkedPath });
      await expect(state.stage('linked.ts')).rejects.toThrow('Git 操作正在进行');
      expect(mockedInvoke).not.toHaveBeenCalledWith('git_stage', expect.anything());

      linked = { ...linked, files: [] };
      operation.resolve();
      await pending;
      await vi.waitFor(() => expect(currentWorktree()).toMatchObject({ id: linkedId, files: [] }));
      expect(mockedInvoke).toHaveBeenCalledWith('git_status', { repoPath: linkedPath });
    } finally {
      operation.resolve();
      await pending;
    }
  });

  it('推送中拒绝重复推送，晚到的旧刷新不能覆盖新计数', async () => {
    await useWorkbench.getState().openRepository(repository.path);
    const oldStatus = deferred<NativeRepository>();
    const pending = deferred<GitRemoteResult>();
    let statusCalls = 0;
    mockedInvoke.mockImplementation(command => {
      if (command === 'git_status' && ++statusCalls === 1) return oldStatus.promise;
      if (command === 'git_push') return pending.promise;
      return reply(command);
    });
    const refreshing = useWorkbench.getState().refresh({ silent: true });
    const pushing = useWorkbench.getState().runRemote('push');
    expect(useWorkbench.getState()).toMatchObject({ busy: false, repositoryOperations: {
      [`native-repository:${repository.commonDir}`]: { worktreeId: currentWorktree().id, branch: 'main' },
    } });
    await expect(useWorkbench.getState().runRemote('push')).rejects.toThrow('Git 操作正在进行');
    repository = { ...repository, remote: { ...repository.remote, ahead: 0 } };
    pending.resolve({ warning: null });
    await pushing;
    oldStatus.resolve({ ...initial, remote: { ...initial.remote, ahead: 99 } });
    await refreshing;
    expect(currentWorktree().remote?.ahead).toBe(0);
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_push')).toHaveLength(1);
  });

  it('远程失败后仍刷新引用，保留原始失败原因并解除锁定', async () => {
    await useWorkbench.getState().openRepository(repository.path);
    mockedInvoke.mockImplementation(command => command === 'git_pull' ? Promise.reject('分支已分叉，请先合并') : reply(command));
    repository = { ...repository, remote: { ...repository.remote, behind: 2 } };
    await expect(useWorkbench.getState().runRemote('pull')).rejects.toThrow('分支已分叉，请先合并');
    expect(currentWorktree().remote?.behind).toBe(2);
    expect(useWorkbench.getState()).toMatchObject({ busy: false, remoteOperation: null, error: '分支已分叉，请先合并' });
  });

  it('推送成功但状态读取失败只返回警告，隐藏失效的待推送数字', async () => {
    await useWorkbench.getState().openRepository(repository.path);
    mockedInvoke.mockImplementation(command => command === 'git_status' ? Promise.reject('暂时不可读') : reply(command));
    await expect(useWorkbench.getState().runRemote('push')).resolves.toEqual({ warning: '操作已完成，但刷新失败：暂时不可读' });
    expect(currentWorktree().remote).toBeUndefined();
    expect(useWorkbench.getState().busy).toBe(false);
  });

  it('提交与自动刷新都更新远程计数', async () => {
    repository = { ...repository, files: [{ path: 'index.ts', statusIndex: 'M', statusWorktree: ' ', originalPath: null, conflicted: false }] };
    await useWorkbench.getState().openRepository(repository.path);
    useWorkbench.getState().setDraft({ message: '新增提交' });
    repository = { ...repository, files: [], remote: { ...repository.remote, ahead: 4 } };
    await useWorkbench.getState().commit();
    expect(currentWorktree().remote?.ahead).toBe(4);
    repository = { ...repository, remote: { ...repository.remote, ahead: 0 } };
    await useWorkbench.getState().refresh({ silent: true });
    expect(currentWorktree().remote?.ahead).toBe(0);
  });

  it('不满足远程条件时不调用原生命令，空分支仍允许获取', async () => {
    repository = { ...repository, hasHead: false, remote: { ...repository.remote, upstream: null } };
    await useWorkbench.getState().openRepository(repository.path);
    mockedInvoke.mockClear();
    await expect(useWorkbench.getState().runRemote('push')).rejects.toThrow('首次提交');
    expect(mockedInvoke).not.toHaveBeenCalled();
    await expect(useWorkbench.getState().runRemote('fetch')).resolves.toEqual({ warning: null });
  });
});

describe('状态栏同步', () => {
  const upstreamRef = 'refs/remotes/origin/main';
  const preview: GitMergePreview = {
    targetRef: 'refs/heads/main', targetBranch: 'main', targetOid: 'local',
    sourceRef: upstreamRef, sourceName: 'origin/main', sourceOid: 'remote', incomingCommits: 2,
    fastForward: false, upToDate: false,
  };

  function counts(ahead: number, behind: number) {
    repository = { ...repository, remote: { ...repository.remote, upstreamRef, ahead, behind } };
  }

  function commands() {
    return mockedInvoke.mock.calls.map(([name]) => name).filter(name => ['git_fetch', 'git_pull', 'git_push', 'git_merge_preview', 'git_merge'].includes(name));
  }

  it.each(['git_fetch', 'git_pull', 'git_merge'] as const)('%s 进行中可以切换并提交另一仓库，原同步继续在原工作树执行', async waitingCommand => {
    const otherPath = '/test/sync-independent';
    const otherMetadata = { ...metadata, path: otherPath, name: 'independent', branch: 'topic' };
    const other: NativeRepository = {
      ...initial, ...otherMetadata, commonDir: `${otherPath}/.git`, worktrees: [otherMetadata],
      files: [{ path: 'other.ts', statusIndex: 'M', statusWorktree: ' ', originalPath: null, conflicted: false }],
    };
    const waiting = deferred<void>();
    const started = deferred<void>();
    counts(waitingCommand === 'git_pull' ? 0 : 3, waitingCommand === 'git_fetch' ? 0 : 2);
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open' || command === 'git_status') {
        const request = args as { path?: string; repoPath?: string };
        return (request.path ?? request.repoPath) === otherPath ? other : repository;
      }
      if (command === waitingCommand) { started.resolve(); await waiting.promise; }
      if (command === 'git_merge_preview') return preview;
      if (command === 'git_merge') { counts(4, 0); return { outcome: 'merged', commitId: 'merged', warning: null }; }
      if (command === 'git_push' || command === 'git_pull') counts(0, 0);
      return reply(command);
    });
    const state = useWorkbench.getState();
    await state.openRepository(otherPath);
    const otherId = currentWorktree().id;
    await state.openRepository(metadata.path);
    const source = currentWorktree();
    if (waitingCommand === 'git_merge') await useWorkbench.getState().synchronizeWorktree(source);
    const sync = useWorkbench.getState().synchronizeWorktree(source, waitingCommand === 'git_merge' ? preview : undefined);
    try {
      await started.promise;
      state.selectWorktree(otherId);
      expect(currentWorktree().id).toBe(otherId);
      await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
      state.setDraft({ message: '独立仓库的提交' });
      await expect(state.commit()).resolves.toBe('new-commit');
      expect(mockedInvoke).toHaveBeenCalledWith('git_commit', { repoPath: otherPath, summary: '独立仓库的提交', description: '' });
      waiting.resolve();
      await expect(sync).resolves.toEqual({ outcome: 'complete', warning: null });
      expect(currentWorktree().id).toBe(otherId);
      expect(useWorkbench.getState()).toMatchObject({ busy: false, repositoryOperations: {} });
      const mutations = mockedInvoke.mock.calls.filter(([name]) => ['git_fetch', 'git_pull', 'git_merge', 'git_push'].includes(name));
      expect(mutations.every(([, args]) => (args as { repoPath: string }).repoPath === source.path)).toBe(true);
      expect(findWorktree(useWorkbench.getState().repositories, source.id)?.remote).toMatchObject({ ahead: 0, behind: 0 });
    } finally {
      waiting.resolve();
      await Promise.allSettled([sync]);
    }
  });

  it('同仓库关联工作树可以切换查看，共享写锁随后台同步结束释放', async () => {
    const sibling = { ...metadata, path: '/test/sync-linked', branch: 'linked', isMain: false };
    counts(3, 0);
    repository = { ...repository, worktrees: [metadata, sibling] };
    const siblingRepository = { ...repository, ...sibling };
    const fetching = deferred<void>();
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open' || command === 'git_status') {
        const request = args as { path?: string; repoPath?: string };
        return (request.path ?? request.repoPath) === sibling.path ? siblingRepository : repository;
      }
      if (command === 'git_fetch') await fetching.promise;
      if (command === 'git_push') counts(0, 0);
      return reply(command);
    });
    const state = useWorkbench.getState();
    await state.openRepository(sibling.path);
    const siblingId = currentWorktree().id;
    await state.openRepository(metadata.path);
    const sync = state.synchronizeWorktree(currentWorktree());
    try {
      state.selectWorktree(siblingId);
      expect(currentWorktree().id).toBe(siblingId);
      expect(useWorkbench.getState().busy).toBe(false);
      await expect(state.runRemote('push')).rejects.toThrow('Git 操作正在进行');
      fetching.resolve();
      await sync;
      await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
      expect(currentWorktree().id).toBe(siblingId);
      expect(useWorkbench.getState().repositoryOperations).toEqual({});
    } finally {
      fetching.resolve();
      await Promise.allSettled([sync]);
    }
  });

  it.each([[3, 0, 'git_push'], [0, 2, 'git_pull'], [0, 0, null]] as const)('获取上游后按最新提交数决定操作（领先 %s，落后 %s）', async (ahead, behind, action) => {
    counts(0, 0);
    await useWorkbench.getState().openRepository(repository.path);
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_fetch') counts(ahead, behind);
      if (command === action) counts(0, 0);
      return reply(command);
    });
    await expect(useWorkbench.getState().synchronizeWorktree(currentWorktree())).resolves.toEqual({ outcome: 'complete', warning: null });
    expect(mockedInvoke).toHaveBeenCalledWith('git_fetch', { repoPath: repository.path, remote: 'origin' });
    expect(commands()).toEqual(action ? ['git_fetch', action] : ['git_fetch']);
    expect(currentWorktree().remote).toMatchObject({ ahead: 0, behind: 0 });
  });

  it.each(['merged', 'conflicts'] as const)('分叉先等待确认，合并结果为 %s 时决定是否推送', async outcome => {
    counts(3, 2);
    await useWorkbench.getState().openRepository(repository.path);
    useWorkbench.getState().setView('history');
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_merge_preview') return preview;
      if (command === 'git_merge') {
        if (outcome === 'merged') counts(4, 0);
        else repository = { ...repository, operation: { kind: 'merge', head: 'local', mergeHeads: ['remote'], source: 'origin/main', message: '合并上游' } };
        return { outcome, commitId: outcome === 'merged' ? 'merged' : null, warning: null };
      }
      if (command === 'git_push') counts(0, 0);
      return reply(command);
    });
    const worktree = currentWorktree();
    const result = await useWorkbench.getState().synchronizeWorktree(worktree);
    expect(result).toEqual({ outcome: 'confirm', preview });
    expect(commands()).toEqual(['git_fetch', 'git_merge_preview']);
    await expect(useWorkbench.getState().synchronizeWorktree(worktree, preview)).resolves.toEqual({ outcome: outcome === 'merged' ? 'complete' : 'conflicts', warning: null });
    expect(commands()).toEqual(outcome === 'merged' ? ['git_fetch', 'git_merge_preview', 'git_merge', 'git_push'] : ['git_fetch', 'git_merge_preview', 'git_merge']);
    if (outcome === 'conflicts') {
      expect(useWorkbench.getState().view).toBe('changes');
      expect(currentWorktree().operation?.kind).toBe('merge');
    }
  });

  it('确认前上游变化时停止同步', async () => {
    counts(3, 2);
    await useWorkbench.getState().openRepository(repository.path);
    mockedInvoke.mockImplementation(async command => command === 'git_merge_preview' ? preview : reply(command));
    const worktree = currentWorktree();
    await useWorkbench.getState().synchronizeWorktree(worktree);
    repository = { ...repository, remote: { ...repository.remote, upstream: 'origin/other', upstreamBranch: 'other', upstreamRef: 'refs/remotes/origin/other' } };
    await useWorkbench.getState().refresh();
    await expect(useWorkbench.getState().synchronizeWorktree(worktree, preview)).rejects.toThrow('工作区状态已变化');
    expect(commands()).toEqual(['git_fetch', 'git_merge_preview']);
  });
});

describe('后台远程检查', () => {
  it('更新共享引用、分支和历史的待推送标记，保留本地阅读状态', async () => {
    const linked = { ...metadata, path: '/test/linked', isMain: false, branch: 'topic', branchSync: { upstream: 'origin/topic', ahead: 0, behind: 0 } };
    repository = { ...repository, worktrees: [metadata, linked] };
    await useWorkbench.getState().openRepository(repository.path);
    useWorkbench.getState().setDraft({ message: '保留草稿' });
    await useHistory.getState().ensure(currentWorktree());
    const pending = deferred<GitRemoteResult>();
    mockedInvoke.mockImplementation(command => command === 'git_fetch' ? pending.promise : reply(command));
    const checking = useWorkbench.getState().checkRemote(new AbortController().signal);
    expect(useWorkbench.getState()).toMatchObject({ busy: false, refreshing: false, remoteCheck: { checking: true } });
    repository = { ...repository, remote: { ...repository.remote, ahead: 1, behind: 2 }, worktrees: [metadata, { ...linked, branchSync: { ...linked.branchSync, behind: 7 } }] };
    pending.resolve({ warning: null });
    await checking;
    expect(mockedInvoke).toHaveBeenCalledWith('git_fetch', { repoPath: repository.path, background: true });
    expect(mockedInvoke).toHaveBeenCalledWith('git_branches', { repoPath: repository.path });
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_history_ref')).toHaveLength(2);
    expect(currentWorktree().remote).toMatchObject({ ahead: 1, behind: 2 });
    expect(useWorkbench.getState().repositories[0].worktrees[1].branchSync?.behind).toBe(7);
    expect(useWorkbench.getState().drafts[currentWorktree().id].message).toBe('保留草稿');
    expect(useWorkbench.getState()).toMatchObject({ busy: false, error: null, remoteCheck: { checking: false, error: null } });
  });

  it('同仓获取在途时切换分支不会等网络、重发获取或套用上个分支的检查结果', async () => {
    await useWorkbench.getState().openRepository(repository.path);
    const fetching = deferred<GitRemoteResult>();
    mockedInvoke.mockImplementation(command => {
      if (command === 'git_fetch') return fetching.promise;
      if (command === 'git_checkout') return Promise.resolve({ branch: 'topic' });
      return reply(command);
    });
    const checking = useWorkbench.getState().checkRemote(new AbortController().signal);
    repository = { ...repository, branch: 'topic', remote: { ...repository.remote, ahead: 7 } };
    await useWorkbench.getState().checkoutBranch('refs/heads/topic');
    await vi.waitFor(() => expect(currentWorktree().remote?.ahead).toBe(7));
    await useWorkbench.getState().checkRemote(new AbortController().signal);
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_fetch')).toHaveLength(1);
    expect(useWorkbench.getState().busy).toBe(false);
    repository = initial;
    fetching.resolve({ warning: '旧分支的检查' });
    await checking;
    expect(currentWorktree()).toMatchObject({ branch: 'topic', remote: { ahead: 7 } });
    expect(useWorkbench.getState().remoteCheck).toBeNull();
  });

  it('后台失败独立保留，读取本地状态不能清除，手动获取后恢复', async () => {
    await useWorkbench.getState().openRepository(repository.path);
    mockedInvoke.mockImplementation((command, args) => command === 'git_fetch' && (args as { background?: boolean }).background
      ? Promise.reject('没有网络') : reply(command));
    await useWorkbench.getState().checkRemote(new AbortController().signal);
    expect(useWorkbench.getState()).toMatchObject({ busy: false, error: null, remoteCheck: { checking: false, error: '没有网络' } });
    await useWorkbench.getState().refresh({ silent: true });
    expect(useWorkbench.getState().remoteCheck?.error).toBe('没有网络');
    await useWorkbench.getState().runRemote('fetch');
    expect(useWorkbench.getState().remoteCheck).toMatchObject({ checking: false, error: null });
  });

  it('晚到的后台结果不能覆盖用户远程操作后的数字和检查状态', async () => {
    await useWorkbench.getState().openRepository(repository.path);
    const pending = deferred<NativeRepository>();
    mockedInvoke.mockImplementationOnce(() => Promise.resolve({ warning: null })).mockImplementationOnce(() => pending.promise);
    const checking = useWorkbench.getState().checkRemote(new AbortController().signal);
    await Promise.resolve();
    repository = { ...repository, remote: { ...repository.remote, ahead: 0 } };
    await useWorkbench.getState().runRemote('fetch');
    pending.resolve({ ...initial, remote: { ...initial.remote, ahead: 99 } });
    await checking;
    expect(currentWorktree().remote?.ahead).toBe(0);
    expect(useWorkbench.getState().remoteCheck?.error).toBeNull();
  });

  it('后台检查结束后晚到的本地刷新不会覆盖已更新的计数', async () => {
    await useWorkbench.getState().openRepository(repository.path);
    const fetching = deferred<GitRemoteResult>();
    const oldStatus = deferred<NativeRepository>();
    mockedInvoke.mockImplementationOnce(() => fetching.promise).mockImplementationOnce(() => oldStatus.promise);
    const checking = useWorkbench.getState().checkRemote(new AbortController().signal);
    const local = useWorkbench.getState().refresh();
    repository = { ...repository, remote: { ...repository.remote, ahead: 0, behind: 5 } };
    fetching.resolve({ warning: null });
    await checking;
    oldStatus.resolve(initial);
    await local;
    expect(currentWorktree().remote?.behind).toBe(5);
    expect(useWorkbench.getState().refreshing).toBe(false);
  });

  it.each(['switch', 'cleanup'])('%s 后忽略旧仓库检查结果', async reason => {
    await useWorkbench.getState().openRepository(repository.path);
    const controller = new AbortController();
    const pending = deferred<GitRemoteResult>();
    mockedInvoke.mockImplementationOnce(() => pending.promise);
    const checking = useWorkbench.getState().checkRemote(controller.signal);
    if (reason === 'switch') {
      const path = '/test/other';
      repository = { ...initial, commonDir: `${path}/.git`, path, worktrees: [{ ...metadata, path }], remote: { ...initial.remote, ahead: 5 } };
      await useWorkbench.getState().openRepository(path);
    } else controller.abort();
    pending.resolve({ warning: null });
    await checking;
    expect(currentWorktree().remote?.ahead).toBe(reason === 'switch' ? 5 : 3);
    expect(useWorkbench.getState().remoteCheck).toBeNull();
  });
});
