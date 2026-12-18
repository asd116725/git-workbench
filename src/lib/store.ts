import { isTauri } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { createDemoRepositories } from './demo-data';
import { commitWorktree, getChanges, stageFile, stageHunk, unstageFile } from './demo-git';
import { createDemoBranch, createDemoBranchState, deleteDemoBranch, listDemoBranches, previewDemoBranchDeletion, recordDemoBranchCommit, switchDemoBranch, withDemoBranchSync, type DemoBranchState } from './demo-branches';
import { nativeGit, nativeRepositoryIdPrefix, toRepository, toWorktree, worktreeRemovalMode } from './native-git';
import { previewDemoDiscard } from './discard';
import { commitBlockReason } from './merge-view';
import { remoteBlockReason } from './remote-view';
import { executeWorktreeSync, type WorktreeSyncResult } from './remote-sync';
import { useHistory } from './history-store';
import { orderedItems, useSidebarOrder } from './sidebar-order';
import type { GitPushTarget, NativeRepository, WorktreeRemovalMode, WorktreeRemovalResult } from './native-git';
import type { AiCommitMode, ChangeArea, FileSnapshot, GitDiscardPreview, GitBranch, GitCheckoutResult, GitCreateBranchResult, GitDeleteBranchPreview, GitDeleteBranchResult, GitMergePreview, GitMergeResult, GitOperation, GitRemoteAction, GitRemoteResult, GitRevertPreview, GitRevertResult, GitUncommitPreview, GitUncommitResult, Repository, Worktree } from './types';

/** 文件与比较区域共同标识一个差异视图。 */
export interface Selection { fileId: string; area: ChangeArea }
/** 每个工作区独立保存完整草稿，输入期间保留空行和首尾空白。 */
export interface CommitDraft { message: string }
/** 合并草稿绑定双方提交，避免新一轮合并误用上一轮编辑的信息。 */
export interface MergeDraft { key: string; message: string }
/** 正文和状态分开加载，切换文件时不会显示上一个文件的差异。 */
export interface DiffState { file: FileSnapshot | null; loading: boolean; notice: string | null; error: string | null }

/** 分支请求随当前工作目录切换而失效，错误只影响分支选择器。 */
export interface BranchState { items: GitBranch[]; loading: boolean; error: string | null }

/** 检查结果只属于该工作区；网络失败独立于本地读取错误。 */
export interface RemoteCheckState { worktreeId: string; checking: boolean; error: string | null }

/** 后台写操作按公共 Git 目录互斥，进度和结果归发起的工作树。 */
interface RepositoryOperation {
  kind: 'push' | 'commit' | 'sync';
  worktreeId: string;
  branch: string;
  /** Git 已退出，正在读回暂存区和工作区。 */
  commitResult?: 'committed' | 'failed';
}

interface RepositoryOperationIssue { branch: string; message: string }

const emptyBranches: BranchState = { items: [], loading: false, error: null };
const emptyDiff: DiffState = { file: null, loading: false, notice: null, error: null };
const emptyDraft: CommitDraft = { message: '' };

/** 只保存仓库入口与当前工作区，不缓存文件正文、Git 状态或提交草稿。 */
interface RepositorySession {
  repositories: Array<{ id: string; path: string }>;
  activeWorktreeId: string;
}

/** 移除后的候选读取只能切换至仍属原仓库组的工作树。 */
interface RemovalFallback {
  removedId?: string;
  remaining: Worktree[];
}

const sessionKey = 'git-workbench.repositories';
/** 旧登记可能指向重建过的仓库，按成功恢复的路径关联本次识别的身份。 */
const restoredRepositoryIds = new Map<string, string | null>();

function registeredId(entry: RepositorySession['repositories'][number]) {
  return restoredRepositoryIds.has(entry.path) ? restoredRepositoryIds.get(entry.path) : entry.id;
}

/** 原生目录错误与 rev-parse 明确的非仓库诊断，才可以跳过回退候选。 */
function unavailableWorktreeError(message: string) {
  return /^(无法打开目录|无法定位 Git 工作区)：/.test(message)
    || /^Git:\s*(?:fatal: not a git repository\b|致命错误[：:]\s*不是(?:一个)?\s*git\s*仓库)/i.test(message);
}

/** 沿用原 Zustand 会话格式，以本地存储作为登记的唯一来源。 */
function readSession(): RepositorySession {
  const raw = globalThis.localStorage?.getItem(sessionKey);
  const empty = { repositories: [], activeWorktreeId: '' };
  if (!raw) return empty;
  try {
    const saved = JSON.parse(raw);
    const state = saved?.state as RepositorySession | undefined;
    if (!Array.isArray(state?.repositories) || (saved.version != null && saved.version !== 0)) return empty;
    return {
      repositories: state.repositories.filter(item => typeof item?.id === 'string' && typeof item.path === 'string'),
      activeWorktreeId: typeof state.activeWorktreeId === 'string' ? state.activeWorktreeId : '',
    };
  } catch { return empty; }
}

function saveSession(session: RepositorySession) {
  localStorage.setItem(sessionKey, JSON.stringify({ state: session, version: 0 }));
}

/** 确认移除时使用最后登记的路径，即使磁盘上的工作目录已失效。 */
export function getRegisteredRepositoryPath(repository: Repository): string {
  const fallback = repository.worktrees.find(item => item.isMain)?.path ?? repository.worktrees[0]?.path ?? '';
  try { return readSession().repositories.find(item => registeredId(item) === repository.id)?.path ?? fallback; }
  catch { return fallback; }
}

/** 沿侧栏从目标向下、再向上找；组内优先可用主工作区，其次取排序首项。 */
function worktreesAfterRemoval(repositories: Repository[], id: string): Worktree[] {
  const { order } = useSidebarOrder.getState();
  const sorted = orderedItems(repositories, order.projects);
  const index = sorted.findIndex(item => item.id === id);
  return [...sorted.slice(index + 1), ...sorted.slice(0, index).reverse()].flatMap(availableWorktrees);
}

/** 先尝试可用的主工作区，再按侧栏顺序尝试关联工作树。 */
function availableWorktrees(repository: Repository): Worktree[] {
  const order = useSidebarOrder.getState().order.worktrees[repository.id];
  const available = orderedItems(repository.worktrees, order).filter(item => !item.bare && item.available !== false);
  return [...available.filter(item => item.isMain), ...available.filter(item => !item.isMain)];
}

/** 优先保留当前比较对象；变更消失后选择下一项，避免悬空的文件标签。 */
function resolveSelection(worktree: Worktree, previous: Selection | null = null): Selection | null {
  if (previous && getChanges(worktree, previous.area).some(file => file.id === previous.fileId)) return previous;
  for (const area of ['unstaged', 'staged'] as const) {
    const files = getChanges(worktree, area);
    const file = files.find(item => item.id === previous?.fileId) ?? files[0];
    if (file) return { fileId: file.id, area };
  }
  return null;
}

/** 未打开仓库时返回 undefined，由界面展示欢迎页。 */
export function findWorktree(repositories: Repository[], id: string): Worktree | undefined {
  return repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.id === id);
}

function mergeKey(operation: GitOperation): string {
  return JSON.stringify([operation.head, ...operation.mergeHeads]);
}

/** 同一轮合并优先使用手写草稿，首次读取或新一轮操作使用 Git 默认信息。 */
export function getMergeMessage(worktree: Worktree, drafts: Record<string, MergeDraft>): string {
  const operation = worktree.operation;
  if (operation?.kind !== 'merge') return '';
  const draft = drafts[worktree.id];
  return draft?.key === mergeKey(operation) ? draft.message : operation.message;
}

/** 只在操作身份变化时替换草稿；磁盘确认合并已结束时清除对应草稿。 */
function initializeMergeDraft(worktree: Worktree, drafts: Record<string, MergeDraft>): Record<string, MergeDraft> {
  const operation = worktree.operation;
  if (operation?.kind !== 'merge') {
    if (operation === undefined || !drafts[worktree.id]) return drafts;
    const next = { ...drafts };
    delete next[worktree.id];
    return next;
  }
  const key = mergeKey(operation);
  if (drafts[worktree.id]?.key === key) return drafts;
  return { ...drafts, [worktree.id]: { key, message: operation.message } };
}

