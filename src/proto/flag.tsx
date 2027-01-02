import type { ReactNode } from 'react'
import { BookOpen, FileText, Folder, Globe, Library, MapPin, Microscope, StickyNote, Trash2, User, Users, Map as MapIcon, ScrollText } from 'lucide-react'

/** Protótipo de layout: só liga com ?layout=a|b|c no endereço. Sem isso, o aplicativo fica como está. */
export const LAYOUT = new URLSearchParams(location.search).get('layout') as 'a' | 'b' | 'c' | null

const M: Record<string, typeof User> = { '📖': BookOpen, '👥': Users, '🌍': Globe, '🕰': ScrollText, '🔬': Microscope, '🗒': StickyNote, '🗑': Trash2, '📑': Library, '📁': Folder, '👤': User, '🗺': MapIcon, '📎': FileText, '📄': FileText, '📍': MapPin, '🏰': MapPin }
export function protoIcon(emoji: string): ReactNode {
  const I = M[emoji] || Globe
  return <I size={16} strokeWidth={1.75} aria-hidden />
}
