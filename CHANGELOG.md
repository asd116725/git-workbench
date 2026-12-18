# Changelog

**English** | [简体中文](CHANGELOG.zh-CN.md)

Versions use `major.minor.patch`, with a `v` prefix for Git tags. The `0.1.x` series consisted of prereleases; `1.0.0` was the first stable release.

## [Unreleased]

## [1.22.1] - 2026-12-18

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.22.1/CHANGELOG.zh-CN.md#1221---2026-12-18)

- In History, right-click the latest unpushed, single-parent commit and choose **Undo and stage changes…**. Its changes return to staging without creating another commit. The original message fills an empty draft.
- If the two latest unpushed commits are an original commit and its exact revert, right-click either one and choose **Stage original changes…** to remove both from the branch and stage the original changes.
- The app verifies the remote upstream before undoing local commits. To preserve history, use **Create revert commit…** or **Revert merge…**.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/v1.22.1/docs/installation.md).

## [1.21.0] - 2026-12-17

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.21.0/CHANGELOG.zh-CN.md#1210---2026-12-17)

- Right-click a commit in History to revert it on the current branch, even if it has already been pushed. Git creates a new local commit and keeps the original history. You decide when to push.
- Review the original changes before confirming. For a merge commit, choose which parent to keep as the mainline and see the changes relative to that parent.
- If a single-commit revert encounters conflicts, resolve them in your editor and stage the files in **Local changes**. Continue or abort the revert in the app.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/v1.21.0/docs/installation.md).

## [1.20.0] - 2026-12-02

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.20.0/CHANGELOG.zh-CN.md#1200---2026-12-02)

- Hover over a line in a text diff to see the author, relative time, and subject of the last commit that changed it. This works in Local Changes and Commit History, in both inline and side-by-side views.
- New and edited local lines without a commit show “Not committed yet.” When space is limited, the details appear beside the line so the code stays visible.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/v1.20.0/docs/installation.md).

## [1.19.0] - 2026-11-30

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.19.0/CHANGELOG.zh-CN.md#1190---2026-11-30)

- Sync from the status bar next to the branch name. See incoming and outgoing commit counts, fetch the tracked remote, and pull or push as needed. Diverged branches require merge confirmation. Conflicts pause the push.
- Keep working in other repositories during a sync or commit. Progress stays with the originating worktree, and linked worktrees in the same repository remain available for reading.
- Check the selected ref when returning to Commit History and refresh the list if new commits are available. Keep the active filter and the selected commit when it still appears in the results.
- Check the index before committing without scanning untracked files. Show Git hook and refresh progress separately.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/v1.19.0/docs/installation.md).

## [1.18.0] - 2026-11-25

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.18.0/CHANGELOG.zh-CN.md#1180---2026-11-25)

- Push in the background while staging, committing, or switching branches in another repository. The sidebar shows which worktree is pushing, and the completion notice identifies its repository and branch without changing the selected worktree.
- View cached content in linked worktrees while their repository is pushing. Git writes and shared-state reads resume after the push, when the active worktree is refreshed.
- Verify the source worktree, branch, and destination when a queued push enters the repository lock.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/v1.18.0/docs/installation.md).

## [1.17.0] - 2026-11-24

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.17.0/CHANGELOG.zh-CN.md#1170---2026-11-24)

- Open an integrated terminal in a worktree. Create multiple shell tabs, switch terminal themes, and restore tab directories, order, and selection after restarting.
- Switch branches locally by default. Use **Switch and update** to fetch and fast-forward from the remote upstream. Background fetch can update incoming counts without holding up local branch switching.
- Delete linked worktrees or clean up individual stale entries from the sidebar. Deletion preserves local branches and checks for uncommitted changes. The confirmation identifies the directory and explains how ignored files are handled.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/v1.17.0/docs/installation.md).

## [1.16.0] - 2026-11-19

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.16.0/CHANGELOG.zh-CN.md#1160---2026-11-19)

- Remove a repository from the sidebar using **⋯ → Remove from list…**. Local files, linked worktrees, Git history, and uncommitted changes stay on disk. Use **Open repository** to add it again.
- Copy complete error and auto-refresh logs or view them in a full-window panel with word wrap. Background refreshes keep the log you are reading open.
- Generate AI commit messages from larger staged diffs. When an input exceeds a limit, the dialog identifies the source and shows its actual size and limit.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/v1.16.0/docs/installation.md).

