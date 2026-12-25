const { createCanvas } = require('../../engine/node_modules/@napi-rs/canvas')
const fs = require('fs'),
  dir = 'Build/Workshop.iconset'
fs.mkdirSync(dir, { recursive: true })
for (const n of [16, 32, 128, 256, 512])
  for (const multiple of [1, 2]) {
    const k = n * multiple,
      canvas = createCanvas(k, k),
      c = canvas.getContext('2d')
    c.scale(k / 1024, k / 1024)
    function grad(x, y, a, b, colors) {
      let g = c.createLinearGradient(x, y, a, b)
      colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v))
      return g
    }
    function box(x, y, w, h, r, color) {
      c.fillStyle = color
      c.beginPath()
      c.roundRect(x, y, w, h, r)
      c.fill()
    }
    function blur(col, amt = 0, offset = 0) {
      c.shadowColor = col
      c.shadowBlur = (amt * k) / 1024
      c.shadowOffsetY = (offset * k) / 1024
    }
    function ring(angle, fill) {
      c.save()
      c.translate(510, 512)
      c.rotate(angle)
      c.lineWidth = 34
      c.strokeStyle = fill
      c.beginPath()
      c.ellipse(0, 0, 324, 140, 0, 0, Math.PI * 2)
      c.stroke()
      c.restore()
    }
    blur('#0B243B4D', 28, 18)
    box(94, 94, 836, 836, 191, grad(0, 72, 0, 920, ['#5CE2D5', '#1D869B', '#0B2637']))
    blur('transparent')
    box(
      101,
      103,
      822,
      807,
      186,
      grad(112, 122, 830, 936, ['#23617A', '#123D55', '#102F48', '#0A1F36']),
    )
    let wash = c.createRadialGradient(306, 99, 0, 306, 99, 683)
    wash.addColorStop(0, '#83fff134')
    wash.addColorStop(1, '#61cbf400')
    box(105, 103, 815, 802, 183, wash)
    ring(-0.86, grad(-300, 0, 320, 0, ['#34989b', '#46dfc6', '#c4ffff']))
    ring(0.77, grad(-240, 0, 243, 0, ['#edfffb', '#87eae1', '#3ab1c2']))
    blur('#08182877', 16, 12)
    c.fillStyle = '#f3fffc'
    c.beginPath()
    c.arc(510, 512, 188, 0, Math.PI * 2)
    c.fill()
    blur('transparent')
    c.fillStyle = grad(448, 395, 515, 625, ['#FFA84E', '#FF7E3F', '#ED5833'])
    c.beginPath()
    c.moveTo(465, 410)
    c.quadraticCurveTo(437, 393, 437, 435)
    c.lineTo(437, 588)
    c.quadraticCurveTo(437, 630, 475, 609)
    c.lineTo(609, 534)
    c.quadraticCurveTo(643, 514, 609, 491)
    c.closePath()
    c.fill()
    c.fillStyle = '#FFC36D'
    c.beginPath()
    c.arc(726, 290, 47, 0, 2 * Math.PI)
    c.fill()
    fs.writeFileSync(
      dir + '/icon_' + n + 'x' + n + (multiple === 2 ? '@2x' : '') + '.png',
      canvas.toBuffer('image/png'),
    )
  }
