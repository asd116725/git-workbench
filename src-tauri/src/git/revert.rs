use super::*;

/// 绑定确认时的本地分支、HEAD 和有序父提交，防止合并主线或目标分支变化。
#[derive(Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitRevertPreview {
    pub target_ref: String,
    pub target_branch: String,
    pub target_oid: String,
    pub oid: String,
    pub parents: Vec<String>,
}

/// 冲突和提交检查失败可能留下可恢复的撤销，只有已写入的新提交才带 commitId。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRevertResult {
    pub outcome: &'static str,
    pub commit_id: Option<String>,
    pub warning: Option<String>,
}

const STATE_CHANGED: &str = "撤销状态已变化，请刷新并重新确认操作。";
const PREVIEW_CHANGED: &str = "分支或提交已变化，请重新确认撤销。";

fn local_branch(repo: &Path) -> GitResult<String> {
    remote::current_branch(repo)?
        .ok_or_else(|| "当前处于分离 HEAD 状态，请先切换到本地分支。".into())
}

/// --no-commit 允许基于脏索引执行，应用必须自行排除已有的暂存内容。
pub(super) fn clean_target(repo: &Path) -> GitResult<(String, String)> {
    if operation(repo)?.is_some() || merge::git_path(repo, "sequencer")?.exists() {
        return Err("请先完成或中止当前 Git 操作，再撤销提交。".into());
    }
    let target_branch = local_branch(repo)?;
    let target_oid = head_oid(repo)?.ok_or("当前分支尚无提交，请先完成首次提交。")?;
    if !changes(repo)?.is_empty() {
        return Err("撤销提交前请先处理工作区和暂存区的全部变更，包括未跟踪文件。".into());
    }
    Ok((target_branch, target_oid))
}

/// 可达性以真实工作区为准，不能使用历史筛选分支的 tip 或待推送标识。
pub(super) fn preview(repo: &Path, oid: &str) -> GitResult<GitRevertPreview> {
    let (target_branch, target_oid) = clean_target(repo)?;
    history::validate_commit(repo, oid)?;
    if oid.len() != target_oid.len() {
        return Err("历史提交必须使用完整的 Git 对象 ID。".into());
    }
    if !merge::is_ancestor(repo, oid, &target_oid)? {
        return Err("所选提交不在当前分支的历史中。".into());
    }
    let parents: Vec<String> = git_line(repo, &["rev-list", "--parents", "-1", oid, "--"])?
        .split_whitespace()
        .skip(1)
        .map(str::to_owned)
        .collect();
    // 浅克隆的边界在日志中也没有父提交，不能把它当作根提交撤销整个目录树。
    if parents.is_empty()
        && git(repo, &["cat-file", "commit", oid])?
            .split(|byte| *byte == b'\n')
            .nth(1)
            .is_some_and(|line| line.starts_with(b"parent "))
    {
        return Err("浅克隆缺少此提交的父提交，请补全历史后重试。".into());
    }
    Ok(GitRevertPreview {
        target_ref: format!("refs/heads/{target_branch}"),
        target_branch,
        target_oid,
        oid: oid.into(),
        parents,
    })
}

/// Git 还原已删除的文件时会直接覆盖同名的忽略文件，普通 status 看不到它们。
pub(super) fn protect_ignored(repo: &Path, oid: &str, parent: &str) -> GitResult<()> {
    // 禁用重命名检测，让改名前需要重新写入的旧路径也以新增文件出现。
    let restored = utf8(git(
        repo,
        &[
            "diff",
            "--no-renames",
            "--name-only",
            "--diff-filter=AMT",
            "-z",
            oid,
            parent,
            "--",
        ],
    )?)?;
    if restored.is_empty() {
        return Ok(());
    }
    let ignored = utf8(git(
        repo,
        &[
            "ls-files",
            "--others",
            "--ignored",
            "--exclude-standard",
            "--directory",
            "--no-empty-directory",
            "-z",
        ],
    )?)?;
    if ignored.is_empty() {
        return Ok(());
    }
    // 在不区分大小写的卷上，恢复 Settings 也会覆盖本地的 settings。
    let (ignored, restored) = if git_line(
        repo,
        &[
            "config",
            "--bool",
            "--default=false",
            "--get",
            "core.ignoreCase",
        ],
    )? == "true"
    {
        (ignored.to_lowercase(), restored.to_lowercase())
    } else {
        (ignored, restored)
    };
    let ignored: HashSet<_> = ignored.split_terminator('\0').map(Path::new).collect();
    let restored: HashSet<_> = restored.split_terminator('\0').map(Path::new).collect();
    // 同时检查目录替换为文件、文件替换为目录这两种路径冲突。
    if restored
        .iter()
        .any(|p| p.ancestors().any(|a| ignored.contains(a)))
        || ignored
            .iter()
            .any(|p| p.ancestors().any(|a| restored.contains(a)))
    {
        return Err("撤销提交可能覆盖被忽略的文件，请先另行保存。".into());
    }
    Ok(())
}

fn pending_or_error(repo: &Path, oid: &str, error: String) -> GitResult<GitRevertResult> {
    if operation(repo)?.and_then(|op| op.revert_head).as_deref() != Some(oid) {
        return Err(error);
    }
    let conflicted = changes(repo)?.iter().any(|file| file.conflicted);
    Ok(GitRevertResult {
        outcome: if conflicted { "conflicts" } else { "pending" },
        commit_id: None,
        warning: (!conflicted).then_some(error),
    })
}

