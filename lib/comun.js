// 7eloop · configuración compartida de la tienda y el panel
window.SEVEN = (() => {
  const URL = 'https://vlnlkyqinkegzzuxbmlc.supabase.co';
  const KEY = 'sb_publishable_TUc5e99CYR1ndmLGupjmsQ_kLw7FgSP'; // clave pública (va en la página por diseño)
  const WHATSAPP = '573114200320'; // número comercial de 7eloop
  const db = supabase.createClient(URL, KEY);

  const CATEGORIAS = [
    ['chaquetas', 'Chaquetas'], ['buzos', 'Buzos'], ['camisas', 'Camisas'],
    ['camisetas', 'Camisetas'], ['pantalones', 'Pantalones'], ['accesorios', 'Accesorios'], ['otros', 'Otros']
  ];
  const GENEROS = [['unisex', 'Unisex'], ['hombre', 'Hombre'], ['mujer', 'Mujer']];
  const ESTADOS = ['Nueva con etiqueta', 'Como nueva', 'Buen estado', 'Con detalles'];

  const fmt = n => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-CO');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = s => Math.max(0, Math.round(Number(String(s ?? '').replace(/[^\d]/g, '')) || 0));
  const wa = texto => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(texto)}`;
  const etiqueta = (lista, v) => (lista.find(x => x[0] === v) || [v, v])[1];
  const fotoUrl = p => db.storage.from('fotos').getPublicUrl(p).data.publicUrl;

  // Prepara la foto para subirla: hasta 2400 px y JPG de alta calidad (nunca la agranda).
  async function prepararFoto(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
  }

  // ── Conexión con 7eloop Ledger (misma página, mismo navegador) ──
  // El vínculo prenda de la ledger ↔ prenda de la tienda se guarda en costos.notas = "ledger:<id>".
  const leerLedger = () => { try { return JSON.parse(localStorage.getItem('micaja.v1') || 'null'); } catch { return null; } };
  const vendidasLedger = d => { const v = new Set(); for (const m of Object.values(d?.movs || {})) if (m && m.t === 'venta') for (const i of m.items || []) if (i.pid) v.add(i.pid); return v; };
  async function vinculos() {
    const {data, error} = await db.from('costos').select('producto_id,notas').like('notas', 'ledger:%');
    if (error) throw error;
    const m = {}; for (const c of data || []) m[c.notas.slice(7)] = c.producto_id; return m;
  }
  const normal = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  // Cada prenda vendida en la ledger, con su clave estable (id del inventario o movimiento:posición).
  function ventasLedger(d) {
    const out = [];
    for (const m of Object.values(d?.movs || {})) {
      if (!m || m.t !== 'venta') continue;
      const its = m.items || [];
      its.forEach((i, k) => {
        const pr = i.pid && d.prods ? d.prods[i.pid] : null;
        out.push({clave: i.pid || `mov:${m.id}:${k}`, n: i.n || pr?.n || '', b: i.b || pr?.b || '',
          c: Math.round(Number(i.c ?? pr?.c ?? 0)) || 0, p: Math.round(Number(i.p) || (its.length === 1 ? Number(m.monto) : 0) || 0), f: Number(m.f) || 0});
      });
    }
    return out;
  }
  function puntaje(v, p, costo) {
    let s = 0;
    const vb = normal(v.b), pb = normal(p.marca), pn = normal(p.nombre);
    if (vb && pb && vb.slice(0, 4) === pb.slice(0, 4)) s += 3;
    if (v.c > 0 && costo === v.c) s += 3;
    const pal = new Set(pn.split(' ').filter(w => w.length >= 4));
    for (const w of new Set(normal(v.n).split(' '))) if (w.length >= 4 && pal.has(w)) s += 1;
    return s;
  }
  const leeJ = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
  // Lo que se hace en el panel (vender, subir prenda) también llega a la ledger de este equipo.
  // Venta del panel → movimiento "tv<id>"; prenda subida en el panel → inventario "tp<id>".
  // Solo cuenta lo hecho desde que existe esta conexión, para no repetir ventas viejas.
  async function traerALedger(uid, ps, cs, ajenas) {
    const K = 'seven.tv', D = 'seven.desde';
    if (!localStorage.getItem(D)) localStorage.setItem(D, String(Date.now() - 60000));
    const desde = Number(localStorage.getItem(D));
    const {data: vs, error} = await db.from('ventas').select('*').eq('vendedor_id', uid); if (error) throw error;
    const nota = {}, costo = {}; for (const c of cs) { nota[c.producto_id] = c.notas || ''; costo[c.producto_id] = c.costo; }
    const P = {}; for (const p of ps) P[p.id] = p;
    // Desde aquí hasta guardar no hay esperas: se lee lo último y se escribe de una.
    const d = leerLedger(); d.prods ||= {}; d.clis ||= {}; d.movs ||= {};
    const seg = leeJ(K, {}), tareas = [], filas = {}; let n = 0;
    const vendidos = vendidasLedger(d), ligadas = new Set(Object.values(nota).filter(x => x.startsWith('ledger:')).map(x => x.slice(7)));
    for (const p of ps) {   // prendas nuevas subidas en el panel
      if (ajenas.has(p.id) || !(p.id in nota) || nota[p.id] || !['disponible', 'apartada'].includes(p.publicacion) || new Date(p.creado).getTime() < desde) continue;
      const cand = Object.values(d.prods).filter(x => x && x.id && !vendidos.has(x.id) && !ligadas.has(x.id))
        .map(x => [puntaje({b: x.b, n: x.n, c: Math.round(x.c || 0)}, p, costo[p.id]), x]).sort((a, b) => b[0] - a[0]);
      let clave = cand.length && cand[0][0] >= 5 && (cand.length < 2 || cand[0][0] > cand[1][0]) ? cand[0][1].id : null;
      if (!clave) {
        clave = 'tp' + p.id; const fotos = (p.fotos || []).slice(0, 3).map(fotoUrl);
        d.prods[clave] = {id: clave, f: new Date(p.creado).getTime(), n: p.nombre, b: p.marca || '', c: costo[p.id] || 0, img: fotos[0] || '', fotos, nota: p.talla ? 'Talla ' + p.talla : ''}; n++;
      }
      nota[p.id] = 'ledger:' + clave; ligadas.add(clave);
      tareas.push(() => db.from('costos').update({notas: nota[p.id]}).eq('producto_id', p.id));
    }
    for (const k of Object.keys(d.prods)) if (k.startsWith('tp') && !vendidos.has(k) && !P[k.slice(2)]) { delete d.prods[k]; n++; }   // la borraron en el panel
    for (const v of vs || []) {
      filas[v.id] = v; const id = 'tv' + v.id, m = d.movs[id], p = P[v.producto_id];
      if (ajenas.has(v.producto_id)) continue;
      if (m) { seg[v.id] = v.producto_id;
        if (m.monto !== v.precio_venta) tareas.push(() => db.from('ventas').update({precio_venta: Math.round(m.monto)}).eq('id', v.id));   // la corrigieron en la ledger
        continue; }
      if (v.id in seg) {   // la borraron en la ledger: vuelve a estar disponible
        tareas.push(() => db.from('ventas').delete().eq('id', v.id));
        if (p && p.publicacion === 'vendida') tareas.push(() => db.from('productos').update({publicacion: 'disponible', precio_vendido: null}).eq('id', p.id));
        if (p && (nota[p.id] || '').startsWith('ledger:mov:tv')) tareas.push(() => db.from('costos').update({notas: null}).eq('producto_id', p.id));
        delete seg[v.id]; n++; continue;
      }
      if (new Date(v.fecha).getTime() < desde) continue;
      const clave = (nota[v.producto_id] || '').startsWith('ledger:') ? nota[v.producto_id].slice(7) : null;
      if (clave && (vendidos.has(clave) || (clave.startsWith('mov:') && d.movs[clave.split(':')[1]]))) continue;   // ya estaba vendida en la ledger
      const pid = clave && d.prods[clave] ? clave : null;
      let cli = null; const cn = (v.cliente_nombre || '').trim();
      if (cn) { const ya = Object.values(d.clis).find(c => c && normal(c.n) === normal(cn)); cli = ya ? ya.id : 'tc' + v.id; if (!ya) d.clis[cli] = {id: cli, n: cn, tel: v.cliente_tel || ''}; }
      const extra = (v.envio || 0) + (v.otros_gastos || 0);
      d.movs[id] = {id, t: 'venta', f: new Date(v.fecha).getTime(), monto: v.precio_venta, ins: d.cfg?.main?.ins ?? 1000, extra, extraCat: extra ? (v.otros_gastos ? 'Otro' : 'Envío') : null, metodo: 'Efectivo', cli,
        items: [{n: p?.nombre || v.descripcion || 'Venta', b: p?.marca || '', q: 1, p: v.precio_venta, c: v.costo || 0, ...(pid ? {pid} : {})}]};
      if (pid) vendidos.add(pid); else if (p) tareas.push(() => db.from('costos').update({notas: `ledger:mov:${id}:0`}).eq('producto_id', p.id));
      seg[v.id] = v.producto_id; n++;
    }
    for (const id of Object.keys(seg)) if (!filas[id]) { if (d.movs['tv' + id]) { delete d.movs['tv' + id]; n++; } delete seg[id]; }   // la borraron en el panel
    if (n) guardarLedger(d);   // si no hay espacio, falla aquí y no se toca nada más
    localStorage.setItem(K, JSON.stringify(seg));
    for (const t of tareas) { const {error: e} = await t(); if (e) throw e; }
    return {n, tareas: tareas.length};
  }
  const conLedger = d => !!d && Object.keys(d.prods || {}).length + Object.keys(d.movs || {}).length > 0;
  // ── La misma ledger en todos los equipos del administrador ──
  // Cada movimiento, prenda y cliente es una fila privada en ledger_datos. "seven.nube" guarda, por fila,
  // la huella de lo último que este equipo tenía igual a la nube: así se sabe quién cambió qué.
  const orden = x => Array.isArray(x) ? x.map(orden) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().filter(k => x[k] !== undefined).map(k => [k, orden(x[k])])) : x;
  function huella(o) {
    const s = JSON.stringify(orden(o)); let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36) + s.length.toString(36);
  }
  const TIPOS = ['movs', 'prods', 'clis', 'cfg'], NUBE = 'seven.nube';
  const guardarLedger = d => { localStorage.setItem('micaja.v1', JSON.stringify(d)); dispatchEvent(new Event('seven:ledger')); };
  const esFoto = f => typeof f === 'string' && f.startsWith('data:');
  const sinFoto = o => { const c = {...o}; if (esFoto(c.img)) c.img = ''; if (Array.isArray(c.fotos)) c.fotos = c.fotos.filter(f => !esFoto(f)); return c; };
  async function nube(uid) {
    const T = () => db.from('ledger_datos'), filas = {};
    for (let i = 0; ; i += 1000) {
      const {data, error} = await T().select('k,id,act,borrado').eq('dueno', uid).order('k').order('id').range(i, i + 999);
      if (error) { if (/PGRST205|42P01/.test(error.code || '')) return null; throw error; }   // aún no existe la tabla
      for (const r of data) filas[r.k + '/' + r.id] = r;
      if (data.length < 1000) break;
    }
    const base = () => { let b = leeJ(NUBE, null); if (!b || b.uid !== uid) b = {uid, m: {}}; const d = leerLedger();
      if (!conLedger(d)) b.m = {};   // equipo nuevo o sin datos: nunca se toma como "borré todo"
      return b; };
    // 1. Bajar lo que cambió en otro equipo
    let b = base(); const bajar = {};
    for (const [c, r] of Object.entries(filas)) if (!r.borrado && b.m[c]?.a !== r.act) (bajar[r.k] ||= []).push(r.id);
    const valor = {};
    for (const k of Object.keys(bajar)) for (let i = 0; i < bajar[k].length; i += 40) {
      const {data, error} = await T().select('id,v,act').eq('dueno', uid).eq('k', k).in('id', bajar[k].slice(i, i + 40)); if (error) throw error;
      for (const r of data) valor[k + '/' + r.id] = r;
    }
    // 2. Mezclar. Sin esperas entre leer y guardar.
    const d = leerLedger() || {}; for (const k of TIPOS) d[k] ||= {}; b = base();
    const vivos = Object.values(filas).filter(r => !r.borrado && r.k !== 'cfg' && r.k !== 'clis').length, propios = Object.keys(d.movs).length + Object.keys(d.prods).length;
    let n = 0; const llegaron = [];
    for (const [c, r] of Object.entries(filas)) {
      if (b.m[c]?.a === r.act) continue;
      const mio = d[r.k][r.id], h = mio && huella(mio), antes = b.m[c];
      const cambie = antes ? h !== antes.h : !!mio;   // lo toqué aquí y todavía no lo he subido
      if (r.borrado) {
        if (cambie && mio) { b.m[c] = {h: '', a: r.act}; continue; }   // lo edité aquí: gana la edición
        if (mio) { delete d[r.k][r.id]; n++; } delete b.m[c]; continue;
      }
      const v = valor[c]; if (!v) continue;
      const hv = huella(v.v);
      if (h === hv) { b.m[c] = {h, a: v.act}; continue; }
      if (cambie && (antes || propios > vivos)) { b.m[c] = {h: antes ? antes.h : '', a: v.act}; continue; }   // gana lo de aquí y se sube abajo
      d[r.k][r.id] = v.v; b.m[c] = {h: hv, a: v.act}; n++; llegaron.push([r.k, r.id, c]);
    }
    if (n) {
      // Si no caben todas las fotos en este equipo, se dejan sin foto las vendidas y las más viejas. Los números van completos.
      const ven = vendidasLedger(d), cand = llegaron.filter(([k, id]) => huella(sinFoto(d[k][id])) !== huella(d[k][id]))
        .sort((x, y) => (ven.has(y[1]) || y[0] === 'movs') - (ven.has(x[1]) || x[0] === 'movs') || (d[x[0]][x[1]].f || 0) - (d[y[0]][y[1]].f || 0));
      for (;;) {
        try { guardarLedger(d); break; } catch (e) {
          if (!cand.length) throw e;
          for (const [k, id, c] of cand.splice(0, 5)) { d[k][id] = sinFoto(d[k][id]); b.m[c] = {h: huella(d[k][id]), a: b.m[c].a, s: 1}; }
        }
      }
    }
    localStorage.setItem(NUBE, JSON.stringify(b));
    // 3. Subir lo de este equipo
    const subir = [];
    if (conLedger(d)) {
      for (const k of TIPOS) for (const [id, o] of Object.entries(d[k])) { const c = k + '/' + id, h = huella(o); if (b.m[c]?.h !== h) subir.push({c, h, dueno: uid, k, id, v: o, borrado: false}); }
      for (const c of Object.keys(b.m)) { const i = c.indexOf('/'), k = c.slice(0, i), id = c.slice(i + 1); if (!d[k]?.[id]) subir.push({c, dueno: uid, k, id, borrado: true}); }
    }
    for (const x of subir) if (!x.borrado && b.m[x.c]?.s) {   // aquí no cupo la foto: se conserva la de la nube
      const {data, error} = await T().select('v').eq('dueno', uid).eq('k', x.k).eq('id', x.id).maybeSingle(); if (error) throw error;
      if (data?.v && !x.v.img && !(x.v.fotos || []).length) x.v = {...x.v, img: data.v.img, fotos: data.v.fotos}; else delete b.m[x.c].s;
    }
    const mandar = async (g, borr) => {
      const {data, error} = await T().upsert(g.map(({dueno, k, id, v}) => borr ? {dueno, k, id, borrado: true} : {dueno, k, id, v, borrado: false}), {onConflict: 'dueno,k,id'}).select('k,id,act'); if (error) throw error;
      const bb = leeJ(NUBE, b); const act = {}; for (const r of data) act[r.k + '/' + r.id] = r.act;
      for (const x of g) if (borr) delete bb.m[x.c]; else bb.m[x.c] = {h: x.h, a: act[x.c], ...(bb.m[x.c]?.s && b.m[x.c]?.s ? {s: 1} : {})};
      localStorage.setItem(NUBE, JSON.stringify(bb));
    };
    for (const borr of [false, true]) { const l = subir.filter(x => x.borrado === borr); for (let i = 0; i < l.length; i += 20) await mandar(l.slice(i, i + 20), borr); }
    return {bajadas: n, subidas: subir.length};
  }
  // Una sola sincronización a la vez, aunque la ledger, el Admin y la tienda estén abiertos juntos.
  const turno = fn => navigator.locks ? navigator.locks.request('seven.sync', fn) : fn();
  let enCurso = false, otra = false, rol = {};
  async function sincronizar() {
    if (enCurso) { otra = true; return null; } enCurso = true;
    try { return await turno(sincronizar1); } finally { enCurso = false; if (otra) { otra = false; setTimeout(() => sincronizar().catch(e => console.warn(e)), 50); } }
  }
  async function sincronizar1() {
    {
      const {data: {session}} = await db.auth.getSession(); if (!session) return null;
      const uid = session.user.id;
      if (!(uid in rol)) { const {data, error} = await db.from('perfiles').select('rol').eq('id', uid).single(); if (error) throw error; rol[uid] = data.rol; }
      if (rol[uid] !== 'admin') return null;   // la ledger es solo del administrador
      const nb = await nube(uid);
      let d = leerLedger(); if (!d || !d.movs) return {vendidas: 0, cambios: 0, vinculadas: 0, nuevas: 0, traidas: 0, nube: nb};
      const leer = async () => { const [{data: a, error: e1}, {data: b, error: e2}] = await Promise.all([
        db.from('costos').select('producto_id,costo,notas'),
        db.from('productos').select('*').eq('vendedor_id', uid)]); if (e1) throw e1; if (e2) throw e2; return [a || [], b || []]; };
      let [cs, ps] = await leer(), traidas = 0;
      if (conLedger(d)) {
        const t = await traerALedger(uid, ps, cs, new Set(cs.filter(c => (c.notas || '').startsWith('aliado:')).map(c => c.producto_id)));
        traidas = t.n; if (t.n && nb) await nube(uid); if (t.n || t.tareas) { [cs, ps] = await leer(); d = leerLedger(); }
      }
      const conPV = ps.length > 0 && 'precio_vendido' in ps[0];
      const mapa = {}, costo = {}, P = {};
      for (const c of cs || []) { costo[c.producto_id] = c.costo; if ((c.notas || '').startsWith('ledger:')) mapa[c.notas.slice(7)] = c.producto_id; }
      const ajenas = new Set((cs || []).filter(c => (c.notas || '').startsWith('aliado:')).map(c => c.producto_id));   // de un aliado: la ledger no las toca
      for (const p of ps) if (!ajenas.has(p.id)) P[p.id] = p;
      const ligados = new Set(Object.values(mapa)), ventas = ventasLedger(d), V = {};
      for (const v of ventas) V[v.clave] = v;
      // Conecta sola cada venta nueva con su prenda de la tienda (marca, costo y nombre; solo si no hay dudas).
      const nuevos = [];
      for (const v of ventas) {
        if (mapa[v.clave]) continue;
        const cand = ps.filter(p => !ligados.has(p.id) && !ajenas.has(p.id) && ['disponible', 'apartada', 'vendida'].includes(p.publicacion)
          && (!v.f || new Date(p.creado).getTime() <= v.f + 43200000))
          .map(p => [puntaje(v, p, costo[p.id] ?? -1), p]).sort((a, b) => b[0] - a[0]);
        if (cand.length && cand[0][0] >= 5 && (cand.length < 2 || cand[0][0] > cand[1][0])) {
          const p = cand[0][1]; mapa[v.clave] = p.id; ligados.add(p.id);
          nuevos.push({producto_id: p.id, costo: costo[p.id] ?? v.c, notas: 'ledger:' + v.clave});
        }
      }
      if (nuevos.length) { const {error} = await db.from('costos').upsert(nuevos); if (error) throw error; }
      const marcadas = new Set(JSON.parse(localStorage.getItem('seven.vendidasLedger') || '[]'));
      let n = 0; const vendidas = [];
      for (const [clave, pid] of Object.entries(mapa)) {
        const p = P[pid]; if (!p) continue;
        const v = V[clave];
        if (v) {
          vendidas.push(pid);
          const cambio = {};
          if (p.publicacion !== 'vendida') cambio.publicacion = 'vendida';
          if (conPV && v.p > 0 && p.precio_vendido !== v.p) cambio.precio_vendido = v.p;
          if (Object.keys(cambio).length) { const {error} = await db.from('productos').update(cambio).eq('id', pid); if (error) throw error; if (cambio.publicacion) n++; }
        } else if (!clave.startsWith('mov:') && d.prods && d.prods[clave] && p.publicacion === 'vendida' && marcadas.has(pid)) {
          const cambio = {publicacion: 'disponible'}; if (conPV) cambio.precio_vendido = null;
          const {error} = await db.from('productos').update(cambio).eq('id', pid); if (error) throw error; n++;
        }
      }
      localStorage.setItem('seven.vendidasLedger', JSON.stringify(vendidas));
      return {vendidas: vendidas.length, cambios: n, vinculadas: Object.keys(mapa).length, nuevas: nuevos.length, conPV, traidas, nube: nb};
    }
  }
  // Si la columna precio_vendido aún no existe en la base de datos, repite sin ella.
  async function sinPV(fn, campos) {
    let r = await fn(campos);
    if (r.error && /precio_vendido/.test(r.error.message || '')) { const c = {...campos}; delete c.precio_vendido; r = await fn(c); }
    return r;
  }

  return { db, CATEGORIAS, GENEROS, ESTADOS, fmt, esc, num, wa, etiqueta, fotoUrl, prepararFoto, WHATSAPP, leerLedger, vendidasLedger, vinculos, sincronizar, conLedger, ventasLedger, sinPV };
})();
