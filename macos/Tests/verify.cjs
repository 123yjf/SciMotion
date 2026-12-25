// Local, repeatable tests. No network or Codex task is started.
'use strict'
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
const { spawn, execFileSync } = require('node:child_process')
const { createInterface } = require('node:readline')
const assert = require('node:assert/strict')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sci-app-test-'))
const worker = process.argv[2] || path.join(__dirname, '../Support/worker.cjs')
function test(payload, stop = false) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [worker], { stdio: ['pipe', 'pipe', 'inherit'] })
    let last,
      folder,
      stopped = false
    const lines = createInterface({ input: proc.stdout })
    lines.on('line', (line) => {
      last = JSON.parse(line)
      if (last.type === 'project') folder = last.path
      if (stop && !stopped && last.type === 'progress' && last.stage === 4) {
        stopped = true
        setTimeout(() => proc.kill('SIGTERM'), 320)
      }
    })
    proc.on('close', (code) => resolve({ last, folder, code }))
    proc.on('error', reject)
    proc.stdin.end(
      JSON.stringify({ root, topic: '本机渲染检查', kind: 'film', audio: 'none', ...payload }),
    )
  })
}
async function main() {
  try {
    const first = await test({
      action: 'template',
      minutes: [4, 3],
      material: 'example-only-do-not-persist',
    })
    assert.equal(first.last?.status, 'done', JSON.stringify(first.last))
    const movie = path.join(first.folder, '成片/无声动画.mp4')
    assert(fs.existsSync(movie))
    let stream = JSON.parse(
      execFileSync(
        'ffprobe',
        [
          '-v',
          'error',
          '-of',
          'json',
          '-show_entries',
          'stream=codec_type,width,height,nb_frames,duration',
          movie,
        ],
        { encoding: 'utf8' },
      ),
    ).streams
    assert.equal(stream.length, 1)
    assert.equal(stream[0].height, 1080)
    assert.equal(stream[0].width, 1920)
    assert.equal(+stream[0].nb_frames, 540)
    assert.equal(+stream[0].duration, 18)
    const srt = fs.readFileSync(path.join(first.folder, '成片/字幕.srt'), 'utf8')
    assert(srt.includes('7 分钟') && srt.includes('4 分钟'))
    execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', movie, '-f', 'null', '-'])
    const state = JSON.parse(fs.readFileSync(path.join(first.folder, '.workshop.json'), 'utf8'))
    assert(!('request' in state))
    assert(!JSON.stringify(state).includes('example-only-do-not-persist'))
    const missing = path.join(root, 'missing')
    fs.mkdirSync(missing)
    for (const name of ['episode.json', 'scene.cjs'])
      fs.copyFileSync(path.join(first.folder, name), path.join(missing, name))
    fs.writeFileSync(path.join(missing, '.workshop.json'), JSON.stringify({ audio: 'full' }))
    const incomplete = await test({ source: missing, action: 'export' })
    assert.equal(incomplete.last.type, 'failed')
    assert.match(incomplete.last.message, /音轨缺失/)
    assert(!fs.existsSync(path.join(missing, '成片')))
    // An error from local scene code must not leave an authorization header in the library.
    const fixture = path.join(root, 'error-fixture')
    fs.mkdirSync(fixture)
    fs.copyFileSync(path.join(first.folder, 'episode.json'), path.join(fixture, 'episode.json'))
    fs.writeFileSync(path.join(fixture, 'scene.cjs'), "throw Error('Error: Bearer sample-only')")
    const failed = await test({ source: fixture, action: 'export', kind: 'draft' })
    assert.equal(failed.last.type, 'failed')
    const saved = JSON.parse(fs.readFileSync(path.join(failed.folder, '.workshop.json'), 'utf8'))
    for (const message of [failed.last.message, saved.note]) {
      assert(message.includes('Error:'))
      assert(!message.includes('sample-only'))
    }
    const before = fs.statSync(movie)
    const bad = await test({ source: os.homedir(), action: 'export' })
    assert.equal(bad.last.type, 'failed')
    const link = path.join(first.folder, 'linked-input')
    fs.symlinkSync(root, link)
    const unsafe = await test({ source: first.folder, action: 'export' })
    assert.equal(unsafe.last.type, 'failed')
    fs.unlinkSync(link)
    const aborted = await test({ source: first.folder, action: 'export' }, true)
    assert.notEqual(aborted.folder, first.folder)
    assert.equal(aborted.last.type, 'cancelled', JSON.stringify(aborted.last))
    assert.equal(fs.statSync(movie).mtimeMs, before.mtimeMs)
    assert.equal(fs.statSync(movie).size, before.size)
    const preview = await test({ source: first.folder, action: 'export', kind: 'draft' })
    assert.equal(preview.last?.status, 'done', JSON.stringify(preview.last))
    assert.notEqual(preview.folder, first.folder)
    assert(fs.existsSync(path.join(preview.folder, '成片/无声预演.mp4')))
    assert.equal(fs.statSync(movie).mtimeMs, before.mtimeMs)
    console.log(
      'PASS · 1080p / 540 frames · subtitles · full decode · error redaction · source bounds · cancel · previous version preserved',
    )
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
