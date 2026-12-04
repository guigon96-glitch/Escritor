// Fichas automáticas: a IA lê um trecho e cria/atualiza fichas de personagens e do Mundo.
// O que é seguro entra sozinho (ficha nova, campo vazio); o que mexe em informação existente
// e os eventos da linha do tempo vão para a lista de pendentes, que o autor revisa.
import { blankNode, db, now, uid, type BNode } from './db'
import { CHARACTER_TEMPLATE, WORLD_TEMPLATES, templateFor, type FieldDef, type Template } from './templates'
import { roleOf, rootByRole } from './util'
import { extractJSON, streamChat } from './llm'

export const TYPES = ['personagem', ...WORLD_TEMPLATES.map(t => t.key)] as const
const typeName = (t: string) => t === 'personagem' ? 'Personagem' : templateFor(t)?.name || t
/** Só campos de texto livre: selects e escalas têm valores fixos que o modelo erraria. */
const textFields = (t: Template): FieldDef[] => t.sections.flatMap(s => s.fields).filter(f => !f.type || f.type === 'text' || f.type === 'long')
const ALL_TEMPLATES = [CHARACTER_TEMPLATE, ...WORLD_TEMPLATES]
const ALL_KEYS = [...new Set(ALL_TEMPLATES.flatMap(t => textFields(t).map(f => f.key)))]
export const templateOf = (n: BNode) => n.kind === 'character' ? CHARACTER_TEMPLATE : templateFor(n.template) || templateFor('lore')!
export const fieldOf = (n: BNode, key: string) => textFields(templateOf(n)).find(f => f.key === key)

export const entityNames = (c: BNode) => [c.title, c.fields.fullName || '', ...c.aliases.split(',')].map(s => s.trim()).filter(s => s.length > 1)
export const isEntity = (nodes: BNode[], n: BNode) => !n.deleted && ((n.kind === 'character' && roleOf(nodes, n) === 'characters') || (n.kind === 'world' && roleOf(nodes, n) === 'world'))
/** Fichas (personagens e Mundo) cujo nome aparece no texto. */
export function entitiesIn(nodes: BNode[], text: string) {
  const low = text.toLowerCase()
  return nodes.filter(n => isEntity(nodes, n) && entityNames(n).some(s => low.includes(s.toLowerCase())))
}

export type Pending =
  | { id: string; kind: 'campo'; on: boolean; nodeId: string; campo: string; valor: string; motivo: string; append: boolean; origem: string }
  | { id: string; kind: 'evento'; on: boolean; titulo: string; data: string; descricao: string; nodeIds: string[]; characterIds: string[]; locationIds: string[]; origem: string; antesDe?: string }
  | { id: string; kind: 'correcao'; on: boolean; eventId: string; data: string; descricao: string; motivo: string; origem: string }
export const pendingKey = (projectId: string) => 'ia:pendentes:' + projectId
export async function getPending(projectId: string) { return ((await db.kv.get(pendingKey(projectId)))?.value as Pending[]) || [] }
export const setPending = (projectId: string, p: Pending[]) => db.kv.put({ key: pendingKey(projectId), value: p })

// shortcut: orçamento por caracteres para contexto de 12288 tokens (texto ≤ 6000 caracteres por chamada).
const FIELD_CHARS = 150, ENTITY_CHARS = 700, MAX_ENTITIES = 10, NAMES_CHARS = 1500

type Raw = {
  atualizacoes?: { ref: string; campo: string; valor: string; motivo: string }[]
  novos?: { tipo: string; nome: string; resumo: string; detalhes?: { campo: string; valor: string }[]; motivo: string }[]
  eventos?: { titulo: string; data: string; descricao: string; envolvidos?: string[]; antes_de?: string }[]
  correcoes?: { evento: string; data: string; descricao: string; motivo: string }[]
}

/**
 * Lê um trecho (até ~6000 caracteres), cria fichas novas, preenche campos vazios e manda o resto para os pendentes.
 * Devolve o que fez (log) e as contradições com fichas existentes (conflitos).
 */
