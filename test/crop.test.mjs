// node --test test/crop.test.mjs
import test from 'node:test'
import assert from 'node:assert'
import { fitCrop, moveCrop } from '../src/lib/crop.ts'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`)

test('o recorte não sai da imagem', () => {
  const c = fitCrop({ x: 0, y: 0, zoom: .2, angle: 0 }, 400, 800)
  assert.equal(c.zoom, 1); near(c.x, .5); near(c.y, .25)
  near(fitCrop({ x: 1, y: 1, zoom: 2, angle: 0 }, 400, 800).x, .75)
  near(fitCrop({ x: 0, y: .5, zoom: 1, angle: 45 }, 400, 400).x, .5)
})

test('arrastar segue o dedo, também com a foto inclinada', () => {
  const c = { x: .5, y: .5, zoom: 4, angle: 0 }
  near(moveCrop(c, 40, 0, 100, 400, 400).x, .4)
  // Inclinada 45°, arrastar para a direita anda na diagonal da imagem.
  const t = moveCrop({ ...c, angle: 45 }, 10, 0, 100, 400, 400)
  assert.ok(t.x < .5 && t.y > .5); near(.5 - t.x, t.y - .5)
})
