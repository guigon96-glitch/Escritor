import { useState, type ReactNode } from 'react'
import { Check, ImagePlus, Images, Pencil } from 'lucide-react'
import { updateNode, type BNode, type Crop } from '../lib/db'
import type { FieldDef, Template } from '../lib/templates'
import { imageToDataUrl, pickFile } from '../lib/util'
import CropModal from './CropModal'
import { EntityLinks } from './Inspector'
import { NodeIcon } from './icons'
import { LazyInput, LazyText, Modal, toast } from './ui'

function FieldInput({ f, value, onChange }: { f: FieldDef; value: string; onChange: (v: string) => void }) {
  if (f.type === 'long') return <LazyText value={value} rows={2} placeholder={f.hint} onCommit={onChange} />
  if (f.type === 'select') {
    const custom = value && !f.options!.includes(value)
    return <div className="sel-free">
      <select value={custom ? '__custom' : value} onChange={e => onChange(e.target.value === '__custom' ? ' ' : e.target.value)}>
        <option value="">—</option>
        {f.options!.map(o => <option key={o}>{o}</option>)}
        <option value="__custom">Outro…</option>
      </select>
      {custom && <LazyInput value={value.trim()} placeholder="Escreva" onCommit={v => onChange(v || ' ')} />}
    </div>
  }
  if (f.type === 'scale') {
    const [a, b] = f.label.split('↔').map(s => s.trim())
    return <div className="scale"><span>{a}</span><input type="range" min={0} max={100} value={value || '50'} onChange={e => onChange(e.target.value)} /><span>{b}</span></div>
  }
  return <LazyInput value={value} placeholder={f.hint} onCommit={onChange} />
}

/** Campo preenchido, em modo de leitura. */
function FieldValue({ f, value }: { f: FieldDef; value: string }) {
  if (f.type !== 'scale') return <div className={f.type === 'long' ? 'wide' : ''}><dt>{f.label}</dt><dd>{value.trim()}</dd></div>
  const [a, b] = f.label.split('↔').map(s => s.trim())
  return <div className="wide scale ro"><span>{a}</span><div className="scale-track" role="img" aria-label={`Entre ${a} e ${b}: ${value}%`}><i style={{ left: value + '%' }} /></div><span>{b}</span></div>
}

