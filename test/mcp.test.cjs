// node --test test/mcp.test.cjs — feche o Tinteiro antes (o canal é o mesmo do app)
const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { serveApp } = require('../electron/mcp.cjs')

test('ponte MCP: app fechado, ida e volta com acentos, erro do app', async t => {
  const p = spawn(process.execPath, [path.join(__dirname, '../electron/mcp.cjs')], { stdio: ['pipe', 'pipe', 'inherit'] })
  t.after(() => { p.kill(); setImmediate(() => process.exit()) })
  const lines = require('node:readline').createInterface({ input: p.stdout })[Symbol.asyncIterator]()
  let id = 0
  const rpc = async (method, params) => { p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n'); const r = JSON.parse((await lines.next()).value); assert.equal(r.id, id); return r }

  assert.equal((await rpc('initialize', {})).result.serverInfo.name, 'tinteiro')
  p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n') // sem resposta
  assert.equal((await rpc('tools/list')).result.tools.length, 7)
  assert.equal((await rpc('nada')).error.code, -32601)
  const off = (await rpc('tools/call', { name: 'listar_capitulos' })).result
  assert.ok(off.isError && /não está aberto/.test(off.content[0].text))

  serveApp(async (name, a) => { if (name === 'gravar_foto') return name + a.imagem; if (!a.capitulo) throw new Error('falta capítulo'); return name + a.capitulo })
  const big = 'ação “é” 🖋\n'.repeat(50000)
  assert.equal((await rpc('tools/call', { name: 'pedir_analise', arguments: { capitulo: big } })).result.content[0].text, 'pedir_analise' + big)
  assert.deepEqual((await rpc('tools/call', { name: 'pedir_analise' })).result, { content: [{ type: 'text', text: 'falta capítulo' }], isError: true })

  // gravar_foto: lê a imagem do disco e recusa qualquer outro arquivo
  const fs = require('node:fs'), dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tinteiro-'))
  t.after(() => fs.rmSync(dir, { recursive: true }))
  const foto = async arquivo => (await rpc('tools/call', { name: 'gravar_foto', arguments: { ficha: 'x', arquivo } })).result
  const png = path.join(dir, 'torre é.png'), txt = path.join(dir, 'senha.png')
  fs.writeFileSync(png, Buffer.from('89504e470d0a1a0a00000000', 'hex')); fs.writeFileSync(txt, 'não é imagem')
  assert.equal((await foto(png)).content[0].text, 'gravar_fotodata:image/png;base64,iVBORw0KGgoAAAAA')
  for (const ruim of [txt, 'torre.png', path.join(dir, 'nada.png'), dir, undefined]) assert.ok((await foto(ruim)).isError)
})
