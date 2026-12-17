# 更新日志

[English](CHANGELOG.md) | **简体中文**

版本号采用 `主版本.次版本.修订版本`，Git 标签使用 `v` 前缀。`0.1.x` 为预发布版本，`1.0.0` 为首个正式版本。

## [Unreleased]

## [1.21.0] - 2026-12-17

- 在「提交历史」中右键撤销当前分支的提交，已推送的提交也可以撤销。Git 在本地创建一条反向提交，保留原有历史，由你决定何时推送。
- 确认前可查看原提交的更改。撤销合并提交时，可选择要保留的父提交作为主线，查看合并相对该父提交引入的更改。
- 撤销单条提交遇到冲突时，可在编辑器中解决后回到「本地更改」暂存文件，继续撤销或中止撤销。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.20.0] - 2026-12-02

- 在文本 Diff 中悬停某一行，可查看最后一次修改该行的提交作者、相对时间和摘要。「本地更改」和「提交历史」的并排、内联视图均支持。
- 本地新增或改写且尚无提交归属的行显示「尚未提交」。行尾空间不足时，信息在相邻浮层显示，悬停行的代码仍然可见。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.19.0] - 2026-11-30

- 状态栏分支名旁显示待拉取和待推送的提交数，点击即可获取上游并按需拉取或推送。分叉时先确认合并，遇到冲突暂停推送。
- 同步和提交可在后台运行，期间可以切换到其他仓库继续操作。进度归发起的工作树，同仓库的关联工作树仍可切换查看。
- 切回「提交历史」时自动检查所选分支，有新提交就刷新列表，并保留筛选和仍在结果中的选中提交。
- 提交前直接检查索引，省去枚举未跟踪文件，分别显示 Git 检查和刷新状态。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.18.0] - 2026-11-25

- 支持后台推送，期间可切换到其他仓库暂存、提交或切换分支。侧栏显示发起推送的工作树，完成提示注明仓库和分支，保留当前工作区。
- 推送期间可查看同仓库关联工作树的已加载内容。推送结束后恢复 Git 写操作并刷新当前工作树。
- 推送进入仓库锁后重新核对工作区、分支和远程目标，避免排队期间状态变化导致推送到错误位置。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.17.0] - 2026-11-24

- 新增工作树内置终端，支持多标签和独立主题。应用重启后可恢复标签的起始目录、顺序和选中项。
- 普通分支切换默认在本地完成，可用「切换并更新」获取远端并尝试快进拉取。后台获取可更新待拉取数量，减少对本地切换的阻塞。
- 支持在侧栏删除关联工作树或逐条清理失效记录。删除时保留本地分支并检查未提交改动，确认弹窗会列出目标目录和对忽略文件的处理方式。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.16.0] - 2026-11-19

- 仓库行支持「⋯ → 从列表移除…」。磁盘上的文件、关联工作树、Git 历史和未提交改动都会保留，可通过「打开仓库」重新添加。
- 错误日志和自动刷新日志支持复制全文、全屏展开及自动换行。后台刷新时，已展开的日志会继续显示。
- AI 提交信息生成支持更大的暂存差异。超限时会显示来源、实际大小和限制。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.15.0] - 2026-11-17

- 查看冲突文件的只读内容、高亮区段和实际行号，并逐处跳转；支持并排或内联对照 Git 的 ours / theirs 版本。请在外部编辑器解决后暂存。
- 在工作树的更多操作菜单中复制文件夹路径、打开文件夹或自定义名称。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.14.0] - 2026-11-17

- 打开活动工作区时检查远端；窗口处于前台且空闲时约每分钟后台获取一次，更新待拉取和待推送数，不自动改动文件或合并。检查失败会提示计数可能过期。
- 分支已分叉时引导先合并上游，只有远端领先时引导拉取；可随时点击「获取」立即更新，获取前不猜测尚未取得的提交数。
- 推送已有上游的分支前检查实际推送目标；若目标有本地尚未整合的提交，停止推送并提示处理方式，兼顾获取地址与推送地址不同的配置。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.13.0] - 2026-11-12

