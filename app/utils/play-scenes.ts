import type { PlayFact } from '../../shared/play-facts'

const daySkies = {
  rail: ['#80caf4', '#a8e1f7', '#fff0c2', '#fff7dd'],
  cinema: ['#9bcffa', '#c7ddff', '#ffdfde', '#ffe4bd'],
  orbit: ['#687fdc', '#8ab7fb', '#a7eaff', '#dbf8ff'],
  music: ['#a4d7ff', '#c3e4ff', '#ffe0eb', '#ffe2bf'],
  favorites: ['#b9c3ff', '#ffdaf3', '#ffe5ce', '#fff3cc'],
  game: ['#93cef7', '#c8e6ff', '#e6e2ff', '#ffdeef'],
  peak: ['#88d5f7', '#bdeef9', '#fff0ce', '#ffd8b1']
}

const nightSkies = {
  rail: ['#302458', '#c65789', '#ffad73', '#ffdc92'],
  cinema: ['#181538', '#402a76', '#b24280', '#fa7367'],
  orbit: ['#100e2d', '#231b52', '#533993', '#ab79da'],
  music: ['#10163e', '#253677', '#9950a6', '#fe8095'],
  favorites: ['#261443', '#843b85', '#db7394', '#ffd993'],
  game: ['#121737', '#333074', '#7767c9', '#f4a3ad'],
  peak: ['#101734', '#204873', '#478d9a', '#ffce8f']
}

