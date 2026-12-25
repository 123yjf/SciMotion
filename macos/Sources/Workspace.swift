import AVKit
import AppKit
import SwiftUI
import UniformTypeIdentifiers

extension Color {
  init(rgb: Int) {
    self.init(
      .sRGB, red: Double(rgb >> 16 & 255) / 255, green: Double(rgb >> 8 & 255) / 255,
      blue: Double(rgb & 255) / 255)
  }
  static let ocean = Color(rgb: 0x087D73), ink = Color(rgb: 0x172D3B), quiet = Color(rgb: 0x60727D)
  static let paper = Color(rgb: 0xF7F9FA), rails = Color(rgb: 0xF0F4F5), rule = Color(rgb: 0xE1E7E9)
  static let wash = Color(rgb: 0xDDF1ED), sun = Color(rgb: 0xD36639)
}
struct AccentButton: ButtonStyle {
  @Environment(\.isEnabled) var enabled
  var small = false
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.font(.system(size: small ? 13 : 14, weight: .semibold))
      .foregroundStyle(Color.white).frame(maxWidth: .infinity)
      .frame(height: small ? 35 : 43).contentShape(Rectangle())
      .background(
        RoundedRectangle(cornerRadius: 10).fill(enabled ? Color.ocean : Color(rgb: 0x86AAA7))
      )
      .opacity(configuration.isPressed ? 0.78 : 1)
  }
}
struct Flat: ButtonStyle {
  var tint = Color.ink
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.foregroundStyle(tint).opacity(configuration.isPressed ? 0.55 : 1)
      .contentShape(Rectangle())
  }
}
struct SoftIcon: View {
  var icon: String
  var help: String
  var action: () -> Void
  @State private var hot = false
  var body: some View {
    Button(action: action) {
      Image(systemName: icon).font(.system(size: 14, weight: .medium)).frame(width: 27, height: 27)
        .background(RoundedRectangle(cornerRadius: 7).fill(hot ? Color.ink.opacity(0.07) : .clear))
    }
    .buttonStyle(Flat(tint: hot ? .ink : .quiet)).help(help).accessibilityLabel(help).onHover {
      hot = $0
    }
  }
}
struct Rule: View {
  var vertical = false
  var body: some View {
    if vertical {
      Rectangle().fill(Color.rule).frame(width: 1)
    } else {
      Rectangle().fill(Color.rule).frame(height: 1)
    }
  }
}
struct Thumb: View {
  let project: Project
  var body: some View {
    Group {
      if let file = project.poster, let image = NSImage(contentsOf: file) {
        Image(nsImage: image).resizable().scaledToFill()
      } else {
        ZStack {
          LinearGradient(
            colors: [.ink, Color(rgb: 0x2D5C66)], startPoint: .topLeading, endPoint: .bottomTrailing
          )
          Image(systemName: project.iconName).font(.system(size: 16)).foregroundStyle(
            .white.opacity(0.76))
        }
      }
    }.frame(width: 55, height: 38).clipShape(RoundedRectangle(cornerRadius: 6))
  }
}
struct LibraryEntry: View {
  let project: Project
  let on: Bool
  @State var hover = false
  var body: some View {
    HStack(spacing: 10) {
      Thumb(project: project)
      VStack(alignment: .leading, spacing: 4) {
        Text(project.title).font(.system(size: 12.5, weight: .semibold)).foregroundStyle(Color.ink)
          .lineLimit(2).multilineTextAlignment(.leading).fixedSize(
            horizontal: false, vertical: true)
        HStack(spacing: 5) {
          if project.seconds > 0 { Text(clockText(project.seconds)).monospacedDigit() }
          if project.seconds > 0 { Text("·") }
          Text(project.stateLabel)
        }.font(.system(size: 11)).foregroundStyle(on ? Color.ocean : Color.quiet)
      }
      Spacer(minLength: 0)
    }.padding(.horizontal, 10).padding(.vertical, 11).contentShape(Rectangle())
      .background(
        RoundedRectangle(cornerRadius: 10).fill(
          on ? Color(rgb: 0xD7ECE9) : hover ? Color.ink.opacity(0.045) : .clear)
      )
      .onHover { hover = $0 }.help(project.title)
  }
}
struct Library: View {
  @ObservedObject var desk: Desk
  var body: some View {
    VStack(spacing: 0) {
      Color.clear.frame(height: 42).allowsHitTesting(false)
      HStack(spacing: 8) {
        Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 42, height: 42)
        Text("SciMotion").font(.system(size: 17, weight: .bold)).foregroundStyle(Color.ink)
        Spacer()
      }.padding(.horizontal, 14)
      Button {
        desk.newVideo()
      } label: {
        Label("新建视频", systemImage: "plus")
      }.buttonStyle(AccentButton(small: true)).keyboardShortcut("n", modifiers: .command)
        .padding(.top, 20).padding(.horizontal, 17)
      HStack {
        Text("作品库").font(.system(size: 12.5, weight: .semibold)).foregroundStyle(Color.quiet)
        Text(String(desk.projects.count)).font(.system(size: 11, weight: .medium)).foregroundStyle(
          .secondary)
        Spacer()
        SoftIcon(icon: "arrow.clockwise", help: "刷新作品库") { desk.refresh() }.keyboardShortcut(
          "r", modifiers: .command)
      }.padding(.leading, 20).padding(.trailing, 12).padding(.top, 20).padding(.bottom, 5)
      ScrollView {
        LazyVStack(spacing: 4) {
          ForEach(desk.projects) { p in
            Button {
              desk.select(p)
            } label: {
              LibraryEntry(project: p, on: desk.selection == p.id)
            }
            .buttonStyle(.plain).contextMenu {
              Button("打开工程文件夹") { desk.open(p.folder) }
              if let f = p.movie { Button("用默认播放器打开") { desk.open(f) } }
            }
          }
          if !desk.libraryError.isEmpty {
            Text(desk.libraryError).font(.callout).foregroundStyle(Color.sun).padding(9)
              .textSelection(.enabled)
          } else if desk.projects.isEmpty {
            Text("新作品会保存在这里").font(.callout).foregroundStyle(Color.quiet).padding(.vertical, 15)
          }
        }.padding(.horizontal, 9)
      }
      VStack(alignment: .leading, spacing: 0) {
        if desk.showRun {
          Button {
            desk.mode = .task
          } label: {
            HStack {
              if desk.inProgress {
                ProgressView().controlSize(.small)
              } else {
                Image(systemName: desk.resultKind == "done" ? "checkmark.circle" : "info.circle")
              }
              Text(desk.inProgress ? "正在制作" : "最近一次制作")
              Spacer()
              Image(systemName: "chevron.right").font(.caption)
            }.font(.system(size: 13, weight: .medium)).padding(10)
          }.buttonStyle(Flat(tint: .ocean)).padding(.bottom, 7)
        }
        Rule().padding(.bottom, 9)
        foot("本地演示", "square.stack.3d.up") { desk.mode = .offline }
        foot("作品文件夹", "folder") { desk.open(desk.root) }
        foot("设置与帮助", "slider.horizontal.3") { desk.showGuide = true }
      }.padding(.horizontal, 13).padding(.bottom, 16)
    }.background(Color.rails)
  }
  func foot(_ name: String, _ symbol: String, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      HStack(spacing: 10) {
        Image(systemName: symbol).frame(width: 18)
        Text(name)
        Spacer()
      }.padding(.vertical, 9).padding(.horizontal, 8)
    }.buttonStyle(Flat(tint: .quiet))
  }
}
struct PlayerView: NSViewRepresentable {
  var player: AVPlayer
  func makeNSView(context: Context) -> AVPlayerView {
    let v = AVPlayerView()
    v.controlsStyle = .floating
    v.showsFullScreenToggleButton = true
    v.videoGravity = .resizeAspect
    v.player = player
    return v
  }
  func updateNSView(_ v: AVPlayerView, context: Context) { v.player = player }
  static func dismantleNSView(_ view: AVPlayerView, coordinator: ()) { view.player = nil }
}
struct Preview: View {
  @ObservedObject var desk: Desk
  let project: Project
  @State var hovering = false
  var body: some View {
    ZStack {
      Color(rgb: 0x0F2539)
      if desk.playing && project.movie != nil {
        PlayerView(player: desk.player)
      } else {
        if let poster = project.poster, let pic = NSImage(contentsOf: poster) {
          Image(nsImage: pic).resizable().aspectRatio(contentMode: .fit)
        } else if let movie = project.movie {
          ExtractedPoster(asset: movie).id(project.id + String(project.stamp.timeIntervalSince1970))
        }
        if project.movie != nil {
          Button {
            desk.watch()
          } label: {
            ZStack {
              LinearGradient(
                colors: [.clear, .black.opacity(0.44)], startPoint: UnitPoint(x: 0.5, y: 0.65),
                endPoint: .bottom)
              Circle().fill(Color.white.opacity(hovering ? 1 : 0.93)).frame(width: 57, height: 57)
                .shadow(color: .black.opacity(0.2), radius: 12, y: 4)
                .overlay(
                  Image(systemName: "play.fill").font(.system(size: 22, weight: .bold))
                    .foregroundStyle(Color.ink).offset(x: 2)
                )
                .scaleEffect(hovering ? 1.075 : 1).animation(
                  .easeOut(duration: 0.18), value: hovering)
              VStack {
                Spacer()
                HStack(spacing: 7) {
                  Image(systemName: "play.fill").font(.system(size: 11))
                  Text("播放视频").font(.system(size: 12, weight: .medium))
                  Spacer()
                  Text(clockText(project.seconds)).font(.system(size: 13, weight: .medium))
                    .monospacedDigit()
                }.padding(17).foregroundStyle(.white)
              }
            }.contentShape(Rectangle())
          }.buttonStyle(.plain).onHover { hovering = $0 }.accessibilityLabel("播放视频")
        } else {
          VStack(spacing: 16) {
            Image(systemName: project.script != nil ? "text.document" : "film.stack").font(
              .system(size: 38, weight: .light)
            ).foregroundStyle(Color(rgb: 0x70CEBC))
            Text(project.script != nil ? "分镜稿已就绪" : "尚未导出视频").font(.headline)
            if project.script != nil {
              Button("按分镜制作视频") { desk.continueProject() }.buttonStyle(.borderedProminent).tint(
                Color.ocean)
            } else if desk.jobFolder == project.id && desk.inProgress {
              Button("查看进度") { desk.mode = .task }.buttonStyle(.borderedProminent).tint(Color.ocean)
            } else if !project.note.isEmpty {
              Text(project.note).lineLimit(3).font(.callout).padding(.horizontal, 28)
            }
          }.foregroundStyle(.white)
        }
      }
    }.clipShape(RoundedRectangle(cornerRadius: 12)).shadow(
      color: Color.ink.opacity(0.1), radius: 8, y: 4)
  }
}
struct ExtractedPoster: View {
  let asset: URL
  @State private var image: NSImage?
  var body: some View {
    Group { if let image { Image(nsImage: image).resizable().scaledToFit() } else { Color.clear } }
      .task(id: asset) {
        let g = AVAssetImageGenerator(asset: AVURLAsset(url: asset))
        g.appliesPreferredTrackTransform = true
        if let result = try? await g.image(at: CMTime(seconds: 0.5, preferredTimescale: 600)) {
          image = NSImage(cgImage: result.image, size: .zero)
        }
      }
  }
}

