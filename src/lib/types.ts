/** 文件差异的来源，决定比较的两份快照。 */
export type ChangeArea = 'unstaged' | 'staged';

/** 简洁模式提炼提交结果，详细模式沿用本机 Skill 的写作规则。 */
export type AiCommitMode = 'concise' | 'detailed';

/** Git 状态独立于文本，重命名、权限变更和二进制文件也必须出现在列表中。 */
export interface GitFileStatus {
  statusIndex: string;
  statusWorktree: string;
  originalPath: string | null;
  conflicted: boolean;
}

/** 图片数据由 Git 读取层按比较来源提供，只在选中文件时加载。 */
export interface ImagePreview {
  original: string | null;
  modified: string | null;
}

/** text/notice 同为 null 表示该侧已删除或不存在，空字符串表示存在的空文件。 */
export interface ConflictVersion {
  text: string | null;
  notice: string | null;
}

/** Git 未合并索引双方快照与当前工作区；不参与普通暂存区 Diff 的版本映射。 */
export interface ConflictPreview {
  ours: ConflictVersion;
  theirs: ConflictVersion;
  working: ConflictVersion;
  markerSize: number;
}

/** 对应 Diff 一侧的固定版本；暂存区和工作区使用当时读取的正文。 */
export interface GitBlameSource {
  revision: string | null;
  path: string;
  useContents: boolean;
}

/** Git 时间戳为 Unix 秒，标题与作者保留仓库原文。 */
export interface GitLineCommit {
  oid: string;
  authorName: string;
  authoredAt: number;
  subject: string;
}

/** 本地和历史共用差异协议；SVG 可以同时提供源码与图片。 */
export interface GitDiffContent {
  original: string | null;
  modified: string | null;
  notice: string | null;
  imagePreview?: ImagePreview;
  conflictPreview?: ConflictPreview;
  blame?: { original: GitBlameSource | null; modified: GitBlameSource | null };
}

/** null 表示该版本不存在；原生列表未加载正文时也为 null，不能据此推导 Git 状态。 */
export interface FileSnapshot {
  id: string;
  path: string;
  language: string;
  head: string | null;
  index: string | null;
  working: string | null;
  imagePreview?: ImagePreview;
  conflictPreview?: ConflictPreview;
  blame?: GitDiffContent['blame'];
  git?: GitFileStatus;
}

/** files 保留提交前后内容，可按 staged 方式展示该次提交差异。 */
export interface Commit {
  id: string;
  message: string;
  description: string;
  author: string;
  date: string;
  files: FileSnapshot[];
}

/** 每个 worktree 拥有独立暂存区和当前分支。 */
export interface Worktree {
  id: string;
  name: string;
  branch: string;
  path: string;
  files: FileSnapshot[];
  commits: Commit[];
  source?: 'native';
  /** 本地切换已确认但尚无该分支文件快照，重读失败原因独立于 Git 操作警告。 */
  checkoutRead?: { branch: string; error: string | null };
  hasHead?: boolean;
  isMain?: boolean;
  detached?: boolean;
  bare?: boolean;
  available?: boolean;
  locked?: string | null;
  prunable?: string | null;
  operation?: GitOperation | null;
  remote?: GitRemoteStatus;
  /** 各工作区自身分支的同步快照；缺失时不能沿用旧分支数字。 */
  branchSync?: GitBranchSync | null;
}

/** 分支相对自身上游的本地引用差异；null 计数表示未知。 */
export interface GitBranchSync {
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
}

/** 计数来自本地已获取的远程引用；null 表示当前无法确定，不能按零展示。 */
export interface GitRemoteStatus {
  remotes: string[];
  upstream: string | null;
  upstreamRemote: string | null;
  upstreamBranch: string | null;
  /** Git 根据 fetch refspec 解析出的真实跟踪引用，用于精确选择合并来源。 */
  upstreamRef?: string | null;
  defaultRemote: string | null;
  ahead: number | null;
  behind: number | null;
}

/** 拉取只允许快进，推送只处理当前分支。 */
export type GitRemoteAction = 'fetch' | 'pull' | 'push';

