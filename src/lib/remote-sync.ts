import { nativeGit, type GitPushTarget } from './native-git';
import { remoteBlockReason } from './remote-view';
import type { GitMergePreview, Worktree } from './types';

/** 分叉只返回预览，写入结果单独区分可恢复的合并状态。 */
export type WorktreeSyncResult = { outcome: 'confirm'; preview: GitMergePreview }
  | { outcome: 'complete' | 'conflicts' | 'pending' | 'aborted'; warning: string | null };

/** 每个原生命令使用发起时的路径；读取回来的状态必须仍属于原分支和上游。 */
export async function executeWorktreeSync(path: string, target: GitPushTarget, read: () => Promise<Worktree>, confirmed?: GitMergePreview): Promise<WorktreeSyncResult> {
  async function readRemote() {
    const worktree = await read();
    if (worktree.branch !== target.branch || worktree.remote?.upstreamRemote !== target.remote || worktree.remote.upstreamBranch !== target.targetBranch) {
      throw new Error('工作区状态已变化，请刷新后重试。');
    }
    const blocked = remoteBlockReason(worktree, 'pull');
    if (blocked) throw new Error(blocked);
    return worktree.remote;
  }

  if (confirmed) {
    const remote = await readRemote();
    if (remote.upstreamRef !== confirmed.sourceRef) throw new Error('工作区状态已变化，请刷新后重试。');
    const merged = await nativeGit.merge(path, confirmed, false);
    if (merged.outcome === 'conflicts' || merged.outcome === 'pending' || merged.outcome === 'aborted') {
      return { outcome: merged.outcome, warning: merged.warning };
    }
    await readRemote();
    const pushed = await nativeGit.push(path, target.remote, target);
    return { outcome: 'complete', warning: [merged.warning, pushed.warning].filter(Boolean).join('\n') || null };
  }

  const fetched = await nativeGit.fetch(path, false, target.remote);
  if (fetched.warning) throw new Error(fetched.warning);
  const remote = await readRemote();
  if (remote.ahead == null || remote.behind == null) throw new Error('无法读取同步提交数量，请检查上游后重试。');
  if (remote.ahead > 0 && remote.behind > 0) {
    if (!remote.upstreamRef) throw new Error('无法读取同步提交数量，请检查上游后重试。');
    const preview = await nativeGit.mergePreview(path, remote.upstreamRef);
    if (preview.targetBranch !== target.branch || preview.sourceRef !== remote.upstreamRef || preview.fastForward || preview.upToDate) {
      throw new Error('工作区状态已变化，请刷新后重试。');
    }
    return { outcome: 'confirm', preview };
  }
  if (remote.behind > 0) return { outcome: 'complete', ...await nativeGit.pull(path, target) };
  if (remote.ahead > 0) return { outcome: 'complete', ...await nativeGit.push(path, target.remote, target) };
  return { outcome: 'complete', warning: null };
}
