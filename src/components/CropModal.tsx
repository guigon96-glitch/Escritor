import { useRef, useState, type PointerEvent } from 'react'
import type { Crop } from '../lib/db'
import { Modal, toast } from './ui'

const VIEW = 300, OUT = 700, MAX_ZOOM = 5

/** Enquadra a foto da ficha (redonda no personagem, quadrada no mundo): arrastar move, o controle aproxima. Devolve o recorte pronto e a posição, para reabrir de onde parou. */
export default function CropModal({ src, round, crop, onSave, onReplace, onRemove, onClose }: {
  src: string; round: boolean; crop?: Crop; onSave: (image: string, crop: Crop) => void; onReplace: () => void; onRemove?: () => void; onClose: () => void
}) {
  const img = useRef<HTMLImageElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [c, setC] = useState<Crop>(crop || { x: .5, y: .5, zoom: 1 }) // x, y: ponto da imagem (0 a 1) no centro do recorte
  const last = useRef<{ x: number; y: number } | null>(null)

  const side = (zoom: number) => size ? Math.min(size.w, size.h) / zoom : 1 // lado do recorte, em pixels da imagem
  const fit = (n: Crop): Crop => {
    const zoom = Math.max(1, Math.min(MAX_ZOOM, n.zoom)), hw = side(zoom) / 2 / size!.w, hh = side(zoom) / 2 / size!.h
    return { zoom, x: Math.max(hw, Math.min(1 - hw, n.x)), y: Math.max(hh, Math.min(1 - hh, n.y)) }
  }
  const move = (dx: number, dy: number) => size && setC(p => { const s = side(p.zoom) / VIEW; return fit({ ...p, x: p.x - dx * s / size.w, y: p.y - dy * s / size.h }) })
  const zoomTo = (f: (z: number) => number) => size && setC(p => fit({ ...p, zoom: f(p.zoom) }))
  const drag = (e: PointerEvent) => {
    if (!last.current) return
    move(e.clientX - last.current.x, e.clientY - last.current.y)
    last.current = { x: e.clientX, y: e.clientY }
  }

  const save = () => {
    const s = side(c.zoom), out = Math.min(OUT, Math.round(s)), cv = document.createElement('canvas')
    cv.width = cv.height = out
    cv.getContext('2d')!.drawImage(img.current!, c.x * size!.w - s / 2, c.y * size!.h - s / 2, s, s, 0, 0, out, out)
    onSave(cv.toDataURL('image/jpeg', .9), c)
  }

  const k = VIEW / side(c.zoom)
  return <Modal title="Ajustar foto" onClose={onClose} footer={<>
    {onRemove && <button className="danger" onClick={onRemove}>Remover</button>}
    <button onClick={onReplace}>Trocar imagem</button>
    <button className="primary" disabled={!size} onClick={save}>Salvar</button>
  </>}>
    <div className={'crop' + (round ? ' round' : '')} style={{ width: VIEW, height: VIEW }} tabIndex={0} role="group" aria-label="Área da foto: arraste ou use as setas para mover"
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); last.current = { x: e.clientX, y: e.clientY } }}
      onPointerMove={drag} onPointerUp={() => { last.current = null }} onPointerCancel={() => { last.current = null }}
      onWheel={e => zoomTo(z => z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))}
      onKeyDown={e => { const d = { ArrowLeft: [10, 0], ArrowRight: [-10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key]; if (d) { e.preventDefault(); move(d[0], d[1]) } }}>
      <img ref={img} src={src} alt="" draggable={false} onLoad={e => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} onError={() => { toast('Imagem inválida', 'err'); onClose() }}
        style={size ? { width: size.w * k, height: size.h * k, left: VIEW / 2 - c.x * size.w * k, top: VIEW / 2 - c.y * size.h * k } : { visibility: 'hidden' }} />
    </div>
    <label className="crop-zoom">Aproximar<input type="range" min={1} max={MAX_ZOOM} step={.01} value={c.zoom} onChange={e => zoomTo(() => +e.target.value)} /></label>
    <p className="muted crop-hint">Arraste para cima, para baixo ou para os lados. Aproxime para ter mais espaço.</p>
  </Modal>
}
