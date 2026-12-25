'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const studio = path.resolve(__dirname, '../scripts/studio.cjs')
function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scimotion-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = path.join(root, 'demo 中文')
  function run(op, ...args) {
    const p = spawnSync(process.execPath, [studio, op, dir, ...args], {
      encoding: 'utf8',
      timeout: 60000,
    })
    assert.ifError(p.error)
    return p
  }
  function ok(...args) {
    const p = run(...args)
    assert.equal(p.status, 0, p.stderr)
    return p.stdout
  }
  ok('init')
  const file = path.join(dir, 'episode.json')
  function edit(mutator) {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'))
    mutator(doc)
    fs.writeFileSync(file, JSON.stringify(doc))
  }
  return { dir, ok, run, edit, out: (name) => path.join(dir, '成片', name) }
}
function streams(file) {
  const data = execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file])
  return JSON.parse(data).streams
}

test('creates a project once and uses the bundled scene and Chinese subtitles', (t) => {
  const { run, ok, out } = project(t)
  assert.notEqual(run('init').status, 0)
  assert.match(ok('check', '--silent'), /串行 4，并行 3/)
  ok('text')
  assert.match(fs.readFileSync(out('字幕.srt'), 'utf8'), /00:00:00,150 --> 00:00:03,650/)
  assert.match(fs.readFileSync(out('脚本与分镜.md'), 'utf8'), /演示数据/)
  ok('still', '3', '960')
  const [v] = streams(out('预览-3.png'))
  assert.deepEqual([v.width, v.height], [960, 540])
  assert.notEqual(run('still', '18').status, 0)
})

test('rejects overlapping captions, invalid chapter order and invalid frame rates', (t) => {
  const { run, edit } = project(t)
  edit((d) => {
    d.parts[0].cues[1][0] = 1
  })
  assert.match(run('text').stderr, /字幕时间/)
  edit((d) => {
    d.parts[0].cues[1][0] = 3.86
    d.chapters[1][0] = 0
  })
  assert.match(run('text').stderr, /镜头起点/)
  edit((d) => {
    d.fps = 0
  })
  assert.match(run('text').stderr, /帧率/)
})

test('text export offsets cues across parts without running the scene', (t) => {
  const { dir, edit, ok, out } = project(t)
  fs.writeFileSync(path.join(dir, 'scene.cjs'), "throw Error('unexpected scene execution')")
  edit((d) => d.parts.push({ seconds: 2, cues: [[0.25, 1.5, '复核结论']] }))
  ok('text')
  assert.match(fs.readFileSync(out('字幕.srt'), 'utf8'), /00:00:18,250 --> 00:00:19,500/)
})

test('rejects external audio paths and symlinked output', (t) => {
  const { dir, run, edit, out } = project(t)
  edit((d) => {
    d.parts[0].file = '../other.wav'
  })
  assert.match(run('check').stderr, /工程目录/)
  fs.rmSync(out(''), { recursive: true, force: true })
  fs.symlinkSync(path.dirname(dir), out(''), 'dir')
  assert.match(run('text').stderr, /符号链接/)
})

test('renders and decodes the silent 18-second preview', (t) => {
  const { ok, out } = project(t)
  ok('draft', '--silent')
  const f = out('无声预演.mp4')
  const ss = streams(f)
  assert.equal(ss.length, 1)
  const [v] = ss
  assert.deepEqual(
    [v.codec_name, v.width, v.height, +v.nb_frames, +v.duration],
    ['h264', 960, 540, 270, 18],
  )
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', f, '-f', 'null', '-'])
})

test('validates and muxes local audio using synthetic noise, without a service', (t) => {
  const { dir, edit, run, ok, out } = project(t)
  edit((d) => {
    d.chapters.forEach((row) => {
      row[0] /= 9
    })
    d.parts = [{ file: 'audio/test.wav', seconds: 2, cues: [[0, 1, '声音测试']] }]
    d.music = 'audio/background.wav'
  })
  assert.match(run('check').stderr, /未找到音频/)
  for (const track of ['test', 'background']) {
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anoisesrc=amplitude=0.05:duration=2:seed=1',
      '-ar',
      '48000',
      path.join(dir, 'audio', track + '.wav'),
    ])
  }
  ok('check')
  ok('draft')
  assert.deepEqual(
    streams(out('预演.mp4')).map((v) => v.codec_type),
    ['video', 'audio'],
  )
})