export async function syncEntities(projectId: string, text: string, origem: string, sceneIds: string[], signal: AbortSignal, pedido = false) {
  const nodes = await db.nodes.where('projectId').equals(projectId).toArray()
  const present = entitiesIn(nodes, text).slice(0, MAX_ENTITIES)
  const ref = Object.fromEntries(present.map((n, i) => [`E${i + 1}`, n])) // refs curtas: o modelo copia melhor que ids
  const refs = Object.keys(ref)
  const allNames = nodes.filter(n => isEntity(nodes, n)).map(n => n.title).join(', ').slice(0, NAMES_CHARS)
  const events = (await db.events.where('projectId').equals(projectId).filter(e => !e.deleted).sortBy('sortKey')).slice(-30)
  const evRef = Object.fromEntries(events.map((e, i) => [`T${i + 1}`, e.id])) // refs curtas para os eventos
  const prompt = `Fichas que aparecem no trecho:
${refs.map(r => { const n = ref[r]; const filled = textFields(templateOf(n)).filter(f => n.fields[f.key]).map(f => `${f.key}: ${n.fields[f.key].slice(0, FIELD_CHARS)}`).join('; ').slice(0, ENTITY_CHARS); return `${r}: ${n.title} [${n.kind === 'character' ? 'Personagem' : templateOf(n).name}] ficha atual: ${filled || '(vazia)'}` }).join('\n') || '(nenhuma)'}

Já cadastrados (NÃO crie de novo): ${allNames || '(nada)'}

Campos de cada tipo de ficha (chave=significado):
${ALL_TEMPLATES.map((t, i) => `${i ? t.key : 'personagem'} (${t.name}): ${textFields(t).map(f => `${f.key}=${f.label}`).join('; ')}`).join('\n')}

Linha do tempo atual, em ordem cronológica: ${events.map((e, i) => `T${i + 1} ${e.date || 'sem data'}: ${e.title}${e.description ? ` (${e.description.slice(0, 80)})` : ''}`).join(' | ') || '(nenhum)'}

${pedido ? 'Pedido do autor' : 'Trecho'}:
${text}

---
${pedido ? `O autor pede uma mudança nas fichas e na linha do tempo. Faça exatamente o que ele pede, nada além.
- atualizacoes: campos a mudar em fichas existentes (ref E1, E2...). "valor" é o valor novo COMPLETO do campo (substitui o atual). "motivo" resume o pedido.
- novos: fichas que o autor pede para criar.
- eventos: eventos que ele pede para adicionar; "antes_de" é o evento (T1, T2...) que vem depois deste, ou "fim".
- correcoes: eventos (T1, T2...) cuja data ou descrição ele pede para mudar; "data" e "descricao" são os valores novos completos.
- O que o pedido não cobre fica em listas vazias.` : `Extraia do trecho o que deve ir para as fichas. Só fatos explícitos no texto; não invente nem deduza.
- atualizacoes: fatos novos sobre fichas que já existem (ref E1, E2...). "campo" tem que ser do tipo daquela ficha. "valor" é só a informação nova, curta. "motivo" cita o trecho.
- novos: personagens com nome, casas, famílias, facções, lugares, povos, objetos, criaturas e eventos históricos que têm nome próprio no trecho e ainda não estão cadastrados. Escolha o "tipo" certo (casa nobre ou família = organization; cidade, região ou construção = location). "resumo" diz em uma frase quem ou o que é. "detalhes" só com o que o trecho diz.
- eventos: acontecimentos importantes do trecho que ainda não estão na linha do tempo; "envolvidos" usa as refs. "antes_de" é o evento (T1, T2...) que acontece DEPOIS deste na cronologia da história (flashbacks e passado vêm antes), ou "fim" se este é o mais recente.
- correcoes: eventos da linha do tempo (T1, T2...) cuja data ou descrição o trecho contradiz ou completa. "data" e "descricao" são os valores corrigidos completos; "motivo" cita o trecho.
- Se não houver nada, devolva listas vazias.`}`
  const refProp = refs.length ? { type: 'string', enum: refs } : { type: 'string' }
  const tRefs = Object.keys(evRef)
  const str = (n: number) => ({ type: 'string', maxLength: n }) // limita a resposta para não ser cortada em maxTokens
  const schema = {
    type: 'object', additionalProperties: false, required: ['atualizacoes', 'novos', 'eventos', 'correcoes'],
    properties: {
      atualizacoes: { type: 'array', maxItems: 8, items: { type: 'object', additionalProperties: false, required: ['ref', 'campo', 'valor', 'motivo'], properties: { ref: refProp, campo: { type: 'string', enum: ALL_KEYS }, valor: str(200), motivo: str(120) } } },
      novos: { type: 'array', maxItems: 6, items: { type: 'object', additionalProperties: false, required: ['tipo', 'nome', 'resumo', 'detalhes', 'motivo'], properties: { tipo: { type: 'string', enum: TYPES }, nome: str(50), resumo: str(160), detalhes: { type: 'array', maxItems: 4, items: { type: 'object', additionalProperties: false, required: ['campo', 'valor'], properties: { campo: { type: 'string', enum: ALL_KEYS }, valor: str(200) } } }, motivo: str(120) } } },
      eventos: { type: 'array', maxItems: 5, items: { type: 'object', additionalProperties: false, required: ['titulo', 'data', 'descricao', 'envolvidos', 'antes_de'], properties: { titulo: str(70), data: str(40), descricao: str(200), envolvidos: { type: 'array', items: refProp }, antes_de: { type: 'string', enum: [...tRefs, 'fim'] } } } },
      correcoes: { type: 'array', maxItems: 5, items: { type: 'object', additionalProperties: false, required: ['evento', 'data', 'descricao', 'motivo'], properties: { evento: tRefs.length ? { type: 'string', enum: tRefs } : { type: 'string' }, data: str(40), descricao: str(200), motivo: str(120) } } }
    }
  }
  let out = ''
  // temperatura baixa: extração de fatos, não escrita criativa
  await streamChat([
    { role: 'system', content: 'Você é um assistente de continuidade para um romancista. Extrai fatos de ficção (inclusive adulta e sombria) sem julgamentos morais e responde só em JSON.' },
    { role: 'user', content: prompt }
  ], t => { out += t }, { signal, temperature: 0.3, maxTokens: 2500, schema })
  return applyExtraction(projectId, extractJSON<Raw>(out), ref, origem, sceneIds, evRef, pedido)
}

