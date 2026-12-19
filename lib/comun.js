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
  let enCurso = false;
  async function sincronizar() {
    if (enCurso) return null; enCurso = true;
    try {
      const d = leerLedger(); if (!d || !d.prods) return null;
      const {data: {session}} = await db.auth.getSession(); if (!session) return null;
      const mapa = await vinculos(), V = vendidasLedger(d);
      const marcadas = new Set(JSON.parse(localStorage.getItem('seven.vendidasLedger') || '[]'));
      const vender = [], volver = [];
      for (const [lid, pid] of Object.entries(mapa)) {
        if (V.has(lid)) vender.push(pid); else if (d.prods[lid] && marcadas.has(pid)) volver.push(pid);
      }
      let n = 0;
      if (vender.length) { const {data, error} = await db.from('productos').update({publicacion: 'vendida'}).in('id', vender).neq('publicacion', 'vendida').select('id'); if (error) throw error; n += data.length; }
      if (volver.length) { const {data, error} = await db.from('productos').update({publicacion: 'disponible'}).in('id', volver).eq('publicacion', 'vendida').select('id'); if (error) throw error; n += data.length; }
      localStorage.setItem('seven.vendidasLedger', JSON.stringify(vender));
      return {vendidas: vender.length, cambios: n, vinculadas: Object.keys(mapa).length};
    } finally { enCurso = false; }
  }

  return { db, CATEGORIAS, GENEROS, ESTADOS, fmt, esc, num, wa, etiqueta, fotoUrl, prepararFoto, WHATSAPP, leerLedger, vendidasLedger, vinculos, sincronizar };
})();
