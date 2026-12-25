import AppKit
import SwiftUI

struct FormInput: View {
  @Binding var value: String
  var placeholder: String
  var height: CGFloat
  var shouldFocus: Int = 0
  @FocusState private var isFocused: Bool
  var body: some View {
    ZStack(alignment: .topLeading) {
      RoundedRectangle(cornerRadius: 10).fill(Color.white)
      if value.isEmpty {
        Text(placeholder).foregroundStyle(Color.quiet.opacity(0.74)).font(.system(size: 13))
          .lineSpacing(4).padding(.horizontal, 13).padding(.vertical, 12).allowsHitTesting(false)
      }
      TextEditor(text: $value).focused($isFocused).font(.system(size: 13.5)).lineSpacing(4).padding(
        .horizontal, 8
      ).padding(.vertical, 11).scrollContentBackground(.hidden)
    }.frame(height: height)
      .overlay(
        RoundedRectangle(cornerRadius: 10).stroke(
          isFocused ? Color.ocean : Color(rgb: 0xD6E0E1), lineWidth: isFocused ? 1.5 : 1)
      )
      .onChange(of: shouldFocus) { _, _ in isFocused = true }
  }
}
struct Choice: View {
  let symbol: String, name: String
  var options: [String]
  @Binding var chosen: String
  var body: some View {
    HStack(spacing: 6) {
      Image(systemName: symbol).frame(width: 18).foregroundStyle(Color.quiet)
      Text(name).font(.system(size: 13)).foregroundStyle(Color.quiet)
      Spacer(minLength: 3)
      Menu {
        ForEach(options, id: \.self) { o in
          Button {
            chosen = o
          } label: {
            if o == chosen { Label(o, systemImage: "checkmark") } else { Text(o) }
          }
        }
      } label: {
        HStack(spacing: 5) {
          Text(chosen).font(.system(size: 13, weight: .medium)).lineLimit(1).minimumScaleFactor(0.9)
          Image(systemName: "chevron.down").font(.system(size: 10, weight: .medium))
            .foregroundStyle(Color.quiet)
        }
        .fixedSize(horizontal: true, vertical: false)
      }.menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
    }.frame(height: 37)
  }
}
struct InspectorView: View {
  @ObservedObject var desk: Desk
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 10) {
        if desk.mode != .create {
          SoftIcon(icon: "chevron.left", help: "返回新建视频") { desk.mode = .create }
        }
        Text(header).font(.system(size: 17, weight: .bold))
        Spacer()
        if desk.mode == .create {
          SoftIcon(icon: "questionmark.circle", help: "查看使用说明") { desk.showGuide = true }
        }
      }.padding(.top, 15).padding(.bottom, 15)
      Rule()
      switch desk.mode {
      case .create: ComposeForm(desk: desk)
      case .edit: ShotEditor(desk: desk)
      case .offline: OfflineForm(desk: desk)
      case .task: JobPanel(desk: desk)
      }
    }.padding(.horizontal, 21).padding(.top, 2).padding(.bottom, 18).frame(
      maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading
    )
    .background(Color.paper)
  }
  var header: String {
    switch desk.mode {
    case .create: return "制作新一期"
    case .edit: return "修改分镜"
    case .offline: return "本地演示"
    case .task: return desk.inProgress ? "制作进度" : "制作结果"
    }
  }
}
struct ComposeForm: View {
  @ObservedObject var desk: Desk
  let suggestions = [
    "机器人明明认出了杯子，为什么还是抓空了？", "为什么高铁窗外的近树比远山跑得快？", "两个摄像头怎么量出距离？", "纸对折三次，为什么就变成了八层？",
  ]
  @State private var upload = false
  var body: some View {
    GeometryReader { geo in
      VStack(spacing: 0) {
        ScrollView {
          VStack(alignment: .leading, spacing: 13) {
            HStack {
              Text("想讲什么？").font(.system(size: 14, weight: .semibold))
              Spacer()
              Menu {
                ForEach(suggestions, id: \.self) { s in
                  Button(s) {
                    desk.topic = s
                    desk.focusCount += 1
                  }
                }
              } label: {
                Label("选题灵感", systemImage: "lightbulb").font(.system(size: 12)).foregroundStyle(
                  Color.ocean)
              }
              .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
            }
            FormInput(
              value: $desk.topic, placeholder: "例如，机器人明明认出了杯子，为什么还是抓空了？",
              height: max(85, min(125, geo.size.height * 0.16)), shouldFocus: desk.focusCount)
            Text("交付内容").font(.system(size: 13, weight: .semibold)).padding(.top, 2)
            Picker("", selection: $desk.kind) {
              ForEach(Kind.allCases) { k in Text(k.label).tag(k) }
            }.pickerStyle(.segmented).labelsHidden().controlSize(.large)
            VStack(spacing: 0) {
              Choice(symbol: "clock", name: "时长", options: desk.durations, chosen: $desk.duration)
              Rule()
              Choice(
                symbol: "person.2", name: "观众", options: desk.audiences, chosen: $desk.audience)
              if desk.kind == .film {
                Rule()
                Choice(
                  symbol: "waveform", name: "声音", options: Voice.allCases.map(\.label),
                  chosen: Binding(
                    get: { desk.voice.label },
                    set: { s in
                      if let v = Voice.allCases.first(where: { $0.label == s }) { desk.voice = v }
                    }))
                if desk.voice != .none && !desk.voiceChoices.isEmpty {
                  Rule()
                  Picker("音色", selection: $desk.voiceIndex) {
                    ForEach(desk.voiceChoices.indices, id: \.self) { i in
                      Text(desk.voiceChoices[i]).tag(i)
                    }
                  }.padding(.vertical, 6)
                }
              }
            }.padding(.horizontal, 11).padding(.vertical, 4).background(
              RoundedRectangle(cornerRadius: 10).fill(Color.white)
            )
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.rule))
            HStack {
              Text("资料与重点").font(.system(size: 13, weight: .semibold))
              Text("选填").font(.caption).foregroundStyle(Color.quiet)
              Spacer()
              Button {
                upload = true
              } label: {
                Label("添加文件", systemImage: "paperclip").font(.system(size: 12))
              }.buttonStyle(Flat(tint: .ocean))
            }.padding(.top, 4)
            FormInput(
              value: $desk.material, placeholder: "粘贴论文链接、参考资料或希望重点演示的内容。",
              height: max(75, min(125, geo.size.height * 0.14)))
            Text(tip).font(.system(size: 12)).foregroundStyle(Color.quiet).lineSpacing(3).fixedSize(
              horizontal: false, vertical: true)
          }.padding(.vertical, 17).padding(.horizontal, 1)
        }
        Spacer(minLength: 4)
        if desk.inProgress {
          Button {
            desk.mode = .task
          } label: {
            Label("查看当前任务", systemImage: "clock")
          }.buttonStyle(AccentButton())
        } else {
          Button {
            desk.compose("new")
          } label: {
            HStack(spacing: 7) {
              Image(systemName: "sparkles")
              Text(action)
            }
          }.buttonStyle(AccentButton()).disabled(
            !desk.ready || !desk.available || !desk.cli || desk.checking || desk.accessOK == false
          )
          .keyboardShortcut(.return, modifiers: .command)
        }
        HStack {
          Text(desk.cli ? desk.accessText : "在线制作需要安装 Codex CLI").font(.caption)
            .foregroundStyle(desk.accessOK == false ? Color.sun : Color.quiet).fixedSize(
              horizontal: false, vertical: true)
          Spacer()
          Button("检查") { desk.checkAccess() }.disabled(
            !desk.cli || desk.inProgress || desk.checking)
        }.padding(.top, 8)
      }
    }.onAppear { desk.checkAccess() }.onChange(of: desk.voice) { _, _ in desk.checkAccess() }
      .onChange(of: desk.kind) { _, _ in desk.checkAccess() }
      .fileImporter(
        isPresented: $upload, allowedContentTypes: [.data], allowsMultipleSelection: true
      ) { result in
        if case .success(let urls) = result {
          desk.material = ([desk.material] + urls.map { $0.path }).filter { !$0.isEmpty }.joined(
            separator: "\n")
        }
      }
  }
  var action: String {
    switch desk.kind {
    case .film: return "生成视频"
    case .draft: return "生成无声预演"
    case .text: return "生成脚本与分镜"
    }
  }
  var tip: String {
    if desk.kind == .text { return "先看口播、分镜和来源。确认后，可以接着制作完整视频。" }
    if desk.kind == .draft { return "先生成带字幕的 540p 动画，方便检查节奏和镜头。" }
    return desk.voice == .none
      ? "生成 1080p 无声视频，包含字幕、封面和分镜稿。" : "生成 1080p 视频、字幕、封面和分镜稿。声音使用在线 Sound 服务。"
  }
}
struct ShotEditor: View {
  @ObservedObject var desk: Desk
  var body: some View {
    if let s = desk.editing {
      ScrollView {
        VStack(alignment: .leading, spacing: 14) {
          Text("第 \(s.id+1) 镜   /   \(clockText(s.at))").font(.callout.monospacedDigit())
            .foregroundStyle(Color.ocean)
          Text(s.title).font(.system(size: 18, weight: .semibold))
          Text(s.detail).font(.system(size: 13)).foregroundStyle(Color.quiet).lineSpacing(4)
            .textSelection(.enabled)
          if !s.speech.isEmpty {
            Text("当前口播").font(.headline)
            Text(s.speech).font(.system(size: 14)).lineSpacing(4).padding(13).frame(
              maxWidth: .infinity, alignment: .leading
            ).background(.white, in: RoundedRectangle(cornerRadius: 10)).textSelection(.enabled)
          }
          Text("这一镜想怎么改？").font(.headline)
          FormInput(
            value: $desk.editRequest, placeholder: "例如，把左边的路线改成橙色虚线，其他画面和旁白不动。", height: 138)
          Text("将通过 Codex 在独立副本中修改。改变台词时可能需要重新生成这一段配音。").font(.callout).lineSpacing(3)
            .foregroundStyle(Color.quiet)
        }.padding(.vertical, 18).padding(.horizontal, 1)
      }
      Button {
        desk.compose("revise")
      } label: {
        Label("生成修改版", systemImage: "rectangle.stack.badge.plus")
      }.buttonStyle(AccentButton()).disabled(
        desk.inProgress || desk.editRequest.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    } else {
      Text("请在分镜列表中选择一个镜头。").padding(.top, 14)
    }
  }
}
struct OfflineForm: View {
  @ObservedObject var desk: Desk
  var body: some View {
    VStack(alignment: .leading, spacing: 20) {
      Label("不联网 · 无声动画", systemImage: "desktopcomputer").font(.callout.weight(.medium))
        .foregroundStyle(Color.ocean)
      Text("烧水和洗杯子，一起做能省多久？").font(.title3.bold()).lineSpacing(3)
      Text("两件事独立完成。修改它们各自需要的时间，观察先后做与同时做的区别。").foregroundStyle(Color.quiet).lineSpacing(4)
      VStack(spacing: 18) {
        Stepper("烧水   \(desk.heat) 分钟", value: $desk.heat, in: 1...12)
        Stepper("洗杯   \(desk.wash) 分钟", value: $desk.wash, in: 1...12)
      }.padding(15).background(.white, in: RoundedRectangle(cornerRadius: 10))
      Text("同时做可节约 \(min(desk.heat,desk.wash)) 分钟").font(.headline)
      Text("生成 18 秒的 1080p 动画和配套分镜，结果保留在作品库中。").foregroundStyle(Color.quiet).lineSpacing(3)
      Spacer()
      Button {
        desk.compose("template")
      } label: {
        Label("生成本地演示", systemImage: "play.rectangle")
      }.buttonStyle(AccentButton()).disabled(desk.inProgress)
    }.padding(.top, 22)
  }
}

struct JobPanel: View {
  @ObservedObject var desk: Desk
  @State var confirm = false
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      Text(desk.runningTitle).font(.system(size: 16, weight: .semibold)).lineLimit(3).padding(
        .top, 19)
      if desk.inProgress {
        HStack {
          ProgressView().controlSize(.small)
          Text("制作中").font(.callout).foregroundStyle(Color.ocean)
          Spacer()
          Text(desk.started, style: .timer).monospacedDigit().foregroundStyle(Color.quiet)
        }
      }
      ScrollView {
        VStack(alignment: .leading, spacing: 17) {
          ForEach(Array(desk.stages.enumerated()), id: \.offset) { i, s in
            let ok = i < desk.step || desk.resultKind == "done"
            HStack(spacing: 10) {
              Image(
                systemName: ok
                  ? "checkmark.circle.fill"
                  : i == desk.step
                    ? (desk.inProgress ? "circle.inset.filled" : "exclamationmark.circle.fill")
                    : "circle"
              )
              .foregroundStyle(
                ok ? Color.ocean : i == desk.step ? Color.sun : Color.gray.opacity(0.48))
              Text(s).fontWeight(i == desk.step ? .semibold : .regular).foregroundStyle(
                i <= desk.step ? Color.ink : Color.quiet)
              Spacer(minLength: 1)
            }
          }
          Rule()
          ForEach(["voice", "music"], id: \.self) { key in
            if let text = desk.laneNotes[key] {
              Label(text, systemImage: key == "voice" ? "waveform" : "music.note")
                .font(.callout).foregroundStyle(Color.ink).fixedSize(
                  horizontal: false, vertical: true)
            }
          }
          if let progress = desk.fraction, desk.inProgress { ProgressView(value: progress) }
          if desk.resultKind == "partial" {
            Label("需要复核", systemImage: "ear").font(.headline).foregroundStyle(Color.sun)
          }
          Text(desk.message).font(.system(size: 13, weight: .semibold)).foregroundStyle(
            desk.lastError.isEmpty && desk.resultKind != "partial" ? Color.ink : Color.sun
          ).textSelection(.enabled).lineSpacing(3)
          if desk.inProgress && !desk.note.isEmpty {
            Text(desk.note).foregroundStyle(Color.quiet).font(.system(size: 12.5)).lineSpacing(4)
              .textSelection(.enabled)
          }
          if !desk.inProgress, let folder = desk.jobFolder,
            let details = desk.projects.first(where: { $0.id == folder })?.summary, !details.isEmpty
          {
            Text(details).foregroundStyle(Color.quiet).font(.system(size: 12.5)).lineSpacing(3)
              .textSelection(.enabled)
          }
          if let folder = desk.jobFolder {
            Button {
              desk.open(URL(fileURLWithPath: folder))
            } label: {
              Label("查看本次文件", systemImage: "folder")
            }.buttonStyle(Flat(tint: .ocean))
          }
        }.padding(.vertical, 5)
      }
      Spacer(minLength: 0)
      if desk.inProgress {
        Button {
          confirm = true
        } label: {
          Label(desk.stopping ? "正在停止" : "停止制作", systemImage: "stop.fill").frame(
            maxWidth: .infinity
          ).padding(.vertical, 5)
        }.controlSize(.large).disabled(desk.stopping)
      } else {
        if let p = desk.selected, p.needsAudio && p.hasScene && p.id == desk.jobFolder {
          Button {
            desk.compose("recover")
          } label: {
            Label("取回原音轨", systemImage: "arrow.down.circle")
          }.buttonStyle(AccentButton())
        } else if let retry = desk.retry {
          Button {
            desk.start(retry)
          } label: {
            Label("另建任务重试", systemImage: "arrow.clockwise")
          }.buttonStyle(AccentButton())
        } else if let folder = desk.jobFolder,
          desk.resultKind == "done" || desk.resultKind == "partial"
        {
          Button {
            desk.refresh(focus: folder)
            desk.mode = .create
            if desk.selected?.movie != nil {
              desk.watch()
            } else if let f = desk.selected?.script {
              desk.open(f)
            }
          } label: {
            Label(
              desk.jobKind == "text" ? "查看分镜稿" : "播放成片",
              systemImage: desk.jobKind == "text" ? "doc.text" : "play.fill")
          }.buttonStyle(AccentButton())
        }
        Button {
          desk.newVideo()
        } label: {
          Text("返回新建视频").frame(maxWidth: .infinity)
        }.buttonStyle(Flat(tint: .ocean))
      }
    }.alert("停止本次制作？", isPresented: $confirm) {
      Button("继续制作", role: .cancel) {}
      Button("停止", role: .destructive) { desk.cancel() }
    } message: {
      Text("工程中已保存的文件会保留。已提交到在线服务的任务可能仍会完成。")
    }
  }
}
struct GuideView: View {
  @ObservedObject var desk: Desk
  @Environment(\.dismiss) var dismiss
  var body: some View {
    VStack(alignment: .leading, spacing: 15) {
      HStack(spacing: 14) {
        Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 52, height: 52)
        VStack(alignment: .leading, spacing: 4) {
          Text("SciMotion").font(.title2.bold())
          Text("0.2.0   ·   本机环境").font(.callout).foregroundStyle(Color.quiet)
        }
        Spacer()
        Button("完成") { dismiss() }.keyboardShortcut(.defaultAction)
      }
      Rule()
      VStack(spacing: 12) {
        health("Codex 命令行", desk.cli)
        HStack {
          Text(desk.accessText).font(.caption)
          Spacer()
          Button("重新检查") { desk.checkAccess() }.disabled(desk.checking)
        }

        health("内置动画引擎", engine.exists)
        health(
          "Node 与画布组件", binary("node") != nil && suite.file("node_modules/@napi-rs/canvas").exists)
        health("FFmpeg 与 FFprobe", binary("ffmpeg") != nil && binary("ffprobe") != nil)
        health("作品目录", desk.root.exists)
      }
      Text(desk.root.path).font(.system(size: 11.5, design: .monospaced)).foregroundStyle(
        Color.quiet
      ).textSelection(.enabled)
      Rule()
      Text("工作方式").font(.headline)
      Text(
        "在线制作会向 Codex 提交选题和资料。制作新片和修改分镜需要联网，并会使用你的账号额度。需要声音时，Sound 生成配音和器乐；可用性以运行结果为准。只提交你愿意交给在线服务的资料。"
      )
      Text("本地演示和已有工程的重新导出可离线完成。分镜修改会另存新工程。声音可能出现读音、音色或断句变化，请在发布前完整试听。关闭窗口不停止任务。")
      HStack {
        Button("查看使用说明") { desk.open(suite.file("GUIDE.md")) }
        Button("打开作品库") { desk.open(desk.root) }
        Spacer()
      }
    }.font(.system(size: 13)).lineSpacing(3).padding(26).frame(width: 490).background(.white)
  }
  func health(_ name: String, _ ok: Bool) -> some View {
    HStack(spacing: 9) {
      Image(systemName: ok ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
        .foregroundStyle(ok ? Color.ocean : Color.sun)
      Text(name)
      Spacer()
      Text(ok ? "已找到" : "未找到").font(.callout).foregroundStyle(Color.quiet)
    }
  }
}
