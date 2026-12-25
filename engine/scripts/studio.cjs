#!/usr/bin/env node
'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  { spawnSync, spawn } = require('node:child_process'),
  { once } = require('node:events')
const ink = require('./ink.cjs')
const [op, dir, ...options] = process.argv.slice(2)
const check = (ok, m) => {
  if (!ok) throw Error(m)
}
check(
  ['init', 'check', 'still', 'mix', 'render', 'draft', 'text'].includes(op) && dir,
  '用法 node studio.cjs init|check|text|still|mix|draft|render 项目目录 [秒] [宽度]',
)
const silent = options.includes('--silent')
check(!silent || ['draft', 'render', 'check', 'text'].includes(op), '此命令不使用 --silent')
// Guard against accidental path escapes. JavaScript scenes still require trust.
const root = path.resolve(dir)
function projectFile(...parts) {
  const resolved = path.resolve(root, ...parts)
  const local = path.relative(root, resolved)
  check(
    !local.startsWith('..' + path.sep) && local !== '..' && !path.isAbsolute(local),
    '文件必须位于工程目录中',
  )
  let current = root
  for (const part of local.split(path.sep)) {
    current = path.join(current, part)
    check(
      !fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink(),
      '工程文件不能是符号链接',
    )
  }
  return resolved
}
const here = projectFile
const out = here('成片')
const dest = (...a) => here('成片', ...a)
if (op === 'init') {
  check(
    !fs.existsSync(root) || (fs.statSync(root).isDirectory() && !fs.readdirSync(root).length),
    '请使用空目录，避免覆盖已有文件。',
  )
  fs.mkdirSync(here('audio'), { recursive: true })
  fs.cpSync(path.join(__dirname, '../assets/starter'), root, { recursive: true })
  console.log('新工程 ' + root)
  process.exit()
}
function cmd(tool, args) {
  const r = spawnSync(tool, args, { encoding: 'utf8', maxBuffer: 5e6 })
  check(r.status === 0, tool + ': ' + (r.error || r.stderr || '').toString().slice(-700))
  return (r.stdout || '') + (r.stderr || '')
}
const ff = (args) => cmd('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args])
const info = (f) =>
  JSON.parse(
    cmd('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,width,height,codec_name,duration:format=duration',
      '-of',
      'json',
      f,
    ]),
  )
const meter = (f) => {
  let matches = [
    ...cmd('ffmpeg', [
      '-nostats',
      '-hide_banner',
      '-i',
      f,
      '-af',
      'ebur128=peak=true',
      '-f',
      'null',
      '-',
    ]).matchAll(/(?:I:|Peak:)\s+(-?[\d.]+)\s+(?:LUFS|dBFS)/g),
  ]
  check(matches.length >= 2, '音轨为空或过静 ' + f)
  return matches.slice(-2).map((v) => Number(v[1]))
}
const timecode = (sec) =>
  new Date(Math.round(sec * 1000)).toISOString().slice(11, 23).replace('.', ',')
const ep = JSON.parse(fs.readFileSync(here('episode.json'), 'utf8')),
  fps = ep.fps ?? 30
const cues = [],
  parts = [],
  chapters = ep.chapters,
  refs = ep.refs || []
let total = 0
check(
  ep.title &&
    Array.isArray(ep.parts) &&
    ep.parts.length &&
    Number.isInteger(fps) &&
    fps >= 12 &&
    fps <= 60,
  '检查标题、配音段落与帧率',
)
for (const chunk of ep.parts) {
  check(Number.isFinite(chunk.seconds) && chunk.seconds > 0, '时长需为秒')
  let prev = 0
  parts.push({ ...chunk, at: total })
  check(Array.isArray(chunk.cues), '缺少字幕列表')
  for (const [a, b, text] of chunk.cues) {
    check(
      Number.isFinite(a) &&
        Number.isFinite(b) &&
        a >= prev &&
        b > a &&
        b <= chunk.seconds &&
        text &&
        typeof text === 'string',
      '字幕时间有误 ' + text,
    )
    check(Array.from(text).length <= 36, '此处建议拆成两句 ' + text)
    cues.push([total + a, total + b, text])
    prev = b
  }
  total += chunk.seconds
}
check(
  cues.length &&
    total > 0 &&
    Array.isArray(chapters) &&
    chapters.length &&
    chapters[0][0] === 0 &&
    chapters.every(
      ([a, h], i) =>
        typeof h === 'string' &&
        h &&
        Number.isFinite(a) &&
        a < total &&
        (!i || a > chapters[i - 1][0]),
    ),
  '检查镜头起点、顺序和项目总时长',
)
const latest = (t) => chapters.filter((row) => row[0] <= t).at(-1)
const summary = () =>
  console.log(
    [
      ep.title,
      total.toFixed(2) + ' 秒',
      silent ? '静音' : parts.length + ' 个配音段落',
      chapters.length + ' 个镜头',
      cues.length + ' 条字幕',
    ].join(' · '),
  )