struct ShotLine: View {
  @ObservedObject var desk: Desk
  let p: Project
  let item: Chapter
  @State private var hot = false
  var active: Bool { desk.activeShot == item.id }
  var body: some View {
    HStack(spacing: 9) {
      Button {
        desk.activeShot = item.id
        if p.movie != nil { desk.watch(item.at) }
      } label: {
        HStack(alignment: .top, spacing: 13) {
          Text(clockText(item.at)).font(.system(size: 12, weight: .semibold, design: .monospaced))
            .foregroundStyle(Color.ocean).padding(.top, 2)
          VStack(alignment: .leading, spacing: 5) {
            Text(item.title).font(.system(size: 13.5, weight: .semibold)).foregroundStyle(Color.ink)
            Text(item.speech.isEmpty ? item.detail : item.speech)
              .font(.system(size: 12.5)).foregroundStyle(Color.quiet).lineLimit(2).lineSpacing(2)
          }.multilineTextAlignment(.leading)
          Spacer(minLength: 0)
        }.contentShape(Rectangle())
      }.buttonStyle(.plain).help(p.movie != nil ? "从这一镜播放" : "查看这一镜")
      SoftIcon(icon: "pencil.line", help: "修改第 \(item.id+1) 镜") { desk.edit(item) }
        .disabled(desk.inProgress)
    }.padding(.vertical, 10).padding(.horizontal, 12)
      .background(
        RoundedRectangle(cornerRadius: 9).fill(
          active ? Color(rgb: 0xE6F4F1) : hot ? .paper : .clear)
      )
      .onHover { hot = $0 }
  }
}
struct MovieDesk: View {
  @ObservedObject var desk: Desk
  let p: Project
  @State private var pane = 0
  @State private var confirmExport = false
  @State private var reviewAudio = false
  var body: some View {
    GeometryReader { geo in
      VStack(alignment: .leading, spacing: 0) {
        HStack(spacing: 6) {
          Image(systemName: "rectangle.stack").font(.system(size: 12))
          Text("作品库").font(.system(size: 12))
          Image(systemName: "chevron.right").font(.system(size: 9))
          Text(p.subtitle.isEmpty ? p.stateLabel : p.subtitle).font(.system(size: 12))
          Spacer()
          SoftIcon(icon: "folder", help: "打开工程文件夹") { desk.open(p.folder) }
          if p.movie != nil {
            Button {
              desk.saveVideo()
            } label: {
              Label("另存视频", systemImage: "square.and.arrow.up").font(
                .system(size: 12, weight: .medium)
              ).padding(.horizontal, 4).padding(.vertical, 3)
            }.controlSize(.regular)
          }
        }.foregroundStyle(Color.quiet).frame(height: 50)
        Text(p.title).font(.system(size: 21, weight: .bold)).foregroundStyle(Color.ink).lineLimit(1)
          .minimumScaleFactor(0.77).help(p.title)
          .padding(.top, 3).padding(.bottom, 16)
        let width = max(260, min(geo.size.width - 48, (geo.size.height - 326) * 16 / 9))
        Preview(desk: desk, project: p).frame(width: width, height: width * 9 / 16).frame(
          maxWidth: .infinity)
        HStack(spacing: 8) {
          Text("\(p.scenes.count) 个镜头")
          if p.seconds > 0 {
            Text("·")
            Text(clockText(p.seconds)).monospacedDigit()
          }
          if p.movie != nil {
            Text("·")
            Text(sizeText(p.movie))
          }
          Spacer()
          if p.needsAudio && p.hasScene {
            Button("取回原音轨") { desk.compose("recover") }.disabled(desk.inProgress).help(
              "只取回原任务，不提交新的声音请求")
          } else if p.hasScene && p.movie != nil {
            if !p.passages.isEmpty {
              Button("试听与重录") {
                desk.player.pause()
                reviewAudio = true
              }.disabled(desk.inProgress)
            }
            Button {
              confirmExport = true
            } label: {
              Label("重新导出", systemImage: "arrow.triangle.2.circlepath").font(
                .system(size: 12, weight: .medium))
            }
            .buttonStyle(Flat(tint: .ocean)).disabled(desk.inProgress)
          }
        }.font(.system(size: 12)).foregroundStyle(Color.quiet).padding(.top, 12).padding(
          .bottom, 11)
        Rule()
        HStack(spacing: 21) {
          ForEach(0..<2, id: \.self) { i in
            Button {
              pane = i
            } label: {
              Text(i == 0 ? "分镜与口播" : "工程文件")
                .font(.system(size: 13.5, weight: pane == i ? .bold : .medium))
                .foregroundStyle(pane == i ? Color.ocean : Color.quiet)
                .frame(height: 41).overlay(alignment: .bottom) {
                  if pane == i { Capsule().fill(Color.ocean).frame(height: 2) }
                }
            }.buttonStyle(.plain)
          }
          Spacer()
          if let f = p.script { SoftIcon(icon: "doc.text", help: "打开完整脚本") { desk.open(f) } }
        }.padding(.bottom, 6)
        if pane == 0 {
          ScrollViewReader { proxy in
            ScrollView {
              LazyVStack(spacing: 3) {
                if p.scenes.isEmpty {
                  Text(p.note.isEmpty ? "分镜写入后可在这里浏览。" : p.note).foregroundStyle(Color.quiet)
                    .padding()
                }
                ForEach(p.scenes) { s in ShotLine(desk: desk, p: p, item: s).id(s.id) }
              }.padding(.vertical, 4)
            }.onChange(of: desk.activeShot) { _, n in
              if desk.playing {
                withAnimation(.easeOut(duration: 0.16)) { proxy.scrollTo(n, anchor: .center) }
              }
            }
          }
        } else {
          FilesView(p: p, desk: desk)
        }
      }.padding(.horizontal, 24).padding(.bottom, 10)
    }.sheet(isPresented: $reviewAudio) { PassageReview(desk: desk, project: p) }
      .alert("在副本中重新导出？", isPresented: $confirmExport) {
        Button("取消", role: .cancel) {}
        Button("重新导出") { desk.compose("export") }
      } message: {
        Text(
          p.audio == "none"
            ? "本机将运行此工程的动画脚本并生成带字幕的无声视频。仅继续处理可信工程。" : "本机将运行此工程的动画脚本并使用现有声音。仅继续处理可信工程。")
      }
  }
}
struct FilesView: View {
  let p: Project
  @ObservedObject var desk: Desk
  var body: some View {
    ScrollView {
      VStack(spacing: 4) {
        if let f = p.movie { entry(f, "成片", "play.rectangle") }
        if let f = p.poster { entry(f, "封面", "photo") }
        if let f = p.script { entry(f, "脚本与分镜", "doc.richtext") }
        if let f = p.srt { entry(f, "字幕", "captions.bubble") }
        entry(p.folder.file("audio"), "音频分轨", "waveform")
        entry(p.source, "时间轴与来源", "curlybraces")
        entry(p.folder.file("scene.cjs"), "动画程序", "chevron.left.forwardslash.chevron.right")
        if p.status == "partial" {
          Text(p.note).font(.callout).foregroundStyle(Color.sun).textSelection(.enabled)
        }
        if !p.summary.isEmpty {
          Text(p.summary).font(.callout).foregroundStyle(Color.quiet).padding(.vertical, 10)
            .textSelection(.enabled)
        }
      }
    }
  }
  @ViewBuilder func entry(_ u: URL, _ desc: String, _ icon: String) -> some View {
    if u.exists {
      HStack(spacing: 12) {
        Image(systemName: icon).frame(width: 21).foregroundStyle(Color.ocean)
        Text(desc).fontWeight(.medium)
        Spacer()
        Text(u.lastPathComponent).font(.caption).foregroundStyle(Color.quiet)
        SoftIcon(icon: "magnifyingglass", help: "在 Finder 中定位") { desk.reveal(u) }
      }.contentShape(Rectangle()).padding(.horizontal, 7).padding(.vertical, 2)
        .onTapGesture { if u.pathExtension == "cjs" { desk.reveal(u) } else { desk.open(u) } }
    }
  }
}
struct StudioView: View {
  @ObservedObject var desk: Desk
  @Environment(\.scenePhase) var scenePhase
  var body: some View {
    GeometryReader { geo in
      HStack(spacing: 0) {
        Library(desk: desk).frame(width: geo.size.width > 1220 ? 222 : 199)
        Rule(vertical: true)
        Group {
          if let p = desk.selected {
            MovieDesk(desk: desk, p: p).id(p.id)
          } else {
            VStack(spacing: 14) {
              Image(systemName: "play.rectangle.on.rectangle").font(
                .system(size: 56, weight: .thin)
              ).foregroundStyle(Color.ocean)
              Text("从一个好问题开始").font(.title2.bold())
              Text("在右侧输入选题，或试做本地演示。").foregroundStyle(Color.quiet)
            }.frame(maxWidth: .infinity, maxHeight: .infinity)
          }
        }.frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.white)
        Rule(vertical: true)
        InspectorView(desk: desk).frame(width: max(304, min(376, geo.size.width * 0.267)))
      }.ignoresSafeArea()
    }.frame(minWidth: 1040, minHeight: 676)
      .foregroundStyle(Color.ink).background(Color.white).tint(Color.ocean).preferredColorScheme(
        .light
      )
      .sheet(isPresented: $desk.showGuide) { GuideView(desk: desk) }
      .alert(item: $desk.issue) { a in
        Alert(
          title: Text("SciMotion"), message: Text(a.message), dismissButton: .default(Text("好")))
      }
      .onReceive(
        NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)
      ) { _ in desk.refresh() }
  }
}

