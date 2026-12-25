<div align="center">
  <img src="docs/images/icon.png" width="96" alt="SciMotion">
  <h1>SciMotion · 科普动画工坊</h1>
  <p><strong>把一个科学问题做成能看懂、能修改、能重新渲染的动画。</strong></p>
  <p>macOS 应用 · Node.js 渲染器 · 1080p 视频 · Apache-2.0</p>
  <p><a href="README.en.md">English</a> · <a href="docs/images/demo.gif">观看示例</a> · <a href="engine/GUIDE.md">制作指南</a> · <a href="CONTRIBUTING.md">参与开发</a></p>
</div>

![SciMotion 工作区，左侧选择作品，中间预览动画，右侧编辑分镜](docs/images/workshop.png)

**烧水要三分钟，洗杯要一分钟，多久能泡上茶？** 试着让两件事同时开始。两条进度线会告诉你，哪一步决定了总用时。你也可以在应用里改掉这两个数字，再看结论是否成立。

SciMotion 把讲解拆成时间轴、画面和声音。每个工程都保留分镜、字幕与绘图代码。你可以先验证一个镜头，再导出整片。当前为 **0.2.0 开发预览版**，提供源码和可运行的示例。

## 先跑一段动画

准备 Node.js 22 或更高版本、npm、Make，以及带 `libx264` 和 AAC 编码器的 FFmpeg 与 ffprobe。Mac 用户可以用 `brew install node ffmpeg` 安装运行依赖。在仓库根目录执行以下命令。

~~~sh
make setup
make demo
~~~

安装依赖时需要联网。演示可离线运行，无需账号。在 [示例动图](docs/images/demo.gif) 中可预览效果。完整的 **18 秒、1920 × 1080、30 fps** 视频和配套文件保存在 `output/demo/成片/`。

| 文件 | 用途 |
| --- | --- |
| `无声动画.mp4` | 播放带字幕的示例 |
| `封面.png` | 检查构图和标题 |
| `字幕.srt` | 校对字幕时间与文字 |
| `脚本与分镜.md` | 审核每一幕讲什么、画什么 |

## 在 Mac 上打开工坊

需要 Apple Silicon、macOS 14 或更新版本，以及带 Swift 编译器的 Xcode 命令行工具。首次使用可运行 `xcode-select --install`。完成 `make setup` 后执行 `make app`，在左下角选择 **本地演示**，调整时间并生成视频。

- **试做与修改**　从本地演示开始。应用在重新导出或修改镜头时会先复制工程，便于回看旧版。默认作品库是 `~/Movies/SciMotion`，可通过 `SCIMOTION_LIBRARY` 指定其他目录。
- **从选题开始**　安装并登录 [Codex CLI](https://developers.openai.com/codex/cli/) 后，可先写分镜、生成无声预演，再制作完整视频。在线制作和分镜修改会提交选题、材料或相关工程内容，并可能消耗账号额度。
- **加入声音**　使用自己的 Sound 账号和有权使用的音色。也可以在命令行工程里使用已有的本地音频。

## 一次生成有声视频

1. 安装 Codex CLI 并运行 `codex login`。在 Codex 中启用 Sound，确保当前工作区已有保存的普通话音色，音色描述需含「普通话」「中文」「Mandarin」或「Chinese」。应用不会替你创建音色。在线声音使用 Codex App Server 的实验接口，本版用 CLI 0.177.4 验证。
2. 在应用里输入选题，选择「完整视频」和「普通话旁白与原创配乐」。登录、声音服务与音色检查通过后，确认在线制作。首次制作会使用模型和 Sound 的额度，长片会分段生成旁白。
3. 应用会分别显示分镜、旁白、配乐与合成进度。成片保存在作品目录的 `成片/科普动画.mp4`。请检查画面与发音，自动检测能发现静音和时长问题，不能判断每个字的读音。

也可以在 `make setup` 后从终端启动同一个制作流程。以下命令会在线生成一部新作品。选题通过标准输入传入。

~~~sh
make build
printf '%s\n' '{"topic":"为什么连续奇数的和是平方数？","duration":"约 60 秒","audio":"full"}' \
  | macos/Build/SciMotion.app/Contents/MacOS/SciMotion --make-video --allow-online
~~~

`audio` 可选 `full`、`voice` 或 `none`，分别对应旁白与配乐、仅旁白或无声。`--allow-online` 是对本次在线制作的明确确认。退出码 0 表示通过检查，2 表示文件已生成但需复核，1 表示制作失败，64 表示参数无效。

### 下载中断怎么办

| 遇到的情况 | 应用怎样处理 |
| --- | --- |
| 音频已生成，传输中断 | 自动查询原任务一次，仅补取缺失文件。持续断网时保留本机记录，网络恢复后在原作品中选「取回原音轨」。 |
| 重复提交相同的制作请求 | 在同一台 Mac、账号、工作区和作品库内保留原工程及本机记录时，复用成片或恢复原音轨。已有完整音轨时可离线重新导出。 |
| 生成是否受理无法确认 | 暂停并提示核对 Sound 历史。请保留原工程和本机记录。旧版未留下记录的任务无法自动匹配。 |
| 有声工程缺少音轨 | 阻止无声导出。已完成的段落可试听，修改台词后的单段补录需确认，会使用声音额度。 |

保存位置与恢复限制见[安全说明](SECURITY.md)。

应用使用本机临时签名，当前提供源码构建方式。`scene.cjs` 是可执行代码，只运行可信工程。请先阅读[安全和隐私说明](SECURITY.md)。

## 自己做一个镜头

~~~sh
node engine/scripts/studio.cjs init output/first
node engine/scripts/studio.cjs check output/first --silent
node engine/scripts/studio.cjs still output/first 5 960
node engine/scripts/studio.cjs draft output/first --silent
node engine/scripts/studio.cjs render output/first --silent
~~~

`init` 需要空目录。打开 [episode.json](engine/assets/starter/episode.json) 看时间轴如何组织，再看 [scene.cjs](engine/assets/starter/scene.cjs) 如何根据时间逐帧绘制。修改时编辑 `output/first/` 内的副本。命令行重复导出会更新同名文件。

## 项目文档

[制作指南](engine/GUIDE.md) · [架构与数据流](docs/ARCHITECTURE.md) · [更新记录](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [开源发布流程](docs/PUBLISHING.md)

项目采用 [Apache License 2.0](LICENSE)，版权说明见 [NOTICE](NOTICE)。依赖和用户自行添加的素材保留各自的许可条款。
