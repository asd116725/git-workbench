use super::*;
use crate::git::uncommit::{preview, recovery_oid, uncommit};

fn head(repo: &Path) -> String {
    head_oid(repo).unwrap().unwrap()
}

fn save(f: &Fixture, name: &str, content: &str) -> String {
    f.write(name, content);
    git(f.path(), &["add", "-A"]).unwrap();
    git(f.path(), &["commit", "-m", content]).unwrap();
    head(f.path())
}

/// 上游与本地分支故意不同名，确认实际验证的是跟踪目标。
fn tracked() -> (Fixture, TempDir) {
    let f = Fixture::new();
    save(&f, "base", "初始内容");
    let remote = tempfile::tempdir().unwrap();
    git(remote.path(), &["init", "--bare", "-b", "published"]).unwrap();
    git(
        f.path(),
        &["remote", "add", "origin", remote.path().to_str().unwrap()],
    )
    .unwrap();
    git(f.path(), &["push", "-u", "origin", "main:published"]).unwrap();
    (f, remote)
}

/// 同时核对提交指针、完整暂存快照和工作区，防止两次相反变更被一起抵消。
fn assert_restored(repo: &Path, base: &str, original: &str) {
    assert_eq!(head(repo), base);
    assert_eq!(
        git_line(repo, &["write-tree"]).unwrap(),
        git_line(repo, &["rev-parse", &format!("{original}^{{tree}}")]).unwrap()
    );
    let files = changes(repo).unwrap();
    assert!(!files.is_empty());
    assert!(files.iter().all(|file| file.status_worktree == " "));
    assert!(operation(repo).unwrap().is_none());
}

#[test]
fn latest_commit_restores_staged_tree_and_multiline_message_without_pushing() {
    let (f, remote) = tracked();
    let repo = f.path();
    let base = head(repo);
    let message = "feat: 更新示例\n\n第一行\n第二行";
    f.write("base", "已修改");
    let original = save(&f, "新增文件", message);
    let plan = preview(repo, &original, &original).unwrap();
    assert_eq!(plan.base_oid, base);
    assert_eq!(plan.upstream_ref, "refs/remotes/origin/published");
    assert_eq!(head(repo), original);
    assert!(changes(repo).unwrap().is_empty());
    let result = uncommit(repo, &plan).unwrap();
    assert!(result.warning.is_none());
    assert_eq!(result.message.trim_end(), message);
    assert_restored(repo, &base, &original);
    assert_eq!(head(remote.path()), base);
    assert!(uncommit(repo, &plan).is_err());
}

#[test]
fn exact_revert_pair_restores_original_and_preserves_earlier_outgoing_commit() {
    let (f, remote) = tracked();
    let repo = f.path();
    let published = head(repo);
    let before = save(&f, "earlier", "更早的待推送提交");
    git(repo, &["rm", "base"]).unwrap();
    let original = save(&f, "added", "feat: 新增文件\n\n同时删除旧文件");
    git(repo, &["revert", "--no-edit", &original]).unwrap();
    let tip = head(repo);
    assert_eq!(recovery_oid(repo, &tip).unwrap().as_ref(), Some(&original));
    let plan = preview(repo, &original, &tip).unwrap();
    assert_eq!(plan.target_oid, tip);
    assert_eq!(plan.base_oid, before);
    let result = uncommit(repo, &plan).unwrap();
    assert!(result.warning.is_none());
    assert_eq!(
        result.message.trim_end(),
        "feat: 新增文件\n\n同时删除旧文件"
    );
    assert_restored(repo, &before, &original);
    assert_eq!(head(remote.path()), published);
    assert_eq!(remote::remote_status(repo).unwrap().ahead, Some(1));
}

#[test]
fn workbench_revert_pair_can_be_retried_after_branch_lock_without_partial_changes() {
    let (f, _remote) = tracked();
    let repo = f.path();
    let base = head(repo);
    let original = save(&f, "feature", "功能开发");
    let revert_plan = revert::preview(repo, &original).unwrap();
    revert::revert(repo, &revert_plan, 0).unwrap();
    let tip = head(repo);
    assert_eq!(remote::remote_status(repo).unwrap().ahead, Some(2));
    let plan = preview(repo, &original, &tip).unwrap();
    // 外部进程持有分支锁时，不能只恢复文件和索引却把反向提交留在 HEAD。
    let lock = ".git/refs/heads/main.lock";
    f.write(lock, "external");
    assert!(uncommit(repo, &plan).is_err());
    assert_eq!(head(repo), tip);
    assert!(changes(repo).unwrap().is_empty());
    assert_eq!(fs::read(repo.join(lock)).unwrap(), b"external");
    fs::remove_file(repo.join(lock)).unwrap();
    uncommit(repo, &plan).unwrap();
    assert_restored(repo, &base, &original);
    assert_eq!(remote::remote_status(repo).unwrap().ahead, Some(0));
}

#[test]
fn pair_requires_both_the_revert_reference_and_exact_tree_match() {
    let (f, _remote) = tracked();
    let repo = f.path();
    let original = save(&f, "a", "示例");
    git(repo, &["revert", "--no-commit", &original]).unwrap();
    git(repo, &["commit", "-m", "Revert \"示例\""]).unwrap();
    let tip = head(repo);
    assert!(recovery_oid(repo, &tip).unwrap().is_none());
    assert!(preview(repo, &original, &tip).is_err());

    f.write("other", "反向提交中包含额外改动");
    stage(repo, "other").unwrap();
    let message = format!("Revert \"示例\"\n\nThis reverts commit {original}.");
    git(repo, &["commit", "--amend", "-m", &message]).unwrap();
    let tip = head(repo);
    assert!(recovery_oid(repo, &tip).unwrap().is_none());
    assert!(preview(repo, &original, &tip).is_err());
    assert_eq!(head(repo), tip);
}

