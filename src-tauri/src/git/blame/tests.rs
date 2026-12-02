use super::*;
use serde_json::{Value, json};

fn repository() -> tempfile::TempDir {
    let temp_root = fs::canonicalize(std::env::temp_dir()).unwrap();
    let repo = tempfile::tempdir_in(temp_root).unwrap();
    git(repo.path(), &["init", "-b", "main"]).unwrap();
    for (key, value) in [
        ("user.name", "行归属测试"),
        ("user.email", "blame@example.invalid"),
        ("commit.gpgSign", "false"),
        ("core.autocrlf", "false"),
        ("core.hooksPath", ".git/test-hooks"),
    ] {
        git(repo.path(), &["config", key, value]).unwrap();
    }
    repo
}

fn save(repo: &Path, path: &str, contents: &str) {
    fs::write(repo.join(path), contents).unwrap();
}

fn commit_all(repo: &Path, subject: &str) -> String {
    git(repo, &["add", "-A"]).unwrap();
    git(repo, &["commit", "--no-verify", "-m", subject]).unwrap();
    git_line(repo, &["rev-parse", "HEAD"]).unwrap()
}

fn source(oid: Option<&str>, path: &str, use_contents: bool) -> Value {
    json!({"revision": oid, "path": path, "useContents": use_contents})
}

fn blame_at(
    repo: &Path,
    source: &Value,
    line_number: usize,
    contents: Option<&str>,
) -> GitResult<Value> {
    let blamed = tauri::async_runtime::block_on(blame::git_blame_line(
        repo.to_string_lossy().into_owned(),
        serde_json::from_value(source.clone()).unwrap(),
        line_number,
        contents.map(str::to_owned),
    ))?;
    Ok(serde_json::to_value(blamed).unwrap())
}

#[test]
fn staged_rename_and_unstaged_changes_share_the_committed_old_path() {
    let directory = repository();
    let repo = directory.path();
    let old = "旧 名.txt";
    let new = "新 名.txt";
    let stable = "committed context makes the rename recognizable\r\n";
    save(repo, old, stable);
    let head = commit_all(repo, "旧路径的提交");
    git(repo, &["mv", "--", old, new]).unwrap();
    save(repo, new, &format!("{stable}index\r\n"));
    git(repo, &["add", "--", new]).unwrap();
    save(repo, new, &format!("{stable}index\r\nworktree\r\n"));

    let staged = serde_json::to_value(diff(repo, new, ChangeArea::Staged).unwrap()).unwrap();
    assert_eq!(staged["blame"]["original"], source(Some(&head), old, false));
    assert_eq!(staged["blame"]["modified"], source(Some(&head), old, true));
    let unstaged = serde_json::to_value(diff(repo, new, ChangeArea::Unstaged).unwrap()).unwrap();
    assert_eq!(
        unstaged["blame"]["original"],
        source(Some(&head), old, true)
    );
    assert_eq!(
        unstaged["blame"]["modified"],
        source(Some(&head), old, true)
    );
    assert_eq!(unstaged["original"], format!("{stable}index\r\n"));
    assert_eq!(
        unstaged["modified"],
        format!("{stable}index\r\nworktree\r\n")
    );

    save(repo, new, "changes after opening the diff\r\n");
    git(repo, &["add", "--", new]).unwrap();
    let index = fs::read(repo.join(".git/index")).unwrap();
    for (diff, side) in [
        (&staged, "original"),
        (&staged, "modified"),
        (&unstaged, "original"),
        (&unstaged, "modified"),
    ] {
        let source = &diff["blame"][side];
        let contents = if source["useContents"] == true {
            diff[side].as_str()
        } else {
            None
        };
        let blamed = blame_at(repo, source, 1, contents).unwrap();
        assert_eq!(blamed["oid"], head);
        assert_eq!(blamed["authorName"], "行归属测试");
        assert_eq!(blamed["subject"], "旧路径的提交");
        let author_time = git_line(repo, &["show", "-s", "--format=%at", &head]).unwrap();
        assert_eq!(blamed["authoredAt"], author_time.parse::<i64>().unwrap());
        if contents.is_some() {
            assert_eq!(blame_at(repo, source, 2, contents).unwrap(), Value::Null);
        }
    }
    assert_eq!(fs::read(repo.join(".git/index")).unwrap(), index);
    assert_eq!(git_line(repo, &["rev-parse", "HEAD"]).unwrap(), head);
}

