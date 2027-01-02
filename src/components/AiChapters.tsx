import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, now, uid, updateNode, type BNode, type Project } from '../lib/db'
import { useWS } from '../lib/ctx'
import { descendants, htmlToText, rootByRole } from '../lib/util'
import { LLMError, extractJSON, streamChat } from '../lib/llm'
import { chunks, hash, hygiene, over, proseMetrics, type Metric } from '../lib/prose'
import { entitiesIn, syncEntities, templateOf } from '../lib/entities'
import { KEEP_BACKUPS, applyEdit, cleanSceneHtml, openEditors, staleBackups, type Edit } from '../lib/edits'
import { gravarFoto, listarFichas } from '../lib/fotos'
import { LazyText, Progress, toast } from './ui'

// O que cada nota mede (vai no prompt e aparece para o autor).
export const CRITERIA = {
  clareza: ['Clareza', 'O leitor entende quem faz o quê, onde e quando, sem reler.'],
  ritmo: ['Ritmo', 'Frases variam com a cena: curtas na ação, longas na atmosfera; nada arrastado nem atropelado.'],
  pov: ['Ponto de vista', 'Um POV por cena, sem pular para a cabeça de outro; o narrador só sabe o que o POV sabe; tempo verbal estável.'],
  dialogo: ['Diálogo', 'Falas naturais, cada personagem com voz própria, sem exposição para o leitor.'],
  mostrar: ['Mostrar x contar', 'Emoção e informação vêm por ação, corpo e detalhe, não por explicação do narrador.'],
  sentidos: ['Detalhe concreto', 'Detalhes sensoriais específicos deste mundo, não genéricos de fantasia. Vale a precisão, não a quantidade: um cheiro por cena, sem empilhar adjetivos.'],
  economia: ['Economia', 'Sem frase que repete o que já foi mostrado, sem enchimento, sem fecho moral.'],
  tensao: ['Tensão', 'Algo está em jogo e piora; a cena tem conflito e consequência.'],
  coerencia: ['Coerência', 'Sem contradição de fatos, nomes, lugares, ferimentos, tempo ou com as fichas dos personagens.'],
  originalidade: ['Originalidade', 'Sem clichês nem vícios de texto de IA (contraste vazio, frase de efeito, trio de adjetivos, palavras pomposas).']
} as const
type Crit = keyof typeof CRITERIA
const KEYS = Object.keys(CRITERIA) as Crit[]
const TIPOS = ['inconsistência', 'ponto de vista', 'tempo verbal', 'diálogo', 'mostrar x contar', 'ritmo', 'clichê ou vício de IA', 'redundância', 'clareza', 'outro']

// shortcut: orçamento por caracteres para contexto de 12288 tokens; aumente PART_CHARS se carregar o modelo com mais contexto.
const PART_CHARS = 6000, RULES_CHARS = 2400, GENRE_CHARS = 1200, FICHA_CHARS = 1800, FACTS_CHARS = 1500

interface Problem {
  tipo: string; trecho: string; problema: string; sugestao: string
  justificativa?: string // defesa do autor
  veredito?: { aceita: boolean; resposta: string; at: number } // resposta da IA à defesa
  parte?: number // parte do capítulo onde foi achado (para a reanálise conferir só ali)
}
// critério que cada tipo de problema derruba (para refazer a nota depois da justificativa)
const CRIT_OF: Record<string, Crit> = { 'inconsistência': 'coerencia', 'ponto de vista': 'pov', 'tempo verbal': 'pov', 'diálogo': 'dialogo', 'mostrar x contar': 'mostrar', 'ritmo': 'ritmo', 'clichê ou vício de IA': 'originalidade', 'redundância': 'economia', 'clareza': 'clareza' }
// ponto que falta para a nota subir; custo = quanto a nota sobe ao resolver (os pendentes somam 10 − nota)
interface Item { t: string; custo: number; feito?: boolean; justificativa?: string; veredito?: Problem['veredito'] }
// shortcut: teto de itens por critério só para a resposta caber em maxTokens; suba junto com maxTokens se o modelo tiver mais contexto
const MAX_ITENS = 10
const NOVO_CUSTO = 0.5 // shortcut: custo fixo de um ponto achado na reanálise; derive do critério se ficar desequilibrado
export interface ChapterAnalysis {
  at: number; hash: string; words: number; metrics: Metric[]
  notas: Record<Crit, { nota: number; motivos: string[]; partes?: number[]; itens?: Item[][] }> // partes/itens: por parte do capítulo
  problemas: Problem[]
  fichas?: string[] // o que a IA criou/preencheu nas fichas ao ler o capítulo
}
const kvKey = (id: string) => 'analise:' + id
const avg = (xs: number[]) => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 10) / 10 : 0
export const overall = (a: ChapterAnalysis) => avg(KEYS.map(k => a.notas[k].nota))
const geral = (a: ChapterAnalysis) => avg([overall(a), hygiene(a.metrics)])
const f1 = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
// o livro é em português: sem isto o modelo às vezes sugere "palavras do inglês"
const LINGUA = 'O livro é escrito em português do Brasil. Avalie como texto em português e escreva toda sugestão para ele; nunca sugira palavras, expressões ou referências de outra língua.'
// guia anti-IA medido pelo app, para a IA não pedir o contrário (mais cheiros, mais comparações…)
const guia = (ms: Metric[]) => `Guia da casa (medido pelo app; nunca sugira o contrário, como mais cheiros, mais comparações ou mais adjetivos):\n${ms.map(m => `- ${m.label}: ${m.hint}`).join('\n')}\n`
const color = (n: number) => n >= 8 ? 'var(--ok, #2e7d32)' : n >= 6 ? 'var(--warn, #b7791f)' : 'var(--danger)'

function chapterText(nodes: BNode[], ch: BNode) {
  const scenes = descendants(nodes, ch.id).filter(n => n.kind === 'text' && n.includeInCompile !== false)
  return { scenes: scenes.length, sceneIds: scenes.map(s => s.id), text: scenes.map(s => htmlToText(s.content)).filter(Boolean).join('\n\n') }
}

const fichasOf = (nodes: BNode[], text: string) => entitiesIn(nodes, text).map(c => `${c.title}: ${templateOf(c).sections.flatMap(s => s.fields).filter(f => c.fields[f.key]).map(f => `${f.label}: ${c.fields[f.key].slice(0, 120)}`).join('; ')}`).join('\n').slice(0, FICHA_CHARS)