## [1.15.0] - 2026-11-17

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.15.0/CHANGELOG.zh-CN.md#1150---2026-11-17)

- Inspect conflicted files in a read-only view with highlighted conflict blocks, actual line numbers, and navigation between conflicts. Compare Git's ours and theirs versions side by side or inline; resolve and stage the file using an external editor.
- Open a worktree's more-actions menu to copy its folder path, open the folder, or customize its display name.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

## [1.14.0] - 2026-11-17

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.14.0/CHANGELOG.zh-CN.md#1140---2026-11-17)

- Check the active worktree's remotes when opened and roughly every minute while the window is focused and idle. Update incoming and outgoing commit counts from fetched refs without changing files or merging automatically; warn when a check fails and counts may be stale.
- Guide diverged branches to merge their upstream before pushing, or pull when only the remote has new commits. Fetch remains available for an immediate update; its button does not guess the number of commits not yet fetched.
- Before pushing a tracked branch, check the actual push destination. Stop with recovery guidance if the destination has commits not integrated locally, including when fetch and push URLs differ.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

## [1.13.0] - 2026-11-12

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.13.0/CHANGELOG.zh-CN.md#1130---2026-11-12)

- Select an image in Commit History or Local Changes to preview it. Modified images appear side by side, additions show the new version, and deletions show the previous version.
- Supports PNG, JPEG, GIF, WebP, BMP, ICO, and SVG, up to 8 MiB per version. SVG previews can switch to source diff when the source fits the text diff limit.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

## [1.12.0] - 2026-11-11

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.12.0/CHANGELOG.zh-CN.md#1120---2026-11-11)

- Move the repository sidebar to either side from its menu using **Move to right panel** or **Move to left panel**. The file list and diff keep their reading order.
- Collapse the sidebar into a 44px rail using the panel icon. Expand it from the rail, which also keeps Settings and Open repository within reach.
- Remember sidebar position, visibility, and expanded width across restarts. Switching layouts keeps the current workspace, repository tree, and commit draft. **Reset layout** restores the default left sidebar.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

## [1.11.0] - 2026-11-10

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/v1.11.0/CHANGELOG.zh-CN.md#1110---2026-11-10)

- AI commit messages now default to **Concise**. Generate a short title and add up to three bullets when needed. **Detailed (Skill)** keeps the existing Skill-based format.
- The dialog remembers your mode. Select a different mode and choose **Generate again** to update the candidate. Both modes check repository commit rules before showing a candidate.

The macOS Apple Silicon (arm64) installer uses ad-hoc signing and has not been notarized by Apple. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

## [1.10.1] - 2026-11-06

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#1101---2026-11-06)

- Validate AI-generated commit messages against supported static commitlint rules before returning a candidate. Resolve inherited rules in order and preserve local overrides and disabled rules.
- Wrap long body and footer lines using the repository's limits and UTF-16 character counts. Preserve text, code identifiers, paths, URLs, and breaking-change markers; reject titles or tokens that cannot be safely shortened or wrapped.
- Check supported title, type, scope, subject, and blank-line constraints. Keep drafts when validation fails, and explicitly report dynamic configurations, custom plugins, ambiguous configuration scopes, or unsupported rules instead of treating them as validated.

Local macOS Apple Silicon (arm64) build. The application uses ad-hoc signing and is not Apple-notarized.

## [1.10.0] - 2026-11-05

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#1100---2026-11-05)

- Customize project, main-worktree, and linked-worktree display names in a compact dialog. Names are saved on the current device without changing repository paths or Git branches; choose **Reset name**, then **Save** to restore the default.
- Reorder projects and worktrees with sidebar drag handles, or focus a handle and press `↑` / `↓`. Worktrees move only within their own project, including the main worktree.
- Remember names and ordering across refreshes and app restarts. Newly opened projects and newly discovered worktrees append to the end of their respective lists, preserving the existing order.
- Keep repository selection, expanded groups, diffs, and commit drafts while sorting. Provide insertion indicators, edge scrolling, cancellation, and English, Simplified Chinese, and Traditional Chinese labels.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.10.0_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.9.0] - 2026-11-04

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#190---2026-11-04)

