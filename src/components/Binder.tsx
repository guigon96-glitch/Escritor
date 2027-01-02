import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Ellipsis, Plus } from 'lucide-react'
import { db, now, uid, type BNode, type RootRole } from '../lib/db'
import { useWS } from '../lib/ctx'
import { childrenOf, descendants, roleOf, wordsOf, fmt } from '../lib/util'
import { WORLD_TEMPLATES, templateFor } from '../lib/templates'
import { Avatar, NodeIcon } from './icons'
import { Confirm, Menu, Modal } from './ui'

const ROOT_ICON: Record<RootRole, string> = { manuscript: '📖', characters: '👥', world: '🌍', timeline: '🕰', research: '🔬', notes: '🗒', trash: '🗑' }

export function nodeIcon(n: BNode, role?: RootRole): string {
  if (n.kind === 'root') return ROOT_ICON[n.role!]
  if (n.kind === 'folder') return role === 'manuscript' ? '📑' : '📁'
  if (n.kind === 'character') return '👤'
  if (n.kind === 'world') return templateFor(n.template)?.icon || '📘'
  if (n.kind === 'map') return '🗺'
  if (n.kind === 'research') return '📎'
  if (n.kind === 'note') return '🗒'
  return '📄'
}

type DropPos = 'before' | 'after' | 'inside'

const SECTION_ROOTS: Record<'write' | 'people' | 'world', RootRole[]> = { write: ['manuscript', 'research', 'notes', 'trash'], people: ['characters', 'trash'], world: ['world', 'trash'] }

