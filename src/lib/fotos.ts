import { updateNode, type BNode } from './db'
import { mentionsOf } from './mentions'
import { templateFor } from './templates'
import { imageToDataUrl, roleOf } from './util'

// Só lugares e objetos: a foto dos personagens é o autor quem põe.
const TIPOS = ['location', 'item']
const fichas = (nodes: BNode[]) => nodes.filter(n => n.kind === 'world' && TIPOS.includes(n.template) && !n.deleted && roleOf(nodes, n) === 'world')

export const listarFichas = (nodes: BNode[]) => fichas(nodes).map(n => {
  const t = templateFor(n.template)!
  const campos = t.sections.flatMap(s => s.fields).filter(f => n.fields[f.key]?.trim()).map(f => [f.label, n.fields[f.key]])
  return {
    id: n.id, nome: n.title, tipo: n.template === 'item' ? 'objeto' : 'lugar', temFoto: !!n.image, temAngulos: !!n.sheetImage,
    ficha: Object.fromEntries([...campos, ...n.customFields.filter(c => c.value.trim()).map(c => [c.name, c.value])]),
    anotacoes: n.notes, cenas: mentionsOf(nodes, n).map(m => m.scene.title)
  }
})

/** imagem: data URL lida do arquivo pelo servidor MCP (electron/mcp.cjs). */
export async function gravarFoto(nodes: BNode[], a: Record<string, unknown>) {
  const n = fichas(nodes).find(x => x.id === a.ficha)
  if (!n) throw new Error('Lugar ou objeto não encontrado no livro aberto. Use o id de listar_lugares_e_objetos. Fotos de personagens são postas pelo autor.')
  const angulos = a.tipo === 'angulos', nome = angulos ? 'imagem de vários ângulos' : 'foto'
  if ((angulos ? n.sheetImage : n.image) && a.substituir !== true) throw new Error(`"${n.title}" já tem ${nome}. Só troque se o autor pedir; nesse caso, repita com "substituir": true.`)
  const [head, data] = String(a.imagem || '').split(',')
  let cheia: string, corte = ''
  try {
    const file = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'foto', { type: head.slice(5).split(';')[0] })
    cheia = await imageToDataUrl(file, angulos ? 2400 : 1400)
    if (!angulos) corte = await recorteCentral(cheia)
  } catch { throw new Error('Não consegui abrir essa imagem. Gere de novo em PNG, JPEG ou WebP.') }
  await updateNode(n.id, angulos ? { sheetImage: cheia } : { image: corte, imageFull: cheia, imageCrop: { x: .5, y: .5, zoom: 1 } })
  return `${angulos ? 'Imagem de vários ângulos' : 'Foto'} de "${n.title}" gravada.`
}

/** Quadrado do meio; o autor reenquadra na ficha. */
async function recorteCentral(src: string) {
  const img = new Image()
  img.src = src
  await img.decode()
  const s = Math.min(img.width, img.height), cv = document.createElement('canvas')
  cv.width = cv.height = Math.min(700, s)
  cv.getContext('2d')!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, cv.width, cv.height)
  return cv.toDataURL('image/jpeg', .9)
}
