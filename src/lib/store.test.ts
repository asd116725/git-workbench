import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getChanges, getFileStatus } from './demo-git';
import { toWorktree } from './native-git';
import type { GitBranch } from './types';
import type { NativeRepository } from './native-git';
import { useHistory } from './history-store';
import { useSidebarOrder } from './sidebar-order';
import { findWorktree, getRegisteredRepositoryPath, useWorkbench } from './store';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: vi.fn(() => true) }));

const mockedInvoke = vi.mocked(invoke);
const mainMetadata = {
  path: '/test/repository', name: 'repository', branch: 'main', detached: false,
  bare: false, isMain: true, locked: null, prunable: null, available: true,
};
const linkedMetadata = { ...mainMetadata, path: '/test/linked', name: 'linked', branch: 'feature', isMain: false };
const baseRepository: NativeRepository = {
  commonDir: '/test/repository/.git', repositoryName: 'repository', worktrees: [mainMetadata],
  path: '/test/repository', name: 'repository', branch: 'main', hasHead: true, operation: null,
  remote: { remotes: [], upstream: null, upstreamRemote: null, upstreamBranch: null, defaultRemote: null, ahead: null, behind: null },
  files: [
    { path: 'first.ts', originalPath: null, statusIndex: ' ', statusWorktree: 'M', conflicted: false },
    { path: 'second.ts', originalPath: null, statusIndex: 'M', statusWorktree: 'M', conflicted: false },
  ],
};
const mainBranch: GitBranch = {
  fullName: 'refs/heads/main', name: 'main', kind: 'local', current: true,
  worktreePath: '/test/repository', upstream: null, localName: null, ahead: null, behind: null,
  lastCommit: { shortHash: '1234567', author: '测试作者', subject: '初始提交', committedAt: 1_700_000_000 },
};
const featureBranch: GitBranch = {
  ...mainBranch, fullName: 'refs/heads/feature', name: 'feature', current: false, worktreePath: null,
};
const textDiff = { original: 'before\n', modified: 'after\n', notice: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function currentWorktree() {
  const state = useWorkbench.getState();
  return findWorktree(state.repositories, state.activeWorktreeId)!;
}

beforeEach(() => {
  vi.mocked(isTauri).mockReturnValue(true);
  mockedInvoke.mockReset();
  useWorkbench.getState().reset();
  mockedInvoke.mockImplementation(async command => {
    if (command === 'git_open' || command === 'git_status') return baseRepository;
    if (command === 'git_diff') return textDiff;
    if (command === 'git_commit') return { commitId: 'abc123' };
    if (command === 'git_branches') return [mainBranch, featureBranch];
    return undefined;
  });
});

describe('真实仓库状态与正文', () => {
  it('冲突正文随外部编辑刷新，暂存后清除冲突预览', async () => {
    let conflicted = true;
    let working = '<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> feature\n';
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_open' || command === 'git_status') return { ...baseRepository, files: [{ ...baseRepository.files[0], statusIndex: conflicted ? 'U' : 'M', statusWorktree: conflicted ? 'U' : ' ', conflicted }] };
      if (command === 'git_diff') return conflicted ? { original: null, modified: null, notice: null, conflictPreview: { ours: { text: 'ours', notice: null }, theirs: { text: 'theirs', notice: null }, working: { text: working, notice: null }, markerSize: 7 } } : textDiff;
      return undefined;
    });
    await useWorkbench.getState().openRepository('/test/repository');
    await vi.waitFor(() => expect(useWorkbench.getState().diff.file?.conflictPreview?.working.text).toBe(working));
    working = 'resolved\n';
    await useWorkbench.getState().refresh({ silent: true });
    expect(useWorkbench.getState().diff.file?.conflictPreview?.working.text).toBe(working);
    conflicted = false;
    await useWorkbench.getState().refresh({ silent: true });
    expect(useWorkbench.getState().diff.file?.conflictPreview).toBeUndefined();
    expect(useWorkbench.getState().diff.file?.index).toBe(textDiff.modified);
  });

  it('桌面端从空状态开始；打开路径后只加载当前文件的差异', async () => {
    expect(useWorkbench.getState().repositories).toEqual([]);
    expect(findWorktree([], '')).toBeUndefined();
    await useWorkbench.getState().openRepository('/test/repository/subfolder');
    expect(mockedInvoke).toHaveBeenCalledWith('git_open', { path: '/test/repository/subfolder' });
    expect(currentWorktree().source).toBe('native');
    expect(currentWorktree().files.every(file => file.working === null)).toBe(true);
    expect(getChanges(currentWorktree(), 'unstaged')).toHaveLength(2);
    expect(getChanges(currentWorktree(), 'staged')).toHaveLength(1);
    expect(useWorkbench.getState().drafts).toEqual({});
    await vi.waitFor(() => expect(useWorkbench.getState().diff.file?.working).toBe('after\n'));
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_diff')).toHaveLength(1);
  });

  it('按 Git 元数据列出权限、重命名、冲突和空文件变化', () => {
    const worktree = toWorktree({
      ...baseRepository,
      files: [
        { path: 'renamed.ts', originalPath: 'old.ts', statusIndex: 'R', statusWorktree: ' ', conflicted: false },
        { path: 'empty.txt', originalPath: null, statusIndex: '?', statusWorktree: '?', conflicted: false },
        { path: 'executable.sh', originalPath: null, statusIndex: ' ', statusWorktree: 'M', conflicted: false },
        { path: 'conflict.ts', originalPath: null, statusIndex: 'U', statusWorktree: 'U', conflicted: true },
      ],
    });
    expect(getChanges(worktree, 'staged').map(file => file.path)).toEqual(['renamed.ts']);
    expect(getChanges(worktree, 'unstaged').map(file => file.path)).toEqual(['empty.txt', 'executable.sh', 'conflict.ts']);
    expect(worktree.files.map(file => getFileStatus(file, file.path === 'renamed.ts' ? 'staged' : 'unstaged'))).toEqual(['R', 'A', 'M', 'U']);
  });

  it('快速切换文件时忽略旧差异响应，关闭标签也不会被晚到响应重新打开', async () => {
    const first = deferred<typeof textDiff>();
    const second = deferred<typeof textDiff>();
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open') return baseRepository;
      if (command === 'git_diff') return (args as { path: string }).path === 'first.ts' ? first.promise : second.promise;
      return undefined;
    });
    await useWorkbench.getState().openRepository('/test/repository');
    useWorkbench.getState().selectFile('second.ts', 'staged');
    second.resolve({ ...textDiff, modified: 'second\n' });
    await vi.waitFor(() => expect(useWorkbench.getState().diff.file?.index).toBe('second\n'));
    first.resolve({ ...textDiff, modified: 'first\n' });
    await first.promise;
    expect(useWorkbench.getState().diff.file?.id).toBe('second.ts');
    const closing = deferred<typeof textDiff>();
    mockedInvoke.mockReturnValue(closing.promise);
    useWorkbench.getState().selectFile('first.ts', 'unstaged');
    useWorkbench.getState().closeFile();
    closing.resolve(textDiff);
    await closing.promise;
    expect(useWorkbench.getState().selection).toBeNull();
    expect(useWorkbench.getState().diff.file).toBeNull();
  });

  it('保留无法显示文本的原因及读取失败信息', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    mockedInvoke.mockResolvedValue({ original: null, modified: null, notice: '二进制文件无法进行文本比较。' });
    useWorkbench.getState().selectFile('second.ts', 'staged');
    await vi.waitFor(() => expect(useWorkbench.getState().diff.notice).toContain('二进制'));
    mockedInvoke.mockRejectedValue('文件已被外部删除');
    useWorkbench.getState().selectFile('first.ts', 'unstaged');
    await vi.waitFor(() => expect(useWorkbench.getState().diff.error).toBe('文件已被外部删除'));
    expect(useWorkbench.getState().diff.file).toBeNull();
  });
});