export default function Binder({ section }: { section: 'write' | 'people' | 'world' }) {
  const { nodes, byId, selectedId, select, addNode, trashNode, project } = useWS()
  const [menu, setMenu] = useState<{ x: number; y: number; node: BNode } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [drag, setDrag] = useState<string | null>(null)
  const [drop, setDrop] = useState<{ id: string; pos: DropPos } | null>(null)
  const [worldMenu, setWorldMenu] = useState<{ x: number; y: number; parent: string } | null>(null)
  const [confirm, setConfirm] = useState<{ text: string; yes: () => void } | null>(null)
  const [filter, setFilter] = useState('')
  const [moving, setMoving] = useState<BNode | null>(null)

  const roots = nodes.filter(n => n.kind === 'root' && n.role !== 'timeline').sort((a, b) => a.order - b.order)
  const shown = roots.filter(r => SECTION_ROOTS[section].includes(r.role!))
  const words = useMemo(() => {
    const m = new Map<string, number>()
    const sum = (n: BNode): number => { const t = (n.kind === 'text' ? wordsOf(n) : 0) + childrenOf(nodes, n.id).reduce((s, c) => s + sum(c), 0); m.set(n.id, t); return t }
    const ms = nodes.find(n => n.kind === 'root' && n.role === 'manuscript')
    if (ms) sum(ms)
    return m
  }, [nodes])
  const manuscript = roots.find(r => r.role === 'manuscript')
  const labelColor = (id: string) => project.labels.find(l => l.id === id)?.color

  const sel = selectedId ? byId.get(selectedId) : undefined

  /** Pick a sensible parent for "add" inside a root, based on the current selection. */
  const smartParent = (root: BNode, kind: BNode['kind']): string => {
    if (sel && roleOf(nodes, sel) === root.role) {
      if (sel.kind === 'folder' || sel.kind === 'root') return sel.id
      if (kind !== 'folder' && sel.parentId) return sel.parentId
    }
    if (root.role === 'manuscript' && kind === 'text') {
      const folders = childrenOf(nodes, root.id).filter(n => n.kind === 'folder')
      if (folders.length) return folders[folders.length - 1].id
    }
    return root.id
  }

  const move = async (id: string, targetId: string, pos: DropPos) => {
    if (id === targetId) return
    const target = byId.get(targetId)
    const n = byId.get(id)
    if (!target || !n || n.kind === 'root') return
    if (descendants(nodes, id).some(d => d.id === targetId)) return
    let parentId: string
    let order: number
    if (pos === 'inside' || target.kind === 'root') {
      parentId = target.id
      const kids = childrenOf(nodes, target.id)
      order = kids.length ? kids[kids.length - 1].order + 1 : 0
    } else {
      parentId = target.parentId!
      const sibs = childrenOf(nodes, parentId).filter(s => s.id !== id)
      const idx = sibs.findIndex(s => s.id === targetId)
      const before = pos === 'before' ? sibs[idx - 1] : sibs[idx]
      const after = pos === 'before' ? sibs[idx] : sibs[idx + 1]
      order = before && after ? (before.order + after.order) / 2 : before ? before.order + 1 : after ? after.order - 1 : 0
    }
    await db.nodes.update(id, { parentId, order, updatedAt: now() })
    if (target.kind !== 'root' && pos === 'inside' && !target.expanded) await db.nodes.update(target.id, { expanded: true })
  }

  const shift = async (n: BNode, dir: -1 | 1) => {
    const sibs = childrenOf(nodes, n.parentId!)
    const i = sibs.findIndex(s => s.id === n.id)
    const other = sibs[i + dir]
    if (!other) return
    await db.nodes.update(n.id, { order: other.order, updatedAt: now() })
    await db.nodes.update(other.id, { order: n.order, updatedAt: now() })
  }

  const outdent = async (n: BNode) => {
    const parent = byId.get(n.parentId!)
    if (!parent || parent.kind === 'root') return
    await move(n.id, parent.id, 'after')
  }

  const indent = async (n: BNode) => {
    const sibs = childrenOf(nodes, n.parentId!)
    const i = sibs.findIndex(s => s.id === n.id)
    const prev = sibs[i - 1]
    if (!prev || !['folder', 'text', 'note', 'research'].includes(prev.kind)) return
    await move(n.id, prev.id, 'inside')
  }

  const duplicate = async (n: BNode) => {
    const map = new Map<string, string>()
    const copy = async (src: BNode, parentId: string, order: number, suffix: string) => {
      const id = uid(); map.set(src.id, id)
      await db.nodes.add({ ...src, id, parentId, order, title: src.title + suffix, createdAt: now(), updatedAt: now() })
      for (const c of childrenOf(nodes, src.id)) await copy(c, id, c.order, '')
    }
    await copy(n, n.parentId!, n.order + 0.5, ' (cópia)')
  }

  const restore = async (n: BNode) => {
    const target = n.trashedFrom && byId.get(n.trashedFrom) && roleOf(nodes, byId.get(n.trashedFrom)) !== 'trash' ? n.trashedFrom : roots.find(r => r.role === (n.kind === 'character' ? 'characters' : n.kind === 'world' || n.kind === 'map' ? 'world' : 'manuscript'))!.id
    await db.nodes.update(n.id, { parentId: target, trashedFrom: null, updatedAt: now() })
  }

  const destroy = async (ids: string[]) => {
    // tombstones so the deletion syncs to other devices
    await db.nodes.bulkUpdate(ids.map(id => ({ key: id, changes: { deleted: true, content: '', image: '', sheetImage: '', imageFull: '', updatedAt: now() } })))
  }

  const menuItems = (n: BNode) => {
    const role = roleOf(nodes, n)
    if (n.kind === 'root') {
      if (n.role === 'trash') return [{ label: 'Esvaziar lixeira', danger: true, onClick: () => setConfirm({ text: 'Excluir definitivamente tudo que está na Lixeira?', yes: () => destroy(descendants(nodes, n.id).map(d => d.id)) }) }]
      return [{ label: 'Nova pasta', onClick: () => addNode(n.id, 'folder') }]
    }
    if (role === 'trash') return [
      { label: 'Restaurar', onClick: () => restore(n) },
      { label: 'Excluir definitivamente', danger: true, onClick: () => setConfirm({ text: `Excluir “${n.title}” para sempre?`, yes: () => destroy([n.id, ...descendants(nodes, n.id).map(d => d.id)]) }) }
    ]
    const items: ({ label: string; onClick: () => void; danger?: boolean } | '-')[] = [
      { label: 'Renomear', onClick: () => setRenaming(n.id) }
    ]
    if (n.kind === 'folder') {
      items.push({ label: role === 'manuscript' ? 'Nova cena dentro' : 'Novo item dentro', onClick: () => addNode(n.id, role === 'manuscript' ? 'text' : role === 'characters' ? 'character' : role === 'world' ? 'world' : 'note', role === 'world' ? { template: 'lore' } : {}) })
      items.push({ label: 'Nova subpasta', onClick: () => addNode(n.id, 'folder') })
    }
    if (n.kind === 'text') items.push({ label: 'Nova cena depois desta', onClick: async () => { const id = await addNode(n.parentId!, 'text'); await move(id, n.id, 'after') } })
    items.push('-',
      { label: 'Mover para… (escolher pasta)', onClick: () => setMoving(n) },
      { label: 'Mover para cima', onClick: () => shift(n, -1) },
      { label: 'Mover para baixo', onClick: () => shift(n, 1) },
      { label: 'Avançar nível (para dentro do anterior)', onClick: () => indent(n) },
      { label: 'Recuar nível', onClick: () => outdent(n) },
      '-',
      { label: 'Duplicar', onClick: () => duplicate(n) },
      { label: 'Mover para a Lixeira', danger: true, onClick: () => trashNode(n.id) })
    return items
  }

  const onDragOver = (e: React.DragEvent, n: BNode) => {
    if (!drag || drag === n.id) return
    e.preventDefault()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    const canInside = n.kind === 'root' || n.kind === 'folder' || n.kind === 'text' || n.kind === 'note'
    const pos: DropPos = n.kind === 'root' ? 'inside' : y < 0.3 ? 'before' : y > 0.7 || !canInside ? 'after' : 'inside'
    if (drop?.id !== n.id || drop.pos !== pos) setDrop({ id: n.id, pos })
  }

  const pathOf = (t: BNode): string => { const p = t.parentId ? byId.get(t.parentId) : undefined; return p ? pathOf(p) + ' › ' + t.title : t.title }
  const rootOrder = (t: BNode) => { let c: BNode | undefined = t; while (c?.parentId) c = byId.get(c.parentId); return c?.order ?? 0 }

  const q = filter.trim().toLowerCase()
  const matches = (n: BNode): boolean => !q || n.title.toLowerCase().includes(q) || childrenOf(nodes, n.id).some(matches)

  const renderNode = (n: BNode, depth: number, role: RootRole) => {
    if (!matches(n)) return null
    const kids = childrenOf(nodes, n.id)
    const open = n.kind === 'root' || n.expanded || !!q
    const lc = labelColor(n.labelId)
    return <li key={n.id}>
      <div
        className={'bn' + (n.id === selectedId ? ' sel' : '') + (n.kind === 'root' ? ' root' : n.kind === 'folder' ? ' folder' : '') + (drop?.id === n.id ? ' drop-' + drop.pos : '')}
        style={{ paddingLeft: 6 + depth * 14 }}
        draggable={n.kind !== 'root' && renaming !== n.id}
        onDragStart={e => { setDrag(n.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.id) }}
        onDragEnd={() => { setDrag(null); setDrop(null) }}
        onDragOver={e => onDragOver(e, n)}
        onDragLeave={() => setDrop(d => d?.id === n.id ? null : d)}
        onDrop={e => { e.preventDefault(); if (drag && drop) move(drag, drop.id, drop.pos); setDrag(null); setDrop(null) }}
        onClick={() => select(n.id)}
        onDoubleClick={() => n.kind !== 'root' && setRenaming(n.id)}
        onContextMenu={e => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, node: n }) }}
      >
        {n.kind !== 'root' && kids.length > 0
          ? <button className="tw" aria-label={n.expanded ? 'Recolher' : 'Expandir'} onClick={e => { e.stopPropagation(); db.nodes.update(n.id, { expanded: !n.expanded }) }}>{n.expanded ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}</button>
          : <span className="tw" />}
        {n.kind === 'character' || (n.kind === 'world' && n.image) ? <Avatar n={n} /> : role === 'manuscript' && n.kind === 'text' ? <span className="dot" style={{ background: lc || 'var(--line)' }} /> : role === 'manuscript' && n.kind === 'folder' ? null : <span className="bn-ic"><NodeIcon n={n} /></span>}
        {renaming === n.id
          ? <input className="bn-rename" autoFocus defaultValue={n.title} onClick={e => e.stopPropagation()}
            onBlur={e => { db.nodes.update(n.id, { title: e.target.value.trim() || n.title, updatedAt: now() }); setRenaming(null) }}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null) }} />
          : <span className="bn-title">{n.title}</span>}
        {lc && !(role === 'manuscript' && n.kind === 'text') && <span className="dot" style={{ background: lc }} />}
        {role === 'manuscript' && n.kind !== 'root' && <span className="bn-wc">{fmt(words.get(n.id) || 0)}</span>}
        {n.kind === 'character' && role === 'characters' && n.fields.role && <span className="bn-wc">{n.fields.role}</span>}
        {n.kind === 'root' && n.role !== 'trash' && <button className="bn-add" title="Adicionar" aria-label="Adicionar" onClick={e => {
          e.stopPropagation()
          if (n.role === 'manuscript') addNode(smartParent(n, 'text'), 'text')
          else if (n.role === 'characters') addNode(smartParent(n, 'character'), 'character')
          else if (n.role === 'world') setWorldMenu({ x: e.clientX, y: e.clientY, parent: smartParent(n, 'world') })
          else addNode(smartParent(n, 'note'), n.role === 'research' ? 'research' : 'note')
        }}><Plus size={16} aria-hidden /></button>}
        {n.kind !== 'root' && <button className="bn-more" aria-label="Mais opções" onClick={e => { e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, node: n }) }}><Ellipsis size={16} aria-hidden /></button>}
      </div>
      {open && kids.length > 0 && <ul>{kids.map(k => renderNode(k, depth + 1, role))}</ul>}
    </li>
  }

  return <div className="binder">
    <div className="binder-head">
      <h2>{section === 'write' ? project.title : section === 'people' ? 'Personagens' : 'Mundo'}</h2>
      {section === 'write' && <small className="muted">{fmt((manuscript && words.get(manuscript.id)) || 0)}{project.wordGoal > 0 ? ` de ${fmt(project.wordGoal)}` : ''} palavras</small>}
    </div>
    <div className="binder-tools">
      <input className="binder-filter" aria-label="Filtrar a lista" placeholder="Filtrar…" value={filter} onChange={e => setFilter(e.target.value)} />
    </div>
    <ul className="tree">{shown.map(r => renderNode(r, 0, r.role!))}</ul>
    {section !== 'world' && <div className="binder-quick">
      {section === 'write' ? <>
        <button className="ic" onClick={() => addNode(manuscript!.id, 'folder')}><Plus size={16} aria-hidden />Capítulo</button>
        <button className="ic" onClick={() => addNode(smartParent(manuscript!, 'text'), 'text')}><Plus size={16} aria-hidden />Cena</button>
      </> : <button className="ic" onClick={() => { const r = roots.find(x => x.role === 'characters')!; addNode(smartParent(r, 'character'), 'character') }}><Plus size={16} aria-hidden />Personagem</button>}
    </div>}

    {menu && <Menu x={menu.x} y={menu.y} items={menuItems(menu.node)} onClose={() => setMenu(null)} />}
    {worldMenu && <Menu x={worldMenu.x} y={worldMenu.y} onClose={() => setWorldMenu(null)} items={[
      ...WORLD_TEMPLATES.map(t => ({ label: `${t.icon} ${t.name}`, onClick: () => { addNode(worldMenu.parent, 'world', { template: t.key, title: t.name }) } })),
      '-' as const,
      { label: '🗺 Mapa (imagem com marcadores)', onClick: () => { addNode(worldMenu.parent, 'map', { title: 'Novo mapa' }) } },
      { label: '📁 Pasta', onClick: () => { addNode(worldMenu.parent, 'folder') } }
    ]} />}
    {moving && <Modal title={`Mover “${moving.title}” para…`} onClose={() => setMoving(null)}>
      <ul className="move-list">
        {nodes.filter(t => !t.deleted && (t.kind === 'root' || t.kind === 'folder') && t.id !== moving.id && t.role !== 'trash' && roleOf(nodes, t) !== 'trash' && !descendants(nodes, moving.id).some(d => d.id === t.id))
          .sort((a, b) => {
            const ra = rootOrder(a), rb = rootOrder(b)
            return ra !== rb ? ra - rb : pathOf(a).localeCompare(pathOf(b), 'pt-BR', { numeric: true })
          })
          .map(t => <li key={t.id}><button className={t.id === moving.parentId ? 'on' : ''} onClick={() => { move(moving.id, t.id, 'inside'); setMoving(null) }}>
            {nodeIcon(t, roleOf(nodes, t))} {pathOf(t)}
          </button></li>)}
      </ul>
    </Modal>}
    {confirm && <Confirm danger text={confirm.text} yes="Excluir" onNo={() => setConfirm(null)} onYes={() => { confirm.yes(); setConfirm(null) }} />}
  </div>
}