#[test]
fn refuses_published_original_even_when_revert_is_unpublished() {
    let (f, _remote) = tracked();
    let repo = f.path();
    let original = save(&f, "topic", "已推送");
    git(repo, &["push", "origin", "main:published"]).unwrap();
    assert!(preview(repo, &original, &original).is_err());
    git(repo, &["revert", "--no-edit", &original]).unwrap();
    let tip = head(repo);
    assert!(preview(repo, &original, &tip).is_err());
    assert_eq!(head(repo), tip);
    assert!(changes(repo).unwrap().is_empty());
}

#[test]
fn rejects_root_older_merge_or_untracked_branch() {
    let (f, _remote) = tracked();
    let repo = f.path();
    let root = head(repo);
    assert!(preview(repo, &root, &root).is_err());
    git(repo, &["checkout", "-b", "topic"]).unwrap();
    let branch = save(&f, "topic", "未配置上游");
    assert!(preview(repo, &branch, &branch).is_err());
    git(repo, &["checkout", "main"]).unwrap();
    let older = save(&f, "one", "之前");
    let latest = save(&f, "two", "最新");
    assert!(preview(repo, &older, &latest).is_err());
    git(repo, &["merge", "--no-ff", "--no-edit", "topic"]).unwrap();
    let merged = head(repo);
    assert!(preview(repo, &merged, &merged).is_err());
    assert_eq!(head(repo), merged);
}

#[test]
fn rechecks_actual_remote_even_if_tracking_ref_is_stale() {
    let (f, remote) = tracked();
    let repo = f.path();
    let original = save(&f, "new", "待推送");
    let plan = preview(repo, &original, &original).unwrap();
    // 由远端裸仓主动取回提交，避免本地 push 顺带更新跟踪引用。
    git(
        remote.path(),
        &[
            "fetch",
            repo.to_str().unwrap(),
            "refs/heads/main:refs/heads/published",
        ],
    )
    .unwrap();
    assert_eq!(head(remote.path()), original);
    assert_eq!(remote::remote_status(repo).unwrap().ahead, Some(1));
    assert_eq!(
        uncommit(repo, &plan).unwrap_err(),
        "远端分支已变化或已删除，请先获取最新状态。"
    );
    assert_eq!(head(repo), original);
    assert!(changes(repo).unwrap().is_empty());
}

#[test]
fn refuses_if_remote_cannot_be_verified_or_local_branch_changes() {
    let (f, remote) = tracked();
    let repo = f.path();
    let original = save(&f, "new", "本地提交");
    let plan = preview(repo, &original, &original).unwrap();
    git(repo, &["checkout", "-b", "other"]).unwrap();
    git(repo, &["branch", "-u", "origin/published"]).unwrap();
    assert!(uncommit(repo, &plan).is_err());
    assert_eq!(head(repo), original);
    git(repo, &["checkout", "main"]).unwrap();
    let later = save(&f, "later", "稍后的提交");
    assert!(uncommit(repo, &plan).is_err());
    assert_eq!(head(repo), later);
    let updated = preview(repo, &later, &later).unwrap();
    remote.close().unwrap();
    assert!(uncommit(repo, &updated).is_err());
    assert_eq!(head(repo), later);
    assert!(changes(repo).unwrap().is_empty());
}

#[test]
fn preserves_local_changes_and_refuses_pending_operations_after_preview() {
    let (f, _remote) = tracked();
    let repo = f.path();
    let original = save(&f, "new", "本地提交");
    let plan = preview(repo, &original, &original).unwrap();
    f.write(".git/CHERRY_PICK_HEAD", &original);
    assert!(uncommit(repo, &plan).is_err());
    fs::remove_file(repo.join(".git/CHERRY_PICK_HEAD")).unwrap();
    f.write("new", "已暂存");
    stage(repo, "new").unwrap();
    assert!(uncommit(repo, &plan).is_err());
    f.write("new", "未暂存");
    assert!(uncommit(repo, &plan).is_err());
    assert_eq!(git(repo, &["show", ":new"]).unwrap(), "已暂存".as_bytes());
    assert_eq!(fs::read_to_string(repo.join("new")).unwrap(), "未暂存");
    assert_eq!(head(repo), original);
}

#[test]
fn recovering_pair_must_not_overwrite_ignored_file() {
    let (f, _remote) = tracked();
    let repo = f.path();
    let original = save(&f, "settings", "项目配置");
    git(repo, &["revert", "--no-edit", &original]).unwrap();
    let tip = head(repo);
    let plan = preview(repo, &original, &tip).unwrap();
    f.write(".git/info/exclude", "settings\n");
    f.write("settings", "个人配置");
    assert!(changes(repo).unwrap().is_empty());
    assert!(uncommit(repo, &plan).is_err());
    assert_eq!(
        fs::read_to_string(repo.join("settings")).unwrap(),
        "个人配置"
    );
    assert_eq!(head(repo), tip);
    assert!(changes(repo).unwrap().is_empty());
}