- 在「提交历史」和「本地更改」中点击图片即可预览。修改时并排展示前后版本，新增时显示新图，删除时显示旧图。
- 支持 PNG、JPEG、GIF、WebP、BMP、ICO 和 SVG，单个版本上限为 8 MiB。SVG 源码在文本差异大小限制内时，可切换查看源码差异。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.12.0] - 2026-11-11

- 仓库栏支持左右切换，点击标题菜单中的「移至右侧面板」或「移至左侧面板」即可换侧，文件列表和 Diff 保持原有阅读顺序。
- 使用分栏图标将仓库栏收起为 44px 窄条。窄条保留展开、设置和打开仓库入口。
- 重启后恢复仓库栏位置、收起状态和展开宽度，切换布局时保留当前工作区、仓库树和提交草稿。「恢复默认布局」还原左侧展开状态。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.11.0] - 2026-11-10

- AI 提交信息默认使用「简洁」模式，优先生成短标题，必要时补充 1–3 条要点。「详细（Skill）」沿用原有 Skill 格式。
- 弹窗会记住选择的模式。切换后点击「重新生成」更新候选，两种模式都会在预览前校验仓库提交规则。

macOS Apple Silicon（arm64）安装包采用 ad-hoc 签名，未经过 Apple 公证。详见[安装指南](docs/zh-CN/installation.md)。

## [1.10.1] - 2026-11-06

- AI 生成后按支持的静态 commitlint 规则校验，再返回候选文案；按顺序合并继承配置，保留本地覆盖和禁用规则。
- 正文和 footer 超长时按仓库限制自动换行，使用与 commitlint 一致的 UTF-16 字符计数；保留原文、代码标识符、路径、URL 和破坏性变更标记，无法安全处理的标题或长词会被拦截。
- 校验支持的标题、type、scope、subject 和空行规则；失败时保留草稿。动态配置、自定义插件、适用范围不明确或暂不支持的规则会明确提示，避免被当作已通过校验。

本次提供本地 macOS Apple Silicon（arm64）构建，采用 ad-hoc 签名，未进行 Apple 公证。

## [1.10.0] - 2026-11-05

- 支持通过精简弹窗修改项目、主工作区和关联工作树的显示名称。名称保存在当前设备，不改变仓库路径或 Git 分支；点击「恢复默认」后再「保存」即可还原。
- 支持通过侧栏拖动手柄调整项目顺序，以及同一项目内的工作树顺序；也可聚焦手柄后按 `↑` / `↓` 调整。主工作区可参与排序，工作树不能跨项目移动。
- 自定义名称和顺序在刷新、退出重启后保留。新打开的项目、新发现的工作树追加到对应列表末尾，保持已有顺序。
- 排序时保留当前选择、项目展开状态、Diff 和提交草稿；提供插入位置提示、边缘滚动及取消操作，补齐简体中文、繁体中文和英文文案。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.10.0_macos_arm64.dmg` 后安装。

## [1.9.0] - 2026-11-04

- 新增单文件和当前工作区「未暂存」分组的批量撤销，采用精简确认弹窗，撤销按钮与选择文件、暂存操作互不干扰。
- 已跟踪文件恢复到暂存区版本，保留已暂存内容；批量操作默认包含新增的未跟踪文件，将其移到系统废纸篓，也可取消勾选。
- 确认执行前重新核对分支、索引和所选文件内容；如发生变化须重新预览。部分失败时提示已处理数量，可重新读取剩余项；进行中的 Git 操作、冲突、子模块和目录替换需单独处理。
- 支持树形与列表视图、浅色与深色主题，以及简体中文、繁体中文和英文。

已跟踪文件被撤销的未暂存内容无法通过 Git 恢复，操作前请检查确认范围。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.9.0_macos_arm64.dmg` 后安装。

## [1.8.3] - 2026-11-04

