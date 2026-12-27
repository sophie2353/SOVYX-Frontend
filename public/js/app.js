/**
 * SODIE v4 - Core Application Script (js/app.js)
 * Splash, Métricas LinkedIn V4 en Vivo + SSE + Auto-Slider, Dual Video, Pasarela 100%/20% y Bypass ADMIN.
 */

function getBaseUrl() {
  if (window.SODIE_CONFIG && window.SODIE_CONFIG.API_URL) {
    return window.SODIE_CONFIG.API_URL.replace(/\/$/, '');
  }
  return window.location.origin;
}

window.CLIENT_STATE = {
  clientId: localStorage.getItem('sodie_active_client_id') || 'CLIENT-#01',
  isAdmin: false,
  connected: false,
  status: 'PENDING'
};

document.addEventListener('DOMContentLoaded', () => {
  detectAndApplyAdminSession();
  initSplashGauges();
  checkAvailableSlots();
  initSSEMetrics();
  initLinkedInMetrics();
  initTimer30d();
  initPaymentFlowEvents();
  initVideoAndConfirm();
  initCookiesBanner();
  initMetricsAutoSlider();
});

/* ==========================================================================
   0. DETECCIÓN AUTOMÁTICA DE SESIÓN ADMIN (BYPASS DE PAGO)
   ========================================================================== */
function isAdminAuthenticated() {
  const urlParams = new URLSearchParams(window.location.search);
  return (
    sessionStorage.getItem('sodie_admin_session') === 'active' ||
    localStorage.getItem('sodie_admin_session') === 'active' ||
    localStorage.getItem('sodie_admin_bypass') === 'true' ||
    urlParams.get('admin') === 'true'
  );
}

function detectAndApplyAdminSession() {
  if (!isAdminAuthenticated()) return;

  window.CLIENT_STATE.clientId = 'ADMIN';
  window.CLIENT_STATE.isAdmin = true;
  window.CLIENT_STATE.connected = true;
  window.CLIENT_STATE.status = 'ACTIVE';
  localStorage.setItem('sodie_active_client_id', 'ADMIN');

  document.getElementById('pf-intro-card')?.classList.add('hidden');
  document.getElementById('pf-step-iframe')?.classList.add('hidden');
  document.getElementById('pf-step-excel')?.classList.remove('hidden');
}

/* ==========================================================================
   1. TOAST
   ========================================================================== */
function showToast(title, body, isError = false) {
  const toast = document.getElementById('toast-notification');
  const toastTitle = document.getElementById('toast-title');
  const toastBody = document.getElementById('toast-body');
  if (!toast || !toastTitle || !toastBody) return;

  toastTitle.textContent = title;
  toastBody.textContent = body;
  toast.style.borderColor = isError ? '#c084fc' : '#00ffcc';

  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 4000);
}

/* ==========================================================================
   2. SPLASH SCREEN & GAUGES HUD (PÚRPURA -> VERDE MENTA)
   ========================================================================== */
function initSplashGauges() {
  const pctNum = document.getElementById('splash-pct');
  const welcomeFill = document.getElementById('welcome-fill');
  const splashScreen = document.getElementById('view-splash');
  const capsules = document.querySelectorAll('#capsules-track .capsule');
  const gauge1Circle = document.getElementById('gauge-circle-1');
  const gauge1Val = document.getElementById('gauge-val-1');
  const gauge2Circle = document.getElementById('gauge-circle-2');
  const gauge2Val = document.getElementById('gauge-val-2');

  let progress = 0;
  const totalCaps = capsules.length;

  const interval = setInterval(() => {
    progress = Math.min(100, progress + 2);

    if (pctNum) pctNum.textContent = `${progress}%`;
    if (welcomeFill) {
      welcomeFill.style.width = `${progress}%`;
      welcomeFill.style.height = `${progress}%`;
    }
    if (gauge1Val) gauge1Val.textContent = `${progress}%`;
    if (gauge1Circle) gauge1Circle.setAttribute('stroke-dasharray', `${progress}, 100`);
    if (gauge2Val) gauge2Val.textContent = `${progress}%`;
    if (gauge2Circle) gauge2Circle.setAttribute('stroke-dasharray', `${progress}, 100`);

    const capIndex = Math.floor((progress / 100) * totalCaps);
    for (let i = 0; i < capIndex && i < totalCaps; i++) {
      if (capsules[i] && !capsules[i].classList.contains('cap-lit')) {
        capsules[i].classList.remove('cap-dark');
        capsules[i].classList.add('cap-lit');

        // Degradado Púrpura (#a855f7) -> Verde Menta (#00ffcc)
        const ratio = i / Math.max(totalCaps - 1, 1);
        const r = Math.round(168 * (1 - ratio) + 0 * ratio);
        const g = Math.round(85 * (1 - ratio) + 255 * ratio);
        const b = Math.round(247 * (1 - ratio) + 204 * ratio);
        const colorRgb = `rgb(${r}, ${g}, ${b})`;

        capsules[i].style.background = colorRgb;
        capsules[i].style.boxShadow = `0 0 10px ${colorRgb}, 0 0 18px ${colorRgb}`;
        capsules[i].style.borderColor = colorRgb;
      }
    }

    if (progress >= 100) {
      clearInterval(interval);
      setTimeout(() => {
        if (splashScreen) {
          splashScreen.style.opacity = '0';
          splashScreen.style.transition = 'opacity 0.6s ease';
          setTimeout(() => splashScreen.classList.add('hidden'), 600);
        }
      }, 300);
    }
  }, 30);
}