- Discard unstaged changes for a single file or the current worktree's entire Unstaged group, with a concise confirmation and controls independent of file selection and staging.
- Restore tracked files to their index versions while preserving staged changes. Include new, untracked files by default and move them to the system Trash; the batch confirmation can exclude them.
- Recheck the branch, index, and selected file contents before applying a confirmation. If they change, ask for a fresh preview. Report partial failures and allow retrying remaining changes; ongoing Git operations, conflicts, submodules, and directory replacements require separate handling.
- Support tree and list views, light and dark themes, and English, Simplified Chinese, and Traditional Chinese.

Tracked unstaged content discarded by this operation cannot be recovered through Git. Review the confirmation before proceeding.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.9.0_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.8.3] - 2026-11-04

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#183---2026-11-04)

- Make the merge confirmation summary compact and more prominent: show source → target, the current-branch label, and incoming commit count on the first line, with merge strategy and potential conflicts on the second.
- Give the branch list more space while keeping confirmation actions visible. Preserve loading, retry, fast-forward, and already-up-to-date states, and handle long branch names and narrow windows.
- Match both light and dark themes and provide corresponding English and Traditional Chinese translations. Existing merge execution and confirmation safeguards are unchanged.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.8.3_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.8.2] - 2026-11-04

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#182---2026-11-04)

- Include standard commitlint configuration files from tracked subdirectories and Rush's `common/autoinstallers/rush-commitlint/` directory when collecting AI commit-message rules.
- Read local files and installed configuration packages referenced by literal `extends` arrays, so inherited constraints such as body line length are available alongside local overrides. Prefer index versions and do not execute configuration scripts or install dependencies.
- Preserve rule-size limits, handle cyclic references, and exclude external directory links. Add regression coverage and document the supported configuration scope.

Rules guide AI generation; this update does not add deterministic validation or automatic wrapping of generated messages. Review the candidate and let the repository's normal commit checks validate it.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.8.2_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.8.1] - 2026-11-03

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#181---2026-11-03)

- Generate AI commit messages in the selected interface language: English, Simplified Chinese, or Traditional Chinese. Each generation or regeneration reads the current selection without translating existing drafts or candidates.
- Accept English Conventional Commit subjects and give the selected language precedence over language examples in the existing Skill and repository rules. Continue to verify staged content before applying a candidate.
- Update the AI dialog, README, and usage guides to explain how the output language is selected.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.8.1_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.8.0] - 2026-11-03

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#180---2026-11-03)

- Add **Light**, **Dark**, and **System** appearance choices to settings. Apply changes immediately and remember them independently of layout preferences; existing installations keep the familiar dark appearance.
- Extend the light palette to repository groups, worktrees, history, inputs, dialogs, and notifications. Add One Light-derived code highlighting with readable text and soft red/green diff backgrounds.
- Synchronize the native window theme and background, restoring the saved appearance before showing the main window. System mode follows the effective system appearance.
- Preserve the active worktree, commit draft, and diff models while switching themes. Resetting the layout leaves the appearance choice intact.
- Provide Simplified Chinese, Traditional Chinese, and English labels, update the usage guide, and bundle the light theme's attribution and MIT license.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.8.0_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.7.1] - 2026-11-02

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#171---2026-11-02)

- Separate repository expansion from selection: the arrow only expands or collapses the worktree list, while repository names and worktree rows select the operation target without changing expanded states. Support Enter and Space on the arrow.
- Give projects distinct bordered groups with folder icons and worktree counts. Distinguish main and linked worktrees with icons and a **Linked** label; mark the active worktree in blue with **Current**, and retain a current-project hint when collapsed.
- Adjust the sidebar between 240 and 360 px, preserve synchronization counts in narrow layouts, and provide matching Simplified Chinese, Traditional Chinese, and English labels. Update the sidebar usage guide.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.7.1_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.7.0] - 2026-11-02

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#170---2026-11-02)

