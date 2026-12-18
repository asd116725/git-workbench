import { invoke } from '@tauri-apps/api/core';
import type { ChangeArea, FileSnapshot, GitBlameSource, GitDiffContent, GitDiscardPreview, GitBranch, GitBranchSync, GitCheckoutResult, GitCreateBranchResult, GitDeleteBranchPreview, GitDeleteBranchResult, GitFileStatus, GitLineCommit, GitMergePreview, GitMergeResult, GitOperation, GitRemoteResult, GitRemoteStatus, GitRevertPreview, GitRevertResult, GitUncommitPreview, GitUncommitResult, Repository, Worktree } from './types';

/** 原生仓库 ID 以公共 Git 目录为后缀，可独立于各工作目录定位共享元数据。 */
export const nativeRepositoryIdPrefix = 'native-repository:';

/** 工作目录元数据不携带文件正文，未选中的目录保持懒加载。 */
export interface NativeWorktree {
  path: string;
  name: string;
  branch: string;
  detached: boolean;
  bare: boolean;
  isMain: boolean;
  locked: string | null;
  prunable: string | null;
  available: boolean;
  branchSync?: GitBranchSync | null;
}

/** 原生命令只返回当前工作目录的状态，同时列出共享仓库的全部 worktree。 */
export interface NativeRepository {
  commonDir: string;
  repositoryName: string;
  worktrees: NativeWorktree[];
  path: string;
  name: string;
  branch: string;
  hasHead: boolean;
  operation: GitOperation | null;
  remote: GitRemoteStatus;
  files: Array<GitFileStatus & { path: string }>;
}

/** 清理失效记录时，原生层必须再次确认磁盘路径不存在。 */
export type WorktreeRemovalMode = 'delete' | 'cleanMissing';

/** Git 已移除登记时，warning 保留可能的目录清理错误。 */
export interface WorktreeRemovalResult { warning: string | null }

/** 固定同步或推送的仓库与分支；仅首次推送允许建立上游。 */
export interface GitPushTarget {
  commonDir: string;
  branch: string;
  remote: string;
  targetBranch: string;
  setUpstream: boolean;
}

/** 菜单只显示最新列表允许的操作，最终以原生校验为准。 */
export function worktreeRemovalMode(worktree: Worktree): WorktreeRemovalMode | undefined {
  if (worktree.source !== 'native' || worktree.isMain !== false || worktree.bare || worktree.locked != null) return;
  if (worktree.available === true) return 'delete';
  if (worktree.prunable != null) return 'cleanMissing';
}

const languages: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
  mjs: 'javascript', cjs: 'javascript', json: 'json', css: 'css', scss: 'scss',
  html: 'html', vue: 'html', md: 'markdown', yaml: 'yaml', yml: 'yaml',
  rs: 'rust', py: 'python', java: 'java', sh: 'shell', toml: 'ini',
  c: 'c', h: 'c', cpp: 'cpp', go: 'go', sql: 'sql', xml: 'xml', svg: 'xml',
};

