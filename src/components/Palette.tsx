import { Command } from 'cmdk'
import { Search } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useWS } from '../lib/ctx'
import { rootOf } from '../lib/util'
import { NodeIcon } from './icons'

export interface PaletteAction { label: string; group: string; icon: ReactNode; run: () => void }

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** Começo do nome vale mais que começo de palavra, que vale mais que o meio. Todas as palavras digitadas precisam aparecer. */
const score = (value: string, search: string, keywords?: string[]) => {
  const name = norm(keywords?.[0] || value), all = norm((keywords || []).join(' ')), q = norm(search).trim()
  if (!q.split(/\s+/).every(w => all.includes(w))) return 0
  return name.startsWith(q) ? 1 : name.includes(' ' + q) ? .8 : name.includes(q) ? .6 : .3
}

/** Ir para qualquer cena ou ficha, ou abrir uma ferramenta (Ctrl+K). */
export default function Palette({ actions, onClose }: { actions: PaletteAction[]; onClose: () => void }) {
  const { nodes, byId, select, openSearch } = useWS()
  const [q, setQ] = useState('')
  const items = nodes.filter(n => !n.deleted && n.kind !== 'root' && rootOf(nodes, n)?.role !== 'trash')
  const go = (f: () => void) => () => { onClose(); f() }
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return <div className="modal-back palette-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <Command className="palette" label="Ir para ou fazer" filter={score} loop>
      <div className="palette-q"><Search size={20} aria-hidden /><Command.Input autoFocus value={q} onValueChange={setQ} placeholder="Ir para ou fazer…" /></div>
      <Command.List>
        <Command.Empty>Nada com esse nome.</Command.Empty>
        {q.trim() && <Command.Group heading="Ir para">
          {items.map(n => <Command.Item key={n.id} value={n.id} keywords={[n.title, n.aliases, n.fields.fullName || '']} onSelect={go(() => select(n.id))}>
            <NodeIcon n={n} size={18} />{n.title}<i>{byId.get(n.parentId!)?.title}</i>
          </Command.Item>)}
        </Command.Group>}
        <Command.Group heading="Fazer">
          {actions.map(a => <Command.Item key={a.label} value={'fazer:' + a.label} keywords={[a.label, a.group]} onSelect={go(a.run)}>{a.icon}{a.label}<i>{a.group}</i></Command.Item>)}
        </Command.Group>
        {q.trim() && <Command.Group forceMount>
          <Command.Item forceMount value="buscar-no-texto" onSelect={go(() => openSearch(q.trim()))}><Search size={18} aria-hidden />Buscar “{q.trim()}” no texto do livro<i>Buscar</i></Command.Item>
        </Command.Group>}
      </Command.List>
    </Command>
  </div>
}
