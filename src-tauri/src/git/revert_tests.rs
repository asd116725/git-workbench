use super::*;
use crate::git::revert::{GitRevertPreview, finish, preview, revert};

const MAIN_REF: &str = "refs/heads/main";

fn head(repo: &Path) -> String {
    head_oid(repo).unwrap().unwrap()
}

fn save(fixture: &Fixture, path: &str, content: &str) -> String {
    fixture.write(path, content);
    let repo = fixture.path();
    git(repo, &["add", "-A"]).unwrap();
    git(repo, &["commit", "-m", content]).unwrap();
    head(repo)
}

fn assert_clean(repo: &Path) {
    assert!(operation(repo).unwrap().is_none());
    assert!(changes(repo).unwrap().is_empty());
    assert!(!repo.join(".git/REVERT_HEAD").exists());
}

#[test]
fn revert_earlier_published_change_preserves_later_commit_and_remote_ref() {
    let f = Fixture::new();
    let repo = f.path();
    let initial = save(&f, "old.txt", "original");
    git(repo, &["mv", "old.txt", "new.txt"]).unwrap();
    let target = save(&f, "added.txt", "added");
    git(repo, &["update-ref", "refs/remotes/origin/main", &target]).unwrap();
    let before = save(&f, "later.txt", "unrelated");
    let plan = preview(repo, &target).unwrap();
    assert_eq!(plan.parents, [initial]);
    assert_eq!(plan.target_oid, before);
    assert_eq!(plan.target_ref, MAIN_REF);
    assert_clean(repo);
    let result = revert(repo, &plan, 0).unwrap();
    assert_eq!(result.outcome, "reverted");
    assert_eq!(result.commit_id.unwrap(), head(repo));
    assert_eq!(git_line(repo, &["rev-parse", "HEAD^"]).unwrap(), before);
    assert_eq!(
        git_line(repo, &["rev-parse", "refs/remotes/origin/main"]).unwrap(),
        target
    );
    assert!(
        git_line(repo, &["log", "-1", "--format=%B"])
            .unwrap()
            .contains(&target)
    );
    assert_eq!(fs::read(repo.join("old.txt")).unwrap(), b"original");
    assert_eq!(fs::read(repo.join("later.txt")).unwrap(), b"unrelated");
    assert!(!repo.join("new.txt").exists() && !repo.join("added.txt").exists());
    assert_clean(repo);
}

#[test]
fn root_and_empty_reverts_do_not_leave_pending_state_or_create_empty_commits() {
    let f = Fixture::new();
    let repo = f.path();
    let initial = save(&f, "a", "initial");
    let plan = preview(repo, &initial).unwrap();
    assert!(plan.parents.is_empty());
    assert!(revert(repo, &plan, 1).is_err());
    assert_eq!(revert(repo, &plan, 0).unwrap().outcome, "reverted");
    assert!(!repo.join("a").exists());
    let after = head(repo);
    let result = revert(repo, &preview(repo, &initial).unwrap(), 0).unwrap();
    assert_eq!(result.outcome, "empty");
    assert!(result.commit_id.is_none());
    assert_eq!(head(repo), after);
    assert_clean(repo);
    git(repo, &["commit", "--allow-empty", "-m", "空提交"]).unwrap();
    let empty = head(repo);
    assert_eq!(
        revert(repo, &preview(repo, &empty).unwrap(), 0)
            .unwrap()
            .outcome,
        "empty"
    );
    assert_eq!(head(repo), empty);
    assert_clean(repo);
}

#[test]
fn merge_uses_the_selected_zero_based_parent_as_mainline() {
    for parent in [0, 1] {
        let f = Fixture::new();
        let repo = f.path();
        save(&f, "a", "root");
        git(repo, &["checkout", "-b", "feature"]).unwrap();
        let right = save(&f, "feature", "new");
        git(repo, &["checkout", "main"]).unwrap();
        let left = save(&f, "main", "left");
        git(repo, &["merge", "--no-ff", "--no-edit", "feature"]).unwrap();
        let merged = head(repo);
        let mut plan = preview(repo, &merged).unwrap();
        assert_eq!(plan.parents, [left, right]);
        assert!(revert(repo, &plan, 2).is_err());
        plan.parents.reverse();
        assert!(revert(repo, &plan, 0).is_err());
        plan.parents.reverse();
        assert_eq!(revert(repo, &plan, parent).unwrap().outcome, "reverted");
        assert_eq!(
            git_line(repo, &["rev-parse", "HEAD^{tree}"]).unwrap(),
            git_line(
                repo,
                &["rev-parse", &format!("{}^{{tree}}", plan.parents[parent])]
            )
            .unwrap()
        );
        assert_clean(repo);
    }
}