fs.mkdirSync(out, { recursive: true })
function writeText() {
  const srt = cues
    .map(([a, b, s], i) => [i + 1, timecode(a) + ' --> ' + timecode(b), s, ''].join('\n'))
    .join('\n')
  fs.writeFileSync(dest('字幕.srt'), srt)
  const body = [
    '# ' + ep.title,
    '',
    '## 口播稿',
    '',
    ...parts.flatMap((v) => [v.cues.map((r) => r[2]).join(''), '']),
    '## 逐镜头导演稿',
    '',
    ...chapters.flatMap(([a, h, k, desc], i) => [
      '### ' + timecode(a).substring(3, 8) + '　' + h,
      '',
      desc || '',
      '',
      cues
        .filter((c) => latest(c[0] + 0.025)[0] === a)
        .map((c) => c[2])
        .join(''),
      '',
    ]),
    '## 事实与来源',
    '',
    ...refs.map(
      (r) =>
        '- ' +
        r.claim +
        (r.url ? ' [依据](' + (/^https?:/.test(r.url) ? r.url : '../' + r.url) + ')' : ''),
    ),
  ].join('\n')
  fs.writeFileSync(dest('脚本与分镜.md'), body + '\n')
}
function validate() {
  const clips = [...parts, ...(ep.music ? [{ file: ep.music, seconds: total }] : [])]
  for (const item of clips) {
    check(
      typeof item.file === 'string' && item.file && !path.isAbsolute(item.file),
      '请提供工程内的相对音频路径',
    )
    const f = here(item.file)
    check(fs.existsSync(f), '未找到音频 ' + item.file)
    const probe = info(f),
      duration = +probe.format.duration
    check(
      probe.streams.some((s) => s.codec_type === 'audio') && Number.isFinite(duration),
      '无音轨 ' + item.file,
    )
    check(
      duration >= item.seconds - 0.06 &&
        (item.file === ep.music || duration <= item.seconds + 0.09),
      '时长不匹配 ' + item.file + ' ' + duration + ' vs ' + item.seconds,
    )
  }
}
function mixAudio() {
  validate()
  const args = [],
    fl = [],
    rate = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo'
  for (const [i, part] of parts.entries()) {
    const f = here(part.file),
      [l, peak] = meter(f),
      gain = Math.min(-16.5 - l, -1 - peak + 2.0)
    args.push('-i', f)
    fl.push(
      '[' +
        i +
        ':a]' +
        rate +
        ',apad,atrim=duration=' +
        part.seconds +
        ',asetpts=PTS-STARTPTS,volume=' +
        gain +
        'dB[v' +
        i +
        ']',
    )
  }
  fl.push(
    parts.map((p, i) => '[v' + i + ']').join('') + 'concat=n=' + parts.length + ':v=0:a=1[vo]',
  )
  let source = '[vo]'
  if (ep.music) {
    const f = here(ep.music),
      [l, peak] = meter(f),
      gain = Math.min((ep.musicLUFS ?? -31) - l, -4 - peak)
    args.push('-i', f)
    fl.push(
      '[' +
        parts.length +
        ':a]' +
        rate +
        ',apad,atrim=duration=' +
        total +
        ',asetpts=PTS-STARTPTS,volume=' +
        gain +
        'dB,afade=t=in:d=0.12,afade=t=out:st=' +
        Math.max(0, total - 0.72) +
        ':d=0.7[mus]',
    )
    fl.push(
      '[vo]asplit=2[narr][det]',
      '[mus][det]sidechaincompress=threshold=0.038:ratio=2.2:attack=35:release=370:makeup=1[duck]',
      '[narr][duck]amix=inputs=2:normalize=0:duration=first[mix]',
    )
    source = '[mix]'
  }
  fl.push(
    source + 'alimiter=limit=0.832:level=0:latency=1,apad,atrim=duration=' + total + '[mixout]',
  )
  const wav = dest('.mix.wav')
  ff([
    ...args,
    '-filter_complex',
    fl.join(';'),
    '-map',
    '[mixout]',
    '-ar',
    '48000',
    '-c:a',
    'pcm_s16le',
    wav,
  ])
  const [level, peak] = meter(wav)
  console.log('混音', level, 'LUFS', peak, 'dBTP')
  return wav
}

