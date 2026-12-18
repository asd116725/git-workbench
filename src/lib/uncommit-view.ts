import type { HistoryCommitSummary, HistorySession } from './history-types';

/** 右键配对中的任一行，都以同一个原提交为恢复目标。 */
export interface UncommitTarget {
  oid: string;
  expectedHead: string;
}

/** 只按实际快照和后端核验过的配对展示入口，不能根据搜索结果的首行或 Revert 标题猜测。 */
export function uncommitTarget(
  commit: HistoryCommitSummary,
  { snapshot, outgoing }: Pick<HistorySession, 'snapshot' | 'outgoing'>,
  outgoingOids: ReadonlySet<string>,
): UncommitTarget | null {
  if (!snapshot || commit.parents.length !== 1) return null;
  const original = outgoing?.recoveryOid;
  if (commit.oid !== snapshot && commit.oid !== original) return null;
  // 无可靠上游时仍保留最新提交的禁用入口，方便用户了解不可用的原因。
  if (outgoing?.upstream.startsWith('refs/remotes/') && !outgoingOids.has(snapshot)) return null;
  if (original && !outgoingOids.has(original)) return null;
  return { oid: original ?? snapshot, expectedHead: snapshot };
}
