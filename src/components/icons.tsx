import { BookMarked, BookOpen, Castle, Church, FileText, Folder, Globe, KeyRound, Languages, Library, Map as MapIcon, Notebook, PawPrint, Scroll, Shield, Sparkles, Trash2, User, Users, UsersRound, type LucideIcon } from 'lucide-react'
import type { BNode, RootRole } from '../lib/db'

const ROOT: Record<RootRole, LucideIcon> = { manuscript: BookOpen, characters: Users, world: Globe, timeline: Notebook, research: Library, notes: Notebook, trash: Trash2 }
/** Ícone de cada modelo de ficha do Mundo (chaves de WORLD_TEMPLATES). */
const WORLD: Record<string, LucideIcon> = { location: Castle, culture: UsersRound, religion: Church, magic: Sparkles, organization: Shield, creature: PawPrint, item: KeyRound, language: Languages, event: Scroll, lore: BookMarked }

export function NodeIcon({ n, size = 16 }: { n: Pick<BNode, 'kind' | 'role' | 'template'>; size?: number }) {
  const I = n.kind === 'root' ? ROOT[n.role!] : n.kind === 'folder' ? Folder : n.kind === 'character' ? User : n.kind === 'world' ? WORLD[n.template] || BookMarked : n.kind === 'map' ? MapIcon : n.kind === 'text' ? FileText : Notebook
  return <I size={size} aria-hidden />
}

/** Foto redonda da ficha; sem foto, a inicial do nome. */
export function Avatar({ n }: { n: Pick<BNode, 'image' | 'title'> }) {
  return n.image ? <img className="bn-thumb" src={n.image} alt="" /> : <span className="bn-thumb letter" aria-hidden>{n.title.trim()[0]?.toUpperCase() || '?'}</span>
}
