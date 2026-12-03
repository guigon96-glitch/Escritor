// Marcadores de compilação (como os <$n> do Scrivener) usados no título dos capítulos.
// <$n> 1, 2, 3 · <$R> I, II · <$r> i, ii · <$w> um, dois (por extenso) · <$W> Um, Dois · <$t> nome da pasta

const UNI = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove']
const DEZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa']
const CEN = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos']

/** Número por extenso em português (0–999; acima disso devolve os algarismos). */
export function porExtenso(n: number): string {
  if (n < 0 || n > 999 || !Number.isInteger(n)) return String(n)
  if (n < 20) return UNI[n]
  if (n === 100) return 'cem'
  if (n < 100) return DEZ[Math.floor(n / 10)] + (n % 10 ? ' e ' + UNI[n % 10] : '')
  return CEN[Math.floor(n / 100)] + (n % 100 ? ' e ' + porExtenso(n % 100) : '')
}

export function romano(n: number): string {
  if (n < 1 || n > 3999) return String(n)
  const t: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  let s = ''
  for (const [v, r] of t) while (n >= v) { s += r; n -= v }
  return s
}

export function formatChapterTitle(format: string, n: number, title: string): string {
  if (!format.trim()) return title
  const w = porExtenso(n)
  return format
    .replace(/<\$n>/g, String(n))
    .replace(/<\$R>/g, romano(n))
    .replace(/<\$r>/g, romano(n).toLowerCase())
    .replace(/<\$W>/g, w.charAt(0).toUpperCase() + w.slice(1))
    .replace(/<\$w>/g, w)
    .replace(/<\$t>/g, title)
}

export const CHAPTER_FORMATS: [string, string][] = [
  ['<$t>', 'Só o nome da pasta'],
  ['Capítulo <$n>', 'Capítulo 1'],
  ['Capítulo <$n>: <$t>', 'Capítulo 1: Nome'],
  ['Capítulo <$W>', 'Capítulo Um'],
  ['<$R>', 'I, II, III'],
  ['<$R>. <$t>', 'I. Nome']
]
