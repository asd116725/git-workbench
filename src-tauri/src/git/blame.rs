use super::*;

/// 行归属使用 Diff 生成时的提交及仓库路径，本地版本另传当时的文本。
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBlameSource {
    revision: Option<String>,
    path: String,
    use_contents: bool,
}

impl GitBlameSource {
    pub(super) fn new(revision: Option<&str>, path: &str, use_contents: bool) -> Self {
        Self {
            revision: revision.map(str::to_owned),
            path: path.to_owned(),
            use_contents,
        }
    }
}

#[derive(Debug, Serialize)]
pub(super) struct GitBlame {
    pub original: Option<GitBlameSource>,
    pub modified: Option<GitBlameSource>,
}

/// Git 归属到的原始提交，时间戳以 Unix 秒表示。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBlameCommit {
    oid: String,
    author_name: String,
    authored_at: i64,
    subject: String,
}

fn run_blame_git(repo: &Path, args: &[&str], contents: Option<&str>) -> GitResult<Vec<u8>> {
    let mut command = command(repo);
    command
        .env("LC_ALL", "C")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_NO_LAZY_FETCH", "1");
    if let Some(contents) = contents {
        return command_with_input(command, args, contents.as_bytes());
    }
    let output = command
        .args(args)
        .output()
        .map_err(|error| format!("无法运行 Git，请确认已安装 Git：{error}"))?;
    checked(output)
}

fn ensure_no_merge_head(path: &Path) -> GitResult<()> {
    if path
        .try_exists()
        .map_err(|error| format!("无法读取 Git 合并状态：{error}"))?
    {
        return Err("合并尚未完成，无法按 Diff 快照查询本地行归属。".into());
    }
    Ok(())
}

fn parse_blame(
    output: &[u8],
    line_number: usize,
    expected_line: Option<&str>,
) -> GitResult<Option<GitBlameCommit>> {
    let output = String::from_utf8_lossy(output);
    let mut lines = output.lines();
    let mut header = lines
        .next()
        .ok_or("Git 没有返回该行的归属。")?
        .split_whitespace();
    let oid = header
        .next()
        .filter(|oid| is_full_oid(oid))
        .ok_or("Git 行归属缺少提交 ID。")?;
    if header.nth(1).and_then(|line| line.parse().ok()) != Some(line_number) {
        return Err("Git 行归属的行号与 Diff 不一致。".into());
    }

    let mut author_name = None;
    let mut authored_at = None;
    let mut subject = None;
    for line in lines {
        if let Some(code_line) = line.strip_prefix('\t') {
            // Git 可能把传给 --contents 的文本按属性转换成不同的入库内容。
            if expected_line.is_some_and(|expected| {
                code_line != expected.strip_suffix('\r').unwrap_or(expected)
            }) {
                return Err("Git 返回的文本与 Diff 版本不一致。".into());
            }
            if oid.bytes().all(|byte| byte == b'0') {
                return Ok(None);
            }
            return Ok(Some(GitBlameCommit {
                oid: oid.into(),
                author_name: author_name.ok_or("Git 行归属缺少作者。")?,
                authored_at: authored_at.ok_or("Git 行归属缺少作者时间。")?,
                subject: subject.ok_or("Git 行归属缺少提交标题。")?,
            }));
        }
        if let Some(author) = line.strip_prefix("author ") {
            author_name = Some(author.to_owned());
        } else if let Some(timestamp) = line.strip_prefix("author-time ") {
            authored_at = timestamp.parse().ok();
        } else if let Some(summary) = line.strip_prefix("summary ") {
            subject = Some(summary.to_owned());
        }
    }
    Err("Git 行归属记录不完整。".into())
}

fn blame_line(
    repo: &Path,
    source: GitBlameSource,
    line_number: usize,
    contents: Option<&str>,
) -> GitResult<Option<GitBlameCommit>> {
    let GitBlameSource {
        revision,
        path,
        use_contents,
    } = source;
    validate_relative_path(&path)?;
    if path.contains('\0') {
        return Err("Git 行归属的路径无效。".into());
    }
    if line_number == 0 || line_number > i32::MAX as usize {
        return Err("Git 行归属的行号无效。".into());
    }
    if contents.is_some_and(|text| text.len() as u64 > MAX_DIFF_BYTES || text.contains('\0')) {
        return Err("Git 行归属需要不超过 2 MiB 的文本。".into());
    }
    let contents = if use_contents {
        Some(contents.ok_or("获取 Git 行归属需要 Diff 快照内容。")?)
    } else {
        None
    };
    let expected_line = contents
        .map(|text| {
            text.split_terminator('\n')
                .nth(line_number - 1)
                .ok_or("该行不存在于 Diff 快照中。")
        })
        .transpose()?;
    let revision = match revision.as_deref() {
        Some(revision) if is_full_oid(revision) => revision,
        None if use_contents => return Ok(None),
        _ => return Err("Git 行归属必须使用完整提交 ID。".into()),
    };

    let merge_head = if use_contents {
        let commit = format!("{revision}^{{commit}}");
        let entry = run_blame_git(repo, &["ls-tree", "-z", &commit, "--", &path], None)?;
        if entry.is_empty() || entry.starts_with(b"040000 ") || entry.starts_with(b"160000 ") {
            return Ok(None);
        }
        // 即使显式传入基准提交，Git 仍会让实时合并父提交参与 --contents 归属。
        let merge_head = merge::git_path(repo, "MERGE_HEAD")?;
        ensure_no_merge_head(&merge_head)?;
        Some(merge_head)
    } else {
        None
    };

    let range = format!("{line_number},{line_number}");
    let mut args = vec![
        "blame",
        "--no-textconv",
        "--encoding=UTF-8",
        "--line-porcelain",
        "-L",
        &range,
    ];
    if use_contents {
        args.extend(["--contents", "-"]);
    }
    let revision_index = args.len();
    args.extend([revision, "--", &path]);
    let output = match run_blame_git(repo, &args, contents) {
        Err(error)
            if use_contents
                && error.contains("cannot use --contents with final commit object name") =>
        {
            // 旧 Git 只能以当前 HEAD 作为 --contents 基准，切换提交后跳过该快照。
            if head_oid(repo)?.as_deref() != Some(revision) {
                return Err("当前 Git 版本无法查询已切换的 Diff 快照。".into());
            }
            args.remove(revision_index);
            let output = run_blame_git(repo, &args, contents)?;
            if head_oid(repo)?.as_deref() != Some(revision) {
                return Err("查询期间 HEAD 已变化，请刷新 Diff。".into());
            }
            output
        }
        result => result?,
    };
    if let Some(path) = merge_head.as_deref() {
        ensure_no_merge_head(path)?;
    }
    parse_blame(&output, line_number, expected_line)
}

/// 查询 Diff 中一行的提交归属，明确未提交的行返回空值。
#[tauri::command]
pub async fn git_blame_line(
    repo_path: String,
    source: GitBlameSource,
    line_number: usize,
    contents: Option<String>,
) -> GitResult<Option<GitBlameCommit>> {
    blocking(move || {
        blame_line(
            &repository_root(&repo_path)?,
            source,
            line_number,
            contents.as_deref(),
        )
    })
    .await
}
