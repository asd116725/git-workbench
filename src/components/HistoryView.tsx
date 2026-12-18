import { translateMessage } from '../lib/i18n-system';
import { getLanguage, t, useI18n } from '../lib/i18n';
import { Fragment, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ContextMenu } from 'radix-ui';
import { Group, Panel, Separator as ResizeHandle } from 'react-resizable-panels';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { ChangeFileTree } from './ChangeFileTree';
import { FileIcon } from './FileIcon';
import { CodeDiff } from './CodeDiff';
import { RevertCommitDialog } from './RevertCommitDialog';
import { UncommitDialog } from './UncommitDialog';
import { buildChangeTree } from '../lib/change-tree';
import { historyDateGroup, historyTime } from '../lib/history-display';
import { historyFileSnapshot } from '../lib/history-git';
import { useHistory } from '../lib/history-store';
import { nativeGit } from '../lib/native-git';
import { findWorktree, isActiveWorktreeBusy, revertStartBlockReason, uncommitUpstreamBlockReason, usePreferences, useWorkbench } from '../lib/store';
import { uncommitTarget, type UncommitTarget } from '../lib/uncommit-view';
import type { HistoryCommitSummary } from '../lib/history-types';
import type { FileSnapshot, GitBranch, Worktree } from '../lib/types';
import './history-view.css';

function Icon({ name }: { name: string }) {
  return <i className={`codicon codicon-${name}`} aria-hidden="true" />;
}

async function copyHash(oid: string) {
  try {
    await navigator.clipboard.writeText(oid);
    toast.success(t('已复制完整 Hash'));
  } catch {
    toast.error(t('复制失败，请在提交详情中选择 Hash 复制。'));
  }
}

function CopyHash({ oid }: { oid: string }) {
  useI18n();
  return <Button variant="ghost" size="icon-xs" className="history-copy" aria-label={t("复制完整 Hash {value1}", { value1: oid })} title={t("复制完整 Hash")} onClick={() => void copyHash(oid)}><Icon name="copy" /></Button>;
}