struct PassageReview: View {
  @ObservedObject var desk: Desk
  let project: Project
  @Environment(\.dismiss) var dismiss
  @State private var selected = 0
  @State private var words = ""
  @State private var audio: AVPlayer?
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack {
        Text("试听与分段重录").font(.title2.bold())
        Spacer()
        Button("关闭") { dismiss() }
      }
      if project.passages.indices.contains(selected) {
        let part = project.passages[selected]
        HStack {
          Picker("段落", selection: $selected) {
            ForEach(project.passages.indices, id: \.self) { i in
              Text(project.passages[i].title).tag(i)
            }
          }.frame(width: 168)
          Button("试听") {
            audio?.pause()
            audio = AVPlayer(url: part.file)
            audio?.play()
          }
          Button("停止") { audio?.pause() }
        }
        Text("只改需要纠正的台词。每行对应原有的一条字幕，尽量保持字数相近。").foregroundStyle(Color.quiet)
        TextEditor(text: $words).font(.body).padding(9).background(Color.white).frame(height: 180)
        HStack {
          Text("重录将使用声音额度，并保留当前工程。").font(.caption)
          Spacer()
          Button("只重录这一段") {
            audio?.pause()
            dismiss()
            DispatchQueue.main.async { desk.retake(part, words: words) }
          }.disabled(words == part.words || words.isEmpty || desk.inProgress)
        }
      }
    }.padding(24).frame(width: 550)
      .onAppear { words = project.passages.first?.words ?? "" }
      .onChange(of: selected) { _, i in
        audio?.pause()
        words = project.passages[i].words
      }
      .onDisappear { audio?.pause() }
  }
}