- 合并确认区改为紧凑醒目的两行摘要：第一行展示来源→目标、当前分支标记及待合入数量，第二行展示合并方式与潜在冲突提示。
- 扩大分支列表空间，保留可见的确认操作；兼容加载、失败重试、快进和无需合并状态，适配长分支名及窄窗口。
- 延续深浅主题配色，补齐英文与繁体中文翻译；原有合并执行逻辑和确认保护保持不变。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.8.3_macos_arm64.dmg` 后安装。

## [1.8.2] - 2026-11-04

- AI 提交信息取材支持 Git 索引内各子目录中的标准 commitlint 配置，以及 Rush 的 `common/autoinstallers/rush-commitlint/` 目录。
- 补充读取字面量 `extends` 数组引用的本地文件与已安装配置包，让正文行长等继承约束和本地覆盖规则一同进入生成上下文；优先读取索引版本，不执行配置脚本或安装依赖。
- 保留规则大小限制，处理循环继承，排除仓库外的目录链接；补充回归测试和配置支持范围说明。

规则用于指导 AI 生成，本次未新增生成结果的确定性校验或自动换行。候选文案仍需检查，并由项目原有提交检查验证。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.8.2_macos_arm64.dmg` 后安装。

## [1.8.1] - 2026-11-03

- AI 提交信息跟随当前界面语言生成，支持简体中文、繁体中文和英文；每次生成或重新生成都读取最新选择，切换语言不改写已有草稿或候选文案。
- 接受英文 Conventional Commit 标题；界面语言选择优先于现有 Skill 和仓库规范中的语言示例，应用候选前仍会核验暂存内容。
- 更新 AI 弹窗、README 和操作手册，说明提交文案的语言选择方式。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.8.1_macos_arm64.dmg` 后安装。

## [1.8.0] - 2026-11-03

- 在设置中增加「浅色 / 深色 / 跟随系统」三种外观，选择后立即应用并独立保存；原有用户默认保留熟悉的深色主题。
- 浅色配色覆盖仓库分组、工作树、历史、输入框、弹窗及通知；代码区采用适配后的 One Light 语法配色，使用清晰文字与柔和的红绿 Diff 背景。
- 同步原生窗口主题与背景，在主窗口显示前恢复外观偏好；系统模式跟随系统的实际外观变化。
- 切换主题保留当前工作区、提交草稿及 Diff 模型；恢复默认布局不清除主题选择。
- 补齐简体中文、繁体中文与英文文案，更新操作说明，并在安装包中附带浅色主题来源和 MIT 许可。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.8.0_macos_arm64.dmg` 后安装。

## [1.7.1] - 2026-11-02

- 分离仓库展开与选择：箭头只展开或收起工作树列表，仓库名称和工作树行只选择操作目标，选择时保留各项目的展开状态；箭头支持 Enter 和空格。
- 项目采用独立边框分组、文件夹图标及工作树数量；主工作区与关联工作树通过图标和「关联」标签区分，当前工作树以蓝色选中态和「当前」标记展示，收起项目后保留当前项目提示。
- 侧栏支持在 240–360 px 范围内调整宽度，窄布局保留同步数量；补齐简体中文、繁体中文和英文文案，更新侧栏使用说明。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.7.1_macos_arm64.dmg` 后安装。

## [1.7.0] - 2026-11-02

- 接入 DeepSeek，按既有 `staged-commit-message-zh` 规则为暂存区生成中文 Conventional Commit；预览编辑后明确填入提交草稿，不自动提交或推送。
- 仅由原生进程读取 `DEEPSEEK_API_KEY`，兼容 macOS Finder/Dock 启动时的登录 Shell 环境；密钥不进入前端、偏好设置或发行包，未安装本机 Skill 时使用内置规则。
- 生成、取消、重试及失败保留已有草稿；应用文案前核验索引内容、HEAD 与分支，拒绝过期结果，隔离不同工作区的请求。
- 为缺少密钥、API 失败和输入过大提供明确提示，不静默截断暂存差异；保留手写提交流程，补齐简体中文、繁体中文和英文界面文案。
- 更新应用图标为已选定的 Git 分支合并设计，同步各平台与前端图标资源。

AI 生成会将暂存差异和必要仓库上下文发送至 DeepSeek，需要配置账户与网络。详见 [AI 使用说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/user-manual.md#ai-生成提交信息170)。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.7.0_macos_arm64.dmg` 后安装。

