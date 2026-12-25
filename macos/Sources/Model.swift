import AVFoundation
import AppKit
import Combine
import Foundation

extension URL {
  func file(_ component: String) -> URL { appendingPathComponent(component) }
  var exists: Bool { FileManager.default.fileExists(atPath: path) }
}
let fileManager = FileManager.default
let userDir = fileManager.homeDirectoryForCurrentUser
let suite = Bundle.main.resourceURL!.file("engine")
let engine = suite.file("scripts/studio.cjs")
let renderer = Bundle.main.resourceURL!.file("worker.cjs")
func binary(_ name: String) -> URL? {
  ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", userDir.file(".local/bin").path]
    .map { URL(fileURLWithPath: $0).file(name) }.first {
      fileManager.isExecutableFile(atPath: $0.path)
    }
}
func object(_ url: URL) -> [String: Any]? {
  guard let d = try? Data(contentsOf: url), d.count < 10_000_000 else { return nil }
  return (try? JSONSerialization.jsonObject(with: d)) as? [String: Any]
}
func clockText(_ sec: Double) -> String {
  guard sec.isFinite && sec >= 0 && sec < 10_000_000 else { return "--:--" }
  let s = Int(sec)
  return String(format: "%02d:%02d", s / 60, s % 60)
}
func sizeText(_ url: URL?) -> String {
  guard let f = url, let n = try? f.resourceValues(forKeys: [.fileSizeKey]).fileSize else {
    return ""
  }
  return ByteCountFormatter.string(fromByteCount: Int64(n), countStyle: .file)
}
func currentRoot() -> URL {
  if let temp = ProcessInfo.processInfo.environment["SCIMOTION_LIBRARY"], !temp.isEmpty {
    return URL(fileURLWithPath: temp)
  }

  return userDir.file("Movies/SciMotion")
}
enum Kind: String, CaseIterable, Identifiable {
  case film, draft, text
  var id: String { rawValue }
  var label: String {
    switch self {
    case .film: return "完整视频"
    case .draft: return "无声预演"
    case .text: return "只写分镜"
    }
  }
}
enum Voice: String, CaseIterable, Identifiable {
  case full, voice, none
  var id: String { rawValue }
  var label: String {
    switch self {
    case .full: return "普通话旁白与原创配乐"
    case .voice: return "只用普通话旁白"
    case .none: return "无声，保留字幕"
    }
  }
}
struct Brief: Codable {
  var root = ""
  var action = "new", topic = "", material = "", audience = "零基础观众", duration = "约 90 秒"
  var audio = "none", kind = "film", source = "", index = 0, change = ""
  var minutes = [3, 1]
  var voiceIndex = 0
}
struct Chapter: Identifiable {
  let id: Int
  var at: Double
  var title, section, detail, speech: String
}
struct Project: Identifiable {
  var id: String { folder.path }
  let folder: URL
  let title: String, subtitle: String, seconds: Double, date: Date
  let scenes: [Chapter]
  let movie: URL?, poster: URL?, script: URL?, srt: URL?
  var stamp: Date
  var status: String
  let note: String, summary: String, audio: String
  let needsAudio: Bool
  let capturedVoice: Int
  struct Passage: Identifiable {
    let id: Int, file: URL, title: String, words: String
  }
  let passages: [Passage]
  var source: URL { folder.file("episode.json") }
  var hasScene: Bool { folder.file("scene.cjs").exists }
  var isDraft: Bool { movie?.lastPathComponent.contains("预演") == true }
  var iconName: String {
    movie != nil ? "play.rectangle.fill" : script != nil ? "text.document" : "film.stack"
  }
  var stateLabel: String {
    if status == "partial" { return "待检查" }
    if needsAudio && hasScene && status != "running" { return "音轨待取回" }
    if status == "failed" { return "未完成" }
    if status == "cancelled" { return "已停止" }
    if status == "running" { return "制作中" }
    if movie != nil { return isDraft ? "预演" : "已导出" }
    return script != nil ? "分镜" : "工程"
  }
  init?(_ base: URL) {
    let doc = object(base.file("episode.json")) ?? [:]
    let meta = object(base.file(".workshop.json")) ?? [:]
    guard !doc.isEmpty || !meta.isEmpty else { return nil }
    let directory = base.file("成片")
    let names = [meta["video"] as? String, "科普动画.mp4", "无声动画.mp4", "预演.mp4", "无声预演.mp4"].compactMap
    { $0 }
    let movieURL =
      names.filter { !$0.contains("/") }.map { directory.file($0) }.first { $0.exists }
      ?? ((try? fileManager.contentsOfDirectory(
        at: directory, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]))?.first {
          $0.pathExtension.lowercased() == "mp4"
        })
    folder = base
    movie = movieURL
    func find(_ n: String) -> URL? {
      let f = directory.file(n)
      return f.exists ? f : nil
    }
    poster = find("封面.png")
    script = find("脚本与分镜.md")
    srt = find("字幕.srt")
    let name = doc["title"] as? String
    let example =
      name == "烧水三分钟，洗杯一分钟，几分钟能泡茶？" && movieURL == nil && !base.lastPathComponent.contains("烧水")
    title = (!example ? name : nil) ?? meta["title"] as? String ?? base.lastPathComponent
    subtitle = doc["series"] as? String ?? ""
    note = meta["note"] as? String ?? ""
    summary = meta["summary"] as? String ?? ""
    status = meta["status"] as? String ?? ""
    date = (try? base.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? Date.distantPast
    stamp =
      (try? (movieURL ?? base.file("episode.json")).resourceValues(forKeys: [
        .contentModificationDateKey
      ]).contentModificationDate) ?? date
    let parts = doc["parts"] as? [[String: Any]] ?? []
    var span: Double = 0
    var spoken: [(Double, String)] = []
    for part in parts {
      for cue in part["cues"] as? [[Any]] ?? [] where cue.count >= 3 {
        if let from = cue[0] as? NSNumber, let text = cue[2] as? String {
          spoken.append((span + from.doubleValue, text))
        }
      }
      span += (part["seconds"] as? NSNumber)?.doubleValue ?? 0
    }
    seconds = example ? 0 : span
    let tracks = parts.compactMap { $0["file"] as? String }
    let soundOK =
      !tracks.isEmpty && tracks.count == parts.count && tracks.allSatisfy { base.file($0).exists }
    let intended = meta["audio"] as? String
    let requested =
      intended == "full" || intended == "voice"
      ? intended! : (soundOK ? (doc["music"] == nil ? "voice" : "full") : "none")
    audio = requested
    capturedVoice = meta["voiceIndex"] as? Int ?? 0
    let score = doc["music"] as? String
    let scoreOK = score.map { base.file($0).exists } ?? false
    needsAudio =
      requested != "none"
      && (!soundOK || (requested == "full" && !scoreOK) || meta["soundPending"] as? Bool == true)
    passages = parts.enumerated().compactMap { idx, p in
      guard let ref = p["file"] as? String, ref.hasPrefix("audio/voice-"), !ref.contains(".."),
        let rows = p["cues"] as? [[Any]]
      else { return nil }
      let file = base.file(ref).resolvingSymlinksInPath()
      guard file.path.hasPrefix(base.resolvingSymlinksInPath().path + "/"), file.exists else {
        return nil
      }
      return Passage(
        id: idx, file: file, title: "第 \(idx+1) 段",
        words: rows.compactMap { $0.count > 2 ? $0[2] as? String : nil }.joined(separator: "\n"))
    }
    let raw = doc["chapters"] as? [[Any]] ?? []
    var items: [Chapter] = []
    if !example {
      for row in raw where row.count >= 2 {
        guard let a = row[0] as? NSNumber, let text = row[1] as? String else { continue }
        items.append(
          Chapter(
            id: items.count, at: a.doubleValue, title: text,
            section: row.count > 2 ? row[2] as? String ?? "" : "",
            detail: row.count > 3 ? row[3] as? String ?? "" : "", speech: ""))
      }
    }
    for i in items.indices {
      let a = items[i].at
      let b = i + 1 < items.count ? items[i + 1].at : span + 0.1
      items[i].speech = spoken.filter { $0.0 + 0.025 >= a && $0.0 + 0.025 < b }.map { $0.1 }
        .joined()
    }
    scenes = items
  }
}
final class ProgressPipe: @unchecked Sendable {
  let proc = Process()
  private let queue = DispatchQueue(label: "org.scimotion.studio.worker", qos: .userInitiated)
  func execute(
    _ brief: Brief, node: URL, callback: @escaping @MainActor ([String: Any]) -> Void,
    done: @escaping @MainActor (Int32) -> Void
  ) throws {
    let data = try JSONEncoder().encode(brief)
    let input = Pipe()
    let output = Pipe()
    proc.executableURL = node
    proc.arguments = [renderer.path]
    proc.standardInput = input
    proc.standardOutput = output
    proc.standardError = FileHandle.nullDevice
    proc.currentDirectoryURL = URL(fileURLWithPath: brief.root)
    proc.environment = [
      "PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
      "HOME": userDir.path, "USER": NSUserName(), "TMPDIR": NSTemporaryDirectory(),
      "LANG": "zh_CN.UTF-8", "SHELL": "/bin/zsh",
    ]
    try proc.run()
    try? input.fileHandleForReading.close()
    try? output.fileHandleForWriting.close()
    queue.async { [self] in
      let stream = output.fileHandleForReading
      var rest = Data()
      repeat {
        let bytes = stream.availableData
        if bytes.isEmpty { break }
        rest.append(bytes)
        while let end = rest.firstIndex(of: 10) {
          let line = rest.prefix(upTo: end)
          if let event = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any] {
            DispatchQueue.main.async { callback(event) }
          }
          rest.removeSubrange(...end)
        }
      } while true
      proc.waitUntilExit()
      let status = proc.terminationStatus
      DispatchQueue.main.async { done(status) }
    }
    try input.fileHandleForWriting.write(contentsOf: data)
    try input.fileHandleForWriting.close()
  }
  func stop() { if proc.isRunning { proc.terminate() } }
}

