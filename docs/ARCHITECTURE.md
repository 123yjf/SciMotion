# 一个镜头如何变成视频

应用和命令行共用同一套工程格式。`episode.json` 决定每个时间点讲什么，`scene.cjs` 决定这一刻画什么。渲染器把时间统一为秒，用同一条时间轴驱动画面、字幕和声音。

~~~mermaid
flowchart TD
  A[本地演示] --> C[独立工程]
  B[选题或修改要求] -->|确认后在线制作| Q[Codex CLI]
  Q --> C
  C --> E[episode.json 时间轴]
  C --> F[scene.cjs 逐帧绘图]
  C --> G[可选音频]
  E --> H[分镜与 SRT]
  E --> I[画布与字幕]
  F --> I
  G --> J[FFmpeg 混音]
  I --> K[FFmpeg 编码]
  I --> L[封面与静帧]
  J --> K
  K --> M[MP4]
~~~

## 从分镜到成片

1. [SwiftUI](../macos/Sources) 收集制作选项。应用用标准输入把任务交给 [worker](../macos/Support/worker.cjs)，通过逐行 JSON 事件刷新进度。每次修改和重新导出都建立独立副本。
2. [工程清单](../engine/assets/starter/episode.json) 中的分镜使用全片时间。每段字幕使用该段内的相对时间。渲染器先累加段长，把字幕变为全片时间，再检查段落、帧率与边界。
3. [场景](../engine/assets/starter/scene.cjs) 的 `prepare(api)` 返回绘制函数。渲染第 `i` 帧时传入 `i / fps`、当前分镜和封面标记。[画笔](../engine/scripts/ink.cjs) 使用 1920 × 1080 逻辑坐标，静帧与预演复用同样的绘图逻辑。
4. [渲染器](../engine/scripts/studio.cjs) 叠加标题与字幕，按需合成音轨，再交给 FFmpeg 编码。无声模式跳过音频。预演使用 960 × 540 和 15 fps，正式导出使用清单帧率。

## 测试范围

`make test` 在临时目录创建示例、校验字幕、检查路径与拒绝无效输入，用合成噪声测试本地音频。`make test-app` 编译应用，直接测试应用包里的 worker，包括完整视频解码、取消和保留旧版。两者都不调用在线模型。

应用使用系统工具路径和默认作品库。命令行直接运行工程内的 JavaScript。上线前请阅读[安全说明](../SECURITY.md)。
