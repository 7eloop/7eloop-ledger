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

  return { db, CATEGORIAS, GENEROS, ESTADOS, fmt, esc, num, wa, etiqueta, fotoUrl, prepararFoto, WHATSAPP };
})();