describe('真实仓库写入', () => {
  it.each([
    ['修复刷新\n', '修复刷新', ''],
    ['修复刷新\n补充说明', '修复刷新', '补充说明'],
    ['\n  修复刷新\n\n说明第一段\n\n说明第二段\n\n', '修复刷新', '说明第一段\n\n说明第二段'],
  ])('完整草稿保留换行，提交时拆分标题与正文：%j', async (message, summary, description) => {
    await useWorkbench.getState().openRepository('/test/repository');
    useWorkbench.getState().setDraft({ message });
    expect(useWorkbench.getState().drafts[currentWorktree().id].message).toBe(message);
    await useWorkbench.getState().commit();
    expect(mockedInvoke).toHaveBeenCalledWith('git_commit', { repoPath: '/test/repository', summary, description });
    expect(useWorkbench.getState().drafts[currentWorktree().id]).toEqual({ message: '' });
  });

  it('只包含空白与换行的提交信息不能提交，且保留草稿', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    const message = '\n  \n';
    useWorkbench.getState().setDraft({ message });
    await expect(useWorkbench.getState().commit()).rejects.toThrow('请输入提交标题');
    expect(mockedInvoke.mock.calls.some(([command]) => command === 'git_commit')).toBe(false);
    expect(useWorkbench.getState().drafts[currentWorktree().id].message).toBe(message);
  });

  it('批量暂存通过一次原生请求提交全部精确路径，完成后统一刷新一次', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    mockedInvoke.mockClear();
    await useWorkbench.getState().stage(['first.ts', 'second.ts']);
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_stage')).toEqual([
      ['git_stage', { repoPath: '/test/repository', paths: ['first.ts', 'second.ts'] }],
    ]);
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_status')).toHaveLength(1);
    expect(useWorkbench.getState().busy).toBe(false);
  });

  it('批量请求失败后刷新实际索引状态并保留草稿', async () => {
    const repository = { ...baseRepository, files: [...baseRepository.files, { ...baseRepository.files[0], path: 'third.ts' }] };
    mockedInvoke.mockImplementation(async command => command === 'git_open' ? repository : textDiff);
    await useWorkbench.getState().openRepository('/test/repository');
    const draft = { message: '保留批量操作前的草稿' };
    useWorkbench.getState().setDraft(draft);
    mockedInvoke.mockClear();
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_stage') throw 'index.lock 已存在';
      if (command === 'git_status') return { ...repository, files: repository.files.map(file => file.path === 'first.ts' ? { ...file, statusIndex: 'M', statusWorktree: ' ' } : file) };
      return textDiff;
    });
    await expect(useWorkbench.getState().stage(['first.ts', 'second.ts', 'third.ts'])).rejects.toThrow('index.lock 已存在');
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_stage')).toHaveLength(1);
    expect(getChanges(currentWorktree(), 'unstaged').map(file => file.path)).toEqual(['second.ts', 'third.ts']);
    expect(useWorkbench.getState().drafts[currentWorktree().id]).toEqual(draft);
    expect(useWorkbench.getState().error).toContain('index.lock 已存在');
    expect(useWorkbench.getState().busy).toBe(false);
  });

  it.each(['stage', 'unstage'] as const)('批量 %s 一次传递文件及同名目录路径，由后端统一处理索引', async action => {
    const removed = { path: 'config', originalPath: null, statusIndex: action === 'stage' ? ' ' : 'D', statusWorktree: action === 'stage' ? 'D' : ' ', conflicted: false };
    const added = { ...removed, path: 'config/index.ts', statusIndex: action === 'stage' ? '?' : 'A', statusWorktree: action === 'stage' ? '?' : ' ' };
    const repository = { ...baseRepository, files: [added, removed] };
    mockedInvoke.mockImplementation(async command => command === 'git_open' || command === 'git_status' ? repository : textDiff);
    await useWorkbench.getState().openRepository('/test/repository');
    mockedInvoke.mockClear();
    await useWorkbench.getState()[action]([added.path, removed.path]);
    expect(mockedInvoke.mock.calls.filter(([command]) => command === `git_${action}`))
      .toEqual([[`git_${action}`, { repoPath: '/test/repository', paths: [added.path, removed.path] }]]);
  });

  it('演示模式批量暂存与取消暂存保留未选中的文件和工作区正文', async () => {
    vi.mocked(isTauri).mockReturnValue(false);
    useWorkbench.getState().reset();
    const original = currentWorktree();
    const selected = getChanges(original, 'unstaged').slice(0, 2);
    const ids = selected.map(file => file.id);
    await useWorkbench.getState().stage(ids);
    expect(getChanges(currentWorktree(), 'unstaged').some(file => ids.includes(file.id))).toBe(false);
    await useWorkbench.getState().unstage(ids);
    for (const file of currentWorktree().files) {
      const before = original.files.find(item => item.id === file.id)!;
      expect(file.working).toBe(before.working);
      if (!ids.includes(file.id)) expect(file).toEqual(before);
    }
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it('提交失败保留草稿和文件状态，错误可用于提示身份或 hook 问题', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    const draft = { message: '修复文件\n\n保留未暂存内容' };
    useWorkbench.getState().setDraft(draft);
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_commit') throw 'Author identity unknown';
      return textDiff;
    });
    await expect(useWorkbench.getState().commit()).rejects.toThrow('Author identity unknown');
    expect(useWorkbench.getState().drafts[currentWorktree().id]).toEqual(draft);
    expect(getChanges(currentWorktree(), 'staged')).toHaveLength(1);
    expect(useWorkbench.getState()).toMatchObject({ busy: false,
      repositoryOperationIssues: { [currentWorktree().id]: { message: 'Author identity unknown' } },
    });
    expect(useWorkbench.getState().repositoryOperations).toEqual({});
  });

  it('提交成功清空本仓库草稿，后续刷新失败仍返回成功 hash', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    useWorkbench.getState().setDraft({ message: '修复文件' });
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_commit') return { commitId: 'abc123' };
      if (command === 'git_status') throw '仓库暂时不可用';
      return textDiff;
    });
    await expect(useWorkbench.getState().commit()).resolves.toBe('abc123');
    expect(useWorkbench.getState().drafts[currentWorktree().id]).toEqual({ message: '' });
    expect(useWorkbench.getState().repositoryOperationIssues[currentWorktree().id]?.message).toBe('操作已完成，但刷新失败：仓库暂时不可用');
    expect(useWorkbench.getState().busy).toBe(false);
  });

  it('提交期间可操作其他仓库，提交后的刷新只回写发起工作区', async () => {
    const other = { ...mainMetadata, path: '/test/other', name: 'other', branch: 'topic' };
    let otherRepository = { ...baseRepository, ...other, repositoryName: other.name,
      commonDir: '/test/other/.git', worktrees: [other], files: [baseRepository.files[0]],
    };
    const committing = deferred<{ commitId: string }>();
    const commitStatus = deferred<NativeRepository>();
    mockedInvoke.mockImplementation(async (command, args) => {
      const target = args as { path?: string; repoPath?: string } | undefined;
      const isOther = (target?.path ?? target?.repoPath) === other.path;
      if (command === 'git_open') return isOther ? otherRepository : baseRepository;
      if (command === 'git_status') return isOther ? otherRepository : commitStatus.promise;
      if (command === 'git_commit') return committing.promise;
      if (command === 'git_diff') return textDiff;
      if (command === 'git_stage' && isOther) {
        otherRepository = { ...otherRepository, files: [{ ...otherRepository.files[0], statusIndex: 'M', statusWorktree: ' ' }] };
      }
      return undefined;
    });
    const state = useWorkbench.getState();
    await state.openRepository(other.path);
    const otherId = currentWorktree().id;
    await state.openRepository(mainMetadata.path);
    const sourceId = currentWorktree().id;
    const repositoryId = `native-repository:${baseRepository.commonDir}`;
    const snapshot = { ...baseRepository, files: [] };
    state.setDraft({ message: '原工作区的提交' });
    const pending = state.commit();
    try {
      expect(useWorkbench.getState()).toMatchObject({ busy: false,
        repositoryOperations: { [repositoryId]: { kind: 'commit', worktreeId: sourceId, branch: 'main' } },
      });
      await expect(state.commit()).rejects.toThrow('Git 操作正在进行');
      state.selectWorktree(otherId);
      await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
      await state.stage('first.ts');
      expect(mockedInvoke).toHaveBeenCalledWith('git_stage', { repoPath: other.path, paths: ['first.ts'] });
      state.setDraft({ message: '另一个仓库的草稿' });

      committing.resolve({ commitId: 'new-commit' });
      await vi.waitFor(() => expect(useWorkbench.getState().repositoryOperations[repositoryId]?.commitResult).toBe('committed'));
      commitStatus.resolve(snapshot);
      await expect(pending).resolves.toBe('new-commit');
      const result = useWorkbench.getState();
      expect(result).toMatchObject({ activeWorktreeId: otherId, busy: false, error: null,
        drafts: { [sourceId]: { message: '' }, [otherId]: { message: '另一个仓库的草稿' } },
      });
      expect(result.repositoryOperations).toEqual({});
      expect(findWorktree(result.repositories, sourceId)?.files).toEqual([]);
      expect(getChanges(currentWorktree(), 'staged').map(file => file.id)).toEqual(['first.ts']);
    } finally {
      committing.resolve({ commitId: 'new-commit' });
      commitStatus.resolve(snapshot);
      await pending;
    }
  });

  it('写操作串行并锁定工作区；旧刷新不能覆盖暂存后的状态', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    const oldStatus = deferred<NativeRepository>();
    const staging = deferred<void>();
    const staged = { ...baseRepository, files: baseRepository.files.map(file => ({ ...file, statusIndex: 'M', statusWorktree: ' ' })) };
    let statusCalls = 0;
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_status') return ++statusCalls === 1 ? oldStatus.promise : staged;
      if (command === 'git_stage') return staging.promise;
      return textDiff;
    });
    const refreshing = useWorkbench.getState().refresh();
    const stage = useWorkbench.getState().stage('first.ts');
    expect(useWorkbench.getState().busy).toBe(true);
    await expect(useWorkbench.getState().unstage('second.ts')).rejects.toThrow('正在进行');
    useWorkbench.getState().selectWorktree('other');
    expect(useWorkbench.getState().activeWorktreeId).toBe('native:/test/repository');
    staging.resolve();
    await stage;
    oldStatus.resolve(baseRepository);
    await refreshing;
    expect(getChanges(currentWorktree(), 'unstaged')).toHaveLength(0);
    expect(getChanges(currentWorktree(), 'staged')).toHaveLength(2);
    expect(useWorkbench.getState().busy).toBe(false);
    expect(useWorkbench.getState().refreshing).toBe(false);
  });

  it('提交期间新输入的草稿不会被成功回调清除', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    useWorkbench.getState().setDraft({ message: '本次提交' });
    const committing = deferred<{ commitId: string }>();
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_commit') return committing.promise;
      if (command === 'git_status') return baseRepository;
      return textDiff;
    });
    const commit = useWorkbench.getState().commit();
    const nextDraft = { message: '下次提交' };
    useWorkbench.getState().setDraft(nextDraft);
    committing.resolve({ commitId: 'abc123' });
    await commit;
    expect(useWorkbench.getState().drafts[currentWorktree().id]).toEqual(nextDraft);
  });

  it('浏览器预览继续使用演示数据，不调用真实 Git', async () => {
    vi.mocked(isTauri).mockReturnValue(false);
    useWorkbench.getState().reset();
    const worktree = currentWorktree();
    expect(worktree.source).toBeUndefined();
    await useWorkbench.getState().stage(worktree.files[0].id);
    expect(getChanges(currentWorktree(), 'staged')).toHaveLength(4);
    await expect(useWorkbench.getState().commit()).resolves.toHaveLength(8);
    expect(mockedInvoke).not.toHaveBeenCalled();
  });
});