function chaptersOf(nodes: BNode[]) {
  const ms = rootByRole(nodes, 'manuscript')
  return ms ? descendants(nodes, ms.id).filter(n => n.kind === 'folder' && descendants(nodes, n.id).some(s => s.kind === 'text')) : []
}

/** Resumo por capítulo para o painel do livro; fresh = a análise é do texto atual. */
export const chapterStatus = (nodes: BNode[]) => Promise.all(chaptersOf(nodes).map(async ch => {
  const a = (await db.kv.get(kvKey(ch.id)))?.value as ChapterAnalysis | undefined, { scenes, text } = chapterText(nodes, ch)
  return { id: ch.id, title: ch.title, words: proseMetrics(text, scenes).words, nota: a && geral(a), fresh: a?.hash === hash(text) }
}))

/** Pedido de análise para o Claude (sem a IA local): capítulo inteiro numa vez, mesmos critérios. mcp: grava por ferramenta em vez de colar. */
function buildPrompt(project: Project, nodes: BNode[], ch: BNode, mcp = false) {
  const { scenes, text } = chapterText(nodes, ch)
  if (!text.trim()) throw new Error('Capítulo sem texto')
  const { metrics } = proseMetrics(text, scenes), fichas = fichasOf(nodes, text)
  const genre = project.settings.aiGenre || '', rules = project.settings.aiRules || ''
  return `Você é um editor literário justo de ficção adulta e sombria. Avalia a prosa sem julgamento moral do conteúdo: crueldade, injustiça e personagens sem compaixão são escolhas do autor, não erros. ${LINGUA}

Analise o capítulo "${ch.title}" do meu livro.
${genre ? `\nGênero e convenções do livro (isto é intencional, NÃO é problema):\n${genre}\n` : ''}${rules ? `\nMinhas regras de estilo (avalie a prosa contra elas):\n${rules}\n` : ''}
${guia(metrics)}
${fichas ? `\nFichas dos personagens que aparecem (aponte contradição com elas):\n${fichas}\n` : ''}
Critérios (nota inteira de 0 a 10; 10 = publicável, 5 = mediano, 0 = falha grave):
${KEYS.map(k => `- ${k} (${CRITERIA[k][0]}): ${CRITERIA[k][1]}`).join('\n')}

Texto:
${text}

---
Dê uma nota honesta para cada critério, com um motivo curto que cite um exemplo do texto. Seja justo: aponte o que está fraco, mas dê nota alta quando o texto merece; não procure defeito só para ter o que apontar.
Em "falta", liste o que impede a nota de ser 10 (até ${MAX_ITENS}): cada item é uma mudança concreta, dizendo onde. Sem nada a melhorar, deixe vazio e dê 10; nota abaixo de 10 exige pelo menos um item.
Em "problemas", liste só problemas concretos que existem (até 10, mais graves primeiro; lista vazia é normal), principalmente inconsistências. "inconsistência" é só contradição de FATO (nome, lugar, ferimento, objeto, tempo, quem está onde) com o próprio texto ou as fichas. Não aponte escolhas do mundo e do enredo (violência, crueldade, costumes, decisões dos personagens). "trecho" é a frase exata copiada do texto; "sugestao" é como corrigir. "tipo" é um destes: ${TIPOS.join(', ')}.

${mcp ? 'Grave a análise com a ferramenta gravar_analise, com os argumentos exatamente neste formato:' : 'Responda só com um bloco json, exatamente neste formato (eu colo no meu app):'}
{"tinteiro":"analise","capitulo":"${ch.id}","notas":{${KEYS.map(k => `"${k}":{"nota":0,"motivo":"","falta":[]}`).join(',')}},"problemas":[{"tipo":"","trecho":"","problema":"","sugestao":""}]}`
}

type PastedAnalysis = { tinteiro?: string; capitulo?: string; notas?: Record<string, { nota?: number; motivo?: string; falta?: string[] }>; problemas?: Problem[] }

/** Grava a análise vinda do Claude (colada ou por MCP). Valida tudo: veio de fora do app. */
async function saveAnalysis(nodes: BNode[], ch: BNode, r: PastedAnalysis) {
  const old = (await db.kv.get(kvKey(ch.id)))?.value as ChapterAnalysis | undefined
  const faltam = KEYS.filter(k => typeof r.notas?.[k]?.nota !== 'number')
  if (faltam.length) throw new Error(`A resposta não tem nota para: ${faltam.join(', ')}.`)
  const { scenes, text } = chapterText(nodes, ch), { words, metrics } = proseMetrics(text, scenes)
  const just = new Map((old?.metrics || []).map(m => [m.key, m.justificativa]))
  const notas = Object.fromEntries(KEYS.map(k => {
    const v = r.notas![k], nv = Math.max(0, Math.min(10, Math.round(v.nota!)))
    const falta = nv < 10 ? (Array.isArray(v.falta) ? v.falta : []).filter(t => typeof t === 'string' && t.trim()).slice(0, MAX_ITENS) : []
    const nota = falta.length ? nv : 10 // igual à análise local: sem ponto a melhorar, a nota é 10
    // sem "partes": a reanálise local começa do zero em vez de misturar com as partes dela
    return [k, { nota, motivos: typeof v.motivo === 'string' && v.motivo.trim() ? [v.motivo.trim()] : [], itens: [falta.map(t => ({ t: t.trim(), custo: Math.round((10 - nv) / falta.length * 100) / 100 }))] }]
  })) as ChapterAnalysis['notas']
  const problemas = (Array.isArray(r.problemas) ? r.problemas : []).filter(p => typeof p?.problema === 'string' && p.problema.trim())
    .map(p => ({ tipo: TIPOS.includes(p.tipo) ? p.tipo : 'outro', trecho: String(p.trecho || ''), problema: p.problema.trim(), sugestao: String(p.sugestao || ''), parte: 0 }))
  await db.kv.put({ key: kvKey(ch.id), value: { at: Date.now(), hash: hash(text), words, metrics: metrics.map(m => just.get(m.key)?.trim() ? { ...m, justificativa: just.get(m.key) } : m), notas, problemas, fichas: [] } satisfies ChapterAnalysis })
}

