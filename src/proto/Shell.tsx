import { useEffect, useMemo, useState } from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { Command } from 'cmdk'
import { BarChart3, BookDown, ChevronRight, Cloud, Columns2, Dices, Feather, Globe, History, Home, LayoutGrid, PanelRight, Search, Settings, Sparkles, StickyNote, Users, X, FileText, PanelLeft } from 'lucide-react'
import { WSContext, useWS, type Tool } from '../lib/ctx'
import { fmt, roleOf, rootByRole, wordsOf } from '../lib/util'
import type { BNode, RootRole } from '../lib/db'
import { db, today } from '../lib/db'
import { useLiveQuery } from 'dexie-react-hooks'
import Binder from '../components/Binder'
import MainView from '../components/MainView'
import Tools from '../components/Tools'
import AiPanel from '../components/AiPanel'
import { EntityMeta, SceneMeta, Snapshots } from '../components/Inspector'
import { PANE_TOOLS } from '../lib/ctx'
import { Cast, Face, ProtoBoard } from './Views'
import { LAYOUT } from './flag'
import './proto.css'

type Area = 'write' | 'plan' | 'people' | 'world' | 'stats'
const AREAS: [Area, string, typeof Users][] = [['write', 'Escrever', Feather], ['plan', 'Planejar', LayoutGrid], ['people', 'Personagens', Users], ['world', 'Mundo', Globe], ['stats', 'Analisar', BarChart3]]
const PLAN: [Tool | 'board', string][] = [['board', 'Cenas'], ['timeline', 'Linha do tempo'], ['grid', 'Enredo'], ['structure', 'Estrutura'], ['relations', 'Relações']]
const STATS: [Tool, string][] = [['stats', 'Metas'], ['style', 'Estilo']]
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
/** o texto depois de | é só o id, para itens com o mesmo nome */
const find = (v: string, q: string, kw: string[] = []) => norm([v.split('|')[0], ...kw].join(' ')).includes(norm(q.trim())) ? 1 : 0
const phone = () => window.innerWidth <= 760