- Generate Chinese Conventional Commit messages from staged changes with DeepSeek, using the existing `staged-commit-message-zh` rules. Preview and edit the candidate, then explicitly apply it to the commit draft; generation never commits or pushes.
- Read `DEEPSEEK_API_KEY` only in the native process, with a login-shell fallback for macOS Finder/Dock launches. Keep credentials out of the frontend, preferences, and release bundle. Include a Skill fallback for machines without the local installation.
- Preserve existing drafts during generation, cancellation, retries, and failures. Check the actual index, HEAD, and branch before applying results; reject outdated results and isolate requests between worktrees.
- Explain missing credentials, API failures, and oversized input without silently truncating staged changes. Keep manual commits available, and provide Simplified Chinese, Traditional Chinese, and English interface messages.
- Refresh the application icon with the selected Git merge artwork and synchronized platform assets.

AI generation sends staged changes and necessary repository context to DeepSeek and requires a configured account and network access. See the [AI usage guide](https://github.com/asd116725/git-workbench/blob/main/docs/user-manual.md#ai-generated-commit-messages-170).

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.7.0_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.6.2] - 2026-11-02

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#162---2026-11-02)

- After switching branches, check the configured remote upstream and pull fast-forward updates automatically, including commits not previously fetched. Preserve the completed switch and show a warning if synchronization fails.
- Show incoming commit counts beside Pull, alongside the existing outgoing counts. Hide counts when zero, unknown, or without an upstream.
- Preserve local changes and reject diverged history without automatic rebasing or stashing. Provide switching progress and incoming-count messages in Simplified Chinese, Traditional Chinese, and English.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.6.2_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.6.1] - 2026-10-30

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#161---2026-10-30)

- Show **Publish branch** when the current branch has no upstream, and hide the outgoing commit count until upstream tracking is configured.
- Stop counting a branch's full commit history as outgoing when it has no comparison ref. Keep the existing ahead count for tracked branches, relative to their locally fetched upstream refs.
- Warn when commits reach the remote but upstream tracking cannot be saved during first publication, instead of reporting the entire operation as successful.
- Provide the publication action and explanations in Simplified Chinese, Traditional Chinese, and English, while preserving the existing remote selection and first-push tracking flow.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.6.1_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.6.0] - 2026-10-29

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#160---2026-10-29)

- Mark commits not yet contained in the selected local branch's upstream with a green arrow and an “Unpushed” badge in history. Preserve the correct markers across search, pagination, and upstream updates using locally fetched refs.
- Determine outgoing commits by Git reachability, including merge commits, and retain the existing commit and merge icons, selection styling, and historical diffs. Hide markers when the branch has no upstream, the upstream is unavailable, or a remote branch or detached HEAD is selected.
- Provide Simplified Chinese, Traditional Chinese, and English explanations, and keep badges visible in narrow commit lists. Reading history does not fetch or modify the repository.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md). Browser interface flows and real temporary Git repositories have been tested; native-window interaction remains pending verification.

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.6.0_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.5.0] - 2026-10-29

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#150---2026-10-29)

- Show each worktree's incoming and outgoing commit counts beside its branch in the repository sidebar, with upstream details on hover and support for narrow sidebars.
- Compare each branch with its own upstream, including worktree-specific and conditional Git configuration. Counts use locally fetched refs; displaying them does not trigger a fetch. Hide numbers when synchronized, without an upstream, or unknown, and clear stale counts when refresh fails.
- Keep complete counts and truncated branch names in narrow sidebars, and provide synchronization explanations in Simplified Chinese, Traditional Chinese, and English. Explanatory tooltips do not block clicks on adjacent worktrees.
- Remove the duplicate branch name and shortcut hint below the commit button.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md). Browser interface flows and real temporary Git repositories have been tested; native-window interaction remains pending verification.

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.5.0_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.4.0] - 2026-10-28