describe('worktree 发现与归组', () => {
  it('从 linked worktree 打开时列出全部目录，重复打开同仓库不重复分组或丢失草稿', async () => {
    const main = { ...baseRepository, worktrees: [mainMetadata, linkedMetadata] };
    const linked = { ...main, path: linkedMetadata.path, name: linkedMetadata.name, branch: 'feature', files: [] };
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open' || command === 'git_status') {
        return (args as { path?: string; repoPath?: string }).path === linked.path ? linked : main;
      }
      return textDiff;
    });
    await useWorkbench.getState().openRepository(linked.path);
    expect(useWorkbench.getState().repositories).toHaveLength(1);
    expect(useWorkbench.getState().repositories[0].worktrees.map(item => item.path)).toEqual([main.path, linked.path]);
    expect(currentWorktree().branch).toBe('feature');
    const linkedDraft = { message: '分支草稿\n\n保留' };
    useWorkbench.getState().setDraft(linkedDraft);
    await useWorkbench.getState().openRepository(main.path);
    const mainDraft = { message: '主目录草稿' };
    useWorkbench.getState().setDraft(mainDraft);
    await useWorkbench.getState().openRepository(linked.path);
    expect(useWorkbench.getState().repositories).toHaveLength(1);
    expect(useWorkbench.getState().repositories[0].id).toBe('native-repository:/test/repository/.git');
    expect(findWorktree(useWorkbench.getState().repositories, `native:${main.path}`)?.files).toHaveLength(2);
    expect(useWorkbench.getState().drafts).toEqual({ [`native:${main.path}`]: mainDraft, [`native:${linked.path}`]: linkedDraft });
  });

  it('切换目录立即清空旧差异；新状态到达前不显示上一目录内容', async () => {
    const main = { ...baseRepository, worktrees: [mainMetadata, linkedMetadata] };
    const pending = deferred<NativeRepository>();
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_open') return main;
      if (command === 'git_status') return pending.promise;
      return textDiff;
    });
    await useWorkbench.getState().openRepository(main.path);
    await vi.waitFor(() => expect(useWorkbench.getState().diff.file?.path).toBe('first.ts'));
    useWorkbench.getState().selectWorktree(`native:${linkedMetadata.path}`);
    expect(useWorkbench.getState().selection).toBeNull();
    expect(useWorkbench.getState().diff.file).toBeNull();
    expect(useWorkbench.getState().refreshing).toBe(true);
    pending.resolve({ ...main, path: linkedMetadata.path, name: 'linked', branch: 'feature', files: [] });
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    expect(currentWorktree().path).toBe(linkedMetadata.path);
    expect(currentWorktree().files).toEqual([]);
  });

  it('刷新同步新增和删除的 worktree，同时保留已有目录缓存', async () => {
    const main = { ...baseRepository, worktrees: [mainMetadata, linkedMetadata] };
    mockedInvoke.mockImplementation(async command => command === 'git_open' || command === 'git_status' ? main : textDiff);
    await useWorkbench.getState().openRepository(main.path);
    const another = { ...linkedMetadata, path: '/test/another', name: 'another', branch: 'next' };
    mockedInvoke.mockImplementation(async command => command === 'git_status'
      ? { ...main, worktrees: [mainMetadata, another] } : textDiff);
    await useWorkbench.getState().refresh();
    expect(useWorkbench.getState().repositories[0].worktrees.map(item => item.path)).toEqual([main.path, another.path]);
    expect(currentWorktree().files).toHaveLength(2);
  });

  it('不可用目录和裸仓库保持可见，但不能切换为当前工作目录', async () => {
    const missing = { ...linkedMetadata, available: false, prunable: 'gitdir file points to non-existent location' };
    mockedInvoke.mockImplementation(async command => command === 'git_open'
      ? { ...baseRepository, worktrees: [mainMetadata, missing] } : textDiff);
    await useWorkbench.getState().openRepository(baseRepository.path);
    useWorkbench.getState().selectWorktree(`native:${missing.path}`);
    expect(currentWorktree().path).toBe(baseRepository.path);
    expect(useWorkbench.getState().error).toContain('不可用');
  });
});

