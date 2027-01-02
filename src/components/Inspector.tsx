import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { diffWords } from 'diff'
import { Camera, X } from 'lucide-react'
import { db, now, uid, updateNode, type BNode, type Snapshot } from '../lib/db'
import { useWS, type AiTab, type PanelTab } from '../lib/ctx'
import { fmtDate, htmlToText, roleOf, wordsOf, fmt } from '../lib/util'
import { mentionsOf } from '../lib/mentions'
import AiPanel from './AiPanel'
import { Avatar } from './icons'
import { LazyInput, LazyText, Modal, MultiPick, TagInput, toast, Confirm } from './ui'

/** Painel da direita: dados do item aberto, IA, versões e notas. */
export default function Inspector({ open, tab, setTab, aiTab, setAiTab, onClose }: { open: boolean; tab: PanelTab; setTab: (t: PanelTab) => void; aiTab: AiTab; setAiTab: (t: AiTab) => void; onClose: () => void }) {
  const { selectedId, byId, nodes } = useWS()
  const sel = selectedId ? byId.get(selectedId) : undefined
  const n = sel && sel.kind !== 'root' ? sel : undefined
  const entity = n?.kind === 'character' || n?.kind === 'world' || n?.kind === 'map'
  const versions = n?.kind === 'text' || n?.kind === 'note' || n?.kind === 'research'
  const [iaOpened, setIaOpened] = useState(tab === 'ia')
  if (tab === 'ia' && !iaOpened) setIaOpened(true) // depois de aberta, fica montada para não perder a conversa
  const tabs: [PanelTab, string][] = [['info', entity ? 'Ficha' : n?.kind === 'folder' ? 'Pasta' : n && !roleOf(nodes, n)?.startsWith('manu') ? 'Documento' : 'Cena'], ['ia', 'IA'], ['versoes', 'Versões'], ['notas', 'Notas']]
  const none = <p className="muted pad">Selecione uma cena, personagem ou entrada.</p>
  return <div className="inspector">
    <div className="insp-tabs">
      <div role="tablist" aria-label="Painel">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      <button className="icon" title="Fechar painel" aria-label="Fechar painel" onClick={onClose}><X size={18} aria-hidden /></button>
    </div>
    {iaOpened && <div className="insp-ia" style={{ display: tab === 'ia' ? undefined : 'none' }}><AiPanel tab={aiTab} setTab={setAiTab} /></div>}
    {open && tab === 'info' && (!n ? none : entity ? <EntityMeta key={n.id} n={n} /> : <SceneMeta key={n.id} n={n} manuscript={roleOf(nodes, n) === 'manuscript'} />)}
    {open && tab === 'versoes' && (versions ? <Snapshots key={n!.id} n={n!} /> : <p className="muted pad">As versões guardam o texto de cenas, notas e pesquisas. Abra uma delas.</p>)}
    {open && tab === 'notas' && (n ? <div className="insp-sec" key={n.id}><label>Anotações<LazyText value={n.notes} rows={14} placeholder="Ideias, pendências, pesquisa…" onCommit={v => updateNode(n.id, { notes: v })} /></label></div> : none)}
  </div>
}