/** 文件语言由扩展名推导，本地与历史 Diff 使用同一组映射。 */
export function fileLanguage(path: string): string {
  return languages[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'plaintext';
}

/** 原生文件标识保留完整相对路径，避免同名文件及特殊字符发生碰撞。 */
export function toWorktree(repository: NativeRepository): Worktree {
  const metadata = repository.worktrees.find(worktree => worktree.path === repository.path);
  return {
    ...metadata,
    branchSync: metadata?.branch === repository.branch ? metadata.branchSync ?? null : null,
    id: `native:${repository.path}`,
    name: metadata?.name ?? repository.name,
    branch: repository.branch,
    path: repository.path,
    source: 'native',
    hasHead: repository.hasHead,
    operation: repository.operation,
    remote: repository.remote,
    commits: [],
    files: repository.files.map(({ path, ...git }): FileSnapshot => ({
      id: path,
      path,
      language: fileLanguage(path),
      head: null,
      index: null,
      working: null,
      git,
    })),
  };
}

/** 以公共 Git 目录归组，兄弟工作树只有仍在同一分支或分离提交时才能复用已读快照。 */
export function toRepository(result: NativeRepository, previous?: Repository): Repository {
  const current = toWorktree(result);
  return {
    id: `${nativeRepositoryIdPrefix}${result.commonDir}`,
    name: result.repositoryName,
    worktrees: result.worktrees.map(metadata => {
      if (metadata.path === result.path) return current;
      const cached = previous?.worktrees.find(worktree => worktree.path === metadata.path);
      const changed = cached && (cached.branch !== metadata.branch || cached.detached !== metadata.detached);
      return {
        files: [],
        commits: [],
        ...(changed ? { checkoutRead: { branch: metadata.branch, error: null } } : cached),
        ...metadata,
        branchSync: metadata.branchSync ?? null,
        id: `native:${metadata.path}`,
        source: 'native',
      };
    }),
  };
}

/** 只暴露指定 Git 命令，不提供前端拼接 shell 命令的入口。 */
export const nativeGit = {
  /** 当前工作区只保留一个原生监听，null 释放监听资源。 */
  watch: (repoPath: string | null) => invoke<void>('git_watch', { repoPath }),
  open: (path: string) => invoke<NativeRepository>('git_open', { path }),
  status: (repoPath: string) => invoke<NativeRepository>('git_status', { repoPath }),
  removeWorktree: (commonDir: string, worktreePath: string, mode: WorktreeRemovalMode) =>
    invoke<WorktreeRemovalResult>('git_remove_worktree', { commonDir, worktreePath, mode }),
  /** 后台获取使用较短时限；状态栏同步可以只获取当前上游所在远程。 */
  fetch: (repoPath: string, background = false, remote?: string) =>
    invoke<GitRemoteResult>('git_fetch', { repoPath, ...(background && { background }), ...(remote !== undefined && { remote }) }),
  pull: (repoPath: string, expected?: GitPushTarget) => invoke<GitRemoteResult>('git_pull', { repoPath, ...(expected && { expected }) }),
  push: (repoPath: string, remote: string | undefined, expected: GitPushTarget) =>
    invoke<GitRemoteResult>('git_push', { repoPath, remote: remote ?? null, expected }),
  branches: (repoPath: string) => invoke<GitBranch[]>('git_branches', { repoPath }),
  /** 默认仅切换本地分支，显式更新才允许获取上游并快进。 */
  checkout: (repoPath: string, fullName: string, syncUpstream = false) =>
    invoke<GitCheckoutResult>('git_checkout', syncUpstream ? { repoPath, fullName, syncUpstream } : { repoPath, fullName }),
  createBranch: (repoPath: string, name: string, startRef: string, checkout: boolean) => invoke<GitCreateBranchResult>('git_create_branch', { repoPath, name, startRef, checkout }),
  previewDeleteBranch: (repoPath: string, fullName: string) => invoke<GitDeleteBranchPreview>('git_delete_branch_preview', { repoPath, fullName }),
  deleteBranch: (repoPath: string, preview: GitDeleteBranchPreview, force: boolean) => invoke<GitDeleteBranchResult>('git_delete_branch', { repoPath, preview, force }),
  mergePreview: (repoPath: string, sourceRef: string) => invoke<GitMergePreview>('git_merge_preview', { repoPath, sourceRef }),
  merge: (repoPath: string, preview: GitMergePreview, noFf: boolean) => invoke<GitMergeResult>('git_merge', { repoPath, preview, noFf }),
  continueMerge: (repoPath: string, expectedHead: string, expectedMergeHeads: string[], message: string) => invoke<GitMergeResult>('git_merge_continue', { repoPath, expectedHead, expectedMergeHeads, message }),
  abortMerge: (repoPath: string, expectedHead: string, expectedMergeHeads: string[]) => invoke<GitMergeResult>('git_merge_abort', { repoPath, expectedHead, expectedMergeHeads }),
  previewRevert: (repoPath: string, oid: string) => invoke<GitRevertPreview>('git_revert_preview', { repoPath, oid }),
  /** 与历史比较的父提交下标一致，从零开始，原生层转换为 Git 的主线编号。 */
  revertCommit: (repoPath: string, preview: GitRevertPreview, parentIndex: number) =>
    invoke<GitRevertResult>('git_revert', { repoPath, preview, parentIndex }),
  continueRevert: (repoPath: string, expectedHead: string, expectedRevertHead: string, expectedRef: string) =>
    invoke<GitRevertResult>('git_revert_continue', { repoPath, expectedHead, expectedRevertHead, expectedRef }),
  abortRevert: (repoPath: string, expectedHead: string, expectedRevertHead: string, expectedRef: string) =>
    invoke<GitRevertResult>('git_revert_abort', { repoPath, expectedHead, expectedRevertHead, expectedRef }),
  /** oid 指向要恢复到暂存区的原提交，expectedHead 固定历史快照，允许两者组成抵消对。 */
  previewUncommit: (repoPath: string, oid: string, expectedHead: string) =>
    invoke<GitUncommitPreview>('git_uncommit_preview', { repoPath, oid, expectedHead }),
  /** 原生层在线核对上游并重新验证本地分支，成功时返回原提交说明。 */
  uncommit: (repoPath: string, preview: GitUncommitPreview) =>
    invoke<GitUncommitResult>('git_uncommit', { repoPath, preview }),
  diff: (repoPath: string, path: string, area: ChangeArea) => invoke<GitDiffContent>('git_diff', { repoPath, path, area }),
  /** null 表示该行仍在本地，Git 查询失败通过异常返回。 */
  blameLine: (repoPath: string, source: GitBlameSource, lineNumber: number, contents: string | null) =>
    invoke<GitLineCommit | null>('git_blame_line', { repoPath, source, lineNumber, contents }),
  stage: (repoPath: string, paths: string[]) => invoke<void>('git_stage', { repoPath, paths }),
  unstage: (repoPath: string, paths: string[]) => invoke<void>('git_unstage', { repoPath, paths }),
  previewDiscard: (repoPath: string, paths: string[]) => invoke<GitDiscardPreview>('git_discard_preview', { repoPath, paths }),
  discard: (repoPath: string, preview: GitDiscardPreview, includeUntracked: boolean) => invoke<number>('git_discard', { repoPath, preview, includeUntracked }),
  commit: (repoPath: string, summary: string, description: string) => invoke<{ commitId: string }>('git_commit', { repoPath, summary, description }),
};
