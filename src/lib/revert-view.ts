import { toast } from 'sonner';
import { t } from './i18n';
import { translateMessage } from './i18n-system';
import type { GitRevertResult } from './types';

/** 分支名只从明确的合并说明中提取，实际操作始终按父提交 ID 和顺序。 */
export function revertParentLabel(subject: string, index: number): string {
  const match = /^Merge (?:branch|remote-tracking branch) '([^']+)' into (\S+)$/.exec(subject);
  if (match && index < 2) return index === 0 ? t('合并前的 {branch}', { branch: match[2] }) : match[1];
  return t(index === 0 ? '合并前的主线' : '合入的提交');
}

/** 以 Git 的实际结果反馈，刷新警告不能引导用户再撤销一次。 */
export function notifyRevert(result: GitRevertResult) {
  const message = {
    reverted: t('已撤销提交'),
    conflicts: t('撤销时发生冲突'),
    pending: t('撤销尚未完成'),
    empty: t('没有需要撤销的更改，未创建提交。'),
    aborted: t('已中止撤销'),
  }[result.outcome];
  const description = result.warning ? translateMessage(result.warning)
    : result.commitId ? t('新提交 {hash}', { hash: result.commitId.slice(0, 7) }) : undefined;
  if (result.warning || result.outcome === 'conflicts' || result.outcome === 'pending') toast.warning(message, { description });
  else if (result.outcome === 'empty') toast.info(message);
  else toast.success(message, { description });
}