interface WorkbenchState {
  repositories: Repository[];
  activeWorktreeId: string;
  selection: Selection | null;
  view: 'changes' | 'history';
  drafts: Record<string, CommitDraft>;
  mergeDrafts: Record<string, MergeDraft>;
  /** 前台写操作仍使用界面互斥，后台写操作只锁住所在的仓库。 */
  busy: boolean;
  repositoryOperations: Record<string, RepositoryOperation>;
  repositoryOperationIssues: Record<string, RepositoryOperationIssue>;
  restoring: boolean;
  refreshing: boolean;
  /** 静默读取不锁定界面；调度器仍需等待本次读取完成。 */
  autoRefreshing: boolean;
  autoRefreshError: string | null;
  error: string | null;
  diff: DiffState;
  branches: BranchState;
  remoteOperation: Exclude<GitRemoteAction, 'push'> | null;
  remoteCheck: RemoteCheckState | null;
  /** 原生后台 fetch 返回前，共享引用的仓库组暂缓移除。 */
  backgroundFetchingRepositoryIds: string[];
  /** 后台获取不锁界面，取消信号用于丢弃旧工作区或已卸载的响应。 */
  checkRemote: (signal: AbortSignal) => Promise<void>;
  runRemote: (action: GitRemoteAction, remote?: string) => Promise<GitRemoteResult>;
  /** 同步按发起仓库互斥，切换活动工作树后仍在原路径继续。 */
  synchronizeWorktree: (worktree: Worktree, confirmed?: GitMergePreview) => Promise<WorktreeSyncResult>;
  /** 分支选择器已有缓存时可以合并刷新，合并、创建与删除仍要求立即读取。 */
  loadBranches: (options?: { allowCached?: boolean }) => Promise<void>;
  /** 普通切换只等本地 Git 确认，显式更新还等待上游快进结果。 */
  checkoutBranch: (fullName: string, syncUpstream?: boolean) => Promise<GitCheckoutResult>;
  createBranch: (name: string, startRef: string, checkout: boolean) => Promise<GitCreateBranchResult>;
  previewDeleteBranch: (fullName: string) => Promise<GitDeleteBranchPreview>;
  deleteBranch: (preview: GitDeleteBranchPreview, force: boolean) => Promise<GitDeleteBranchResult>;
  previewMerge: (sourceRef: string) => Promise<GitMergePreview>;
  mergeBranch: (preview: GitMergePreview, noFf: boolean) => Promise<GitMergeResult>;
  continueMerge: () => Promise<GitMergeResult>;
  abortMerge: () => Promise<GitMergeResult>;
  setMergeMessage: (message: string) => void;
  /** 预览仅关联当前工作树，确认后不允许重复执行。 */
  previewRevert: (oid: string) => Promise<GitRevertPreview>;
  revertCommit: (preview: GitRevertPreview, parentIndex: number) => Promise<GitRevertResult>;
  continueRevert: () => Promise<GitRevertResult>;
  abortRevert: () => Promise<GitRevertResult>;
  /** 只允许当前分支的最新普通提交或已核实的抵消对回到暂存区。 */
  previewUncommit: (oid: string, expectedHead: string) => Promise<GitUncommitPreview>;
  /** 仅在当前工作区消费一次预览，保留用户已有草稿。 */
  uncommit: (preview: GitUncommitPreview) => Promise<GitUncommitResult>;
  openRepository: (path: string) => Promise<void>;
  /** 仅取消应用登记；保存成功后才切换活动工作区与清理视图。 */
  removeRepository: (id: string) => void;
  /** 根据确认时的仓库、工作树和操作类型删除单个关联工作树。 */
  removeWorktree: (repositoryId: string, worktreeId: string, mode: WorktreeRemovalMode) => Promise<WorktreeRemovalResult>;
  /** 启动时恢复本地路径，同一进程内的重复调用共用一次恢复。 */
  restoreSession: () => Promise<void>;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  setAutoRefreshError: (message: string | null) => void;
  selectWorktree: (id: string) => void;
  selectFile: (fileId: string, area: ChangeArea) => void;
  closeFile: () => void;
  setView: (view: 'changes' | 'history') => void;
  setDraft: (draft: CommitDraft) => void;
  /** 接收单个文件或目录下的一组文件，沿用精确文件路径操作。 */
  stage: (fileIds: string | string[]) => Promise<void>;
  unstage: (fileIds: string | string[]) => Promise<void>;
  /** 预览未暂存文件并绑定工作区；每次执行只允许消费一次确认。 */
  previewDiscard: (fileIds: string[]) => Promise<GitDiscardPreview>;
  discard: (preview: GitDiscardPreview, includeUntracked: boolean) => Promise<number>;
  stageChunk: (fileId: string, index: number) => void;
  commit: () => Promise<string>;
  reset: () => void;
}

