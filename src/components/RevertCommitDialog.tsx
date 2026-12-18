import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { historyDateGroup, historyTime } from '../lib/history-display';
import { historyGit } from '../lib/history-git';
import { useHistory } from '../lib/history-store';
import type { HistoryChangedFile, HistoryCommitSummary } from '../lib/history-types';
import { t, useI18n } from '../lib/i18n';
import { translateMessage } from '../lib/i18n-system';
import { notifyRevert, revertParentLabel } from '../lib/revert-view';
import { useWorkbench } from '../lib/store';
import type { GitRevertPreview, Worktree } from '../lib/types';
import { FileIcon } from './FileIcon';
import './revert-commit.css';

/** 撤回和反向提交使用同一份原始文件清单，合并时额外注明比较的父提交。 */
export function CommitChanges({ files, parentIndex }: { files: HistoryChangedFile[]; parentIndex?: number }) {
  return <details className="revert-files" open>
    <summary><i className="codicon codicon-chevron-down" aria-hidden="true" />
      {parentIndex !== undefined ? t('相对父提交 {number} 的更改', { number: parentIndex + 1 }) : t('原提交的更改')}
      <span>{t('（{count} 个文件）', { count: files.length })}</span>
    </summary>
    {files.length > 0 && <ul>{files.map(file => {
      const split = file.path.lastIndexOf('/');
      const name = file.path.slice(split + 1);
      const directory = split < 0 ? t('根目录') : file.path.slice(0, split);
      return <li key={file.path} title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}>
        <FileIcon path={file.path} /><span className="file-name">{name}</span>
        <span className="revert-path">{file.oldPath ? `${file.oldPath} → ${directory}` : directory}</span>
        <span className={`file-status status-${file.status}`}>{file.status}</span>
      </li>;
    })}</ul>}
  </details>;
}

/** 将确认绑定到打开菜单的提交。弹窗的父提交选择独立于历史差异的比较对象。 */
export function RevertCommitDialog({ worktree, commit, blocked, onClose }: {
  worktree: Worktree; commit: HistoryCommitSummary; blocked: string | null; onClose: () => void;
}) {
  const { language } = useI18n();
  const previewRevert = useWorkbench(state => state.previewRevert);
  const revertCommit = useWorkbench(state => state.revertCommit);
  const [preview, setPreview] = useState<GitRevertPreview | null>(null);
  const [parentIndex, setParentIndex] = useState(0);
  const [files, setFiles] = useState<HistoryChangedFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const merging = commit.parents.length > 1;
  const { id } = worktree;

  useEffect(() => {
    let active = true;
    void previewRevert(commit.oid).then(value => {
      if (active) setPreview(value);
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [commit.oid, previewRevert, revision]);

  useEffect(() => {
    if (!preview) return;
    let active = true;
    const cached = useHistory.getState().sessions[id]?.detail;
    const read = cached?.commit.oid === commit.oid && cached.parentIndex === parentIndex
      ? Promise.resolve(cached) : historyGit.detail(worktree, commit.oid, parentIndex);
    void read.then(detail => {
      if (!active) return;
      if (detail.parentOid !== (preview.parents[parentIndex] ?? null)) throw new Error('分支或提交已变化，请重新确认撤销。');
      setFiles(detail.files);
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [id, worktree, commit.oid, parentIndex, preview]);

  function reload() {
    setPreview(null);
    setError(null);
    setFiles(null);
    setRevision(value => value + 1);
  }

  async function confirm() {
    if (!preview || !files?.length || blocked || submitting || error) return;
    setSubmitting(true);
    try {
      notifyRevert(await revertCommit(preview, parentIndex));
      onClose();
    } catch (cause) {
      setPreview(null);
      setSubmitting(false);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  const issue = error || (!submitting && blocked);
  const description = t('将在当前分支 {branch} 上创建一条反向提交，保留原提交记录。').split('{branch}');
  return <Dialog open onOpenChange={open => { if (!open && !submitting) onClose(); }}>
    <DialogContent className="revert-dialog" overlayClassName="revert-overlay" showCloseButton={!submitting}
      onOpenAutoFocus={event => { event.preventDefault(); cancelRef.current?.focus(); }}>
      <DialogHeader>
        <DialogTitle><i className="codicon codicon-discard" aria-hidden="true" />{t(merging ? '撤销这次合并？' : '创建反向提交？')}</DialogTitle>
        <DialogDescription>{description[0]}<span className="revert-target"><i className="codicon codicon-git-branch" aria-hidden="true" />{worktree.branch}</span>{description[1]}</DialogDescription>
      </DialogHeader>
      <div className="revert-summary">
        <strong>{commit.subject || t('（无提交说明）')}</strong>
        <div><i className={`codicon codicon-${merging ? 'git-merge' : 'git-commit'}`} aria-hidden="true" />
          <code title={commit.oid}>{commit.shortHash}</code> · <span>{commit.authorName}</span>
          <time lang={language}>{historyDateGroup(commit.committedAt)} {historyTime(commit.committedAt)}</time>
        </div>
      </div>
      {merging && <fieldset className="revert-parents" disabled={submitting || !preview}>
        <legend>{t('选择要保留的父提交')}</legend>
        <div>{commit.parents.map((oid, index) => {
          const label = revertParentLabel(commit.subject, index);
          return <label key={oid} className={parentIndex === index ? 'selected' : ''} title={`${label}\n${oid}`}>
            <input type="radio" name="revert-parent" checked={parentIndex === index} onChange={() => {
              setFiles(null); setError(null); setParentIndex(index);
            }} />
            <span><strong>{t('父提交')} {index + 1}{!index && <small> · {t('默认')}</small>}</strong>
              <span>{label}</span><code>{oid.slice(0, 7)}</code>
            </span>
          </label>;
        })}</div>
      </fieldset>}
      {files ? <CommitChanges files={files} parentIndex={merging ? parentIndex : undefined} />
        : !issue && <p role="status">{t('正在检查撤销内容…')}</p>}
      {merging && <p className="revert-warning"><i className="codicon codicon-warning" aria-hidden="true" />{t('以后再次合并同一分支时，Git 不会自动恢复这次撤销的改动。')}</p>}
      {issue && <div className="revert-error"><pre className="inline-error" role="alert">{translateMessage(issue)}</pre>
        {error && !blocked && <Button size="sm" variant="outline" onClick={reload}>{t('重新读取')}</Button>}
      </div>}
      <div className="merge-confirm-actions">
        <Button ref={cancelRef} variant="outline" disabled={submitting} onClick={onClose}>{t('取消')}</Button>
        <Button disabled={!preview || !files?.length || !!issue || submitting} onClick={() => void confirm()}>
          <i className={`codicon codicon-${submitting ? 'loading spin' : 'discard'}`} aria-hidden="true" />
          {t(submitting ? '正在撤销提交…' : merging ? '确认撤销' : '创建反向提交')}
        </Button>
      </div>
    </DialogContent>
  </Dialog>;
}
