import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Plus, Eye, ImagePlus } from 'lucide-react'
import { db, updateNode, type BNode } from '../lib/db'
import { useWS } from '../lib/ctx'
import { CHARACTER_TEMPLATE } from '../lib/templates'
import { childrenOf, descendants, fmt, rootByRole, wordsOf } from '../lib/util'
import { mentionsOf } from '../lib/mentions'
import { FieldInput } from '../components/EntitySheet'
import { LazyText } from '../components/ui'

export const first = (t: string) => t.split(' ')[0]
export const Face = ({ n, size = 32 }: { n?: BNode; size?: number }) => n?.image
  ? <img className="p-face" style={{ width: size, height: size }} src={n.image} alt="" />
  : <span className="p-face" style={{ width: size, height: size, fontSize: size * .42 }}>{n?.title?.[0] || '?'}</span>

/* ---------- Personagens: retratos grandes ---------- */
export function ProtoGallery({ node }: { node: BNode }) {
  const { nodes, select, addNode } = useWS()
  const [q, setQ] = useState('')
  const all = descendants(nodes, node.id).filter(n => n.kind === 'character' && n.title.toLowerCase().includes(q.toLowerCase()))
  const groups = ['Principal', 'Secundário', 'Terciário', 'Menção', ''].map(g => [g, all.filter(n => (n.fields.importance || '') === g)] as const).filter(([, l]) => l.length)
  return <div className="p-view">
    <header className="p-vh"><h2>{node.kind === 'root' ? 'Personagens' : node.title}</h2><span className="grow" />
      <input className="p-find" placeholder="Filtrar por nome" aria-label="Filtrar por nome" value={q} onChange={e => setQ(e.target.value)} />
      <button className="primary" onClick={() => addNode(node.id, 'character')}><Plus size={16} /> Personagem</button></header>
    {groups.map(([g, l]) => <section key={g}><h3 className="p-gt">{g || 'Sem classificação'} <small>{l.length}</small></h3>
      <div className={'p-gal' + (g === 'Principal' ? ' big' : '')}>{l.map(n => <button key={n.id} className="p-pc" onClick={() => select(n.id)}>
        {n.image ? <img src={n.image} alt="" /> : <span className="p-noimg">{n.title[0]}</span>}
        <span className="p-pct"><strong>{n.title}</strong><small>{[n.fields.role, `${mentionsOf(nodes, n).length} cenas`].filter(Boolean).join(' · ')}</small>{n.fields.concept && <em>{n.fields.concept}</em>}</span>
      </button>)}</div></section>)}
  </div>
}