/** 历史范围只用于读取引用，不复用分支检出命令。 */
function HistoryReference({ worktree, reference, onChange }: { worktree: Worktree; reference: string | null; onChange: (value: string | null) => void }) {
  useI18n();
  const [branches, setBranches] = useState<GitBranch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const repositories = useWorkbench(state => state.repositories);
  useEffect(() => {
    if (worktree.source !== 'native') return;
    let current = true;
    void nativeGit.branches(worktree.path).then(items => { if (current) { setBranches(items); setError(null); } }).catch(reason => { if (current) setError(String(reason)); });
    return () => { current = false; };
  }, [worktree.path, worktree.source, revision]);
  const items = worktree.source === 'native' ? branches.map(branch => ({ value: branch.fullName, label: `${branch.kind === 'remote' ? t("远程 · ") : ''}${branch.name}` })) : repositories.find(repo => repo.worktrees.some(item => item.id === worktree.id))?.worktrees.map(item => ({ value: `refs/heads/${item.branch}`, label: item.branch })) ?? [];
  return <div className="history-reference">
    <Icon name="git-branch" />
    <select onPointerDown={() => setRevision(value => value + 1)} onFocus={() => setRevision(value => value + 1)} aria-label={t("历史分支筛选")} title={t("只筛选提交历史，不切换工作区分支")} value={reference ?? ''} onChange={event => onChange(event.target.value || null)}>
      <option value="">{worktree.detached ? t("当前 HEAD") : t("当前分支")}</option>
      {reference && !items.some(item => item.value === reference) && <option value={reference}>{reference.replace(/^refs\/(heads|remotes)\//, '')}</option>}
      {items.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
    {error && <Button variant="ghost" size="icon-xs" title={translateMessage(error)} aria-label={t("重新读取历史分支")} onClick={() => setRevision(value => value + 1)}><Icon name="warning" /></Button>}
  </div>;
}

type HistoryAction = { branch: string } & (
  | { kind: 'revert'; commit: HistoryCommitSummary }
  | { kind: 'uncommit'; target: UncommitTarget }
);

/** 浏览会话独立于本地更改，撤销前固定右键所在行和当时的分支。 */
export function HistoryView({ worktree }: { worktree: Worktree }) {
  const { language } = useI18n();
  const state = useHistory.getState();
  const session = useHistory(state => state.sessions[worktree.id]);
  const locked = useWorkbench(state => isActiveWorktreeBusy(state) || state.refreshing);
  const [action, setAction] = useState<HistoryAction | null>(null);
  const blocked = locked || session?.loading ? 'Git 操作正在进行，请稍候。'
    : session?.error || session?.updated ? '请刷新提交历史后再撤销。'
    : revertStartBlockReason(worktree, session?.reference ?? null);
  const uncommitBlocked = blocked || uncommitUpstreamBlockReason(worktree, session?.outgoing?.upstream);
  const { ensure, checkForUpdates, setQuery } = state;
  const { fontSize, historyDiffMode, setHistoryDiffMode, layout, setLayout } = usePreferences();
  const search = session?.searchInput ?? '';
  const setSearch = (value: string) => state.setSearchInput(worktree, value);

  useEffect(() => { void ensure(worktree); }, [ensure, worktree]);
  useEffect(() => {
    const current = findWorktree(useWorkbench.getState().repositories, worktree.id);
    if (current) void checkForUpdates(current);
  }, [checkForUpdates, worktree]);
  useEffect(() => {
    const timer = setTimeout(() => { void setQuery(worktree, search); }, 300);
    return () => clearTimeout(timer);
  }, [search, setQuery, worktree]);

  const detail = session?.detail;
  const outgoingOids = useMemo(() => new Set(session?.outgoing?.oids), [session?.outgoing]);
  const outgoingDescription = session?.outgoing ? t('此提交尚未包含在上游 {upstream} 中；状态基于本地最近获取的引用。', { upstream: session.outgoing.upstream }) : '';
  const files = useMemo(() => (detail?.files ?? []).map(file => historyFileSnapshot(file)), [detail]);
  const nodes = useMemo(() => buildChangeTree(files, language), [files, language]);
  const selectedFile = detail?.files.find(file => file.path === session?.selectedPath);
  const selectionReady = detail?.commit.oid === session?.selectedOid && detail?.parentIndex === session?.parentIndex;
  const description = detail && (detail.message.startsWith(detail.commit.subject) ? detail.message.slice(detail.commit.subject.length).trim() : detail.message.trim());

  function renderFile(file: FileSnapshot, depth: number) {
    const selected = file.path === session?.selectedPath;
    return <div key={file.id} className={`file-row tree-file-row ${selected ? 'selected' : ''}`} style={{ '--file-depth': depth } as CSSProperties}>
      <button className="file-select" disabled={!selectionReady} aria-label={t("历史文件：{value1}", { value1: file.path })} aria-pressed={selected} title={file.git?.originalPath ? `${file.git.originalPath} → ${file.path}` : file.path} onClick={() => void state.selectFile(worktree, file.path)}>
        <FileIcon path={file.path} language={file.language} /><span className="file-copy"><span className="file-name">{file.path.split('/').pop()}</span></span><span className={`file-status status-${file.git?.statusIndex}`}>{file.git?.statusIndex}</span>
      </button>
    </div>;
  }

  return <section className="history-view" aria-label={t("提交历史")}>
    {session?.updated && <div className="history-update" role="status"><Icon name="info" /><span>{t("历史已更新，刷新查看")}</span><Button variant="ghost" size="sm" disabled={session.loading} onClick={() => void state.refresh(worktree)}>{t("刷新历史")}</Button></div>}
    {session?.checkError && <div className="history-update history-error" role="status"><span>{translateMessage(session.checkError)}</span><Button variant="ghost" size="sm" onClick={() => void state.checkForUpdates(worktree)}>{t("重试检查")}</Button></div>}
    <Group orientation="horizontal" className="history-columns" defaultLayout={layout.historyCommits ? { historyCommits: layout.historyCommits, historyFiles: layout.historyFiles, historyDiff: layout.historyDiff } : undefined} onLayoutChanged={setLayout}>
      <Panel id="historyCommits" defaultSize="30%" minSize="230px">
        <section className="history-commits" aria-label={t("提交列表")}>
          <div className="history-filters">
            <HistoryReference worktree={worktree} reference={session?.reference ?? null} onChange={reference => void state.setReference(worktree, reference)} />
            <div className="history-search"><Icon name="search" /><Input aria-label={t("搜索提交历史")} placeholder={t("搜索说明、作者或 Hash")} value={search} onChange={event => setSearch(event.target.value)} autoComplete="off" spellCheck={false} />{search && <Button variant="ghost" size="icon-xs" aria-label={t("清除历史搜索")} onClick={() => setSearch('')}><Icon name="close" /></Button>}</div>
          </div>
          {session?.error && <div className="history-inline-error" role="alert"><p>{translateMessage(session.error)}</p><Button variant="outline" size="sm" disabled={session.loading} onClick={() => void state.refresh(worktree)}>{t("重试历史")}</Button></div>}
          <div className="history-list" aria-label={t("提交记录")} aria-busy={session?.loading}>
            {session?.loading && <div className="history-progress" role="status"><Icon name="loading spin" />{t("正在读取提交…")}</div>}
            {session?.commits.map((commit, index, commits) => {
              const outgoing = outgoingOids.has(commit.oid);
              const target = uncommitTarget(commit, session, outgoingOids);
              const group = historyDateGroup(commit.committedAt);
              const showGroup = index === 0 || historyDateGroup(commits[index - 1].committedAt) !== group;
              return <Fragment key={commit.oid}>
                {showGroup && <div className="history-date">{group}</div>}
                <ContextMenu.Root onOpenChange={open => { if (open) void state.selectCommit(worktree, commit.oid); }}>
                  <ContextMenu.Trigger asChild>
                    <div className={`history-row ${session.selectedOid === commit.oid ? 'selected' : ''} ${outgoing ? 'outgoing' : ''}`}>
                      <button className="history-select" aria-haspopup="menu" aria-label={`${t("查看提交：{value1}", { value1: commit.subject })}${outgoing ? ` · ${t('待推送')}` : ''}`} aria-pressed={session.selectedOid === commit.oid} title={`${commit.subject}\n${commit.authorName} <${commit.authorEmail}>\n${commit.oid}${outgoing ? `\n${outgoingDescription}` : ''}`} onClick={() => void state.selectCommit(worktree, commit.oid)}>
                        <Icon name={commit.parents.length > 1 ? 'git-merge' : 'git-commit'} />
                        <span className="history-row-copy"><span className="history-row-title"><strong>{commit.subject || t("（无提交说明）")}</strong>{outgoing && <Badge variant="outline" className="history-outgoing" title={outgoingDescription}><Icon name="arrow-up" />{t('待推送')}</Badge>}</span><span><span className="history-author">{commit.authorName}</span><time dateTime={new Date(commit.committedAt * 1000).toISOString()}>{historyTime(commit.committedAt)}</time><code>{commit.shortHash}</code></span></span>
                      </button><CopyHash oid={commit.oid} />
                    </div>
                  </ContextMenu.Trigger>
                  <ContextMenu.Portal>
                    <ContextMenu.Content className="history-commit-menu" collisionPadding={8}>
                      <ContextMenu.Label>{t('提交 {hash}', { hash: commit.shortHash })}</ContextMenu.Label>
                      {target && <>
                        <ContextMenu.Item disabled={Boolean(uncommitBlocked)} onSelect={() => setAction({ kind: 'uncommit', target, branch: worktree.branch })}>
                          <Icon name="reply" />
                          {t(target.expectedHead === target.oid ? '撤回到暂存区…' : '恢复原提交的更改到暂存区…')}
                          {!uncommitBlocked && <span className="history-recommendation">{t('推荐')}</span>}
                        </ContextMenu.Item>
                        {!blocked && uncommitBlocked && <p>{translateMessage(uncommitBlocked)}</p>}
                      </>}
                      <ContextMenu.Item disabled={Boolean(blocked)} onSelect={() => setAction({ kind: 'revert', commit, branch: worktree.branch })}>
                        <Icon name="discard" />{t(commit.parents.length > 1 ? '撤销合并…' : '创建反向提交…')}
                      </ContextMenu.Item>
                      {blocked && <p>{translateMessage(blocked)}</p>}
                      <ContextMenu.Separator />
                      <ContextMenu.Item onSelect={() => void copyHash(commit.oid)}>
                        <Icon name="copy" />{t('复制完整 Hash')}
                      </ContextMenu.Item>
                    </ContextMenu.Content>
                  </ContextMenu.Portal>
                </ContextMenu.Root>
              </Fragment>;
            })}
            {!session?.loading && session?.initialized && !session.commits.length && <div className="history-placeholder"><Icon name="history" /><p>{session.query ? t("没有匹配的提交") : t("此分支还没有提交记录")}</p>{session.query && <span>{t("尝试其他说明、作者或完整 Hash。")}</span>}</div>}
            {session?.nextCursor && <Button variant="ghost" className="history-load-more" disabled={session.loading || session.loadingMore} onClick={() => void state.loadMore(worktree)}><Icon name={session.loadingMore ? 'loading spin' : 'arrow-down'} />{session.loadingMore ? t("正在加载…") : t("加载更多提交")}</Button>}
          </div>
          <div className="history-list-footer"><Icon name="history" /><span>{t("{count} 条", { count: session?.commits.length ?? 0 })}{session?.nextCursor ? t(" · 可加载更多") : ''}</span><span className="history-readonly"><Icon name="lock" />{t("差异只读")}</span></div>
        </section>
      </Panel>
      <ResizeHandle className="resize-handle" aria-label={t("调整提交列表宽度")} />
      <Panel id="historyFiles" defaultSize="23%" minSize="180px">
        <section className="history-files" aria-label={t("历史变更文件")}>
          <div className="history-files-heading"><div><strong>{t("变更文件")}</strong><Badge className="count-badge">{files.length}</Badge></div>{detail && <span><code>{detail.commit.shortHash}</code><CopyHash oid={detail.commit.oid} /></span>}</div>
          {session?.detailLoading && <div className="history-progress" role="status"><Icon name="loading spin" />{t("正在读取变更…")}</div>}
          {session?.detailError && <div className="history-inline-error" role="alert"><p>{translateMessage(session.detailError)}</p><Button variant="outline" size="sm" onClick={() => { if (session.selectedOid) void state.selectCommit(worktree, session.selectedOid); }}>{t("重试提交")}</Button></div>}
          <div className="file-groups history-tree"><ChangeFileTree nodes={nodes} selectedFileId={session?.selectedPath ?? null} renderFile={renderFile} />
            {!session?.detailLoading && !files.length && <p className="history-files-empty">{detail ? t("此提交相对此父提交没有文件变更") : t("选择提交，查看变更文件")}</p>}
          </div>
        </section>
      </Panel>
      <ResizeHandle className="resize-handle" aria-label={t("调整历史文件列表宽度")} />
      <Panel id="historyDiff" defaultSize="47%" minSize="330px">
        <section className="history-reader" aria-label={t("历史差异")}>
          {detail && <header className="history-commit-detail"><h1>{detail.commit.subject || t("（无提交说明）")}</h1><div className="history-commit-meta"><span title={detail.commit.authorEmail}>{detail.commit.authorName}</span><time>{new Date(detail.commit.committedAt * 1000).toLocaleString(getLanguage(), { hour12: false })}</time><code title={detail.commit.oid}>{detail.commit.shortHash}</code><CopyHash oid={detail.commit.oid} /></div>{description && <p className="history-description">{description}</p>}
            {detail.commit.parents.length > 1 && <label className="history-parent">{t("比较对象")}<select aria-label={t("比较父提交")} value={session?.parentIndex ?? 0} onChange={event => void state.selectParent(worktree, Number(event.target.value))}>{detail.commit.parents.map((parent, index) => <option key={parent} value={index}>{t("父提交")} {index + 1} · {parent.slice(0, 7)}</option>)}</select></label>}
          </header>}
          {selectedFile && (selectedFile.oldPath || selectedFile.oldMode !== selectedFile.newMode) && <div className="history-file-metadata">{selectedFile.oldPath && <span>{selectedFile.oldPath} → {selectedFile.path}</span>}{selectedFile.oldMode !== '000000' && selectedFile.newMode !== '000000' && selectedFile.oldMode !== selectedFile.newMode && <span>{t("文件模式")} {selectedFile.oldMode} → {selectedFile.newMode}</span>}</div>}
          {session?.diff.file && !session.diff.notice && (session.diff.loading || session.diff.error) && <div className="history-update" role="status"><span>{session.diff.error ? translateMessage(session.diff.error) : t("正在读取历史差异…")}</span>{session.diff.error && <Button variant="ghost" size="sm" onClick={() => { if (session.selectedPath) void state.selectFile(worktree, session.selectedPath); }}>{t("重试差异")}</Button>}</div>}
          {((session?.diff.loading || session?.diff.error) && !session.diff.file) || session?.diff.notice ? <div className="diff-message" aria-live="polite"><Icon name={session.diff.loading ? 'loading spin' : session.diff.error ? 'warning' : 'file'} /><h2>{session.diff.loading ? t("正在读取历史差异…") : session.diff.error ? t("无法读取历史差异") : t("文件差异说明")}</h2><p>{translateMessage(session.diff.error ?? session.diff.notice ?? '')}</p>{session.diff.error && <Button variant="outline" onClick={() => { if (session.selectedPath) void state.selectFile(worktree, session.selectedPath); }}>{t("重试差异")}</Button>}</div> : session?.diff.file ? <CodeDiff file={session.diff.file} area="staged" worktreeId={`${worktree.id}/history/${detail?.commit.oid}/${detail?.parentIndex}`} repoPath={worktree.source === 'native' ? worktree.path : undefined} fontSize={fontSize} mode={historyDiffMode} onModeChange={setHistoryDiffMode} originalLabel={detail?.parentOid ? t("父提交 {value1} · {value2}", { value1: (detail.parentIndex + 1), value2: detail.parentOid.slice(0, 7) }) : t("空版本（首次提交）")} modifiedLabel={t("当前提交 · {value1}", { value1: detail?.commit.shortHash ?? '' })} onClose={() => state.closeFile(worktree)} /> : <div className="diff-message"><Icon name="diff" /><h2>{detail && !files.length ? t("此提交没有文件变更") : t("选择文件，查看历史差异")}</h2><p>{t("历史文件来自 Git 提交快照，只读展示。")}</p></div>}
        </section>
      </Panel>
    </Group>
    {action && action.branch === worktree.branch && (action.kind === 'uncommit'
      ? <UncommitDialog worktree={worktree} target={action.target} blocked={uncommitBlocked} onClose={() => setAction(null)} />
      : <RevertCommitDialog worktree={worktree} commit={action.commit} blocked={blocked} onClose={() => setAction(null)} />)}
  </section>;
}