## [1.6.2] - 2026-11-02

- 切换分支后检查已配置的远程上游并自动快进拉取，包含此前尚未获取的新提交；同步失败时保留已完成的切换并提示原因。
- 在「拉取」按钮旁显示待拉取数量，与待推送数量同时展示；数量为零、未知或未设置上游时隐藏角标。
- 保留本地修改，分支分叉时不自动变基或暂存；切换进度及待拉取文案支持简体中文、繁体中文和英文。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.6.2_macos_arm64.dmg` 后安装。

## [1.6.1] - 2026-10-30

- 当前分支未配置上游时显示「发布分支」，建立上游跟踪前隐藏待推送数量。
- 移除没有比较引用时将分支全部历史计为待推送的逻辑；已跟踪分支继续按本地已获取的上游引用计算领先提交数。
- 首次发布时，若提交已推送到远程但上游跟踪设置未能保存，明确提示后续设置未完成，避免误报整个发布操作成功。
- 发布入口及说明提供简体中文、繁体中文和英文，保留现有远程选择与首次推送建立跟踪的流程。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.6.1_macos_arm64.dmg` 后安装。

## [1.6.0] - 2026-10-29

- 提交历史为尚未包含在所选本地分支上游中的记录添加绿色上箭头及「待推送」标识；按本地已获取引用判断，搜索、分页及上游更新后保持对应关系。
- 使用 Git 可达性判断待推送记录，兼容合并提交，保留现有提交及合并图标、选中样式和历史 Diff。无上游、上游不可用、选择远程分支或分离 HEAD 时隐藏标识。
- 同步说明支持简体中文、繁体中文和英文，窄提交列表保持标签完整可见；读取历史不自动获取远程或修改仓库。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。浏览器界面流程和真实临时 Git 仓库操作已验证，原生窗口交互仍待补验。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.6.0_macos_arm64.dmg` 后安装。

## [1.5.0] - 2026-10-29

- 在仓库侧栏各工作区的分支名右侧显示待拉取、待推送提交数，悬停查看上游说明，并适配窄侧栏。
- 各分支与自身上游比较，兼容工作区独立配置及条件 Git 配置；数量基于本地已获取引用，显示本身不自动获取远程。已同步、无上游或未知时隐藏数字，刷新失败时清除过期计数。
- 窄侧栏保留完整计数并省略长分支名，同步说明支持简体中文、繁体中文和英文；说明浮层不会阻挡相邻工作区的点击。
- 移除提交按钮下方重复的分支名和快捷键提示行。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。浏览器界面流程和真实临时 Git 仓库操作已验证，原生窗口交互仍待补验。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.5.0_macos_arm64.dmg` 后安装。

## [1.4.0] - 2026-10-28

- 在分支列表中显示各本地分支相对自身上游的待拉取、待推送提交数；使用本地已获取引用，打开列表不自动获取远程。
- 新增中文简体、中文繁體和 English 界面语言选项，在设置中即时切换并保存；保留仓库会话、提交草稿与阅读偏好。
- 本地化工作台、分支与合并操作、远程操作、历史和 Diff 提示；仓库内容及 Git 原始输出保持原文。
- 公开文档改为英文优先，为 README 和链接的各项指南提供完整简体中文版及语言切换链接。

此版本提供 macOS Apple Silicon（arm64）安装包，采用 ad-hoc 签名，未进行 Developer ID 签名及 Apple 公证。详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。请使用同一 Release 的 `SHA256SUMS.txt` 校验 `GitWorkbench_1.4.0_macos_arm64.dmg` 后安装。

## [1.3.0] - 2026-10-28

