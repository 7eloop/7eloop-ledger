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
  let enCurso = false;
  async function sincronizar() {
    if (enCurso) return null; enCurso = true;
    try {
      const d = leerLedger(); if (!d || !d.movs) return null;
      const {data: {session}} = await db.auth.getSession(); if (!session) return null;
      const [{data: cs, error: e1}, {data: ps, error: e2}] = await Promise.all([
        db.from('costos').select('producto_id,costo,notas'),
        db.from('productos').select('*').eq('vendedor_id', session.user.id)]);
      if (e1) throw e1; if (e2) throw e2;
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
      return {vendidas: vendidas.length, cambios: n, vinculadas: Object.keys(mapa).length, nuevas: nuevos.length, conPV};
    } finally { enCurso = false; }
  }
  // Si la columna precio_vendido aún no existe en la base de datos, repite sin ella.
  async function sinPV(fn, campos) {
    let r = await fn(campos);
    if (r.error && /precio_vendido/.test(r.error.message || '')) { const c = {...campos}; delete c.precio_vendido; r = await fn(c); }
    return r;
  }

  return { db, CATEGORIAS, GENEROS, ESTADOS, fmt, esc, num, wa, etiqueta, fotoUrl, prepararFoto, WHATSAPP, leerLedger, vendidasLedger, vinculos, sincronizar, ventasLedger, sinPV };
})();
