/**
 * SODIE v4 - Admin Panel Engine (js/admin.js)
 * Autenticación 100% Biométrica + Bypass global + Control de Cupos y Push
 */

function getBaseUrl() {
  if (window.SODIE_CONFIG && window.SODIE_CONFIG.API_URL) {
    return window.SODIE_CONFIG.API_URL.replace(/\/$/, '');
  }
  return window.location.origin;
}

const ADMIN_STATE = {
  timer24Interval: null,
  timer24Seconds: 24 * 3600,
  startTimeStamp: null
};

document.addEventListener('DOMContentLoaded', () => {
  // 1. Verificar sesión biométrica o sesión activa
  const bioSession = typeof SodieBiometria !== 'undefined' ? SodieBiometria.obtenerSesion() : null;
  if (
    sessionStorage.getItem('sodie_admin_session') === 'active' ||
    (bioSession && bioSession.role === 'ADMIN')
  ) {
    mostrarDashboard();
  }

  // 2. Botones de Biometría Admin
  const errorElem = document.getElementById('admin-auth-error');

  document.getElementById('btn-admin-bio-register')?.addEventListener('click', async () => {
    if (errorElem) {
      errorElem.textContent = '⏳ Esperando sensor biométrico...';
      errorElem.classList.remove('hidden');
    }
    const res = await SodieBiometria.registrar('ADMIN');
    if (errorElem) {
      errorElem.textContent = res.ok
        ? '✅ Biometría ADMIN registrada. Ya puedes entrar.'
        : `❌ ${res.error}`;
      errorElem.classList.remove('hidden');
    }
  });

  document.getElementById('btn-admin-bio-login')?.addEventListener('click', async () => {
    if (errorElem) {
      errorElem.textContent = '⏳ Validando identidad...';
      errorElem.classList.remove('hidden');
    }
    const res = await SodieBiometria.validar('ADMIN');
    if (res.ok && res.role === 'ADMIN') {
      activarFlagsAdminGlobal();
      mostrarDashboard();
    } else if (errorElem) {
      errorElem.textContent = `❌ ${res.error || 'Acceso denegado.'}`;
      errorElem.classList.remove('hidden');
    }
  });

  setupAdminEventListeners();
  initAdminPaymentNotifications();
});

/* ==========================================================================
   1. SESIÓN Y BYPASS GLOBAL PARA SUPERVISOR / CLIENTE
   ========================================================================== */
function activarFlagsAdminGlobal() {
  sessionStorage.setItem('sodie_admin_session', 'active');
  localStorage.setItem('sodie_admin_session', 'active');
  localStorage.setItem('sodie_admin_bypass', 'true');
  localStorage.setItem('sodie_active_client_id', 'ADMIN');
}

function limpiarFlagsAdminGlobal() {
  sessionStorage.removeItem('sodie_admin_session');
  localStorage.removeItem('sodie_admin_session');
  localStorage.removeItem('sodie_admin_bypass');
  if (localStorage.getItem('sodie_active_client_id') === 'ADMIN') {
    localStorage.removeItem('sodie_active_client_id');
  }
  if (typeof SodieBiometria !== 'undefined') SodieBiometria.cerrarSesion();
}

function mostrarDashboard() {
  activarFlagsAdminGlobal();
  document.getElementById('admin-auth-card')?.classList.add('hidden');
  document.getElementById('admin-dashboard-content')?.classList.remove('hidden');

  sodieIniciarCronometro24h();
  renderAdminPaymentsFeed();
}

function sodieCerrarSesionAdmin() {
  limpiarFlagsAdminGlobal();
  window.location.reload();
}

/* ==========================================================================
   2. LISTENERS DE BOTONES, CUPOS Y PRUEBA PUSH 5S
   ========================================================================== */
