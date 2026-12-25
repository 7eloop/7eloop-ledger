// Instalar la página como app. Los botones llevan data-instalar; con ?instalar en el link se abre sola la ayuda.
(() => {
  const nombre = document.querySelector('meta[name="apple-mobile-web-app-title"]').content;
  const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js', {scope: './'}).catch(e => console.warn('app', e));
  if (window.top !== window) document.documentElement.classList.add('enapp');   // metida dentro de la app de administrador
  const botones = () => document.querySelectorAll('[data-instalar]');
  const esconder = () => botones().forEach(b => b.hidden = true);
  // Tablet Android: si la página mide más que la pantalla visible, se reserva también lo que sobra.
  const raiz = document.documentElement, base = parseFloat(getComputedStyle(raiz).getPropertyValue('--barra')) || 0;
  if (base) {
    const medir = () => {
      const visible = screen.height - (instalada ? 24 : 120) - 48, sobra = document.body.getBoundingClientRect().height - visible;
      raiz.style.setProperty('--barra', Math.round(Math.min(140, Math.max(base, sobra))) + 'px');
    };
    medir(); addEventListener('resize', medir);
  }
  if (instalada || window.top !== window) return esconder();
  let pedir = null;
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const dentro = /Instagram|FBAN|FBAV|WhatsApp|; wv\)/.test(ua);   // navegador metido en otra app: no deja instalar
  const pasos = () => dentro ? ['Toca los <b>tres puntos</b> o el ícono de compartir.', `Escoge <b>Abrir en ${ios ? 'Safari' : 'Chrome'}</b>.`, 'Ahí toca otra vez <b>Instalar la app</b>.']
    : ios ? ['Toca <b>Compartir</b> (el cuadrito con la flecha hacia arriba).', 'Baja y escoge <b>Agregar a inicio</b>.', 'Toca <b>Agregar</b>.']
    : ['Toca los <b>tres puntos</b> de arriba a la derecha.', 'Escoge <b>Instalar app</b> o <b>Agregar a la pantalla principal</b>.', 'Toca <b>Instalar</b>.'];
  const d = document.createElement('dialog'); d.className = 'inst'; document.body.append(d);
  const pinta = () => {
    d.innerHTML = `<img src="${document.querySelector('link[rel="apple-touch-icon"]').getAttribute('href')}" alt=""><h2>Instala ${nombre}</h2>
      ${pedir ? '<p>Queda en tu celular con su ícono y no ocupa casi espacio.</p><button class="btn p" data-si>Instalar</button>' : `<ol>${pasos().map(p => `<li>${p}</li>`).join('')}</ol>`}
      <button class="btn l" data-no>${pedir ? 'Ahora no' : 'Entendido'}</button>`;
    d.querySelector('[data-no]').onclick = () => d.close();
    if (pedir) d.querySelector('[data-si]').onclick = async () => { const p = pedir; pedir = null; d.close(); p.prompt(); await p.userChoice; };
  };
  const abrir = () => { pinta(); if (!d.open) d.showModal(); };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); pedir = e; if (d.open) pinta(); });
  addEventListener('appinstalled', () => { if (d.open) d.close(); esconder(); });
  botones().forEach(b => b.onclick = e => { e.preventDefault(); abrir(); });
  if (new URLSearchParams(location.search).has('instalar')) abrir();
})();