- 新增获取、拉取与推送：获取全部已配置远程的引用，按上游快进拉取，只推送当前分支；首次推送可建立上游跟踪。
- 在推送箭头旁显示待上传提交数，提交、切换分支和远程操作后更新；计数基于本地已获取的远程引用，未知或为零时不显示。
- 远程操作提供执行进度、错误及后续刷新警告，复用本机 Git 凭据和 SSH 配置；保留非快进、未完成操作及过期预览检查，不自动强推、变基或 stash。
- 接入 vscode-icons 的 116 个原始 SVG，文件列表、目录树、提交历史和 Diff 标签页按文件名、复合后缀及语言显示对应图标，目录展开与收起使用配套图标。
- 图标随应用离线打包，保留来源、图标 CC BY-SA 4.0 及关联数据 MIT 许可；更新安装说明与操作手册。

此版本提供 Apple Silicon（arm64）macOS 正式安装包，采用 ad-hoc 签名，尚未进行 Developer ID 签名及 Apple 公证。安装与系统提示处理见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。安装包：`GitWorkbench_1.3.0_macos_arm64.dmg`；请使用同一 Release 的 `SHA256SUMS.txt` 校验后安装。

## [1.2.0] - 2026-10-26

- 将分支切换弹窗扩展为分支管理，增加本地分支创建、可选创建后切换，以及悬停或键盘聚焦时的删除入口。
- 支持从本地分支、已获取的远程分支或当前 HEAD 创建；远程起点建立跟踪关系，切换失败时保留已创建分支并提示实际结果。
- 删除前检查当前分支、全部 Worktree 占用及未完成的 Git 操作；按当前 HEAD 统计未合入提交，强制删除需单独确认，过期预览需重新检查。
- 仅修改其他分支引用时保留 Diff、历史阅读状态与提交草稿，浏览器演示同步提供创建、切换及普通/强制删除流程。

此版本提供 Apple Silicon（arm64）macOS 正式安装包，采用 ad-hoc 签名，尚未进行 Developer ID 签名及 Apple 公证。安装与系统提示处理见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。安装包：`GitWorkbench_1.2.0_macos_arm64.dmg`；请使用同一 Release 的 `SHA256SUMS.txt` 校验后安装。

## [1.1.0] - 2026-10-22

- 新增合并分支入口，支持本地及已获取的远程分支、快进优先与始终创建合并提交，确认前展示合并方向和待合入提交数。
- 新增合并冲突分组、独立合并提交草稿、完成合并与中止合并；重启或外部 Git 操作后从磁盘恢复合并状态，支持零文件差异的合并提交。
- 合并前校验工作区、未完成操作及分支引用；保留 Git hooks 和签名检查，失败后展示实际状态供继续处理。
- 新增真实仓库的只读提交历史，以提交列表、变更文件树和 Diff 三栏浏览；支持完整提交说明、完整 Hash 复制、独立栏宽和历史 Diff 模式。
- 支持当前分支、本地分支及已获取远程分支的历史筛选，不执行分支切换；按 Git `--date-order` 排序，每页 50 条并固定分页快照，搜索覆盖提交说明、作者和 Hash 的完整可达历史。
- 支持首次提交与空版本比较、合并提交切换父提交，以及新增、删除、重命名和权限变更；历史正文只读取 Git 对象，二进制、大文件和子模块展示说明。
- 按 worktree 在会话内保留历史浏览状态；检测到引用变化时提示刷新，保留当前 Diff，读取失败可重试，不影响本地更改选择和提交草稿。

此版本为正式版本，提供 Apple Silicon（arm64）macOS 安装包，采用 ad-hoc 签名，尚未进行 Developer ID 签名及 Apple 公证。安装与系统提示处理见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，并用 `⌘Q` 完全退出旧版。安装包：`GitWorkbench_1.1.0_macos_arm64.dmg`；请使用同一 Release 的 `SHA256SUMS.txt` 校验后安装。

## [1.0.0] - 2026-10-21

- 合并提交标题和详细说明为一个多行输入框，保留完整草稿与换行，提交时按首行和后续正文生成 Git 提交信息。
- 新增当前工作区的原生文件监听，支持 linked worktree 公共 Git 元数据；采用 1 秒防抖、前台空闲门控及自动刷新完成后 5 秒冷却，无固定状态轮询。
- 后台变化合并到返回前台后处理，静默更新保留当前 Diff、阅读位置和提交草稿；读取失败保留上次结果并提示。
- 忽略无关文件及 Git 锁/对象噪声，状态读取禁用可选索引写入，避免刷新触发自身监听。

