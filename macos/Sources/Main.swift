import AVKit
import AppKit
import Foundation
import SwiftUI

@MainActor final class WorkshopApp: NSObject, NSApplicationDelegate, NSWindowDelegate {
  var window: NSWindow!
  let desk = Desk.shared
  func applicationDidFinishLaunching(_ notification: Notification) {
    NSApp.appearance = NSAppearance(named: .aqua)
    makeMenu()
    let usable = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    let size = NSSize(
      width: min(1330, max(1040, usable.width - 56)), height: min(854, max(676, usable.height - 46))
    )
    let w = NSWindow(
      contentRect: NSRect(origin: .zero, size: size),
      styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
      backing: .buffered, defer: false)
    window = w
    w.title = "SciMotion"
    w.titleVisibility = .hidden
    w.titlebarAppearsTransparent = true
    w.delegate = self
    w.isReleasedWhenClosed = false
    w.contentMinSize = NSSize(width: 1040, height: 676)
    w.isMovableByWindowBackground = true
    let content = NSHostingView(rootView: StudioView(desk: desk))
    content.sizingOptions = []
    w.contentView = content
    w.setContentSize(size)
    w.center()
    w.setFrameAutosaveName("ScienceWorkshop-1.0")
    w.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    #if DEBUG
      performTests()
    #endif
  }
  func makeMenu() {
    let main = NSMenu()
    func menu(_ title: String) -> NSMenu {
      let m = NSMenu(title: title)
      let i = NSMenuItem()
      i.submenu = m
      main.addItem(i)
      return m
    }
    let app = menu("SciMotion")
    app.addItem(withTitle: "关于SciMotion", action: #selector(showGuide), keyEquivalent: "").target =
      self
    app.addItem(withTitle: "设置与帮助…", action: #selector(showGuide), keyEquivalent: ",").target = self
    app.addItem(.separator())
    app.addItem(
      withTitle: "隐藏SciMotion", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(
      withTitle: "退出SciMotion", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    let f = menu("文件")
    f.addItem(withTitle: "新建视频", action: #selector(newVideo), keyEquivalent: "n").target = self
    f.addItem(withTitle: "打开作品库", action: #selector(openLibrary), keyEquivalent: "o").target = self
    f.addItem(withTitle: "刷新作品库", action: #selector(refresh), keyEquivalent: "r").target = self
    f.addItem(withTitle: "另存视频…", action: #selector(saveFilm), keyEquivalent: "s").target = self
    f.addItem(.separator())
    f.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    let e = menu("编辑")
    for (n, s, k) in [
      ("撤销", "undo:", "z"), ("重做", "redo:", "Z"), ("剪切", "cut:", "x"), ("复制", "copy:", "c"),
      ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a"),
    ] { e.addItem(withTitle: n, action: NSSelectorFromString(s), keyEquivalent: k) }
    let win = menu("窗口")
    win.addItem(
      withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    win.addItem(withTitle: "显示工坊", action: #selector(front), keyEquivalent: "1").target = self
    NSApp.windowsMenu = win
    NSApp.mainMenu = main
  }
  @objc func front() { window.makeKeyAndOrderFront(nil) }
  @objc func showGuide() {
    front()
    desk.showGuide = true
  }
  @objc func newVideo() {
    front()
    desk.newVideo()
  }
  @objc func openLibrary() { desk.open(desk.root) }
  @objc func refresh() { desk.refresh() }
  @objc func saveFilm() { desk.saveVideo() }
  func windowWillClose(_ notification: Notification) { desk.player.pause() }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    front()
    return true
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    !desk.inProgress
  }
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    if !desk.inProgress { return .terminateNow }
    let a = NSAlert()
    a.messageText = "视频还在制作中"
    a.informativeText = "退出会停止本机制作，已保存的文件会保留。也可以关闭窗口，让任务继续运行。"
    a.addButton(withTitle: "继续制作")
    a.addButton(withTitle: "停止并退出")
    if a.runModal() == .alertFirstButtonReturn { return .terminateCancel }
    desk.cancel()
    return .terminateNow
  }
  #if DEBUG
    func performTests() {
      guard let path = ProcessInfo.processInfo.environment["SCIMOTION_CAPTURE"],
        ProcessInfo.processInfo.environment["SCIMOTION_LIBRARY"]?.isEmpty == false
      else { return }
      let dir = URL(fileURLWithPath: path)
      let mode = ProcessInfo.processInfo.environment["SCIMOTION_TEST_ACTION"] ?? "home"
      if mode == "local" {
        desk.mode = .offline
        desk.heat = 5
        desk.wash = 3
        desk.compose("template")
      }
      if mode == "editor", let shot = desk.selected?.scenes.dropFirst(2).first { desk.edit(shot) }
      if mode == "preview" {
        desk.player.isMuted = true
        desk.watch(14.5)
      }
      if mode == "small" { window.setContentSize(NSSize(width: 1050, height: 680)) }
      if mode == "guide" { desk.showGuide = true }
      func capture(_ name: String) {
        guard let v = window.contentView,
          let bitmap = v.bitmapImageRepForCachingDisplay(in: v.bounds)
        else { return }
        v.cacheDisplay(in: v.bounds, to: bitmap)
        try? bitmap.representation(using: .png, properties: [:])?.write(to: dir.file(name + ".png"))
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + (mode == "preview" ? 5.4 : 1.25)) { [self] in
        capture(mode)
        if mode == "local" {
          checkLocal(dir)
          return
        }
        let report =
          "projects=\(desk.projects.count) selected=\(desk.selected?.title ?? "nil") playerTime=\(desk.player.currentTime().seconds) playerState=\(desk.player.currentItem?.status.rawValue ?? -1) rate=\(desk.player.rate) error=\(desk.player.currentItem?.error?.localizedDescription ?? "none")"
        try? report.write(to: dir.file(mode + ".txt"), atomically: true, encoding: .utf8)
        NSApp.terminate(nil)
      }
    }
    func checkLocal(_ dir: URL) {
      if desk.inProgress {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.checkLocal(dir)
        }
        return
      }
      let report =
        "result=\(desk.resultKind) message=\(desk.message) video=\(desk.selected?.movie?.lastPathComponent ?? "nil")"
      try? report.write(to: dir.file("local.txt"), atomically: true, encoding: .utf8)
      NSApp.terminate(nil)
    }
  #endif
}
private struct TerminalInput: Decodable {
  let topic: String
  var material: String?, duration: String?, audio: String?, voiceIndex: Int?
}
@main enum Launch {
  @MainActor static func main() {
    let application = NSApplication.shared
    let flags = Array(CommandLine.arguments.dropFirst())
    if flags.first == "--make-video" {
      // A deliberate terminal invocation uses the same production controller as the form.
      guard flags == ["--make-video", "--allow-online"],
        let data = try? FileHandle.standardInput.readToEnd(),
        let payload = try? JSONDecoder().decode(TerminalInput.self, from: data),
        !payload.topic.isEmpty, payload.topic.count <= 450,
        let audio = Voice(rawValue: payload.audio ?? "full")
      else {
        print("请通过标准输入提供选题，并显式传入 --make-video --allow-online。")
        exit(64)
      }
      application.setActivationPolicy(.prohibited)
      let desk = Desk.shared
      desk.terminal = true
      desk.topic = payload.topic
      desk.material = payload.material ?? ""
      desk.voice = audio
      desk.duration = payload.duration ?? "约 60 秒"
      desk.voiceIndex = payload.voiceIndex ?? 0
      guard desk.voiceIndex >= 0, desk.durations.contains(desk.duration) else {
        print("片长或声音选择无效")
        exit(64)
      }
      desk.compose("new")
      guard desk.inProgress else {
        print("无法启动，请检查运行依赖与作品库。")
        exit(1)
      }
      application.run()
      return
    }
    let delegate = WorkshopApp()
    application.setActivationPolicy(.regular)
    application.delegate = delegate
    withExtendedLifetime(delegate) { application.run() }
  }
}
