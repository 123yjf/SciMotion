# 小型开源工具发布流程

这套流程适用于将本地工具第一次公开，以及之后每次更新。把公开工程、私人工作区和发布检查记录分开存放。完整脚本位于 [tools](../tools)，脚本只做本地检查和打包，推送需要维护者单独执行。

## 首次公开

| 阶段 | 必须核对 | 通过条件 |
| --- | --- | --- |
| 确认边界 | 项目名称、目标仓库与可见性、代码和示例归属、许可证 | 具备公开权限，能说明第三方依赖与限制 |
| 建立干净历史 | 在独立的空目录初始化 Git，逐个复制需要公开的文件 | 不继承原仓库、远端、工作记录或隐藏目录 |
| 消除私有依赖 | 路径改为项目相对路径或可配置目录，账号由使用者提供 | 无私有盘符、服务器、私人标识或预填凭据 |
| 提供最小示例 | 在空数据目录创建合成示例，验证安装、运行、导出与取消 | 无需维护者的账号、素材或本机配置即可复现 |
| 整理门面 | 首页、安装条件、真实预览、限制、许可、安全说明、贡献与反馈入口 | 新用户可从首页完成第一次运行 |
| 审查与构建 | 检查待提交内容、提交身份、历史、媒体及最终归档 | 仅含核准文件，通过测试与人工复核 |
| 发布与复核 | 核对远端，普通推送，比较远端提交，检查公开页面和 CI | 留下可复现版本、校验值和已知限制 |

## 隐私检查

1. 在新仓库本地配置公开署名和项目专用邮箱。用 `git var GIT_AUTHOR_IDENT` 与 `git var GIT_COMMITTER_IDENT` 核查实际身份。检查签名、提交消息和共同作者字段。项目署名不会隐藏托管平台上的仓库归属、推送账号或公开活动。
2. 在仓库外准备一个 UTF-8 文本文件，每行一条需排除的姓名、教育机构、组织、网名、工作代号、机器名或路径片段。用 `PUBLIC_DENYLIST_FILE` 指向它。不要在这个文件中存放真实密钥。只在本机使用，勿提交或上传给 CI。
3. 逐项审阅后维护 [公开文件清单](../tools/public-files.txt)。每行一个精确路径。对于已人工检查的图片，路径后加两个空格和 `shasum -a 256` 算出的摘要。先检查每一帧的可见信息、文件元数据与来源，再更新摘要。
4. 不要提交作品库、训练数据、论文草稿、聊天记录、原始录音、构建产物、缓存和账号配置。检查依赖锁文件的下载域名、网页链接参数、隐藏的编辑历史以及自动化任务日志。
5. 检查器只扫描选定快照中的名称与可解码文本，并验证图片摘要。它无法识别图中内容，也不会审查 Git 署名。每次发布仍需人工检查差异、身份和媒体。

## 每次发版

以下命令在仓库根目录运行。`make check` 需要 Git 和 Python 3.9+。打包还需要 [Gitleaks](https://github.com/gitleaks/gitleaks) 8.19+ 和 `shasum`。

~~~sh
export PUBLIC_DENYLIST_FILE="$HOME/.config/public-review/terms.txt"
git diff --cached --stat
git diff --cached --check
git diff --cached
make check
make setup
make test
make test-app
~~~

检查通过后，使用已核实的身份提交。按项目适用范围执行平台测试。在专门用于公开的仓库内继续核对历史和源码包。

~~~sh
git log --format=fuller --no-patch
python3 tools/check_public.py --ref HEAD
gitleaks git . --log-opts="--all" --redact=100 --no-banner
make package
git remote -v
git ls-remote origin
~~~

- `make package` 从干净的 HEAD 生成 `dist/` 下的源码 ZIP 和 SHA-256 文件。解压到新目录，安装锁定依赖，按首页命令从头重跑。构建产物不会自动进入源码包。
- 首次推送前确认目标为空，更新时确认远端没有未合并的提交。只推经过核准的分支，禁用强推和批量镜像。推送后比较 `git rev-parse HEAD` 和 `git ls-remote origin refs/heads/main`，匿名打开仓库，检查首页、提交署名、文件、CI 和下载包。
- 若检查失败，暂停发布并处理原因。若已公开敏感信息，优先撤销凭据、控制访问并协调清理历史与下游副本。只删除当前版本中的内容无法消除已公开的副本。

## 复用到其他工具

复制 `tools/check_public.py`、`tools/test_public.py` 和 `tools/package.sh`，为新项目手写 `tools/public-files.txt`，调整二进制类型、依赖、平台测试与许可。执行 `python3 tools/check_public.py`、`python3 tools/test_public.py` 和 `bash tools/package.sh 项目英文名 版本号`。为不同仓库重新核对发布目标与授权。