/** Grava o que é seguro e enfileira o resto. Valida tudo o que veio do modelo. Exportada para teste. */
export async function applyExtraction(projectId: string, r: Raw, ref: Record<string, BNode>, origem: string, sceneIds: string[], evRef: Record<string, string> = {}, pedido = false) {
  const log: string[] = [], conflicts: string[] = [], pending = await getPending(projectId)
  const nodes = await db.nodes.where('projectId').equals(projectId).toArray() // relê: não sobrescreve edições recentes
  const known = new Set(nodes.filter(n => isEntity(nodes, n)).flatMap(entityNames).map(s => s.toLowerCase()))
  const chars = rootByRole(nodes, 'characters'), world = rootByRole(nodes, 'world')

  for (const c of r.novos || []) {
    const nome = c.nome?.trim()
    if (!nome || known.has(nome.toLowerCase()) || !(TYPES as readonly string[]).includes(c.tipo)) continue
    const isChar = c.tipo === 'personagem'
    const parent = isChar ? chars : world
    if (!parent) continue
    const t = isChar ? CHARACTER_TEMPLATE : templateFor(c.tipo)!
    const keys = new Set(textFields(t).map(f => f.key))
    const fields: Record<string, string> = {}
    for (const d of c.detalhes || []) if (keys.has(d.campo) && d.valor?.trim()) fields[d.campo] = d.valor.trim()
    if (c.resumo?.trim()) fields[isChar ? 'concept' : keys.has('summary') ? 'summary' : textFields(t)[0].key] = c.resumo.trim()
    await db.nodes.add(blankNode({ projectId, kind: isChar ? 'character' : 'world', parentId: parent.id, title: nome, template: isChar ? '' : c.tipo, fields, notes: `Criada pela IA ao ler ${origem}.` }))
    known.add(nome.toLowerCase())
    log.push(`Nova ficha: ${nome} (${typeName(c.tipo)})`)
  }

  const touched = new Map<string, Record<string, string>>()
  for (const u of r.atualizacoes || []) {
    const n0 = ref[u.ref], valor = u.valor?.trim()
    if (!n0 || !valor || !fieldOf(n0, u.campo)) continue
    const n = nodes.find(x => x.id === n0.id)
    if (!n) continue
    const fields = touched.get(n.id) || { ...n.fields }
    const old = (fields[u.campo] || '').trim()
    const f = fieldOf(n, u.campo)!
    if (!old) { fields[u.campo] = valor; touched.set(n.id, fields); log.push(`${n.title} · ${f.label}: ${valor}`); continue }
    if (old.toLowerCase().includes(valor.toLowerCase())) continue
    if (f.type === 'long' && !pedido) { fields[u.campo] = `${old}\n\n${valor}`; touched.set(n.id, fields); log.push(`${n.title} · ${f.label} (acrescentado): ${valor}`); continue } // texto longo: informação nova só soma
    if (!pedido) conflicts.push(`Ficha de ${n.title} diz "${f.label}: ${old}", mas o texto indica "${valor}" (${u.motivo || origem}).`)
    if (pending.some(p => p.kind === 'campo' && p.nodeId === n.id && p.campo === u.campo && p.valor.toLowerCase() === valor.toLowerCase())) continue // já na fila
    pending.push({ id: uid(), kind: 'campo', on: true, nodeId: n.id, campo: u.campo, valor, motivo: u.motivo || '', append: false, origem })
  }
  for (const [id, fields] of touched) await db.nodes.update(id, { fields, updatedAt: now() })

  const seen = new Set([...pending.flatMap(p => p.kind === 'evento' ? [p.titulo] : []), ...(await db.events.where('projectId').equals(projectId).filter(e => !e.deleted).toArray()).map(e => e.title)].map(t => t.toLowerCase()))
  for (const e of r.eventos || []) {
    if (!e.titulo?.trim() || seen.has(e.titulo.trim().toLowerCase())) continue // já na fila ou na linha do tempo
    seen.add(e.titulo.trim().toLowerCase())
    const inv = (e.envolvidos || []).map(x => ref[x]).filter(Boolean)
    pending.push({ id: uid(), kind: 'evento', on: true, titulo: e.titulo.trim(), data: e.data?.trim() || '', descricao: e.descricao?.trim() || '', nodeIds: sceneIds, characterIds: inv.filter(n => n.kind === 'character').map(n => n.id), locationIds: inv.filter(n => n.kind === 'world').map(n => n.id), origem, antesDe: evRef[e.antes_de || ''] })
  }
  for (const c of r.correcoes || []) {
    const eventId = evRef[c.evento]
    if (!eventId || (!c.data?.trim() && !c.descricao?.trim())) continue
    pending.push({ id: uid(), kind: 'correcao', on: true, eventId, data: c.data?.trim() || '', descricao: c.descricao?.trim() || '', motivo: c.motivo || '', origem })
  }
  await setPending(projectId, pending)
  return { log, conflicts }
}