/// 只执行一次反向应用，随后走正常提交检查，失败时 Git 保留 REVERT_HEAD 供恢复。
pub(super) fn revert(
    repo: &Path,
    confirmed: &GitRevertPreview,
    parent_index: usize,
) -> GitResult<GitRevertResult> {
    let current = preview(repo, &confirmed.oid)?;
    if &current != confirmed {
        return Err(PREVIEW_CHANGED.into());
    }
    if parent_index >= current.parents.len().max(1) {
        return Err("所选父提交不存在，请重新选择。".into());
    }
    if let Some(parent) = current.parents.get(parent_index) {
        protect_ignored(repo, &current.oid, parent)?;
    }
    let mut args = vec![
        "revert",
        "--no-commit",
        "--no-edit",
        "--no-rerere-autoupdate",
    ];
    // 历史比较从零计数，Git 主线父提交从一计数。
    let mainline = (parent_index + 1).to_string();
    if current.parents.len() > 1 {
        args.extend(["-m", &mainline]);
    }
    args.extend(["--", &current.oid]);
    // 忽略文件扫描可能耗时，临近写入时重新核验期间发生的外部操作。
    let (branch, head) = clean_target(repo)?;
    if branch != current.target_branch || head != current.target_oid {
        return Err(PREVIEW_CHANGED.into());
    }
    if let Err(error) = git(repo, &args) {
        return pending_or_error(repo, &current.oid, error);
    }
    finish(
        repo,
        &current.target_oid,
        &current.oid,
        &current.target_ref,
        false,
    )
}

/// 重新核验单次操作，拒绝继续或中止已被外部工具替换的操作和多步序列。
pub(super) fn finish(
    repo: &Path,
    expected_head: &str,
    expected_revert_head: &str,
    expected_ref: &str,
    abort: bool,
) -> GitResult<GitRevertResult> {
    let op = operation(repo)?.ok_or(STATE_CHANGED)?;
    if op.revert_head.as_deref() != Some(expected_revert_head)
        || op.head != expected_head
        || expected_ref.strip_prefix("refs/heads/") != Some(local_branch(repo)?.as_str())
    {
        return Err(STATE_CHANGED.into());
    }
    let (action, outcome) = if abort {
        ("--abort", "aborted")
    } else {
        let files = changes(repo)?;
        if files.iter().any(|file| file.conflicted) {
            return Err("仍有未解决的冲突，请解决并暂存所有冲突文件。".into());
        }
        if files
            .iter()
            .any(|file| !matches!(file.status_worktree.as_str(), " " | "?"))
        {
            return Err("仍有未暂存的文件修改，请暂存或处理后再继续撤销。".into());
        }
        if files
            .iter()
            .any(|file| !matches!(file.status_index.as_str(), " " | "?"))
        {
            ("--continue", "reverted")
        } else {
            // 已抵消的提交或解决冲突后与 HEAD 一致，只清理本次操作状态，不重置文件。
            ("--quit", "empty")
        }
    };
    let output = command(repo)
        .env("GIT_EDITOR", "true")
        .args(["-c", "commit.cleanup=strip", "revert", action])
        .output()
        .map_err(|error| format!("无法运行 Git，请确认已安装 Git：{error}"))?;
    let result = checked(output);
    let head = head_oid(repo)?.ok_or(STATE_CHANGED)?;
    if action == "--continue" && head == expected_head {
        return pending_or_error(
            repo,
            expected_revert_head,
            result.err().unwrap_or_else(|| STATE_CHANGED.into()),
        );
    }
    if operation(repo)?.is_some() || (action != "--continue" && head != expected_head) {
        result?;
        return Err(STATE_CHANGED.into());
    }
    Ok(GitRevertResult {
        outcome,
        commit_id: (action == "--continue").then_some(head),
        warning: result.err(),
    })
}

/// 固定当前工作区和目标提交的预览，不改动工作区或索引。
#[tauri::command]
pub async fn git_revert_preview(repo_path: String, oid: String) -> GitResult<GitRevertPreview> {
    blocking(move || with_repository(&repo_path, |repo| preview(repo, &oid))).await
}

/// 在公共仓库锁内复核预览并撤销指定提交。
#[tauri::command]
pub async fn git_revert(
    repo_path: String,
    preview: GitRevertPreview,
    parent_index: usize,
) -> GitResult<GitRevertResult> {
    blocking(move || with_repository(&repo_path, |repo| revert(repo, &preview, parent_index))).await
}

/// 解决并暂存冲突后，继续本次撤销。
#[tauri::command]
pub async fn git_revert_continue(
    repo_path: String,
    expected_head: String,
    expected_revert_head: String,
    expected_ref: String,
) -> GitResult<GitRevertResult> {
    blocking(move || {
        with_repository(&repo_path, |repo| {
            finish(
                repo,
                &expected_head,
                &expected_revert_head,
                &expected_ref,
                false,
            )
        })
    })
    .await
}

/// 使用 Git 原生中止操作，保留 Git 对工作区内容的保护检查。
#[tauri::command]
pub async fn git_revert_abort(
    repo_path: String,
    expected_head: String,
    expected_revert_head: String,
    expected_ref: String,
) -> GitResult<GitRevertResult> {
    blocking(move || {
        with_repository(&repo_path, |repo| {
            finish(
                repo,
                &expected_head,
                &expected_revert_head,
                &expected_ref,
                true,
            )
        })
    })
    .await
}