describe('真实分支列表与切换', () => {
  it('加载全部引用；切换工作目录后晚到的列表不能覆盖新目录', async () => {
    const main = { ...baseRepository, worktrees: [mainMetadata, linkedMetadata] };
    const oldBranches = deferred<GitBranch[]>();
    let calls = 0;
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open') return main;
      if (command === 'git_status') return { ...main, path: (args as { repoPath: string }).repoPath, branch: 'feature', files: [] };
      if (command === 'git_branches') return ++calls === 1 ? oldBranches.promise : [{ ...featureBranch, current: true }];
      return textDiff;
    });
    await useWorkbench.getState().openRepository(main.path);
    const loading = useWorkbench.getState().loadBranches();
    useWorkbench.getState().selectWorktree(`native:${linkedMetadata.path}`);
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    await useWorkbench.getState().loadBranches();
    oldBranches.resolve([mainBranch]);
    await loading;
    expect(useWorkbench.getState().branches.items).toEqual([{ ...featureBranch, current: true }]);
  });

  it('分支列表读取失败单独显示错误，不改变工作目录内容', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    mockedInvoke.mockRejectedValue('无法读取引用');
    await useWorkbench.getState().loadBranches();
    expect(useWorkbench.getState().branches).toEqual({ items: [], loading: false, error: '无法读取引用' });
    expect(currentWorktree().files).toHaveLength(2);
    expect(useWorkbench.getState().error).toBeNull();
  });

  it('本地切换先公布新身份和缓存列表，慢状态或旧分支响应不能覆盖下一次切换', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    await useWorkbench.getState().loadBranches();
    const oldStatus = deferred<NativeRepository>();
    const oldBranches = deferred<GitBranch[]>();
    let branch = 'main';
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_checkout') {
        branch = (args as { fullName: string }).fullName.slice('refs/heads/'.length);
        return { branch };
      }
      if (command === 'git_status') return branch === 'feature' ? oldStatus.promise : baseRepository;
      if (command === 'git_branches') return branch === 'feature' ? oldBranches.promise : [mainBranch, featureBranch];
      return textDiff;
    });

    const completed = vi.fn();
    const first = useWorkbench.getState().checkoutBranch(featureBranch.fullName).then(completed);
    try {
      await vi.waitFor(() => expect(completed).toHaveBeenCalledOnce(), { timeout: 300 });
      expect(currentWorktree()).toMatchObject({ branch: 'feature', files: [] });
      expect(useWorkbench.getState()).toMatchObject({ busy: false, refreshing: true, diff: { file: null } });
      expect(useWorkbench.getState().branches.items.find(item => item.current)?.name).toBe('feature');
      await expect(useWorkbench.getState().stage('first.ts')).rejects.toThrow();
      await vi.waitFor(() => expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_branches')).toHaveLength(2));
      await useWorkbench.getState().checkoutBranch(mainBranch.fullName);
    } finally {
      oldStatus.resolve({ ...baseRepository, branch: 'feature', files: [] });
      oldBranches.resolve([{ ...featureBranch, current: true }]);
      await first;
    }
    await vi.waitFor(() => expect(currentWorktree().files).toHaveLength(2));
    expect(currentWorktree().branch).toBe('main');
    expect(useWorkbench.getState().branches.items.find(item => item.current)?.name).toBe('main');
  });

  it('显式切换并更新传递原生同步选项，保留已切换的警告', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    const warning = '更新失败，本地切换已完成';
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_checkout') return { branch: 'feature', warning };
      if (command === 'git_status') return { ...baseRepository, branch: 'feature', files: [] };
      return [];
    });
    await expect(useWorkbench.getState().checkoutBranch(featureBranch.fullName, true)).resolves.toEqual({ branch: 'feature', warning });
    expect(mockedInvoke).toHaveBeenCalledWith('git_checkout', { repoPath: baseRepository.path, fullName: featureBranch.fullName, syncUpstream: true });
  });

  it('切换后立即换工作树，前一个工作树的晚到读取不能抢回活动面板', async () => {
    const repository = { ...baseRepository, worktrees: [mainMetadata, linkedMetadata] };
    const pending = deferred<NativeRepository>();
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open') return repository;
      if (command === 'git_checkout') return { branch: 'topic' };
      if (command === 'git_status') return (args as { repoPath: string }).repoPath === repository.path
        ? pending.promise : { ...repository, path: linkedMetadata.path, branch: 'feature', files: [] };
      if (command === 'git_branches') return [];
      return textDiff;
    });
    await useWorkbench.getState().openRepository(repository.path);
    await useWorkbench.getState().checkoutBranch('refs/heads/topic');
    useWorkbench.getState().selectWorktree('native:' + linkedMetadata.path);
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    pending.resolve({ ...repository, branch: 'topic' });
    await pending.promise;
    await Promise.resolve();
    expect(currentWorktree()).toMatchObject({ path: linkedMetadata.path, branch: 'feature', files: [] });
  });

  it('连续切换的第二次失败时仍补读已确认的分支文件，并保留切换错误', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    const firstStatus = deferred<NativeRepository>();
    let reads = 0;
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_checkout') {
        if ((args as { fullName: string }).fullName === mainBranch.fullName) throw '分支冲突';
        return { branch: 'feature' };
      }
      if (command === 'git_status') return ++reads === 1 ? firstStatus.promise : { ...baseRepository, branch: 'feature' };
      if (command === 'git_branches') return [{ ...featureBranch, current: true }];
      return textDiff;
    });
    await useWorkbench.getState().checkoutBranch(featureBranch.fullName);
    await expect(useWorkbench.getState().checkoutBranch(mainBranch.fullName)).rejects.toThrow('分支冲突');
    firstStatus.resolve(baseRepository);
    await vi.waitFor(() => expect(currentWorktree().checkoutRead).toBeUndefined());
    expect(currentWorktree()).toMatchObject({ branch: 'feature' });
    expect(currentWorktree().files).toHaveLength(2);
    expect(useWorkbench.getState().error).toBe('分支冲突');
  });

  it.each([
    { branch: 'external', detached: false },
    { branch: 'main', detached: true },
  ])('兄弟工作树发现外部切换 $branch/$detached 后禁止使用旧索引，并在补读成功后恢复', async identity => {
    const worktrees = [mainMetadata, linkedMetadata];
    const changed = [{ ...mainMetadata, ...identity }, linkedMetadata];
    let readable = false;
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open') return { ...baseRepository, worktrees, operation: { kind: 'merge', head: 'a', mergeHeads: ['b'], message: 'merge', source: 'topic' } };
      if (command === 'git_status') {
        if ((args as { repoPath: string }).repoPath === linkedMetadata.path) {
          return { ...baseRepository, path: linkedMetadata.path, branch: linkedMetadata.branch, worktrees: changed };
        }
        if (!readable) throw '无法读取新索引';
        return { ...baseRepository, branch: identity.branch, worktrees: changed, files: [{ ...baseRepository.files[0], path: 'new.ts' }] };
      }
      return textDiff;
    });
    await useWorkbench.getState().openRepository(baseRepository.path);
    useWorkbench.getState().selectWorktree('native:' + linkedMetadata.path);
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    useWorkbench.getState().selectWorktree('native:' + mainMetadata.path);
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));

    await expect(useWorkbench.getState().stage('first.ts')).rejects.toThrow('该文件状态已变化');
    expect(mockedInvoke.mock.calls.some(([command]) => command === 'git_stage')).toBe(false);
    expect(currentWorktree().files).toEqual([]);
    expect(currentWorktree().operation).toBeUndefined();
    expect(currentWorktree().remote).toBeUndefined();
    expect(currentWorktree().checkoutRead).toMatchObject({ branch: identity.branch, error: expect.stringContaining('无法读取新索引') });

    readable = true;
    await useWorkbench.getState().refresh();
    expect(currentWorktree().checkoutRead).toBeUndefined();
    expect(currentWorktree().files.map(file => file.path)).toEqual(['new.ts']);
  });

  it('checkout 文件快照失败后离开再返回，持续显示该工作树缺失的快照', async () => {
    const repository = { ...baseRepository, worktrees: [mainMetadata, linkedMetadata] };
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open') return repository;
      if (command === 'git_checkout') return { branch: 'topic' };
      if (command === 'git_status' && (args as { repoPath: string }).repoPath === repository.path) throw '权限不足';
      if (command === 'git_status') return { ...repository, path: linkedMetadata.path, branch: 'feature', worktrees: [{ ...mainMetadata, branch: 'topic' }, linkedMetadata] };
      if (command === 'git_branches') return [];
      return textDiff;
    });
    await useWorkbench.getState().openRepository(repository.path);
    await useWorkbench.getState().checkoutBranch('refs/heads/topic');
    useWorkbench.getState().selectWorktree('native:' + linkedMetadata.path);
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    useWorkbench.getState().selectWorktree('native:' + repository.path);
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    expect(currentWorktree().checkoutRead?.error).toContain('权限不足');
  });

  it.each(['open', 'remove'])('%s 打断 checkout 文件读取后重新读当前快照', async action => {
    const repository = { ...baseRepository, worktrees: [mainMetadata, linkedMetadata] };
    const stale = deferred<NativeRepository>();
    let reads = 0;
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open') {
        if ((args as { path: string }).path === '/invalid') throw '无效仓库';
        return repository;
      }
      if (command === 'git_checkout') return { branch: 'topic' };
      if (command === 'git_status') return ++reads === 1 ? stale.promise : { ...baseRepository, branch: 'topic' };
      if (command === 'git_remove_worktree') return { warning: null };
      if (command === 'git_branches') return [];
      return textDiff;
    });
    await useWorkbench.getState().openRepository(repository.path);
    await useWorkbench.getState().checkoutBranch('refs/heads/topic');
    if (action === 'open') await expect(useWorkbench.getState().openRepository('/invalid')).rejects.toThrow('无效仓库');
    else await useWorkbench.getState().removeWorktree(useWorkbench.getState().repositories[0].id, 'native:' + linkedMetadata.path, 'delete');
    stale.resolve(repository);
    await vi.waitFor(() => expect(currentWorktree().files).toHaveLength(2));
    expect(currentWorktree().branch).toBe('topic');
    expect(useWorkbench.getState().refreshing).toBe(false);
  });

  it('静默补读成功只消除文件读取错误，保留 checkout hook 警告', async () => {
    const warning = 'hook 未完成';
    let available = false;
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_open') return baseRepository;
      if (command === 'git_checkout') return { branch: 'topic', warning };
      if (command === 'git_status') {
        if (!available) throw '无法读取目录';
        return { ...baseRepository, branch: 'topic' };
      }
      if (command === 'git_branches') return [];
      return textDiff;
    });
    await useWorkbench.getState().openRepository(baseRepository.path);
    await useWorkbench.getState().checkoutBranch('refs/heads/topic');
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    available = true;
    await useWorkbench.getState().refresh({ silent: true });
    expect(currentWorktree().files).toHaveLength(2);
    expect(currentWorktree().checkoutRead).toBeUndefined();
    expect(useWorkbench.getState().error).toBe(warning);
  });

  it('点选已被外部删除的缓存分支后重读列表，保留本地切换失败原因', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    await useWorkbench.getState().loadBranches();
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_checkout') throw '分支不存在';
      if (command === 'git_branches') return [mainBranch];
      return textDiff;
    });
    await expect(useWorkbench.getState().checkoutBranch(featureBranch.fullName)).rejects.toThrow('分支不存在');
    await vi.waitFor(() => expect(useWorkbench.getState().branches.items).toEqual([mainBranch]));
    expect(useWorkbench.getState().error).toBe('分支不存在');
  });

  it('重复打开同个分支选择器复用在途读取，显式重读仍立即查询', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    await useWorkbench.getState().loadBranches();
    const pending = deferred<GitBranch[]>();
    mockedInvoke.mockClear();
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_checkout') return { branch: 'feature' };
      if (command === 'git_status') return { ...baseRepository, branch: 'feature', files: [] };
      return pending.promise;
    });
    await useWorkbench.getState().checkoutBranch(featureBranch.fullName);
    const reopening = useWorkbench.getState().loadBranches({ allowCached: true });
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_branches')).toHaveLength(1);
    const explicit = useWorkbench.getState().loadBranches();
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_branches')).toHaveLength(2);
    pending.resolve([{ ...featureBranch, current: true }]);
    await Promise.all([reopening, explicit]);
    expect(useWorkbench.getState().branches.items[0].name).toBe('feature');
  });

  it('切换失败保留原分支、选中文件和草稿', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    const draft = { message: '继续编辑\n\n未提交' };
    useWorkbench.getState().setDraft(draft);
    const previousSelection = useWorkbench.getState().selection;
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_checkout') throw '本地修改将被覆盖';
      return textDiff;
    });
    await expect(useWorkbench.getState().checkoutBranch('refs/heads/feature')).rejects.toThrow('本地修改将被覆盖');
    expect(currentWorktree().branch).toBe('main');
    expect(currentWorktree().files).toHaveLength(2);
    expect(useWorkbench.getState().selection).toEqual(previousSelection);
    expect(useWorkbench.getState().drafts[currentWorktree().id]).toEqual(draft);
    expect(useWorkbench.getState().busy).toBe(false);
  });

  it('切换成功刷新工作目录及分支列表，保留草稿并展示新分支状态', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    const draft = { message: '下一次提交' };
    useWorkbench.getState().setDraft(draft);
    const switched = { ...baseRepository, branch: 'feature', worktrees: [{ ...mainMetadata, branch: 'feature' }, linkedMetadata], files: [] };
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_checkout') return { branch: 'feature' };
      if (command === 'git_status') return switched;
      if (command === 'git_branches') return [{ ...mainBranch, current: false }, { ...featureBranch, current: true }];
      return textDiff;
    });
    await expect(useWorkbench.getState().checkoutBranch('refs/heads/feature')).resolves.toEqual({ branch: 'feature', warning: null });
    expect(mockedInvoke).toHaveBeenCalledWith('git_checkout', { repoPath: baseRepository.path, fullName: 'refs/heads/feature' });
    expect(currentWorktree().branch).toBe('feature');
    expect(useWorkbench.getState().repositories[0].worktrees).toHaveLength(2);
    expect(useWorkbench.getState().selection).toBeNull();
    expect(useWorkbench.getState().diff.file).toBeNull();
    expect(useWorkbench.getState().drafts[currentWorktree().id]).toEqual(draft);
    expect(useWorkbench.getState().branches.items.find(branch => branch.current)?.name).toBe('feature');
  });

  it('切换完成但刷新失败仍返回成功分支名，并清掉旧文件避免误操作', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_checkout') return { branch: 'feature' };
      if (command === 'git_status') throw '目录暂时不可用';
      if (command === 'git_branches') return [{ ...featureBranch, current: true }];
      return textDiff;
    });
    await expect(useWorkbench.getState().checkoutBranch('refs/heads/feature')).resolves.toEqual({ branch: 'feature', warning: null });
    expect(currentWorktree().branch).toBe('feature');
    expect(currentWorktree().files).toEqual([]);
    expect(useWorkbench.getState().diff.file).toBeNull();
    expect(currentWorktree().checkoutRead?.error).toBe('操作已完成，但刷新失败：目录暂时不可用');
  });

  it('post-checkout hook 警告仍按切换成功刷新，提示保留到界面', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    const warning = 'post-checkout hook 执行失败，请检查 hook 日志。';
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_checkout') return { branch: 'feature', warning };
      if (command === 'git_status') return { ...baseRepository, branch: 'feature', files: [] };
      if (command === 'git_branches') return [{ ...featureBranch, current: true }];
      return textDiff;
    });
    await expect(useWorkbench.getState().checkoutBranch('refs/heads/feature')).resolves.toEqual({ branch: 'feature', warning });
    expect(currentWorktree().branch).toBe('feature');
    expect(currentWorktree().files).toEqual([]);
    expect(useWorkbench.getState().error).toBe(warning);
    expect(useWorkbench.getState().busy).toBe(false);
  });

  it('切换分支期间禁止重复写操作及更换目录', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    const pending = deferred<{ branch: string }>();
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_checkout') return pending.promise;
      if (command === 'git_status') return baseRepository;
      if (command === 'git_branches') return [mainBranch];
      return textDiff;
    });
    const switching = useWorkbench.getState().checkoutBranch('refs/heads/feature');
    await expect(useWorkbench.getState().stage('first.ts')).rejects.toThrow('正在进行');
    await expect(useWorkbench.getState().checkoutBranch('refs/heads/main')).rejects.toThrow('正在进行');
    useWorkbench.getState().selectWorktree('another');
    expect(currentWorktree().path).toBe(baseRepository.path);
    pending.resolve({ branch: 'feature' });
    await switching;
    expect(useWorkbench.getState().busy).toBe(false);
  });
});

