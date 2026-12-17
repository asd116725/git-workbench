import { translateMessage } from '../lib/i18n-system';
import { t, useI18n } from '../lib/i18n';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { isActiveWorktreeBusy, revertContinueBlockReason, useWorkbench } from '../lib/store';
import { getChanges } from '../lib/demo-git';
import { operationNames } from '../lib/merge-view';
import { notifyRevert } from '../lib/revert-view';
import type { Worktree } from '../lib/types';

/** 只接管有明确目标的单次撤销，批量操作仍由发起它的工具管理。 */
function RevertStatus({ worktree, oid }: { worktree: Worktree; oid: string }) {
  const { refreshing, continueRevert, abortRevert } = useWorkbench();
  const busy = useWorkbench(isActiveWorktreeBusy);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const blocked = revertContinueBlockReason(worktree);
  const hash = oid.slice(0, 7);
  const affected = confirmOpen ? [...getChanges(worktree, 'staged'), ...worktree.files.filter(file => file.git?.conflicted)] : [];

  async function resume(abort: boolean) {
    try {
      notifyRevert(await (abort ? abortRevert() : continueRevert()));
      setConfirmOpen(false);
    } catch (cause) {
      toast.error(translateMessage(cause instanceof Error ? cause.message : String(cause)));
    }
  }

  return <>
    <div className="merge-status-banner" role="status">
      <i className="codicon codicon-discard" aria-hidden="true" />
      <div className="merge-status-copy">
        <strong>{t('正在撤销提交 {hash}', { hash })}</strong>
        <span>{blocked ? translateMessage(blocked) : t('请核对暂存内容，然后继续撤销。')}</span>
      </div>
      <Button variant="outline" size="sm" disabled={busy || refreshing} onClick={() => setConfirmOpen(true)}>{t('中止撤销')}</Button>
      <Button size="sm" disabled={busy || refreshing || !!blocked} onClick={() => void resume(false)}>{t('继续撤销')}</Button>
    </div>
    <Dialog open={confirmOpen} onOpenChange={open => { if (!busy) setConfirmOpen(open); }}>
      <DialogContent className="abort-merge-dialog" showCloseButton={!busy}>
        <DialogHeader><DialogTitle>{t('中止撤销？')}</DialogTitle>
          <DialogDescription>{t('中止撤销 {hash} 会丢弃冲突处理结果和全部已暂存的更改，包括与本次撤销无关的内容。请先另行保存需要保留的修改。', { hash })}</DialogDescription>
        </DialogHeader>
        {affected.length > 0 && <ul className="revert-abort-files" aria-label={t('涉及的文件')}>
          {affected.map(file => <li key={file.id}>{file.path}</li>)}
        </ul>}
        <div className="merge-confirm-actions">
          <Button variant="outline" disabled={busy} onClick={() => setConfirmOpen(false)}>{t('继续处理')}</Button>
          <Button variant="destructive" disabled={busy || refreshing} onClick={() => void resume(true)}>{t('确认中止撤销')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

/** 以 Git 实际状态为准，重启后也能恢复处理。 */
export function MergeStatusBanner({ worktree }: { worktree: Worktree }) {
  useI18n();
  const { refreshing, abortMerge } = useWorkbench();
  const busy = useWorkbench(isActiveWorktreeBusy);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const operation = worktree.operation;
  if (!operation) return null;
  if (operation.kind === 'revert' && operation.revertHead && !worktree.detached) {
    return <RevertStatus key={`${worktree.branch}:${operation.revertHead}`} worktree={worktree} oid={operation.revertHead} />;
  }
  const merging = operation.kind === 'merge';
  const conflicts = worktree.files.filter(file => file.git?.conflicted).length;
  const source = operation.source ?? operation.mergeHeads.map(head => head.slice(0, 7)).join('、');

  async function abort() {
    setError(null);
    try {
      const result = await abortMerge();
      setConfirmOpen(false);
      if (result.warning) toast.warning(t("合并已中止"), { description: translateMessage(result.warning) });
      else toast.success(t("合并已中止"), { description: t("当前分支仍为 {value1}", { value1: worktree.branch }) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return <>
    <div className="merge-status-banner" role="status">
      <i className={`codicon codicon-${merging ? 'git-merge' : 'warning'}`} aria-hidden="true" />
      <div className="merge-status-copy"><strong>{merging ? t("正在合并 {value1} → {value2}", { value1: source, value2: worktree.branch }) : t("正在{value1}", { value1: t(operationNames[operation.kind]) })}</strong>
        <span>{!merging ? t("请在外部工具中完成或中止该操作，应用会自动更新状态。") : conflicts ? t("{value1} 个文件存在冲突。请在编辑器中解决后暂存，再完成合并。", { value1: conflicts }) : t("检查暂存内容和合并提交信息，点击“完成合并”结束本次操作。")}</span>
      </div>
      {merging && <Button variant="outline" size="sm" disabled={busy || refreshing} onClick={() => setConfirmOpen(true)}>{t("中止合并")}</Button>}
    </div>
    <Dialog open={confirmOpen} onOpenChange={open => { if (!busy) setConfirmOpen(open); }}>
      <DialogContent className="abort-merge-dialog" showCloseButton={!busy}>
        <DialogHeader><DialogTitle>{t("中止当前合并？")}</DialogTitle><DialogDescription>{t("将中止 {source} → {target}，撤销此次合并及冲突解决过程中的修改。需要保留的内容请先另行保存。", { source, target: worktree.branch })}</DialogDescription></DialogHeader>
        {error && <pre className="inline-error" role="alert">{translateMessage(error)}</pre>}
        <div className="merge-confirm-actions"><Button variant="outline" disabled={busy} onClick={() => setConfirmOpen(false)}>{t("继续处理")}</Button><Button variant="destructive" disabled={busy || refreshing} onClick={() => void abort()}>{busy ? t("正在中止…") : t("确认中止合并")}</Button></div>
      </DialogContent>
    </Dialog>
  </>;
}