#[test]
fn rejects_invalid_unreachable_detached_and_stale_targets() {
    let f = Fixture::new();
    let repo = f.path();
    assert!(preview(repo, &"a".repeat(40)).is_err());
    let initial = save(&f, "file", "base");
    let plan = preview(repo, &initial).unwrap();
    assert!(preview(repo, "HEAD").is_err());
    assert!(preview(repo, &initial[..7]).is_err());
    assert!(preview(repo, &git_line(repo, &["rev-parse", "HEAD:file"]).unwrap()).is_err());
    git(repo, &["checkout", "-b", "topic"]).unwrap();
    assert!(revert(repo, &plan, 0).is_err());
    let elsewhere = save(&f, "another", "other");
    git(repo, &["checkout", "--detach"]).unwrap();
    assert!(preview(repo, &elsewhere).is_err());
    git(repo, &["checkout", "main"]).unwrap();
    assert!(preview(repo, &elsewhere).is_err());
    let later = save(&f, "later", "tip");
    assert!(revert(repo, &plan, 0).is_err());
    f.write(".git/shallow", format!("{later}\n"));
    assert!(preview(repo, &later).unwrap_err().contains("浅克隆"));
    assert_eq!(head(repo), later);
    assert_clean(repo);
}

#[test]
fn refuses_new_untracked_partial_staging_operations_and_external_locks() {
    let f = Fixture::new();
    let repo = f.path();
    let before = save(&f, "file", "original");
    let plan = preview(repo, &before).unwrap();
    f.write(".git/CHERRY_PICK_HEAD", &before);
    assert!(revert(repo, &plan, 0).is_err());
    fs::remove_file(repo.join(".git/CHERRY_PICK_HEAD")).unwrap();
    f.write(".git/index.lock", "external");
    assert!(revert(repo, &plan, 0).is_err());
    assert_eq!(fs::read(repo.join(".git/index.lock")).unwrap(), b"external");
    fs::remove_file(repo.join(".git/index.lock")).unwrap();
    f.write("untracked", "untouched");
    assert!(revert(repo, &plan, 0).is_err());
    fs::remove_file(repo.join("untracked")).unwrap();
    f.write("file", "staged");
    stage(repo, "file").unwrap();
    assert!(revert(repo, &plan, 0).is_err());
    f.write("file", "working");
    assert!(revert(repo, &plan, 0).is_err());
    assert_eq!(git(repo, &["show", ":file"]).unwrap(), b"staged");
    assert_eq!(fs::read(repo.join("file")).unwrap(), b"working");
    assert_eq!(head(repo), before);
    assert!(operation(repo).unwrap().is_none());
}

#[test]
fn ignored_file_would_be_overwritten_when_restoring_a_deletion() {
    let f = Fixture::new();
    let repo = f.path();
    save(&f, "settings", "previous");
    fs::remove_file(repo.join("settings")).unwrap();
    let before = save(&f, ".gitignore", "settings");
    let plan = preview(repo, &before).unwrap();
    f.write("settings", "personal");
    assert!(revert(repo, &plan, 0).unwrap_err().contains("被忽略的文件"));
    assert_eq!(fs::read(repo.join("settings")).unwrap(), b"personal");
    assert_eq!(head(repo), before);
    assert_clean(repo);
}

#[test]
fn reverse_rename_protects_ignored_old_name_on_case_insensitive_volumes() {
    let f = Fixture::new();
    let repo = f.path();
    git(repo, &["config", "core.ignoreCase", "true"]).unwrap();
    save(&f, "Settings", "tracked");
    git(repo, &["mv", "Settings", "template"]).unwrap();
    let before = save(&f, ".gitignore", "settings");
    let plan = preview(repo, &before).unwrap();
    f.write("settings", "personal");
    assert!(revert(repo, &plan, 0).unwrap_err().contains("被忽略的文件"));
    assert_eq!(fs::read(repo.join("settings")).unwrap(), b"personal");
    assert_eq!(fs::read(repo.join("template")).unwrap(), b"tracked");
    assert_eq!(head(repo), before);
    assert_clean(repo);
}

fn conflict(f: &Fixture) -> GitRevertPreview {
    let repo = f.path();
    save(f, "file", "base");
    let target = save(f, "file", "feature");
    save(f, "file", "later");
    let plan = preview(repo, &target).unwrap();
    let result = revert(repo, &plan, 0).unwrap();
    assert_eq!(result.outcome, "conflicts");
    assert!(result.commit_id.is_none());
    let op = operation(repo).unwrap().unwrap();
    assert_eq!(op.kind, "revert");
    assert_eq!(op.revert_head.unwrap(), plan.oid);
    assert_eq!(op.head, plan.target_oid);
    assert!(changes(repo).unwrap()[0].conflicted);
    plan
}