此版本发布为正式版本，仅提供 Apple Silicon（arm64）macOS 安装包。安装包继续使用 ad-hoc 签名，尚未进行 Developer ID 签名及 Apple 公证；正式版本标记不改变签名状态。首次打开提示的处理方式见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，再用 `⌘Q` 完全退出旧版。安装包：`GitWorkbench_1.0.0_macos_arm64.dmg`；请使用同一 Release 的 `SHA256SUMS.txt` 校验后安装。

## [0.1.2] - 2026-10-21

- 优化文件树引导线：默认隐藏层级竖线，选中文件时仅显示最近父级的引导线，鼠标进入文件树区域时显示全部层级关系。
- 切换文件、暂存分组或折叠目录时同步更新引导线，避免其他分组或祖先目录残留高亮。
- 更新应用图标为石墨底色与蓝色立体 Git 分支标识，同步桌面图标及网页 favicon。
- 调整图标源图为背景铺满的不透明画布，移除预置留白与外框。

此版本仅提供 Apple Silicon（arm64）macOS 安装包，继续使用 ad-hoc 签名，尚未进行 Developer ID 签名及 Apple 公证。首次打开提示的处理方式见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，再用 `⌘Q` 完全退出旧版。安装包：`GitWorkbench_0.1.2_macos_arm64.dmg`；请使用同一 Release 的 `SHA256SUMS.txt` 校验后安装。

## [0.1.1] - 2026-10-20

- 对齐 Atom One Dark 上游的控件、列表、徽标与 Diff 配色，统一系统界面字体和文件树行高。
- 保存已打开的本地仓库及当前 worktree，重启后恢复并读取最新 Git 状态；单个路径失效不影响其他仓库恢复。
- macOS 关闭主窗口时隐藏并保留工作区、Diff 和提交草稿，点击 Dock 图标恢复窗口，`⌘Q` 正常退出。
- 修复 macOS 从 Finder/Dock 启动后 hooks 找不到 Node、npm、npx 的问题；缓存登录 Shell PATH，并保留提交检查及失败后的暂存内容。

此版本仅提供 Apple Silicon（arm64）macOS 安装包，继续使用 ad-hoc 签名，尚未进行 Developer ID 签名及 Apple 公证。首次打开提示的处理方式见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

升级前请保存提交草稿，再用 `⌘Q` 完全退出旧版。安装包：`GitWorkbench_0.1.1_macos_arm64.dmg`；请使用同一 Release 的 `SHA256SUMS.txt` 校验后安装。

## [0.1.0] - 2026-10-16

- 首次开源，提供 Apple Silicon（arm64）macOS DMG。
- 打开本地 Git 仓库，发现并切换关联 worktree。
- 搜索本地及已获取的远程分支，按最新提交排序并显示提交摘要。
- 以目录树或列表查看已暂存、未暂存文件，支持并排及内联 Diff。
- 按文件、目录或整组批量暂存与取消暂存；提交暂存区内容。
- Atom One Dark 配色、代码字号与分栏布局偏好；设置中显示应用版本。
- 提供中文安装说明、操作手册及版本发布流程。

首版范围：仅提供 arm64 安装包；使用系统 Git；真实仓库的历史视图、Fetch、Pull、Push、按块暂存和冲突编辑尚未提供。仓库内容发生外部变化后请手动刷新。

签名说明：此包使用 ad-hoc 签名，尚未进行 Developer ID 签名及 Apple 公证。首次打开可能需要在「系统设置 → 隐私与安全性」中确认，详见[安装说明](https://github.com/asd116725/git-workbench/blob/main/docs/zh-CN/installation.md)。

安装包：`GitWorkbench_0.1.0_macos_arm64.dmg`。请与同一 Release 的 `SHA256SUMS.txt` 校验后安装。