describe('自动刷新保留阅读与编辑状态', () => {
  it('状态相同仍读取正文，读取期间保留 Diff 和草稿且不锁定界面', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    const previous = useWorkbench.getState().diff;
    const draft = { message: '尚未提交\n\n保留说明' };
    useWorkbench.getState().setDraft(draft);
    useWorkbench.setState({ error: '之前的提交错误' });
    const response = deferred<typeof textDiff>();
    mockedInvoke.mockImplementation(async command => command === 'git_status' ? baseRepository : response.promise);
    const refresh = useWorkbench.getState().refresh({ silent: true });
    await vi.waitFor(() => expect(mockedInvoke).toHaveBeenCalledWith('git_diff', { repoPath: '/test/repository', path: 'first.ts', area: 'unstaged' }));
    expect(useWorkbench.getState()).toMatchObject({ refreshing: false, busy: false, autoRefreshing: true, diff: previous });
    response.resolve({ ...textDiff, modified: '外部编辑后的内容\n' });
    await refresh;
    expect(useWorkbench.getState().diff.file?.working).toBe('外部编辑后的内容\n');
    expect(useWorkbench.getState().drafts[currentWorktree().id]).toEqual(draft);
    expect(useWorkbench.getState().error).toBe('之前的提交错误');
    expect(useWorkbench.getState().autoRefreshing).toBe(false);
  });

  it('正文与状态没有变化时复用当前 Diff 对象', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    const diff = useWorkbench.getState().diff;
    await useWorkbench.getState().refresh({ silent: true });
    expect(useWorkbench.getState().diff).toBe(diff);
  });

  it('正文相同时仍随基准提交更新行归属来源', async () => {
    let revision = 'a'.repeat(40);
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_diff') {
        return { ...textDiff, blame: { original: null, modified: { revision, path: 'first.ts', useContents: true } } };
      }
      return baseRepository;
    });
    await useWorkbench.getState().openRepository('/test/repository');
    await vi.waitFor(() => expect(useWorkbench.getState().diff.file?.blame?.modified?.revision).toBe(revision));
    revision = 'b'.repeat(40);
    await useWorkbench.getState().refresh({ silent: true });
    expect(useWorkbench.getState().diff.file?.working).toBe(textDiff.modified);
    expect(useWorkbench.getState().diff.file?.blame?.modified?.revision).toBe(revision);
  });

  it('静默读取失败保留上次正文，后续成功消除更新错误', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    const diff = useWorkbench.getState().diff;
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_status') return baseRepository;
      throw new Error('文件正在被替换');
    });
    await useWorkbench.getState().refresh({ silent: true });
    expect(useWorkbench.getState().diff).toBe(diff);
    expect(useWorkbench.getState().autoRefreshError).toContain('当前显示上次结果');
    mockedInvoke.mockImplementation(async command => command === 'git_status' ? baseRepository : textDiff);
    await useWorkbench.getState().refresh({ silent: true });
    expect(useWorkbench.getState().autoRefreshError).toBeNull();
  });

  it('静默状态读取失败不清空列表或正文', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    const previous = useWorkbench.getState();
    mockedInvoke.mockRejectedValue('仓库不可访问');
    await useWorkbench.getState().refresh({ silent: true });
    expect(useWorkbench.getState().repositories).toBe(previous.repositories);
    expect(useWorkbench.getState().diff).toBe(previous.diff);
    expect(useWorkbench.getState().autoRefreshError).toContain('仓库不可访问');
    expect(useWorkbench.getState().autoRefreshing).toBe(false);
  });

  it('静默状态请求期间关闭文件，响应不会重新打开标签', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    const status = deferred<NativeRepository>();
    mockedInvoke.mockClear();
    mockedInvoke.mockImplementation(async command => command === 'git_status' ? status.promise : textDiff);
    const refresh = useWorkbench.getState().refresh({ silent: true });
    useWorkbench.getState().closeFile();
    status.resolve(baseRepository);
    await refresh;
    expect(useWorkbench.getState().selection).toBeNull();
    expect(useWorkbench.getState().diff.file).toBeNull();
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_diff')).toHaveLength(0);
  });

  it('静默正文请求期间切换文件，旧正文不能覆盖当前选择', async () => {
    await useWorkbench.getState().openRepository('/test/repository');
    const response = deferred<typeof textDiff>();
    mockedInvoke.mockClear();
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_status') return baseRepository;
      return (args as { path: string }).path === 'first.ts' ? response.promise : { ...textDiff, modified: 'second\n' };
    });
    const refresh = useWorkbench.getState().refresh({ silent: true });
    await vi.waitFor(() => expect(mockedInvoke).toHaveBeenCalledWith('git_diff', { repoPath: '/test/repository', path: 'first.ts', area: 'unstaged' }));
    useWorkbench.getState().selectFile('second.ts', 'staged');
    await vi.waitFor(() => expect(useWorkbench.getState().diff.file?.index).toBe('second\n'));
    response.resolve({ ...textDiff, modified: '过期正文' });
    await refresh;
    expect(useWorkbench.getState().selection).toEqual({ fileId: 'second.ts', area: 'staged' });
    expect(useWorkbench.getState().diff.file?.index).toBe('second\n');
  });
});

