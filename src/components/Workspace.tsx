import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { blankNode, db, now, today, touchProject, type BNode } from '../lib/db'
import { BookMarked, ChartColumn, ChevronRight, Clock, CloudCheck, Dices, Feather, Library, LibraryBig, Microscope, Network, NotebookText, PanelLeft, PanelRight, Plus, Rows3, Search, Settings, Share, Sparkles, Spline, Target } from 'lucide-react'
import { PANE_TOOLS, WSContext, type AiTab, type FolderView, type PanelTab, type Tool, type WS } from '../lib/ctx'
import { Menu } from './ui'
import { manuscriptWords, roleOf, rootByRole } from '../lib/util'
import { connectDrive, ensureSession, syncProject } from '../lib/sync'
import Binder from './Binder'
import MainView from './MainView'
import Inspector from './Inspector'
import Tools from './Tools'
import Browser from './Browser'
import Rail, { SYNC, type Section, type SyncState } from './Rail'
import Palette, { type PaletteAction } from './Palette'
import { toast } from './ui'

const TOOL_TITLE: Partial<Record<NonNullable<Tool>, string>> = { home: 'Painel do livro', timeline: 'Linha do tempo', grid: 'Grade de enredo', structure: 'Estrutura narrativa', relations: 'Mapa de relações', stats: 'Metas e estatísticas', style: 'Análise de estilo' }
const TOOL_SECTION: Partial<Record<NonNullable<Tool>, Section>> = { home: 'home', timeline: 'plan', grid: 'plan', structure: 'plan', relations: 'plan', stats: 'analyse', style: 'analyse' }
const MIN_PANE = 200, MAX_PANE = 620

/** Divisória que ajusta a largura de um painel: arrastar ou setas do teclado. */
function Splitter({ label, width, dir, onChange }: { label: string; width: number; dir: 1 | -1; onChange: (w: number) => void }) {
  const from = useRef<{ x: number; w: number } | null>(null)
  const set = (w: number) => onChange(Math.max(MIN_PANE, Math.min(MAX_PANE, w)))
  return <div className="splitter" role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={width} aria-valuemin={MIN_PANE} aria-valuemax={MAX_PANE} tabIndex={0}
    onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, w: width } }}
    onPointerMove={e => { if (from.current) set(from.current.w + (e.clientX - from.current.x) * dir) }}
    onPointerUp={() => { from.current = null }} onPointerCancel={() => { from.current = null }}
    onKeyDown={e => { const d = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0; if (d) { e.preventDefault(); set(width + d * dir) } }} />
}