/** Altera o texto do capítulo a pedido do autor, guardando antes a versão anterior das cenas mudadas. Tudo ou nada. */
async function editChapter(ch: BNode, sceneIds: string[], args: Record<string, unknown>): Promise<string> {
  const edits = args.alteracoes as Edit[], resumo = typeof args.resumo === 'string' ? args.resumo.trim().slice(0, 120) : ''
  if (!Array.isArray(edits) || !edits.length || edits.some(e => typeof e?.novo !== 'string' || (e.trecho !== undefined && typeof e.trecho !== 'string'))) throw new Error('Mande "alteracoes": uma lista com "cena", "trecho" e "novo".')
  const alien = edits.find(e => !sceneIds.includes(e.cena))
  if (alien) throw new Error(`A cena "${alien.cena}" não é deste capítulo. Use os ids de ler_capitulo.`)
  const changed = await db.transaction('rw', db.nodes, db.projects, db.snapshots, async () => {
    const t = now(), out: { id: string; title: string; html: string }[] = []
    for (const id of new Set(edits.map(e => e.cena))) {
      const n = (await db.nodes.get(id))!
      const html = cleanSceneHtml(edits.filter(e => e.cena === id).reduce(applyEdit, n.content))
      if (html === n.content) continue
      await db.snapshots.add({ id: uid(), projectId: n.projectId, nodeId: id, title: `Backup antes do MCP${resumo ? `: ${resumo}` : ''}`, content: n.content, createdAt: t, updatedAt: t, auto: ch.id })
      await updateNode(id, { content: html })
      out.push({ id, title: n.title, html })
    }
    const backups = await db.snapshots.where('projectId').equals(ch.projectId).filter(s => s.auto === ch.id && !s.deleted).toArray()
    for (const s of staleBackups(backups)) await db.snapshots.update(s.id, { deleted: true, content: '', updatedAt: t })
    return out
  })
  if (!changed.length) throw new Error('Nada mudou: o texto novo é igual ao atual.')
  for (const c of changed) openEditors.get(c.id)?.set(c.html)
  toast(`"${ch.title}" alterado pelo MCP. A versão anterior está em Versões, no painel da direita.`)
  return `"${ch.title}" alterado (${changed.map(c => c.title).join(', ')}). A versão anterior foi guardada: no Tinteiro, abra a cena → painel da direita → Versões para comparar ou restaurar (ficam os ${KEEP_BACKUPS} backups mais recentes do capítulo).`
}

/** Ferramentas do servidor MCP (electron/mcp.cjs), sobre o livro aberto no app. */
export async function agentCall(name: string, args: Record<string, unknown>): Promise<string> {
  await Promise.all([...openEditors.values()].map(e => e.flush())) // o que acabou de ser digitado também conta
  const project = await db.projects.get(((await db.kv.get('lastProject'))?.value as string) || '')
  if (!project) throw new Error('Nenhum livro aberto no Tinteiro. Abra o livro e tente de novo.')
  const nodes = await db.nodes.where('projectId').equals(project.id).toArray(), chapters = chaptersOf(nodes)
  const analysis = async (id: string) => (await db.kv.get(kvKey(id)))?.value as ChapterAnalysis | undefined
  const nJust = (a?: ChapterAnalysis) => a ? [...a.problemas, ...KEYS.flatMap(k => (a.notas[k].itens || []).flat())].filter(x => x.justificativa?.trim()).length : 0
  if (name === 'listar_capitulos') return JSON.stringify({ livro: project.title, capitulos: await Promise.all(chapters.map(async ch => {
    const a = await analysis(ch.id), { scenes, text } = chapterText(nodes, ch)
    return { id: ch.id, titulo: ch.title, palavras: proseMetrics(text, scenes).words, analise: !a ? 'sem análise' : a.hash === hash(text) ? 'em dia' : 'texto mudou', nota: a && geral(a), justificativas: nJust(a) }
  })) })
  if (name === 'listar_lugares_e_objetos') return JSON.stringify({ livro: project.title, genero: project.genre, fichas: listarFichas(nodes) })
  if (name === 'gravar_foto') { const r = await gravarFoto(nodes, args); toast(r); return r }
  const ch = chapters.find(c => c.id === args.capitulo)
  if (!ch) throw new Error('Capítulo não encontrado no livro aberto. Use o id de listar_capitulos.')
  if (name === 'pedir_analise') return buildPrompt(project, nodes, ch, true)
  const { sceneIds } = chapterText(nodes, ch)
  if (name === 'ler_capitulo') return JSON.stringify({ titulo: ch.title, regrasDoAutor: project.settings.aiRules || '', cenas: sceneIds.map(id => nodes.find(n => n.id === id)!).map(n => ({ id: n.id, titulo: n.title, html: n.content })) })
  if (name === 'alterar_texto') return editChapter(ch, sceneIds, args)
  if (name !== 'gravar_analise') throw new Error('Ferramenta desconhecida: ' + name)
  const just = nJust(await analysis(ch.id))
  if (just && args.substituir !== true) throw new Error(`A análise atual de "${ch.title}" tem ${just} justificativa(s) do autor, que seriam perdidas. Pergunte ao autor e só então repita com "substituir": true.`)
  await saveAnalysis(nodes, ch, args as PastedAnalysis)
  return `Análise de "${ch.title}" gravada. Nota geral: ${f1(geral((await analysis(ch.id))!))}.`
}