describe('未暂存修改撤销', () => {
  const preview = { files: [{ path: 'first.ts', untracked: false }, { path: 'new.txt', untracked: true }], snapshot: 'confirmed-content' };

  it('原生预览不切换所选文件，执行携带确认快照和新增文件开关', async () => {
    const repository = { ...baseRepository, files: [...baseRepository.files, { path: 'new.txt', originalPath: null, statusIndex: '?', statusWorktree: '?', conflicted: false }] };
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_open' || command === 'git_status') return repository;
      if (command === 'git_discard_preview') return preview;
      if (command === 'git_discard') return 1;
      return textDiff;
    });
    await useWorkbench.getState().openRepository(repository.path);
    useWorkbench.getState().selectFile('second.ts', 'staged');
    const selected = useWorkbench.getState().selection;
    const result = await useWorkbench.getState().previewDiscard(['first.ts', 'new.txt']);
    expect(useWorkbench.getState().selection).toEqual(selected);
    mockedInvoke.mockClear();
    expect(await useWorkbench.getState().discard(result, false)).toBe(1);
    expect(mockedInvoke).toHaveBeenCalledWith('git_discard', { repoPath: repository.path, preview, includeUntracked: false });
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_status')).toHaveLength(1);
    expect(useWorkbench.getState().busy).toBe(false);
    await expect(useWorkbench.getState().discard(result, true)).rejects.toThrow('重新预览');
  });

  it('失败后刷新实际状态、保留草稿并禁止重用确认', async () => {
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_open' || command === 'git_status') return baseRepository;
      if (command === 'git_discard_preview') return { ...preview, files: [preview.files[0]] };
      if (command === 'git_discard') throw '文件或暂存状态已变化，请重新预览并确认撤销。';
      return textDiff;
    });
    await useWorkbench.getState().openRepository(baseRepository.path);
    useWorkbench.getState().setDraft({ message: 'keep draft' });
    const confirmed = await useWorkbench.getState().previewDiscard(['first.ts']);
    mockedInvoke.mockClear();
    await expect(useWorkbench.getState().discard(confirmed, true)).rejects.toThrow('重新预览');
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_status')).toHaveLength(1);
    expect(useWorkbench.getState().drafts[currentWorktree().id].message).toBe('keep draft');
    expect(useWorkbench.getState().busy).toBe(false);
    await expect(useWorkbench.getState().discard(confirmed, true)).rejects.toThrow('重新预览');
  });

  it('只允许未暂存文件，拒绝缺失文件及未预览的确认对象', async () => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    await expect(useWorkbench.getState().previewDiscard(['missing.ts'])).rejects.toThrow('状态已变化');
    await expect(useWorkbench.getState().discard(preview, true)).rejects.toThrow('重新预览');
    expect(mockedInvoke.mock.calls.some(([command]) => command === 'git_discard')).toBe(false);
  });

  it.each([false, true])('演示撤销保留暂存版本，新增文件包含开关为 %s', async includeUntracked => {
    vi.mocked(isTauri).mockReturnValue(false);
    useWorkbench.getState().reset();
    const original = currentWorktree();
    const stagedFile = { id: 'partial', path: 'partial.ts', language: 'typescript', head: 'base', index: 'staged', working: 'working' };
    const newFile = { id: 'new', path: 'new.ts', language: 'typescript', head: null, index: null, working: 'new' };
    useWorkbench.setState({ repositories: [{ id: 'test', name: 'test', worktrees: [{ ...original, files: [stagedFile, newFile] }] }] });
    const confirmed = await useWorkbench.getState().previewDiscard(['partial', 'new']);
    expect(await useWorkbench.getState().discard(confirmed, includeUntracked)).toBe(includeUntracked ? 2 : 1);
    expect(currentWorktree().files.find(file => file.id === 'partial')).toMatchObject({ head: 'base', index: 'staged', working: 'staged' });
    expect(currentWorktree().files.some(file => file.id === 'new')).toBe(!includeUntracked);
  });

  it('演示内容在确认期间变化时拒绝覆盖', async () => {
    vi.mocked(isTauri).mockReturnValue(false);
    useWorkbench.getState().reset();
    const worktree = currentWorktree();
    const file = getChanges(worktree, 'unstaged')[0];
    const confirmed = await useWorkbench.getState().previewDiscard([file.id]);
    await useWorkbench.getState().stage(file.id);
    await expect(useWorkbench.getState().discard(confirmed, true)).rejects.toThrow('重新预览');
  });
});

