import { createContext, useContext } from 'react'
import type { Editor } from '@tiptap/react'
import type { BNode, Project } from './db'

export type FolderView = 'corkboard' | 'outliner' | 'scrivenings' | 'kanban'
export type PanelTab = 'info' | 'ia' | 'versoes' | 'notas'
export type AiTab = 'chat' | 'fichas' | 'capitulos' | 'regras'
export type Tool = null | 'home' | 'timeline' | 'relations' | 'stats' | 'compile' | 'search' | 'names' | 'settings' | 'backups' | 'grid' | 'structure' | 'style'
export const PANE_TOOLS: Tool[] = ['home', 'timeline', 'relations', 'stats', 'grid', 'structure', 'style']

export interface WS {
  project: Project
  nodes: BNode[]
  byId: Map<string, BNode>
  selectedId: string | null
  select: (id: string | null) => void
  folderView: FolderView
  setFolderView: (v: FolderView) => void
  tool: Tool
  setTool: (t: Tool) => void
  composition: boolean
  setComposition: (b: boolean) => void
  addNode: (parentId: string, kind: BNode['kind'], extra?: Partial<BNode>) => Promise<string>
  trashNode: (id: string) => Promise<void>
  recordWords: () => void
  openSearch: (q: string) => void
  /** Abre o painel da direita numa aba. */
  openPanel: (tab: PanelTab, ai?: AiTab) => void
  /** Espaço na barra do topo para os botões do editor aberto. */
  topSlot: HTMLElement | null
  searchQuery: string
  /** Editor da cena aberta (o painel de IA lê a seleção dele; nunca escreve). */
  editorRef: { current: Editor | null }
}

export const WSContext = createContext<WS | null>(null)
export const useWS = () => {
  const w = useContext(WSContext)
  if (!w) throw new Error('WS context missing')
  return w
}