// One low-resolution stage per fact. Paint scenery once, then restore it
// before each animation frame. All geometry is in the same 200 × 144 space.
export function createScene(canvas: HTMLCanvasElement, fact: PlayFact, night: boolean) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { theme } = fact
  const sky = (night ? nightSkies : daySkies)[theme]
  const mountains = night ? ['#a45378', '#673d72', '#342a59'] : ['#91bdce', '#66abb4', '#478b9e']
  let seed = 77
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  }
  const disc = (x: number, y: number, r: number, color: string) => {
    for (let i = -r; i <= r; i++) {
      const half = Math.round(Math.sqrt(r * r - i * i))
      rect(x - half, y + i, half * 2 + 1, 1, color)
    }
  }
  const line = (x: number, y: number, x2: number, y2: number, c: string) => {
    const n = Math.max(Math.abs(x2 - x), Math.abs(y2 - y), 1)
    for (let i = 0; i <= n; i++) rect(x + ((x2 - x) * i) / n, y + ((y2 - y) * i) / n, 1, 1, c)
  }
  const gradient = ctx.createLinearGradient(0, 0, 0, theme === 'orbit' ? 155 : 94)
  sky.forEach((color, i) => gradient.addColorStop(i / 3, color))
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 200, 144)
  const dark = night ? '#100e29' : '#374972'
  const cream = night ? '#fff2bd' : '#fffceb'
  if (night || theme === 'orbit') {
    for (let i = 0; i < 160; i++) rect(random() * 200, random() * 95, 1, 1, i % 4 ? '#ffffff55' : cream)
  }
  const star = (x: number, y: number, r: number, color: string) => {
    rect(x - r, y, 2 * r + 1, 1, color)
    rect(x, y - r, 1, 2 * r + 1, color)
  }
  function city(y: number, color: string, light: string) {
    for (let x = 0; x < 200;) {
      const w = 5 + Math.floor(random() * 13),
        h = Math.floor(random() * 25),
        top = y - h
      rect(x, top, w, 144 - top, color)
      if (random() < 0.45) rect(x + 3, top - 5, 1, 5, color)
      for (let a = x + 2; a < x + w - 1; a += 3)
        for (let b = top + 3; b < y + 6; b += 4) if (random() < 0.38) rect(a, b, 1, 2, light)
      x += w + 1
    }
    rect(0, y + 4, 200, 144 - y, color)
  }
  function horizon(x: number, y: number) {
    disc(x, y, 30, '#ffb76542')
    disc(x, y, 23, night ? '#ffe49c' : '#fff5bc')
    for (let i = 0; i < 50; i++)
      rect(
        random() * 200,
        26 + random() * 50,
        4 + random() * 26,
        1 + random(),
        night ? '#ffd1a544' : '#ffffff66'
      )
    for (let j = 0; j < 3; j++) {
      let drift = 0
      for (let i = 0; i < 200; i++) {
        drift += (random() - 0.5) * 2
        const high = Math.round(74 + j * 12 + drift + 9 * Math.sin(i / 19 + j * 4) + 6 * Math.cos(i / 11 - j))
        rect(i, high, 1, 144 - high, mountains[j]!)
      }
    }
  }

  if (theme === 'rail') {
    horizon(126, 51)
    // Steel viaduct, with sunlit rails.
    for (let i = 0; i < 200; i += 30) {
      rect(i, 99, 4, 45, dark)
      line(i + 4, 116, i + 29, 101, dark)
      line(i + 4, 101, i + 29, 116, dark)
    }
    rect(0, 96, 200, 7, dark)
    rect(0, 97, 200, 1, '#db6d74')
    for (let i = 0; i < 200; i += 5) rect(i, 95, 2, 2, dark)
    for (let i = 0; i < 50; i++) {
      const x = random() * 200,
        h = 8 + random() * 21
      for (let a = 0; a < h; a++) rect(x - a / 5, 144 - h + a, 1 + a * 0.4, 1, night ? dark : '#376e7d')
    }
  } else if (theme === 'cinema') {
    city(86, night ? '#51265a' : '#bc9cbb', night ? '#ffa166' : '#fff0db')
    city(106, night ? '#20173e' : '#847fa6', night ? '#ae639b' : '#efd8ed')
    // Rooftop neon letters on a stepped art deco facade.
    rect(68, 60, 110, 84, dark)
    rect(76, 51, 94, 93, night ? '#602950' : '#c8576d')
    rect(83, 42, 80, 102, night ? '#321538' : '#963d60')
    rect(93, 36, 60, 10, '#e25273')
    for (const x of [73, 80, 164, 171]) {
      rect(x, 57, 2, 75, '#ff526d')
      rect(x, 57, 1, 75, '#ffdd93')
    }
    rect(81, 43, 84, 26, '#f75181')
    rect(82, 44, 82, 24, '#ffb4b0')
    rect(83, 45, 80, 22, dark)
    const letters = [
      '1111/1000/1000/1000/1111',
      '111/010/010/010/111',
      '1001/1101/1011/1001/1001',
      '1111/1000/1110/1000/1111',
      '10001/11011/10101/10001/10001',
      '0110/1001/1111/1001/1001'
    ]
    let x = 89
    for (const letter of letters) {
      letter.split('/').forEach((row, y) =>
        [...row].forEach((v, i) => {
          if (v === '1') {
            rect(x + i * 2, 51 + y * 2, 2, 3, '#eb3668')
            rect(x + i * 2, 50 + y * 2, 2, 2, '#fff2dd')
          }
        })
      )
      x += letter.indexOf('/') * 2 + 4
    }
    rect(61, 67, 124, 24, '#8d2345')
    rect(64, 70, 118, 17, '#ff9f54')
    rect(65, 71, 116, 15, '#ffeb9c')
    for (let j = 0; j < 3; j++) star(113 + j * 10, 78, j === 1 ? 4 : 2, '#cd3856')
    for (const x of [88, 112, 136]) {
      rect(x, 95, 22, 31, '#ec5367')
      rect(x + 1, 96, 20, 29, '#ffb15b')
      rect(x + 2, 97, 18, 26, '#521e46')
      rect(x + 3, 98, 16, 13, '#f87654')
      rect(x + 10, 96, 2, 28, '#fa9857')
    }
    for (let i = 0; i < 4; i++) rect(69 - i * 2, 125 + i * 3, 108 + i * 4, 2, '#b33a62')
    rect(0, 137, 200, 7, dark)
  } else if (theme === 'orbit') {
    // Curved atmospheric bands, water, land and long strings of clouds.
    for (let i = 0; i < 200; i++) {
      const edge = 87 + Math.pow(i - 110, 2) / 340
      rect(i, edge - 7, 1, 68, '#958aff66')
      rect(i, edge - 3, 1, 68, '#7bdcff')
      rect(i, edge, 1, 68, '#efffff')
      rect(i, edge + 2, 1, 66, '#258ace')
      rect(i, edge + 15, 1, 52, night ? '#2b56ac' : '#257fc8')
      rect(i, edge + 28, 1, 40, night ? '#263174' : '#4367af')
      const coast = 9 * Math.sin(i / 9) + 5 * Math.cos(i / 6)
      if (coast > 0) rect(i, edge + 5 + coast * 0.4, 1, coast + random() * 3, '#5cc7c1')
      if (Math.sin(i / 8) + Math.cos(i / 15) > 0.25)
        rect(i, edge + 4 + 3 * Math.cos(i / 11), 1, 1 + random() * 2, '#c6f5ff')
      if (random() > 0.67) rect(i, edge + 22 + Math.cos(i / 6) * 4, 1, 1, '#ffd580')
    }
    disc(169, 30, 11, '#ffe6b8')
    if (night) disc(165, 27, 10, '#342468')
  } else if (theme === 'peak') {
    disc(140, 46, 17, '#ffe8ab')
    city(88, night ? '#254060' : '#87b9cc', night ? '#feaf71' : '#ffefc4')
    city(110, night ? '#14233d' : '#547a9c', night ? '#71b6be' : '#a2d7eb')
  } else {
    city(99, night ? '#402e69' : '#acabd8', night ? '#e49092' : '#f3e3ff')
    city(123, night ? '#1a1738' : '#787fb7', night ? '#8e67b1' : '#dcc9eb')
    if (theme === 'music') {
      // Turntable, platter and tone arm.
      rect(68, 42, 108, 75, dark)
      rect(66, 37, 108, 74, '#eb4874')
      rect(66, 36, 108, 71, '#ff967a')
      rect(69, 39, 102, 65, '#f36278')
      rect(71, 41, 98, 61, '#893359')
      disc(108, 72, 30, '#f79b85')
      disc(108, 72, 29, dark)
      for (let i = 0; i < 9; i++) disc(108, 72, 27 - i * 2, i % 2 ? '#1c1736' : '#35234b')
      disc(108, 72, 10, '#ff5272')
      disc(108, 72, 6, '#ffbd6a')
      disc(108, 72, 2, cream)
      disc(153, 53, 8, dark)
      disc(153, 53, 5, '#a2bdd7')
      rect(151, 53, 4, 25, dark)
      rect(152, 53, 2, 25, cream)
      for (let i = 0; i < 3; i++) line(152 + i, 78, 136 + i, 91, i === 0 ? dark : cream)
      rect(132, 88, 8, 7, dark)
      rect(133, 89, 6, 4, '#ff7787')
      disc(160, 95, 4, dark)
      disc(160, 94, 3, cream)
    }
  }
  const backdrop = ctx.getImageData(0, 0, 200, 144)
  return (t: number) => {
    ctx.putImageData(backdrop, 0, 0)
    if (!night && theme !== 'orbit') {
      // Clouds move slowly above the foreground sprites and the solar disc.
      for (let i = 0; i < 4; i++) {
        const x = ((35 + i * 71 + t * ((i % 2) + 1)) % 255) - 35
        const y = [28, 17, 7, 23][i]!
        rect(x, y, 32, 2, '#ffffffbb')
        rect(x + 6, y - 2, 21, 2, '#ffffffcc')
        rect(x + 10, y - 4, 10, 2, '#ffffffcc')
        rect(x + 35, y, 6, 1, '#ffffffaa')
      }
    } else
      for (let i = 0; i < 11; i++) {
        const pulse = Math.sin(t * 2 + i * 17)
        star((i * 43 + 53) % 195, 8 + ((i * 17) % 32), pulse > 0.6 ? 2 : 1, pulse > 0 ? cream : '#ffffff6b')
      }
    if (theme === 'rail') {
      const nose = 151 + Math.round(21 * Math.sin(t * 0.58))
      // Connected carriages pass continuously behind the cab.
      for (let x = nose - 270; x < nose - 25; x += 49) {
        rect(x, 79, 48, 15, '#fff2d8')
        rect(x, 87, 48, 4, '#fb3e4e')
        rect(x, 91, 48, 3, '#aa4967')
        for (let i = 0; i < 6; i++) rect(x + 3 + i * 7, 81, 5, 5, '#302553')
        rect(x, 93, 49, 2, '#211b37')
      }
      for (let i = 0; i < 25; i++) {
        const a = i < 7 ? 0 : Math.floor((i - 6) * 0.6)
        rect(nose - 25 + i, 79 + a, 1, 15 - a, '#fff2d8')
        if (i < 15) rect(nose - 25 + i, 81 + a, 1, 5 - Math.floor(i / 5), '#302553')
        rect(nose - 25 + i, 89 + a * 0.3, 1, 2, '#fb3e4e')
      }
      rect(nose - 5, 90, 4, 2, '#fff')
      for (let i = 0; i < 3; i++) {
        const x = 200 - ((i * 83 + t * 31) % 250)
        rect(x, 56, 2, 41, dark)
        rect(x - 6, 57, 14, 2, dark)
      }
    } else if (theme === 'cinema') {
      for (let i = 0; i < 30; i++)
        for (const y of [68, 88]) {
          rect(64 + i * 4, y, 2, 2, (i + Math.floor(t * 5)) % 4 ? '#ffce6a' : '#fffef5')
        }
    } else if (theme === 'orbit') {
      const x = 108 + Math.sin(t * 0.6) * 15,
        y = 48 + Math.cos(t * 0.8) * 5
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(-0.33 + 0.04 * Math.sin(t))
      rect(-37, -2, 74, 5, '#9299dd')
      for (const start of [-40, 13]) {
        rect(start, -10, 27, 20, '#95defa')
        for (let a = 0; a < 4; a++)
          for (let b = 0; b < 3; b++) rect(start + 2 + a * 6, -8 + b * 6, 5, 5, '#3454b8')
      }
      rect(-9, -10, 18, 24, '#959acd')
      rect(-9, -10, 18, 15, '#fff3d9')
      rect(-7, -7, 14, 5, '#fa746e')
      rect(-3, -20, 6, 10, '#e4e2fb')
      for (let i = 0; i < 7; i++) rect(i - 13, i - 24, 26 - i * 2, 1, '#c9c9ff')
      rect(-13, -25, 26, 2, cream)
      rect(-1, -29, 2, 5, cream)
      rect(-2, -32, 4, 4, Math.sin(t * 3) > 0 ? '#ff6666' : cream)
      ctx.restore()
    } else if (theme === 'music') {
      for (let i = 0; i < 2; i++) {
        const a = t * 2 + i * Math.PI
        line(
          108 + Math.cos(a) * 14,
          72 + Math.sin(a) * 14,
          108 + Math.cos(a) * 26,
          72 + Math.sin(a) * 26,
          '#ae9fe8'
        )
      }
      for (let i = 0; i < 4; i++) {
        const x = 80 + 26 * i + Math.sin(t + i) * 3,
          y = 30 - ((t * 6 + 11 * i) % 27)
        const note = night ? cream : '#71519b'
        disc(x, y, 2, note)
        rect(x + 2, y - 8, 1, 8, note)
        rect(x + 3, y - 8, 4, 2, note)
      }
    } else if (fact.bars) {
      const max = Math.max(...fact.bars)
      const step = Math.min(17, 138 / fact.bars.length)
      fact.bars.forEach((v, i) => {
        const x = 121 + (i - fact.bars!.length / 2) * step
        const h = Math.max(2, Math.round(((65 * v) / max) * Math.min(1, 0.15 + t * 2)))
        rect(
          x,
          110 - h,
          step - 1,
          h,
          v === max ? (night ? '#ffe794' : '#ffab32') : night ? '#77d8cf' : '#1d707e'
        )
        if (v === max) star(x + step / 2, 103 - h, 2, cream)
      })
    }
  }
}