enum Inspector { case create, edit, task, offline }
@MainActor final class Desk: ObservableObject {
  static let shared = Desk()
  let root = currentRoot().resolvingSymlinksInPath()
  @Published var projects: [Project] = []
  @Published var selection: String?
  @Published var mode: Inspector = .create
  @Published var topic = ""
  @Published var material = ""
  @Published var audience = "零基础观众"
  @Published var duration = "约 90 秒"
  @Published var editRequest = ""
  @Published var kind: Kind = .film
  @Published var voice: Voice = .none
  @Published var voiceIndex = 0
  @Published var voiceChoices: [String] = []
  @Published var laneNotes: [String: String] = [:]
  @Published var accessText = "制作前将检查登录和声音服务"
  @Published var checking = false
  @Published var accessOK: Bool?
  private var accessPipe: ProgressPipe?
  var terminal = false
  func checkAccess() {
    guard cli, let node = binary("node"), !inProgress else { return }
    accessPipe?.stop()
    let task = ProgressPipe()
    accessPipe = task
    checking = true
    accessText = "正在检查服务，不提交生成任务…"
    accessOK = nil
    var b = Brief()
    b.action = "preflight"
    b.audio = kind == .film ? voice.rawValue : "none"
    b.root = root.path
    do {
      try task.execute(
        b, node: node,
        callback: { [weak self, weak task] e in
          guard let self, let task, self.accessPipe === task else { return }
          let msg = e["message"] as? String ?? ""
          let voices = e["voices"] as? [String] ?? []
          self.voiceChoices = voices.enumerated().map {
            "普通话 · " + $0.element + " " + String($0.offset + 1)
          }
          if self.voiceIndex >= voices.count { self.voiceIndex = 0 }
          self.accessOK = e["online"] as? Bool == true && msg.isEmpty
          self.accessText = msg.isEmpty ? (voices.isEmpty ? "Codex 已登录" : "已登录 · Sound 可用") : msg
        },
        done: { [weak self, weak task] _ in
          guard let self, let task, self.accessPipe === task else { return }
          self.checking = false
          if self.accessOK == nil { self.accessText = "服务检查中断，请重新检查。" }
          self.accessPipe = nil
        })
    } catch {
      checking = false
      accessText = "服务检查失败，请检查安装。"
      accessOK = false
    }
  }
  func retake(_ part: Project.Passage, words: String) {
    guard let p = selected else { return }
    var b = Brief()
    b.action = "retake"
    b.topic = p.title
    b.source = p.id
    b.change = words
    b.index = part.id
    b.audio = p.audio
    b.voiceIndex = p.capturedVoice
    start(b)
  }
  @Published var heat = 3
  @Published var wash = 1
  @Published var activeShot = 0
  @Published var editShot = 0
  @Published var playing = false
  @Published var showRun = false
  @Published var stopping = false
  @Published var showGuide = false
  @Published var inProgress = false
  @Published var runningTitle = ""
  @Published var message = ""
  @Published var note = ""
  @Published var lastError = ""
  @Published var libraryError = ""
  @Published var issue: Notice?
  @Published var fraction: Double?
  @Published var started = Date()
  @Published var phase = 0
  @Published var jobFolder: String?
  @Published var jobKind = "film"
  @Published var jobAudio = "full"
  @Published var jobAction = ""
  @Published var resultKind = ""
  @Published var taskLogs: [String] = []
  @Published var pendingTemplate = false
  @Published var focusCount = 0
  let player = AVPlayer()
  var playerToken: Any?, didEnd: NSObjectProtocol?
  var target: Brief?, retry: Brief?
  var pipe: ProgressPipe?
  let audiences = ["零基础观众", "理工科学生", "研究人员", "中小学生"]
  let durations = ["约 20 秒", "约 60 秒", "约 90 秒", "约 3 分钟", "约 5 分钟", "约 9 分钟", "按内容决定"]
  var selected: Project? { projects.first { $0.id == selection } }
  var editing: Chapter? { selected?.scenes.first { $0.id == editShot } }
  var ready: Bool { !topic.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !inProgress }
  var available: Bool {
    engine.exists && binary("node") != nil && binary("ffmpeg") != nil && binary("ffprobe") != nil
  }
  var cli: Bool { binary("codex") != nil }
  var stages: [String] {
    if jobAction == "export" { return ["复制工程", "本机合成", "检查结果"] }
    if jobKind == "text" { return ["核实选题", "撰写分镜", "核对文稿"] }
    if jobAction == "template" { return ["计算时间", "绘制画面", "核对成片"] }
    return ["准备选题", "口播与分镜", "场景动画"]
      + (jobAudio == "none" ? [] : [jobAudio == "voice" ? "普通话旁白" : "配音与配乐"]) + ["渲染视频", "检查成片"]
  }
  var step: Int {
    if jobAction == "export" || jobAction == "template" {
      return phase == 5 ? 2 : phase >= 4 ? 1 : 0
    }
    if jobKind == "text" { return phase == 5 ? 2 : min(phase, 1) }
    return jobAudio == "none" && phase >= 3 ? max(2, phase - 1) : phase
  }
  init() {
    refresh()
    player.actionAtItemEnd = .pause
    playerToken = player.addPeriodicTimeObserver(
      forInterval: CMTime(value: 1, timescale: 4), queue: .main
    ) { [weak self] at in
      Task { @MainActor in
        guard let self, self.playing, let p = self.selected else { return }
        if let n = p.scenes.last(where: { $0.at <= at.seconds + 0.025 })?.id, self.activeShot != n {
          self.activeShot = n
        }
      }
    }
  }
  func refresh(focus: String? = nil) {
    let prev = selected
    do {
      try fileManager.createDirectory(
        at: root, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
      let list = try fileManager.contentsOfDirectory(
        at: root, includingPropertiesForKeys: [.isDirectoryKey, .isSymbolicLinkKey],
        options: [.skipsHiddenFiles])
      let newList = list.compactMap { u -> Project? in
        guard let v = try? u.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey]),
          v.isDirectory == true, v.isSymbolicLink != true
        else { return nil }
        return Project(u)
      }.sorted { $0.date > $1.date }
      projects = newList
      libraryError = ""
      let target = focus ?? selection
      let next =
        newList.first { $0.id == target } ?? newList.first { $0.movie != nil } ?? newList.first
      if prev?.id != next?.id || prev?.movie != next?.movie || prev?.stamp != next?.stamp {
        resetPlayer()
        selection = next?.id
        activeShot = 0
        if mode == .edit { mode = .create }
      }
    } catch { libraryError = "无法打开作品库。" + error.localizedDescription }
  }
  func select(_ p: Project) {
    if selection != p.id {
      resetPlayer()
      activeShot = 0
      selection = p.id
      if mode == .edit { mode = .create }
    }
    if p.id == jobFolder && inProgress { mode = .task }
  }
  func resetPlayer() {
    player.pause()
    player.replaceCurrentItem(with: nil)
    playing = false
  }
  func watch(_ at: Double = 0) {
    guard let url = selected?.movie else { return }
    if !playing {
      player.replaceCurrentItem(with: AVPlayerItem(url: url))
      playing = true
    }
    player.seek(
      to: CMTime(seconds: at, preferredTimescale: 600), toleranceBefore: .zero,
      toleranceAfter: .zero)
    player.play()
  }
  func newVideo() {
    mode = .create
    focusCount += 1
  }
  func edit(_ c: Chapter) {
    guard !inProgress else {
      mode = .task
      return
    }
    player.pause()
    activeShot = c.id
    if playing {
      player.seek(
        to: CMTime(seconds: c.at, preferredTimescale: 600), toleranceBefore: .zero,
        toleranceAfter: .zero)
    }
    editShot = c.id
    editRequest = ""
    mode = .edit
  }
  func compose(_ action: String) {
    var b = Brief()
    b.action = action
    b.voiceIndex = voiceIndex
    b.topic = topic.trimmingCharacters(in: .whitespacesAndNewlines)
    b.material = material
    b.audience = audience
    b.duration = duration
    b.audio = kind == .film ? voice.rawValue : "none"
    b.kind = kind.rawValue
    if action == "template" {
      b.topic = "烧水和洗杯子能省多久"
      b.minutes = [heat, wash]
      b.kind = "film"
      b.audio = "none"
      b.material = ""
    } else if action == "export" || action == "revise" || action == "recover" {
      guard let p = selected else { return }
      b.source = p.id
      b.topic = p.title
      b.duration = "保持原时间轴 " + clockText(p.seconds)
      b.kind = "film"
      b.audio = p.audio
      b.voiceIndex = p.capturedVoice
      b.material = ""
      if action == "revise" {
        guard let c = editing else { return }
        b.index = c.id
        b.change = editRequest
        if !p.hasScene && p.movie == nil {
          b.kind = "text"
          b.audio = "none"
        }
      }
    }
    start(b)
  }
  func continueProject() {
    guard let p = selected else { return }
    topic = p.title
    material = "沿用本机已有分镜。请读取此文件的时间轴和口播，并据此制作视频。" + p.source.path
    kind = .film
    duration = "按内容决定"
    newVideo()
  }
  func start(_ input: Brief) {
    if inProgress {
      mode = .task
      return
    }
    guard available else {
      issue = Notice("请检查 Node.js、FFmpeg、FFprobe 和内置引擎。")
      return
    }
    guard let node = binary("node"), renderer.exists, root.exists else {
      issue = Notice("作品库或应用文件不可用，请检查目录权限。")
      return
    }
    guard !input.topic.isEmpty else {
      issue = Notice("请先写下一句选题。")
      return
    }
    var b = input
    b.root = root.path
    if b.action == "new" && b.topic.count > 450 {
      issue = Notice("请把选题缩短到 450 字，多余内容可放在补充资料中。")
      return
    }
    if ["new", "revise", "retake", "recover"].contains(b.action) && !terminal {
      guard cli else {
        issue = Notice("在线制作需要本机 Codex CLI。也可以先从左下角试做本地演示。")
        return
      }
      let consent = NSAlert()
      consent.messageText = "提交至 Codex 制作？"
      consent.informativeText =
        "选题、材料路径、文件内容和相关工程可能由在线服务处理，并使用当前登录账号的额度。请勿添加机密资料。"
        + (b.audio == "none" ? "" : " 本次还将尝试使用在线声音服务。")
      if b.action == "recover" {
        consent.messageText = "取回原有音轨？"
        consent.informativeText = "只查询已有的 Sound 任务并下载缺少的音轨，不重新生成。将在副本中运行本工程的场景脚本，请只处理可信工程。"
      } else if b.action == "retake" {
        consent.messageText = "仅重录选中段落？"
        consent.informativeText = "修改后的台词将提交至 Sound，可能使用声音额度。其他音轨保留，原工程不变。"
      }
      consent.addButton(withTitle: "取消")
      consent.addButton(withTitle: "继续制作")
      guard consent.runModal() == .alertSecondButtonReturn else { return }
    }
    target = b
    retry = nil
    resultKind = ""
    lastError = ""
    note = ""
    message = "正在准备独立的工程目录"
    stageReset(b)
    mode = .task
    inProgress = true
    stopping = false
    showRun = true
    player.pause()
    let run = ProgressPipe()
    pipe = run
    do {
      try run.execute(
        b, node: node, callback: { [weak self] e in self?.event(e) },
        done: { [weak self] code in
          guard let self else { return }
          if self.pipe !== run { return }
          self.pipe = nil
          if self.inProgress {
            self.finish(
              self.stopping ? "cancelled" : "failed",
              self.stopping ? "任务已停止" : "制作程序退出（\(code)）。请检查依赖和目录权限。")
          }
        })
    } catch { finish("failed", error.localizedDescription) }
  }
  func stageReset(_ b: Brief) {
    taskLogs = []
    laneNotes = [:]
    runningTitle = b.topic
    phase = 0
    jobAction = b.action
    jobKind = b.kind
    jobAudio = b.audio
    fraction = nil
    jobFolder = nil
    started = Date()
  }
  func event(_ e: [String: Any]) {
    let msg = e["message"] as? String ?? ""
    if terminal {
      print(msg)
      fflush(stdout)
    }
    switch e["type"] as? String {
    case "lane":
      if let lane = e["lane"] as? String { laneNotes[lane] = msg }
    case "project":
      jobFolder = e["path"] as? String
      refresh()
    case "progress":
      phase = e["stage"] as? Int ?? phase
      message = msg
      fraction = e["progress"] as? Double
      if phase == 4 && fraction != nil && taskLogs.last?.hasPrefix("正在渲染第") == true {
        taskLogs.removeLast()
      }
      taskLogs.append(msg)
    case "note": note = msg
    case "complete":
      phase = 5
      finish(e["status"] as? String ?? "done", msg)
    case "cancelled": finish("cancelled", msg)
    case "failed": finish("failed", msg)
    default: break
    }
  }
  func finish(_ status: String, _ msg: String) {
    inProgress = false
    stopping = false
    message = msg
    resultKind = status
    if status == "failed" || status == "cancelled" {
      if jobAudio == "none" || jobAction == "export" { retry = target }
      lastError = msg
    }
    let ok = status == "done" || status == "partial"
    refresh(focus: ok ? jobFolder : nil)
    if terminal {
      print("SciMotion · " + status)
      fflush(stdout)
      exit(status == "done" ? 0 : status == "partial" ? 2 : 1)
    }
    if ok && !NSApp.isActive { NSApp.requestUserAttention(.informationalRequest) }
    if ok && jobAction == "new"
      && topic.trimmingCharacters(in: .whitespacesAndNewlines) == target?.topic
    {
      topic = ""
      material = ""
    }
  }
  func cancel() {
    if inProgress && !stopping {
      stopping = true
      pipe?.stop()
    }
  }
  func open(_ url: URL) {
    if url.exists { NSWorkspace.shared.open(url) } else { issue = Notice("文件还未生成或路径发生了变化。") }
  }
  func reveal(_ url: URL) { NSWorkspace.shared.activateFileViewerSelecting([url]) }
  func saveVideo() {
    guard let p = selected, let f = p.movie else { return }
    let dialog = NSSavePanel()
    dialog.allowedContentTypes = [.mpeg4Movie]
    dialog.nameFieldStringValue =
      String(p.title.prefix(42)).replacingOccurrences(of: "/", with: "-") + ".mp4"
    dialog.canCreateDirectories = true
    guard dialog.runModal() == .OK, let target = dialog.url,
      target.standardizedFileURL != f.standardizedFileURL
    else { return }
    do {
      let tmp = target.deletingLastPathComponent().file("." + UUID().uuidString + ".mp4")
      try fileManager.copyItem(at: f, to: tmp)
      if target.exists {
        _ = try fileManager.replaceItemAt(target, withItemAt: tmp)
      } else {
        try fileManager.moveItem(at: tmp, to: target)
      }
      reveal(target)
    } catch { issue = Notice(error.localizedDescription) }
  }
  struct Notice: Identifiable {
    let id = UUID()
    let message: String
    init(_ s: String) { message = s }
  }
}
