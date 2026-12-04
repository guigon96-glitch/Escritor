import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { useWS } from '../lib/ctx'
import { LLMError } from '../lib/llm'
import { chunks } from '../lib/prose'
import { applyClaudePatch, applyPending, fieldOf, isClaudePatch, pendingKey, setPending, syncEntities, type Pending } from '../lib/entities'
import { readEditor } from './AiWriter'
import { toast } from './ui'

/** Aba "Fichas" do painel de IA: cria/atualiza fichas a partir da cena aberta e mostra os pendentes de revisão. */
export default function AiSync() {
  const ws = useWS()
  const { project, byId } = ws
  const pending = (useLiveQuery(() => db.kv.get(pendingKey(project.id)), [project.id])?.value as Pending[]) || []
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [last, setLast] = useState<{ log: string[]; conflicts: string[] } | null>(null)
  const [ask, setAsk] = useState('')
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const run = async () => {
    const cur = readEditor(ws)
    if (!cur.node || cur.node.kind !== 'text' || !cur.full.trim()) { setError('Abra uma cena com texto no editor e clique de novo.'); return }
    setError(''); setLast(null); abort.current = new AbortController()
    const parts = chunks(cur.full, 6000), all = { log: [] as string[], conflicts: [] as string[] }
    try {
      for (let i = 0; i < parts.length; i++) {
        setBusy(`Lendo "${cur.node.title}", parte ${i + 1} de ${parts.length}…`)
        const r = await syncEntities(project.id, parts[i], `a cena "${cur.node.title}"`, [cur.node.id], abort.current.signal)
        all.log.push(...r.log); all.conflicts.push(...r.conflicts)
      }
      setLast(all)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(e instanceof LLMError ? e.message : 'Erro inesperado: ' + (e as Error).message)
    } finally { setBusy('') }
  }

  const runAsk = async () => {
    if (!ask.trim()) return
    let patch: unknown = null
    if (ask.includes('"tinteiro"')) try { patch = JSON.parse(ask.slice(ask.indexOf('{'), ask.lastIndexOf('}') + 1)) } catch { setError('O bloco colado do Claude não é um JSON válido. Copie de novo o bloco inteiro.'); return }
    if (isClaudePatch(patch)) { setError(''); setLast(await applyClaudePatch(project.id, patch)); setAsk(''); return }
    setError(''); setLast(null); abort.current = new AbortController(); setBusy('Atualizando as fichas…')
    try {
      // shortcut: pedido vai inteiro numa chamada (cabe ~6000 caracteres), sem dividir em partes
      setLast(await syncEntities(project.id, ask.slice(0, 6000), 'o seu pedido', [], abort.current.signal, true)); setAsk('')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(e instanceof LLMError ? e.message : 'Erro inesperado: ' + (e as Error).message)
    } finally { setBusy('') }
  }

  const edit = (id: string, patch: Partial<Pending>) => setPending(project.id, pending.map(p => p.id === id ? { ...p, ...patch } as Pending : p))
  const apply = async () => { const r = await applyPending(project.id); toast(`${r.fieldsN} campo(s) e ${r.eventsN} evento(s) gravados`) }
  const discard = () => setPending(project.id, pending.filter(p => !p.on))
  const marked = pending.filter(p => p.on).length
  const campos = pending.filter(p => p.kind === 'campo' && byId.get(p.nodeId) && !byId.get(p.nodeId)!.deleted) as Extract<Pending, { kind: 'campo' }>[]
  const eventos = pending.filter(p => p.kind === 'evento') as Extract<Pending, { kind: 'evento' }>[]
  const correcoes = pending.filter(p => p.kind === 'correcao') as Extract<Pending, { kind: 'correcao' }>[]
  const evTitles = useLiveQuery(() => db.events.where('projectId').equals(project.id).toArray(), [project.id]) || []
  const evOf = (id?: string) => evTitles.find(e => e.id === id)

  return <div className="ai-body">
    <div className="row wrap">
      {busy ? <button onClick={() => abort.current?.abort()}>■ Parar</button> : <button className="primary" onClick={run}>Analisar a cena aberta</button>}
      {pending.length > 0 && <>
        <button className="primary" disabled={!!busy || !marked} onClick={apply}>Aplicar {marked}</button>
        <button disabled={!!busy || !marked} onClick={discard}>Descartar {marked}</button>
      </>}
    </div>
    <div className="ai-scroll">
      <textarea rows={3} value={ask} onChange={e => setAsk(e.target.value)} disabled={!!busy} aria-label="Pedir mudança nas fichas"
        placeholder="Cole aqui o bloco de alterações do Claude, ou peça uma mudança, ex.: o Kael agora tem 32 anos e mora em Vhar; crie a Ordem do Véu, uma seita de assassinos." />
      <button disabled={!!busy || !ask.trim()} onClick={runAsk}>Atualizar fichas</button>
      <p className="muted">A IA lê o texto e cuida das fichas de personagens e do Mundo (lugares, casas, facções, povos, objetos…). Fichas novas, campos vazios e informações novas nos campos de texto longo entram sozinhos; o que contradiz a ficha, os eventos novos (já na posição cronológica certa) e as correções da linha do tempo ficam aqui para você aprovar. O texto do livro nunca é alterado. Na caixa acima você cola o bloco de alterações que o Claude te deu (aplica na hora e sincroniza com o Drive) ou pede uma mudança com suas palavras: fichas novas e campos vazios entram direto; o que troca um valor existente fica aqui para aprovar. A aba 🔍 Capítulos faz o mesmo para cada capítulo.</p>
      {busy && <p className="muted" aria-live="polite">{busy}</p>}
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      {last && <>
        <h4>Feito agora</h4>
        {last.log.length === 0 && <p className="muted">Nenhuma ficha nova nem campo vazio para preencher.</p>}
        <ul>{last.log.map((l, i) => <li key={i}>{l}</li>)}</ul>
        {last.conflicts.length > 0 && <><h4 style={{ color: 'var(--danger)' }}>Atenção</h4><ul>{last.conflicts.map((l, i) => <li key={i}>{l}</li>)}</ul></>}
      </>}

      <h4>Para revisar ({pending.length})</h4>
      {pending.length === 0 && <p className="muted">Nada pendente.</p>}
      {campos.map(p => {
        const n = byId.get(p.nodeId)!, f = fieldOf(n, p.campo), old = n.fields[p.campo]
        return <div key={p.id} className="ai-item">
          <label className="inline"><input type="checkbox" checked={p.on} onChange={e => edit(p.id, { on: e.target.checked })} /> <b>{n.title}</b> · {f?.label || p.campo}</label>
          {old && <select value={p.append ? 'a' : 's'} onChange={e => edit(p.id, { append: e.target.value === 'a' })} aria-label="Como gravar" style={{ width: 'auto' }}>
            <option value="a">Acrescentar ao valor atual</option><option value="s">Substituir o valor atual</option>
          </select>}
          {old && <small className="muted"> Atual: {old.slice(0, 300)}</small>}
          <textarea rows={2} defaultValue={p.valor} onBlur={e => e.target.value !== p.valor && edit(p.id, { valor: e.target.value })} aria-label={`Novo valor de ${f?.label || p.campo}`} />
          <small className="muted">Origem: {p.origem}{p.motivo && ` · motivo: ${p.motivo}`}</small>
        </div>
      })}
      {eventos.length > 0 && <h4>Linha do tempo</h4>}
      {eventos.map(p => <div key={p.id} className="ai-item">
        <label className="inline"><input type="checkbox" checked={p.on} onChange={e => edit(p.id, { on: e.target.checked })} /> <b>{p.data || 'sem data'}</b> · {p.titulo}</label>
        {p.descricao && <small className="muted">{p.descricao}</small>}
        {p.antesDe && evOf(p.antesDe) && <small className="muted"> · entra antes de “{evOf(p.antesDe)!.title}”</small>}
        <small className="muted"> · origem: {p.origem}{[...p.characterIds, ...p.locationIds].length > 0 && ` · ${[...p.characterIds, ...p.locationIds].map(id => byId.get(id)?.title).filter(Boolean).join(', ')}`}</small>
      </div>)}
      {correcoes.length > 0 && <h4>Correções na linha do tempo</h4>}
      {correcoes.map(p => { const e = evOf(p.eventId); return e && <div key={p.id} className="ai-item">
        <label className="inline"><input type="checkbox" checked={p.on} onChange={ev => edit(p.id, { on: ev.target.checked })} /> <b>{e.title}</b></label>
        {p.data && p.data !== e.date && <small className="muted"> Data: {e.date || 'sem data'} → <b>{p.data}</b></small>}
        {p.descricao && p.descricao !== e.description && <div><small className="muted">Descrição nova: {p.descricao}</small></div>}
        <small className="muted">Origem: {p.origem}{p.motivo && ` · motivo: ${p.motivo}`}</small>
      </div> })}
    </div>
  </div>
}