export default function Shell({ onExit, syncText, onSync }: { onExit: () => void; syncText: string; onSync: () => void }) {
  const ws = useWS()
  const { nodes, byId, selectedId, select, tool, setTool, project, composition } = ws
  const node = selectedId ? byId.get(selectedId) : undefined
  const role = node ? roleOf(nodes, node) : undefined
  const [board, setBoard] = useState(new URLSearchParams(location.search).has('board'))
  const [side, setSide] = useState(LAYOUT === 'a' && window.innerWidth > 900)
  const [panel, setPanel] = useState<null | 'scene' | 'cast' | 'ai' | 'versions'>(LAYOUT === 'a' && window.innerWidth > 1280 ? 'cast' : null)
  const [cmd, setCmd] = useState(false)
  const [second, setSecond] = useState<string[]>([])
  const [active, setActive] = useState('')
  const stat = useLiveQuery(() => db.stats.get(`${project.id}:${today()}`), [project.id])
  const done = stat ? Math.max(0, stat.endWords - stat.startWords) : 0

  const area: Area = board ? 'plan' : tool && PLAN.some(p => p[0] === tool) ? 'plan' : tool === 'stats' || tool === 'style' ? 'stats' : role === 'characters' ? 'people' : role === 'world' ? 'world' : 'write'
  const root = (r: RootRole) => rootByRole(nodes, r)!.id
  const scenes = useMemo(() => nodes.filter(n => n.kind === 'text' && !n.deleted && roleOf(nodes, n) === 'manuscript'), [nodes])
  const pick = (id: string | null) => { setBoard(false); select(id) }
  const go = (a: Area) => {
    setBoard(false)
    if (a === 'write') pick(role === 'manuscript' && node?.kind === 'text' ? selectedId : scenes[0]?.id)
    if (a === 'plan') { setTool(null); setBoard(true) }
    if (a === 'people') pick(root('characters'))
    if (a === 'world') pick(root('world'))
    if (a === 'stats') setTool('stats')
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCmd(c => !c) } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])
  // opção C: a ficha de quem narra a cena abre ao lado do texto
  useEffect(() => {
    if (LAYOUT !== 'c' || second.length || node?.kind !== 'text') return
    const ids = [...new Set([node.pov, ...node.characterIds])].filter(Boolean).slice(0, 2)
    setSecond([...ids, 'board']); setActive(ids[0] || 'board')
  }, [node, second.length])

  const parent = node?.parentId ? byId.get(node.parentId) : undefined
  const w2 = useMemo(() => ({ ...ws, selectedId: active, tool: null as Tool, select: (id: string | null) => { if (id) { setSecond(s => s.includes(id) ? s : [...s, id]); setActive(id) } } }), [ws, active])
  const wsx = { ...ws, select: pick }
  const sub = area === 'plan' ? PLAN : area === 'stats' ? STATS : null

  const main = board ? <ProtoBoard /> : tool && PANE_TOOLS.includes(tool) ? <Tools /> : <MainView />
  const crumb = <button className="p-crumb" onClick={() => LAYOUT === 'b' ? setCmd(true) : setSide(s => !s)} title="Estrutura do livro">
    {phone() && <PanelLeft size={20} />}<span>{board || tool ? project.title : parent && parent.kind !== 'root' ? parent.title : project.title}</span>{node && node.kind !== 'root' && !board && !tool && <><ChevronRight size={14} /><strong>{node.title}</strong></>}</button>

  const isScene = !board && !tool && node && ['text', 'note', 'research'].includes(node.kind)
  const panels = <aside className="p-panel">
    <nav>{([['cast', 'Elenco'], ['scene', 'Cena'], ['versions', 'Versões'], ['ai', 'IA']] as const).map(([k, l]) => <button key={k} className={panel === k ? 'on' : ''} onClick={() => setPanel(k)}>{l}</button>)}<button className="icon" aria-label="Fechar painel" onClick={() => setPanel(null)}><X size={18} /></button></nav>
    {node && panel === 'cast' && (isScene ? <Cast node={node} onOpen={pick} /> : <EntityMeta n={node} />)}
    {node && panel === 'scene' && <div className="p-meta"><SceneMeta n={node} manuscript={role === 'manuscript'} /></div>}
    {node && panel === 'versions' && <Snapshots n={node} />}
    {panel === 'ai' && <AiPanel onClose={() => setPanel(null)} />}
  </aside>

  return <WSContext.Provider value={wsx}><div className={`p p-${LAYOUT}${composition ? ' zen' : ''}`}>
    {LAYOUT === 'a' && <nav className="p-rail" aria-label="Áreas">
      <button onClick={onExit} className="p-home" title="Meus livros"><Home size={20} /><span>Livros</span></button>
      {AREAS.map(([k, l, I]) => <button key={k} className={area === k ? 'on' : ''} aria-current={area === k} onClick={() => go(k)}><I size={22} strokeWidth={1.75} /><span>{l}</span></button>)}
      <b className="grow" />
      <button className="p-low" onClick={() => setTool('compile')}><BookDown size={20} strokeWidth={1.75} /><span>Exportar</span></button>
      <button className="p-low" onClick={() => setTool('settings')}><Settings size={20} strokeWidth={1.75} /><span>Ajustes</span></button>
    </nav>}
    {side && area !== 'plan' && area !== 'stats' && <><aside className="p-side">
      <Binder roles={area === 'people' ? ['characters'] : area === 'world' ? ['world'] : ['manuscript', 'notes', 'research', 'trash']} />
      {area === 'write' && <div className="p-goal"><div><strong>{fmt(done)}</strong> de {fmt(project.sessionGoal)} palavras hoje</div><progress value={done} max={project.sessionGoal} /><small>{fmt(scenes.reduce((s, n) => s + wordsOf(n), 0))} no livro</small></div>}
    </aside><div className="p-scrim" onClick={() => setSide(false)} /></>}
    <div className="p-col">
      <header className="p-top">
        {LAYOUT !== 'a' && <button className="icon" title="Meus livros" onClick={onExit}><Home size={18} /></button>}
        {LAYOUT === 'c' && !phone() && <button className="icon" title="Estrutura" onClick={() => setSide(s => !s)}><PanelLeft size={18} /></button>}
        {sub ? <nav className="p-sub">{sub.map(([k, l]) => <button key={l} className={(k === 'board' ? board : !board && tool === k) ? 'on' : ''} onClick={() => { setBoard(k === 'board'); setTool(k === 'board' ? null : k as Tool) }}>{l}</button>)}</nav> : crumb}
        <span className="grow" />
        <button className="p-search" onClick={() => setCmd(true)}><Search size={16} /><span>Buscar ou ir para</span><kbd>Ctrl K</kbd></button>
        <button className="icon p-sync" title={syncText} onClick={onSync}><Cloud size={18} /></button>
        {LAYOUT === 'c' && <button className="icon on" title="Dividir a tela"><Columns2 size={18} /></button>}
        {LAYOUT !== 'c' && isScene && <button className={'icon' + (panel ? ' on' : '')} title="Painel da cena" onClick={() => setPanel(p => p ? null : 'cast')}><PanelRight size={18} /></button>}
      </header>
      {LAYOUT === 'c'
        ? <Group orientation={window.innerWidth < 800 ? 'vertical' : 'horizontal'} className="p-split"><Panel minSize="30%" defaultSize="54%"><main>{main}</main></Panel><Separator className="p-sep" /><Panel minSize="25%"><section className="p-second">
          <nav className="p-tt">{second.map(id => { const n = byId.get(id); return <button key={id} className={active === id ? 'on' : ''} onClick={() => setActive(id)}>{n ? <Face n={n} size={22} /> : <LayoutGrid size={16} />}<span>{n ? n.title.split(' ')[0] : 'Cenas'}</span></button> })}<button title="Abrir outra coisa ao lado" onClick={() => setCmd(true)}>+</button></nav>
          <WSContext.Provider value={w2}>{active === 'board' ? <ProtoBoard /> : byId.get(active) ? <MainView key={active} /> : null}</WSContext.Provider></section></Panel></Group>
        : <main>{main}</main>}
    </div>
    {panel && !board && !tool && (isScene || LAYOUT === 'b') && <>{panels}<div className="p-scrim r" onClick={() => setPanel(null)} /></>}
    {tool && !PANE_TOOLS.includes(tool) && <Tools />}
    <Command.Dialog open={cmd} onOpenChange={setCmd} filter={find} label="Buscar ou ir para" className={`p-cmd theme-${project.settings.theme}`} overlayClassName="p-cmd-bg">
      <Command.Input placeholder="Cena, personagem, lugar ou comando" />
      <Command.List><Command.Empty>Nada encontrado.</Command.Empty>
        <Command.Group heading="Cenas">{scenes.map(n => <Command.Item key={n.id} value={n.title + '|' + n.id} keywords={[byId.get(n.parentId || '')?.title || '']} onSelect={() => { setCmd(false); pick(n.id) }}><FileText size={18} /><span>{n.title}</span><small>{byId.get(n.parentId || '')?.title}</small></Command.Item>)}</Command.Group>
        <Command.Group heading="Personagens">{nodes.filter((n: BNode) => n.kind === 'character' && !n.deleted).map(n => <Command.Item key={n.id} value={n.title + '|' + n.id} onSelect={() => { setCmd(false); pick(n.id) }}><Face n={n} size={24} /><span>{n.title}</span><small>{n.fields.role}</small></Command.Item>)}</Command.Group>
        <Command.Group heading="Comandos">{([['Cartões de cenas', LayoutGrid, () => go('plan')], ['Assistente de IA', Sparkles, () => setPanel('ai')], ['Versões desta cena', History, () => setPanel('versions')], ['Detalhes desta cena', StickyNote, () => setPanel('scene')], ['Gerar nomes', Dices, () => setTool('names')], ['Exportar livro', BookDown, () => setTool('compile')], ['Ajustes', Settings, () => setTool('settings')]] as [string, typeof Users, () => void][]).map(([l, I, f]) => <Command.Item key={l} onSelect={() => { setCmd(false); f() }}><I size={18} /><span>{l}</span></Command.Item>)}</Command.Group>
      </Command.List>
    </Command.Dialog>
  </div></WSContext.Provider>
}