#[test]
fn conflict_requires_staged_resolution_then_commits_without_git_comments() {
    let f = Fixture::new();
    let repo = f.path();
    let plan = conflict(&f);
    let resume = || finish(repo, &plan.target_oid, &plan.oid, MAIN_REF, false);
    assert!(resume().is_err());
    f.write("file", "resolved");
    stage(repo, "file").unwrap();
    f.write("file", "more");
    assert!(resume().is_err());
    stage(repo, "file").unwrap();
    git(repo, &["config", "commit.cleanup", "verbatim"]).unwrap();
    let result = resume().unwrap();
    assert_eq!(result.outcome, "reverted");
    let message = git_line(repo, &["log", "-1", "--format=%B"]).unwrap();
    assert!(
        message.contains(&plan.oid) && !message.contains('#'),
        "{message}"
    );
    assert_eq!(git(repo, &["show", "HEAD:file"]).unwrap(), b"more");
    assert_clean(repo);
    assert!(resume().is_err());
}

#[test]
fn resolving_conflict_to_head_preserves_untracked_files_and_skips_empty_commit() {
    let f = Fixture::new();
    let repo = f.path();
    let plan = conflict(&f);
    f.write("file", "later");
    stage(repo, "file").unwrap();
    f.write("new", "unrelated");
    let result = finish(repo, &plan.target_oid, &plan.oid, MAIN_REF, false).unwrap();
    assert_eq!(result.outcome, "empty");
    assert_eq!(head(repo), plan.target_oid);
    assert_eq!(fs::read(repo.join("new")).unwrap(), b"unrelated");
    assert!(operation(repo).unwrap().is_none());
}

#[test]
fn abort_restores_previous_content_but_never_targets_a_changed_operation() {
    let f = Fixture::new();
    let repo = f.path();
    let plan = conflict(&f);
    let before = &plan.target_oid;
    let target = &plan.oid;
    f.write("file", "resolved");
    stage(repo, "file").unwrap();
    for abort in [false, true] {
        assert!(finish(repo, target, target, MAIN_REF, abort).is_err());
        assert!(finish(repo, before, before, MAIN_REF, abort).is_err());
        assert!(finish(repo, before, target, "refs/heads/topic", abort).is_err());
    }
    assert_eq!(
        finish(repo, before, target, MAIN_REF, true)
            .unwrap()
            .outcome,
        "aborted"
    );
    assert_eq!(fs::read(repo.join("file")).unwrap(), b"later");
    assert_eq!(head(repo), *before);
    assert_clean(repo);
}

#[test]
fn cannot_advance_or_abort_external_multi_step_sequence() {
    let f = Fixture::new();
    let repo = f.path();
    let root = save(&f, "file", "base");
    let target = save(&f, "file", "feature");
    let before = save(&f, "file", "later");
    assert!(git(repo, &["revert", "--no-edit", &target, &root]).is_err());
    let op = operation(repo).unwrap().unwrap();
    assert_eq!(op.kind, "revert");
    assert!(op.revert_head.is_none());
    let todo = repo.join(".git/sequencer/todo");
    let sequence = fs::read(&todo).unwrap();
    f.write("file", "resolved");
    stage(repo, "file").unwrap();
    for abort in [false, true] {
        assert!(finish(repo, &before, &target, MAIN_REF, abort).is_err());
        assert_eq!(fs::read(&todo).unwrap(), sequence);
    }
    assert_eq!(head(repo), before);
    assert_eq!(git(repo, &["show", ":file"]).unwrap(), b"resolved");
}

#[cfg(unix)]
#[test]
fn hook_failure_keeps_single_revert_recoverable() {
    use std::os::unix::fs::PermissionsExt;
    let f = Fixture::new();
    let repo = f.path();
    save(&f, "file", "base");
    let target = save(&f, "file", "change");
    let hook = repo.join(".git/test-hooks/commit-msg");
    fs::write(&hook, "#!/bin/sh\necho rejected >&2\nexit 1\n").unwrap();
    fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    let result = revert(repo, &preview(repo, &target).unwrap(), 0).unwrap();
    assert_eq!(result.outcome, "pending");
    assert!(result.warning.unwrap().contains("rejected"));
    assert_eq!(head(repo), target);
    assert_eq!(
        operation(repo).unwrap().unwrap().revert_head.unwrap(),
        target
    );
    assert_eq!(git(repo, &["show", ":file"]).unwrap(), b"base");
    fs::remove_file(hook).unwrap();
    assert_eq!(
        finish(repo, &target, &target, MAIN_REF, false)
            .unwrap()
            .outcome,
        "reverted"
    );
    assert_clean(repo);
}
