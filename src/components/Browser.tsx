import { useEffect, useRef, useState } from 'react'
import { db } from '../lib/db'
import { useWS } from '../lib/ctx'
import { escapeHtml, rootByRole } from '../lib/util'
import { Menu, toast } from './ui'

/** Reconstrói o HTML de uma página da web só com parágrafos, títulos, listas e ênfase (o resto é descartado). */
export function cleanWebHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script,style,noscript,nav,header,footer,aside,form,iframe,svg,button').forEach(e => e.remove())
  const inline = (n: Node): string => Array.from(n.childNodes).map(c => {
    if (c.nodeType === Node.TEXT_NODE) return escapeHtml((c.textContent || '').replace(/\s+/g, ' '))
    if (!(c instanceof Element)) return ''
    const t = c.tagName, inner = inline(c)
    if (t === 'STRONG' || t === 'B') return `<strong>${inner}</strong>`
    if (t === 'EM' || t === 'I') return `<em>${inner}</em>`
    if (t === 'BR') return '<br>'
    return inner
  }).join('')
  const BLOCK: Record<string, string> = { P: 'p', H1: 'h2', H2: 'h2', H3: 'h3', H4: 'h3', BLOCKQUOTE: 'blockquote', PRE: 'p' }
  let out = ''
  const walk = (el: Element) => {
    for (const c of Array.from(el.children)) {
      const tag = BLOCK[c.tagName]
      if (tag) { const t = inline(c).trim(); if (t) out += tag === 'blockquote' ? `<blockquote><p>${t}</p></blockquote>` : `<${tag}>${t}</${tag}>` }
      else if (c.tagName === 'UL' || c.tagName === 'OL') {
        const lis = Array.from(c.children).filter(li => li.tagName === 'LI').map(li => inline(li).trim()).filter(Boolean)
        if (lis.length) out += `<${c.tagName.toLowerCase()}>${lis.map(l => `<li><p>${l}</p></li>`).join('')}</${c.tagName.toLowerCase()}>`
      } else walk(c)
    }
  }
  walk(doc.body)
  // páginas sem <p> (só <div>): cai para o texto puro, um parágrafo por linha
  if (!out) out = (doc.body.textContent || '').split(/\n+/).map(s => s.trim()).filter(Boolean).map(s => `<p>${escapeHtml(s)}</p>`).join('')
  return out
}

type Fav = { title: string; url: string }

// igu=1 lets Google be shown inside a frame (normally it refuses).
const HOME = 'https://www.google.com/search?igu=1&hl=pt-BR&q='
const toUrl = (q: string) => {
  q = q.trim()
  if (/^https?:\/\//i.test(q)) return q
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(q)) return 'https://' + q
  return HOME + encodeURIComponent(q)
}
// No Windows (Electron) usamos <webview>, que abre qualquer site; no navegador/Android é um iframe,
// e alguns sites recusam ser exibidos dentro de outra página.
const desktop = window.tinteiroNative?.platform === 'desktop'

export default function Browser({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState(HOME)
  const [input, setInput] = useState('')
  const [cur, setCur] = useState(HOME)
  const [favs, setFavs] = useState<Fav[]>([])
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const view = useRef<any>(null)
  const { nodes, addNode } = useWS()

  const saveToResearch = async () => {
    const research = rootByRole(nodes, 'research')
    if (!research || !view.current?.executeJavaScript) return
    try {
      const page = await view.current.executeJavaScript(`(() => { const r = document.querySelector('article, main, [role=main]') || document.body; return { title: document.title, url: location.href, html: r.innerHTML.slice(0, 2000000) } })()`)
      const url = String(page?.url || cur)
      const body = cleanWebHtml(String(page?.html || ''))
      const content = `<p><em>Fonte: ${escapeHtml(url)} — salvo em ${new Date().toLocaleDateString('pt-BR')}</em></p>` + body
      await addNode(research.id, 'research', { title: String(page?.title || url).slice(0, 120), content })
      toast('Página salva em Pesquisa')
    } catch (e: any) { toast('Não consegui ler esta página: ' + e.message, 'err') }
  }

  useEffect(() => {
    db.kv.get('consultaUrl').then(kv => { if (kv?.value) { setUrl(kv.value as string); setCur(kv.value as string) } })
    db.kv.get('consultaFavs').then(kv => kv?.value && setFavs(kv.value as Fav[]))
  }, [])
  const saveFavs = (f: Fav[]) => { setFavs(f); db.kv.put({ key: 'consultaFavs', value: f }) }
  const isFav = favs.some(f => f.url === cur)
  const toggleFav = () => {
    if (isFav) return saveFavs(favs.filter(f => f.url !== cur))
    let title = desktop ? view.current?.getTitle?.() : ''
    if (!title) { try { const u = new URL(cur); title = u.searchParams.get('q') || u.hostname } catch { title = cur } }
    saveFavs([...favs, { title, url: cur }])
  }
  const go = (u: string) => {
    if (desktop && view.current?.loadURL) view.current.loadURL(u)
    else setUrl(u)
    setCur(u)
    db.kv.put({ key: 'consultaUrl', value: u })
  }

  useEffect(() => {
    const w = view.current
    if (!desktop || !w) return
    const nav = (e: any) => { setInput(e.url); setCur(e.url); db.kv.put({ key: 'consultaUrl', value: e.url }) }
    w.addEventListener('did-navigate', nav)
    w.addEventListener('did-navigate-in-page', nav)
    return () => { w.removeEventListener('did-navigate', nav); w.removeEventListener('did-navigate-in-page', nav) }
  }, [])

  return <div className="browser">
    <form className="browser-bar" onSubmit={e => { e.preventDefault(); if (input.trim()) go(toUrl(input)) }}>
      {desktop && <>
        <button type="button" title="Voltar" onClick={() => view.current?.canGoBack() && view.current.goBack()}>←</button>
        <button type="button" title="Avançar" onClick={() => view.current?.canGoForward() && view.current.goForward()}>→</button>
      </>}
      <button type="button" title="Início (Google)" onClick={() => { setInput(''); go(HOME) }}>⌂</button>
      <input value={input} onChange={e => setInput(e.target.value)} placeholder="Pesquisar ou digitar endereço" />
      <button type="button" className={isFav ? 'on' : ''} title={isFav ? 'Remover dos favoritos' : 'Adicionar aos favoritos'} onClick={toggleFav}>{isFav ? '★' : '☆'}</button>
      <button type="button" title="Favoritos" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4 }) }}>▾</button>
      {desktop && <button type="button" title="Salvar o texto desta página em Pesquisa" onClick={saveToResearch}>📥</button>}
      <button type="button" title="Abrir no navegador do sistema" onClick={() => window.open(desktop ? view.current?.getURL() || url : url, '_blank')}>↗</button>
      <button type="button" title="Fechar consulta" onClick={onClose}>✕</button>
    </form>
    {menu && <Menu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={favs.length
      ? favs.map(f => ({ label: '★ ' + f.title, onClick: () => { setInput(f.url); go(f.url) } }))
      : [{ label: 'Nenhum favorito ainda — use ☆ para adicionar', onClick: () => {} }]} />}
    {desktop
      ? <webview ref={view} src={url} partition="persist:consulta" allowpopups={"true" as any} className="browser-view" />
      : <iframe key={url} src={url} className="browser-view" title="Consulta" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" />}
  </div>
}

