<div align="center">
  <img src="docs/images/icon.png" width="88" alt="SciMotion">
  <h1>SciMotion</h1>
  <p><strong>Build an animated science explainer from an editable timeline and a Canvas scene.</strong></p>
  <p><a href="README.md">简体中文</a> · <a href="docs/images/workshop.png">Desktop preview</a> · <a href="CONTRIBUTING.md">Contributing</a></p>
</div>

![An animation comparing two tasks in sequence and in parallel](docs/images/demo.gif)

**Developer preview 0.2.0** ships a Chinese-language SwiftUI app and a standalone Node.js renderer. The example asks how long it takes to boil water and wash a cup when the two activities overlap. Change the times in the app to explore the result.

## Try the offline demo

Install Node.js 22+, npm, Make, FFmpeg with libx264 and AAC, and ffprobe. On macOS you can use `brew install node ffmpeg`. Run these commands from the repository root.

~~~sh
make setup
make demo
~~~

Installation fetches the locked dependencies. Rendering the example requires no network or account. Look in `output/demo/成片/` for an 18-second 1080p MP4, a PNG cover, SRT captions and a Markdown storyboard.

On Apple Silicon with macOS 14+ and Xcode Command Line Tools, run `make app` after setup. Choose **本地演示** to try the offline example. The app is built and signed locally. Its library defaults to `~/Movies/SciMotion`.

## Build your own scene

~~~sh
node engine/scripts/studio.cjs init output/first
node engine/scripts/studio.cjs check output/first --silent
node engine/scripts/studio.cjs still output/first 5 960
node engine/scripts/studio.cjs render output/first --silent
~~~

Edit `episode.json` for timing, chapters and captions. Edit `scene.cjs` for frame drawing. Review [the starter](engine/assets/starter) and [the guide in Chinese](engine/GUIDE.md). **Scenes execute JavaScript. Only run trusted projects.**

Online authoring and scene revisions require a signed-in [Codex CLI](https://developers.openai.com/codex/cli/). Your prompt, source files, paths and project content may be shared with online services and consume usage credits. For online audio, enable Sound and save an authorized Mandarin voice with a description containing “Mandarin”, “Chinese”, “普通话” or “中文”. The app uses experimental Codex App Server features tested with CLI 0.177.4. It checks account access and voices before production.

After `make setup`, the following Mac command runs one online production using the same controller as the app. This uses model and audio credits.

~~~sh
make build
printf '%s\n' '{"topic":"为什么连续奇数的和是平方数？","duration":"约 60 秒","audio":"full"}' \
  | macos/Build/SciMotion.app/Contents/MacOS/SciMotion --make-video --allow-online
~~~

On interrupted transfers the app fetches missing files from the original job. Keep the original library, account, workspace and private cache. Select **取回原音轨** to recover later. If the initial submission cannot be confirmed, the app stops. A requested soundtrack is required for export. Review pronunciation yourself. Editing and recording an individual passage can incur a new charge. Local audio files are also supported. See [Security](SECURITY.md) for sharing guidelines.

Run `make test` for the renderer and `make test-app` on a supported Mac for the bundled worker. This is a source distribution under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) and [release procedures](docs/PUBLISHING.md).