function initialState() {
  const repositories = isTauri() ? [] : createDemoRepositories();
  const worktree = repositories[0]?.worktrees[0];
  const selection = worktree ? resolveSelection(worktree) : null;
  return {
    repositories,
    activeWorktreeId: worktree?.id ?? '',
    selection,
    view: 'changes' as const,
    drafts: worktree ? { [worktree.id]: { message: 'fix(editor): 修复 Markdown 滚动同步\n\n统一预览与源码滚动位置' } } : {},
    mergeDrafts: {} as Record<string, MergeDraft>,
    busy: false,
    repositoryOperations: {} as Record<string, RepositoryOperation>,
    repositoryOperationIssues: {} as Record<string, RepositoryOperationIssue>,
    restoring: false,
    refreshing: false,
    autoRefreshing: false,
    autoRefreshError: null,
    error: null,
    branches: emptyBranches,
    remoteOperation: null as WorkbenchState['remoteOperation'],
    remoteCheck: null as RemoteCheckState | null,
    backgroundFetchingRepositoryIds: [] as string[],
    diff: { ...emptyDiff, file: worktree?.files.find(file => file.id === selection?.fileId) ?? null },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : typeof error === 'string' ? error : 'Git 操作失败，请重试。';
}

/** 关联工作树共享仓库的后台写操作锁。 */
export function repositoryOperationForWorktree(
  state: Pick<WorkbenchState, 'repositories' | 'activeWorktreeId' | 'repositoryOperations'>,
  worktreeId = state.activeWorktreeId,
): RepositoryOperation | undefined {
  const repository = state.repositories.find(item => item.worktrees.some(worktree => worktree.id === worktreeId));
  return repository && state.repositoryOperations[repository.id];
}

/** 判断当前工作区能否发起 Git 写操作，导航只受前台操作限制。 */
export function isActiveWorktreeBusy(state: WorkbenchState): boolean {
  return state.busy || Boolean(repositoryOperationForWorktree(state));
}

/** 历史筛选不检出分支，只有实际检出的本地分支可以撤销提交。 */
export function revertStartBlockReason(worktree: Worktree, reference: string | null): string | null {
  if (worktree.source !== 'native') return '请先打开一个本地 Git 仓库。';
  if (worktree.checkoutRead) return '工作区状态已变化，请刷新后重试。';
  if (worktree.operation) return '请先完成或中止当前 Git 操作。';
  if (worktree.detached) return '请先切换到一个本地分支。';
  if (!worktree.hasHead) return '当前工作区尚无提交，请先完成首次提交。';
  if (reference && reference !== `refs/heads/${worktree.branch}`) return '请切换到当前分支的提交历史后再撤销。';
  if (worktree.files.length) return '请先提交或在外部工具中保存当前更改，保持工作区和暂存区干净。';
  return null;
}

/** 历史的待推送标记可能来自本地上游或旧配置，执行前还需由原生层在线核对。 */
export function uncommitUpstreamBlockReason(worktree: Worktree, upstream: string | undefined): string | null {
  const remote = worktree.remote;
  if (!upstream?.startsWith('refs/remotes/') || upstream !== remote?.upstreamRef ||
    !remote.upstreamBranch || !remote.upstreamRemote || remote.upstreamRemote === '.' ||
    !remote.remotes.includes(remote.upstreamRemote)) {
    return '无法确认远程上游，请检查跟踪配置并获取最新状态。';
  }
  return null;
}

/** 未跟踪文件不参与冲突解决，不阻止继续已开始的撤销。 */
export function revertContinueBlockReason(worktree: Worktree): string | null {
  if (worktree.files.some(file => file.git?.conflicted)) return '请先在编辑器中解决冲突，再暂存对应文件。';
  if (worktree.files.some(file => file.git && ![' ', '', '?'].includes(file.git.statusWorktree))) {
    return '还有已跟踪文件的修改未暂存，请检查并暂存后继续撤销。';
  }
  return null;
}

/** 原生模式操作真实仓库；浏览器预览保持独立的示例快照。 */
export const useWorkbench = create<WorkbenchState>((set, get) => {
  /** 每次切换或刷新都淘汰先前响应，避免快速点选显示错位的正文。 */
  let diffVersion = 0;
  let statusVersion = 0;
  let branchVersion = 0;
  let pickerRead: { version: number; promise: Promise<void> } | undefined;
  let autoRefreshVersion = 0;
  let remoteCheckVersion = 0;
  let previousRemoteCheck: RemoteCheckState | null = null;
  let restorePromise: Promise<void> | undefined;
  const mergePreviewWorktrees = new WeakMap<GitMergePreview, string>();
  const revertPreviewWorktrees = new WeakMap<GitRevertPreview, string>();
  const uncommitPreviewWorktrees = new WeakMap<GitUncommitPreview, string>();
  const syncPreviewWorktrees = new WeakMap<GitMergePreview, string>();
  const deletePreviewWorktrees = new WeakMap<GitDeleteBranchPreview, string>();
  const discardPreviewWorktrees = new WeakMap<GitDiscardPreview, string>();
  const demoBranchStates = new Map<string, DemoBranchState>();

  /** 演示分支按共享仓库保存于内存，切换工作区仍能看到刚创建的分支。 */
  function demoBranches(worktree: Worktree) {
    const repository = get().repositories.find(item => item.worktrees.some(item => item.id === worktree.id))!;
    return { id: repository.id, state: demoState(repository) };
  }

  function demoState(repository: Repository) {
    let state = demoBranchStates.get(repository.id);
    if (!state) {
      state = createDemoBranchState(repository);
      demoBranchStates.set(repository.id, state);
    }
    return state;
  }

  function freshState() {
    const state = initialState();
    state.repositories = state.repositories.map(repository => withDemoBranchSync(repository, demoState(repository)));
    return state;
  }

  function refreshDemoSync() {
    set(state => ({ repositories: state.repositories.map(repository => repository.worktrees[0]?.source === 'native'
      ? repository : withDemoBranchSync(repository, demoState(repository))) }));
  }

  /** 仓库状态读取失败后失效同组快照，避免共享引用更新后仍显示旧数字。 */
  function invalidateBranchSync(worktree: Worktree) {
    const repository = get().repositories.find(item => item.worktrees.some(item => item.id === worktree.id));
    if (!repository?.worktrees.some(item => item.branchSync)) return;
    set(state => ({ repositories: state.repositories.map(repository => repository.worktrees.some(item => item.id === worktree.id)
      ? { ...repository, worktrees: repository.worktrees.map(item => ({ ...item, branchSync: null })) } : repository) }));
  }

  /** 以主工作区作为稳定入口；不可用路径保留在记录中，避免一次恢复失败就丢失。 */
  function rememberSession() {
    const state = get();
    const worktree = findWorktree(state.repositories, state.activeWorktreeId);
    if (worktree?.source !== 'native') return;
    const repository = state.repositories.find(item => item.worktrees.some(item => item.id === worktree.id))!;
    const path = repository.worktrees.find(item => item.isMain && !item.bare && item.available !== false)?.path ?? worktree.path;
    try {
      if (typeof localStorage === 'undefined') return;
      const session = readSession();
      const previous = session.repositories.find(item => registeredId(item) === repository.id);
      const entry = previous && previous.id !== repository.id ? previous : { id: repository.id, path };
      if (previous?.path === entry.path && session.activeWorktreeId === worktree.id) return;
      saveSession({
        repositories: previous ? session.repositories.map(item => item === previous ? entry : item) : [...session.repositories, entry],
        activeWorktreeId: worktree.id,
      });
    } catch (error) {
      set({ error: `仓库已打开，但无法保存到本地：${errorMessage(error)}` });
    }
  }

  function currentWorktree() {
    const state = get();
    const worktree = findWorktree(state.repositories, state.activeWorktreeId);
    if (!worktree) throw new Error('请先打开一个本地 Git 仓库。');
    return worktree;
  }

  /** 一次发布列表与活动工作区，并让旧工作区的异步读取失效。 */
  function activateWorktree(worktree: Worktree | undefined, repositories: Repository[], fallback?: RemovalFallback) {
    ++statusVersion;
    ++diffVersion;
    ++branchVersion;
    ++autoRefreshVersion;
    ++remoteCheckVersion;
    previousRemoteCheck = null;
    const native = worktree?.source === 'native';
    const waiting = worktree && repositoryOperationForWorktree({ ...get(), repositories }, worktree.id);
    const selection = worktree && !native ? resolveSelection(worktree) : null;
    set({
      repositories, activeWorktreeId: worktree?.id ?? '', selection, view: worktree ? get().view : 'changes',
      refreshing: native && !waiting, autoRefreshing: false, error: null, autoRefreshError: null,
      diff: emptyDiff, branches: emptyBranches, remoteCheck: null,
    });
    if (native && !waiting) void refresh({}, fallback);
    else if (worktree && !native) void loadDiff(worktree, selection);
  }

  async function loadDiff(worktree: Worktree, selection: Selection | null, preserve = false) {
    const version = ++diffVersion;
    const file = worktree.files.find(item => item.id === selection?.fileId);
    if (!file || !selection) { set({ diff: emptyDiff }); return; }
    if (worktree.source !== 'native') { set({ diff: { ...emptyDiff, file } }); return; }
    const previous = get().diff;
    const keepVisible = preserve && previous.file?.id === file.id;
    if (!keepVisible) set({ diff: { ...emptyDiff, loading: true } });
    try {
      const result = await nativeGit.diff(worktree.path, file.path, selection.area);
      if (version !== diffVersion) return;
      const snapshot = selection.area === 'staged'
        ? { ...file, head: result.original, index: result.modified, imagePreview: result.imagePreview, conflictPreview: result.conflictPreview, blame: result.blame }
        : { ...file, index: result.original, working: result.modified, imagePreview: result.imagePreview, conflictPreview: result.conflictPreview, blame: result.blame };
      const before = previous.file;
      const unchanged = keepVisible && before && !previous.error && previous.notice === result.notice
        && before.head === snapshot.head && before.index === snapshot.index && before.working === snapshot.working
        && (['original', 'modified'] as const).every(side => {
          const oldSource = before.blame?.[side];
          const newSource = snapshot.blame?.[side];
          return oldSource?.revision === newSource?.revision && oldSource?.path === newSource?.path
            && oldSource?.useContents === newSource?.useContents;
        })
        && before.imagePreview?.original === snapshot.imagePreview?.original
        && before.imagePreview?.modified === snapshot.imagePreview?.modified
        && before.conflictPreview?.markerSize === snapshot.conflictPreview?.markerSize
        && (['ours', 'theirs', 'working'] as const).every(side =>
          before.conflictPreview?.[side].text === snapshot.conflictPreview?.[side].text
          && before.conflictPreview?.[side].notice === snapshot.conflictPreview?.[side].notice)
        && before.git?.statusIndex === snapshot.git?.statusIndex && before.git?.statusWorktree === snapshot.git?.statusWorktree
        && before.git?.originalPath === snapshot.git?.originalPath && before.git?.conflicted === snapshot.git?.conflicted;
      if (!unchanged) set({ diff: { file: snapshot, loading: false, notice: result.notice, error: null } });
    } catch (error) {
      if (version !== diffVersion) return;
      if (keepVisible) set({ autoRefreshError: `文件差异更新失败，当前显示上次结果：${errorMessage(error)}` });
      else set({ diff: { ...emptyDiff, error: errorMessage(error) } });
    }
  }

  function repositoriesWith(worktree: Worktree) {
    return get().repositories.map(repository => ({
      ...repository, worktrees: repository.worktrees.map(item => item.id === worktree.id ? worktree : item),
    }));
  }

  function replaceWorktree(worktree: Worktree) {
    const state = get();
    const selection = resolveSelection(worktree, state.selection);
    set({
      repositories: repositoriesWith(worktree),
      selection,
    });
    if (worktree.source !== 'native') refreshDemoSync();
    void loadDiff(worktree, selection);
  }

  /** Git 公共目录决定仓库身份，打开兄弟目录时仍复用同一分组和草稿。 */
  function applyNativeRepository(result: NativeRepository, previousSelection: Selection | null, {
    silent = false, keepActive = false,
  } = {}) {
    const state = get();
    const repositoryId = `${nativeRepositoryIdPrefix}${result.commonDir}`;
    const previous = state.repositories.find(repository => repository.id === repositoryId);
    const repository = toRepository(result, previous);
    if (previous) {
      const removed = previous.worktrees.filter(item => !repository.worktrees.some(current => current.id === item.id));
      if (removed.length) useHistory.getState().forgetWorktrees(removed);
    }
    const worktree = toWorktree(result);
    const update = {
      repositories: previous
        ? state.repositories.map(item => item.id === repositoryId ? repository : item)
        : [...state.repositories, repository],
      mergeDrafts: initializeMergeDraft(worktree, state.mergeDrafts),
    };
    if (keepActive && state.activeWorktreeId !== worktree.id) {
      set(update);
      return;
    }
    /** 静默刷新尊重用户关闭标签的操作，不自动重新打开首个文件。 */
    const selection = silent && !previousSelection ? null : resolveSelection(worktree, previousSelection);
    const preserveDiff = silent && state.activeWorktreeId === worktree.id
      && previousSelection?.fileId === selection?.fileId && previousSelection?.area === selection?.area;
    set({
      ...update,
      activeWorktreeId: worktree.id,
      remoteCheck: state.activeWorktreeId === worktree.id ? state.remoteCheck : null,
      selection,
    });
    rememberSession();
    return loadDiff(worktree, selection, preserveDiff);
  }

  async function loadBranches(worktree: Worktree, backgroundActive?: () => boolean) {
    const version = backgroundActive ? branchVersion : ++branchVersion;
    const current = () => version === branchVersion && get().activeWorktreeId === worktree.id && (backgroundActive?.() ?? true);
    if (!backgroundActive) set({ branches: { ...get().branches, loading: true, error: null } });
    try {
      const items = worktree.source === 'native'
        ? await nativeGit.branches(worktree.path)
        : listDemoBranches(demoBranches(worktree).state, worktree);
      if (current()) {
        if (backgroundActive) ++branchVersion;
        set({ branches: { items, loading: false, error: null } });
      }
    } catch (error) {
      if (current()) {
        if (backgroundActive) return;
        set({ branches: { items: [], loading: false, error: errorMessage(error) } });
      }
    }
  }

  /** 只作废当前工作区的读取；后台结果回写其他仓库时不用动这些版本。 */
  function invalidateActiveReads(preserveDiff: boolean) {
    ++statusVersion;
    if (!preserveDiff) ++diffVersion;
    ++branchVersion;
    ++remoteCheckVersion;
    const state = get();
    return { refreshing: false, error: null, branches: { ...state.branches, loading: false },
      remoteCheck: state.remoteCheck?.checking ? previousRemoteCheck : state.remoteCheck };
  }

  /** 声明目标仓库的前台操作检查该仓库的后台锁；打开新路径仅受前台互斥限制。 */
  function beginMutation({ preserveDiff = false, repositoryId }: { preserveDiff?: boolean; repositoryId?: string | null } = {}) {
    const state = get();
    const operation = repositoryId === undefined ? repositoryOperationForWorktree(state) : repositoryId && state.repositoryOperations[repositoryId];
    if (state.busy || operation) throw new Error('Git 操作正在进行，请稍候。');
    set({ ...invalidateActiveReads(preserveDiff), busy: true });
  }

  /** 写操作会使先前状态读取失效；释放写锁时接续尚未完成的 checkout 快照。 */
  function finishMutation() {
    const state = get();
    const pending = findWorktree(state.repositories, state.activeWorktreeId)?.checkoutRead;
    const resume = pending && !pending.error;
    set({ busy: false, ...(resume && { refreshing: true }) });
    if (resume) void refresh();
  }

  /** 获取结束后补读共享引用；若期间来了更新的本地刷新，弃用旧结果再读。 */
  async function readRemoteSnapshot(worktree: Worktree, current: () => boolean): Promise<Worktree | undefined> {
    while (current()) {
      const version = statusVersion;
      try {
        const result = await nativeGit.status(worktree.path);
        if (!current()) return;
        if (version !== statusVersion) continue;
        ++statusVersion;
        void applyNativeRepository(result, get().selection, { silent: true });
        if (get().refreshing) set({ refreshing: false });
        return findWorktree(get().repositories, worktree.id);
      } catch (error) {
        if (!current()) return;
        if (version === statusVersion) throw error;
      }
    }
  }

  /** 各仓库独立恢复，选中的 linked worktree 按需读取状态，只加载当前文件的 Diff。 */
  async function restoreNativeSession() {
    let session: RepositorySession;
    try { session = readSession(); }
    catch (error) { set({ error: errorMessage(error) }); return; }
    if (!session.repositories.length) return;
    beginMutation();
    set({ restoring: true });
    try {
      const results = await Promise.allSettled(session.repositories.map(item => nativeGit.open(item.path)));
      let repositories: Repository[] = [];
      const loaded: Worktree[] = [];
      const errors: string[] = [];
      for (const [index, result] of results.entries()) {
        if (result.status === 'rejected') {
          restoredRepositoryIds.set(session.repositories[index].path, null);
          errors.push(`${session.repositories[index].path}：${errorMessage(result.reason)}`);
          continue;
        }
        const repository = toRepository(result.value, repositories.find(item => item.id === `${nativeRepositoryIdPrefix}${result.value.commonDir}`));
        restoredRepositoryIds.set(session.repositories[index].path, repository.id);
        repositories = [...repositories.filter(item => item.id !== repository.id), repository];
        loaded.push(toWorktree(result.value));
      }
      let worktree = findWorktree(repositories, session.activeWorktreeId);
      if (!worktree || worktree.available === false || worktree.bare) worktree = loaded[0];
      const targetId = worktree?.id;
      if (worktree && !loaded.some(item => item.id === targetId)) {
        try {
          const result = await nativeGit.status(worktree.path);
          repositories = repositories.map(item => item.id === `${nativeRepositoryIdPrefix}${result.commonDir}` ? toRepository(result, item) : item);
          worktree = toWorktree(result);
        } catch (error) {
          errors.push(`${worktree.path}：${errorMessage(error)}`);
          worktree = loaded[0];
        }
      }
      const selection = worktree ? resolveSelection(worktree) : null;
      const mergeDrafts = repositories.flatMap(repository => repository.worktrees).reduce((drafts, item) => initializeMergeDraft(item, drafts), get().mergeDrafts);
      set({ repositories, activeWorktreeId: worktree?.id ?? '', selection, mergeDrafts, error: errors.length ? `部分仓库恢复失败：\n${errors.join('\n')}` : null });
      if (worktree) void loadDiff(worktree, selection);
    } finally { set({ busy: false, restoring: false }); }
  }

  async function refreshAfterMutation(worktree: Worktree, failurePrefix = '操作已完成，但刷新失败') {
    try {
      void applyNativeRepository(await nativeGit.status(worktree.path), get().selection);
    } catch (error) {
      invalidateBranchSync(worktree);
      set(state => ({
        error: `${failurePrefix}：${errorMessage(error)}`, diff: emptyDiff,
        repositories: state.repositories.map(repository => ({
          ...repository,
          worktrees: repository.worktrees.map(item => item.id === worktree.id ? { ...item, remote: undefined } : item),
        })),
      }));
    }
  }

  /** 前台操作即使报错也可能已变更引用或写入索引，统一读回并单独返回刷新警告。 */
  async function refreshAfterRefMutation(worktree: Worktree, failurePrefix?: string) {
    await refreshAfterMutation(worktree, failurePrefix);
    const updated = currentWorktree();
    await loadBranches(updated);
    const history = useHistory.getState();
    const refreshHistory = get().view === 'history' || history.sessions[worktree.id]?.initialized;
    if (refreshHistory) await history.refresh(updated);
    const historyError = refreshHistory && useHistory.getState().sessions[worktree.id]?.error;
    return [get().error, get().branches.error && `分支列表刷新失败：${get().branches.error}`,
      historyError && `提交历史刷新失败：${historyError}`].filter(Boolean).join('\n');
  }

  function beginRepositoryOperation(repositoryId: string, worktree: Worktree, kind: RepositoryOperation['kind']) {
    const state = get();
    if (state.busy || state.repositoryOperations[repositoryId]) throw new Error('Git 操作正在进行，请稍候。');
    const task = { kind, worktreeId: worktree.id, branch: worktree.branch };
    const repositoryOperationIssues = { ...state.repositoryOperationIssues };
    delete repositoryOperationIssues[worktree.id];
    set({ ...invalidateActiveReads(true), repositoryOperations: { ...state.repositoryOperations, [repositoryId]: task }, repositoryOperationIssues });
  }

  function finishRepositoryOperation(repositoryId: string, worktreeId: string) {
    const state = get();
    const repositoryOperations = { ...state.repositoryOperations };
    delete repositoryOperations[repositoryId];
    const refreshSibling = !state.busy && state.activeWorktreeId !== worktreeId
      && state.repositories.find(item => item.id === repositoryId)?.worktrees.some(item => item.id === state.activeWorktreeId);
    set({ repositoryOperations, ...(refreshSibling && { refreshing: true }) });
    if (refreshSibling) void refresh();
  }

  function recordRepositoryOperationIssue(worktree: Worktree, message: string) {
    set(state => ({
      repositoryOperationIssues: { ...state.repositoryOperationIssues, [worktree.id]: { branch: worktree.branch, message } },
    }));
  }

  /** 后台读回只合并发起仓库，避免覆盖另一个工作区的选中项和读取。 */
  async function readRepositoryOperationSnapshot(worktree: Worktree, repositoryId: string) {
    const result = await nativeGit.status(worktree.path);
    if (result.path !== worktree.path || `${nativeRepositoryIdPrefix}${result.commonDir}` !== repositoryId) {
      throw new Error('工作区状态已变化，请刷新后重试。');
    }
    if (get().activeWorktreeId === worktree.id) ++statusVersion;
    void applyNativeRepository(result, get().selection, { silent: true, keepActive: true });
    return findWorktree(get().repositories, worktree.id)!;
  }

  async function refreshAfterRepositoryRemoteOperation(worktree: Worktree, repositoryId: string, completed: boolean): Promise<string[]> {
    let updated: Worktree;
    try {
      updated = await readRepositoryOperationSnapshot(worktree, repositoryId);
    } catch (error) {
      invalidateBranchSync(worktree);
      set(state => ({
        repositories: state.repositories.map(repository => repository.id !== repositoryId ? repository : {
          ...repository, worktrees: repository.worktrees.map(item => item.id === worktree.id ? { ...item, remote: undefined } : item),
        }),
      }));
      return [`${completed ? '操作已完成，但刷新失败' : '远程操作失败，且无法刷新仓库状态'}：${errorMessage(error)}`];
    }
    const visible = get().activeWorktreeId === worktree.id;
    const branchRead = visible ? loadBranches(updated) : undefined;
    const version = branchVersion;
    const history = useHistory.getState();
    const refreshHistory = history.sessions[worktree.id]?.initialized || (visible && get().view === 'history');
    await Promise.all([branchRead, refreshHistory && history.refresh(updated)]);
    const branchError = branchRead && version === branchVersion && get().activeWorktreeId === worktree.id ? get().branches.error : null;
    const historyError = refreshHistory && useHistory.getState().sessions[worktree.id]?.error;
    return [
      ...(branchError ? [`分支列表刷新失败：${branchError}`] : []),
      ...(historyError ? [`提交历史刷新失败：${historyError}`] : []),
    ];
  }

  async function runPush(worktree: Worktree, remote?: string): Promise<GitRemoteResult> {
    const state = get();
    if (isActiveWorktreeBusy(state)) throw new Error('Git 操作正在进行，请稍候。');
    const repository = state.repositories.find(item => item.worktrees.some(item => item.id === worktree.id))!;
    const upstream = worktree.remote!;
    if (upstream.upstreamRemote && remote && remote !== upstream.upstreamRemote) {
      throw new Error('当前分支的上游已变化，请刷新后重新推送。');
    }
    const remoteName = upstream.upstreamRemote ?? remote ?? upstream.defaultRemote;
    const targetBranch = upstream.upstreamRemote ? upstream.upstreamBranch : worktree.branch;
    if (!remoteName) throw new Error('请选择用于首次推送的远程仓库。');
    if (!targetBranch) throw new Error('当前分支没有唯一的远程上游分支，请先调整跟踪配置。');

    const target: GitPushTarget = {
      commonDir: repository.id.slice(nativeRepositoryIdPrefix.length),
      branch: worktree.branch, remote: remoteName, targetBranch, setUpstream: !upstream.upstreamRemote,
    };
    beginRepositoryOperation(repository.id, worktree, 'push');

    try {
      let result: GitRemoteResult | undefined;
      let failure: unknown;
      try { result = await nativeGit.push(worktree.path, remote, target); }
      catch (error) { failure = error; }
      const refreshWarnings = await refreshAfterRepositoryRemoteOperation(worktree, repository.id, Boolean(result));
      const warning = [result?.warning, ...refreshWarnings].filter(Boolean).join('\n') || null;
      const message = result ? warning : [errorMessage(failure), warning].filter(Boolean).join('\n');
      if (message) recordRepositoryOperationIssue(worktree, message);
      if (!result) throw Object.assign(new Error(errorMessage(failure)), { cause: failure });
      return { warning };
    } finally {
      finishRepositoryOperation(repository.id, worktree.id);
    }
  }

  async function synchronizeWorktree(worktree: Worktree, confirmed?: GitMergePreview): Promise<WorktreeSyncResult> {
    const state = get();
    const repository = state.repositories.find(item => item.worktrees.some(tree => tree.id === worktree.id));
    const current = repository?.worktrees.find(tree => tree.id === state.activeWorktreeId);
    const upstream = worktree.remote;
    if (!repository || !current || current.id !== worktree.id || current.branch !== worktree.branch ||
      current.remote?.upstreamRemote !== upstream?.upstreamRemote || current.remote?.upstreamBranch !== upstream?.upstreamBranch ||
      (confirmed && (confirmed.sourceRef !== current.remote?.upstreamRef || confirmed.targetBranch !== current.branch || syncPreviewWorktrees.get(confirmed) !== current.id))) {
      throw new Error('工作区状态已变化，请刷新后重试。');
    }
    if (state.refreshing) throw new Error('Git 操作正在进行，请稍候。');
    const blocked = remoteBlockReason(current, 'pull');
    if (blocked) throw new Error(blocked);
    if (!upstream?.upstreamRemote || !upstream.upstreamBranch) throw new Error('当前分支没有唯一的远程上游分支，请先调整跟踪配置。');
    const target: GitPushTarget = {
      commonDir: repository.id.slice(nativeRepositoryIdPrefix.length), branch: worktree.branch,
      remote: upstream.upstreamRemote, targetBranch: upstream.upstreamBranch, setUpstream: false,
    };

    beginRepositoryOperation(repository.id, worktree, 'sync');
    if (confirmed) syncPreviewWorktrees.delete(confirmed);
    try {
      let result: WorktreeSyncResult | undefined;
      let failure: unknown;
      try {
        result = await executeWorktreeSync(worktree.path, target,
          () => readRepositoryOperationSnapshot(worktree, repository.id), confirmed);
      } catch (error) { failure = error; }

      const warnings = await refreshAfterRepositoryRemoteOperation(worktree, repository.id, Boolean(result));
      if (!result) {
        const message = errorMessage(failure);
        recordRepositoryOperationIssue(worktree, [message, ...warnings].join('\n'));
        throw Object.assign(new Error(message), { cause: failure });
      }
      if (!confirmed && get().activeWorktreeId === worktree.id && findWorktree(get().repositories, worktree.id)?.remote) {
        set({ remoteCheck: { worktreeId: worktree.id, checking: false, error: null } });
      }
      if (result.outcome === 'confirm') {
        syncPreviewWorktrees.set(result.preview, worktree.id);
        if (warnings.length) recordRepositoryOperationIssue(worktree, warnings.join('\n'));
        return result;
      }
      if ((result.outcome === 'conflicts' || result.outcome === 'pending') && get().activeWorktreeId === worktree.id) set({ view: 'changes' });
      const warning = [result.warning, ...warnings].filter(Boolean).join('\n') || null;
      if (warning) recordRepositoryOperationIssue(worktree, warning);
      return { ...result, warning };
    } finally {
      finishRepositoryOperation(repository.id, worktree.id);
    }
  }

  function clearCommittedDraft(worktreeId: string, draft: CommitDraft) {
    set(state => state.drafts[worktreeId]?.message === draft.message
      ? { drafts: { ...state.drafts, [worktreeId]: emptyDraft } } : {});
  }

  /** Git 完成后单独显示刷新阶段，失败的 hook 也可能已改动暂存区。 */
  async function runCommit(worktree: Worktree, draft: CommitDraft, summary: string, description: string) {
    const repository = get().repositories.find(item => item.worktrees.some(item => item.id === worktree.id))!;
    beginRepositoryOperation(repository.id, worktree, 'commit');
    try {
      let commitId: string;
      const showCommitResult = (commitResult: NonNullable<RepositoryOperation['commitResult']>) => set(state => ({
        repositoryOperations: {
          ...state.repositoryOperations,
          [repository.id]: { ...state.repositoryOperations[repository.id], commitResult },
        },
      }));
      try {
        ({ commitId } = await nativeGit.commit(worktree.path, summary, description));
      } catch (cause) {
        const message = errorMessage(cause);
        showCommitResult('failed');
        recordRepositoryOperationIssue(worktree, message);
        try { await readRepositoryOperationSnapshot(worktree, repository.id); }
        catch { /* Git 原始报错保留在发起工作树。 */ }
        throw Object.assign(new Error(message), { cause });
      }
      clearCommittedDraft(worktree.id, draft);
      showCommitResult('committed');
      try { await readRepositoryOperationSnapshot(worktree, repository.id); }
      catch (cause) {
        invalidateBranchSync(worktree);
        recordRepositoryOperationIssue(worktree, `操作已完成，但刷新失败：${errorMessage(cause)}`);
      }
      return commitId;
    } finally {
      finishRepositoryOperation(repository.id, worktree.id);
    }
  }

  /** 本地切换一经确认就撤下旧文件，同时修正缓存列表里的当前分支和工作树占用。 */
  function publishBranchSwitch(worktree: Worktree, branch: string, selectedRef?: string) {
    ++diffVersion;
    const real = worktree.source === 'native';
    const updated = { ...worktree, branch, detached: false, hasHead: true, remote: undefined, branchSync: null,
      checkoutRead: real && selectedRef ? { branch, error: null } : undefined, files: real ? [] : worktree.files };
    const cached = get().branches.items;
    const localRef = `refs/heads/${branch}`;
    const items = cached.map(item => {
      if (item.fullName === localRef) return { ...item, current: true, worktreePath: worktree.path };
      return item.current ? { ...item, current: false, worktreePath: null } : item;
    });
    const remote = cached.find(item => item.kind === 'remote' && item.fullName === selectedRef);
    if (remote && !items.some(item => item.current)) {
      items.unshift({ ...remote, fullName: localRef, name: branch, kind: 'local', current: true, worktreePath: worktree.path,
        upstream: remote.fullName, localName: null, ahead: null, behind: null });
    }
    set(state => ({
      repositories: repositoriesWith(updated),
      selection: real ? null : state.selection,
      diff: real ? emptyDiff : state.diff,
      remoteCheck: null,
      branches: { ...emptyBranches, items },
      view: 'changes',
    }));
  }

  /** 仅修改引用时保留阅读状态；已完成的写入不因随后刷新失败而变成操作失败。 */
  async function runBranchMutation<T extends GitDeleteBranchResult & { switched?: boolean }>(worktree: Worktree, action: () => Promise<T>): Promise<T> {
    if (worktree.operation) throw new Error('请先完成或中止当前 Git 操作，再管理分支。');
    beginMutation({ preserveDiff: true });
    try {
      const result = await action();
      if (result.switched) {
        publishBranchSwitch(worktree, result.branch);
        if (worktree.source === 'native') await refreshAfterMutation(worktree);
      }
      if (worktree.source !== 'native') refreshDemoSync();
      await loadBranches(currentWorktree());
      const warning = [result.warning, get().error, get().branches.error && `操作已完成，但分支列表刷新失败：${get().branches.error}`].filter(Boolean).join('\n') || null;
      return { ...result, warning };
    } catch (error) {
      throw Object.assign(new Error(errorMessage(error)), { cause: error });
    } finally { set({ busy: false }); }
  }

  /** 合并失败也重读磁盘，Git 可能已经写入冲突索引或留下待完成的合并。 */
  async function runMergeMutation(worktree: Worktree, action: () => Promise<GitMergeResult>) {
    beginMutation();
    try {
      const result = await action();
      const completed = result.outcome !== 'conflicts' && result.outcome !== 'pending';
      if (completed) {
        set(state => {
          const mergeDrafts = { ...state.mergeDrafts };
          delete mergeDrafts[worktree.id];
          return {
            mergeDrafts,
            repositories: state.repositories.map(repository => ({
              ...repository,
              worktrees: repository.worktrees.map(item => item.id === worktree.id ? { ...item, operation: null } : item),
            })),
          };
        });
      }
      await refreshAfterMutation(worktree, completed ? undefined : '合并尚未完成，且无法刷新仓库状态');
      await loadBranches(currentWorktree());
      if (result.warning) set(state => ({ error: [result.warning, state.error].filter(Boolean).join('\n') }));
      return result;
    } catch (error) {
      const message = errorMessage(error);
      await refreshAfterMutation(worktree, '操作失败，且无法刷新仓库状态');
      set(state => ({ error: [message, state.error].filter(Boolean).join('\n') }));
      throw Object.assign(new Error(message), { cause: error });
    } finally { set({ busy: false }); }
  }

  /** 预览与确认均校验历史范围和工作区，防止确认期间用户切换筛选分支。 */
  function revertWorktree(preview?: GitRevertPreview | GitUncommitPreview) {
    const worktree = currentWorktree();
    if (isActiveWorktreeBusy(get()) || get().refreshing) throw new Error('Git 操作正在进行，请稍候。');
    const history = useHistory.getState().sessions[worktree.id];
    const blocked = revertStartBlockReason(worktree, history?.reference ?? null);
    if (blocked) throw new Error(blocked);
    if (preview && preview.targetRef !== `refs/heads/${worktree.branch}`) throw new Error('工作区状态已变化，请刷新后重试。');
    if (history?.updated || history?.error || (preview && history?.snapshot && history.snapshot !== preview.targetOid)) {
      throw new Error('请刷新提交历史后再撤销。');
    }
    return worktree;
  }

  /** 以完整快照和待推送集合核对目标，搜索或分页可能隐藏配对的另一条提交。 */
  function uncommitWorktree(oid: string, expectedHead: string, preview?: GitUncommitPreview) {
    const worktree = revertWorktree(preview);
    const history = useHistory.getState().sessions[worktree.id];
    const outgoing = history?.outgoing;
    const blocked = uncommitUpstreamBlockReason(worktree, outgoing?.upstream);
    if (blocked) throw new Error(blocked);
    if (!outgoing || history.loading || history.snapshot !== expectedHead ||
      oid !== (outgoing.recoveryOid ?? expectedHead) ||
      !outgoing.oids.includes(expectedHead) || !outgoing.oids.includes(oid)) {
      throw new Error('请刷新提交历史后再撤销。');
    }
    if (preview && (preview.targetBranch !== worktree.branch || preview.upstreamRef !== outgoing.upstream ||
      preview.upstreamRemote !== worktree.remote?.upstreamRemote || preview.upstreamBranch !== worktree.remote?.upstreamBranch)) {
      throw new Error('工作区状态已变化，请刷新后重试。');
    }
    return worktree;
  }

  /** 新建反向提交和撤回到暂存区都会改变引用，即使 Git 失败也要读回实际状态。 */
  async function runHistoryMutation<T extends GitRevertResult | GitUncommitResult>(worktree: Worktree, action: () => Promise<T>) {
    beginMutation();
    try {
      let result: T | undefined;
      let failure: unknown;
      try { result = await action(); }
      catch (error) { failure = error; }
      const outcome = result && 'outcome' in result ? result.outcome : null;
      const pending = outcome === 'conflicts' || outcome === 'pending';
      if (outcome && !pending && worktree.operation) {
        // 完成后即使状态重读失败也不能再次操作上一轮 REVERT_HEAD。
        set({ repositories: repositoriesWith({ ...worktree, operation: null }) });
      }
      const warning = await refreshAfterRefMutation(worktree,
        !result ? '操作失败，且无法刷新仓库状态' : pending ? '撤销尚未完成，且无法刷新仓库状态' : undefined);
      if (result && 'message' in result) {
        // 以刷新完成时的草稿为准，不能覆盖用户在预览后输入的内容。
        const draft = { message: result.message };
        set(state => ({
          view: 'changes',
          drafts: state.drafts[worktree.id]?.message ? state.drafts : { ...state.drafts, [worktree.id]: draft },
        }));
      } else if (pending || currentWorktree().operation?.kind === 'revert') set({ view: 'changes' });
      const message = [result ? result.warning : errorMessage(failure), warning].filter(Boolean).join('\n') || null;
      set({ error: message });
      if (!result) throw Object.assign(new Error(errorMessage(failure)), { cause: failure });
      return { ...result, warning: message };
    } finally { finishMutation(); }
  }

  /** 恢复只允许单次撤销，绑定当前分支及两个提交，防止误操作外部发起的批量任务。 */
  async function resumeRevert(action: 'continue' | 'abort') {
    const worktree = currentWorktree();
    const operation = worktree.operation;
    if (worktree.source !== 'native' || worktree.detached || worktree.checkoutRead ||
      operation?.kind !== 'revert' || !operation.revertHead) throw new Error('工作区状态已变化，请刷新后重试。');
    if (action === 'continue') {
      const blocked = revertContinueBlockReason(worktree);
      if (blocked) throw new Error(blocked);
    }
    const { head, revertHead } = operation;
    const command = action === 'continue' ? nativeGit.continueRevert : nativeGit.abortRevert;
    return runHistoryMutation(worktree, () => command(worktree.path, head, revertHead, `refs/heads/${worktree.branch}`));
  }

  function nativeWorktree() {
    const worktree = currentWorktree();
    if (worktree.source !== 'native') throw new Error('请在真实仓库中合并分支。');
    return worktree;
  }

  function unfinishedMerge(worktree: Worktree) {
    if (worktree.operation?.kind !== 'merge') throw new Error('当前没有待完成的合并，请刷新后重试。');
    return worktree.operation;
  }

  /** 整组选中文件一次交给后端处理，避免逐文件通信和重复扫描仓库。 */
  async function changeStage(fileIds: string | string[], stage: boolean) {
    const worktree = currentWorktree();
    const files = (Array.isArray(fileIds) ? fileIds : [fileIds]).map(id => {
      const file = worktree.files.find(item => item.id === id);
      if (!file) throw new Error('该文件状态已变化，请刷新后重试。');
      return file;
    });
    beginMutation();
    try {
      if (worktree.source === 'native') {
        await (stage ? nativeGit.stage : nativeGit.unstage)(worktree.path, files.map(file => file.path));
        await refreshAfterMutation(worktree);
      } else {
        replaceWorktree(files.reduce((current, file) => (stage ? stageFile : unstageFile)(current, file.id), worktree));
      }
    } catch (error) {
      const message = errorMessage(error);
      if (worktree.source === 'native') await refreshAfterMutation(worktree);
      set({ error: message });
      throw Object.assign(new Error(message), { cause: error });
    } finally { set({ busy: false }); }
  }

  /** 仅标记本次确认无法访问的工作树；继续回退前排除期间已被移除的候选。 */
  function skipUnavailableWorktree(missing: Worktree, fallback: RemovalFallback, reassigned?: { groupId: string; paths: Set<string> }) {
    const repositories = get().repositories.map(repository => ({
      ...repository, worktrees: repository.worktrees.map(item => item.id === missing.id ? { ...item, available: false } : item),
    }));
    const [next, ...rest] = fallback.remaining.filter(candidate => {
      const item = findWorktree(repositories, candidate.id);
      return item && !item.bare && item.available !== false;
    });
    let error: string | null = null;
    try {
      const session = readSession();
      saveSession({
        repositories: reassigned ? session.repositories.filter(entry =>
          registeredId(entry) !== reassigned.groupId || !reassigned.paths.has(entry.path)) : session.repositories,
        activeWorktreeId: next?.id ?? '',
      });
    } catch { error = '保存失败，请重试。'; }
    activateWorktree(next, repositories, { ...fallback, remaining: rest });
    if (error) set({ error });
  }

  /** 移除后的首次读取遇到明确目录错误时，沿原侧栏顺序继续寻找可用工作区。 */
  async function refresh({ silent = false } = {}, fallback?: RemovalFallback) {
    const worktree = findWorktree(get().repositories, get().activeWorktreeId);
    if (!worktree || isActiveWorktreeBusy(get())) return;
    if (silent && (get().refreshing || get().autoRefreshing)) return;
    if (worktree.source !== 'native') { refreshDemoSync(); void loadDiff(worktree, get().selection); return; }
    const checkout = worktree.checkoutRead;
    const version = ++statusVersion;
    const autoVersion = silent ? ++autoRefreshVersion : autoRefreshVersion;
    set(silent ? { autoRefreshing: true, autoRefreshError: null } : {
      refreshing: true, ...(checkout ? {} : { error: null }), autoRefreshError: null,
    });
    try {
      const result = await nativeGit.status(worktree.path);
      if (version === statusVersion && get().activeWorktreeId === worktree.id) {
        if (fallback) {
          const group = get().repositories.find(item => item.worktrees.some(candidate => candidate.id === worktree.id))!;
          const returnedId = `${nativeRepositoryIdPrefix}${result.commonDir}`;
          if (result.path !== worktree.path || returnedId !== group.id) {
            const reassigned = returnedId === fallback.removedId
              ? { groupId: group.id, paths: new Set([worktree.path, result.path, ...result.worktrees.map(item => item.path)]) }
              : undefined;
            skipUnavailableWorktree(worktree, fallback, reassigned);
            return;
          }
        }
        const diff = applyNativeRepository(result, get().selection, { silent: silent && !checkout });
        if (checkout) set({ refreshing: false });
        await diff;
      }
    } catch (error) {
      if (version === statusVersion) {
        const message = errorMessage(error);
        if (fallback && unavailableWorktreeError(message)) {
          skipUnavailableWorktree(worktree, fallback);
          return;
        }
        invalidateBranchSync(worktree);
        if (checkout) {
          set({ repositories: repositoriesWith({ ...currentWorktree(), checkoutRead: { ...checkout, error: `操作已完成，但刷新失败：${message}` } }) });
        } else set(silent
          ? { autoRefreshError: `自动刷新失败，可点击「刷新」重试：${errorMessage(error)}` }
          : { error: errorMessage(error) });
      }
    } finally {
      if (silent && autoVersion === autoRefreshVersion) set({ autoRefreshing: false });
      if (!silent && version === statusVersion) set({ refreshing: false });
    }
  }

  return {
    ...freshState(),
    synchronizeWorktree,
    checkRemote: async signal => {
      const state = get();
      const worktree = findWorktree(state.repositories, state.activeWorktreeId);
      if (signal.aborted || isActiveWorktreeBusy(state) || state.restoring || state.refreshing || state.autoRefreshing || state.remoteCheck?.checking
        || !worktree || remoteBlockReason(worktree, 'fetch')) return;
      const repository = state.repositories.find(item => item.worktrees.some(item => item.id === worktree.id))!;
      if (state.backgroundFetchingRepositoryIds.includes(repository.id)) return;
      const version = ++remoteCheckVersion;
      const current = () => version === remoteCheckVersion && get().activeWorktreeId === worktree.id;
      const previous = state.remoteCheck?.worktreeId === worktree.id ? state.remoteCheck : null;
      const cancel = () => {
        if (!current()) return;
        ++remoteCheckVersion;
        set({ remoteCheck: previous });
      };
      previousRemoteCheck = previous;
      signal.addEventListener('abort', cancel, { once: true });
      set({ remoteCheck: { worktreeId: worktree.id, checking: true, error: previous?.error ?? null },
        backgroundFetchingRepositoryIds: [...state.backgroundFetchingRepositoryIds, repository.id] });

      let failure: string | null = null;
      try {
        try { failure = (await nativeGit.fetch(worktree.path, true)).warning; }
        catch (error) { failure = errorMessage(error); }
        finally { set(state => ({ backgroundFetchingRepositoryIds: state.backgroundFetchingRepositoryIds.filter(id => id !== repository.id) })); }
        // 多个远程中途失败时也补读，已更新的引用仍可用，但计数继续标记为可能过期。
        const updated = await readRemoteSnapshot(worktree, current);
        if (!updated || !current()) return;
        const history = useHistory.getState();
        await Promise.all([
          loadBranches(updated, current),
          history.checkForUpdates(updated, current),
        ]);
      } catch (error) {
        failure ??= errorMessage(error);
      } finally {
        signal.removeEventListener('abort', cancel);
        if (current()) set({ remoteCheck: { worktreeId: worktree.id, checking: false, error: failure } });
      }
    },
    runRemote: async (action, remote) => {
      const worktree = currentWorktree();
      const blocked = remoteBlockReason(worktree, action);
      if (blocked) throw new Error(blocked);
      if (action === 'push') return runPush(worktree, remote);
      beginMutation({ preserveDiff: action !== 'pull' });
      set({ remoteOperation: action });
      let result: GitRemoteResult | undefined;
      let failure: unknown;
      try {
        try {
          result = action === 'fetch' ? await nativeGit.fetch(worktree.path, false, remote) : await nativeGit.pull(worktree.path);
        } catch (error) { failure = error; }
        const refreshWarning = await refreshAfterRefMutation(worktree, result ? undefined : '远程操作失败，且无法刷新仓库状态');
        const warning = [result?.warning, refreshWarning].filter(Boolean).join('\n') || null;
        if (!result) {
          const message = errorMessage(failure);
          set({ error: [message, warning].filter(Boolean).join('\n'), ...(action === 'fetch' && {
            remoteCheck: { worktreeId: worktree.id, checking: false, error: message },
          }) });
          throw Object.assign(new Error(message), { cause: failure });
        }
        set({ error: warning, ...(action === 'fetch' && {
          remoteCheck: { worktreeId: worktree.id, checking: false, error: result.warning ?? (currentWorktree().remote ? null : warning) },
        }) });
        return { warning };
      } finally { set({ busy: false, remoteOperation: null }); }
    },
    restoreSession: () => {
      if (restorePromise) return restorePromise;
      if (!isTauri() || get().repositories.length || get().busy) return Promise.resolve();
      return restorePromise = restoreNativeSession();
    },
    openRepository: async path => {
      if (!isTauri()) throw new Error('请在桌面应用中打开本地仓库。');
      const state = get();
      const registered = state.repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === path);
      if (registered && !state.busy && repositoryOperationForWorktree(state, registered.id)) {
        state.selectWorktree(registered.id);
        return;
      }
      beginMutation({ repositoryId: null });
      try {
        const result = await nativeGit.open(path);
        for (const entryPath of [path, result.path, ...result.worktrees.map(item => item.path)]) {
          if (restoredRepositoryIds.has(entryPath)) restoredRepositoryIds.set(entryPath, `${nativeRepositoryIdPrefix}${result.commonDir}`);
        }
        void applyNativeRepository(result, null);
        set({ view: 'changes', branches: emptyBranches });
      } catch (error) {
        const message = errorMessage(error);
        set({ error: message });
        const worktree = findWorktree(get().repositories, get().activeWorktreeId);
        if (worktree) void loadDiff(worktree, get().selection);
        throw Object.assign(new Error(message), { cause: error });
      } finally { finishMutation(); }
    },
    removeRepository: id => {
      const state = get();
      if (state.busy || state.restoring || state.repositoryOperations[id] || state.backgroundFetchingRepositoryIds.includes(id)) throw new Error('Git 操作正在进行，请稍候。');
      const repository = state.repositories.find(item => item.id === id);
      if (!repository) return;
      const active = repository.worktrees.some(item => item.id === state.activeWorktreeId);
      const [next, ...remaining] = active ? worktreesAfterRemoval(state.repositories, id) : [];
      if (isTauri()) {
        try {
          const session = readSession();
          saveSession({
            repositories: session.repositories.filter(item => registeredId(item) !== id),
            activeWorktreeId: active ? next?.id ?? '' : state.activeWorktreeId,
          });
        } catch (cause) { throw Object.assign(new Error('保存失败，请重试。'), { cause }); }
      }
      const repositories = state.repositories.filter(item => item.id !== id);
      if (active) activateWorktree(next, repositories, { removedId: id, remaining });
      else set({ repositories });
      useHistory.getState().forgetWorktrees(repository.worktrees);
      demoBranchStates.delete(id);
      for (const [path, current] of restoredRepositoryIds) if (current === id) restoredRepositoryIds.delete(path);
    },
    removeWorktree: async (repositoryId, worktreeId, mode) => {
      const state = get();
      if (state.busy || state.restoring || state.repositoryOperations[repositoryId] || state.backgroundFetchingRepositoryIds.includes(repositoryId)) throw new Error('Git 操作正在进行，请稍候。');
      const repository = state.repositories.find(item => item.id === repositoryId);
      const target = repository?.worktrees.find(item => item.id === worktreeId);
      if (!repository || !target || worktreeRemovalMode(target) !== mode) throw new Error('工作树状态已变化，请刷新仓库后重试。');

      const active = state.activeWorktreeId === worktreeId;
      const remaining = { ...repository, worktrees: repository.worktrees.filter(item => item.id !== worktreeId) };
      const sameRepository = availableWorktrees(remaining);
      const [next, ...fallback] = active ? [...sameRepository, ...worktreesAfterRemoval(state.repositories, repositoryId)] : [];
      const activeWorktreeId = active ? next?.id ?? '' : state.activeWorktreeId;
      const commonDir = repositoryId.slice(nativeRepositoryIdPrefix.length);
      beginMutation({ preserveDiff: true, repositoryId });
      let warning: string | null;
      try {
        ({ warning } = await nativeGit.removeWorktree(commonDir, target.path, mode));
        const current = get();
        const drafts = { ...current.drafts };
        const mergeDrafts = { ...current.mergeDrafts };
        delete drafts[worktreeId];
        delete mergeDrafts[worktreeId];
        set({ drafts, mergeDrafts });
        useHistory.getState().forgetWorktrees([target]);
        const repositories = current.repositories.map(item => item.id === repositoryId ? remaining : item);
        if (active) activateWorktree(next, repositories);
        else set({ repositories });

        try {
          const session = readSession();
          /** 裸仓库没有主工作目录，登记入口可能恰好是本次删除的关联工作树。 */
          const entries = session.repositories.flatMap(entry => registeredId(entry) === repositoryId && entry.path === target.path
            ? sameRepository.slice(0, 1).map(item => ({ id: repositoryId, path: item.path })) : [entry]);
          saveSession({ repositories: entries, activeWorktreeId });
          if (restoredRepositoryIds.get(target.path) === repositoryId) restoredRepositoryIds.delete(target.path);
        } catch { warning ??= '工作树已移除，但无法保存仓库会话。'; }
      } catch (cause) {
        throw Object.assign(new Error(errorMessage(cause)), { cause });
      } finally {
        if (next && get().activeWorktreeId === next.id) set({ busy: false });
        else finishMutation();
      }
      if (next?.source === 'native') void refresh({}, { remaining: fallback });
      return { warning };
    },
    setAutoRefreshError: autoRefreshError => set({ autoRefreshError }),
    refresh,
    selectWorktree: id => {
      if (get().busy) return;
      const worktree = findWorktree(get().repositories, id);
      if (!worktree) return;
      if (worktree.bare || worktree.available === false) {
        set({ error: worktree.bare ? '裸仓库没有可查看的工作目录。' : '工作目录不可用，请检查路径后刷新仓库。' });
        return;
      }
      activateWorktree(worktree, get().repositories);
      rememberSession();
    },
    loadBranches: async ({ allowCached = false } = {}) => {
      const worktree = findWorktree(get().repositories, get().activeWorktreeId);
      if (!worktree) return;
      if (!allowCached) return loadBranches(worktree);
      if (pickerRead?.version === branchVersion) return pickerRead.promise;
      const promise = loadBranches(worktree);
      pickerRead = { version: branchVersion, promise };
      await promise;
      if (pickerRead?.promise === promise) pickerRead = undefined;
    },
    checkoutBranch: async (fullName, syncUpstream) => {
      const worktree = currentWorktree();
      if (worktree.source !== 'native') {
        const result = await runBranchMutation(worktree, async () => {
          const demo = demoBranches(worktree);
          const next = switchDemoBranch(demo.state, worktree, fullName);
          demoBranchStates.set(demo.id, next.state);
          return { ...next.result, switched: true };
        });
        return { branch: result.branch, warning: result.warning };
      }
      if (worktree.operation) throw new Error('请先完成或中止当前 Git 操作，再切换分支。');
      beginMutation({ preserveDiff: true });
      let switched = false;
      try {
        const result = await nativeGit.checkout(worktree.path, fullName, syncUpstream);
        const warning = result.warning ?? null;
        publishBranchSwitch(worktree, result.branch, fullName);
        switched = true;
        set({ error: warning });
        return { branch: result.branch, warning };
      } catch (error) {
        const message = errorMessage(error);
        set({ error: message });
        throw Object.assign(new Error(message), { cause: error });
      } finally {
        finishMutation();
        void get().loadBranches({ allowCached: switched });
      }
    },
    createBranch: async (name, startRef, checkout) => {
      const worktree = currentWorktree();
      return runBranchMutation(worktree, async () => {
        if (worktree.source === 'native') return nativeGit.createBranch(worktree.path, name, startRef, checkout);
        const demo = demoBranches(worktree);
        const next = createDemoBranch(demo.state, worktree, name, startRef, checkout);
        demoBranchStates.set(demo.id, next.state);
        return next.result;
      });
    },
    previewDeleteBranch: async fullName => {
      const worktree = currentWorktree();
      if (isActiveWorktreeBusy(get())) throw new Error('Git 操作正在进行，请稍候。');
      if (worktree.operation) throw new Error('请先完成或中止当前 Git 操作，再管理分支。');
      const version = statusVersion;
      const preview = worktree.source === 'native'
        ? await nativeGit.previewDeleteBranch(worktree.path, fullName)
        : previewDemoBranchDeletion(demoBranches(worktree).state, worktree, fullName);
      if (get().activeWorktreeId !== worktree.id || version !== statusVersion) throw new Error('工作区状态已变化，请重新选择分支。');
      deletePreviewWorktrees.set(preview, worktree.id);
      return preview;
    },
    deleteBranch: async (preview, force) => {
      const worktree = currentWorktree();
      if (deletePreviewWorktrees.get(preview) !== worktree.id) throw new Error('工作区状态已变化，请重新预览并确认删除。');
      return runBranchMutation(worktree, async () => {
        /** 每次执行都消费确认，失败后必须重新读取目标，不能重复使用强制删除授权。 */
        deletePreviewWorktrees.delete(preview);
        if (worktree.source === 'native') return nativeGit.deleteBranch(worktree.path, preview, force);
        const demo = demoBranches(worktree);
        const next = deleteDemoBranch(demo.state, worktree, preview, force);
        demoBranchStates.set(demo.id, next.state);
        return next.result;
      });
    },
    previewMerge: async sourceRef => {
      const worktree = nativeWorktree();
      if (isActiveWorktreeBusy(get())) throw new Error('Git 操作正在进行，请稍候。');
      if (worktree.operation) throw new Error('请先完成或中止当前 Git 操作，再合并分支。');
      const version = statusVersion;
      const preview = await nativeGit.mergePreview(worktree.path, sourceRef);
      if (get().activeWorktreeId !== worktree.id || version !== statusVersion) throw new Error('工作区状态已变化，请重新选择分支。');
      mergePreviewWorktrees.set(preview, worktree.id);
      return preview;
    },
    mergeBranch: async (preview, noFf) => {
      const worktree = nativeWorktree();
      if (worktree.operation) throw new Error('请先完成或中止当前 Git 操作，再合并分支。');
      if (mergePreviewWorktrees.get(preview) !== worktree.id) throw new Error('工作区状态已变化，请重新选择分支。');
      return runMergeMutation(worktree, () => nativeGit.merge(worktree.path, preview, noFf));
    },
    continueMerge: async () => {
      const worktree = nativeWorktree();
      const operation = unfinishedMerge(worktree);
      const message = getMergeMessage(worktree, get().mergeDrafts).trim();
      const blocked = commitBlockReason(worktree, message);
      if (blocked) throw new Error(blocked);
      return runMergeMutation(worktree, () => nativeGit.continueMerge(worktree.path, operation.head, operation.mergeHeads, message));
    },
    abortMerge: async () => {
      const worktree = nativeWorktree();
      const operation = unfinishedMerge(worktree);
      return runMergeMutation(worktree, () => nativeGit.abortMerge(worktree.path, operation.head, operation.mergeHeads));
    },
    setMergeMessage: message => {
      const worktree = currentWorktree();
      const operation = unfinishedMerge(worktree);
      set(state => ({ mergeDrafts: { ...state.mergeDrafts, [worktree.id]: { key: mergeKey(operation), message } } }));
    },
    previewRevert: async oid => {
      const worktree = revertWorktree();
      const version = statusVersion;
      const preview = await nativeGit.previewRevert(worktree.path, oid);
      if (version !== statusVersion || get().activeWorktreeId !== worktree.id || preview.oid !== oid) {
        throw new Error('工作区状态已变化，请刷新后重试。');
      }
      revertWorktree(preview);
      revertPreviewWorktrees.set(preview, worktree.id);
      return preview;
    },
    revertCommit: async (preview, parentIndex) => {
      const worktree = revertWorktree(preview);
      if (revertPreviewWorktrees.get(preview) !== worktree.id) {
        throw new Error('工作区状态已变化，请刷新后重试。');
      }
      if (!Number.isInteger(parentIndex) || parentIndex < 0 || parentIndex >= Math.max(1, preview.parents.length)) {
        throw new Error('所选父提交不存在，请重新选择。');
      }
      return runHistoryMutation(worktree, () => {
        revertPreviewWorktrees.delete(preview);
        return nativeGit.revertCommit(worktree.path, preview, parentIndex);
      });
    },
    continueRevert: () => resumeRevert('continue'),
    abortRevert: () => resumeRevert('abort'),
    previewUncommit: async (oid, expectedHead) => {
      const worktree = uncommitWorktree(oid, expectedHead);
      const version = statusVersion;
      const preview = await nativeGit.previewUncommit(worktree.path, oid, expectedHead);
      if (version !== statusVersion || get().activeWorktreeId !== worktree.id || preview.oid !== oid || preview.targetOid !== expectedHead) {
        throw new Error('工作区状态已变化，请刷新后重试。');
      }
      uncommitWorktree(oid, expectedHead, preview);
      uncommitPreviewWorktrees.set(preview, worktree.id);
      return preview;
    },
    uncommit: async preview => {
      const worktree = uncommitWorktree(preview.oid, preview.targetOid, preview);
      if (uncommitPreviewWorktrees.get(preview) !== worktree.id) throw new Error('工作区状态已变化，请刷新后重试。');
      return runHistoryMutation(worktree, () => {
        uncommitPreviewWorktrees.delete(preview);
        return nativeGit.uncommit(worktree.path, preview);
      });
    },
    selectFile: (fileId, area) => {
      if (get().busy) return;
      const worktree = currentWorktree();
      const selection = { fileId, area };
      set({ selection, view: 'changes' });
      void loadDiff(worktree, selection);
    },
    closeFile: () => { ++diffVersion; set({ selection: null, diff: emptyDiff }); },
    setView: view => {
      const state = get();
      if (state.view === view) return;
      set({ view });
      if (view !== 'history') return;
      const worktree = findWorktree(state.repositories, state.activeWorktreeId);
      const history = useHistory.getState();
      if (worktree && history.sessions[worktree.id]?.initialized) void history.refresh(worktree, { onlyIfChanged: true });
    },
    setDraft: draft => set(state => ({ drafts: { ...state.drafts, [state.activeWorktreeId]: draft } })),
    stage: fileId => changeStage(fileId, true),
    unstage: fileId => changeStage(fileId, false),
    previewDiscard: async fileIds => {
      const worktree = currentWorktree();
      if (isActiveWorktreeBusy(get())) throw new Error('Git 操作正在进行，请稍候。');
      if (worktree.operation) throw new Error('请先完成或中止当前 Git 操作，再撤销修改。');
      const files = getChanges(worktree, 'unstaged').filter(file => fileIds.includes(file.id) && !file.git?.conflicted);
      if (!files.length || files.length !== new Set(fileIds).size) throw new Error('该文件状态已变化，请刷新后重试。');
      const version = statusVersion;
      const paths = files.map(file => file.path);
      const preview = worktree.source === 'native' ? await nativeGit.previewDiscard(worktree.path, paths) : previewDemoDiscard(worktree, paths);
      if (get().activeWorktreeId !== worktree.id || version !== statusVersion) throw new Error('文件或暂存状态已变化，请重新预览并确认撤销。');
      discardPreviewWorktrees.set(preview, worktree.id);
      return preview;
    },
    discard: async (preview, includeUntracked) => {
      const worktree = currentWorktree();
      if (discardPreviewWorktrees.get(preview) !== worktree.id) throw new Error('文件或暂存状态已变化，请重新预览并确认撤销。');
      if (worktree.operation) throw new Error('请先完成或中止当前 Git 操作，再撤销修改。');
      const selected = preview.files.filter(file => includeUntracked || !file.untracked);
      if (!selected.length) throw new Error('请选择要操作的变更文件。');
      beginMutation();
      discardPreviewWorktrees.delete(preview);
      try {
        if (worktree.source === 'native') {
          const count = await nativeGit.discard(worktree.path, preview, includeUntracked);
          await refreshAfterMutation(worktree);
          return count;
        }
        if (previewDemoDiscard(worktree, preview.files.map(file => file.path)).snapshot !== preview.snapshot) throw new Error('文件或暂存状态已变化，请重新预览并确认撤销。');
        const paths = new Set(selected.map(file => file.path));
        replaceWorktree({ ...worktree, files: worktree.files.map(file => paths.has(file.path) ? { ...file, working: file.index } : file).filter(file => file.head !== null || file.index !== null || file.working !== null) });
        return selected.length;
      } catch (error) {
        const message = errorMessage(error);
        if (worktree.source === 'native') await refreshAfterMutation(worktree);
        set({ error: message });
        throw Object.assign(new Error(message), { cause: error });
      } finally { set({ busy: false }); }
    },
    stageChunk: (fileId, index) => {
      const worktree = currentWorktree();
      if (worktree.source === 'native') throw new Error('真实仓库目前支持整文件暂存。');
      if (get().busy) return;
      replaceWorktree(stageHunk(worktree, fileId, index));
    },
    commit: async () => {
      const worktree = currentWorktree();
      if (worktree.operation) throw new Error('请先完成或中止当前 Git 操作，合并请使用「完成合并」。');
      const draft = get().drafts[worktree.id] ?? emptyDraft;
      /** 仅在提交时去除首尾空白，再按首行标题与其余正文交给 Git。 */
      const [summary, ...lines] = draft.message.trim().split('\n');
      const description = lines.join('\n').trim();
      if (!summary) throw new Error('请输入提交标题。');
      if (getChanges(worktree, 'staged').length === 0) throw new Error('请先暂存需要提交的修改。');
      if (worktree.source === 'native') return runCommit(worktree, draft, summary, description);
      beginMutation();
      try {
        const committed = commitWorktree(worktree, summary, description);
        const demo = demoBranches(worktree);
        demoBranchStates.set(demo.id, recordDemoBranchCommit(demo.state, committed));
        replaceWorktree(committed);
        clearCommittedDraft(worktree.id, draft);
        return committed.commits[0].id;
      } finally { set({ busy: false }); }
    },
    reset: () => {
      if (get().busy || Object.keys(get().repositoryOperations).length) return;
      ++statusVersion;
      ++diffVersion;
      ++branchVersion;
      ++autoRefreshVersion;
      ++remoteCheckVersion;
      previousRemoteCheck = null;
      restorePromise = undefined;
      demoBranchStates.clear();
      restoredRepositoryIds.clear();
      set(freshState());
    },
  };
});

