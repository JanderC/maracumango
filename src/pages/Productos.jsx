import { useState, useEffect } from 'react';
import API from '../api/axios';
import { reducirImagen } from '../utils/reducirImagen';
import { toast } from 'react-toastify';
import {
  RiAddLine, RiEditLine, RiDeleteBinLine,
  RiSearchLine, RiCloseLine, RiImageLine,
  RiToggleLine, RiMoneyDollarCircleLine
} from 'react-icons/ri';

const Modal = ({ show, onClose, children, titulo }) => {
  if (!show) return null;
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1050,
      background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 16
    }}>
      <div style={{
        background: '#fff', borderRadius: 20,
        width: '100%', maxWidth: 600,
        maxHeight: '92vh', overflowY: 'auto',
        boxShadow: '0 20px 60px rgba(0,0,0,0.2)'
      }}>
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid #F0F0F0',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          position: 'sticky', top: 0, background: '#fff', zIndex: 1
        }}>
          <h5 style={{ fontWeight: 700, margin: 0 }}>{titulo}</h5>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: '1.3rem', cursor: 'pointer', color: 'var(--texto-suave)' }}>
            <RiCloseLine />
          </button>
        </div>
        <div style={{ padding: 24 }}>{children}</div>
      </div>
    </div>
  );
};

const formVacio = {
  nombre: '', descripcion: '', categoria_id: '', inventario_id: '',
  costo_unitario_cop: '', porcentaje_ganancia: '', precio_manual_cop: '',
  usar_precio_manual: false, tiene_toppings: false, toppings_ids: [], codigo: '',
  producto_padre_id: '', carpeta_id: '', orden: 0,
  descuento_pct: '', descuento_desde: '', descuento_hasta: ''
};

// '2026-12-15' → '15/12/2026'
const fmtFecha = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const hoyLocal = () => new Date().toLocaleDateString('en-CA'); // AAAA-MM-DD en la hora del equipo
const precioConDescuento = (precio, pct) => Math.round(Number(precio) * (100 - Number(pct)) / 100);

const carpetaVacia = { nombre: '', orden: 0 };