#[test]
fn unborn_and_deleted_diff_sides_only_expose_text_that_exists() {
    let directory = repository();
    let repo = directory.path();
    let path = "file.txt";
    save(repo, path, "initial line\n");
    let unborn = serde_json::to_value(diff(repo, path, ChangeArea::Unstaged).unwrap()).unwrap();
    assert_eq!(unborn["blame"]["original"], Value::Null);
    assert_eq!(unborn["blame"]["modified"], source(None, path, true));
    assert_eq!(
        blame_at(
            repo,
            &unborn["blame"]["modified"],
            1,
            Some("initial line\n")
        )
        .unwrap(),
        Value::Null
    );

    let head = commit_all(repo, "initial");
    save(repo, "added.txt", "brand new\r\n");
    let added =
        serde_json::to_value(diff(repo, "added.txt", ChangeArea::Unstaged).unwrap()).unwrap();
    assert_eq!(added["blame"]["modified"], source(None, "added.txt", true));
    assert_eq!(
        blame_at(
            repo,
            &added["blame"]["modified"],
            1,
            added["modified"].as_str()
        )
        .unwrap(),
        Value::Null
    );
    git(repo, &["rm", "--", path]).unwrap();
    let deleted = serde_json::to_value(diff(repo, path, ChangeArea::Staged).unwrap()).unwrap();
    assert_eq!(
        deleted["blame"]["original"],
        source(Some(&head), path, false)
    );
    assert_eq!(deleted["blame"]["modified"], Value::Null);
}

#[test]
fn historical_rename_uses_parent_and_selected_commit_even_after_head_moves() {
    let directory = repository();
    let repo = directory.path();
    let old = "old.txt";
    let new = "new.txt";
    let stable = "committed context makes the rename recognizable\n";
    save(repo, old, stable);
    let parent = commit_all(repo, "initial");
    git(repo, &["mv", "--", old, new]).unwrap();
    save(repo, new, &format!("{stable}new line\n"));
    let selected = commit_all(repo, "rename and edit");
    save(repo, new, "later revision\n");
    commit_all(repo, "later");

    let historical = tauri::async_runtime::block_on(history::git_commit_diff(
        repo.to_string_lossy().into_owned(),
        selected.clone(),
        0,
        new.into(),
    ))
    .unwrap();
    let historical = serde_json::to_value(historical).unwrap();
    assert_eq!(
        historical["blame"]["original"],
        source(Some(&parent), old, false)
    );
    assert_eq!(
        historical["blame"]["modified"],
        source(Some(&selected), new, false)
    );
    assert_eq!(
        blame_at(repo, &historical["blame"]["original"], 1, None).unwrap()["oid"],
        parent
    );
    assert_eq!(
        blame_at(repo, &historical["blame"]["modified"], 1, None).unwrap()["oid"],
        parent
    );
    assert_eq!(
        blame_at(repo, &historical["blame"]["modified"], 2, None).unwrap()["oid"],
        selected
    );
}

#[test]
fn unstaged_rename_resolves_the_head_path_of_an_already_staged_rename() {
    let directory = repository();
    let repo = directory.path();
    let old = "old.txt";
    let middle = "middle.txt";
    let new = "new.txt";
    let stable = "committed context makes the rename recognizable\n";
    save(repo, old, stable);
    let head = commit_all(repo, "initial");
    git(repo, &["mv", "--", old, middle]).unwrap();
    fs::rename(repo.join(middle), repo.join(new)).unwrap();
    save(repo, new, &format!("{stable}new line\n"));
    git(repo, &["add", "-N", "--", new]).unwrap();

    let diff = serde_json::to_value(diff(repo, new, ChangeArea::Unstaged).unwrap()).unwrap();
    assert_eq!(diff["blame"]["original"], source(Some(&head), old, true));
    assert_eq!(diff["blame"]["modified"], source(Some(&head), old, true));
    assert_eq!(
        blame_at(
            repo,
            &diff["blame"]["modified"],
            1,
            diff["modified"].as_str()
        )
        .unwrap()["oid"],
        head
    );
}