/* ==========================================================================
   3. CUPOS DISPONIBLES & SSE V4
   ========================================================================== */
async function checkAvailableSlots() {
  let slots = 2;
  try {
    const res = await fetch(`${getBaseUrl()}/api/clientes/disponibles`);
    if (res.ok) {
      const data = await res.json();
      const parsed = parseInt(data.disponibles, 10);
      if (!isNaN(parsed)) slots = parsed;
    }
  } catch {}
  actualizarInterfazCupos(slots);
}

function actualizarInterfazCupos(slots) {
  const cuposVal = document.getElementById('metric-cupos-val');
  const cuposBadge = document.getElementById('cupos-count-badge');

  if (cuposVal) {
    cuposVal.textContent = slots;
    animateValue(cuposVal, slots, { duration: 1200, decimals: 0 });
  }

  if (window.CLIENT_STATE?.isAdmin) {
    if (cuposBadge) cuposBadge.textContent = `MODO ADMIN (${slots} cupos públicos)`;
    return;
  }

  if (cuposBadge) {
    cuposBadge.textContent = slots >= 1
      ? `solo ${slots} cupo${slots > 1 ? 's' : ''} disponible${slots > 1 ? 's' : ''}`
      : 'cupos agotados';
  }
}

function initSSEMetrics() {
  if (!window.EventSource) return;
  try {
    const eventSource = new EventSource(`${getBaseUrl()}/api/v1/metrics/sse`);
    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.disponibles !== undefined) actualizarInterfazCupos(data.disponibles);
        if (data.type === 'AUDIENCE_READY') initLinkedInMetrics();
      } catch {}
    };
    eventSource.onerror = () => eventSource.close();
  } catch {}
}

/* ==========================================================================
   4. MÉTRICAS LINKEDIN ADS V4 EN INDEX
   Usa las 2 rutas reales de linkedlnRoutes.js: /cliente/ADMIN + /metricas/:campaignId
   ========================================================================== */
async function initLinkedInMetrics() {
  const els = {
    elSpend: document.getElementById('metric-spend'),
    elReach: document.getElementById('metric-reach'),
    elVisitors: document.getElementById('metric-visitors'),
    elActivos: document.getElementById('metric-activos'),
    elPayClicks: document.getElementById('metric-pay-clicks')
  };

  const setZero = () => {
    if (els.elSpend) els.elSpend.textContent = '$0';
    if (els.elReach) els.elReach.textContent = '0';
    if (els.elVisitors) els.elVisitors.textContent = '0';
    if (els.elActivos) els.elActivos.textContent = '0';
    if (els.elPayClicks) els.elPayClicks.textContent = '0';
    animateDashboardMetrics();
  };

  try {
    const listRes = await fetch(`${getBaseUrl()}/api/v1/linkedin/cliente/ADMIN`);
    if (!listRes.ok) throw new Error();
    const listData = await listRes.json();

    const campanas = Array.isArray(listData.campanas) ? listData.campanas : [];
    if (campanas.length === 0) return setZero();

    const latest = campanas[0];
    const activeCount = campanas.filter((c) => c.campaignStatus === 'ACTIVE').length;

    const metricsRes = await fetch(`${getBaseUrl()}/api/v1/linkedin/metricas/${encodeURIComponent(latest.campaignId)}`);
    if (!metricsRes.ok) throw new Error();
    const metrics = await metricsRes.json();

    const cost = Number(metrics.costInUsd || 0);
    if (els.elSpend) els.elSpend.textContent = `$${cost.toLocaleString('en-US', { maximumFractionDigits: cost % 1 === 0 ? 0 : 2 })}`;
    if (els.elReach) els.elReach.textContent = Number(metrics.impressions || 0).toLocaleString('en-US');
    if (els.elVisitors) els.elVisitors.textContent = Number(metrics.clicks || 0).toLocaleString('en-US');
    if (els.elActivos) els.elActivos.textContent = String(activeCount);
    if (els.elPayClicks) els.elPayClicks.textContent = '0';

    animateDashboardMetrics();
  } catch {
    setZero();
  }
}

