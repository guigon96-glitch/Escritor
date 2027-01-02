// node --test test/edits.test.mjs
import test from 'node:test'
import assert from 'node:assert'
import { applyEdit, staleBackups } from '../src/lib/edits.ts'

test('troca só trecho exato e único', () => {
  const html = '<p>Ele correu.</p><p>Ele <em>parou</em>.</p>'
  assert.equal(applyEdit(html, { cena: 'a', trecho: '<em>parou</em>', novo: '$& caiu' }), '<p>Ele correu.</p><p>Ele $& caiu.</p>')
  assert.equal(applyEdit(html, { cena: 'a', novo: '<p>x</p>' }), '<p>x</p>')
  assert.throws(() => applyEdit(html, { cena: 'a', trecho: 'Ele', novo: '' }), /mais de uma vez/)
  assert.throws(() => applyEdit(html, { cena: 'a', trecho: 'Ela', novo: '' }), /não encontrado/)
  assert.throws(() => applyEdit(html, { cena: 'a', trecho: '', novo: 'x' }), /não encontrado/)
})

test('ficam os 10 backups mais novos; cenas da mesma alteração contam como um', () => {
  const snaps = Array.from({ length: 12 }, (_, i) => [{ createdAt: i, id: i + 'a' }, { createdAt: i, id: i + 'b' }]).flat()
  assert.deepEqual(staleBackups(snaps).map(s => s.id), ['0a', '0b', '1a', '1b'])
  assert.deepEqual(staleBackups(snaps.slice(0, 20)), [])
})
