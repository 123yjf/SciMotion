'use strict'
const { createCanvas, loadImage } = require('@napi-rs/canvas')
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(v, b)),
  lerp = (a, b, p) => a + (b - a) * p
const ease = (x) => {
  x = clamp(x)
  return x * x * (3 - 2 * x)
}
const step = (t, a, b) => ease((t - a) / (b - a)),
  win = (t, a, b, r = 0.32) => step(t, a, a + r) * (1 - step(t, b - r, b))
const mix = (a, b, t) => {
  let n = parseInt(a.slice(1), 16),
    m = parseInt(b.slice(1), 16)
  return (
    '#' +
    [16, 8, 0]
      .map((d) =>
        Math.round(lerp((n >> d) & 255, (m >> d) & 255, t))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
function pen(c) {
  const group = (fn) => {
    c.save()
    fn()
    c.restore()
  }
  const alpha = (v, fn) => {
    if (v > 0.002)
      group(() => {
        c.globalAlpha *= clamp(v)
        fn()
      })
  }
  function paint(fill, stroke, width = 1) {
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (stroke && width) {
      c.strokeStyle = stroke
      c.lineWidth = width
      c.stroke()
    }
  }
  function rect(x, y, w, h, r, fill, stroke, d) {
    c.beginPath()
    c.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)))
    paint(fill, stroke, d)
  }
  function oval(x, y, w, h, fill, stroke, d) {
    if (w <= 0 || h <= 0) return
    c.beginPath()
    c.ellipse(x, y, w, h, 0, 0, Math.PI * 2)
    paint(fill, stroke, d)
  }
  const dot = (x, y, r, ...args) => oval(x, y, r, r, ...args)
  function line(pts, stroke, width = 4, fill = null, close = false) {
    if (pts.length < 2) return
    c.beginPath()
    c.moveTo(...pts[0])
    for (const p of pts.slice(1)) c.lineTo(...p)
    if (close) c.closePath()
    paint(fill, stroke, width)
  }
  const polygon = (p, f, s, d) => line(p, s, d, f, true)
  function arrow(a, b, color, d = 5, len = 17) {
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]),
      u = Math.cos(ang),
      v = Math.sin(ang),
      base = [b[0] - len * u, b[1] - len * v]
    line([a, base], color, d)
    polygon(
      [
        b,
        [base[0] + 0.57 * len * v, base[1] - 0.57 * len * u],
        [base[0] - 0.57 * len * v, base[1] + 0.57 * len * u],
      ],
      color,
    )
  }
  function stops(g, colors) {
    colors.forEach((s, i) =>
      Array.isArray(s) ? g.addColorStop(...s) : g.addColorStop(i / (colors.length - 1), s),
    )
    return g
  }
  const grad = (x, y, x1, y1, ...colors) => stops(c.createLinearGradient(x, y, x1, y1), colors)
  const glow = (x, y, r, ...colors) => stops(c.createRadialGradient(x, y, 0, x, y, r), colors)
  function font(size = 42, weight = 700) {
    c.font =
      weight +
      ' ' +
      size +
      'px "Avenir Next","Hiragino Sans GB","Heiti SC","Noto Sans CJK SC","WenQuanYi Zen Hei",sans-serif'
  }
  function label(
    str,
    x,
    y,
    size,
    fill,
    weight = 700,
    align = 'center',
    max = Infinity,
    outline,
    width = 3,
  ) {
    str = String(str)
    font(size, weight)
    if (max !== Infinity) {
      const w = c.measureText(str).width
      if (w > max) font((size * max) / w, weight)
    }
    c.textAlign = align
    c.textBaseline = 'middle'
    if (outline) {
      c.strokeStyle = outline
      c.lineWidth = width
      c.strokeText(str, x, y)
    }
    c.fillStyle = fill
    c.fillText(str, x, y)
  }
  function tag(str, x, y, size, fg, bg, stroke = null) {
    font(size)
    const w = c.measureText(str).width + size * 1.2
    rect(x - w / 2, y - 0.84 * size, w, size * 1.68, 0.45 * size, bg, stroke, 2)
    label(str, x, y - 0.01 * size, size, fg)
  }

  // Screen-space callouts. Keep a stable side while the point moves.
  const slots = new Map(),
    occupied = []
  let hidden = 0
  function beginFrame() {
    occupied.length = 0
  }
  function annotate(
    text,
    x,
    y,
    { id = text, size = 32, gap = 22, avoid = [], lines = [], fg = '#23322d', bg = '#fffdf5' } = {},
  ) {
    font(size)
    const w = Math.ceil(c.measureText(String(text)).width + size),
      h = Math.ceil(size * 1.6)
    const sides = [
      [1, 0],
      [-1, 0],
      [0, -1],
      [0, 1],
      [1, -1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ]
    const last = slots.get(id)
    const order = [...sides.keys()]
    if (last != null) order.unshift(...order.splice(last, 1))
    for (const slot of order) {
      const [dx, dy] = sides[slot]
      const a = Math.round(x + dx * (gap + w / 2) - w / 2),
        b = Math.round(y + dy * (gap + h / 2) - h / 2)
      if (a < 60 || b < 192 || a + w > 1860 || b + h > 890) continue
      const l = a - 8,
        r = a + w + 8,
        t = b - 8,
        u = b + h + 8
      if ([...occupied, ...avoid].some(([x, y, w, h]) => x < r && x + w > l && y < u && y + h > t))
        continue
      // Clip each segment to the padded box, including its end points.
      if (
        lines.some(([x1, y1, x2, y2]) => {
          let lo = 0,
            hi = 1
          for (const [p, d, min, max] of [
            [x1, x2 - x1, l, r],
            [y1, y2 - y1, t, u],
          ]) {
            if (d === 0) {
              if (p < min || p > max) return false
              continue
            }
            const start = (min - p) / d,
              end = (max - p) / d
            lo = Math.max(lo, Math.min(start, end))
            hi = Math.min(hi, Math.max(start, end))
          }
          return lo <= hi
        })
      )
        continue
      const box = [a, b, w, h]
      occupied.push(box)
      slots.set(id, slot)
      group(() => {
        rect(a, b, w, h, 10, bg)
        label(text, a + w / 2, b + h / 2, size, fg)
      })
      return box
    }
    hidden++
    return null
  }
  return {
    c,
    alpha,
    group,
    beginFrame,
    annotate,
    hiddenLabels: () => hidden,
    rect,
    oval,
    dot,
    line,
    polygon,
    arrow,
    grad,
    glow,
    label,
    font,
    tag,
  }
}
function title(p, t, chapter, night = 0) {
  const { rect, label, alpha } = p,
    [a, heading, kicker] = chapter
  const f = step(t, a, a + 0.38)
  const color = mix('#112f42', '#ecfcff', night),
    accent = mix('#107e81', '#60e5d6', night)
  const x = 90 - 14 * (1 - f)
  rect(64, 54, 8, 111 * f + 1, 4, accent)
  alpha(0.6 + 0.4 * f, () => {
    label(kicker || '', x, 71, 29, accent, 700, 'left', 850)
    label(heading, x, 136, 57, color, 800, 'left', 1430)
  })
}
function subtitle(p, str) {
  const { label, rect, group, grad, c, font } = p
  if (!str) return
  // Keep the spoken line compact. Punctuation inside the line marks a real pause.
  str = str.replace(/[，。；]$/u, '')
  const y = 995,
    size = 51
  font(size, 700)
  let w = Math.min(c.measureText(str).width, 1720)
  group(() => {
    c.shadowColor = '#081d2b30'
    c.shadowBlur = 12
    c.shadowOffsetY = 3
    rect(960 - w / 2 - 30, y - 44, w + 60, 88, 18, '#091e30d9')
  })
  label(str, 960, y - 1, size, '#ffffff', 700, 'center', 1720)
}
module.exports = {
  createCanvas,
  loadImage,
  pen,
  title,
  subtitle,
  step,
  win,
  lerp,
  clamp,
  ease,
  mix,
}