// A long narration may use a different number of clips than the source
// animation. Project the same absolute captions back onto the author's clock.
function drawingEpisode() {
  if (ep.sceneSeconds == null) return ep
  const times = ep.sceneSeconds
  check(
    Array.isArray(times) && times.length && times.every((n) => Number.isFinite(n) && n > 0),
    '原分镜时间轴有误',
  )
  const ms = (x) => Math.round(x * 1000)
  let at = 0,
    i = 0
  const visual = times.map((seconds) => {
    const start = at,
      end = at + ms(seconds),
      rows = []
    while (i < cues.length && ms(cues[i][0]) < end) {
      const [a, b, text] = cues[i++]
      check(ms(a) >= start && ms(b) <= end, '字幕跨越原分镜段落')
      rows.push([(ms(a) - start) / 1000, (ms(b) - start) / 1000, text])
    }
    at = end
    return { seconds, cues: rows }
  })
  check(i === cues.length && at === ms(total), '原分镜时长与音轨不匹配')
  return { ...ep, parts: visual }
}
async function main() {
  summary()
  if (op === 'text') {
    writeText()
    return
  }
  if (op === 'mix') {
    mixAudio()
    return
  }
  const mod = require(here('scene.cjs'))
  const visual = drawingEpisode()
  if (mod.verify) console.log(mod.verify(visual))
  if (op === 'check') {
    if (!silent) validate()
    return
  }
  const width = op === 'still' ? Number(options[1] || 960) : op === 'draft' ? 960 : 1920,
    height = (width * 9) / 16
  check(
    Number.isInteger(height) && width >= 320 && width <= 3840,
    '画幅需为 16:9，建议 960 或 1920',
  )
  const canvas = ink.createCanvas(width, height),
    ctx = canvas.getContext('2d'),
    pen = ink.pen(ctx)
  ctx.scale(width / 1920, width / 1920)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const env = { ...ink, ...pen, ep: visual, root, total, here, width, height }
  const scene = await mod.prepare(env)
  function draw(t, cover = false) {
    const chapter = latest(t),
      sub = cues.find((q) => q[0] <= t && q[1] > t)
    ctx.save()
    ctx.fillStyle = '#f4f2ea'
    ctx.fillRect(0, 0, 1920, 1080)
    pen.beginFrame()
    const controls = scene(t, chapter, cover) || {}
    if (!controls.noTitle) ink.title(pen, t, chapter, controls.dark || 0)
    if (!cover && sub) ink.subtitle(pen, sub[2])
    ctx.restore()
  }
  const reportLabels = () => {
    if (pen.hiddenLabels()) console.log('隐藏标注 ' + pen.hiddenLabels())
  }
  if (op === 'still') {
    const t = Number(options[0] || 0)
    check(t >= 0 && t < total, '时间超出片长')
    const cover = options.includes('cover')
    draw(t, cover)
    reportLabels()
    const f = dest(cover ? '封面.png' : '预览-' + t + '.png')
    fs.writeFileSync(f, canvas.toBuffer('image/png'))
    console.log(f)
    return
  }
  writeText()
  const draft = op === 'draft',
    noAudio = silent,
    wav = noAudio ? null : mixAudio()
  const rate = draft ? 15 : fps,
    N = Math.round(total * rate),
    label = draft ? (noAudio ? '无声预演' : '预演') : noAudio ? '无声动画' : '科普动画'
  const tmp = dest('.' + label + '-render.mp4'),
    finalPath = dest(label + '.mp4')
  if (!draft) {
    draw(ink.clamp(ep.coverAt ?? 0, 0, total - 0.02), true)
    fs.writeFileSync(dest('封面.png'), canvas.toBuffer('image/png'))
  }
  const p = spawn(
    'ffmpeg',
    [
      '-nostats',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-video_size',
      width + 'x' + height,
      '-r',
      String(rate),
      '-i',
      'pipe:0',
      ...(wav ? ['-i', wav, '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '192k'] : ['-an']),
      '-vf',
      'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
      '-c:v',
      'libx264',
      '-threads',
      '6',
      '-preset',
      draft ? 'veryfast' : 'fast',
      '-crf',
      draft ? '19' : '16',
      '-colorspace',
      'bt709',
      '-color_trc',
      'bt709',
      '-color_primaries',
      'bt709',
      '-movflags',
      '+faststart',
      '-metadata',
      'title=' + ep.title,
      tmp,
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  const done = once(p, 'close')
  p.stdin.on('error', () => {})
  try {
    for (let i = 0; i < N; i++) {
      draw(i / rate)
      // The frame buffer is reused only after the subprocess has consumed it.
      await new Promise((resolve, reject) =>
        p.stdin.write(canvas.data(), (err) => (err ? reject(err) : resolve())),
      )
      if (i && i % (rate * 15) === 0) console.log('画面 ' + i / rate + ' / ' + total + 's')
    }
  } finally {
    p.stdin.end()
  }
  check((await done)[0] === 0, '视频编码异常')
  const probe = info(tmp),
    v = probe.streams.find((s) => s.codec_type === 'video'),
    a = probe.streams.find((s) => s.codec_type === 'audio')
  check(
    v &&
      v.width === width &&
      v.height === height &&
      Math.abs(+v.duration - total) < 0.08 &&
      (noAudio || (a && Math.abs(+a.duration - total) < 0.08)),
    '音画或时间校验未通过',
  )
  reportLabels()
  fs.renameSync(tmp, finalPath)
  console.log('已验证 ' + finalPath)
}
main().catch((e) => {
  console.error(e.message)
  if (process.env.VERBOSE) console.error(e.stack)
  process.exitCode = 1
})