export default function AiChapters() {
  const ws = useWS()
  const { project, nodes } = ws
  const chapters = chaptersOf(nodes)
  const saved = useLiveQuery(() => db.kv.where('key').anyOf(chapters.map(c => kvKey(c.id))).toArray(), [chapters.map(c => c.id).join()]) || []
  const byCh = new Map(saved.map(kv => [kv.key.slice(8), kv.value as ChapterAnalysis]))
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const [paste, setPaste] = useState('')

  const copyPrompt = (ch: BNode) => {
    let p: string
    try { p = buildPrompt(project, nodes, ch) } catch (e) { toast((e as Error).message, 'err'); return }
    navigator.clipboard?.writeText(p).then(() => toast('Pedido copiado. Cole no Claude e traga a resposta para a caixa acima.'), () => toast('Não consegui copiar', 'err'))
  }

  const importPaste = async () => {
    setError('')
    let r: PastedAnalysis
    try { r = JSON.parse(paste.slice(paste.indexOf('{'), paste.lastIndexOf('}') + 1)) } catch { setError('O texto colado não é um JSON válido. Copie de novo o bloco inteiro da resposta do Claude.'); return }
    const ch = chapters.find(c => c.id === r.capitulo)
    if (r.tinteiro !== 'analise' || !ch) { setError('Não reconheci a análise ou o capítulo dela. Use o pedido copiado pelo botão 📋 do capítulo.'); return }
    try { await saveAnalysis(nodes, ch, r) } catch (e) { setError((e as Error).message); return }
    setPaste(''); setOpen(ch.id); toast(`Análise de "${ch.title}" gravada`)
  }

  /** Copia a configuração do MCP: comando para o Claude Code ou JSON para Antigravity e Claude Desktop. */
  const copyMcp = async (cli: boolean) => {
    const c = await window.tinteiroNative!.mcpConfig!()
    const txt = cli ? `claude mcp add --scope user tinteiro --env ELECTRON_RUN_AS_NODE=1 -- "${c.command}" "${c.args[0]}"` : JSON.stringify({ mcpServers: { tinteiro: c } }, null, 2)
    navigator.clipboard.writeText(txt).then(() => toast('Copiado'), () => toast('Não consegui copiar', 'err'))
  }

  const fresh = (ch: BNode) => { const a = byCh.get(ch.id); return !!a && a.hash === hash(chapterText(nodes, ch).text) }

  async function analyse(ch: BNode, n: number, of: number, signal: AbortSignal, zero = false) {
    const { scenes, sceneIds, text } = chapterText(nodes, ch)
    if (!text.trim()) return
    const { words, metrics } = proseMetrics(text, scenes)
    const fichas = fichasOf(nodes, text)
    const rules = (project.settings.aiRules || '').slice(0, RULES_CHARS)
    const genre = (project.settings.aiGenre || '').slice(0, GENRE_CHARS)
    const parts = chunks(text, PART_CHARS)
    const notas = Object.fromEntries(KEYS.map(k => [k, { notas: [] as number[], motivos: [] as string[], itens: [] as Item[][] }])) as Record<Crit, { notas: number[]; motivos: string[]; itens: Item[][] }>
    // reanálise: parte com lista anterior de pontos só marca os resolvidos e aceita poucos novos (histórico, sem caça às bruxas)
    const prev = zero ? undefined : byCh.get(ch.id) // zero: análise pura, sem histórico (só substitui a antiga ao terminar)
    const prevNota = (k: Crit, i: number) => { const n = prev!.notas[k], ps = (n.partes || []).filter(x => typeof x === 'number' && !isNaN(x)); return typeof n.partes?.[i] !== 'number' || isNaN(n.partes[i]) ? undefined : Math.min(10, n.partes[i] + n.nota - avg(ps)) } // inclui o que subiu por justificativa
    const problemas: Problem[] = [], log: string[] = []
    const norm = (t = '') => t.toLowerCase().replace(/\s+/g, ' ').trim()
    // problemas anteriores (sem os conflitos de ficha, que syncEntities refaz); antigos sem "parte" vão pela parte onde está o trecho
    const prevProbs = (prev?.problemas || []).filter(p => p.parte !== undefined || p.trecho?.trim()).map(p => ({ ...p, parte: p.parte ?? Math.max(0, parts.findIndex(x => x.includes(p.trecho))) }))
      .filter((p, j, all) => all.findIndex(q => norm(q.trecho) === norm(p.trecho) && norm(q.problema) === norm(p.problema)) === j) // limpa duplicatas já salvas
    let fatos: string[] = []
    // maxLength limita cada texto: sem isso a resposta passa de maxTokens, é cortada e vira JSON inválido
    const str = (n: number) => ({ type: 'string', maxLength: n })
    const notaNova = { type: 'object', additionalProperties: false, required: ['nota', 'motivo', 'falta'], properties: { nota: { type: 'integer', minimum: 0, maximum: 10 }, motivo: str(160), falta: { type: 'array', maxItems: MAX_ITENS, items: str(140) } } }
    const notaRev = { type: 'object', additionalProperties: false, required: ['motivo', 'resolvidos', 'novos'], properties: { motivo: str(160), resolvidos: { type: 'array', items: { type: 'integer', minimum: 1 } }, novos: { type: 'array', maxItems: 2, items: str(160) } } }
    const schemaOf = (rev: boolean) => ({
      type: 'object', additionalProperties: false, required: rev ? ['notas', 'problemasResolvidos', 'problemas', 'fatos'] : ['notas', 'problemas', 'fatos'],
      properties: {
        notas: { type: 'object', additionalProperties: false, required: KEYS, properties: Object.fromEntries(KEYS.map(k => [k, rev ? notaRev : notaNova])) },
        ...(rev ? { problemasResolvidos: { type: 'array', items: { type: 'integer', minimum: 1 } } } : {}),
        problemas: { type: 'array', maxItems: rev ? 2 : 6, items: { type: 'object', additionalProperties: false, required: ['tipo', 'trecho', 'problema', 'sugestao'], properties: { tipo: { type: 'string', enum: TIPOS }, trecho: str(160), problema: str(220), sugestao: str(220) } } },
        fatos: { type: 'array', maxItems: 8, items: str(110) }
      }
    })
    for (let i = 0; i < parts.length; i++) {
      setBusy(`Capítulo ${n} de ${of} ("${ch.title}"), parte ${i + 1} de ${parts.length}…`)
      const rev = !!prev && KEYS.every(k => prev.notas[k].itens?.[i] && prevNota(k, i) !== undefined)
      const pend = Object.fromEntries(KEYS.map(k => [k, rev ? prev!.notas[k].itens![i].filter(it => !it.feito) : []])) as Record<Crit, Item[]>
      const aceitos = rev ? prevProbs.filter(p => p.parte === i && p.veredito?.aceita) : []
      const abertos = rev ? prevProbs.filter(p => p.parte === i && !p.veredito?.aceita) : []
      const prompt = `Capítulo "${ch.title}", parte ${i + 1} de ${parts.length}.
${genre ? `\nGênero e convenções do livro (isto é intencional, NÃO é problema):\n${genre}\n` : ''}${rules ? `\nRegras de estilo do autor (avalie a prosa contra elas):\n${rules}\n` : ''}
${guia(metrics)}
${fichas ? `\nFichas dos personagens que aparecem (aponte contradição com elas):\n${fichas}\n` : ''}
${fatos.length ? `\nFatos já estabelecidos nas partes anteriores deste capítulo (aponte contradição com eles):\n- ${fatos.join('\n- ')}\n` : ''}
Critérios (nota de 0 a 10; 10 = publicável, 5 = mediano, 0 = falha grave):
${KEYS.map(k => `- ${k} (${CRITERIA[k][0]}): ${CRITERIA[k][1]}`).join('\n')}

Texto:
${parts[i]}

---
${rev ? `Esta parte já foi analisada. Pontos que faltavam em cada critério:
${KEYS.map(k => `- ${k}: ${pend[k].length ? pend[k].map((it, j) => `${j + 1}) ${it.t}`).join(' ') : 'nenhum'}`).join('\n')}
Para cada critério, dê um motivo curto que cite o texto. Em "resolvidos", ponha os números dos pontos que o texto atual resolve de fato. Em "novos", ponha só problema claro que não está na lista (no máximo 2; o normal é nenhum): não reabra ponto resolvido, não repita um ponto da lista com outras palavras e não procure defeito só para ter o que apontar.` : `Dê uma nota honesta para cada critério, com um motivo curto que cite um exemplo do texto. Seja justo: aponte o que está fraco, mas dê nota alta quando o texto merece; não procure defeito só para ter o que apontar.
Em "falta", liste o que impede a nota de ser 10: cada item é uma mudança concreta nesta parte, dizendo onde. Liste só o que existe de fato, sem inventar item nem juntar dois num só. Se não há nada a melhorar no critério, deixe vazio e dê 10; nota abaixo de 10 exige pelo menos um item. A nota sobe uma fração igual por item resolvido.`}
${rev ? `Problemas já apontados nesta parte:
${abertos.length ? abertos.map((p, j) => `${j + 1}) [${p.tipo}] "${p.trecho}": ${p.problema}${p.justificativa?.trim() ? ` (o autor justificou: ${p.justificativa.trim()})` : ''}`).join('\n') : 'nenhum'}
Em "problemasResolvidos", ponha os números dos problemas acima que o texto atual resolve de fato (o trecho mudou e o problema sumiu).${aceitos.length ? `\nO autor já justificou e foram aceitos, NÃO aponte de novo: ${aceitos.map(p => `"${p.problema}"`).join('; ')}` : ''}
Em "problemas", ponha só problema concreto novo que não está em nenhuma lista acima (no máximo 2; o normal é nenhum), principalmente inconsistências.` : `Em "problemas", liste só problemas concretos que existem (até 6, mais graves primeiro; lista vazia é normal quando o texto está bom), principalmente inconsistências.`} "inconsistência" é só contradição de FATO (nome, lugar, ferimento, objeto, tempo, quem está onde) com o próprio texto ou as fichas; nunca é "o personagem deveria agir de outro jeito", falta de compaixão, de punição ou de moral.
Não aponte como problema escolhas do mundo e do enredo: nível de violência, crueldade, costumes, regras da sociedade, decisões dos personagens. Se algo só parece improvável no mundo real, mas o mundo da história pode explicar, não é problema. "trecho" é a frase exata copiada do texto; "sugestao" é como corrigir.
Em "fatos", liste fatos concretos desta parte que precisam ficar coerentes depois (ferimentos, objetos, quem está onde, horário, luz do céu).`
      let out = ''
      await streamChat([
        { role: 'system', content: 'Você é um editor literário justo de ficção adulta e sombria. Avalia a prosa sem julgamento moral do conteúdo: crueldade, injustiça e personagens sem compaixão são escolhas do autor, não erros. ' + LINGUA + ' Responde só em JSON.' },
        { role: 'user', content: prompt }
      ], t => { out += t }, { signal, temperature: 0.3, maxTokens: rev ? 2500 : 4000, schema: schemaOf(rev) })
      const r = extractJSON<{ notas?: Record<string, { nota?: number; motivo?: string; falta?: string[]; resolvidos?: number[]; novos?: string[] }>; problemas?: Problem[]; problemasResolvidos?: number[]; fatos?: string[] }>(out)
      const pre = (t: string) => parts.length > 1 ? `Parte ${i + 1}: ${t}` : t
      for (const k of KEYS) {
        const v = r.notas?.[k]
        if (v?.motivo?.trim()) notas[k].motivos.push(pre(v.motivo.trim()))
        if (rev) { // nota = anterior + custo dos resolvidos − custo dos novos
          const feitos = new Set((v?.resolvidos || []).filter(j => Number.isInteger(j) && j >= 1 && j <= pend[k].length).map(j => pend[k][j - 1]))
          const novos = (v?.novos || []).map(t => t?.trim()).filter(Boolean).slice(0, 2).map(t => ({ t, custo: NOVO_CUSTO }))
          const ganho = [...feitos].reduce((s, it) => s + it.custo, 0) - novos.reduce((s, it) => s + it.custo, 0)
          notas[k].notas.push(Math.max(0, Math.min(10, prevNota(k, i)! + ganho)))
          notas[k].itens.push([...prev!.notas[k].itens![i].map(it => feitos.has(it) ? { ...it, feito: true } : it), ...novos])
        } else {
          const nv = typeof v?.nota === 'number' ? Math.max(0, Math.min(10, v.nota)) : NaN // valida o que veio do modelo
          const falta = nv < 10 ? (v?.falta || []).map(t => t?.trim()).filter(Boolean).slice(0, MAX_ITENS) : []
          notas[k].notas.push(isNaN(nv) || falta.length ? nv : 10) // sem nada a melhorar, a nota é 10: não deixa ponto perdido sem explicação
          notas[k].itens.push(falta.map(t => ({ t, custo: Math.round((10 - nv) / falta.length * 100) / 100 })))
        }
      }
      const resolvidosP = new Set(r.problemasResolvidos || [])
      // o modelo às vezes devolve como "novo" um problema já listado: descarta se o trecho ou o texto já existe
      const visto = new Set([...aceitos, ...abertos].flatMap(p => [norm(p.trecho), norm(p.problema)]).filter(Boolean))
      problemas.push(...aceitos, ...abertos.filter((_, j) => !resolvidosP.has(j + 1)), ...(r.problemas || []).filter(p => p.problema?.trim() && !visto.has(norm(p.trecho)) && !visto.has(norm(p.problema))).slice(0, rev ? 2 : 6).map(p => ({ ...p, parte: i })))
      fatos = [...fatos, ...(r.fatos || [])].join('\n').slice(-FACTS_CHARS).split('\n').filter(Boolean)
      setBusy(`Capítulo ${n} de ${of} ("${ch.title}"), parte ${i + 1} de ${parts.length}: atualizando fichas…`)
      const s = await syncEntities(project.id, parts[i], `o capítulo "${ch.title}"`, sceneIds, signal)
      log.push(...s.log)
      problemas.unshift(...s.conflicts.filter(c => !problemas.some(p => p.problema === c)).map(c => ({ tipo: 'inconsistência', trecho: '', problema: c, sugestao: 'Corrija o texto ou atualize a ficha (aba 🔄 Fichas).' })))
    }
    const just = new Map((prev?.metrics || []).map(m => [m.key, m.justificativa]))
    const a: ChapterAnalysis = { at: Date.now(), hash: hash(text), words, metrics: metrics.map(m => just.get(m.key)?.trim() ? { ...m, justificativa: just.get(m.key) } : m), problemas, fichas: log, notas: Object.fromEntries(KEYS.map(k => [k, { nota: avg(notas[k].notas.filter(x => !isNaN(x))), motivos: notas[k].motivos, partes: notas[k].notas, itens: notas[k].itens }])) as ChapterAnalysis['notas'] }
    await db.kv.put({ key: kvKey(ch.id), value: a })
  }

  /** Reavalia só os problemas que o autor justificou e refaz a nota dos critérios afetados. */
  async function reverify(ch: BNode, a: ChapterAnalysis, signal: AbortSignal) {
    const { text } = chapterText(nodes, ch)
    const genre = (project.settings.aiGenre || '').slice(0, GENRE_CHARS), rules = (project.settings.aiRules || '').slice(0, RULES_CHARS)
    type Todo = { p: Problem; i: number } | { it: Item; k: Crit; parte: number; j: number }
    const todo: Todo[] = [...a.problemas.map((p, i) => ({ p, i })).filter(({ p }) => p.justificativa?.trim() && !p.veredito),
      ...KEYS.flatMap(k => (a.notas[k].itens || []).flatMap((l, parte) => l.map((it, j) => ({ it, k, parte, j })))).filter(({ it }) => it.justificativa?.trim() && !it.veredito && !it.feito)]
    const problemas = [...a.problemas], notas = Object.fromEntries(KEYS.map(k => [k, { ...a.notas[k], itens: a.notas[k].itens?.map(l => [...l]) }])) as ChapterAnalysis['notas']
    for (let g = 0; g < todo.length; g += 4) { // 4 por chamada para caber no contexto
      const group = todo.slice(g, g + 4)
      setBusy(`Reavaliando justificativas ${g + 1}–${g + group.length} de ${todo.length} ("${ch.title}")…`)
      const crits = [...new Set(group.map(g => 'p' in g ? CRIT_OF[g.p.tipo] : undefined).filter((k): k is Crit => !!k))]
      const ctx = (t: string) => { const at = t ? text.indexOf(t.slice(0, 60)) : -1; return at < 0 ? '(trecho não localizado no texto atual)' : text.slice(Math.max(0, at - 900), at + t.length + 900) }
      const prompt = `${genre ? `Gênero e convenções do livro (intencionais):\n${genre}\n\n` : ''}${rules ? `Regras de estilo do autor:\n${rules}\n\n` : ''}${guia(a.metrics)}
Você apontou estes problemas no capítulo "${ch.title}" e o autor justificou cada um.
${group.map((g, k) => 'p' in g ? `
P${k + 1} [${g.p.tipo}] ${g.p.problema}
Trecho: "${g.p.trecho || '—'}"
Contexto no texto:
${ctx(g.p.trecho)}
Justificativa do autor: ${g.p.justificativa!.trim()}` : `
P${k + 1} [ponto para subir a nota de ${CRITERIA[g.k][0]}] ${g.it.t}
Justificativa do autor: ${g.it.justificativa!.trim()}`).join('\n')}
${crits.length ? `\nNotas atuais: ${crits.map(k => `${k} (${CRITERIA[k][0]}) = ${notas[k].nota}`).join('; ')}` : ''}

---
O autor conhece o mundo, a cultura e o enredo do livro melhor que você; a explicação não precisa estar neste capítulo, o leitor pode entendê-la ao longo do livro.
Para cada P:
- "aceita" = true quando a justificativa explica uma intenção ou uma regra do mundo (tom, cultura, crueldade, costumes, decisão de personagem) e não contradiz um fato escrito no texto, ou quando mostra que o ponto contraria as regras do autor ou o guia da casa. Explique em uma frase por que aceitou.
- "aceita" = false só quando a justificativa contradiz o texto, não responde ao problema apontado, ou o problema é erro objetivo (fato contraditório, gramática, frase confusa). Diga direto por quê, citando o texto.
${crits.length ? 'Em "notas", dê a nova nota de 0 a 10 de cada critério listado em "Notas atuais": suba quando o problema dele foi aceito.' : 'Em "notas", devolva um objeto vazio.'}`
      const str = (n: number) => ({ type: 'string', maxLength: n })
      const schema = {
        type: 'object', additionalProperties: false, required: ['vereditos', 'notas'],
        properties: {
          vereditos: { type: 'array', minItems: group.length, maxItems: group.length, items: { type: 'object', additionalProperties: false, required: ['p', 'aceita', 'resposta'], properties: { p: { type: 'string', enum: group.map((_, k) => `P${k + 1}`) }, aceita: { type: 'boolean' }, resposta: str(400) } } },
          notas: { type: 'object', additionalProperties: false, required: crits, properties: Object.fromEntries(crits.map(k => [k, { type: 'object', additionalProperties: false, required: ['nota', 'motivo'], properties: { nota: { type: 'integer', minimum: 0, maximum: 10 }, motivo: str(200) } }])) }
        }
      }
      let out = ''
      await streamChat([
        { role: 'system', content: 'Você é um editor literário de ficção adulta e sombria. Respeita a intenção do autor e as regras do mundo dele; recusa a defesa só quando ela contradiz o texto ou não responde ao problema. ' + LINGUA + ' Responde só em JSON.' },
        { role: 'user', content: prompt }
      ], t => { out += t }, { signal, temperature: 0.3, maxTokens: 2000, schema })
      const r = extractJSON<{ vereditos?: { p: string; aceita: boolean; resposta: string }[]; notas?: Record<string, { nota?: number; motivo?: string }> }>(out)
      const aceitos = new Map<Crit, number>()
      for (const v of r.vereditos || []) {
        const it = group[+String(v.p).slice(1) - 1]
        if (!it || typeof v.aceita !== 'boolean') continue
        const veredito = { aceita: v.aceita, resposta: v.resposta?.trim() || '', at: Date.now() }
        if (!('p' in it)) { // ponto "para subir": aceito vira resolvido e a nota sobe o custo dele
          notas[it.k].itens![it.parte][it.j] = { ...it.it, veredito, feito: v.aceita || undefined }
          if (v.aceita) notas[it.k] = { ...notas[it.k], nota: Math.min(10, Math.round((notas[it.k].nota + it.it.custo / (notas[it.k].itens!.length || 1)) * 100) / 100) }
          continue
        }
        problemas[it.i] = { ...problemas[it.i], veredito }
        const k = CRIT_OF[it.p.tipo]
        if (v.aceita && k) aceitos.set(k, (aceitos.get(k) || 0) + 1)
      }
      // a nota só muda com justificativa aceita, e sobe pelo menos 1 por problema retirado; recusa não derruba a nota
      for (const [k, n] of aceitos) {
        const v = r.notas?.[k], modelo = typeof v?.nota === 'number' ? v.nota : 0
        notas[k] = { ...notas[k], nota: Math.min(10, Math.max(notas[k].nota + n, modelo)), motivos: [...notas[k].motivos, `Reavaliação após justificativa aceita: ${v?.motivo?.trim() || `${n} problema(s) retirado(s)`}`] }
      }
    }
    await db.kv.put({ key: kvKey(ch.id), value: { ...a, problemas, notas } })
  }

  const saveJust = async (ch: BNode, i: number, v: string) => {
    const a = (await db.kv.get(kvKey(ch.id)))?.value as ChapterAnalysis | undefined // relê: não perde outra justificativa salva há pouco
    if (a) await db.kv.put({ key: kvKey(ch.id), value: { ...a, problemas: a.problemas.map((p, j) => j === i ? { ...p, justificativa: v, veredito: v.trim() === (p.justificativa || '').trim() ? p.veredito : undefined } : p) } })
  }

  const saveJustItem = async (ch: BNode, k: Crit, i: number, j: number, v: string) => {
    const a = (await db.kv.get(kvKey(ch.id)))?.value as ChapterAnalysis | undefined
    const it = a?.notas[k].itens?.[i]?.[j]
    if (!a || !it) return
    const itens = a.notas[k].itens!.map((l, x) => x === i ? l.map((y, z) => z === j ? { ...y, justificativa: v, veredito: v.trim() === (y.justificativa || '').trim() ? y.veredito : undefined } : y) : l)
    await db.kv.put({ key: kvKey(ch.id), value: { ...a, notas: { ...a.notas, [k]: { ...a.notas[k], itens } } } })
  }
  // métrica medida pelo app: a defesa do autor basta (são as regras dele), sem passar pela IA
  const saveJustMetric = async (ch: BNode, key: string, v: string) => {
    const a = (await db.kv.get(kvKey(ch.id)))?.value as ChapterAnalysis | undefined
    if (a) await db.kv.put({ key: kvKey(ch.id), value: { ...a, metrics: a.metrics.map(m => m.key === key ? { ...m, justificativa: v } : m) } })
  }
  const nJust = (a: ChapterAnalysis) => a.problemas.filter(p => p.justificativa?.trim() && !p.veredito).length + KEYS.reduce((s, k) => s + (a.notas[k].itens || []).flat().filter(it => it.justificativa?.trim() && !it.veredito && !it.feito).length, 0)

  const runReverify = async (ch: BNode, a: ChapterAnalysis) => {
    setError(''); abort.current = new AbortController()
    try { await reverify(ch, a, abort.current.signal) } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(e instanceof LLMError ? e.message : 'Erro inesperado: ' + (e as Error).message)
    } finally { setBusy('') }
  }

  const run = async (list: BNode[], zero = false) => {
    setError(''); abort.current = new AbortController()
    try {
      for (let i = 0; i < list.length; i++) await analyse(list[i], i + 1, list.length, abort.current.signal, zero)
      if (list.length === 1) setOpen(list[0].id)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(e instanceof LLMError ? e.message : 'Erro inesperado: ' + (e as Error).message)
    } finally { setBusy('') }
  }

  const detail = open ? chapters.find(c => c.id === open) : undefined
  const a = detail && byCh.get(detail.id)
  const pending = chapters.filter(c => !fresh(c))

  return <div className="ai-body">
    <div className="row wrap">
      {busy ? <button onClick={() => abort.current?.abort()}>■ Parar</button>
        : <button className="primary" disabled={!pending.length} onClick={() => run(pending)}>{!pending.length ? 'Tudo analisado' : pending.length === chapters.length ? 'Analisar todos' : `Analisar ${pending.length} pendente(s)`}</button>}
      {detail && <button onClick={() => setOpen(null)}>← Todos os capítulos</button>}
      {detail && !busy && <button onClick={() => confirm(`Analisar "${detail.title}" do zero? As notas, os problemas e as justificativas deste capítulo serão substituídos quando a nova análise terminar.`) && run([detail], true)} title="Ignora o histórico deste capítulo">Analisar do zero</button>}
    </div>
    <div className="ai-scroll">
      {window.tinteiroNative?.mcpConfig && <details className="ai-item"><summary>Conectar ao Claude ou Antigravity (MCP)</summary>
        <small className="muted">Conecte uma vez e peça por lá: "analise os capítulos pendentes do Tinteiro". As notas aparecem aqui sozinhas, sem copiar e colar. Também dá para pedir mudanças no texto ("no capítulo 3, troque…"): a versão anterior fica em Versões, no painel da direita, até 10 backups por capítulo. Num programa que gera imagens, como o Antigravity, peça: "crie as fotos dos lugares e objetos sem foto e grave no Tinteiro". O Tinteiro precisa estar aberto, com o livro.<br />Claude Code: cole o comando no terminal. Antigravity e Claude Desktop: cole o JSON no arquivo de configuração de servidores MCP e reinicie o programa.</small>
        <div className="row wrap"><button onClick={() => copyMcp(true)}>Copiar comando do Claude Code</button><button onClick={() => copyMcp(false)}>Copiar JSON (Antigravity / Claude Desktop)</button></div>
      </details>}
      <details className="ai-item"><summary>Analisar pelo Claude, sem a IA local</summary>
        <small className="muted">Toque em 📋 no capítulo para copiar o pedido, cole numa conversa com o Claude e cole aqui o bloco da resposta. As métricas anti-IA o app mede sozinho.</small>
        <textarea rows={3} value={paste} onChange={e => setPaste(e.target.value)} aria-label="Colar análise do Claude" placeholder='Cole aqui a resposta do Claude ({"tinteiro":"analise", …})' />
        <button disabled={!paste.trim()} onClick={importPaste}>Gravar análise</button>
      </details>
      {busy && <p className="muted" aria-live="polite">{busy} (cada parte leva cerca de um minuto)</p>}
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      {!detail && <>
        <p className="muted">Lê cada capítulo, mede os vícios do revisor anti-IA e dá nota a cada critério de prosa, com os problemas e as inconsistências encontrados. Não altera o texto.</p>
        {chapters.length === 0 && <p className="muted">Nenhum capítulo com cenas no Manuscrito.</p>}
        <table className="ai-table">
          <thead><tr><th>Capítulo</th><th title="Média entre prosa e anti-IA">Geral</th><th title="Média das notas da IA">Prosa</th><th title="Vícios medidos pelo app">Anti-IA</th><th /></tr></thead>
          <tbody>{chapters.map(ch => {
            const r = byCh.get(ch.id)
            return <tr key={ch.id}>
              <td><button className="linkish" onClick={() => setOpen(ch.id)} disabled={!r}>{ch.title}</button>{r && !fresh(ch) && <small className="muted"> (mudou)</small>}</td>
              <td style={{ color: r ? color(geral(r)) : undefined }}>{r ? <b>{f1(geral(r))}</b> : '—'}</td>
              <td style={{ color: r ? color(overall(r)) : undefined }}>{r ? f1(overall(r)) : '—'}</td>
              <td style={{ color: r ? color(hygiene(r.metrics)) : undefined }}>{r ? f1(hygiene(r.metrics)) : '—'}</td>
              <td><button disabled={!!busy} onClick={() => run([ch])} title="Analisar este capítulo">↻</button> <button onClick={() => copyPrompt(ch)} title="Copiar pedido de análise para o Claude">📋</button></td>
            </tr>
          })}</tbody>
        </table>
      </>}
      {detail && a && <>
        <h3>{detail.title}</h3>
        <p className="muted">{a.words.toLocaleString('pt-BR')} palavras · analisado em {new Date(a.at).toLocaleString('pt-BR')}{!fresh(detail) && ' · o texto mudou depois disso'}</p>
        <p><b style={{ fontSize: 22, color: color(geral(a)) }}>{f1(geral(a))}</b> geral · <b style={{ color: color(overall(a)) }}>{f1(overall(a))}</b> prosa · <b style={{ color: color(hygiene(a.metrics)) }}>{f1(hygiene(a.metrics))}</b> anti-IA</p>

        {nJust(a) > 0 && <button className="primary" disabled={!!busy} onClick={() => runReverify(detail, a)}>Reverificar {nJust(a)} justificado(s)</button>}
        <h4>Notas por critério</h4>
        {[...KEYS].sort((x, y) => a.notas[x].nota - a.notas[y].nota).map(k => <details key={k} className="ai-item">
          <summary><b style={{ color: color(a.notas[k].nota) }}>{f1(a.notas[k].nota)}</b> {CRITERIA[k][0]}<Progress value={a.notas[k].nota} max={10} /></summary>
          <small className="muted">{CRITERIA[k][1]}</small>
          <ul>{a.notas[k].motivos.map((m, i) => <li key={i}>{m}</li>)}</ul>
          {a.notas[k].itens?.some(l => l.length) && <div><b>Para subir:</b><ul>{a.notas[k].itens!.flatMap((l, i) => l.map((it, j) => <li key={i + '-' + j} style={it.feito ? { opacity: 0.6 } : undefined}>
            {a.notas[k].itens!.length > 1 ? `Parte ${i + 1}: ` : ''}{it.feito ? <s>{it.t}</s> : it.t} <small className="muted">{it.feito ? '✓ ' : ''}+{f1(it.custo)}</small>
            {(!it.feito || it.justificativa) && <details open={!!it.justificativa}><summary><small>Justificar</small></summary>
              <LazyText value={it.justificativa || ''} rows={2} placeholder="Por que isto não deve entrar? Ex.: contraria o guia da casa (um cheiro por cena)." onCommit={v => saveJustItem(detail, k, i, j, v)} />
            </details>}
            {it.veredito && <div role="status" style={{ color: it.veredito.aceita ? 'var(--ok, #2e7d32)' : 'var(--danger)' }}><b>{it.veredito.aceita ? '✓ Justificativa aceita' : '✗ Justificativa recusada'}:</b> {it.veredito.resposta}</div>}
          </li>))}</ul></div>}
        </details>)}

        <h4>Revisor anti-IA (medido no texto)</h4>
        {a.metrics.map(m => <details key={m.key} className="ai-item">
          <summary style={{ color: over(m) && !m.justificativa?.trim() ? 'var(--danger)' : undefined }}>{!over(m) ? '✓' : m.justificativa?.trim() ? '✓ justificado ·' : '✗'} {m.label}: <b>{String(m.value).replace('.', ',')}</b> <small className="muted">{m.unit}, limite {String(m.limit).replace('.', ',')}</small></summary>
          <small className="muted">{m.hint}</small>
          {(over(m) || m.justificativa) && <details open={!!m.justificativa}><summary><small>Justificar</small></summary>
            <LazyText value={m.justificativa || ''} rows={2} placeholder="Por que aqui passar do limite é intencional? Com justificativa, conta como dentro do limite na nota anti-IA." onCommit={v => saveJustMetric(detail, m.key, v)} />
          </details>}
          {m.examples.length > 0 && <ul>{m.examples.map((e, i) => <li key={i}><button className="linkish" onClick={() => ws.openSearch(e.replace(/^…|…$/g, '').slice(30, 70).trim())}>{e}</button></li>)}</ul>}
        </details>)}

        {!!a.fichas?.length && <details className="ai-item"><summary>Fichas criadas ou preenchidas ao ler ({a.fichas.length})</summary><ul>{a.fichas.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
        <h4>Problemas e inconsistências ({a.problemas.length})</h4>
        {a.problemas.length === 0 && <p className="muted">Nenhum apontado.</p>}
        {a.problemas.map((p, i) => <div key={i} className="ai-item" style={p.veredito?.aceita ? { opacity: 0.6 } : undefined}>
          <b>{p.tipo}</b>: {p.veredito?.aceita ? <s>{p.problema}</s> : p.problema}
          {p.trecho && <div><button className="linkish" title="Achar no texto" onClick={() => ws.openSearch(p.trecho.slice(0, 60))}>“{p.trecho}”</button></div>}
          {p.sugestao && <small className="muted">Sugestão: {p.sugestao}</small>}
          <details open={!!p.justificativa}>
            <summary><small>Justificar</small></summary>
            <LazyText value={p.justificativa || ''} rows={2} placeholder="Por que isto não é um problema? Ex.: é intencional, o instrutor é cruel de propósito." onCommit={v => saveJust(detail, i, v)} />
          </details>
          {p.veredito && <div role="status" style={{ color: p.veredito.aceita ? 'var(--ok, #2e7d32)' : 'var(--danger)' }}><b>{p.veredito.aceita ? '✓ Justificativa aceita' : '✗ Justificativa recusada'}:</b> {p.veredito.resposta}</div>}
        </div>)}
      </>}
    </div>
  </div>
}