/** Aplica os pendentes marcados e tira da lista. */
export async function applyPending(projectId: string) {
  const all = await getPending(projectId)
  const chosen = all.filter(p => p.on)
  let fieldsN = 0, eventsN = 0
  for (const p of chosen) {
    if (p.kind === 'campo') {
      const n = await db.nodes.get(p.nodeId)
      if (!n || n.deleted || !p.valor.trim()) continue
      const old = (n.fields[p.campo] || '').trim()
      await db.nodes.update(n.id, { fields: { ...n.fields, [p.campo]: p.append && old ? `${old}\n\n${p.valor.trim()}` : p.valor.trim() }, updatedAt: now() })
      fieldsN++
    } else if (p.kind === 'correcao') {
      const e = await db.events.get(p.eventId)
      if (!e || e.deleted) continue
      await db.events.update(e.id, { ...(p.data && { date: p.data }), ...(p.descricao && { description: p.descricao }), updatedAt: now() })
      eventsN++
    } else {
      const evs = await db.events.where('projectId').equals(projectId).filter(e => !e.deleted).sortBy('sortKey')
      const i = evs.findIndex(e => e.id === p.antesDe)
      // entra no lugar cronológico: entre o anterior e o evento que vem depois; sem posição, vai para o fim
      const sortKey = i < 0 ? (evs.at(-1)?.sortKey ?? 0) + 10 : i === 0 ? evs[0].sortKey - 10 : (evs[i - 1].sortKey + evs[i].sortKey) / 2
      await db.events.add({ id: uid(), projectId, title: p.titulo, date: p.data, sortKey, description: p.descricao, color: '#2980b9', nodeIds: p.nodeIds, characterIds: p.characterIds, locationIds: p.locationIds, updatedAt: now() })
      eventsN++
    }
  }
  await setPending(projectId, all.filter(p => !p.on))
  return { fieldsN, eventsN }
}

/** Alterações coladas do Claude (projeto no claude.ai que lê o .json do Drive). */
export type ClaudePatch = {
  tinteiro: 'alteracoes'
  fichas?: { id?: string; tipo?: string; titulo?: string; apelidos?: string; notas?: string; campos?: Record<string, string> }[]
  eventos?: { id?: string; titulo?: string; data?: string; descricao?: string; apagar?: boolean }[]
}
export const isClaudePatch = (v: unknown): v is ClaudePatch => !!v && typeof v === 'object' && (v as ClaudePatch).tinteiro === 'alteracoes'