**English** | [简体中文](https://github.com/asd116725/git-workbench/blob/main/CHANGELOG.zh-CN.md#140---2026-10-28)

- Show incoming and outgoing commit counts next to local branches in the branch list, relative to each branch's upstream. Counts use locally fetched refs and do not trigger a fetch.
- Add Simplified Chinese, Traditional Chinese, and English interface options, applied immediately and saved from settings, while preserving repository sessions, commit drafts, and reading preferences.
- Localize the workbench, branch and merge operations, remote operations, history, and diff messages. Repository content and raw Git output remain unchanged.
- Make English the default language for public documentation, with complete Simplified Chinese versions and language links for the README and its linked guides.

This release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Save commit drafts and quit the previous version completely with `⌘Q` before upgrading. Verify `GitWorkbench_1.4.0_macos_arm64.dmg` against `SHA256SUMS.txt` from the same release before installing.

## [1.3.0] - 2026-10-28

- Add fetch, pull, and push: fetch refs from all configured remotes, pull from the upstream with fast-forward only, and push only the current branch. The first push can set upstream tracking.
- Show the outgoing commit count beside the push arrow and refresh it after commits, branch switches, and remote operations. The count uses locally fetched remote refs and is hidden when unknown or zero.
- Show progress, errors, and post-operation refresh warnings for remote operations, using the installed Git's credentials and SSH configuration. Retain checks for non-fast-forward updates, unfinished operations, and stale previews. Never automatically force-push, rebase, or stash.
- Bundle 116 original SVG files from vscode-icons. File lists, folder trees, commit history, and diff tabs select icons by filename, compound extension, and language, with matching expanded and collapsed folder icons.
- Bundle icons for offline use and retain attribution, the CC BY-SA 4.0 artwork license, and the MIT license for association data. Update the installation guide and user manual.

This stable release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md) for installation steps and macOS prompts.

Before upgrading, save your commit drafts and quit the previous version completely with `⌘Q`. Installer: `GitWorkbench_1.3.0_macos_arm64.dmg`. Verify it against `SHA256SUMS.txt` from the same release before installing.

## [1.2.0] - 2026-10-26

- Expand the branch switcher into branch management, adding local branch creation, optional switching after creation, and a delete action available on hover or keyboard focus.
- Create from a local branch, a fetched remote branch, or the current HEAD. A remote starting point sets upstream tracking. If switching fails, keep the newly created branch and report the actual outcome.
- Before deletion, check the current branch, usage by all worktrees, and unfinished Git operations. Count unmerged commits relative to the current HEAD, require separate confirmation for force deletion, and recheck stale previews.
- Preserve the diff, history reading state, and commit draft when only other branch refs change. Add equivalent creation, switching, and normal/force deletion flows to the browser demo.

This stable release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md) for installation steps and macOS prompts.

Before upgrading, save your commit drafts and quit the previous version completely with `⌘Q`. Installer: `GitWorkbench_1.2.0_macos_arm64.dmg`. Verify it against `SHA256SUMS.txt` from the same release before installing.

## [1.1.0] - 2026-10-22

- Add branch merging from local or fetched remote branches, with fast-forward when possible or an option to always create a merge commit. Show the merge direction and incoming commit count before confirmation.
- Add a merge-conflict group, a separate merge message draft, and actions to complete or abort a merge. Restore merge state from disk after relaunch or external Git operations, and support merge commits with no file differences.
- Check the worktree, unfinished operations, and branch refs before merging. Preserve Git hooks and signing checks, and show the actual state after a failure so the user can continue.
- Add read-only history for real repositories, with commit, changed-file, and diff panes. Include full commit messages, copying full hashes, independent pane widths, and historical diff modes.
- Filter history by the current branch, local branches, or fetched remote branches without switching the worktree branch. Use Git `--date-order`, 50 commits per page, and a fixed pagination snapshot. Search messages, authors, and hashes across the full reachable history.
- Compare the initial commit with an empty tree, select parents of merge commits, and support additions, deletions, renames, and permission changes. Historical content comes only from Git objects; binary files, large files, and submodules show an explanation.
- Keep history browsing state per worktree for the current session. Prompt for refresh when refs change while preserving the current diff. Failed reads can be retried without affecting local-change selection or commit drafts.

This stable release provides a macOS Apple Silicon (arm64) installer. It is ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md) for installation steps and macOS prompts.

Before upgrading, save your commit drafts and quit the previous version completely with `⌘Q`. Installer: `GitWorkbench_1.1.0_macos_arm64.dmg`. Verify it against `SHA256SUMS.txt` from the same release before installing.