/** 远程写入已完成后发生的附带问题保留为警告，避免诱导重复操作。 */
export interface GitRemoteResult { warning: string | null }

/** 将共享 Git 仓库的多个工作目录归为一组。 */
export interface Repository {
  id: string;
  name: string;
  worktrees: Worktree[];
}

/** fullName 是原生命令的精确引用；远程分支切换后创建对应的本地跟踪分支。 */
export interface GitBranch extends GitBranchSync {
  fullName: string;
  name: string;
  kind: 'local' | 'remote';
  current: boolean;
  worktreePath: string | null;
  /** Git 解析的上游远程名，点号表示跟踪本地分支。 */
  upstreamRemote?: string | null;
  localName: string | null;
  lastCommit: {
    shortHash: string;
    author: string;
    subject: string;
    /** Git 提交者时间，单位为 Unix 秒；排序与相对时间展示使用同一时间。 */
    committedAt: number;
  };
}

/** 分支已切换成功时，hook 或显式上游更新失败仅作为警告返回，避免误报为未切换。 */
export interface GitCheckoutResult {
  branch: string;
  warning: string | null;
}

/** 返回结果即表示分支已创建；切换失败只返回警告，不回滚新分支。 */
export interface GitCreateBranchResult extends GitCheckoutResult {
  switched: boolean;
}

/** 删除确认绑定目标和当前 HEAD，引用变化后必须重新预览并确认。 */
export interface GitDeleteBranchPreview {
  targetRef: string;
  targetName: string;
  targetOid: string;
  headRef: string | null;
  headOid: string;
  headName: string;
  unmergedCommits: number;
}

/** 分支已删除后的配置清理或刷新问题只作为警告，不诱导重复删除。 */
export interface GitDeleteBranchResult {
  branch: string;
  warning: string | null;
}

/** Git 在工作目录中记录的未完成操作，重启后仍以磁盘状态为准。 */
export interface GitOperation {
  kind: 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'am';
  head: string;
  mergeHeads: string[];
  /** 仅可安全继续或中止的单次撤销提供目标，批量操作仍由原工具管理。 */
  revertHead?: string | null;
  message: string;
  source: string | null;
}

/** 预览固定双方引用与提交，执行时由后端核验，防止期间分支移动。 */
export interface GitMergePreview {
  targetRef: string;
  targetBranch: string;
  targetOid: string;
  sourceRef: string;
  sourceName: string;
  sourceOid: string;
  incomingCommits: number;
  fastForward: boolean;
  upToDate: boolean;
}

/** 冲突和等待提交属于可恢复状态；hook 警告不覆盖已经完成的合并结果。 */
export interface GitMergeResult {
  outcome: 'upToDate' | 'fastForward' | 'merged' | 'conflicts' | 'pending' | 'aborted';
  commitId: string | null;
  warning: string | null;
}

/** targetOid 固定当前分支的 HEAD，oid 是要抵消的历史提交。 */
export interface GitRevertPreview {
  targetRef: string;
  targetBranch: string;
  targetOid: string;
  oid: string;
  parents: string[];
}

/** 冲突和挂起状态需要在本地更改中继续处理；空结果不创建提交。 */
export interface GitRevertResult {
  outcome: 'reverted' | 'conflicts' | 'pending' | 'aborted' | 'empty';
  commitId: string | null;
  warning: string | null;
}

/** 固定撤回前的本地分支与上游；配对恢复时 targetOid 是反向提交，oid 是原提交。 */
export interface GitUncommitPreview {
  targetRef: string;
  targetBranch: string;
  targetOid: string;
  oid: string;
  /** 撤回后当前分支应指向的原提交父节点。 */
  baseOid: string;
  upstreamRef: string;
  upstreamOid: string;
  upstreamRemote: string;
  upstreamBranch: string;
}

/** 仅成功撤回后返回原提交的完整说明；刷新失败不能引导用户重复撤回。 */
export interface GitUncommitResult {
  message: string;
  warning: string | null;
}

/** 撤销确认绑定精确文件及内容快照，只操作工作区，不修改暂存区。 */
export interface GitDiscardPreview {
  files: Array<{ path: string; untracked: boolean }>;
  snapshot: string;
}
