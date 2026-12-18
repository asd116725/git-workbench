use super::*;

const CHANGED: &str = "分支、提交或上游已变化，请刷新历史后重新确认。";
const NO_UPSTREAM: &str = "无法确认远程上游，请检查跟踪配置并获取最新状态。";
const NOT_LOCAL: &str = "该提交已包含在上游分支中，不能撤回到暂存区。";
const INVALID: &str = "仅支持撤回最新的普通提交，或恢复与其反向提交完全抵消的原提交。";

/// 单条撤回时 oid 等于 target_oid，成对恢复时 oid 是 target_oid 的直接父提交。
#[derive(Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitUncommitPreview {
    pub target_ref: String,
    pub target_branch: String,
    pub target_oid: String,
    pub oid: String,
    pub base_oid: String,
    pub upstream_ref: String,
    pub upstream_oid: String,
    pub upstream_remote: String,
    pub upstream_branch: String,
}

/// 分支移动成功后，即使刷新或发布索引出现问题也不得重复撤回。
#[derive(Debug, Serialize)]
pub struct GitUncommitResult {
    pub message: String,
    pub warning: Option<String>,
}

fn tree(repo: &Path, oid: &str) -> GitResult<String> {
    git_line(repo, &["rev-parse", "--verify", &format!("{oid}^{{tree}}")])
}

/// 必须同时满足 Git 的原提交标记、相邻单父关系、整棵目录树复原，不能只看 Revert 标题。
pub(super) fn recovery_oid(repo: &Path, head: &str) -> GitResult<Option<String>> {
    let tip = history::commit_record(repo, head)?;
    Ok(recovery_source(repo, &tip)?.map(|record| record.summary.oid))
}

fn recovery_source(
    repo: &Path,
    tip: &history::CommitRecord,
) -> GitResult<Option<history::CommitRecord>> {
    let [original] = tip.summary.parents.as_slice() else {
        return Ok(None);
    };
    let marker = format!("This reverts commit {original}.");
    if !tip.message.lines().any(|line| line == marker)
        && !references_short_oid(repo, &tip.message, original)?
    {
        return Ok(None);
    }
    let previous = history::commit_record(repo, original)?;
    let [base] = previous.summary.parents.as_slice() else {
        return Ok(None);
    };
    let before = tree(repo, base)?;
    Ok(
        (tree(repo, &tip.summary.oid)? == before && tree(repo, original)? != before)
            .then_some(previous),
    )
}

/// Git 的 revert.reference 格式使用短哈希和括号说明，只有仍能唯一解析时才认作配对。
fn references_short_oid(repo: &Path, message: &str, original: &str) -> GitResult<bool> {
    for line in message.lines() {
        if let Some((short, _)) = line
            .strip_prefix("This reverts commit ")
            .and_then(|s| s.strip_suffix(")."))
            .and_then(|s| s.split_once(" ("))
            && short.len() >= 4
            && original.starts_with(short)
            && git_line(repo, &["rev-parse", &format!("--disambiguate={short}")])? == original
        {
            return Ok(true);
        }
    }
    Ok(false)
}

/// 仅使用本地快照预览，联网核验由确认动作负责。所有引用都由当前工作区重新推导。
pub(super) fn preview(
    repo: &Path,
    oid: &str,
    expected_head: &str,
) -> GitResult<GitUncommitPreview> {
    prepare(repo, oid, expected_head).map(|(plan, _)| plan)
}

/// 从同一次读取中保留原始提交信息，避免在移动分支后重新查找提交。
fn prepare(repo: &Path, oid: &str, expected_head: &str) -> GitResult<(GitUncommitPreview, String)> {
    let (target_branch, target_oid) = revert::clean_target(repo)?;
    if target_oid != expected_head {
        return Err(CHANGED.into());
    }
    let status = remote::remote_status(repo)?;
    let upstream_remote = status
        .upstream_remote
        .filter(|name| name != "." && status.remotes.contains(name))
        .ok_or(NO_UPSTREAM)?;
    let upstream_branch = status.upstream_branch.ok_or(NO_UPSTREAM)?;
    let upstream_ref = status.upstream_ref.ok_or(NO_UPSTREAM)?;
    let upstream_oid = git_line(repo, &["rev-parse", "--verify", &upstream_ref])?;
    if !is_full_oid(&upstream_oid) {
        return Err(NO_UPSTREAM.into());
    }

    let tip = history::commit_record(repo, &target_oid)?;
    if merge::is_ancestor(repo, &target_oid, &upstream_oid)? {
        return Err(NOT_LOCAL.into());
    }
    let record = match recovery_source(repo, &tip)? {
        Some(original) if !merge::is_ancestor(repo, &original.summary.oid, &upstream_oid)? => {
            original
        }
        _ => tip,
    };
    if oid != record.summary.oid {
        return Err(INVALID.into());
    }
    let [base] = record.summary.parents.as_slice() else {
        return Err(INVALID.into());
    };
    // 浅历史分叉时无法排除目标已存在于上游缺失的祖先中。
    if git_line(repo, &["rev-parse", "--is-shallow-repository"])? == "true"
        && !merge::is_ancestor(repo, &upstream_oid, base)?
    {
        return Err("浅克隆缺少上游历史，无法确认该提交是否已推送。".into());
    }
    if oid == target_oid && tree(repo, oid)? == tree(repo, base)? {
        return Err("此提交没有可以恢复到暂存区的更改。".into());
    }
    let plan = GitUncommitPreview {
        target_ref: format!("refs/heads/{target_branch}"),
        target_branch,
        target_oid,
        oid: record.summary.oid,
        base_oid: base.clone(),
        upstream_ref,
        upstream_oid,
        upstream_remote,
        upstream_branch,
    };
    Ok((plan, record.message))
}

