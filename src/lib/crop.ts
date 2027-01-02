/** Enquadramento da foto: centro (fração da imagem), aproximação (1 = maior quadrado que cabe) e inclinação em graus. */
export interface Crop { x: number; y: number; zoom: number; angle: number }

export const MAX_ZOOM = 5

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const rad = (deg: number) => deg * Math.PI / 180

/** Lado do quadrado recortado, em pixels da imagem, e metade do espaço que ele ocupa quando inclinado. */
function square({ zoom, angle }: Crop, w: number, h: number) {
  const spread = Math.abs(Math.cos(rad(angle))) + Math.abs(Math.sin(rad(angle)))
  const side = Math.min(w, h) / spread / zoom
  return { side, half: side * spread / 2 }
}

/** Prende o recorte dentro da imagem, para nunca sobrar canto vazio. */
export function fitCrop(c: Crop, w: number, h: number): Crop {
  const zoom = clamp(c.zoom, 1, MAX_ZOOM)
  const { half } = square({ ...c, zoom }, w, h)
  return { ...c, zoom, x: clamp(c.x, half / w, 1 - half / w), y: clamp(c.y, half / h, 1 - half / h) }
}

/** Arrasta a foto (dx, dy) pixels num quadro de lado `view`. */
export function moveCrop(c: Crop, dx: number, dy: number, view: number, w: number, h: number): Crop {
  const k = square(c, w, h).side / view
  const cos = Math.cos(rad(c.angle)), sin = Math.sin(rad(c.angle))
  return fitCrop({ ...c, x: c.x - (dx * cos + dy * sin) * k / w, y: c.y - (dy * cos - dx * sin) * k / h }, w, h)
}

export function drawCrop(canvas: HTMLCanvasElement, img: HTMLImageElement, c: Crop) {
  const ctx = canvas.getContext('2d')!
  const k = canvas.width / square(c, img.width, img.height).side
  ctx.resetTransform()
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(rad(c.angle))
  ctx.scale(k, k)
  ctx.drawImage(img, -c.x * img.width, -c.y * img.height)
}