#[test]
fn invalid_parameters_and_display_only_trailing_empty_line_are_unavailable() {
    let directory = repository();
    let repo = directory.path();
    let path = "file.txt";
    save(repo, path, "one line\r\n");
    let head = commit_all(repo, "initial");
    assert!(blame_at(repo, &source(Some(&head), path, false), 2, None).is_err());
    let content_source = source(Some(&head), path, true);
    assert!(blame_at(repo, &content_source, 1, None).is_err());
    assert!(blame_at(repo, &content_source, 1, Some("")).is_err());
    assert!(blame_at(repo, &content_source, 2, Some("one line\r\n")).is_err());
    assert!(
        blame_at(
            repo,
            &content_source,
            1,
            Some(&"a".repeat(MAX_DIFF_BYTES as usize + 1))
        )
        .is_err()
    );
    assert!(blame_at(repo, &content_source, 0, Some("one line\r\n")).is_err());
    assert!(blame_at(repo, &source(Some("HEAD"), path, false), 1, None).is_err());
    assert!(blame_at(repo, &source(None, "../outside", true), 1, Some("unsafe")).is_err());
}

#[test]
fn pending_merge_keeps_committed_blame_available_and_excludes_live_merge_parent() {
    let directory = repository();
    let repo = directory.path();
    let path = "file.txt";
    save(repo, path, "base line\n");
    let head = commit_all(repo, "initial");
    git(repo, &["switch", "-c", "feature"]).unwrap();
    save(repo, path, "base line\nincoming line\n");
    let feature = commit_all(repo, "feature");
    git(repo, &["switch", "main"]).unwrap();
    git(repo, &["merge", "--no-commit", "--no-ff", "feature"]).unwrap();

    let staged = serde_json::to_value(diff(repo, path, ChangeArea::Staged).unwrap()).unwrap();
    assert_eq!(
        blame_at(repo, &staged["blame"]["original"], 1, None).unwrap()["oid"],
        head
    );
    assert_eq!(
        blame_at(repo, &source(Some(&feature), path, false), 2, None).unwrap()["oid"],
        feature
    );
    assert!(
        blame_at(
            repo,
            &staged["blame"]["modified"],
            2,
            staged["modified"].as_str()
        )
        .is_err()
    );
}

#[test]
fn untracked_files_do_not_inherit_old_ownership_from_reused_paths() {
    let directory = repository();
    let repo = directory.path();
    let renamed = "old.txt";
    let deleted = "deleted.txt";
    save(repo, renamed, "original renamed file\n");
    save(repo, deleted, "original deleted file\n");
    commit_all(repo, "initial");
    git(repo, &["mv", "--", renamed, "new.txt"]).unwrap();
    git(repo, &["rm", "--", deleted]).unwrap();
    save(repo, renamed, "original renamed file\n");
    save(repo, deleted, "original deleted file\n");

    for path in [renamed, deleted] {
        let working =
            serde_json::to_value(diff(repo, path, ChangeArea::Unstaged).unwrap()).unwrap();
        let blame_source = &working["blame"]["modified"];
        assert_eq!(blame_source, &source(None, path, true));
        assert_eq!(
            blame_at(repo, blame_source, 1, working["modified"].as_str()).unwrap(),
            Value::Null
        );
    }
}

#[test]
fn worktree_blame_does_not_classify_a_snapshot_line_using_a_later_head() {
    let directory = repository();
    let repo = directory.path();
    let path = "file.txt";
    save(repo, path, "base line\n");
    let previous = commit_all(repo, "initial");
    let original_snapshot = "base line\nwork in progress\n";
    save(repo, path, original_snapshot);
    let worktree = serde_json::to_value(diff(repo, path, ChangeArea::Unstaged).unwrap()).unwrap();
    commit_all(repo, "later commit that includes the worktree line");

    let supports_fixed_revision = git_with_input(
        repo,
        &["blame", "--contents", "-", &previous, "--", path],
        original_snapshot.as_bytes(),
    )
    .is_ok();
    let result = blame_at(
        repo,
        &worktree["blame"]["modified"],
        2,
        worktree["modified"].as_str(),
    );
    if supports_fixed_revision {
        assert_eq!(result.unwrap(), Value::Null);
    } else {
        assert!(result.is_err());
    }
}