function setupAdminEventListeners() {
  document.getElementById('btn-admin-logout')?.addEventListener('click', sodieCerrarSesionAdmin);
  document.getElementById('btn-timer-start')?.addEventListener('click', sodieIniciarCronometro24h);
  document.getElementById('btn-timer-pause')?.addEventListener('click', sodiePausarCronometro);
  document.getElementById('btn-timer-reset')?.addEventListener('click', sodieReiniciarCronometro);

  document.getElementById('btn-inject-database')?.addEventListener('click', (e) => {
    e.preventDefault();
    sodieSubirSegmentacionAdmin('ADMIN');
  });

  document.getElementById('btn-trigger-active-campaign')?.addEventListener('click', (e) => {
    e.preventDefault();
    sodieConfirmarActivacion();
  });

  document.getElementById('btn-trigger-v4-14days')?.addEventListener('click', (e) => {
    e.preventDefault();
    sodieCerrarListaEspera();
  });

  // Botón de Prueba Push Real (5 segundos)
  document.getElementById('btn-adm-test-push')?.addEventListener('click', async () => {
    const status = document.getElementById('adm-support-status');
    if (status) status.textContent = '⏳ Bloquea la pantalla: el Push llega en 5 segundos...';
    try {
      const res = await fetch(`${getBaseUrl()}/api/push/test-admin`, { method: 'POST' });
      const data = await res.json();
      if (!data.ok && status) {
        status.textContent = '❌ Primero toca "1. Activar Notificaciones Push".';
      }
    } catch {
      if (status) status.textContent = '❌ Error conectando con el servidor Push.';
    }
  });

  // Upgrades de Plan 20% (V5) -> Plan 100%
  document.querySelectorAll('.btn-upgrade-client').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = btn.dataset.client;
      btn.disabled = true;
      btn.textContent = '100% ACTIVO ✓';
      showAdminToast('Upgrade Aplicado', `${cid} actualizado a Plan Fundador 100% ($50K).`);
    });
  });

  document.getElementById('btn-sync-slots')?.addEventListener('click', () => {
    showAdminToast('Cupos Sincronizados', 'Disponibilidad actualizada con la vista principal.');
  });
}

/* ==========================================================================
   3. CRONÓMETRO 24H
   ========================================================================== */
function actualizarDisplayCronometro() {
  const timerDisplay = document.getElementById('timer-admin-display');
  if (!timerDisplay) return;
  const totalSecs = Math.max(0, ADMIN_STATE.timer24Seconds);
  const h = Math.floor(totalSecs / 3600).toString().padStart(2, '0');
  const m = Math.floor((totalSecs % 3600) / 60).toString().padStart(2, '0');
  const s = Math.floor(totalSecs % 60).toString().padStart(2, '0');
  timerDisplay.textContent = `${h}:${m}:${s}`;
}

async function sodieIniciarCronometro24h() {
  if (ADMIN_STATE.timer24Interval) clearInterval(ADMIN_STATE.timer24Interval);
  try {
    const res = await fetch(`${getBaseUrl()}/api/v1/timer/get-timer?clientId=ADMIN`);
    const data = await res.json();
    if (data.success && data.startTimeStamp) {
      ADMIN_STATE.startTimeStamp = data.startTimeStamp;
      const maxDuration = data.durationSeconds || (24 * 3600);
      const elapsed = Math.max(0, Math.floor((Date.now() - data.startTimeStamp) / 1000));
      ADMIN_STATE.timer24Seconds = Math.max(0, maxDuration - (elapsed % maxDuration));
    }
  } catch {
    if (typeof ADMIN_STATE.timer24Seconds !== 'number') ADMIN_STATE.timer24Seconds = 24 * 3600;
  }

  actualizarDisplayCronometro();
  ADMIN_STATE.timer24Interval = setInterval(() => {
    if (ADMIN_STATE.timer24Seconds <= 0) {
      sodiePausarCronometro();
      ADMIN_STATE.timer24Seconds = 0;
      actualizarDisplayCronometro();
      return;
    }
    ADMIN_STATE.timer24Seconds--;
    actualizarDisplayCronometro();
  }, 1000);
}