## [1.0.0] - 2026-10-21

- Combine the commit subject and body into one multiline input, preserving the full draft and line breaks. Use the first line as the Git subject and the remaining content as the body.
- Add native filesystem watching for the active worktree, including shared Git metadata for linked worktrees. Use a 1-second debounce, require the app to be in the foreground and idle, and wait at least 5 seconds after an automatic refresh finishes. No fixed-interval status polling.
- Combine background changes for processing when the app returns to the foreground. Silent updates preserve the current diff, reading position, and commit draft. Failed reads preserve the previous result and show a message.
- Ignore unrelated files and Git lock/object noise. Disable optional index writes during status reads so refreshes do not trigger their own watchers.

This is a stable release with a macOS Apple Silicon (arm64) installer only. The installer remains ad-hoc signed, without Developer ID signing or Apple notarization; stable release status does not change its signing status. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md) for first-launch prompts.

Before upgrading, save your commit drafts and quit the previous version completely with `⌘Q`. Installer: `GitWorkbench_1.0.0_macos_arm64.dmg`. Verify it against `SHA256SUMS.txt` from the same release before installing.

## [0.1.2] - 2026-10-21

- Refine file-tree guides: hide vertical hierarchy lines by default, show only the selected file's nearest parent guide, and show all hierarchy lines while the pointer is inside the tree.
- Update guides when switching files, staging groups, or collapsed folders, preventing stale highlights in other groups or ancestors.
- Replace the app icon with a blue three-dimensional Git branch symbol on a graphite background, updating the desktop icon and web favicon together.
- Make the source icon canvas opaque with an edge-to-edge background, removing preset padding and the outer frame.

This release provides only a macOS Apple Silicon (arm64) installer. It remains ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md) for first-launch prompts.

Before upgrading, save your commit drafts and quit the previous version completely with `⌘Q`. Installer: `GitWorkbench_0.1.2_macos_arm64.dmg`. Verify it against `SHA256SUMS.txt` from the same release before installing.

## [0.1.1] - 2026-10-20

- Align controls, lists, badges, and diff colors with upstream Atom One Dark. Unify system interface fonts and file-tree row heights.
- Save open local repositories and the current worktree, restoring them with fresh Git state on launch. An unavailable path does not prevent other repositories from being restored.
- On macOS, closing the main window hides it while preserving the worktree, diff, and commit draft. Clicking the Dock icon restores the window; `⌘Q` quits normally.
- Fix hooks failing to find Node, npm, or npx when launched from Finder or the Dock. Cache the login shell's PATH while retaining commit checks and staged content after failures.

This release provides only a macOS Apple Silicon (arm64) installer. It remains ad-hoc signed, without Developer ID signing or Apple notarization. See the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md) for first-launch prompts.

Before upgrading, save your commit drafts and quit the previous version completely with `⌘Q`. Installer: `GitWorkbench_0.1.1_macos_arm64.dmg`. Verify it against `SHA256SUMS.txt` from the same release before installing.

## [0.1.0] - 2026-10-16

- Publish the project as open source, with a macOS Apple Silicon (arm64) DMG.
- Open local Git repositories and discover and switch between linked worktrees.
- Search local and fetched remote branches, sorted by latest commit, with commit summaries.
- Browse staged and unstaged files in a tree or list, with side-by-side and inline diffs.
- Stage or unstage files, directories, or entire groups, and commit the staged content.
- Add Atom One Dark colors, code font size and pane layout preferences, and an app version display in settings.
- Provide Chinese installation instructions, a user manual, and a release workflow.

Initial release scope: arm64 installer only, using the system Git. Real-repository history, fetch, pull, push, hunk staging, and conflict editing are not yet available in this version. Refresh manually after external repository changes.

Signing: this package is ad-hoc signed, without Developer ID signing or Apple notarization. On first launch, macOS may require confirmation in **System Settings → Privacy & Security**; see the [installation guide](https://github.com/asd116725/git-workbench/blob/main/docs/installation.md).

Installer: `GitWorkbench_0.1.0_macos_arm64.dmg`. Verify it against `SHA256SUMS.txt` from the same release before installing.