export default function Workspace({ projectId, onExit }: { projectId: string; onExit: () => void }) {
  const project = useLiveQuery(() => db.projects.get(projectId), [projectId])
  const nodes = useLiveQuery(() => db.nodes.where('projectId').equals(projectId).toArray(), [projectId])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [folderView, setFolderView] = useState<FolderView>('corkboard')
  const [tool, setTool] = useState<Tool>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [toolMenu, setToolMenu] = useState<{ x: number; y: number; group: 'plan' | 'analyse' | 'more' } | null>(null)
  const [composition, setComposition] = useState(false)
  const [consulta, setConsulta] = useState(false)
  const [palette, setPalette] = useState(false)
  const [topSlot, setTopSlot] = useState<HTMLElement | null>(null)
  const [panelTab, setPanelTab] = useState<PanelTab>('info')
  const [aiTab, setAiTab] = useState<AiTab>('chat')
  const [widths, setWidths] = useState({ left: 260, right: 320 })
  const lastWrite = useRef<string | null>(null) // onde voltar ao tocar em Escrever
  const editorRef = useRef<WS['editorRef']['current']>(null)
  const [binderOpen, setBinderOpen] = useState(window.innerWidth > (matchMedia('(pointer: coarse)').matches ? 1000 : 900))
  // a ficha já mostra relações e aparições: nela o painel começa fechado
  const [panelOpen, setPanelOpen] = useState({ write: window.innerWidth > 1200, sheet: false })
  const [sync, setSync] = useState<SyncState>('off')
  const dirty = useRef(false)
  const [vw, setVw] = useState(window.innerWidth)
  useEffect(() => {
    const r = () => setVw(window.innerWidth)
    window.addEventListener('resize', r)
    return () => window.removeEventListener('resize', r)
  }, [])

  const byId = useMemo(() => new Map((nodes || []).map(n => [n.id, n])), [nodes])

  useEffect(() => {
    db.kv.get('sel:' + projectId).then(kv => setSelectedId((kv?.value as string) || null))
    db.kv.get('paneWidths').then(kv => kv?.value && setWidths(kv.value as typeof widths))
    db.kv.get('folderView').then(kv => kv?.value && setFolderView(kv.value as FolderView))
  }, [projectId])

  const select = useCallback((id: string | null) => {
    setSelectedId(id)
    setTool(null)
    db.kv.put({ key: 'sel:' + projectId, value: id })
    if (window.innerWidth <= 900 || (window.innerWidth <= 1000 && matchMedia('(pointer: coarse)').matches)) setBinderOpen(false)
  }, [projectId])

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(p => !p) } }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  // default selection: first scene of manuscript
  useEffect(() => {
    if (!nodes || selectedId) return
    const ms = rootByRole(nodes, 'manuscript')
    if (ms) setSelectedId(ms.id)
  }, [nodes, selectedId])

  /* ---- writing statistics: words written today ---- */
  const recordWords = useCallback(async () => {
    const total = await manuscriptWords(projectId)
    const id = `${projectId}:${today()}`
    const s = await db.stats.get(id)
    if (s) await db.stats.update(id, { endWords: total, updatedAt: now() })
    else {
      // baseline = last known total from a previous day (so words typed before the first save count)
      const prev = (await db.stats.where('projectId').equals(projectId).sortBy('date')).pop()
      await db.stats.put({ id, projectId, date: today(), startWords: prev ? prev.endWords : total, endWords: total, updatedAt: now() })
    }
    dirty.current = true
  }, [projectId])

  useEffect(() => { recordWords() }, [recordWords])

  /* ---- Google Drive sync ---- */
  const doSync = useCallback(async (interactive: boolean) => {
    const enabled = (await db.kv.get('driveEnabled'))?.value
    if (!enabled && !interactive) { setSync('off'); return }
    try {
      if (!(await ensureSession())) {
        if (!interactive) { setSync('login'); return }
        await connectDrive()
      }
      setSync('syncing')
      dirty.current = false
      const r = await syncProject(projectId)
      setSync('idle')
      if (interactive) toast(`Sincronizado${r.pulled ? ` · ${r.pulled} alteração(ões) recebida(s)` : ''}${r.backup ? ' · backup do dia criado' : ''}`)
    } catch (e: any) {
      if (e.message === 'NEEDS_LOGIN') setSync('login')
      else { setSync('error'); if (interactive) toast(e.message, 'err') }
    }
  }, [projectId])

  useEffect(() => {
    db.kv.get('driveEnabled').then(async kv => {
      if (!kv?.value) { setSync('off'); return }
      if (await ensureSession()) doSync(false); else setSync('login')
    })
    const iv = setInterval(() => { if (dirty.current) doSync(false) }, 90_000)
    const vis = () => { if (document.visibilityState === 'hidden' && dirty.current) doSync(false) }
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', vis) }
  }, [doSync])

  useEffect(() => { if (nodes) dirty.current = true }, [nodes])

  const addNode = useCallback(async (parentId: string, kind: BNode['kind'], extra: Partial<BNode> = {}) => {
    const all = await db.nodes.where('projectId').equals(projectId).toArray()
    const siblings = all.filter(n => n.parentId === parentId)
    const order = siblings.length ? Math.max(...siblings.map(s => s.order)) + 1 : 0
    const titles: Record<string, string> = { folder: 'Nova pasta', text: 'Nova cena', character: 'Novo personagem', world: 'Nova entrada', map: 'Novo mapa', note: 'Nova anotação', research: 'Nova pesquisa' }
    const parent = all.find(n => n.id === parentId)
    const role = roleOf(all, parent)
    let title = titles[kind] || 'Sem título'
    if (kind === 'folder' && role === 'manuscript') title = `Capítulo ${all.filter(n => n.kind === 'folder' && roleOf(all, n) === 'manuscript').length + 1}`
    const n = blankNode({ projectId, parentId, kind, title, order, status: kind === 'text' && role === 'manuscript' ? 'Ideia' : '', ...extra })
    await db.nodes.add(n)
    if (parent && !parent.expanded) await db.nodes.update(parent.id, { expanded: true })
    await touchProject(projectId)
    select(n.id)
    return n.id
  }, [projectId, select])

  const trashNode = useCallback(async (id: string) => {
    const all = await db.nodes.where('projectId').equals(projectId).toArray()
    const trash = rootByRole(all, 'trash')
    const n = all.find(x => x.id === id)
    if (!n || !trash || n.kind === 'root') return
    await db.nodes.update(id, { parentId: trash.id, trashedFrom: n.parentId, order: now(), updatedAt: now() })
    await touchProject(projectId)
    if (selectedId === id) select(n.parentId)
    toast('Movido para a Lixeira')
  }, [projectId, selectedId, select])

  if (!project || !nodes) return <div className="loading">Abrindo…</div>

  const sel = selectedId ? byId.get(selectedId) : undefined
  const role = roleOf(nodes, sel)
  const selSection: Section = role === 'characters' ? 'people' : role === 'world' ? 'world' : 'write'
  const section = (tool && TOOL_SECTION[tool]) || selSection
  if (selSection === 'write' && role !== 'trash') lastWrite.current = selectedId
  const kind = selSection === 'write' ? 'write' : 'sheet'
  const showPanel = panelOpen[kind] && tool !== 'home'
  const setPanel = (open: boolean) => setPanelOpen(p => ({ ...p, [kind]: open }))
  const openPanel: WS['openPanel'] = (tab, ai) => { setPanelTab(tab); if (ai) setAiTab(ai); setPanel(true); if (tool === 'home') setTool(null) }
  const openSearch = (q: string) => { setSearchQuery(q); setTool('search') }
  const resize = (side: 'left' | 'right') => (w: number) => setWidths(p => { const n = { ...p, [side]: w }; db.kv.put({ key: 'paneWidths', value: n }); return n })
  const toggleConsulta = () => setConsulta(c => { if (!c) setPanel(false); return !c }) // os dois juntos espremem o texto

  const go = (s: Section, at: DOMRect) => {
    if (s === 'plan' || s === 'analyse') { setToolMenu({ x: at.right > 200 ? at.left : at.right + 6, y: at.top, group: s }); return }
    if (s === 'home') { setTool('home'); return }
    const root = rootByRole(nodes, s === 'people' ? 'characters' : s === 'world' ? 'world' : 'manuscript')
    const back = s === 'write' && lastWrite.current ? byId.get(lastWrite.current) : undefined
    select(back && !back.deleted && roleOf(nodes, back) !== 'trash' ? back.id : root?.id || null)
  }

  const ws: WS = { project, nodes, byId, selectedId, select, folderView, setFolderView: v => { setFolderView(v); db.kv.put({ key: 'folderView', value: v }) }, tool, setTool: (t: Tool) => { if (t === 'search') setSearchQuery(''); setTool(t) }, composition, setComposition, addNode, trashNode, recordWords, searchQuery, editorRef, openSearch, openPanel, topSlot }

  const ic = (I: typeof Clock) => <I size={18} aria-hidden />
  const analysisNote = nodes.find(x => !x.deleted && x.kind === 'note' && /análise/i.test(x.title))
  const root = (r: 'manuscript' | 'characters') => rootByRole(nodes, r)!
  const plan: PaletteAction[] = [
    { label: 'Linha do tempo', group: 'Planejar', icon: ic(Clock), run: () => setTool('timeline') },
    { label: 'Grade de enredo (linhas narrativas)', group: 'Planejar', icon: ic(Rows3), run: () => setTool('grid') },
    { label: 'Estrutura narrativa (batidas)', group: 'Planejar', icon: ic(Spline), run: () => setTool('structure') },
    { label: 'Mapa de relações', group: 'Planejar', icon: ic(Network), run: () => setTool('relations') },
    { label: 'Gerador de nomes', group: 'Planejar', icon: ic(Dices), run: () => setTool('names') }
  ]
  const analyse: PaletteAction[] = [
    { label: 'Metas e estatísticas', group: 'Analisar', icon: ic(Target), run: () => setTool('stats') },
    { label: 'Análise de estilo', group: 'Analisar', icon: ic(Microscope), run: () => setTool('style') },
    { label: 'Notas dos capítulos (IA)', group: 'Analisar', icon: ic(ChartColumn), run: () => openPanel('ia', 'capitulos') },
    ...(analysisNote ? [{ label: 'Análise do manuscrito (anotação)', group: 'Analisar', icon: ic(NotebookText), run: () => select(analysisNote.id) }] : [])
  ]
  const more: PaletteAction[] = [
    { label: 'Painel do livro', group: 'Livro', icon: ic(Feather), run: () => setTool('home') },
    { label: 'Conversar com a IA', group: 'IA', icon: ic(Sparkles), run: () => openPanel('ia', 'chat') },
    { label: 'Consulta (navegador)', group: 'Livro', icon: ic(Library), run: toggleConsulta },
    { label: 'Buscar e substituir no livro inteiro', group: 'Livro', icon: ic(Search), run: () => openSearch('') },
    { label: 'Exportar', group: 'Livro', icon: ic(Share), run: () => setTool('compile') },
    { label: SYNC[sync][2], group: 'Drive', icon: ic(CloudCheck), run: () => doSync(true) },
    { label: 'Ajustes', group: 'Livro', icon: ic(Settings), run: () => setTool('settings') },
    { label: 'Todos os livros', group: 'Livro', icon: ic(LibraryBig), run: onExit }
  ]
  const create: PaletteAction[] = [
    { label: 'Novo capítulo', group: 'Criar', icon: ic(Plus), run: () => { addNode(root('manuscript').id, 'folder') } },
    { label: 'Novo personagem', group: 'Criar', icon: ic(Plus), run: () => { addNode(root('characters').id, 'character') } },
    { label: 'Regras de escrita para a IA', group: 'IA', icon: ic(BookMarked), run: () => openPanel('ia', 'regras') }
  ]
  const menuOf = { plan, analyse, more }
  const path: BNode[] = []
  for (let c = sel; c; c = c.parentId ? byId.get(c.parentId) : undefined) if (c.kind !== 'root' || c === sel || selSection !== 'write') path.unshift(c)
  const style = { ...Object.fromEntries(Object.entries(project.settings.colors || {}).map(([k, v]) => ['--' + k, v])), '--left-w': widths.left + 'px', '--right-w': widths.right + 'px' } as CSSProperties

  return <WSContext.Provider value={ws}>
    <div className={`app theme-${project.settings.theme}${composition ? ' composing' : ''}`} style={style}>
      {!composition && <Rail section={section} go={go} consulta={consulta} onConsulta={toggleConsulta} sync={sync} lastSync={project.lastSync} onSync={() => { if (sync !== 'syncing') doSync(true) }} onSettings={() => setTool('settings')}
        onMore={at => setToolMenu({ x: at.left, y: at.top, group: 'more' })} />}
      <div className="frame">
        {!composition && <header className="topbar">
          {tool === 'home' ? <button className="ic" onClick={onExit}><LibraryBig size={16} aria-hidden />Todos os livros</button>
            : <button className="icon" title="Estrutura do livro" aria-label="Estrutura do livro" aria-expanded={binderOpen} onClick={() => setBinderOpen(o => !o)}><PanelLeft size={20} aria-hidden /></button>}
          <nav className="crumbs" aria-label="Onde estou">{tool && TOOL_TITLE[tool] ? <b>{tool === 'home' ? project.title : TOOL_TITLE[tool]}</b> : path.map((p, i) => i === path.length - 1 ? <b key={p.id}>{p.title}</b>
            : <span key={p.id}><button className="linkish" onClick={() => select(p.id)}>{p.title}</button><ChevronRight size={14} aria-hidden /></span>)}</nav>
          <div className="top-slot" ref={setTopSlot} />
          <button className="goto" onClick={() => setPalette(true)} aria-label="Ir para ou fazer"><Search size={16} aria-hidden /><span>Ir para ou fazer…</span><kbd>Ctrl K</kbd></button>
          <button className="ic wide-only" onClick={() => setTool('compile')}><Share size={16} aria-hidden />Exportar</button>
          {tool !== 'home' && <button className="icon" title="Painel: dados, IA, versões e notas" aria-label="Painel da direita" aria-expanded={showPanel} onClick={() => setPanel(!showPanel)}><PanelRight size={20} aria-hidden /></button>}
        </header>}
        <div className="body">
          {!composition && binderOpen && tool !== 'home' && <><aside className="binder-pane"><Binder section={section === 'people' || section === 'world' ? section : 'write'} /></aside><Splitter label="Largura da estrutura" width={widths.left} dir={1} onChange={resize('left')} /></>}
          {!composition && binderOpen && tool !== 'home' && (vw <= 900 || (vw <= 1000 && matchMedia('(pointer: coarse)').matches)) && <div className="scrim" onClick={() => setBinderOpen(false)} />}
          {!composition && showPanel && vw <= 1200 && <div className="scrim insp-scrim" onClick={() => setPanel(false)} />}
          <main className="main-pane">
            {tool && PANE_TOOLS.includes(tool) ? <Tools /> : <MainView />}
          </main>
          {!composition && consulta && <aside className="browser-pane"><Browser onClose={() => setConsulta(false)} /></aside>}
          {!composition && showPanel && <Splitter label="Largura do painel da direita" width={widths.right} dir={-1} onChange={resize('right')} />}
          {/* sempre montado: fechar o painel não interrompe a IA nem apaga a conversa */}
          <aside className={'inspector-pane' + (panelTab === 'ia' ? ' ia' : '')} hidden={composition || !showPanel}><Inspector open={!composition && showPanel} tab={panelTab} setTab={setPanelTab} aiTab={aiTab} setAiTab={setAiTab} onClose={() => setPanel(false)} /></aside>
        </div>
      </div>
      {tool && !PANE_TOOLS.includes(tool) && <Tools />}
      {palette && <Palette onClose={() => setPalette(false)} actions={[...create, ...plan, ...analyse, ...more]} />}
      {toolMenu && <Menu x={toolMenu.x} y={toolMenu.y} onClose={() => setToolMenu(null)} items={menuOf[toolMenu.group].map(a => ({ label: a.label, icon: a.icon, onClick: a.run }))} />}
    </div>
  </WSContext.Provider>
}