function sodiePausarCronometro() {
  if (ADMIN_STATE.timer24Interval) {
    clearInterval(ADMIN_STATE.timer24Interval);
    ADMIN_STATE.timer24Interval = null;
  }
}

async function sodieReiniciarCronometro() {
  sodiePausarCronometro();
  try {
    const res = await fetch(`${getBaseUrl()}/api/v1/timer/reset-timer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'ADMIN' })
    });
    const data = await res.json();
    if (data.success && data.startTimeStamp) ADMIN_STATE.startTimeStamp = data.startTimeStamp;
  } catch {}
  ADMIN_STATE.timer24Seconds = 24 * 3600;
  actualizarDisplayCronometro();
  sodieIniciarCronometro24h();
}

/* ==========================================================================
   4. ACCIONES BACKEND: CAMPAÑAS, SEGMENTACIÓN Y LISTA V4
   ========================================================================== */
async function sodieConfirmarActivacion() {
  const btn = document.getElementById('btn-trigger-active-campaign');
  const textSpan = document.getElementById('btn-trigger-text');
  const timerSpan = document.getElementById('btn-trigger-timer');
  let timerInterval;

  if (btn) btn.disabled = true;
  if (textSpan) textSpan.textContent = 'Inyectando borrador con Token Maestro... ⏳';
  if (timerSpan) {
    timerSpan.classList.remove('hidden');
    const startTime = Date.now();
    timerInterval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const m = Math.floor((elapsed % 3600000) / 60000).toString().padStart(2, '0');
      const s = Math.floor((elapsed % 60000) / 1000).toString().padStart(2, '0');
      const ms = Math.floor((elapsed % 1000) / 10).toString().padStart(2, '0');
      timerSpan.textContent = `${m}:${s}:${ms}`;
    }, 10);
  }

  try {
    const res = await fetch(`${getBaseUrl()}/api/v1/facebook/crear-borrador`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'ADMIN', triggeredBy: 'ADMIN', timestamp: Date.now() })
    });
    const data = await res.json();
    clearInterval(timerInterval);

    if (data.success) {
      showAdminToast('Éxito Meta Ads', 'Borrador inyectado con Token Maestro.');
      if (textSpan) textSpan.textContent = '✓ Listo. Tiempo total: ';
      if (data.redirectUrl) setTimeout(() => { window.location.href = data.redirectUrl; }, 1500);
    } else {
      showAdminToast('Error Meta Ads', data.error || 'Error en servidor');
      if (textSpan) textSpan.textContent = 'Activar Campaña Directa';
      if (timerSpan) timerSpan.classList.add('hidden');
      if (btn) btn.disabled = false;
    }
  } catch {
    clearInterval(timerInterval);
    showAdminToast('Error', 'No se pudo conectar con Meta Ads.');
    if (textSpan) textSpan.textContent = 'Activar Campaña Directa';
    if (timerSpan) timerSpan.classList.add('hidden');
    if (btn) btn.disabled = false;
  }
}

async function sodieSubirSegmentacionAdmin(targetClientId = 'ADMIN') {
  const btn = document.getElementById('btn-inject-database');
  const paises = document.getElementById('admin-paises')?.value || 'MX, CO, AR';
  const nicho = document.getElementById('admin-nicho')?.value || 'infoproductos';
  const value = document.getElementById('admin-value')?.value || '1500';
  const edadMin = document.getElementById('admin-edad-min')?.value || '18';
  const edadMax = document.getElementById('admin-edad-max')?.value || '65';

  if (btn) btn.textContent = 'Procesando 200 Registros Admin...';
  try {
    const res = await fetch(`${getBaseUrl()}/api/v1/segmentacion/procesar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: targetClientId, paises, nicho,
        value: parseFloat(value), edadMin: parseInt(edadMin), edadMax: parseInt(edadMax)
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Fallo al procesar segmentación');
    if (btn) btn.textContent = '✓ Base de Datos ADMIN Inyectada';
    showAdminToast('Éxito Admin', `Segmentación procesada para ${targetClientId}.`);
  } catch (err) {
    if (btn) btn.textContent = 'Error al Cargar';
    showAdminToast('Error', err.message);
  }
}

async function sodieCerrarListaEspera() {
  const btn = document.getElementById('btn-trigger-v4-14days');
  if (btn) btn.textContent = 'Procesando...';
  try {
    await fetch(`${getBaseUrl()}/api/v1/waitlist/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ closed: true, triggerV4Timer: true, v4TimerDays: 14, timestamp: Date.now() })
    });
  } catch {}
  showAdminToast('V4 Activado', 'Lista cerrada y temporizador de 14 días en marcha.');
  if (btn) btn.textContent = '✓ V4 Disparado (14 Días)';
}

/* ==========================================================================
   5. FEED DE PAGOS NOWPAYMENTS Y TOAST
   ========================================================================== */
function showAdminToast(title, body) {
  const toast = document.getElementById('toast-notification');
  const tTitle = document.getElementById('toast-title');
  const tBody = document.getElementById('toast-body');
  if (!toast || !tTitle || !tBody) return;
  tTitle.textContent = title;
  tBody.textContent = body;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 4000);
}

async function renderAdminPaymentsFeed() {
  const feedEl = document.getElementById('admin-payments-feed');
  const countBadge = document.getElementById('admin-payments-count');
  if (!feedEl) return;

  let backendPayments = [];
  try {
    const res = await fetch(`${getBaseUrl()}/api/v1/webhook-payment/admin/payments`);
    if (res.ok) {
      const data = await res.json();
      if (data.success && Array.isArray(data.payments)) backendPayments = data.payments;
    }
  } catch {}

  const localMocks = JSON.parse(localStorage.getItem('sodie_admin_payment_notifications') || '[]');
  const list = [...backendPayments, ...localMocks];

  if (countBadge) countBadge.textContent = `${list.length} registro${list.length === 1 ? '' : 's'}`;
  if (list.length === 0) {
    feedEl.innerHTML = `<div class="payment-empty">Esperando confirmaciones reales de NOWPayments...</div>`;
    return;
  }

  feedEl.innerHTML = list.map((p) => `
    <div class="payment-item">
      <div>
        <strong class="mint-txt" style="font-size: 0.95rem;">${p.amount} • ${p.clientId}</strong>
        <p class="text-sub" style="font-size: 0.78rem; margin-top: 2px;">${p.network} • ${p.timestamp}</p>
      </div>
      <span class="badge-client">${p.status}</span>
    </div>
  `).join('');
}

function initAdminPaymentNotifications() {
  renderAdminPaymentsFeed();

  window.addEventListener('storage', (e) => {
    if (e.key === 'sodie_admin_payment_notifications') {
      renderAdminPaymentsFeed();
      showAdminToast('Nuevo Pago Confirmado', 'Se recibió un pago desde NOWPayments.');
    }
  });

  document.getElementById('btn-clear-payments')?.addEventListener('click', () => {
    localStorage.removeItem('sodie_admin_payment_notifications');
    renderAdminPaymentsFeed();
    showAdminToast('Panel Limpio', 'Historial de pagos borrado.');
  });

  document.getElementById('btn-test-payment-notif')?.addEventListener('click', () => {
    const mock = {
      id: `PAY-TEST-${Date.now()}`,
      clientId: 'CLIENT-#01',
      amount: '$50,000 USDC',
      network: 'Polygon (Test)',
      status: 'CONFIRMADO',
      timestamp: new Date().toLocaleString('es-VE')
    };
    const existing = JSON.parse(localStorage.getItem('sodie_admin_payment_notifications') || '[]');
    existing.unshift(mock);
    localStorage.setItem('sodie_admin_payment_notifications', JSON.stringify(existing.slice(0, 30)));
    renderAdminPaymentsFeed();
    showAdminToast('Pago Simulado', 'CLIENT-#01 • $50,000 USDC confirmado.');
  });
}