export default function Productos() {
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [inventario, setInventario] = useState([]);
  const [toppings, setToppings] = useState([]);
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [modalForm, setModalForm] = useState(false);
  const [productoSel, setProductoSel] = useState(null);
  const [form, setForm] = useState(formVacio);
  const [imagen, setImagen] = useState(null);
  const [previstaImagen, setPrevistaImagen] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [tasaCop, setTasaCop] = useState(null);
  // ── Receta de insumos ──
  const [receta, setReceta] = useState([]); // [{ inventario_id, cantidad_requerida, unidad, insumo_nombre }]
  const [nuevoInsumo, setNuevoInsumo] = useState({ inventario_id: '', cantidad_requerida: '', unidad: '' });

  // ── Carpetas (agrupador liviano de productos, ahora con subcarpetas) ──
  const [carpetas, setCarpetas] = useState([]); // carpetas del nivel actual dentro del modal de gestión
  const [carpetasTodas, setCarpetasTodas] = useState([]); // TODAS las carpetas planas, para el selector del producto
  const [pilaCarpetasAdmin, setPilaCarpetasAdmin] = useState([]); // breadcrumb: [{ id, nombre }, ...]
  const [modalCarpetas, setModalCarpetas] = useState(false);
  const [carpetaSel, setCarpetaSel] = useState(null);
  const [carpetaForm, setCarpetaForm] = useState(carpetaVacia);
  const [carpetaImagen, setCarpetaImagen] = useState(null);
  const [carpetaPrevista, setCarpetaPrevista] = useState(null);
  const [guardandoCarpeta, setGuardandoCarpeta] = useState(false);

  // Descuento programado
  const [descuentoAbierto, setDescuentoAbierto] = useState(false);
  const [modalDescMasivo, setModalDescMasivo] = useState(false);
  const [descMasivo, setDescMasivo] = useState({ pct: '10', desde: '', hasta: '' });
  const [guardandoDescMasivo, setGuardandoDescMasivo] = useState(false);
  const aplicarDescuentoMasivo = async (quitar) => {
    if (!quitar) {
      if (!(Number(descMasivo.pct) > 0 && Number(descMasivo.pct) < 100)) { toast.error('El descuento debe ser un porcentaje entre 1 y 99'); return; }
      if (!descMasivo.desde) { toast.error('Indica el día del descuento'); return; }
      const rango = descMasivo.hasta && descMasivo.hasta !== descMasivo.desde
        ? `del ${fmtFecha(descMasivo.desde)} al ${fmtFecha(descMasivo.hasta)}` : `el ${fmtFecha(descMasivo.desde)}`;
      if (!window.confirm(`¿Programar ${descMasivo.pct}% de descuento en TODOS los productos ${rango}?\n\nReemplaza cualquier otro descuento que ya tuvieran programado.`)) return;
    } else if (!window.confirm('¿Quitar el descuento programado de TODOS los productos?')) return;
    setGuardandoDescMasivo(true);
    try {
      const { data } = await API.patch('/productos/descuento-masivo', quitar ? { quitar: true } : {
        descuento_pct: descMasivo.pct, descuento_desde: descMasivo.desde, descuento_hasta: descMasivo.hasta || descMasivo.desde
      });
      toast.success(data.mensaje);
      setModalDescMasivo(false);
      cargar();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo programar el descuento');
    } finally { setGuardandoDescMasivo(false); }
  };

  // Precio final en COP (manual o calculado por porcentaje de ganancia)
  const precioCalculadoCop = () => {
    if (form.usar_precio_manual && form.precio_manual_cop) return parseFloat(form.precio_manual_cop).toFixed(2);
    if (!form.costo_unitario_cop) return '0.00';
    const c = parseFloat(form.costo_unitario_cop);
    const p = parseFloat(form.porcentaje_ganancia) || 0;
    return (c + (c * p / 100)).toFixed(2);
  };

  // Estimado en USD usando la tasa COP vigente (solo referencia visual;
  // el valor que realmente se congela lo calcula el backend al guardar)
  const precioEstimadoUsd = () => {
    if (!tasaCop?.tasa_por_usd) return null;
    const cop = parseFloat(precioCalculadoCop());
    if (!cop) return null;
    return (cop / parseFloat(tasaCop.tasa_por_usd)).toFixed(2);
  };

  const cargar = async () => {
    setCargando(true);
    try {
      const [r1, r2, r3, r4, r5, r6, r7] = await Promise.all([
        API.get('/productos'),
        API.get('/categorias'),
        API.get('/inventario'),
        API.get('/toppings'),
        API.get('/tasas-cambio/activa/COP').catch(() => null),
        API.get('/carpetas'), // nivel raíz, para el modal de gestión
        API.get('/carpetas?todas=true') // TODAS (planas), para el selector del producto
      ]);
      setProductos(r1.data.productos);
      setCategorias(r2.data.categorias);
      setInventario(r3.data.inventario);
      setToppings(r4.data.toppings);
      setTasaCop(r5?.data?.tasa || null);
      setCarpetas(r6.data.carpetas || []);
      setCarpetasTodas(r7.data.carpetas || []);
    } catch { toast.error('Error cargando productos'); }
    finally { setCargando(false); }
  };

  // Carga las carpetas de un nivel específico dentro del modal de gestión
  // (padreId = null/undefined -> nivel raíz)
  const cargarNivelCarpetas = async (padreId) => {
    try {
      const { data } = await API.get(`/carpetas${padreId ? `?carpeta_padre_id=${padreId}` : ''}`);
      setCarpetas(data.carpetas || []);
    } catch { toast.error('Error cargando las carpetas'); }
  };

  useEffect(() => { cargar(); }, []);

  const abrirCrear = () => {
    setProductoSel(null);
    setForm(formVacio);
    setDescuentoAbierto(false);
    setImagen(null);
    setPrevistaImagen(null);
    setReceta([]);
    setNuevoInsumo({ inventario_id: '', cantidad_requerida: '', unidad: '' });
    setModalForm(true);
  };

  const abrirEditar = async (prod) => {
    setProductoSel(prod);
    setReceta([]);
    setNuevoInsumo({ inventario_id: '', cantidad_requerida: '', unidad: '' });
    try {
      const [{ data }, { data: recetaData }] = await Promise.all([
        API.get(`/productos/${prod.id}`),
        API.get(`/productos/${prod.id}/receta`)
      ]);
      const p = data.producto;
      setForm({
        nombre: p.nombre,
        descripcion: p.descripcion || '',
        categoria_id: p.categoria_id || '',
        inventario_id: p.inventario_id || '',
        costo_unitario_cop: p.costo_unitario_cop,
        porcentaje_ganancia: p.porcentaje_ganancia || '',
        precio_manual_cop: p.precio_manual_cop || '',
        usar_precio_manual: p.usar_precio_manual,
        tiene_toppings: p.tiene_toppings,
        toppings_ids: p.toppings?.map(t => t.id) || [],
        codigo: p.codigo || '',
        producto_padre_id: p.producto_padre_id || '',
        carpeta_id: p.carpeta_id || '',
        orden: p.orden || 0,
        descuento_pct: p.descuento_pct ? String(Number(p.descuento_pct)) : '',
        descuento_desde: p.descuento_desde || '',
        descuento_hasta: p.descuento_hasta || ''
      });
      setDescuentoAbierto(!!p.descuento_pct);
      setPrevistaImagen(p.imagen_url);
      setReceta(recetaData.insumos || []);
    } catch { toast.error('Error cargando producto'); }
    setImagen(null);
    setModalForm(true);
  };

  const handleImagen = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast.error('La imagen no puede superar 5MB'); return; }
    setImagen(file);
    setPrevistaImagen(URL.createObjectURL(file));
  };

  const toggleTopping = (id) => {
    setForm(f => ({
      ...f,
      toppings_ids: f.toppings_ids.includes(id)
        ? f.toppings_ids.filter(t => t !== id)
        : [...f.toppings_ids, id]
    }));
  };

  const guardar = async () => {
    if (!form.nombre || !form.costo_unitario_cop) {
      toast.error('Nombre y costo unitario (COP) son requeridos');
      return;
    }
    if (!tasaCop) {
      toast.error('Debes cargar una tasa COP antes de crear productos');
      return;
    }
    if (form.descuento_pct !== '' && !(Number(form.descuento_pct) > 0 && Number(form.descuento_pct) < 100)) {
      toast.error('El descuento debe ser un porcentaje entre 1 y 99');
      return;
    }
    if (form.descuento_pct !== '' && !form.descuento_desde) {
      toast.error('Indica el día del descuento');
      return;
    }
    if (form.producto_padre_id === 'pendiente') {
      toast.error('Selecciona a cuál producto principal pertenece esta variante');
      return;
    }
    setGuardando(true);
    try {
      const fd = new FormData();
      Object.keys(form).forEach(k => {
        if (k === 'toppings_ids') {
          fd.append(k, JSON.stringify(form[k]));
        } else {
          fd.append(k, form[k]);
        }
      });
      if (imagen) fd.append('imagen', await reducirImagen(imagen));

      let productoId;
      if (productoSel) {
        const { data } = await API.put(`/productos/${productoSel.id}`, fd, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
        productoId = productoSel.id;
        toast.success('Producto actualizado');
      } else {
        const { data } = await API.post('/productos', fd, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
        productoId = data.producto.id;
        toast.success('Producto creado');
      }

      // Guardar receta de insumos (si hay alguno configurado)
      if (receta.length > 0 && productoId) {
        try {
          await API.post(`/productos/${productoId}/receta`, {
            insumos: receta.map(r => ({
              inventario_id: r.inventario_id,
              cantidad_requerida: r.cantidad_requerida,
              unidad: r.unidad || ''
            }))
          });
        } catch (eR) {
          toast.warn('Producto guardado, pero hubo un error al guardar la receta de insumos');
        }
      } else if (productoId && receta.length === 0 && productoSel) {
        // Si borraron todos los insumos al editar, limpiar receta
        await API.post(`/productos/${productoId}/receta`, { insumos: [] }).catch(() => {});
      }

      setModalForm(false);
      cargar();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'Error guardando producto');
    } finally { setGuardando(false); }
  };

  const toggleActivo = async (prod) => {
    try {
      await API.patch(`/productos/${prod.id}/toggle`);
      toast.success(`Producto ${prod.activo ? 'desactivado' : 'activado'}`);
      cargar();
    } catch { toast.error('Error cambiando estado'); }
  };

  const eliminar = async (id) => {
    if (!window.confirm('¿Eliminar este producto?')) return;
    try {
      await API.delete(`/productos/${id}`);
      toast.success('Producto eliminado');
      cargar();
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se puede eliminar');
    }
  };

  // ── Carpetas ──
  const nivelActualId = pilaCarpetasAdmin.length > 0 ? pilaCarpetasAdmin[pilaCarpetasAdmin.length - 1].id : null;

  const abrirCrearCarpeta = () => {
    setCarpetaSel(null);
    setCarpetaForm(carpetaVacia);
    setCarpetaImagen(null);
    setCarpetaPrevista(null);
  };

  const abrirEditarCarpeta = (c) => {
    setCarpetaSel(c);
    setCarpetaForm({ nombre: c.nombre, orden: c.orden || 0 });
    setCarpetaImagen(null);
    setCarpetaPrevista(c.imagen_url);
  };

  const handleCarpetaImagen = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast.error('La imagen no puede superar 5MB'); return; }
    setCarpetaImagen(file);
    setCarpetaPrevista(URL.createObjectURL(file));
  };

  const guardarCarpeta = async () => {
    if (!carpetaForm.nombre) {
      toast.error('El nombre de la carpeta es requerido');
      return;
    }
    setGuardandoCarpeta(true);
    try {
      const fd = new FormData();
      fd.append('nombre', carpetaForm.nombre);
      fd.append('orden', carpetaForm.orden || 0);
      // La subcarpeta se crea dentro del nivel donde estás parado en el modal
      if (nivelActualId && !carpetaSel) fd.append('carpeta_padre_id', nivelActualId);
      if (carpetaImagen) fd.append('imagen', await reducirImagen(carpetaImagen));

      if (carpetaSel) {
        const { data } = await API.put(`/carpetas/${carpetaSel.id}`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        // Si era la carpeta en la que estás parado, refresca su nombre/foto en la ruta de arriba
        const c = data?.carpeta;
        if (c) setPilaCarpetasAdmin(prev => prev.map(p => (p.id === c.id ? { id: c.id, nombre: c.nombre, orden: c.orden, imagen_url: c.imagen_url } : p)));
        toast.success('Carpeta actualizada');
      } else {
        await API.post('/carpetas', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        toast.success(nivelActualId ? 'Subcarpeta creada' : 'Carpeta creada');
      }
      abrirCrearCarpeta();
      await cargar(); // refresca también la lista plana usada en el selector del producto
      await cargarNivelCarpetas(nivelActualId); // después de cargar(), que deja la lista en el nivel raíz
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'Error guardando la carpeta');
    } finally { setGuardandoCarpeta(false); }
  };

  const toggleActivoCarpeta = async (c) => {
    try {
      await API.patch(`/carpetas/${c.id}/toggle`);
      await cargarNivelCarpetas(nivelActualId);
    } catch { toast.error('Error cambiando estado de la carpeta'); }
  };

  const eliminarCarpeta = async (id) => {
    if (!window.confirm('¿Eliminar esta carpeta? Los productos y subcarpetas dentro quedarán sueltos en el nivel superior.')) return;
    try {
      await API.delete(`/carpetas/${id}`);
      toast.success('Carpeta eliminada');
      if (carpetaSel?.id === id) abrirCrearCarpeta();
      await cargar();
      await cargarNivelCarpetas(nivelActualId);
    } catch (err) {
      toast.error(err.response?.data?.mensaje || 'No se pudo eliminar la carpeta');
    }
  };

  // Entra a una carpeta dentro del modal de gestión para ver/crear sus subcarpetas
  const entrarSubcarpetaAdmin = async (c) => {
    setPilaCarpetasAdmin(prev => [...prev, { id: c.id, nombre: c.nombre, orden: c.orden, imagen_url: c.imagen_url }]);
    abrirCrearCarpeta();
    await cargarNivelCarpetas(c.id);
  };

  // Vuelve al nivel raíz de carpetas dentro del modal
  const volverRaizCarpetasAdmin = async () => {
    setPilaCarpetasAdmin([]);
    abrirCrearCarpeta();
    await cargarNivelCarpetas(null);
  };

  // Navega directo a un nivel del breadcrumb dentro del modal
  const irANivelCarpetasAdmin = async (indice) => {
    const nuevaPila = pilaCarpetasAdmin.slice(0, indice + 1);
    setPilaCarpetasAdmin(nuevaPila);
    abrirCrearCarpeta();
    await cargarNivelCarpetas(nuevaPila[nuevaPila.length - 1].id);
  };

  // Abre el modal siempre desde el nivel raíz
  const abrirModalCarpetas = async () => {
    setPilaCarpetasAdmin([]);
    abrirCrearCarpeta();
    await cargarNivelCarpetas(null);
    setModalCarpetas(true);
  };

  const filtrados = productos.filter(p =>
    p.nombre.toLowerCase().includes((busqueda || '').toLowerCase())
  );

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: 2 }}>Productos 🛍️</h1>
          <p style={{ color: 'var(--texto-suave)', fontSize: '0.85rem' }}>
            {productos.length} productos · {productos.filter(p => p.activo).length} activos
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={abrirModalCarpetas} style={{
            display: 'flex', alignItems: 'center', gap: 8,
            background: '#fff', border: '2px solid #E0E0E0', borderRadius: 10,
            padding: '10px 16px', fontFamily: 'Poppins', fontWeight: 700, fontSize: '0.85rem',
            color: 'var(--texto-suave)', cursor: 'pointer'
          }}>
            📁 Carpetas
          </button>
          <button onClick={() => setModalDescMasivo(true)} style={{
            display: 'flex', alignItems: 'center', gap: 8,
            background: '#FFF3E0', border: '2px solid #FFCC80', borderRadius: 10,
            padding: '10px 16px', fontFamily: 'Poppins', fontWeight: 700, fontSize: '0.85rem',
            color: '#E65100', cursor: 'pointer'
          }}>
            🏷️ Descuento a todos
          </button>
          <button className="btn-verde" onClick={abrirCrear} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <RiAddLine /> Nuevo producto
          </button>
        </div>
      </div>

      {/* Búsqueda */}
      <div style={{ position: 'relative', marginBottom: 20, maxWidth: 400 }}>
        <RiSearchLine style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--texto-suave)' }} />
        <input
          className="input-mm"
          placeholder="Buscar producto..."
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          style={{ paddingLeft: 40 }}
        />
      </div>

      {/* Grid de productos */}
      {cargando ? (
        <div style={{ textAlign: 'center', padding: 60 }}>
          <div className="spinner-border" style={{ color: 'var(--verde)' }} />
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 16 }}>
          {filtrados.length === 0 ? (
            <div style={{ gridColumn: '1/-1', textAlign: 'center', padding: 60, color: 'var(--texto-suave)' }}>
              Sin productos registrados
            </div>
          ) : filtrados.map(prod => (
            <div key={prod.id} className="card-mm" style={{ padding: 0, overflow: 'hidden', opacity: prod.activo ? 1 : 0.6 }}>
              {/* Imagen */}
              <div style={{
                height: 160, background: 'var(--crema)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                position: 'relative', overflow: 'hidden'
              }}>
                {prod.imagen_url ? (
                  <img src={prod.imagen_url} alt={prod.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <RiImageLine style={{ fontSize: 40, color: '#BDBDBD' }} />
                )}
                {/* Badge estado */}
                <span style={{
                  position: 'absolute', top: 10, right: 10,
                  background: prod.activo ? '#E8F5E9' : '#FFEBEE',
                  color: prod.activo ? '#1B5E20' : '#C62828',
                  borderRadius: 20, padding: '3px 10px',
                  fontSize: '0.72rem', fontWeight: 700
                }}>
                  {prod.activo ? 'Activo' : 'Inactivo'}
                </span>
                {prod.tiene_toppings && (
                  <span style={{
                    position: 'absolute', top: 10, left: 10,
                    background: 'var(--naranja)', color: '#fff',
                    borderRadius: 20, padding: '3px 10px',
                    fontSize: '0.72rem', fontWeight: 700
                  }}>
                    + Toppings
                  </span>
                )}
              </div>

              {/* Info */}
              <div style={{ padding: '14px 16px' }}>
                {prod.producto_padre_id && (
                  <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#1565C0', background: '#E3F2FD', borderRadius: 8, padding: '3px 8px', display: 'inline-block', marginBottom: 6 }}>
                    🔗 Variante de {prod.producto_padre_nombre || '—'}
                  </div>
                )}
                {prod.carpeta_id && (
                  <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#6A1B9A', background: '#F3E5F5', borderRadius: 8, padding: '3px 8px', display: 'inline-block', marginBottom: 6, marginLeft: prod.producto_padre_id ? 6 : 0 }}>
                    📁 {prod.carpeta_nombre || '—'}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 4 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{prod.nombre}</div>
                  {prod.codigo && (
                    <span style={{ fontFamily: 'monospace', fontSize: '0.68rem', fontWeight: 700, color: 'var(--texto-suave)', background: '#F0F0F0', borderRadius: 6, padding: '2px 6px', whiteSpace: 'nowrap' }}>
                      {prod.codigo}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--texto-suave)', marginBottom: 10 }}>
                  {prod.categoria || 'Sin categoría'}
                </div>

                {/* Precios */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--texto-suave)' }}>Costo</span>
                  <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                    ${Number(prod.costo_unitario_cop).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} COP
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--texto-suave)' }}>Precio venta</span>
                  <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--verde)' }}>
                    ${Number(prod.precio_final_cop).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} COP
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
                  <span style={{ fontSize: '0.7rem', color: 'var(--texto-suave)' }}>
                    ≈ ${parseFloat(prod.precio_final_usd).toFixed(2)} USD
                  </span>
                </div>
                {prod.descuento_pct && (prod.descuento_hasta || '') >= hoyLocal() && (
                  <div style={{
                    background: prod.descuento_pct_vigente ? '#FFEBEE' : '#FFF3E0', color: prod.descuento_pct_vigente ? '#C62828' : '#E65100',
                    borderRadius: 8, padding: '4px 8px', fontSize: '0.72rem', fontWeight: 700, marginBottom: 6
                  }}>
                    🏷️ -{Number(prod.descuento_pct)}% {prod.descuento_pct_vigente ? 'HOY' : 'programado'}
                    {' · '}{prod.descuento_desde === prod.descuento_hasta ? fmtFecha(prod.descuento_desde) : `${fmtFecha(prod.descuento_desde)} al ${fmtFecha(prod.descuento_hasta)}`}
                    {' · '}${precioConDescuento(prod.precio_final_cop, prod.descuento_pct).toLocaleString('es-CO')}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--texto-suave)' }}>Ganancia</span>
                  <span style={{
                    fontSize: '0.78rem', fontWeight: 700,
                    color: '#2E7D32', background: '#E8F5E9',
                    borderRadius: 20, padding: '2px 8px'
                  }}>
                    {prod.porcentaje_ganancia_real || parseFloat(prod.porcentaje_ganancia || 0).toFixed(1)}%
                  </span>
                </div>

                {/* Acciones */}
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={() => toggleActivo(prod)} title={prod.activo ? 'Desactivar' : 'Activar'}
                    style={{ flex: 1, background: prod.activo ? '#FFF3E0' : '#E8F5E9', border: 'none', borderRadius: 10, padding: '8px', color: prod.activo ? '#E65100' : '#1B5E20', cursor: 'pointer', fontSize: '1rem' }}>
                    <RiToggleLine />
                  </button>
                  <button onClick={() => abrirEditar(prod)} title="Editar"
                    style={{ flex: 1, background: '#E3F2FD', border: 'none', borderRadius: 10, padding: '8px', color: '#1565C0', cursor: 'pointer', fontSize: '1rem' }}>
                    <RiEditLine />
                  </button>
                  <button onClick={() => eliminar(prod.id)} title="Eliminar"
                    style={{ flex: 1, background: '#FFEBEE', border: 'none', borderRadius: 10, padding: '8px', color: '#C62828', cursor: 'pointer', fontSize: '1rem' }}>
                    <RiDeleteBinLine />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Form */}
      {/* Descuento para todos los productos */}
      <Modal show={modalDescMasivo} onClose={() => setModalDescMasivo(false)} titulo="🏷️ Descuento a todos los productos">
        <p style={{ fontSize: '0.82rem', color: 'var(--texto-suave)', marginBottom: 14 }}>
          Programa el mismo descuento en todos los productos. Solo rige en esos días; después todos vuelven solos a su precio normal.
          Los toppings no llevan descuento.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10, marginBottom: 12 }}>
          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4, display: 'block' }}>Descuento (%)</label>
            <input className="input-mm" type="number" min="1" max="99" value={descMasivo.pct} onChange={e => setDescMasivo({ ...descMasivo, pct: e.target.value })} />
          </div>
          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4, display: 'block' }}>Desde el día</label>
            <input className="input-mm" type="date" min={hoyLocal()} value={descMasivo.desde}
              onChange={e => setDescMasivo({ ...descMasivo, desde: e.target.value, hasta: !descMasivo.hasta || descMasivo.hasta < e.target.value ? e.target.value : descMasivo.hasta })} />
          </div>
          <div>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4, display: 'block' }}>Hasta el día</label>
            <input className="input-mm" type="date" min={descMasivo.desde || hoyLocal()} value={descMasivo.hasta} onChange={e => setDescMasivo({ ...descMasivo, hasta: e.target.value })} />
          </div>
        </div>
        {productos.some(p => p.descuento_pct && (p.descuento_hasta || '') >= hoyLocal()) && (
          <div style={{ background: '#FFF3E0', borderRadius: 10, padding: '8px 12px', fontSize: '0.78rem', color: '#E65100', marginBottom: 12 }}>
            Ahora hay {productos.filter(p => p.descuento_pct && (p.descuento_hasta || '') >= hoyLocal()).length} producto(s) con descuento programado.
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn-verde" onClick={() => aplicarDescuentoMasivo(false)} disabled={guardandoDescMasivo} style={{ flex: 1 }}>
            {guardandoDescMasivo ? 'Guardando...' : 'Programar a todos'}
          </button>
          <button onClick={() => aplicarDescuentoMasivo(true)} disabled={guardandoDescMasivo} style={{
            padding: '10px 14px', borderRadius: 10, border: 'none', background: '#FFEBEE', color: '#C62828',
            fontFamily: 'Poppins', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer'
          }}>Quitar descuento a todos</button>
        </div>
      </Modal>

      <Modal show={modalForm} onClose={() => setModalForm(false)} titulo={productoSel ? 'Editar producto' : 'Nuevo producto'}>

        {/* Tipo de producto: principal o secundario (variante) */}
        <div style={{ marginBottom: 20 }}>
          <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 8, display: 'block' }}>Tipo de producto *</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: form.producto_padre_id ? 12 : 0 }}>
            <button type="button" onClick={() => setForm({ ...form, producto_padre_id: '' })} style={{
              padding: '11px', borderRadius: 12, border: '2px solid',
              borderColor: !form.producto_padre_id ? 'var(--verde)' : '#E0E0E0',
              background: !form.producto_padre_id ? '#E8F5E9' : '#fff',
              color: !form.producto_padre_id ? 'var(--verde)' : 'var(--texto-suave)',
              fontFamily: 'Poppins', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer'
            }}>⭐ Producto principal</button>
            <button type="button" onClick={() => setForm({ ...form, producto_padre_id: form.producto_padre_id || 'pendiente' })} style={{
              padding: '11px', borderRadius: 12, border: '2px solid',
              borderColor: form.producto_padre_id ? 'var(--naranja)' : '#E0E0E0',
              background: form.producto_padre_id ? '#FFF3E0' : '#fff',
              color: form.producto_padre_id ? 'var(--naranja)' : 'var(--texto-suave)',
              fontFamily: 'Poppins', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer'
            }}>🔗 Producto secundario (variante)</button>
          </div>

          {form.producto_padre_id && (
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 600, marginBottom: 6, display: 'block', color: 'var(--texto-suave)' }}>
                ¿De cuál producto principal es variante? *
              </label>
              <select className="input-mm" value={form.producto_padre_id === 'pendiente' ? '' : form.producto_padre_id}
                onChange={e => setForm({ ...form, producto_padre_id: e.target.value })}>
                <option value="">Selecciona el producto principal...</option>
                {productos
                  .filter(p => !p.producto_padre_id && p.id !== productoSel?.id)
                  .map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
              <div style={{ fontSize: '0.72rem', color: 'var(--texto-suave)', marginTop: 6 }}>
                En el punto de venta y el catálogo, este producto no se mostrará suelto — aparecerá dentro de la ventana de variantes del producto principal elegido.
              </div>
            </div>
          )}
        </div>

        {/* Carpeta (agrupador visual, opcional e independiente del sistema de variantes) */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <label style={{ fontSize: '0.82rem', fontWeight: 600, display: 'block' }}>📁 Carpeta (opcional)</label>
            <button type="button" onClick={abrirModalCarpetas} style={{
              background: 'none', border: 'none', color: 'var(--verde)', fontWeight: 700,
              fontSize: '0.78rem', cursor: 'pointer', fontFamily: 'Poppins'
            }}>+ Nueva carpeta</button>
          </div>
          <select className="input-mm" value={form.carpeta_id} onChange={e => setForm({ ...form, carpeta_id: e.target.value })}>
            <option value="">Sin carpeta (se muestra suelto)</option>
            {carpetasTodas.map(c => (
              <option key={c.id} value={c.id}>
                {c.carpeta_padre_nombre ? `${c.carpeta_padre_nombre} / ${c.nombre}` : c.nombre}
              </option>
            ))}
          </select>
          <div style={{ fontSize: '0.72rem', color: 'var(--texto-suave)', marginTop: 6 }}>
            Si eliges una carpeta, este producto no aparecerá suelto en el catálogo/POS — aparecerá dentro de esa carpeta al hacer clic en ella. La carpeta es solo un agrupador visual (nombre + imagen), no tiene inventario ni costo propio.
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
            <label style={{ fontSize: '0.82rem', fontWeight: 600, whiteSpace: 'nowrap' }}>🔢 Orden:</label>
            <input className="input-mm" type="number" style={{ maxWidth: 100 }}
              value={form.orden}
              onChange={e => setForm({ ...form, orden: e.target.value })} />
            <span style={{ fontSize: '0.72rem', color: 'var(--texto-suave)' }}>menor número = aparece primero (dentro de su carpeta o del catálogo suelto)</span>
          </div>
        </div>

        {/* Imagen */}
        <div style={{ marginBottom: 20 }}>
          <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 8, display: 'block' }}>Imagen del producto</label>
          <div style={{
            border: '2px dashed #E0E0E0', borderRadius: 14,
            height: 160, display: 'flex', alignItems: 'center',
            justifyContent: 'center', cursor: 'pointer',
            overflow: 'hidden', position: 'relative',
            background: previstaImagen ? 'transparent' : 'var(--crema)'
          }}
            onClick={() => document.getElementById('inputImagen').click()}
          >
            {previstaImagen ? (
              <img src={previstaImagen} alt="preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <div style={{ textAlign: 'center', color: 'var(--texto-suave)' }}>
                <RiImageLine style={{ fontSize: 32, marginBottom: 8 }} />
                <div style={{ fontSize: '0.82rem' }}>Click para subir imagen</div>
                <div style={{ fontSize: '0.72rem' }}>JPG, PNG, WEBP — máx 5MB</div>
              </div>
            )}
            <input id="inputImagen" type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImagen} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div style={{ gridColumn: '1/-1' }}>
            <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 6, display: 'block' }}>Nombre *</label>
            <input className="input-mm" placeholder="Ej: Maracuyá con mango" value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} />
          </div>
          <div style={{ gridColumn: '1/-1' }}>
            <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 6, display: 'block' }}>
              Código (SKU)
              <span style={{ marginLeft: 8, fontWeight: 400, color: 'var(--texto-suave)', fontSize: '0.75rem' }}>
                (déjalo vacío para autogenerar)
              </span>
            </label>
            <input className="input-mm" placeholder="Ej: PRD-0001 (automático si lo dejas en blanco)"
              value={form.codigo}
              onChange={e => setForm({ ...form, codigo: e.target.value.toUpperCase() })}
              style={{ fontFamily: 'monospace', letterSpacing: 0.5 }} />
          </div>
          <div style={{ gridColumn: '1/-1' }}>
            <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 6, display: 'block' }}>Descripción</label>
            <textarea className="input-mm" rows={2} placeholder="Descripción del producto..." value={form.descripcion} onChange={e => setForm({ ...form, descripcion: e.target.value })} style={{ resize: 'none' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 6, display: 'block' }}>Categoría</label>
            <select className="input-mm" value={form.categoria_id} onChange={e => setForm({ ...form, categoria_id: e.target.value })}>
              <option value="">Sin categoría</option>
              {categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          <div>
            <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 6, display: 'block' }}>Inventario asociado</label>
            <select className="input-mm" value={form.inventario_id} onChange={e => setForm({ ...form, inventario_id: e.target.value })}>
              <option value="">Sin vincular</option>
              {inventario.map(i => <option key={i.id} value={i.id}>{i.nombre} ({i.cantidad} {i.unidad_medida})</option>)}
            </select>
          </div>

          {/* Costo y precio */}
          <div>
            <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 6, display: 'block' }}>Costo unitario (COP) *</label>
            <input className="input-mm" type="number" step="1" min="0" placeholder="0" value={form.costo_unitario_cop} onChange={e => setForm({ ...form, costo_unitario_cop: e.target.value })} />
          </div>

          {/* Toggle precio manual */}
          <div style={{ gridColumn: '1/-1' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', background: 'var(--crema)', borderRadius: 12 }}>
              <RiMoneyDollarCircleLine style={{ color: 'var(--naranja)', fontSize: '1.2rem' }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>Precio manual</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--texto-suave)' }}>
                  {form.usar_precio_manual ? 'Usando precio manual fijo' : 'Calculando por porcentaje de ganancia'}
                </div>
              </div>
              <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                <input type="checkbox" checked={form.usar_precio_manual} onChange={e => setForm({ ...form, usar_precio_manual: e.target.checked })} style={{ opacity: 0, width: 0, height: 0 }} />
                <span style={{
                  position: 'absolute', cursor: 'pointer', inset: 0,
                  background: form.usar_precio_manual ? 'var(--verde)' : '#ccc',
                  borderRadius: 24, transition: '0.3s'
                }}>
                  <span style={{
                    position: 'absolute', height: 18, width: 18,
                    left: form.usar_precio_manual ? 22 : 3, bottom: 3,
                    background: '#fff', borderRadius: '50%', transition: '0.3s'
                  }} />
                </span>
              </label>
            </div>
          </div>

          {!tasaCop && (
            <div style={{ gridColumn: '1/-1', background: '#FFF3E0', borderRadius: 12, padding: '12px 16px', fontSize: '0.8rem', color: '#E65100', fontWeight: 600 }}>
              ⚠️ No hay tasa COP cargada. Debes registrar una en Tasas de cambio antes de guardar el producto.
            </div>
          )}

          {form.usar_precio_manual ? (
            <div style={{ gridColumn: '1/-1' }}>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 6, display: 'block' }}>Precio de venta manual (COP)</label>
              <input className="input-mm" type="number" step="1" min="0" placeholder="0" value={form.precio_manual_cop} onChange={e => setForm({ ...form, precio_manual_cop: e.target.value })} />
            </div>
          ) : (
            <div style={{ gridColumn: '1/-1' }}>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 6, display: 'block' }}>Porcentaje de ganancia (%)</label>
              <input className="input-mm" type="number" step="0.1" min="0" placeholder="0" value={form.porcentaje_ganancia} onChange={e => setForm({ ...form, porcentaje_ganancia: e.target.value })} />
            </div>
          )}

          {/* Preview precio */}
          {form.costo_unitario_cop && (
            <div style={{ gridColumn: '1/-1', background: '#E8F5E9', borderRadius: 12, padding: '14px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
              <span style={{ fontSize: '0.85rem', color: '#1B5E20', fontWeight: 600 }}>💡 Precio final de venta</span>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--verde)' }}>
                  ${Number(precioCalculadoCop()).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} COP
                </div>
                {precioEstimadoUsd() && (
                  <div style={{ fontSize: '0.72rem', color: 'var(--texto-suave)' }}>≈ ${precioEstimadoUsd()} USD</div>
                )}
              </div>
            </div>
          )}

          {/* Descuento programado */}
          <div style={{ gridColumn: '1/-1' }}>
            {!descuentoAbierto ? (
              <button type="button" data-testid="btn-programar-descuento" onClick={() => {
                setDescuentoAbierto(true);
                setForm(f => ({ ...f, descuento_pct: f.descuento_pct || '10' }));
              }} style={{
                width: '100%', padding: '11px', borderRadius: 12, border: '2px dashed #FFB74D', background: '#FFF8E1',
                color: '#E65100', fontFamily: 'Poppins', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer'
              }}>🏷️ Programar descuento</button>
            ) : (
              <div data-testid="seccion-descuento" style={{ border: '2px solid #FFCC80', background: '#FFF8E1', borderRadius: 12, padding: '14px 16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <span style={{ fontWeight: 700, fontSize: '0.88rem', color: '#E65100' }}>🏷️ Descuento programado</span>
                  <button type="button" onClick={() => { setDescuentoAbierto(false); setForm(f => ({ ...f, descuento_pct: '', descuento_desde: '', descuento_hasta: '' })); }} style={{
                    background: '#FFEBEE', border: 'none', borderRadius: 8, padding: '4px 10px', color: '#C62828',
                    fontFamily: 'Poppins', fontWeight: 600, fontSize: '0.75rem', cursor: 'pointer'
                  }}>Quitar descuento</button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
                  <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4, display: 'block' }}>Descuento (%)</label>
                    <input className="input-mm" type="number" min="1" max="99" step="1" value={form.descuento_pct}
                      onChange={e => setForm({ ...form, descuento_pct: e.target.value })} />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4, display: 'block' }}>Desde el día</label>
                    <input className="input-mm" type="date" min={hoyLocal()} value={form.descuento_desde}
                      onChange={e => setForm({ ...form, descuento_desde: e.target.value, descuento_hasta: !form.descuento_hasta || form.descuento_hasta < e.target.value ? e.target.value : form.descuento_hasta })} />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4, display: 'block' }}>Hasta el día</label>
                    <input className="input-mm" type="date" min={form.descuento_desde || hoyLocal()} value={form.descuento_hasta}
                      onChange={e => setForm({ ...form, descuento_hasta: e.target.value })} />
                  </div>
                </div>
                {Number(form.descuento_pct) > 0 && form.descuento_desde && Number(precioCalculadoCop()) > 0 && (
                  <div style={{ marginTop: 10, fontSize: '0.8rem', color: '#5D4037' }}>
                    {form.descuento_desde === (form.descuento_hasta || form.descuento_desde)
                      ? <>El <strong>{fmtFecha(form.descuento_desde)}</strong></>
                      : <>Del <strong>{fmtFecha(form.descuento_desde)}</strong> al <strong>{fmtFecha(form.descuento_hasta)}</strong></>}
                    {' '}se vende a <strong style={{ color: '#C62828' }}>${precioConDescuento(precioCalculadoCop(), form.descuento_pct).toLocaleString('es-CO')}</strong>
                    {' '}en vez de ${Number(precioCalculadoCop()).toLocaleString('es-CO')}. Después vuelve solo a su precio normal.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Toppings toggle */}
          <div style={{ gridColumn: '1/-1' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', background: 'var(--crema)', borderRadius: 12 }}>
              <span style={{ fontSize: '1.1rem' }}>🍯</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>¿Tiene toppings/adicionales?</div>
              </div>
              <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24 }}>
                <input type="checkbox" checked={form.tiene_toppings} onChange={e => setForm({ ...form, tiene_toppings: e.target.checked, toppings_ids: [] })} style={{ opacity: 0, width: 0, height: 0 }} />
                <span style={{
                  position: 'absolute', cursor: 'pointer', inset: 0,
                  background: form.tiene_toppings ? 'var(--naranja)' : '#ccc',
                  borderRadius: 24, transition: '0.3s'
                }}>
                  <span style={{
                    position: 'absolute', height: 18, width: 18,
                    left: form.tiene_toppings ? 22 : 3, bottom: 3,
                    background: '#fff', borderRadius: '50%', transition: '0.3s'
                  }} />
                </span>
              </label>
            </div>
          </div>

          {/* Aviso: aún no hay toppings creados en el sistema */}
          {form.tiene_toppings && toppings.filter(t => t.activo !== false).length === 0 && (
            <div style={{ gridColumn: '1/-1', background: '#FFF3E0', borderRadius: 12, padding: '14px 16px', fontSize: '0.82rem', color: '#E65100' }}>
              ⚠️ Todavía no has creado ningún topping. Ve a <strong>Toppings / Extras</strong> en el menú, créalos primero, y luego vuelve aquí para asignarlos a este producto.
            </div>
          )}

          {/* Selección de toppings */}
          {form.tiene_toppings && toppings.filter(t => t.activo !== false).length > 0 && (
            <div style={{ gridColumn: '1/-1' }}>
              <label style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 10, display: 'block' }}>Toppings disponibles para este producto</label>
              <div style={{ border: '2px solid #E0E0E0', borderRadius: 12, overflow: 'hidden' }}>
                {toppings.filter(t => t.activo !== false).map((t, idx) => (
                  <div
                    key={t.id}
                    role="button"
                    onClick={() => toggleTopping(t.id)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 12,
                      padding: '10px 14px',
                      borderTop: idx === 0 ? 'none' : '1px solid #F0F0F0',
                      background: form.toppings_ids.includes(t.id) ? '#FFF3E0' : '#fff',
                      cursor: 'pointer', transition: 'background 0.15s'
                    }}
                  >
                    <span style={{
                      width: 20, height: 20, borderRadius: 6, flexShrink: 0,
                      border: '2px solid', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      borderColor: form.toppings_ids.includes(t.id) ? 'var(--naranja)' : '#CCC',
                      background: form.toppings_ids.includes(t.id) ? 'var(--naranja)' : '#fff',
                      color: '#fff', fontSize: '0.75rem'
                    }}>
                      {form.toppings_ids.includes(t.id) && '✓'}
                    </span>
                    <span style={{
                      flex: 1, fontFamily: 'Poppins', fontWeight: 600, fontSize: '0.85rem',
                      color: form.toppings_ids.includes(t.id) ? 'var(--naranja)' : 'var(--texto-suave)'
                    }}>
                      {t.nombre}
                    </span>
                    <span style={{ fontFamily: 'Poppins', fontWeight: 700, fontSize: '0.82rem', color: form.toppings_ids.includes(t.id) ? 'var(--naranja)' : '#9E9E9E' }}>
                      {parseFloat(t.precio_usd) > 0 ? `+$${parseFloat(t.precio_usd).toFixed(2)}` : 'Gratis'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── Sección de Insumos (receta) ── */}
        <div style={{ marginTop: 24, borderTop: '2px dashed #E0E0E0', paddingTop: 20 }}>
          <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: 4 }}>📦 Insumos que consume este producto</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--texto-suave)', marginBottom: 16 }}>
            Al vender 1 unidad se descontará la cantidad indicada de cada insumo.
          </div>

          {/* Lista de insumos agregados */}
          {receta.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
              {receta.map((ins, idx) => (
                <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#F9F9F9', borderRadius: 10, padding: '10px 14px' }}>
                  <div style={{ flex: 1, fontSize: '0.85rem', fontWeight: 600 }}>
                    {ins.insumo_nombre || inventario.find(i => i.id === parseInt(ins.inventario_id))?.nombre || `Insumo #${ins.inventario_id}`}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--naranja)', fontWeight: 700, minWidth: 80 }}>
                    {ins.cantidad_requerida} {ins.unidad || ''}
                  </div>
                  <button onClick={() => setReceta(r => r.filter((_, i) => i !== idx))}
                    style={{ background: '#FFEBEE', border: 'none', borderRadius: 8, padding: '5px 8px', color: '#C62828', cursor: 'pointer', fontSize: '0.85rem' }}>
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Agregar nuevo insumo */}
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: 8, alignItems: 'end' }}>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4, display: 'block', color: 'var(--texto-suave)' }}>Insumo</label>
              <select className="input-mm" value={nuevoInsumo.inventario_id}
                onChange={e => setNuevoInsumo(n => ({ ...n, inventario_id: e.target.value }))}>
                <option value="">Seleccionar insumo...</option>
                {inventario.map(i => (
                  <option key={i.id} value={i.id}>
                    {i.nombre} (stock: {i.cantidad} {i.unidad_medida || ''})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4, display: 'block', color: 'var(--texto-suave)' }}>Cantidad</label>
              <input className="input-mm" type="number" step="0.01" min="0.01" placeholder="Ej: 150"
                value={nuevoInsumo.cantidad_requerida}
                onChange={e => setNuevoInsumo(n => ({ ...n, cantidad_requerida: e.target.value }))} />
            </div>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: 4, display: 'block', color: 'var(--texto-suave)' }}>Unidad</label>
              <input className="input-mm" placeholder="g, ml, kg..." value={nuevoInsumo.unidad}
                onChange={e => setNuevoInsumo(n => ({ ...n, unidad: e.target.value }))} />
            </div>
            <button
              onClick={() => {
                if (!nuevoInsumo.inventario_id || !nuevoInsumo.cantidad_requerida || parseFloat(nuevoInsumo.cantidad_requerida) <= 0) {
                  toast.error('Selecciona un insumo y una cantidad válida');
                  return;
                }
                const yaExiste = receta.some(r => String(r.inventario_id) === String(nuevoInsumo.inventario_id));
                if (yaExiste) {
                  toast.error('Este insumo ya está en la receta');
                  return;
                }
                const insumoInfo = inventario.find(i => i.id === parseInt(nuevoInsumo.inventario_id));
                setReceta(r => [...r, {
                  inventario_id: parseInt(nuevoInsumo.inventario_id),
                  cantidad_requerida: parseFloat(nuevoInsumo.cantidad_requerida),
                  unidad: nuevoInsumo.unidad,
                  insumo_nombre: insumoInfo?.nombre || ''
                }]);
                setNuevoInsumo({ inventario_id: '', cantidad_requerida: '', unidad: '' });
              }}
              style={{ background: 'var(--verde)', color: '#fff', border: 'none', borderRadius: 10, padding: '10px 14px', cursor: 'pointer', fontFamily: 'Poppins', fontWeight: 700, fontSize: '1.1rem', whiteSpace: 'nowrap' }}>
              +
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 12, marginTop: 24, justifyContent: 'flex-end' }}>
          <button onClick={() => setModalForm(false)} style={{ padding: '10px 20px', borderRadius: 12, border: '1px solid #E0E0E0', background: '#fff', cursor: 'pointer', fontFamily: 'Poppins', fontWeight: 600 }}>
            Cancelar
          </button>
          <button className="btn-verde" onClick={guardar} disabled={guardando || !tasaCop}>
            {guardando ? <span className="spinner-border spinner-border-sm me-2" /> : null}
            {guardando ? 'Guardando...' : productoSel ? 'Actualizar' : 'Crear producto'}
          </button>
        </div>
      </Modal>

      {/* Modal gestión de carpetas */}
      <Modal show={modalCarpetas} onClose={() => setModalCarpetas(false)} titulo="📁 Carpetas de productos">
        {/* Breadcrumb de navegación entre carpeta y subcarpetas */}
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
          <button onClick={volverRaizCarpetasAdmin} style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: pilaCarpetasAdmin.length === 0 ? 'var(--verde)' : '#fff',
            color: pilaCarpetasAdmin.length === 0 ? '#fff' : 'var(--texto-suave)',
            border: '2px solid #E0E0E0', borderRadius: 10,
            padding: '6px 10px', fontFamily: 'Poppins', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer'
          }}>
            🏠 Raíz
          </button>
          {pilaCarpetasAdmin.map((c, idx) => (
            <span key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ color: 'var(--texto-suave)' }}>/</span>
              <button
                onClick={() => irANivelCarpetasAdmin(idx)}
                disabled={idx === pilaCarpetasAdmin.length - 1}
                style={{
                  background: idx === pilaCarpetasAdmin.length - 1 ? 'var(--verde)' : '#fff',
                  color: idx === pilaCarpetasAdmin.length - 1 ? '#fff' : 'var(--texto-suave)',
                  border: '2px solid #E0E0E0', borderRadius: 10,
                  padding: '6px 10px', fontFamily: 'Poppins', fontWeight: 700, fontSize: '0.78rem',
                  cursor: idx === pilaCarpetasAdmin.length - 1 ? 'default' : 'pointer'
                }}>
                📁 {c.nombre}
              </button>
            </span>
          ))}
          {pilaCarpetasAdmin.length > 0 && (
            <button
              onClick={() => abrirEditarCarpeta(pilaCarpetasAdmin[pilaCarpetasAdmin.length - 1])}
              title="Cambiar la foto o el nombre de esta carpeta"
              style={{
                marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6,
                background: '#E3F2FD', color: '#1565C0', border: 'none', borderRadius: 10,
                padding: '7px 12px', fontFamily: 'Poppins', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer'
              }}>
              <RiEditLine /> Editar esta carpeta
            </button>
          )}
        </div>

        {carpetaSel && (
          <div style={{ background: '#E3F2FD', color: '#1565C0', borderRadius: 10, padding: '8px 12px', fontSize: '0.78rem', marginBottom: 10 }}>
            ✏️ Editando <strong>{carpetaSel.nombre}</strong>: toca el cuadro de la foto para cambiarla y pulsa <strong>Actualizar carpeta</strong>.
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, marginBottom: 16, alignItems: 'flex-start' }}>
          <div style={{
            width: 64, height: 64, borderRadius: 12, background: 'var(--crema)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            overflow: 'hidden', flexShrink: 0, position: 'relative'
          }}>
            {carpetaPrevista ? (
              <img src={carpetaPrevista} alt="preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <RiImageLine style={{ fontSize: 26, color: '#BDBDBD' }} />
            )}
            <input type="file" accept="image/*" onChange={handleCarpetaImagen}
              style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} />
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input className="input-mm"
              placeholder={nivelActualId ? 'Nombre de la subcarpeta (ej: Grande)' : 'Nombre de la carpeta (ej: Maracumango)'}
              value={carpetaForm.nombre}
              onChange={e => setCarpetaForm({ ...carpetaForm, nombre: e.target.value })} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <label style={{ fontSize: '0.78rem', color: 'var(--texto-suave)', whiteSpace: 'nowrap' }}>Orden:</label>
              <input className="input-mm" type="number" style={{ maxWidth: 90 }}
                value={carpetaForm.orden}
                onChange={e => setCarpetaForm({ ...carpetaForm, orden: e.target.value })} />
              <span style={{ fontSize: '0.72rem', color: 'var(--texto-suave)' }}>menor número = aparece primero</span>
            </div>
            {nivelActualId && !carpetaSel && (
              <div style={{ fontSize: '0.72rem', color: 'var(--texto-suave)' }}>
                Se creará como subcarpeta de <strong>{pilaCarpetasAdmin[pilaCarpetasAdmin.length - 1].nombre}</strong>.
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn-verde" onClick={guardarCarpeta} disabled={guardandoCarpeta} style={{ flex: 1 }}>
                {guardandoCarpeta ? 'Guardando...' : carpetaSel ? 'Actualizar carpeta' : nivelActualId ? 'Crear subcarpeta' : 'Crear carpeta'}
              </button>
              {carpetaSel && (
                <button onClick={abrirCrearCarpeta} style={{
                  padding: '10px 14px', borderRadius: 10, border: '1px solid #E0E0E0',
                  background: '#fff', cursor: 'pointer', fontFamily: 'Poppins', fontWeight: 600, fontSize: '0.8rem'
                }}>Cancelar</button>
              )}
            </div>
          </div>
        </div>

        <div style={{ borderTop: '1px solid #F0F0F0', paddingTop: 14 }}>
          {carpetas.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 20, color: 'var(--texto-suave)', fontSize: '0.85rem' }}>
              {nivelActualId ? 'Esta carpeta todavía no tiene subcarpetas.' : 'Todavía no has creado ninguna carpeta.'}
            </div>
          ) : carpetas.map(c => (
            <div key={c.id} style={{
              display: 'flex', alignItems: 'center', gap: 12, padding: '10px 8px',
              borderBottom: '1px solid #F5F5F5', opacity: c.activo ? 1 : 0.5
            }}>
              <div
                onClick={() => entrarSubcarpetaAdmin(c)}
                title="Ver subcarpetas"
                style={{ width: 40, height: 40, borderRadius: 8, background: 'var(--crema)', overflow: 'hidden', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                {c.imagen_url ? <img src={c.imagen_url} alt={c.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <RiImageLine style={{ color: '#BDBDBD' }} />}
              </div>
              <div style={{ flex: 1, cursor: 'pointer' }} onClick={() => entrarSubcarpetaAdmin(c)}>
                <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{c.nombre}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--texto-suave)' }}>
                  {c.total_productos || 0} producto(s) · {c.total_subcarpetas || 0} subcarpeta(s)
                </div>
              </div>
              <button onClick={() => entrarSubcarpetaAdmin(c)} title="Ver subcarpetas"
                style={{ background: '#F3E5F5', border: 'none', borderRadius: 8, padding: '6px 8px', color: '#6A1B9A', cursor: 'pointer' }}>
                📂
              </button>
              <button onClick={() => toggleActivoCarpeta(c)} title={c.activo ? 'Desactivar' : 'Activar'}
                style={{ background: c.activo ? '#FFF3E0' : '#E8F5E9', border: 'none', borderRadius: 8, padding: '6px 8px', color: c.activo ? '#E65100' : '#1B5E20', cursor: 'pointer' }}>
                <RiToggleLine />
              </button>
              <button onClick={() => abrirEditarCarpeta(c)} title="Editar"
                style={{ background: '#E3F2FD', border: 'none', borderRadius: 8, padding: '6px 8px', color: '#1565C0', cursor: 'pointer' }}>
                <RiEditLine />
              </button>
              <button onClick={() => eliminarCarpeta(c.id)} title="Eliminar"
                style={{ background: '#FFEBEE', border: 'none', borderRadius: 8, padding: '6px 8px', color: '#C62828', cursor: 'pointer' }}>
                <RiDeleteBinLine />
              </button>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}