/// 与软重置一样仅移动分支，在同一引用事务中核对旧值和上游，并保留 ORIG_HEAD。
fn move_branch(repo: &Path, plan: &GitUncommitPreview) -> GitResult<()> {
    if remote::current_branch(repo)?.as_deref() != Some(&plan.target_branch) {
        return Err(CHANGED.into());
    }
    let edits = format!(
        "verify {} {}\nupdate {} {} {}\nupdate ORIG_HEAD {}\n",
        plan.upstream_ref,
        plan.upstream_oid,
        plan.target_ref,
        plan.base_oid,
        plan.target_oid,
        plan.target_oid,
    );
    git_with_input(
        repo,
        &[
            "update-ref",
            "--no-deref",
            "-m",
            "git-workbench: uncommit",
            "--stdin",
        ],
        edits.as_bytes(),
    )?;
    Ok(())
}

/// 成对恢复必须先把原提交的内容放回工作区和索引，直接软重置两条会得到空差异。
pub(super) fn uncommit(
    repo: &Path,
    confirmed: &GitUncommitPreview,
) -> GitResult<GitUncommitResult> {
    let plan = preview(repo, &confirmed.oid, &confirmed.target_oid)?;
    if &plan != confirmed {
        return Err(CHANGED.into());
    }
    remote::verify_upstream_tip(
        repo,
        &plan.upstream_remote,
        &plan.upstream_branch,
        &plan.upstream_oid,
    )?;
    let pair = plan.oid != plan.target_oid;
    if pair {
        revert::protect_ignored(repo, &plan.target_oid, &plan.oid)?;
    }

    // 网络等待期间可能发生外部提交或暂存。持有工作区索引锁后再次确认。
    let index = IndexTransaction::new(repo)?;
    let (current, message) = prepare(repo, &plan.oid, &plan.target_oid)?;
    if current != plan {
        return Err(CHANGED.into());
    }
    let mut result = GitUncommitResult {
        message,
        warning: None,
    };
    if !pair {
        move_branch(repo, &plan)?;
        return Ok(result);
    }

    let checkout =
        |from: &str, to: &str| index.run(repo, &["read-tree", "-u", "-m", from, to], &[]);
    // 双树检出会拒绝覆盖本地改动。磁盘或过滤器失败时，个别路径可能已经写出。
    index.run(repo, &["update-index", "--refresh"], &[])?;
    checkout(&plan.target_oid, &plan.oid)
        .map_err(|error| format!("未撤回提交，部分文件可能已恢复，请检查本地更改。\n{error}"))?;
    if let Err(error) = move_branch(repo, &plan) {
        // 引用锁或 hook 拒绝更新时保留原索引，逆向双树检出不会强制覆盖并发编辑。
        if checkout(&plan.oid, &plan.target_oid).is_err() {
            return Err(format!(
                "未撤回提交，工作区未能完全还原，请检查本地更改。\n{error}"
            ));
        }
        return Err(error);
    }
    if let Err(error) = index.publish() {
        result.warning = Some(format!(
            "已撤回提交，但无法写入暂存区，请检查本地更改。\n{error}"
        ));
    }
    Ok(result)
}

/// 固定实际分支、待恢复的提交及上游快照。
#[tauri::command]
pub async fn git_uncommit_preview(
    repo_path: String,
    oid: String,
    expected_head: String,
) -> GitResult<GitUncommitPreview> {
    blocking(move || with_repository(&repo_path, |repo| preview(repo, &oid, &expected_head))).await
}

/// 在仓库锁内完成单条撤回或配对恢复，不向远端写入。
#[tauri::command]
pub async fn git_uncommit(
    repo_path: String,
    preview: GitUncommitPreview,
) -> GitResult<GitUncommitResult> {
    blocking(move || with_repository(&repo_path, |repo| uncommit(repo, &preview))).await
}
