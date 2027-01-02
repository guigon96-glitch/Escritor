import { BookOpen, ChartColumn, Cloud, CloudAlert, CloudCheck, Ellipsis, Feather, Globe, Library, Map as MapIcon, RefreshCw, Settings, Users, type LucideIcon } from 'lucide-react'

export type Section = 'home' | 'write' | 'people' | 'world' | 'plan' | 'analyse'
export type SyncState = 'off' | 'idle' | 'syncing' | 'error' | 'login'
export const SYNC: Record<SyncState, [LucideIcon, string, string]> = {
  off: [Cloud, 'Drive', 'Conectar ao Google Drive'], idle: [CloudCheck, 'Salvo', 'Sincronizado com o Drive'], syncing: [RefreshCw, 'Enviando', 'Sincronizando…'],
  error: [CloudAlert, 'Erro', 'Erro ao sincronizar. Toque para tentar de novo'], login: [CloudAlert, 'Entrar', 'Entrar no Google para sincronizar']
}

/** Menu principal: à esquerda no computador, embaixo no tablet e no celular (onde o resto fica em "Mais"). */
export default function Rail({ section, go, consulta, onConsulta, sync, lastSync, onSync, onSettings, onMore }: {
  section: Section; go: (s: Section, at: DOMRect) => void; consulta: boolean; onConsulta: () => void
  sync: SyncState; lastSync?: number; onSync: () => void; onSettings: () => void; onMore: (at: DOMRect) => void
}) {
  const item = (I: LucideIcon, label: string, on: boolean, onClick: (at: DOMRect) => void, cls = '', title?: string) =>
    <button className={(on ? 'on ' : '') + cls} aria-current={on ? 'page' : undefined} title={title} onClick={e => onClick(e.currentTarget.getBoundingClientRect())}><I size={20} aria-hidden />{label}</button>
  const sec = (s: Section, I: LucideIcon, label: string, title?: string) => item(I, label, section === s, at => go(s, at), '', title)
  const [SyncIcon, syncShort, syncLong] = SYNC[sync]
  return <nav className="rail" aria-label="Principal">
    {item(Feather, 'Livro', section === 'home', at => go('home', at), 'wide-only logo', 'Painel do livro')}
    {sec('write', BookOpen, 'Escrever')}
    {sec('people', Users, 'Pessoas', 'Personagens')}
    {sec('world', Globe, 'Mundo')}
    {sec('plan', MapIcon, 'Planejar')}
    {sec('analyse', ChartColumn, 'Analisar')}
    {item(Library, 'Consulta', consulta, onConsulta, 'wide-only', 'Navegador de consulta ao lado do texto')}
    <span className="grow wide-only" />
    {item(SyncIcon, syncShort, false, onSync, 'wide-only sync ' + sync, syncLong + (lastSync ? '. Última: ' + new Date(lastSync).toLocaleString('pt-BR') : ''))}
    {item(Settings, 'Ajustes', false, onSettings, 'wide-only')}
    {item(Ellipsis, 'Mais', false, onMore, 'narrow-only')}
  </nav>
}