describe('从列表移除仓库', () => {
  const key = 'git-workbench.repositories';
  const saved = new Map<string, string>();
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { saved.set(key, value); }),
  };
  const other = {
    ...baseRepository, path: '/test/other', commonDir: '/test/other/.git', repositoryName: 'other',
    worktrees: [{ ...mainMetadata, path: '/test/other' }],
  };
  const unavailable = { id: 'native-repository:/missing/.git', path: '/missing' };
  beforeEach(() => {
    saved.clear();
    vi.stubGlobal('localStorage', storage);
    useHistory.getState().reset();
    useSidebarOrder.setState({ order: { projects: [], worktrees: {} } });
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open') return (args as { path: string }).path === other.path ? other : baseRepository;
      if (command === 'git_status') return (args as { repoPath: string }).repoPath === other.path ? other : baseRepository;
      return textDiff;
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('非当前仓库使用登记路径；保存失败保持所有状态，重试只移除目标登记，重启后仍生效', async () => {
    await useWorkbench.getState().openRepository(other.path);
    const removed = useWorkbench.getState().repositories[0];
    await useWorkbench.getState().openRepository(baseRepository.path);
    const current = currentWorktree();
    useWorkbench.getState().setView('history');
    useWorkbench.getState().setDraft({ message: '保留草稿' });
    useHistory.getState().setSearchInput(current, '保留历史筛选');
    useHistory.getState().setSearchInput(removed.worktrees[0], '旧仓库筛选');
    const history = useHistory.getState().sessions;
    const original = JSON.parse(saved.get(key)!);
    original.state.repositories[0].path = '/last/registered/path';
    original.state.repositories.push(unavailable);
    saved.set(key, JSON.stringify(original));
    expect(getRegisteredRepositoryPath(removed)).toBe('/last/registered/path');
    const before = useWorkbench.getState();
    storage.setItem.mockImplementationOnce(() => { throw new Error('QuotaExceededError'); });
    expect(() => before.removeRepository(removed.id)).toThrow('保存失败，请重试。');
    expect(useWorkbench.getState()).toBe(before);
    expect(useHistory.getState().sessions).toBe(history);
    expect(JSON.parse(saved.get(key)!)).toEqual(original);

    mockedInvoke.mockClear();
    before.removeRepository(removed.id);
    expect(mockedInvoke).not.toHaveBeenCalled();
    expect(useWorkbench.getState()).toMatchObject({ ...before, repositories: [before.repositories[1]] });
    expect(useHistory.getState().sessions).toEqual({ [current.id]: history[current.id] });
    expect(JSON.parse(saved.get(key)!).state.repositories).toEqual([original.state.repositories[1], unavailable]);
    expect(getRegisteredRepositoryPath(removed)).toBe(other.path);
    useWorkbench.getState().reset();
    mockedInvoke.mockImplementation(async (command, args) => {
      if ((args as { path?: string }).path === unavailable.path) throw new Error('目录不存在');
      return command === 'git_open' ? baseRepository : textDiff;
    });
    await useWorkbench.getState().restoreSession();
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_open').map(([, args]) => args))
      .toEqual([{ path: baseRepository.path }, { path: unavailable.path }]);
    expect(useWorkbench.getState().repositories.map(item => item.id)).toEqual([before.repositories[1].id]);
    expect(useWorkbench.getState().error).toContain('目录不存在');
  });

  it('活动仓库保存失败时不启动回退读取；重试后恢复到已保存的新工作区', async () => {
    await useWorkbench.getState().openRepository(other.path);
    await useWorkbench.getState().openRepository(baseRepository.path);
    const before = useWorkbench.getState();
    const removed = before.repositories[1].id;
    const expected = before.repositories[0].worktrees[0].id;
    mockedInvoke.mockClear();
    storage.setItem.mockImplementationOnce(() => { throw new Error('QuotaExceededError'); });
    expect(() => before.removeRepository(removed)).toThrow('保存失败，请重试。');
    expect(useWorkbench.getState()).toBe(before);
    expect(mockedInvoke).not.toHaveBeenCalled();
    before.removeRepository(removed);
    expect(useWorkbench.getState().activeWorktreeId).toBe(expected);
    expect(JSON.parse(saved.get(key)!).state.activeWorktreeId).toBe(expected);
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    useWorkbench.getState().reset();
    await useWorkbench.getState().restoreSession();
    expect(useWorkbench.getState().activeWorktreeId).toBe(expected);
    expect(useWorkbench.getState().repositories).toHaveLength(1);
  });

  it('按侧栏向下再向上回退，优先主工作区，其次选排序首个可用工作树', () => {
    vi.mocked(isTauri).mockReturnValue(false);
    useWorkbench.getState().reset();
    const template = currentWorktree();
    const tree = (id: string, isMain = false) => ({ ...template, id, isMain });
    const groups = [
      { id: 'a', name: '上方', worktrees: [tree('a1'), tree('a2', true)] },
      { id: 'b', name: '当前', worktrees: [tree('b1')] },
      { id: 'c', name: '下方', worktrees: [{ ...tree('c1', true), bare: true }, tree('c2'), tree('c3')] },
      { id: 'd', name: '失效', worktrees: [{ ...tree('d1', true), available: false }] },
    ];
    useWorkbench.setState({ repositories: [groups[2], groups[3], groups[0], groups[1]], activeWorktreeId: 'b1' });
    useSidebarOrder.setState({ order: { projects: ['a', 'b', 'd', 'c'], worktrees: { c: ['c3', 'c2', 'c1'] } } });
    useWorkbench.getState().removeRepository('b');
    expect(currentWorktree().id).toBe('c3');
    useWorkbench.getState().removeRepository('c');
    expect(currentWorktree().id).toBe('a2');
    useWorkbench.getState().removeRepository('a');
    expect(useWorkbench.getState()).toMatchObject({ activeWorktreeId: '', selection: null, repositories: [groups[3]] });
    expect(saved.size).toBe(0);
    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it('移除活动仓库后旧状态、历史、分支、远端和差异不恢复旧视图，重新打开仍有草稿', async () => {
    const repository = {
      ...baseRepository, remote: { ...baseRepository.remote, remotes: ['origin'] },
      operation: { kind: 'merge' as const, head: 'head', mergeHeads: ['other'], source: 'other', message: '合并信息' },
    };
    mockedInvoke.mockImplementation(async command => command === 'git_open' ? repository : textDiff);
    await useWorkbench.getState().openRepository(repository.path);
    useWorkbench.getState().setDraft({ message: '移除前的草稿' });
    useWorkbench.getState().setMergeMessage('编辑过的合并信息');
    const old = currentWorktree();
    const pending = deferred<void>();
    const fetch = deferred<{ warning: null }>();
    mockedInvoke.mockImplementation(async command => {
      if (command === 'git_fetch') return fetch.promise;
      await pending.promise;
      if (command === 'git_status') return repository;
      if (command === 'git_branches') return [mainBranch];
      if (command === 'git_history_ref') return { oid: null, outgoing: null };
      return textDiff;
    });
    const state = useWorkbench.getState();
    const remote = state.checkRemote(new AbortController().signal);
    expect(() => state.removeRepository(state.repositories[0].id)).toThrow('Git 操作正在进行');
    fetch.resolve({ warning: null });
    await vi.waitFor(() => expect(useWorkbench.getState().backgroundFetchingRepositoryIds).toEqual([]));
    const branches = state.loadBranches();
    const history = useHistory.getState().refresh(old);
    state.selectFile('second.ts', 'staged');
    const refresh = state.refresh({ silent: true });
    expect(mockedInvoke.mock.calls.map(([command]) => command)).toEqual(expect.arrayContaining([
      'git_fetch', 'git_branches', 'git_history_ref', 'git_status', 'git_diff',
    ]));
    mockedInvoke.mockClear();
    state.removeRepository(state.repositories[0].id);
    pending.resolve();
    await Promise.all([refresh, branches, remote, history]);
    expect(mockedInvoke).not.toHaveBeenCalled();
    expect(useWorkbench.getState()).toMatchObject({
      repositories: [], activeWorktreeId: '', selection: null, diff: { file: null, loading: false },
      branches: { items: [], loading: false }, remoteCheck: null, refreshing: false, autoRefreshing: false, error: null,
    });
    expect(useHistory.getState().sessions).toEqual({});
    expect(JSON.parse(saved.get(key)!)).toEqual({ state: { repositories: [], activeWorktreeId: '' }, version: 0 });
    mockedInvoke.mockImplementation(async command => command === 'git_open' ? repository : textDiff);
    await useWorkbench.getState().openRepository(repository.path);
    expect(useWorkbench.getState().drafts[currentWorktree().id].message).toBe('移除前的草稿');
    expect(useWorkbench.getState().mergeDrafts[currentWorktree().id].message).toBe('编辑过的合并信息');
  });

  it.each(['busy', 'restoring'] as const)('确认时再次检查 %s，阻止登记变化', async flag => {
    await useWorkbench.getState().openRepository(baseRepository.path);
    useWorkbench.setState({ [flag]: true });
    const state = useWorkbench.getState();
    expect(() => state.removeRepository(state.repositories[0].id)).toThrow('Git 操作正在进行');
    expect(useWorkbench.getState()).toBe(state);
    useWorkbench.setState({ [flag]: false });
  });

  it('恢复到新 commonDir 时按原登记路径移除，新启动只重试无关的失效路径', async () => {
    const old = { id: 'native-repository:/old/.git', path: '/registered/shortcut' };
    saved.set(key, JSON.stringify({ state: { repositories: [old, unavailable], activeWorktreeId: '' }, version: 0 }));
    mockedInvoke.mockImplementation(async (command, args) => {
      if ((args as { path?: string }).path === unavailable.path) throw new Error('目录不存在');
      return command === 'git_open' || command === 'git_status' ? baseRepository : textDiff;
    });
    await useWorkbench.getState().restoreSession();
    await useWorkbench.getState().refresh();
    const restored = useWorkbench.getState().repositories[0];
    expect(restored.id).not.toBe(old.id);
    expect(getRegisteredRepositoryPath(restored)).toBe(old.path);
    useWorkbench.getState().removeRepository(restored.id);
    expect(JSON.parse(saved.get(key)!).state.repositories).toEqual([unavailable]);
    useWorkbench.getState().reset();
    mockedInvoke.mockClear();
    await useWorkbench.getState().restoreSession();
    expect(mockedInvoke.mock.calls).toEqual([['git_open', { path: unavailable.path }]]);
    expect(useWorkbench.getState().repositories).toEqual([]);
  });

  it.each(['/test/repository/', '/test/repository/subfolder', '/test/linked'])('用 %s 重新打开时按 Git 返回路径认领旧登记', async path => {
    const old = { id: 'native-repository:/old/.git', path: baseRepository.path };
    saved.set(key, JSON.stringify({ state: { repositories: [old, unavailable], activeWorktreeId: '' }, version: 0 }));
    mockedInvoke.mockRejectedValue('目录不存在');
    await useWorkbench.getState().restoreSession();
    const reopened = {
      ...baseRepository, path: path === linkedMetadata.path ? linkedMetadata.path : baseRepository.path,
      worktrees: [mainMetadata, linkedMetadata],
    };
    mockedInvoke.mockImplementation(async command => command === 'git_open' ? reopened : textDiff);
    await useWorkbench.getState().openRepository(path);
    const restored = useWorkbench.getState().repositories[0];
    expect(getRegisteredRepositoryPath(restored)).toBe(old.path);
    useWorkbench.getState().removeRepository(restored.id);
    expect(JSON.parse(saved.get(key)!).state.repositories).toEqual([unavailable]);
  });

  it.each([
    ['Git:\nfatal: not a git repository (or any of the parent directories): .git', true],
    ['Git:\n致命错误：不是 git 仓库（或者任何父目录）：.git', true],
    ['Git:\nfatal: bad object HEAD', false],
  ])('存在的目录收到 %s 时，是否跳过候选 %s', async (diagnostic, skipped) => {
    await useWorkbench.getState().openRepository(other.path);
    await useWorkbench.getState().openRepository(baseRepository.path);
    mockedInvoke.mockRejectedValue(diagnostic);
    useWorkbench.getState().removeRepository(useWorkbench.getState().repositories[1].id);
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    const state = useWorkbench.getState();
    expect(state.activeWorktreeId).toBe(skipped ? '' : state.repositories[0].worktrees[0].id);
    expect(state.repositories[0].worktrees[0].available).toBe(!skipped);
    expect(state.error).toBe(skipped ? null : diagnostic);
  });

  it.each([true, false])('首次回退目录失效时跳过，保留原登记；后方工作树是否可用 %s', async available => {
    const linked = { ...other, worktrees: [...other.worktrees, linkedMetadata] };
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open') return (args as { path: string }).path === other.path ? linked : baseRepository;
      if (command === 'git_status') {
        const { repoPath } = args as { repoPath: string };
        if (repoPath === other.path || !available) throw new Error('无法打开目录：No such file or directory');
        return { ...linked, path: linkedMetadata.path, worktrees: [{ ...linked.worktrees[0], available: false }, linkedMetadata] };
      }
      return textDiff;
    });
    await useWorkbench.getState().openRepository(other.path);
    await useWorkbench.getState().openRepository(baseRepository.path);
    useWorkbench.getState().removeRepository(useWorkbench.getState().repositories[1].id);
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    const { repositories, activeWorktreeId } = useWorkbench.getState();
    expect(repositories).toHaveLength(1);
    expect(repositories[0].worktrees[0].available).toBe(false);
    expect(activeWorktreeId).toBe(available ? 'native:' + linkedMetadata.path : '');
    expect(JSON.parse(saved.get(key)!).state).toMatchObject({ activeWorktreeId, repositories: [{ id: repositories[0].id }] });
  });

  it.each([other.path, baseRepository.path])('候选原路径现属于被移除组，返回根 %s 时跳过，重启后也不复活', async redirectedPath => {
    const third = {
      ...other, commonDir: '/test/third/.git', path: '/test/third', repositoryName: 'third',
      worktrees: [{ ...mainMetadata, path: '/test/third' }],
    };
    const paths = new Map([baseRepository, other, third].map(repository => [repository.path, repository]));
    const redirected = { ...baseRepository, path: redirectedPath, worktrees: [
      mainMetadata, { ...linkedMetadata, path: other.path },
    ] };
    mockedInvoke.mockImplementation(async (command, args) => {
      const { path, repoPath } = args as { path: string; repoPath: string };
      if (command === 'git_open') {
        if (path === unavailable.path) throw '目录不存在';
        return paths.get(path);
      }
      if (command === 'git_status') return repoPath === other.path ? redirected : paths.get(repoPath);
      return textDiff;
    });
    await useWorkbench.getState().openRepository(other.path);
    await useWorkbench.getState().openRepository(baseRepository.path);
    await useWorkbench.getState().openRepository(third.path);
    await useWorkbench.getState().openRepository(baseRepository.path);
    const [b, a, c] = useWorkbench.getState().repositories;
    useSidebarOrder.setState({ order: { projects: [a.id, b.id, c.id], worktrees: {} } });
    const session = JSON.parse(saved.get(key)!);
    session.state.repositories.push(unavailable);
    saved.set(key, JSON.stringify(session));
    useWorkbench.getState().removeRepository(a.id);
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    expect(currentWorktree().path).toBe(third.path);
    expect(useWorkbench.getState().repositories.map(item => item.id)).not.toContain(a.id);
    expect(JSON.parse(saved.get(key)!).state.repositories).toEqual([{ id: c.id, path: third.path }, unavailable]);
    paths.set(other.path, redirected);
    useWorkbench.getState().reset();
    mockedInvoke.mockClear();
    await useWorkbench.getState().restoreSession();
    expect(useWorkbench.getState().repositories.map(item => item.id)).toEqual([c.id]);
    expect(mockedInvoke.mock.calls.filter(([command]) => command === 'git_open').map(([, args]) => args))
      .toEqual([{ path: third.path }, { path: unavailable.path }]);
  });

  it('用户切换后，回退读取的晚到错误不能抢回当前工作区', async () => {
    const linked = { ...other, worktrees: [...other.worktrees, linkedMetadata] };
    const missing = deferred<void>();
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_open') return (args as { path: string }).path === other.path ? linked : baseRepository;
      if (command === 'git_status') {
        if ((args as { repoPath: string }).repoPath === other.path) {
          await missing.promise;
          throw '无法打开目录：目录不存在';
        }
        return { ...linked, path: linkedMetadata.path };
      }
      return textDiff;
    });
    await useWorkbench.getState().openRepository(other.path);
    await useWorkbench.getState().openRepository(baseRepository.path);
    useWorkbench.getState().removeRepository(useWorkbench.getState().repositories[1].id);
    useWorkbench.getState().selectWorktree('native:' + linkedMetadata.path);
    missing.resolve();
    await vi.waitFor(() => expect(useWorkbench.getState().refreshing).toBe(false));
    expect(currentWorktree().path).toBe(linkedMetadata.path);
    expect(useWorkbench.getState().repositories[0].worktrees[0].available).toBe(true);
  });

  it('后台 fetch 取消后仍保护目标组，其他组可移除，原生命令返回才解除', async () => {
    const pending = deferred<{ warning: null }>();
    const remote = { ...baseRepository, remote: { ...baseRepository.remote, remotes: ['origin'] } };
    mockedInvoke.mockImplementation(async (command, args) => {
      if (command === 'git_fetch') return pending.promise;
      if (command === 'git_open') return (args as { path: string }).path === other.path ? other : remote;
      return textDiff;
    });
    await useWorkbench.getState().openRepository(other.path);
    await useWorkbench.getState().openRepository(remote.path);
    const [otherGroup, fetching] = useWorkbench.getState().repositories;
    const controller = new AbortController();
    const check = useWorkbench.getState().checkRemote(controller.signal);
    controller.abort();
    expect(useWorkbench.getState().backgroundFetchingRepositoryIds).toEqual([fetching.id]);
    expect(() => useWorkbench.getState().removeRepository(fetching.id)).toThrow('Git 操作正在进行');
    useWorkbench.getState().removeRepository(otherGroup.id);
    pending.resolve({ warning: null });
    await check;
    expect(useWorkbench.getState().backgroundFetchingRepositoryIds).toEqual([]);
    useWorkbench.getState().removeRepository(fetching.id);
    expect(useWorkbench.getState().repositories).toEqual([]);
  });

  it('外部删除工作树后即清除旧历史，包括其晚到请求', async () => {
    mockedInvoke.mockImplementation(async command => command === 'git_open'
      ? { ...baseRepository, worktrees: [mainMetadata, linkedMetadata] }
      : command === 'git_status' ? baseRepository : textDiff);
    await useWorkbench.getState().openRepository(baseRepository.path);
    const [main, linked] = useWorkbench.getState().repositories[0].worktrees;
    useHistory.getState().setSearchInput(main, '保留');
    const pending = deferred<{ oid: null }>();
    mockedInvoke.mockImplementation(async command => command === 'git_history_ref' ? pending.promise : command === 'git_status' ? baseRepository : textDiff);
    const history = useHistory.getState().refresh(linked);
    await useWorkbench.getState().refresh();
    pending.resolve({ oid: null });
    await history;
    expect(Object.keys(useHistory.getState().sessions)).toEqual([main.id]);
  });

  it('旧格式损坏时仍可打开并重新登记', async () => {
    saved.set(key, '{');
    await useWorkbench.getState().openRepository(baseRepository.path);
    expect(JSON.parse(saved.get(key)!).state.repositories).toEqual([
      { id: useWorkbench.getState().repositories[0].id, path: baseRepository.path },
    ]);
  });
});
