import { useEffect, useRef, useState } from 'react'
import { updateNode, type BNode } from '../lib/db'
import { drawCrop, fitCrop, MAX_ZOOM, moveCrop, type Crop } from '../lib/crop'
import { Modal, toast } from './ui'

const CENTER: Crop = { x: .5, y: .5, zoom: 1, angle: 0 }
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }

/** Ajusta o enquadramento da foto. O original fica em imageFull, então dá para refazer o corte sem perder nada. */
export default function PhotoCrop({ node, round, onReplace, onClose }: { node: BNode; round: boolean; onReplace: () => void; onClose: () => void }) {
  const src = node.imageFull || node.image
  const canvas = useRef<HTMLCanvasElement>(null)
  const last = useRef([0, 0])
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [crop, setCrop] = useState(CENTER)

  useEffect(() => {
    let live = true
    setImg(null)
    const i = new Image()
    i.onload = () => {
      if (!live) return
      setCrop(fitCrop(node.imageCrop || CENTER, i.width, i.height))
      setImg(i)
    }
    i.onerror = () => live && toast('Imagem inválida', 'err')
    i.src = src
    return () => { live = false }
  }, [src])

  useEffect(() => { if (img) drawCrop(canvas.current!, img, crop) }, [img, crop])

  const move = (dx: number, dy: number) => img && setCrop(c => moveCrop(c, dx, dy, canvas.current!.clientWidth, img.width, img.height))
  const set = (patch: Partial<Crop>) => img && setCrop(c => fitCrop({ ...c, ...patch }, img.width, img.height))
  const save = async () => {
    await updateNode(node.id, { image: canvas.current!.toDataURL('image/jpeg', .88), imageFull: src, imageCrop: crop })
    onClose()
  }

  return <Modal title="Ajustar foto" onClose={onClose} footer={<>
    <button onClick={onReplace}>Trocar imagem</button>
    <button className="primary" onClick={save} disabled={!img}>Salvar</button>
  </>}>
    <div className={'crop-view' + (round ? ' round' : '')}>
      <canvas ref={canvas} width={640} height={640} tabIndex={0} role="img" aria-label="Foto: arraste ou use as setas para mover"
        onPointerDown={e => { if (e.isPrimary) { e.currentTarget.setPointerCapture(e.pointerId); last.current = [e.clientX, e.clientY] } }}
        onPointerMove={e => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          move(e.clientX - last.current[0], e.clientY - last.current[1])
          last.current = [e.clientX, e.clientY]
        }}
        onWheel={e => set({ zoom: crop.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08) })}
        onKeyDown={e => { const d = ARROWS[e.key]; if (d) { e.preventDefault(); move(...d) } }} />
    </div>
    <p className="muted crop-hint">Arraste a foto para posicionar.</p>
    <label className="crop-range"><span>Aproximar</span><input type="range" min={1} max={MAX_ZOOM} step={.01} value={crop.zoom} onChange={e => set({ zoom: +e.target.value })} /></label>
    <label className="crop-range"><span>Inclinar</span><input type="range" min={-45} max={45} step={1} value={crop.angle} onChange={e => set({ angle: +e.target.value })} /><small>{crop.angle}°</small></label>
  </Modal>
}