interface Preferences {
  fontSize: number;
  fileView: 'tree' | 'list';
  diffMode: 'split' | 'inline';
  historyDiffMode: 'split' | 'inline';
  aiCommitMode: AiCommitMode;
  sidebarSide: 'left' | 'right';
  sidebarCollapsed: boolean;
  /** 展开宽度以像素保存，收起为 44px 时保留原宽度。 */
  sidebarWidth: number;
  layout: Record<string, number>;
  layoutResetKey: number;
  setFontSize: (value: number) => void;
  setFileView: (value: 'tree' | 'list') => void;
  setDiffMode: (value: 'split' | 'inline') => void;
  setHistoryDiffMode: (value: 'split' | 'inline') => void;
  setAiCommitMode: (value: AiCommitMode) => void;
  /** 换侧仅保存位置，组件状态由稳定面板维护。 */
  setSidebarSide: (value: 'left' | 'right') => void;
  /** 收起状态单独保存，不覆盖展开宽度。 */
  setSidebarCollapsed: (value: boolean) => void;
  /** 仅保存用户拖动后的展开宽度，单位为像素。 */
  setSidebarWidth: (value: number) => void;
  setLayout: (value: Record<string, number>) => void;
  resetLayout: () => void;
}

/** 界面偏好与真实仓库会话分别保存，浏览器演示始终从初始示例开始。 */
export const usePreferences = create<Preferences>()(persist(set => ({
  fontSize: 15,
  fileView: 'tree',
  diffMode: 'split',
  historyDiffMode: 'inline',
  aiCommitMode: 'concise',
  sidebarSide: 'left',
  sidebarCollapsed: false,
  sidebarWidth: 300,
  layout: {},
  layoutResetKey: 0,
  setFontSize: fontSize => set({ fontSize }),
  setFileView: fileView => set({ fileView }),
  setDiffMode: diffMode => set({ diffMode }),
  setHistoryDiffMode: historyDiffMode => set({ historyDiffMode }),
  setAiCommitMode: aiCommitMode => set({ aiCommitMode }),
  setSidebarSide: sidebarSide => set({ sidebarSide }),
  setSidebarCollapsed: sidebarCollapsed => set({ sidebarCollapsed }),
  setSidebarWidth: sidebarWidth => set({ sidebarWidth }),
  setLayout: layout => set(state => Object.entries(layout).every(([key, value]) => state.layout[key] === value) ? state : { layout: { ...state.layout, ...layout } }),
  resetLayout: () => set(state => ({ layout: {}, layoutResetKey: state.layoutResetKey + 1, sidebarSide: 'left', sidebarCollapsed: false, sidebarWidth: 300, fontSize: 15, diffMode: 'split', historyDiffMode: 'inline' })),
}), { name: 'git-workbench.preferences' }));