/* ---------- Ficha: leitura primeiro ---------- */
export function ProtoSheet({ node }: { node: BNode }) {
  const { nodes, project, select } = useWS()
  const secs = CHARACTER_TEMPLATE.sections
  const [tab, setTab] = useState(0)
  const [empty, setEmpty] = useState(false)
  const rels = useLiveQuery(() => db.relationships.where('projectId').equals(project.id).filter(r => !r.deleted && (r.from === node.id || r.to === node.id)).toArray(), [project.id, node.id]) || []
  const hidden = ['concept', 'role', 'importance']
  const fields = secs[tab].fields.filter(f => !hidden.includes(f.key))
  const full = fields.filter(f => node.fields[f.key]?.trim()), vazio = fields.filter(f => !node.fields[f.key]?.trim())
  const set = (k: string, v: string) => updateNode(node.id, { fields: { ...node.fields, [k]: v } })
  const ms = mentionsOf(nodes, node)
  const count = (i: number) => secs[i].fields.filter(f => node.fields[f.key]?.trim()).length
  return <div className="p-sheet">
    <aside>
      <div className="p-port">{node.image ? <img src={node.image} alt={'Retrato de ' + node.title} /> : <span className="p-noimg"><ImagePlus size={28} /></span>}</div>
      {node.sheetImage && <img className="p-ang" src={node.sheetImage} alt="Vários ângulos" />}
    </aside>
    <div className="p-sm">
      <h1>{node.title}</h1>
      <p className="p-role">{[node.fields.role, node.fields.importance].filter(Boolean).join(' · ')}</p>
      <LazyText className="p-concept" rows={1} value={node.fields.concept || ''} placeholder="Conceito em uma frase" onCommit={v => set('concept', v)} />
      <div className="p-duo">
        {rels.length > 0 && <section><h4>Relações</h4>{rels.map(r => { const o = nodes.find(x => x.id === (r.from === node.id ? r.to : r.from)); return <button key={r.id} className="p-rel" onClick={() => o && select(o.id)}><Face n={o} size={36} /><span><strong>{o?.title}</strong><small>{r.type}</small></span></button> })}</section>}
        {ms.length > 0 && <section><h4>Aparece em</h4>{ms.slice(0, 3).map(m => <button key={m.scene.id} className="p-rel" onClick={() => select(m.scene.id)}><span><strong>{m.scene.title}</strong><small>{[m.pov && 'ponto de vista', m.count && `${m.count} menções`].filter(Boolean).join(' · ')}</small></span></button>)}</section>}
      </div>
      <nav className="p-tabs">{secs.map((s, i) => <button key={s.title} className={i === tab ? 'on' : ''} onClick={() => { setTab(i); setEmpty(false) }}>{s.title}{count(i) > 0 && <small>{count(i)}</small>}</button>)}</nav>
      <div className="p-fields">{(empty ? fields : full).map(f => <label key={f.key}><span>{f.type === 'scale' ? '' : f.label}</span><FieldInput f={f} value={node.fields[f.key] || ''} onChange={v => set(f.key, v)} /></label>)}</div>
      {vazio.length > 0 && <button className="p-more" onClick={() => setEmpty(e => !e)}>{empty ? 'Esconder campos vazios' : `Preencher mais ${vazio.length} campos`}</button>}
    </div>
  </div>
}

/* ---------- Cenas: capítulos em colunas ---------- */
export function ProtoBoard() {
  const { nodes, byId, project, select, addNode } = useWS()
  const ms = rootByRole(nodes, 'manuscript')!
  return <div className="p-board">{childrenOf(nodes, ms.id).filter(n => n.kind === 'folder').map(c => {
    const scenes = descendants(nodes, c.id).filter(n => n.kind === 'text')
    return <section key={c.id}><header><strong>{c.title}</strong><small>{fmt(scenes.reduce((s, n) => s + wordsOf(n), 0))}</small></header>
      {scenes.map(n => { const l = project.labels.find(x => x.id === n.labelId); const pov = byId.get(n.pov)
        return <button key={n.id} className="p-scene" onClick={() => select(n.id)}>
          <strong>{n.title}</strong>{n.synopsis && <span>{n.synopsis}</span>}
          <footer>{pov ? <><Face n={pov} size={24} /><small>{first(pov.title)}</small></> : <small><Eye size={14} /> sem ponto de vista</small>}<span className="grow" /><small>{n.status}</small>{l && <i title={l.name} style={{ background: l.color }} />}</footer>
        </button> })}
      <button className="p-add" onClick={() => addNode(c.id, 'text')}><Plus size={15} /> Cena</button>
    </section>
  })}</div>
}

/* ---------- Painel: quem está na cena ---------- */
export function Cast({ node, onOpen }: { node: BNode; onOpen: (id: string) => void }) {
  const { byId } = useWS()
  const ids = [...new Set([node.pov, ...node.characterIds])].filter(Boolean)
  const places = node.locationIds.map(i => byId.get(i)).filter(Boolean) as BNode[]
  return <div className="p-cast">{ids.map(i => byId.get(i)).filter(Boolean).map(n => <button key={n!.id} onClick={() => onOpen(n!.id)}><Face n={n} size={52} /><span><strong>{n!.title}</strong>{n!.id === node.pov && <small className="p-pov">Ponto de vista</small>}<small>{n!.fields.concept}</small></span></button>)}
    {places.length > 0 && <h4>Lugar</h4>}{places.map(n => <button key={n.id} onClick={() => onOpen(n.id)}><span><strong>{n.title}</strong><small>{n.fields.summary}</small></span></button>)}</div>
}
