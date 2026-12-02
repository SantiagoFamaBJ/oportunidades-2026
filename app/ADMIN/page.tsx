'use client'
import { useState, useEffect, useRef } from 'react'
import { supabase, Producto } from '@/lib/supabase'
import { cargarFotos, subirFoto } from '@/lib/fotos'
import { adminPost } from '@/lib/adminApi'
import { seMuestraEnWeb } from '@/lib/precio'
import ImportarLista from '@/components/admin/ImportarLista'
import FotosPanel from '@/components/admin/FotosPanel'
import VendedoresPanel from '@/components/admin/VendedoresPanel'
import AccesosPanel from '@/components/admin/AccesosPanel'
function fmt(n: number) { return '$ ' + n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
function fmtDate(iso: string) { const [y,m,d] = iso.split('-'); return `${d}/${m}/${y}` }

export default function AdminPage(): JSX.Element {
  const [auth, setAuth] = useState(false)
  const [pass, setPass] = useState('')
  const [passErr, setPassErr] = useState(false)
  const [productos, setProductos] = useState<Producto[]>([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Producto | null>(null)
  const [saveMsg, setSaveMsg] = useState('')
  const [filter, setFilter] = useState<'all'|'visibles'|'urgente'|'ocultos'|'sin_imagen'|'sin_descuento'>('visibles')
  const [catFilter, setCatFilter] = useState('all')
  const [uploading, setUploading] = useState(false)
  const [tab, setTab] = useState<'productos'|'importar'|'fotos'|'pedidos'|'vendedores'|'accesos'>('productos')
  const [fotos, setFotos] = useState<Record<string,string>>({})
  const [pedidos, setPedidos] = useState<any[]>([])
  const [loadingPedidos, setLoadingPedidos] = useState(false)

  // Landing toggle
  const [landingActiva, setLandingActiva] = useState<boolean | null>(null)
  const [togglingLanding, setTogglingLanding] = useState(false)

  const fileRef = useRef<HTMLInputElement>(null)

  // Categorías
  const [cats, setCats] = useState<string[]>([])
  const [newCat, setNewCat] = useState('')
  const [showCats, setShowCats] = useState(false)

  // La sesión vive en una cookie httpOnly: se verifica en el servidor
  useEffect(() => {
    fetch('/api/admin/check').then(r => { if (r.ok) setAuth(true) }).catch(() => {})
  }, [])

  async function login() {
    const res = await fetch('/api/admin-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pass }) })
    if (res.ok) {
      setAuth(true)
    } else {
      setPassErr(true)
      setTimeout(() => setPassErr(false), 2000)
    }
  }

  async function logout() {
    await fetch('/api/admin/logout', { method: 'POST' }).catch(() => {})
    setAuth(false)
  }

  async function loadProducts() {
    setLoading(true)
    const res = await fetch('/api/admin/productos', { cache: 'no-store' })
    if (res.status === 401) { setAuth(false); setLoading(false); return }
    const json = res.ok ? await res.json() : { data: [] }
    const data = json.data as Producto[] | null
    setProductos(data || [])
    // Extraer categorías únicas
    const uniqueCats = Array.from(new Set((data || []).map((p: Producto) => p.categoria).filter(Boolean))).sort() as string[]
    setCats(uniqueCats)
    setLoading(false)
  }

  async function loadConfig() {
    const { data } = await supabase
      .from('oportunidades_config')
      .select('landing_activa')
      .single()
    setLandingActiva(data?.landing_activa ?? true)
  }

  async function loadFotos() { setFotos(await cargarFotos()) }

  useEffect(() => { if (auth) { loadProducts(); loadConfig(); loadFotos() } }, [auth])

  async function toggleLanding() {
    if (landingActiva === null) return
    const nuevoValor = !landingActiva
    setTogglingLanding(true)
    const r = await adminPost('/api/admin/toggle-landing', { valor: nuevoValor })
    if (r.ok) {
      setLandingActiva(nuevoValor)
    } else {
      if (r.status === 401) setAuth(false)
      alert('Error al cambiar estado: ' + r.error)
    }
    setTogglingLanding(false)
  }

  async function loadPedidos() {
    setLoadingPedidos(true)
    const res = await fetch('/api/admin/pedidos')
    if (res.status === 401) setAuth(false)
    const json = res.ok ? await res.json() : { data: [] }
    setPedidos(json.data || [])
    setLoadingPedidos(false)
  }

  useEffect(() => { if (auth && tab === 'pedidos') loadPedidos() }, [auth, tab])

  // La foto va a la biblioteca por código: sirve para todos los lotes de ese producto
  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !editing) return
    setUploading(true)
    setSaveMsg('Subiendo imagen...')
    const r = await subirFoto(editing.codigo, file)
    setUploading(false)
    if (r.error) { setSaveMsg('❌ Error: ' + r.error); return }
    setFotos(prev => ({ ...prev, [editing.codigo]: r.url! }))
    setSaveMsg('✅ Foto guardada para ' + editing.codigo)
  }

  async function saveEdit() {
    if (!editing) return
    setSaveMsg('Guardando...')
    const r = await adminPost('/api/admin/save-producto', {
      id: editing.id,
      stock: editing.stock,
      consultar_precio: editing.consultar_precio,
      activo: editing.activo,
      precio_outlet: editing.precio_outlet,
      precio_publico: editing.precio_publico,
      promo: editing.promo,
      lote: editing.lote,
      categoria: editing.categoria,
      nombre: editing.nombre,
    })
    if (!r.ok) {
      if (r.status === 401) setAuth(false)
      setSaveMsg('❌ Error: ' + r.error)
    } else {
      setSaveMsg('✅ Guardado')
      setProductos(prev => prev.map(p => p.id === editing.id ? editing : p))
      const updatedCats = Array.from(new Set([...cats, editing.categoria].filter(Boolean))).sort()
      setCats(updatedCats)
      setTimeout(() => { setSaveMsg(''); setEditing(null) }, 1500)
    }
  }

  // Toggle rápido de un campo booleano directo desde la tabla, sin abrir el modal
  async function toggleField(p: Producto, field: 'activo' | 'es_urgente') {
    const newValue = !p[field]
    // Optimistic update
    setProductos(prev => prev.map(x => x.id === p.id ? { ...x, [field]: newValue } : x))
    const r = await adminPost('/api/admin/toggle-field', { id: p.id, field, value: newValue })
    if (!r.ok) {
      // revertir si falla
      setProductos(prev => prev.map(x => x.id === p.id ? { ...x, [field]: p[field] } : x))
      if (r.status === 401) setAuth(false)
      alert('Error al actualizar: ' + r.error)
    }
  }

  async function addCat() {
    const c = newCat.trim()
    if (!c || cats.includes(c)) return
    setCats(prev => [...prev, c].sort())
    setNewCat('')
  }

  async function removeCat(cat: string) {
    const inUse = productos.filter(p => p.categoria === cat).length
    if (inUse > 0 && !confirm(`"${cat}" está en uso por ${inUse} producto(s). ¿Eliminar de todos modos?`)) return
    setCats(prev => prev.filter(c => c !== cat))
  }

  const filtered = productos.filter(p => {
    if (filter === 'visibles' && !(p.activo && seMuestraEnWeb(p))) return false
    if (filter === 'sin_descuento' && !(p.activo && !seMuestraEnWeb(p))) return false
    if (filter === 'urgente' && !p.es_urgente) return false
    if (filter === 'ocultos' && p.activo) return false
    // "Sin foto" = productos visibles sin foto (igual que el contador del encabezado)
    if (filter === 'sin_imagen' && (fotos[p.codigo] || !p.activo || !seMuestraEnWeb(p))) return false
    if (catFilter !== 'all' && p.categoria !== catFilter) return false
    if (search) {
      const q = search.toLowerCase()
      if (!p.nombre.toLowerCase().includes(q) && !p.id.toLowerCase().includes(q)) return false
    }
    return true
  })

  const sinImagen = new Set(productos.filter(p => p.activo && seMuestraEnWeb(p) && !fotos[p.codigo]).map(p => p.codigo)).size
  const sinDescuento = productos.filter(p => p.activo && !seMuestraEnWeb(p)).length

  if (!auth) return (
    <div style={s.loginWrap}>
      <div style={s.loginBox}>
        <div style={s.loginLogo}>DM</div>
        <div style={s.loginTitle}>Admin Panel</div>
        <div style={s.loginSub}>Oportunidades mayoristas 2026</div>
        <input style={{...s.loginInput,...(passErr?s.loginInputErr:{})}} type="password" placeholder="Contraseña"
          value={pass} onChange={e=>setPass(e.target.value)} onKeyDown={e=>e.key==='Enter'&&login()} autoFocus/>
        {passErr && <div style={s.errMsg}>Contraseña incorrecta</div>}
        <button style={s.loginBtn} onClick={login}>Ingresar</button>
      </div>
    </div>
  )

  return (
    <div style={s.wrap}>
      {/* Header */}
      <div style={s.header}>
        <div style={s.headerLeft}>
          <span style={s.headerTitle}>Admin · Oportunidades mayoristas 2026</span>
          <span style={s.headerCount}>{productos.length} productos</span>
          {sinImagen > 0 && <span style={{...s.headerWarn,cursor:'pointer'}} onClick={()=>setTab('fotos')} title="Ver cuáles faltan">⚠️ Faltan {sinImagen} foto{sinImagen!==1?'s':''}</span>}
        </div>
        <div style={s.headerRight}>
          {/* Toggle landing */}
          {landingActiva !== null && (
            <button
              onClick={toggleLanding}
              disabled={togglingLanding}
              style={{
                padding: '6px 14px',
                border: 'none',
                borderRadius: 6,
                fontSize: 12,
                fontWeight: 700,
                cursor: togglingLanding ? 'wait' : 'pointer',
                background: landingActiva ? '#e8f5e9' : '#fce4ec',
                color: landingActiva ? '#2e7d32' : '#c62828',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                transition: 'all .2s',
              }}
              title={landingActiva ? 'Landing visible — click para pausar' : 'Landing pausada — click para activar'}
            >
              <span style={{fontSize:14}}>{landingActiva ? '🟢' : '🔴'}</span>
              {togglingLanding ? 'Cambiando...' : landingActiva ? 'Landing activa' : 'Landing pausada'}
            </button>
          )}
          <button style={{...s.fBtn,...(tab==='productos'?s.fBtnActive:{})}} onClick={()=>setTab('productos')}>📦 Productos</button>
          <button style={{...s.fBtn,...(tab==='importar'?s.fBtnActive:{})}} onClick={()=>setTab('importar')}>⬆️ Actualizar lista</button>
          <button style={{...s.fBtn,...(tab==='fotos'?s.fBtnActive:{})}} onClick={()=>setTab('fotos')}>📷 Fotos{sinImagen>0?` (${sinImagen})`:''}</button>
          <button style={{...s.fBtn,...(tab==='pedidos'?s.fBtnActive:{})}} onClick={()=>setTab('pedidos')}>📋 Pedidos</button>
          <button style={{...s.fBtn,...(tab==='vendedores'?s.fBtnActive:{})}} onClick={()=>setTab('vendedores')}>👥 Vendedores</button>
          <button style={{...s.fBtn,...(tab==='accesos'?s.fBtnActive:{})}} onClick={()=>setTab('accesos')}>🔐 Accesos</button>
          <button style={{...s.fBtn,...(showCats?s.fBtnActive:{})}} onClick={()=>setShowCats(v=>!v)}>🏷 Categorías</button>
          <a href="/" target="_blank" style={s.viewLink}>Ver landing →</a>
          <button style={s.logoutBtn} onClick={logout}>Salir</button>
        </div>
      </div>

      {/* Panel de categorías */}
      {showCats && (
        <div style={{background:'#fffdf5',borderBottom:'1px solid #f0e0a0',padding:'14px 28px'}}>
          <div style={{fontSize:13,fontWeight:700,marginBottom:10,color:'#b88a00'}}>Gestión de Categorías</div>
          <div style={{display:'flex',flexWrap:'wrap',gap:8,marginBottom:12}}>
            {cats.map(c=>(
              <div key={c} style={{display:'flex',alignItems:'center',gap:6,background:'#fff',border:'1.5px solid #e4e4e2',borderRadius:6,padding:'4px 10px',fontSize:12}}>
                <span>{c}</span>
                <button onClick={()=>removeCat(c)} style={{background:'none',border:'none',color:'#e53935',cursor:'pointer',fontSize:14,padding:0,lineHeight:1}}>×</button>
              </div>
            ))}
          </div>
          <div style={{display:'flex',gap:8}}>
            <input value={newCat} onChange={e=>setNewCat(e.target.value)} onKeyDown={e=>e.key==='Enter'&&addCat()}
              placeholder="Nueva categoría…" style={{padding:'7px 12px',border:'1.5px solid #e4e4e2',borderRadius:6,fontSize:13,outline:'none',width:220}}/>
            <button onClick={addCat} style={{padding:'7px 14px',background:'#f15922',color:'#fff',border:'none',borderRadius:6,fontSize:12,fontWeight:700,cursor:'pointer'}}>Agregar</button>
          </div>
        </div>
      )}

      {/* Controls (solo en tab productos) */}
      {tab === 'productos' && (
        <div style={s.controls}>
          <input style={s.search} type="search" placeholder="Buscar…" value={search} onChange={e=>setSearch(e.target.value)}/>
          {(['visibles','all','urgente','sin_imagen','sin_descuento','ocultos'] as const).map(f=>(
            <button key={f} style={{...s.fBtn,...(filter===f?s.fBtnActive:{})}} onClick={()=>setFilter(f)}>
              {f==='sin_descuento'?`= Sin descuento (${sinDescuento})`:f==='visibles'?'👁 En la web':f==='all'?'Todos':f==='urgente'?'🔴 Urgentes':f==='sin_imagen'?'📷 Sin foto':'🚫 Ocultos'}
            </button>
          ))}
          <div style={{width:1,height:24,background:'#e4e4e2',flexShrink:0}}/>
          <select value={catFilter} onChange={e=>setCatFilter(e.target.value)}
            style={{padding:'5px 10px',border:'1.5px solid #e4e4e2',borderRadius:6,fontSize:12,background:'#f0f0ee',color:'#555',cursor:'pointer',outline:'none'}}>
            <option value="all">Todas las categorías</option>
            {cats.map(c=><option key={c} value={c}>{c}</option>)}
          </select>
          <span style={s.counter}>{filtered.length} mostrando</span>
        </div>
      )}

      {/* Tab: Productos */}
      {tab === 'productos' && (
      <div style={s.tableWrap}>
        {loading ? <div style={s.loading}>Cargando...</div> : (
          <table style={s.table}>
            <thead>
              <tr style={s.thead}>
                <th style={s.th}>Código</th>
                <th style={{...s.th,width:260}}>Nombre</th>
                <th style={s.th}>Categoría</th>
                <th style={s.th}>Vence</th>
                <th style={s.th}>Stock</th>
                <th style={s.th}>Outlet</th>
                <th style={s.th}>Lista 1</th>
                <th style={s.th}>Imagen</th>
                <th style={s.th}>Urgente</th>
                <th style={s.th}>Visible</th>
                <th style={s.th}></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(p=>(
                <tr key={p.id} style={{...s.tr,...(p.es_urgente?s.trRojo:{}),...(!p.activo?s.trOculto:{})}}>
                  <td style={s.td}><span style={s.cod}>{p.id}</span></td>
                  <td style={{...s.td,fontSize:12,lineHeight:'1.3'}}>{p.nombre}</td>
                  <td style={s.td}><span style={{fontSize:11,color:'#888'}}>{p.categoria||'—'}</span></td>
                  <td style={{...s.td,...(p.es_urgente?s.urgText:{})}}>{fmtDate(p.fecha_venc)}</td>
                  <td style={s.td}>{p.stock}</td>
                  <td style={s.td}>{p.promo?.trim() ? <span style={{fontSize:11,fontWeight:800,color:'#16a34a'}}>Promo {p.promo}{p.precio_publico ? ` · ${fmt(p.precio_publico)}` : ''}</span> : p.consultar_precio ? <span style={{fontSize:11,fontWeight:700,color:'#b06030'}}>Consultar</span> : fmt(p.precio_outlet)}</td>
                  <td style={s.td}><span style={{color:'#bbb',textDecoration:'line-through',fontSize:12}}>{fmt(p.precio_publico)}</span></td>
                  <td style={s.td}>
                    {fotos[p.codigo]
                      ? <img src={fotos[p.codigo]} alt="" style={{width:40,height:40,objectFit:'contain',borderRadius:4,border:'1px solid #eee',background:'#f5f5f3'}}/>
                      : <span style={{fontSize:10,fontWeight:700,color:'#e65100',background:'#fff3e0',padding:'3px 6px',borderRadius:4}}>Sin foto</span>}
                  </td>
                  <td style={s.td}>
                    <button
                      onClick={()=>toggleField(p,'es_urgente')}
                      style={{...s.pill,cursor:'pointer',border:'none',background:p.es_urgente?'#fce4ec':'#f0f0ee',color:p.es_urgente?'#c62828':'#aaa',fontWeight:700}}
                      title="Click para activar/desactivar urgente">
                      {p.es_urgente?'⚡ Urgente':'— No'}
                    </button>
                  </td>
                  <td style={s.td}>
                    <button
                      onClick={()=>toggleField(p,'activo')}
                      style={{...s.pill,cursor:'pointer',border:'none',background:p.activo?'#e8f5e9':'#fce4ec',color:p.activo?'#2e7d32':'#c62828',fontWeight:700}}
                      title="Click para mostrar/ocultar en la landing">
                      {p.activo?'Visible':'Oculto'}
                    </button>
                    {p.activo && !seMuestraEnWeb(p) && <div style={{fontSize:10,color:'#999',marginTop:4,whiteSpace:'nowrap'}} title="Tiene el mismo precio que la lista: no aparece en la web">Sin descuento · no aparece</div>}
                  </td>
                  <td style={s.td}>
                    <button style={s.editBtn} onClick={()=>{setEditing({...p});setSaveMsg('')}}>Editar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      )} {/* end tab productos */}

      {tab === 'importar' && <ImportarLista productos={productos} onDone={loadProducts}/>}
      {tab === 'fotos' && <FotosPanel productos={productos} fotos={fotos} onChange={loadFotos}/>}
      {tab === 'vendedores' && <VendedoresPanel onSesionVencida={()=>setAuth(false)}/>}
      {tab === 'accesos' && <AccesosPanel onSesionVencida={()=>setAuth(false)}/>}

      {/* Tab: Pedidos */}
      {tab === 'pedidos' && (
        <div style={s.tableWrap}>
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:16}}>
            <div style={{fontSize:14,fontWeight:700,color:'#1a1a1a'}}>Consultas recibidas por WhatsApp</div>
            <button onClick={loadPedidos} style={{padding:'6px 14px',background:'#f15922',color:'#fff',border:'none',borderRadius:6,fontSize:12,fontWeight:600,cursor:'pointer'}}>
              🔄 Actualizar
            </button>
          </div>
          {loadingPedidos ? <div style={s.loading}>Cargando...</div> : pedidos.length === 0 ? (
            <div style={{textAlign:'center',padding:60,color:'#bbb',fontSize:14}}>No hay pedidos registrados todavía</div>
          ) : (
            <div style={{display:'flex',flexDirection:'column',gap:12}}>
              {pedidos.map((p:any) => {
                const fecha = new Date(p.created_at)
                const fechaStr = fecha.toLocaleDateString('es-AR', {day:'2-digit',month:'2-digit',year:'numeric'})
                const horaStr = fecha.toLocaleTimeString('es-AR', {hour:'2-digit',minute:'2-digit'})
                return (
                  <div key={p.id} style={{background:'#fff',borderRadius:10,border:'1.5px solid #e4e4e2',padding:'14px 18px',boxShadow:'0 2px 6px rgba(0,0,0,0.04)'}}>
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:10}}>
                      <div style={{display:'flex',alignItems:'center',gap:10}}>
                        <span style={{background:'#f15922',color:'#fff',fontFamily:'Barlow Condensed,sans-serif',fontWeight:800,fontSize:12,padding:'2px 10px',borderRadius:4}}>{p.vendedor}</span>
                        {p.cliente_nombre && <span style={{fontSize:13,fontWeight:700,color:'#1a1a1a'}}>{p.cliente_nombre}</span>}
                        <span style={{fontSize:12,color:'#888'}}>{fechaStr} · {horaStr}</span>
                      </div>
                      <span style={{fontFamily:'Barlow Condensed,sans-serif',fontSize:18,fontWeight:900,color:'#f15922'}}>{fmt(p.total)}</span>
                    </div>
                    <div style={{display:'flex',flexDirection:'column',gap:4}}>
                      {(p.items as any[]).map((item:any, idx:number) => (
                        <div key={idx} style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',fontSize:12,color:'#555',padding:'4px 0',borderBottom:'1px solid #f5f5f5'}}>
                          <span style={{flex:1,minWidth:0,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',marginRight:8}}>{item.nombre}</span>
                          <span style={{color:'#888',flexShrink:0,marginRight:8}}>Lote: {item.lote}</span>
                          <span style={{flexShrink:0,fontWeight:700,marginRight:8}}>x{item.qty}</span>
                          <span style={{flexShrink:0,color:item.promo?'#16a34a':'#f15922',fontWeight:600}}>{item.promo ? `Promo ${item.promo}${item.subtotal ? ` · ${fmt(item.subtotal)}` : ''}` : item.precio_outlet === null ? 'Consultar' : fmt(item.subtotal)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )} {/* end tab pedidos */}

      {/* Edit Modal */}
      {editing && (
        <div style={s.overlay} onClick={e=>{if(e.target===e.currentTarget)setEditing(null)}}>
          <div style={s.modal}>
            <div style={s.modalTitle}>Editar producto</div>
            <div style={s.modalCod}>{editing.id}</div>
            <div style={s.modalNombre}>{editing.nombre}</div>

            <div style={s.formGroup}>
              <label style={s.label}>Nombre</label>
              <input style={s.input} type="text" value={editing.nombre||''}
                onChange={e=>setEditing({...editing,nombre:e.target.value})}/>
            </div>

            <div style={s.formGrid}>
              <div style={s.formGroup}>
                <label style={s.label}>Stock</label>
                <input style={s.input} type="number" value={editing.stock}
                  onChange={e=>setEditing({...editing,stock:parseInt(e.target.value)||0})}/>
              </div>
              <div style={s.formGroup}>
                <label style={s.label}>Precio Outlet (+ IVA)</label>
                <input style={s.input} type="number" value={editing.precio_outlet}
                  onChange={e=>setEditing({...editing,precio_outlet:parseFloat(e.target.value)||0})}/>
              </div>
            </div>

            <div style={s.formGroup}>
              <label style={s.label}>Precio Lista 1 + IVA (tachado en la web)</label>
              <input style={s.input} type="number" value={editing.precio_publico}
                onChange={e=>setEditing({...editing,precio_publico:parseFloat(e.target.value)||0})}/>
            </div>

            <div style={s.formGroup}>
              <label style={{...s.label,display:'flex',alignItems:'center',gap:8,cursor:'pointer'}}>
                <input type="checkbox" checked={!!editing.consultar_precio} onChange={e=>setEditing({...editing,consultar_precio:e.target.checked})}/>
                Mostrar “Consultar precio” en lugar del precio
              </label>
            </div>

            <div style={s.formGroup}>
              <label style={s.label}>Promo (ej: 1+1, 2+1) — reemplaza al precio en la web. Vacío = sin promo</label>
              <input style={s.input} type="text" placeholder="Sin promo" value={editing.promo||''}
                onChange={e=>setEditing({...editing,promo:e.target.value||null})}/>
            </div>

            <div style={s.formGroup}>
              <label style={s.label}>Lote</label>
              <input style={s.input} type="text" value={editing.lote||''}
                onChange={e=>setEditing({...editing,lote:e.target.value})}/>
            </div>

            <div style={s.formGroup}>
              <label style={s.label}>Categoría</label>
              <select style={{...s.input,cursor:'pointer'}} value={editing.categoria||''}
                onChange={e=>setEditing({...editing,categoria:e.target.value})}>
                <option value="">Sin categoría</option>
                {cats.map(c=><option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div style={s.formGroup}>
              <label style={s.label}>Foto del producto (vale para todos los lotes de {editing.codigo})</label>
              {fotos[editing.codigo]
                ? <img src={fotos[editing.codigo]} alt="preview" style={{width:80,height:80,objectFit:'contain',border:'1px solid #e4e4e2',borderRadius:8,background:'#f5f5f3',marginBottom:10}}/>
                : <div style={{fontSize:12,color:'#e65100',marginBottom:10}}>Todavía no tiene foto</div>}
              <input ref={fileRef} type="file" accept="image/*" style={{display:'none'}} onChange={handleFileChange}/>
              <button onClick={()=>fileRef.current?.click()} disabled={uploading}
                style={{width:'100%',padding:'12px',border:'2px dashed #e4e4e2',borderRadius:10,background:'#f9f9f9',cursor:uploading?'wait':'pointer',fontSize:13,color:'#888',display:'flex',alignItems:'center',justifyContent:'center',gap:8}}
                onMouseEnter={e=>{e.currentTarget.style.borderColor='#f15922';e.currentTarget.style.background='#fff4f0'}}
                onMouseLeave={e=>{e.currentTarget.style.borderColor='#e4e4e2';e.currentTarget.style.background='#f9f9f9'}}>
                {uploading?'⏳ Subiendo...':fotos[editing.codigo]?'📷 Reemplazar foto':'📷 Subir foto'}
              </button>
            </div>

            <div style={s.formGroup}>
              <label style={s.label}>Visibilidad</label>
              <div style={s.toggleRow}>
                <button style={{...s.toggleBtn,...(editing.activo?s.toggleActive:{})}} onClick={()=>setEditing({...editing,activo:true})}>Visible en landing</button>
                <button style={{...s.toggleBtn,...(!editing.activo?s.toggleHide:{})}} onClick={()=>setEditing({...editing,activo:false})}>Ocultar</button>
              </div>
            </div>

            {saveMsg&&<div style={s.saveMsg}>{saveMsg}</div>}
            <div style={s.modalActions}>
              <button style={s.cancelBtn} onClick={()=>setEditing(null)}>Cancelar</button>
              <button style={s.saveBtn} onClick={saveEdit} disabled={uploading}>Guardar cambios</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const s: Record<string,React.CSSProperties> = {
  loginWrap:{minHeight:'100vh',background:'#f0f0ee',display:'flex',alignItems:'center',justifyContent:'center',fontFamily:'Barlow,sans-serif'},
  loginBox:{background:'#fff',borderRadius:14,padding:40,width:340,boxShadow:'0 8px 40px rgba(0,0,0,0.12)',display:'flex',flexDirection:'column',alignItems:'center',gap:12},
  loginLogo:{width:56,height:56,background:'#f15922',borderRadius:12,display:'flex',alignItems:'center',justifyContent:'center',color:'#fff',fontWeight:900,fontSize:20},
  loginTitle:{fontSize:20,fontWeight:700,color:'#1a1a1a'},
  loginSub:{fontSize:12,color:'#888',marginTop:-6},
  loginInput:{width:'100%',padding:'10px 14px',border:'1.5px solid #e4e4e2',borderRadius:8,fontSize:14,outline:'none'},
  loginInputErr:{borderColor:'#e53935',background:'#fff5f5'},
  errMsg:{fontSize:12,color:'#e53935',fontWeight:600},
  loginBtn:{width:'100%',padding:11,background:'#f15922',color:'#fff',border:'none',borderRadius:8,fontSize:14,fontWeight:700,cursor:'pointer',marginTop:4},
  wrap:{minHeight:'100vh',background:'#f0f0ee',fontFamily:'Barlow,sans-serif'},
  header:{background:'#fff',borderBottom:'3px solid #f15922',padding:'12px 28px',display:'flex',alignItems:'center',justifyContent:'space-between',boxShadow:'0 2px 12px rgba(0,0,0,0.06)'},
  headerLeft:{display:'flex',alignItems:'center',gap:12},
  headerTitle:{fontSize:16,fontWeight:700,color:'#f15922'},
  headerCount:{fontSize:12,color:'#888',background:'#f0f0ee',padding:'3px 10px',borderRadius:20},
  headerWarn:{fontSize:12,color:'#e65100',background:'#fff3e0',padding:'3px 10px',borderRadius:20,fontWeight:600},
  headerRight:{display:'flex',alignItems:'center',gap:10},
  viewLink:{fontSize:12,color:'#f15922',textDecoration:'none',fontWeight:600},
  logoutBtn:{padding:'6px 14px',background:'transparent',border:'1.5px solid #e4e4e2',borderRadius:6,fontSize:12,cursor:'pointer',color:'#888'},
  controls:{background:'#fff',borderBottom:'1px solid #e4e4e2',padding:'9px 28px',display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'},
  search:{padding:'7px 13px',border:'1.5px solid #e4e4e2',borderRadius:6,fontSize:13,width:220,background:'#f0f0ee'},
  fBtn:{padding:'5px 12px',border:'1.5px solid #e4e4e2',borderRadius:6,fontSize:12,fontWeight:600,cursor:'pointer',background:'#f0f0ee',color:'#888'},
  fBtnActive:{background:'#f15922',color:'#fff',borderColor:'#f15922'},
  counter:{marginLeft:'auto',fontSize:12,color:'#888',fontWeight:600},
  tableWrap:{padding:'20px 28px',overflowX:'auto'},
  loading:{textAlign:'center',padding:60,color:'#888'},
  table:{width:'100%',borderCollapse:'collapse',background:'#fff',borderRadius:10,overflow:'hidden',boxShadow:'0 2px 8px rgba(0,0,0,0.05)',fontSize:13},
  thead:{background:'#f7f7f5'},
  th:{padding:'10px 12px',textAlign:'left',fontSize:10,fontWeight:700,textTransform:'uppercase',letterSpacing:1,color:'#888',borderBottom:'1px solid #e4e4e2'},
  tr:{borderBottom:'1px solid #f0f0ee'},
  trRojo:{background:'#fff9f9'},
  trOculto:{opacity:0.5},
  td:{padding:'10px 12px',verticalAlign:'middle'},
  cod:{fontFamily:'monospace',fontSize:11,background:'#f0f0ee',padding:'2px 6px',borderRadius:4},
  urgText:{color:'#e53935',fontWeight:700},
  pill:{padding:'2px 8px',borderRadius:20,fontSize:11,fontWeight:600},
  editBtn:{padding:'5px 12px',background:'#f15922',color:'#fff',border:'none',borderRadius:6,fontSize:12,fontWeight:600,cursor:'pointer'},
  overlay:{position:'fixed',inset:0,background:'rgba(0,0,0,0.5)',zIndex:200,display:'flex',alignItems:'center',justifyContent:'center',padding:20,backdropFilter:'blur(4px)'},
  modal:{background:'#fff',borderRadius:14,width:'100%',maxWidth:480,maxHeight:'90vh',overflowY:'auto',padding:28,boxShadow:'0 20px 60px rgba(0,0,0,0.2)'},
  modalTitle:{fontSize:16,fontWeight:700,marginBottom:4},
  modalCod:{fontFamily:'monospace',fontSize:11,color:'#f15922',fontWeight:700,letterSpacing:1,marginBottom:4},
  modalNombre:{fontSize:13,color:'#444',lineHeight:1.4,marginBottom:20,paddingBottom:16,borderBottom:'1px solid #e4e4e2'},
  formGrid:{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,marginBottom:12},
  formGroup:{display:'flex',flexDirection:'column',gap:5,marginBottom:14},
  label:{fontSize:10,fontWeight:700,textTransform:'uppercase',letterSpacing:1,color:'#888'},
  input:{padding:'8px 12px',border:'1.5px solid #e4e4e2',borderRadius:7,fontSize:13,outline:'none'},
  toggleRow:{display:'flex',gap:8},
  toggleBtn:{flex:1,padding:8,border:'1.5px solid #e4e4e2',borderRadius:7,fontSize:12,fontWeight:600,cursor:'pointer',background:'#f0f0ee',color:'#888'},
  toggleActive:{background:'#e8f5e9',borderColor:'#4caf50',color:'#2e7d32'},
  toggleHide:{background:'#fce4ec',borderColor:'#e53935',color:'#c62828'},
  saveMsg:{fontSize:13,fontWeight:600,padding:'8px 12px',background:'#f0f0ee',borderRadius:6,marginBottom:12,textAlign:'center'},
  modalActions:{display:'flex',gap:10,justifyContent:'flex-end',marginTop:8},
  cancelBtn:{padding:'9px 20px',background:'transparent',border:'1.5px solid #e4e4e2',borderRadius:8,fontSize:13,fontWeight:600,cursor:'pointer',color:'#888'},
  saveBtn:{padding:'9px 24px',background:'#f15922',color:'#fff',border:'none',borderRadius:8,fontSize:13,fontWeight:700,cursor:'pointer'},
}