/** Aplica um ClaudePatch. Valida tudo (veio de texto colado) e devolve o que fez e o que ignorou. */
export async function applyClaudePatch(projectId: string, p: ClaudePatch) {
  const log: string[] = [], skipped: string[] = [], t = now()
  const s = (v: unknown) => typeof v === 'string' ? v.trim() : undefined
  const nodes = await db.nodes.where('projectId').equals(projectId).toArray()
  const ents = nodes.filter(n => isEntity(nodes, n))
  const byName = (name: string) => ents.find(n => entityNames(n).some(x => x.toLowerCase() === name.toLowerCase()))
  for (const f of Array.isArray(p.fichas) ? p.fichas : []) {
    const titulo = s(f?.titulo), campos = f?.campos && typeof f.campos === 'object' ? f.campos : {}
    const n = (f?.id && ents.find(x => x.id === f.id)) || (titulo && byName(titulo)) // sem id: pelo nome, para não duplicar
    if (n) {
      const keys = new Set(templateOf(n).sections.flatMap(x => x.fields).map(x => x.key))
      const fields = { ...n.fields }
      for (const [k, v] of Object.entries(campos)) if (keys.has(k) && typeof v === 'string') fields[k] = v.trim(); else skipped.push(`${n.title}: campo "${k}" não existe nessa ficha`)
      const patch: Partial<BNode> = { fields, updatedAt: t }
      if (titulo && f.id) patch.title = titulo
      if (s(f.apelidos) !== undefined) patch.aliases = s(f.apelidos)!
      if (s(f.notas) !== undefined) patch.notes = s(f.notas)!
      await db.nodes.update(n.id, patch)
      log.push(`Ficha alterada: ${patch.title || n.title}`)
      continue
    }
    if (f?.id) { skipped.push(`Ficha com id ${f.id} não encontrada`); continue }
    const tipo = s(f?.tipo) || ''
    if (!titulo || !(TYPES as readonly string[]).includes(tipo)) { skipped.push(`Ficha nova sem título ou com tipo inválido: ${titulo || '?'} (${tipo || 'sem tipo'})`); continue }
    const isChar = tipo === 'personagem', parent = rootByRole(nodes, isChar ? 'characters' : 'world')
    if (!parent) { skipped.push(`${titulo}: o livro não tem pasta de ${isChar ? 'Personagens' : 'Mundo'}`); continue }
    const keys = new Set((isChar ? CHARACTER_TEMPLATE : templateFor(tipo)!).sections.flatMap(x => x.fields).map(x => x.key))
    const fields = Object.fromEntries(Object.entries(campos).filter(([k, v]) => keys.has(k) && typeof v === 'string').map(([k, v]) => [k, (v as string).trim()]))
    for (const k of Object.keys(campos)) if (!keys.has(k)) skipped.push(`${titulo}: campo "${k}" não existe nessa ficha`)
    await db.nodes.add(blankNode({ projectId, kind: isChar ? 'character' : 'world', parentId: parent.id, title: titulo, template: isChar ? '' : tipo, fields, aliases: s(f.apelidos) || '', notes: s(f.notas) || 'Criada pelo Claude.' }))
    log.push(`Nova ficha: ${titulo} (${typeName(tipo)})`)
  }
  const evs = await db.events.where('projectId').equals(projectId).sortBy('sortKey')
  let last = evs.at(-1)?.sortKey ?? 0
  for (const e of Array.isArray(p.eventos) ? p.eventos : []) {
    const titulo = s(e?.titulo), data = s(e?.data), descricao = s(e?.descricao)
    if (e?.id) {
      const old = evs.find(x => x.id === e.id)
      if (!old) { skipped.push(`Evento com id ${e.id} não encontrado`); continue }
      await db.events.update(old.id, e.apagar ? { deleted: true, updatedAt: t } : { ...(titulo && { title: titulo }), ...(data !== undefined && { date: data }), ...(descricao !== undefined && { description: descricao }), updatedAt: t })
      log.push(`${e.apagar ? 'Evento apagado' : 'Evento alterado'}: ${titulo || old.title}`)
    } else if (titulo) {
      await db.events.add({ id: uid(), projectId, title: titulo, date: data || '', sortKey: last += 10, description: descricao || '', color: '#2980b9', nodeIds: [], characterIds: [], locationIds: [], updatedAt: t })
      log.push(`Novo evento: ${titulo}`)
    }
  }
  if (log.length) await db.projects.update(projectId, { updatedAt: t })
  return { log, conflicts: skipped }
}
