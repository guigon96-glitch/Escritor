// Alteração do texto por um agente externo (MCP). Sem imports: o teste roda direto no Node.
export interface Edit { cena: string; trecho?: string; novo: string }
export const KEEP_BACKUPS = 10

/** Editores abertos na tela, por cena: gravam o que falta antes da leitura e recebem o texto novo (senão a próxima tecla desfaria a alteração). */
export const openEditors = new Map<string, { flush: () => Promise<unknown>; set: (html: string) => void }>()

/** Troca um trecho exato e único do HTML da cena; sem trecho, troca a cena inteira. */
export function applyEdit(html: string, e: Edit): string {
  if (e.trecho === undefined) return e.novo
  const at = e.trecho ? html.indexOf(e.trecho) : -1, quote = `"${e.trecho.slice(0, 80)}"`
  if (at < 0) throw new Error(`Trecho não encontrado: ${quote}. Copie o HTML exato de ler_capitulo; o texto pode ter mudado, leia de novo.`)
  if (html.indexOf(e.trecho, at + 1) >= 0) throw new Error(`O trecho aparece mais de uma vez: ${quote}. Mande um trecho maior.`)
  return html.slice(0, at) + e.novo + html.slice(at + e.trecho.length)
}

/** Backups que passam do limite. As cenas salvas na mesma alteração têm o mesmo createdAt e contam como um backup. */
export function staleBackups<T extends { createdAt: number }>(snaps: T[]): T[] {
  const keep = new Set([...new Set(snaps.map(s => s.createdAt))].sort((a, b) => b - a).slice(0, KEEP_BACKUPS))
  return snaps.filter(s => !keep.has(s.createdAt))
}

const BLOCKS = ['P', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'UL', 'OL', 'HR', 'PRE']
const TAGS = [...BLOCKS, 'LI', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'BR', 'MARK', 'CODE']

/** Só deixa passar a formatação que o editor usa: o HTML veio de fora do app. */
export function cleanSceneHtml(html: string): string {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  body.querySelectorAll('script,style').forEach(e => e.remove())
  for (const el of body.querySelectorAll('*')) {
    if (!TAGS.includes(el.tagName)) { el.replaceWith(...el.childNodes); continue }
    for (const a of [...el.attributes]) if (!['style', 'data-color', 'start'].includes(a.name) || /url\s*\(|\\/i.test(a.value)) el.removeAttribute(a.name)
  }
  for (const n of body.childNodes) if (n instanceof Element ? !BLOCKS.includes(n.tagName) : n.textContent?.trim()) throw new Error('Texto fora de parágrafo: cada parágrafo precisa estar em <p>…</p>. Para trocar parágrafos inteiros, inclua as tags <p> também no trecho.')
  return body.innerHTML
}
