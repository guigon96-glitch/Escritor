import { useLiveQuery } from 'dexie-react-hooks'
import { PenLine } from 'lucide-react'
import { db } from '../lib/db'
import { useWS } from '../lib/ctx'
import { countWords, descendants, fmt, fmtDate, htmlToText, lastDays, rootByRole } from '../lib/util'
import { chapterStatus } from './AiChapters'
import { Progress } from './ui'

/** Página inicial do livro: onde parou, meta do dia, capítulos e andamento. */
export default function Dashboard() {
  const { project, nodes, select, openPanel } = useWS()
  const stats = useLiveQuery(() => db.stats.where('projectId').equals(project.id).toArray(), [project.id]) || []
  const chapters = useLiveQuery(() => chapterStatus(nodes), [nodes]) || []
  const ms = rootByRole(nodes, 'manuscript')
  const scenes = ms ? descendants(nodes, ms.id).filter(n => n.kind === 'text') : []
  const total = scenes.reduce((s, n) => s + countWords(htmlToText(n.content)), 0)
  const last = scenes.reduce<typeof scenes[number] | undefined>((a, n) => !a || n.updatedAt > a.updatedAt ? n : a, undefined)
  const quote = last && htmlToText(last.content).split(/\n+/).filter(Boolean).pop()
  const week = lastDays(stats, 7), todayW = week[6].w, max = Math.max(1, ...week.map(d => d.w))
  const pace = week.reduce((s, d) => s + d.w, 0) / 7, missing = project.wordGoal - total

  return <div className="dash">
    <section className="dcard">
      <p className="muted">Você parou em</p>
      {last ? <>
        <h2>{last.title}</h2>
        {quote && <blockquote>{quote.length > 180 ? '…' + quote.slice(-180) : quote}</blockquote>}
        <button className="primary ic" onClick={() => select(last.id)}><PenLine size={16} aria-hidden />Continuar escrevendo</button>
      </> : <p>Crie a primeira cena no Manuscrito.</p>}
    </section>
    <section className="dcard">
      <p className="muted">Palavras hoje</p>
      <div className="big-num">{fmt(todayW)} <small>de {fmt(project.sessionGoal)}</small></div>
      <div className="dweek">{week.map(d => <div key={d.k} title={`${d.d.toLocaleDateString('pt-BR')}: ${fmt(d.w)} palavras`}>
        <span style={{ height: Math.round(d.w / max * 72) }} />{d.d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}
      </div>)}</div>
    </section>
    <section className="dcard">
      <h3>Capítulos</h3>
      {chapters.length === 0 && <p className="muted">Nenhum capítulo com cenas ainda.</p>}
      <table className="ai-table"><tbody>{chapters.map(c => <tr key={c.id}>
        <td><button className="linkish" onClick={() => select(c.id)}>{c.title}</button></td>
        <td className="num">{fmt(c.words)} palavras</td>
        <td className="num"><button className="linkish" onClick={() => openPanel('ia', 'capitulos')}>{c.nota === undefined ? 'sem análise' : c.fresh ? `nota ${c.nota.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}` : 'texto mudou'}</button></td>
      </tr>)}</tbody></table>
    </section>
    <section className="dcard">
      <h3>Livro</h3>
      {project.wordGoal > 0 && <div className="big-num">{Math.round(total / project.wordGoal * 100)}%</div>}
      <p className="muted">{fmt(total)}{project.wordGoal > 0 ? ` de ${fmt(project.wordGoal)}` : ''} palavras em {scenes.length} {scenes.length === 1 ? 'cena' : 'cenas'}</p>
      <Progress value={total} max={project.wordGoal} />
      {pace > 0 && missing > 0 && <div className="kv"><span>No ritmo dos últimos 7 dias</span><span>termina em {fmt(Math.ceil(missing / pace))} dias</span></div>}
      {project.lastSync && <div className="kv"><span>Última sincronização</span><span>{fmtDate(project.lastSync)}</span></div>}
    </section>
  </div>
}
