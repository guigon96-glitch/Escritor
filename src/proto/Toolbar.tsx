import { useState } from 'react'
import type { Editor } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import { AlignCenter, Asterisk, Bold, Focus, Highlighter, Italic, Maximize2, MoreHorizontal, Quote, Redo2, Search, Strikethrough, Underline, Undo2 } from 'lucide-react'
import { Menu } from '../components/ui'

type P = { editor: Editor; blockType: string; separator: string; onFind: () => void; onSplit: () => void; onFocusPara: () => void; focusPara: boolean; onZen: () => void; size: (d: number) => void }
const S = 18
const Btn = ({ on, t, c, children }: { on?: boolean; t: string; c: () => void; children: React.ReactNode }) =>
  <button className={on ? 'on' : ''} title={t} aria-label={t} onMouseDown={e => e.preventDefault()} onClick={c}>{children}</button>

function Marks({ editor }: { editor: Editor }) {
  const c = () => editor.chain().focus()
  return <>
    <Btn t="Negrito (Ctrl+B)" on={editor.isActive('bold')} c={() => c().toggleBold().run()}><Bold size={S} /></Btn>
    <Btn t="Itálico (Ctrl+I)" on={editor.isActive('italic')} c={() => c().toggleItalic().run()}><Italic size={S} /></Btn>
    <Btn t="Sublinhado (Ctrl+U)" on={editor.isActive('underline')} c={() => c().toggleUnderline().run()}><Underline size={S} /></Btn>
    <Btn t="Nota sua: não sai na exportação" on={editor.isActive('highlight')} c={() => c().toggleHighlight({ color: '#ffe58a' }).run()}><Highlighter size={S} /></Btn>
  </>
}

export function ProtoToolbar(p: P) {
  const { editor } = p
  const [m, setM] = useState<{ x: number; y: number } | null>(null)
  const c = () => editor.chain().focus()
  return <div className="p-tb" role="toolbar" aria-label="Formatação">
    <Btn t="Desfazer (Ctrl+Z)" c={() => c().undo().run()}><Undo2 size={S} /></Btn>
    <Btn t="Refazer (Ctrl+Y)" c={() => c().redo().run()}><Redo2 size={S} /></Btn>
    <i />
    <select aria-label="Estilo" value={p.blockType} onChange={e => { const v = e.target.value; if (v === 'p') c().setParagraph().run(); else c().setHeading({ level: +v[1] as 1 | 2 | 3 }).run() }}>
      <option value="p">Parágrafo</option><option value="h1">Título 1</option><option value="h2">Título 2</option><option value="h3">Título 3</option>
    </select>
    <Marks editor={editor} />
    <i />
    <Btn t="Travessão de diálogo" c={() => c().insertContent('— ').run()}><b>—</b></Btn>
    <Btn t="Separador de cena" c={() => c().insertContent(`<p style="text-align:center">${p.separator}</p><p></p>`).run()}><Asterisk size={S} /></Btn>
    <i />
    <Btn t="Buscar na cena (Ctrl+F)" c={p.onFind}><Search size={S} /></Btn>
    <Btn t="Foco no parágrafo" on={p.focusPara} c={p.onFocusPara}><Focus size={S} /></Btn>
    <button title="Mais" aria-label="Mais ferramentas" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setM({ x: r.left, y: r.bottom + 6 }) }}><MoreHorizontal size={S} /></button>
    <Btn t="Tela cheia (F11)" c={p.onZen}><Maximize2 size={S} /></Btn>
    {m && <Menu x={m.x} y={m.y} onClose={() => setM(null)} items={[
      { label: 'Tachado', onClick: () => c().toggleStrike().run() },
      { label: 'Lista', onClick: () => c().toggleBulletList().run() },
      { label: 'Citação', onClick: () => c().toggleBlockquote().run() }, '-',
      { label: 'Alinhar à esquerda', onClick: () => c().setTextAlign('left').run() },
      { label: 'Centralizar', onClick: () => c().setTextAlign('center').run() },
      { label: 'Justificar', onClick: () => c().setTextAlign('justify').run() }, '-',
      { label: 'Dividir a cena no cursor', onClick: p.onSplit },
      { label: 'Aumentar letra', onClick: () => p.size(1) },
      { label: 'Diminuir letra', onClick: () => p.size(-1) }
    ]} />}
  </div>
}

/** Opção B: sem barra; as ferramentas aparecem em cima do trecho selecionado. */
export function ProtoBubble({ editor }: { editor: Editor }) {
  const c = () => editor.chain().focus()
  return <BubbleMenu editor={editor} options={{ placement: 'top' }}>
    <div className="p-bubble" role="toolbar" aria-label="Formatação do trecho">
      <Marks editor={editor} /><i />
      <Btn t="Tachado" c={() => c().toggleStrike().run()}><Strikethrough size={S} /></Btn>
      <Btn t="Citação" c={() => c().toggleBlockquote().run()}><Quote size={S} /></Btn>
      <Btn t="Centralizar" c={() => c().setTextAlign('center').run()}><AlignCenter size={S} /></Btn>
    </div>
  </BubbleMenu>
}