function SceneMeta({ n, manuscript }: { n: BNode; manuscript: boolean }) {
  const { project, nodes } = useWS()
  const pick = (kinds: BNode['kind'][], role: string) => nodes.filter(x => kinds.includes(x.kind) && !x.deleted && roleOf(nodes, x) === role).map(c => ({ id: c.id, title: c.title, image: c.kind === 'map' ? '' : c.image }))
  const characters = pick(['character'], 'characters'), places = pick(['world', 'map'], 'world')
  return <>
    <section className="insp-sec"><h4>Sinopse</h4><LazyText className="plain" value={n.synopsis} rows={2} placeholder="O que acontece aqui, em poucas linhas" onCommit={v => updateNode(n.id, { synopsis: v })} /></section>
    {manuscript && <>
      <section className="insp-sec"><h4>Nesta cena</h4>
        <MultiPick options={characters} value={n.characterIds} placeholder="+ personagem" onChange={v => updateNode(n.id, { characterIds: v })} />
        <MultiPick options={places} value={n.locationIds} placeholder="+ lugar ou objeto" onChange={v => updateNode(n.id, { locationIds: v })} />
        {(project.threads || []).length > 0 && <MultiPick options={(project.threads || []).map(t => ({ id: t.id, title: t.name }))} value={n.threadIds || []} placeholder="+ linha narrativa" onChange={v => updateNode(n.id, { threadIds: v })} />}
      </section>
      <section className="insp-sec"><h4>Situação</h4>
        <label className="kv">Status<select value={n.status} onChange={e => updateNode(n.id, { status: e.target.value })}>
          <option value="">—</option>{project.statuses.map(s => <option key={s}>{s}</option>)}</select></label>
        <label className="kv">Ponto de vista<select value={n.pov} onChange={e => updateNode(n.id, { pov: e.target.value })}>
          <option value="">—</option>{characters.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
        <label className="kv">Quando<LazyInput value={n.storyDate} placeholder="Ex.: Dia 3, manhã" onCommit={v => updateNode(n.id, { storyDate: v })} /></label>
        {n.kind === 'text' && <label className="kv">Meta<LazyInput type="number" value={String(n.wordTarget || '')} placeholder="nº de palavras" onCommit={v => updateNode(n.id, { wordTarget: +v || 0 })} /></label>}
      </section>
    </>}
    <details className="insp-sec" open={!manuscript}><summary>{manuscript ? 'Palavras-chave e rótulo' : 'Palavras-chave'}</summary>
      <TagInput value={n.keywords} placeholder="+ tag e Enter" onChange={v => updateNode(n.id, { keywords: v })} />
      {manuscript && <label className="kv">Rótulo<select value={n.labelId} onChange={e => updateNode(n.id, { labelId: e.target.value })}>
        <option value="">—</option>{project.labels.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
    </details>
    {manuscript && <details className="insp-sec"><summary>Exportação</summary>
      <label className="inline"><input type="checkbox" checked={n.includeInCompile} onChange={e => updateNode(n.id, { includeInCompile: e.target.checked })} /> Incluir na exportação</label>
    </details>}
  </>
}

/** Com quem a ficha se relaciona e em que cenas aparece (usado na ficha e no painel). */
export function EntityLinks({ n }: { n: BNode }) {
  const { nodes, select, project } = useWS()
  const mentions = mentionsOf(nodes, n)
  const rels = useLiveQuery(() => db.relationships.where('projectId').equals(project.id).filter(r => !r.deleted && (r.from === n.id || r.to === n.id)).toArray(), [project.id, n.id])
  return <>
    {!!rels?.length && <><h3>Relações</h3><div className="chips">{rels.map(r => {
      const other = nodes.find(x => x.id === (r.from === n.id ? r.to : r.from))
      return other && <button key={r.id} className="pill" onClick={() => select(other.id)}><Avatar n={other} />{other.title}, {r.type.toLowerCase()}</button>
    })}</div></>}
    <h3>Aparece em</h3>
    {mentions.length === 0 && <p className="muted">Ainda não aparece no texto do livro.</p>}
    <ul className="appear">{mentions.map(m => <li key={m.scene.id}>
      <button className="linkish" onClick={() => select(m.scene.id)}>{m.scene.title}</button>
      <span className="muted">{[m.pov && 'ponto de vista', m.count ? (m.count === 1 ? '1 menção' : `${m.count} menções`) : m.tagged && 'marcado na cena'].filter(Boolean).join(' · ')}</span>
    </li>)}</ul>
  </>
}

function EntityMeta({ n }: { n: BNode }) {
  return <>
    <section className="insp-sec">
      <label>Outros nomes / apelidos (separados por vírgula)<LazyInput value={n.aliases} placeholder="Usados para achar menções no texto" onCommit={v => updateNode(n.id, { aliases: v })} /></label>
      <label>Palavras-chave<TagInput value={n.keywords} placeholder="+ tag e Enter" onChange={v => updateNode(n.id, { keywords: v })} /></label>
    </section>
    <section className="insp-sec"><EntityLinks n={n} /></section>
  </>
}

function Snapshots({ n }: { n: BNode }) {
  const snaps = useLiveQuery(() => db.snapshots.where('nodeId').equals(n.id).reverse().sortBy('createdAt'), [n.id])
  const [view, setView] = useState<Snapshot | null>(null)
  const [restore, setRestore] = useState<Snapshot | null>(null)
  const take = async (title?: string) => {
    const t = now()
    await db.snapshots.add({ id: uid(), projectId: n.projectId, nodeId: n.id, title: title || 'Snapshot', content: n.content, createdAt: t, updatedAt: t })
    toast('Snapshot salvo')
  }
  const list = snaps?.filter(s => !s.deleted) || []
  return <div className="insp-sec">
    <h4>Versões (snapshots)</h4>
    <p className="muted">Guarde uma versão antes de revisar. Você pode comparar e voltar a qualquer uma.</p>
    <div className="row"><button className="ic" onClick={() => { const t = prompt('Nome do snapshot', `Versão de ${new Date().toLocaleDateString('pt-BR')}`); if (t !== null) take(t) }}><Camera size={16} aria-hidden /> Guardar versão</button></div>
    <ul className="mini-list">
      {list.map(s => <li key={s.id}>
        <button className="linkish" onClick={() => setView(s)}>{s.title}</button><br />
        <small className="muted">{fmtDate(s.createdAt)} · {fmt(wordsOf(s))} pal.</small>
      </li>)}
    </ul>
    {view && <Modal wide title={`Comparar: ${view.title}`} onClose={() => setView(null)} footer={<>
      <button className="danger" onClick={async () => { await db.snapshots.update(view.id, { deleted: true, content: '', updatedAt: now() }); setView(null) }}>Excluir snapshot</button>
      <button className="primary" onClick={() => setRestore(view)}>Restaurar esta versão</button>
    </>}>
      <p className="muted"><span className="diff-del">removido desde o snapshot</span> · <span className="diff-add">adicionado depois</span></p>
      <div className="diff">{diffWords(htmlToText(view.content), htmlToText(n.content)).map((p, i) =>
        <span key={i} className={p.added ? 'diff-add' : p.removed ? 'diff-del' : ''}>{p.value}</span>)}</div>
    </Modal>}
    {restore && <Confirm text="O texto atual será substituído por esta versão. Antes disso, um snapshot do texto atual será salvo automaticamente." yes="Restaurar"
      onNo={() => setRestore(null)}
      onYes={async () => { await take('Antes de restaurar'); await updateNode(n.id, { content: restore.content }); setRestore(null); setView(null); toast('Versão restaurada') }} />}
  </div>
}
