import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { historyGit } from '../lib/history-git';
import { useHistory } from '../lib/history-store';
import type { HistoryCommitDetail } from '../lib/history-types';
import { useI18n } from '../lib/i18n';
import { translateMessage } from '../lib/i18n-system';
import { useWorkbench } from '../lib/store';
import type { GitUncommitPreview, Worktree } from '../lib/types';
import type { UncommitTarget } from '../lib/uncommit-view';
import { CommitChanges } from './RevertCommitDialog';

/** 配对时必须展示原提交的文件和增删方向，反向提交的文件列表不能代替它。 */
async function originalChanges(worktree: Worktree, preview: GitUncommitPreview) {
  const cached = useHistory.getState().sessions[worktree.id]?.detail;
  const detail = cached?.commit.oid === preview.oid && cached.parentIndex === 0
    ? cached : await historyGit.detail(worktree, preview.oid, 0);
  if (detail.commit.oid !== preview.oid || detail.parentOid !== preview.baseOid) {
    throw new Error('请刷新提交历史后再撤销。');
  }
  if (!detail.files.length) throw new Error('此提交没有文件变更');
  return detail;
}

/** 单条撤回和两条抵消记录的恢复都只操作本地历史，确认前明确暂存内容与草稿去向。 */
export function UncommitDialog({ worktree, target, blocked, onClose }: {
  worktree: Worktree; target: UncommitTarget; blocked: string | null; onClose: () => void;
}) {
  const { t } = useI18n();
  const { oid, expectedHead } = target;
  const paired = expectedHead !== oid;
  const previewUncommit = useWorkbench(state => state.previewUncommit);
  const uncommit = useWorkbench(state => state.uncommit);
  const hasDraft = useWorkbench(state => Boolean(state.drafts[worktree.id]?.message));
  const [data, setData] = useState<{ preview: GitUncommitPreview; detail: HistoryCommitDetail } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (data || error || blocked) return;
    let active = true;
    async function load() {
      const preview = await previewUncommit(oid, expectedHead);
      const detail = await originalChanges(worktree, preview);
      if (active) setData({ preview, detail });
    }
    void load().catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { active = false; };
  }, [worktree, oid, expectedHead, previewUncommit, data, error, blocked]);

  async function confirm() {
    if (!data || blocked || submitting || error) return;
    setSubmitting(true);
    try {
      const { warning } = await uncommit(data.preview);
      if (warning) toast.warning(t('已撤回提交，请检查本地更改'), { description: translateMessage(warning) });
      else toast.success(t(paired ? '已恢复原提交的更改到暂存区' : '已撤回提交，更改已回到暂存区'));
      onClose();
    } catch (reason) {
      setData(null);
      setSubmitting(false);
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const issue = error || (!submitting && blocked);
  const description = t(paired
    ? '将从当前分支 {branch} 移除原提交和抵消它的反向提交，把原提交的更改恢复到暂存区。'
    : '将从 {branch} 移除最新提交，更改保留在暂存区。').split('{branch}');
  return <Dialog open onOpenChange={open => { if (!open && !submitting) onClose(); }}>
    <DialogContent className="revert-dialog" overlayClassName="revert-overlay" showCloseButton={!submitting}
      onOpenAutoFocus={event => { event.preventDefault(); cancelRef.current?.focus(); }}>
      <DialogHeader>
        <DialogTitle><i className="codicon codicon-reply" aria-hidden="true" />{t(paired ? '恢复原提交的更改到暂存区？' : '撤回到暂存区？')}</DialogTitle>
        <DialogDescription>{description[0]}<span className="revert-target"><i className="codicon codicon-git-branch" aria-hidden="true" />{worktree.branch}</span>{description[1]}</DialogDescription>
      </DialogHeader>
      {data ? <>
        <div className="revert-summary">
          <strong>{data.detail.commit.subject || t('（无提交说明）')}</strong>
          <div><i className="codicon codicon-git-commit" aria-hidden="true" />
            {t('原提交')} <code title={oid}>{data.detail.commit.shortHash}</code>
            {paired && <>· {t('反向提交')} <code title={expectedHead}>{expectedHead.slice(0, 7)}</code></>}
          </div>
        </div>
        <CommitChanges files={data.detail.files} />
        <ul className="uncommit-notes">
          <li><i className="codicon codicon-check" aria-hidden="true" />{t(hasDraft ? '保留现有提交草稿，不会覆盖。' : '自动回填原提交信息。')}</li>
          <li><i className="codicon codicon-check" aria-hidden="true" />{t('不会创建新提交或修改远端分支。')}</li>
          <li><i className="codicon codicon-cloud" aria-hidden="true" />{t('确认时将联网核对上游 {upstream}。', { upstream: `${data.preview.upstreamRemote}/${data.preview.upstreamBranch}` })}</li>
        </ul>
      </> : !issue && <p role="status">{t('正在检查提交…')}</p>}
      {issue && <div className="revert-error"><pre className="inline-error" role="alert">{translateMessage(issue)}</pre>
        {error && !blocked && <Button size="sm" variant="outline" onClick={() => setError(null)}>{t('重新读取')}</Button>}
      </div>}
      <div className="merge-confirm-actions">
        <Button ref={cancelRef} variant="outline" disabled={submitting} onClick={onClose}>{t('取消')}</Button>
        <Button disabled={!data || !!issue || submitting} onClick={() => void confirm()}>
          <i className={`codicon codicon-${submitting ? 'loading spin' : 'reply'}`} aria-hidden="true" />
          {t(submitting ? '正在核对并恢复…' : paired ? '恢复到暂存区' : '撤回到暂存区')}
        </Button>
      </div>
    </DialogContent>
  </Dialog>;
}