export default function EntitySheet({ node, template, header, extraTabs }: {
  node: BNode
  template: Template
  header?: ReactNode
  extraTabs?: { title: string; render: () => ReactNode }[]
}) {
  const tabs = [...template.sections.map(s => s.title), ...(extraTabs || []).map(t => t.title), 'Campos extras']
  const [tab, setTab] = useState(0)
  const setField = (k: string, v: string) => updateNode(node.id, { fields: { ...node.fields, [k]: v } })
  const filled = (fields: FieldDef[]) => fields.filter(f => node.fields[f.key]?.trim()).length

  const isChar = node.kind === 'character'
  const [edit, setEdit] = useState(false)
  const [viewSheet, setViewSheet] = useState(false)

  const [cropping, setCropping] = useState<{ src: string; crop?: Crop } | null>(null)

  const upload = async (key: 'image' | 'sheetImage') => {
    const f = await pickFile('image/*')
    if (!f) return
    try {
      const src = await imageToDataUrl(f, key === 'sheetImage' ? 2400 : 1400)
      if (key === 'image') setCropping({ src }) // só grava depois de enquadrar
      else await updateNode(node.id, { [key]: src })
    } catch { toast('Imagem inválida', 'err') }
  }

  const sec = template.sections[tab]
  const extraIdx = tab - template.sections.length
  const done = sec ? sec.fields.filter(f => node.fields[f.key]?.trim()) : []
  return <div className="sheet">
    <div className="sheet-head">
      <button className={'portrait' + (isChar ? ' round' : '')} onClick={() => node.image ? setCropping({ src: node.imageFull || node.image, crop: node.imageCrop }) : upload('image')} title={node.image ? 'Ajustar ou trocar a foto' : 'Adicionar foto'}>
        {node.image ? <img src={node.image} alt="" /> : <span>{isChar ? <ImagePlus size={28} aria-hidden /> : <NodeIcon n={node} size={28} />}<small>Foto da ficha</small></span>}
      </button>
      <div className="sheet-title">
        <input className="big-title" value={node.title} onChange={e => updateNode(node.id, { title: e.target.value })} placeholder="Nome" />
        {header}
      </div>
      <button className="portrait angles" onClick={() => node.sheetImage ? setViewSheet(true) : upload('sheetImage')} title={node.sheetImage ? 'Ver em tamanho grande' : 'Adicionar imagem em vários ângulos'}>
        {node.sheetImage ? <img src={node.sheetImage} alt={`${node.title} em vários ângulos`} /> : <span><Images size={28} aria-hidden /><small>Vários ângulos</small></span>}
      </button>
    </div>
    {cropping && <CropModal key={cropping.src} round={isChar} {...cropping} onClose={() => setCropping(null)} onReplace={() => upload('image')}
      onRemove={node.image ? () => { updateNode(node.id, { image: '', imageFull: '', imageCrop: undefined }); setCropping(null) } : undefined}
      onSave={(image, crop) => { updateNode(node.id, { image, imageFull: cropping.src, imageCrop: crop }); setCropping(null) }} />}
    {viewSheet && node.sheetImage && <Modal wide title={`${node.title}: vários ângulos`} onClose={() => setViewSheet(false)} footer={<>
      <button className="danger" onClick={() => { updateNode(node.id, { sheetImage: '' }); setViewSheet(false) }}>Remover</button>
      <button onClick={() => upload('sheetImage')}>Trocar imagem</button>
    </>}><img className="angles-full" src={node.sheetImage} alt={`${node.title} em vários ângulos`} /></Modal>}
    <div className="sheet-cols">
    <div className="sheet-nav" role="tablist" aria-label="Seções da ficha">
      {tabs.map((t, i) => {
        const s = template.sections[i]
        return <button key={t} role="tab" aria-selected={tab === i} className={tab === i ? 'on' : ''} onClick={() => setTab(i)}>{t}{s ? <small>{filled(s.fields)}/{s.fields.length}</small> : null}</button>
      })}
    </div>
    <div className="sheet-body">
      <div className="sheet-sec"><h3>{tabs[tab]}</h3>{sec && <button className="ic" onClick={() => setEdit(!edit)}>{edit ? <><Check size={16} aria-hidden />Concluir</> : <><Pencil size={16} aria-hidden />Editar</>}</button>}</div>
      {sec && !edit && (done.length
        ? <dl className="read">{done.map(f => <FieldValue key={f.key} f={f} value={node.fields[f.key]} />)}</dl>
        : <p className="muted">Nada preenchido aqui ainda. <button className="linkish" onClick={() => setEdit(true)}>Preencher</button></p>)}
      {sec && edit && <div className="fields">
        {tab === 0 && <label className="wide"><span>Outros nomes no texto (separados por vírgula)</span><LazyInput value={node.aliases} placeholder="Usados para achar menções" onCommit={v => updateNode(node.id, { aliases: v })} /></label>}
        {sec.fields.map(f => <label key={f.key} className={f.type === 'long' ? 'wide' : f.type === 'scale' ? 'wide scale-l' : ''}>
          <span>{f.type === 'scale' ? '' : f.label}</span>
          <FieldInput f={f} value={node.fields[f.key] || ''} onChange={v => setField(f.key, v)} />
        </label>)}
      </div>}
      {tab === 0 && !edit && <EntityLinks n={node} />}
      {extraIdx >= 0 && extraIdx < (extraTabs?.length || 0) && extraTabs![extraIdx].render()}
      {tab === tabs.length - 1 && <div className="fields">
        <p className="muted wide">Crie campos próprios para o que os modelos não cobrem.</p>
        {node.customFields.map((cf, i) => <div key={i} className="wide custom-field">
          <LazyInput value={cf.name} placeholder="Nome do campo" onCommit={v => updateNode(node.id, { customFields: node.customFields.map((x, j) => j === i ? { ...x, name: v } : x) })} />
          <LazyText value={cf.value} rows={2} onCommit={v => updateNode(node.id, { customFields: node.customFields.map((x, j) => j === i ? { ...x, value: v } : x) })} />
          <button className="icon" title="Remover campo" onClick={() => updateNode(node.id, { customFields: node.customFields.filter((_, j) => j !== i) })}>🗑</button>
        </div>)}
        <button className="wide" onClick={() => updateNode(node.id, { customFields: [...node.customFields, { name: '', value: '' }] })}>＋ Novo campo</button>
      </div>}
    </div>
    </div>
  </div>
}