/* ==========================================================================
   5. FLUJO DE PAGO (NOWPAYMENTS 100% / 20% V5) & POST-PAGO
   ========================================================================== */
function desplegarIframePago() {
  if (window.CLIENT_STATE?.isAdmin) {
    detectAndApplyAdminSession();
    return;
  }

  const iframeBox = document.getElementById('pf-step-iframe');
  if (!iframeBox) return;

  const estaOculta = iframeBox.classList.toggle('hidden');
  if (!estaOculta) {
    requestAnimationFrame(() => iframeBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }
}

function initPaymentFlowEvents() {
  document.getElementById('btn-procesar-pago-pasarela')?.addEventListener('click', (e) => {
    e.preventDefault();
    desplegarIframePago();
  });

  // Escuchar confirmación de pago desde NOWPayments y notificar a Admin
  window.addEventListener('message', (event) => {
    if (event.origin && event.origin.includes('nowpayments.io')) {
      if (event.data && (event.data.status === 'finished' || event.data.paymentStatus === 'confirmed' || event.data.type === 'PAYMENT_SUCCESS')) {
        const paymentNotif = {
          id: `PAY-${Date.now()}`,
          clientId: window.CLIENT_STATE?.clientId || 'NUEVO-CLIENTE',
          amount: event.data.price_amount ? `$${event.data.price_amount} USDC` : '$50,000 USDC',
          network: event.data.pay_currency ? event.data.pay_currency.toUpperCase() : 'NOWPayments',
          status: 'CONFIRMADO',
          timestamp: new Date().toLocaleString('es-VE')
        };

        const existing = JSON.parse(localStorage.getItem('sodie_admin_payment_notifications') || '[]');
        existing.unshift(paymentNotif);
        localStorage.setItem('sodie_admin_payment_notifications', JSON.stringify(existing.slice(0, 30)));
        window.location.href = 'confirmacion.html?step=generar_id';
      }
    }
  });

  const urlParams = new URLSearchParams(window.location.search);
  if (isAdminAuthenticated() || urlParams.get('status') === 'signed' || localStorage.getItem('sodie_contract_completed') === 'true') {
    document.getElementById('pf-intro-card')?.classList.add('hidden');
    document.getElementById('pf-step-iframe')?.classList.add('hidden');
    document.getElementById('pf-step-excel')?.classList.remove('hidden');
  }
}

/* ==========================================================================
   6. VIDEOS 9:16 + CRONÓMETRO 30 DÍAS + COOKIES
   ========================================================================== */
function initVideoAndConfirm() {
  const backendUrl = getBaseUrl();

  const demoVideo = document.getElementById('sodie-demo-video');
  const videoSource = document.getElementById('video-source-mp4');
  if (demoVideo && videoSource) {
    const url1 = `${backendUrl}/video/video.mp4`;
    videoSource.src = url1;
    demoVideo.src = url1;
    demoVideo.load();
  }

  const postpayVideo = document.getElementById('sodie-postpay-video');
  const postpaySource = document.getElementById('video-source-postpay-mp4');
  if (postpayVideo && postpaySource) {
    const url2 = `${backendUrl}/video/video2.mp4`;
    postpaySource.src = url2;
    postpayVideo.src = url2;
    postpayVideo.load();
  }
}

function initTimer30d() {
  const timerDisplay = document.getElementById('timer-main-display');
  if (!timerDisplay) return;
  let totalSeconds = 30 * 24 * 3600;

  setInterval(() => {
    if (totalSeconds <= 0) return;
    totalSeconds--;
    const h = String(Math.floor(totalSeconds / 3600)).padStart(3, '0');
    const m = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
    const s = String(totalSeconds % 60).padStart(2, '0');
    timerDisplay.textContent = `${h}:${m}:${s}`;
  }, 1000);
}

function initCookiesBanner() {
  const cookieBanner = document.getElementById('cookie-consent-banner');
  const btnAccept = document.getElementById('btn-accept-cookies');
  if (!cookieBanner) return;

  if (!localStorage.getItem('cookiesAccepted')) {
    cookieBanner.classList.remove('hidden');
    cookieBanner.style.display = 'flex';
  }

  btnAccept?.addEventListener('click', (e) => {
    e.preventDefault();
    localStorage.setItem('cookiesAccepted', 'true');
    cookieBanner.classList.add('hidden');
    cookieBanner.style.display = 'none';
  });
}

/* ==========================================================================
   7. ORQUESTADOR DE SEGMENTACIÓN V4 (APOLLO -> SHA256 -> LINKEDIN)
   Acepta 'iniciar-v4' y 'cargar-excel' mientras actualizamos los HTML.
   ========================================================================== */
window.ejecutarBotonSODIE = async function(event, accion) {
  if (event) { event.preventDefault(); event.stopPropagation(); }
  if (accion !== 'cargar-excel' && accion !== 'iniciar-v4') return;

  const btn = document.getElementById('btn-client-upload-file');
  const paises = document.getElementById('sodie-paises')?.value || 'US, BR';
  const nicho = document.getElementById('sodie-nicho')?.value || 'SaaS B2B';
  const value = document.getElementById('sodie-value')?.value || '1000';
  const edadMin = document.getElementById('sodie-edad-min')?.value || '22';
  const edadMax = document.getElementById('sodie-edad-max')?.value || '55';
  const minRevenue = parseFloat(document.getElementById('sodie-min-revenue')?.value || '1000000');
  const maxRevenue = parseFloat(document.getElementById('sodie-max-revenue')?.value || '10000000');
  const maxLeads = parseInt(document.getElementById('sodie-max-leads')?.value || '1000', 10);
  const clientId = isAdminAuthenticated() ? 'ADMIN' : (window.CLIENT_STATE?.clientId || 'CLIENT-#01');

  if (btn) { btn.disabled = true; btn.textContent = 'Extrayendo Apollo y enviando a LinkedIn...'; }

  try {
    const response = await fetch(`${getBaseUrl()}/api/v1/segmentacion/procesar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId,
        paises,
        nicho,
        value: parseFloat(value),
        edadMin: parseInt(edadMin, 10),
        edadMax: parseInt(edadMax, 10),
        minRevenue,
        maxRevenue,
        maxLeads
      })
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Error al procesar segmentación V4.');

    if (btn) btn.textContent = '✓ Audiencia en LinkedIn (BUILDING 24–48h)';
    showToast('Audiencia V4 Creada', `${data.totalRegistros || 0} correos enviados para ${clientId}.`);

    setTimeout(() => {
      const targetRole = clientId === 'ADMIN' ? '&admin=true&clientId=ADMIN' : `&clientId=${encodeURIComponent(clientId)}`;
      window.location.href = `confirmacion.html?step=audiencia_v4${targetRole}`;
    }, 900);
  } catch (err) {
    showToast('Error', err.message || 'Fallo al enviar segmentación V4.', true);
    if (btn) { btn.disabled = false; btn.textContent = 'Extraer e Inyectar Audiencia V4'; }
  }
};

/* ==========================================================================
   8. AUTO-SLIDER & ANIMACIÓN NUMÉRICA DE MÉTRICAS
   ========================================================================== */
function initMetricsAutoSlider() {
  const slider = document.querySelector('.metrics-slider');
  const cards = document.querySelectorAll('.metrics-slider .metric-square');
  const dots = document.querySelectorAll('.slider-dots-indicator .dot');
  if (!slider || cards.length === 0) return;

  let currentIndex = 0;
  let autoSlideInterval = null;

  const updateDots = (idx) => dots.forEach((d, i) => d.classList.toggle('active', i === idx % dots.length));

  const startAutoSlide = () => {
    clearInterval(autoSlideInterval);
    autoSlideInterval = setInterval(() => {
      const step = cards[0].offsetWidth + (parseFloat(getComputedStyle(slider).gap) || 14);
      if (slider.scrollLeft >= slider.scrollWidth - slider.clientWidth - 10) {
        currentIndex = 0;
        slider.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        currentIndex++;
        slider.scrollBy({ left: step, behavior: 'smooth' });
      }
      updateDots(currentIndex);
    }, 2800);
  };

  slider.addEventListener('touchstart', () => clearInterval(autoSlideInterval), { passive: true });
  slider.addEventListener('touchend', startAutoSlide, { passive: true });
  startAutoSlide();
}

function animateValue(element, targetNumber, options = {}) {
  const { duration = 1400, prefix = '', decimals = 0 } = options;
  const startTime = performance.now();

  function frame(now) {
    const p = Math.min((now - startTime) / duration, 1);
    const eased = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
    const parts = (targetNumber * eased).toFixed(decimals).split('.');
    parts[0] = Number(parts[0]).toLocaleString('en-US');
    element.textContent = `${prefix}${parts.join('.')}`;
    if (p < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function animateDashboardMetrics() {
  document.querySelectorAll('.metrics-slider .metric-square .card-value').forEach((el) => {
    const match = el.textContent.trim().match(/^(\$?)([\d,]+(?:\.\d+)?)$/);
    if (match) {
      const clean = parseFloat(match[2].replace(/,/g, ''));
      const dec = match[2].includes('.') ? match[2].split('.')[1].length : 0;
      animateValue(el, clean, { duration: 1400, prefix: match[1], decimals: dec });
    }
  });
}
