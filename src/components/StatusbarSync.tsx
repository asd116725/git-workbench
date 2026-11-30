import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { t, useI18n } from '../lib/i18n';
import { translateMessage } from '../lib/i18n-system';
import { mergeStartBlockReason } from '../lib/merge-view';
import { remoteBlockReason } from '../lib/remote-view';
import { repositoryOperationForWorktree, useWorkbench } from '../lib/store';
import type { GitMergePreview, Worktree } from '../lib/types';

/** 状态栏的两个计数共用一个入口，只有分叉才需要确认合并。 */
export function StatusbarSync({ worktree }: { worktree: Worktree }) {
  useI18n();
  const state = useWorkbench();
  /** 原工作树以外不弹确认框，返回时可继续确认同一份预览。 */
  const [confirmations, setConfirmations] = useState<Record<string, { worktree: Worktree; preview: GitMergePreview }>>({});
  const trigger = useRef<HTMLButtonElement>(null);
  const remote = worktree.remote;
  const confirmation = confirmations[worktree.id];
  const preview = confirmation?.worktree.branch === worktree.branch && confirmation.preview.sourceRef === remote?.upstreamRef
    ? confirmation.preview : null;
  if (worktree.source !== 'native' || worktree.detached || !remote?.upstream || !remote.upstreamRemote || !remote.upstreamBranch) return null;

  const { ahead, behind, upstream } = remote;
  const operation = repositoryOperationForWorktree(state, worktree.id);
  const busy = operation?.worktreeId === worktree.id && (operation.kind === 'sync' || operation.kind === 'push');
  const blocked = remoteBlockReason(worktree, 'pull');
  const locked = busy || state.busy || state.refreshing || Boolean(operation || worktree.checkoutRead);
  const mergeBlocked = preview && mergeStartBlockReason(worktree);
  const progress = t('同步中…');
  const description = behind != null && ahead != null && behind > 0 && ahead > 0 ? t('合并上游并推送')
    : behind ? t('拉取 {count} 个提交', { count: behind })
      : ahead ? t('推送 {count} 个提交', { count: ahead }) : t('同步更改');
  const counts = [behind == null ? t('待拉取数量未知') : t('{value1} 个待拉取提交', { value1: behind }),
    ahead == null ? t('待推送数量未知') : t('{value1} 个待推送提交', { value1: ahead })];

  function dismissConfirmation(id: string) {
    setConfirmations(previous => {
      if (!previous[id]) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }

  async function synchronize(confirmed?: GitMergePreview) {
    if (locked || blocked || (confirmed && mergeBlocked)) return;
    const origin = confirmed && confirmation ? confirmation.worktree : worktree;
    const repository = state.repositories.find(item => item.worktrees.some(tree => tree.id === origin.id));
    const context = `${repository?.name ?? origin.name} / ${origin.branch}`;
    dismissConfirmation(origin.id);
    try {
      const result = await state.synchronizeWorktree(origin, confirmed);
      if (result.outcome === 'confirm') {
        setConfirmations(previous => ({ ...previous, [origin.id]: { worktree: origin, preview: result.preview } }));
        if (useWorkbench.getState().activeWorktreeId !== origin.id) toast.info(t('同步等待确认合并'), { description: context });
        return;
      }
      const warning = result.warning ? translateMessage(result.warning) : undefined;
      const description = warning ? `${context}\n${warning}` : context;
      if (result.outcome === 'conflicts') toast.warning(t('合并存在冲突'), { description });
      else if (result.outcome !== 'complete') toast.warning(t('同步已暂停'), { description });
      else if (warning) toast.warning(t('同步完成，请检查警告'), { description });
      else toast.success(t('同步完成'), { description });
    } catch (error) {
      toast.error(t('同步失败'), { description: `${context}\n${translateMessage(error instanceof Error ? error.message : String(error))}` });
    }
  }

  return <>
    <Tooltip>
      <TooltipTrigger asChild><span className="status-sync-trigger"><Button ref={trigger} type="button" variant="ghost" size="sm" className="status-sync"
        aria-label={busy ? progress : t('同步更改，{incoming}，{outgoing}', { incoming: counts[0], outgoing: counts[1] })}
        aria-busy={busy} disabled={locked || Boolean(blocked)} onClick={() => void synchronize()}>
        <i className={`codicon codicon-${busy ? 'loading spin' : 'sync'}`} aria-hidden="true" />
        {busy ? progress : <span className="status-sync-counts" aria-hidden="true">
          {([['down', behind], ['up', ahead]] as const).map(([direction, count]) => <span key={direction} className="status-sync-count" data-pending={count != null && count > 0}>
            {count ?? '—'}<i className={`codicon codicon-arrow-${direction}`} />
          </span>)}
        </span>}
      </Button></span></TooltipTrigger>
      <TooltipContent side="top" sideOffset={7} className="status-sync-tooltip">
        <span>{blocked ? translateMessage(blocked) : busy ? progress : description}</span><small>{upstream}</small>
      </TooltipContent>
    </Tooltip>
    <Dialog open={preview !== null} onOpenChange={open => { if (!open) dismissConfirmation(worktree.id); }}>
      {preview && <DialogContent className="sync-confirm-dialog"
        onCloseAutoFocus={event => { if (!trigger.current?.disabled) { event.preventDefault(); trigger.current?.focus(); } }}>
        <DialogHeader><DialogTitle>{t('合并上游并推送')}</DialogTitle>
          <DialogDescription>{t('先合并远端的 {count} 个提交，合并成功后推送当前分支。', { count: preview.incomingCommits })}</DialogDescription>
        </DialogHeader>
        <div className="sync-confirm-target"><span>{preview.sourceName}</span><i className="codicon codicon-arrow-right" aria-hidden="true" /><span>{preview.targetBranch}</span></div>
        <p className="sync-confirm-note">{t('有冲突时暂停同步，进入冲突处理。')}</p>
        {(mergeBlocked || blocked) && <p className="inline-error" role="alert">{translateMessage(mergeBlocked || blocked || '')}</p>}
        <div className="sync-confirm-actions"><Button type="button" variant="outline" onClick={() => dismissConfirmation(worktree.id)}>{t('取消')}</Button>
          <Button type="button" disabled={locked || Boolean(mergeBlocked || blocked)} onClick={() => void synchronize(preview)}>{t('合并并推送')}</Button>
        </div>
      </DialogContent>}
    </Dialog>
  </>;
}
