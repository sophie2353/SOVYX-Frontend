    /**
 * SODIE v4 - Client Dashboard Engine (js/client.js)
 * Autenticación Biométrica por ID + Bypass Admin + Selector CLIENT 1-4
 */

function getBaseUrl() {
  if (window.SODIE_CONFIG && window.SODIE_CONFIG.API_URL) {
    return window.SODIE_CONFIG.API_URL.replace(/\/$/, '');
  }
  return window.location.origin;
}

const CLIENT_STATE = {
  clientId: null,
  isAuthenticated: false,
  isAdminView: false,
  timerInterval: null,
  startTimeStamp: null,
  durationSeconds: 72 * 3600
};

const MOCK_CLIENT_PROFILES = {
  'CLIENT-#01': { spend: 4250, reach: 68400, impressions: 91200, visitors: 1420, activos: 38, paises: 'US, CA', nicho: 'SaaS B2B', value: 2500 },
  'CLIENT-#02': { spend: 1890, reach: 31500, impressions: 44100, visitors: 780,  activos: 19, paises: 'ES, MX', nicho: 'FinTech', value: 1800 },
  'CLIENT-#03': { spend: 7600, reach: 124000, impressions: 168900, visitors: 3110, activos: 74, paises: 'US, UK', nicho: 'E-commerce High-Ticket', value: 3200 },
  'CLIENT-#04': { spend: 950,  reach: 15200, impressions: 21400, visitors: 410,  activos: 11, paises: 'CO, CL', nicho: 'Inmobiliaria', value: 1200 }
};

function isAdminModeClientView() {
  const params = new URLSearchParams(window.location.search);
  const bio = typeof SodieBiometria !== 'undefined' ? SodieBiometria.obtenerSesion() : null;
  return (
    params.get('admin') === 'true' ||
    sessionStorage.getItem('sodie_admin_session') === 'active' ||
    localStorage.getItem('sodie_admin_session') === 'active' ||
    localStorage.getItem('sodie_admin_bypass') === 'true' ||
    (bio && bio.role === 'ADMIN')
  );
}

function showToast(title, body, isError = false) {
  const toast = document.getElementById('toast-notification');
  const tTitle = document.getElementById('toast-title');
  const tBody = document.getElementById('toast-body');
  if (!toast || !tTitle || !tBody) return;
  tTitle.textContent = title;
  tBody.textContent = body;
  toast.style.borderColor = isError ? '#ff007a' : '#00ffcc';
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 3800);
}

function abrirDashboardCliente(clientId, isAdmin = false) {
  CLIENT_STATE.isAuthenticated = true;
  CLIENT_STATE.isAdminView = isAdmin;
  CLIENT_STATE.clientId = clientId;

  document.getElementById('client-auth-view')?.classList.add('hidden');
  document.getElementById('app-dashboard')?.classList.remove('hidden');

  if (isAdmin) {
    document.getElementById('admin-sticky-bar')?.classList.remove('hidden');
    document.getElementById('admin-client-switcher')?.classList.remove('hidden');
    switchSimulatedClient(clientId);
  } else {
    const badge = document.getElementById('client-id-badge');
    if (badge) badge.textContent = `${clientId} 🔒`;
    fetchClientMetrics();
  }

  initGlobalAndWeeklyTimers();
}

/* ==========================================================================
   MÉTRICAS, INYECCIÓN Y ACTIVACIÓN
   ========================================================================== */
async function fetchClientMetrics() {
  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  try {
    const res = await fetch(`${getBaseUrl()}/api/facebook/metrics?clientId=${encodeURIComponent(CLIENT_STATE.clientId)}`);
    if (!res.ok) throw new Error();
    const data = await res.json();
    if (data && data.metrics) {
      setTxt('metric-spend', `$${(data.metrics.spend || 0).toLocaleString()}`);
      setTxt('metric-reach', (data.metrics.reach || 0).toLocaleString());
      setTxt('metric-visitors', (data.metrics.clicks || 0).toLocaleString());
    }
  } catch {
    setTxt('metric-spend', '$0');
    setTxt('metric-reach', '0');
    setTxt('metric-visitors', '0');
  }
}

window.sodieFlujoInyeccionCliente = async function(overrideClientId = null) {
  const btnUpload = document.getElementById('btn-client-upload-excel');
  const paises = document.getElementById('client-paises')?.value || 'US';
  const nicho = document.getElementById('client-nicho')?.value || 'SaaS B2B';
  const value = document.getElementById('client-value')?.value || '1500';
  const edadMin = document.getElementById('client-edad-min')?.value || '22';
  const edadMax = document.getElementById('client-edad-max')?.value || '55';
  const clientId = overrideClientId || CLIENT_STATE.clientId || 'CLIENT-#01';

  if (btnUpload) { btnUpload.disabled = true; btnUpload.textContent = 'Enviando Segmentación...'; }
  try {
    const res = await fetch(`${getBaseUrl()}/api/v1/segmentacion/procesar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId, paises, nicho,
        value: parseFloat(value), edadMin: parseInt(edadMin), edadMax: parseInt(edadMax)
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Fallo al procesar segmentación');

    showToast('Segmentación Inyectada', `Registros listos para ${clientId}.`);
    if (btnUpload) { btnUpload.disabled = false; btnUpload.textContent = '✓ Segmentación Activa (72h)'; }
    document.getElementById('btn-client-activate-campaign')?.classList.remove('hidden');
  } catch (err) {
    showToast('Error', err.message, true);
    if (btnUpload) { btnUpload.disabled = false; btnUpload.textContent = 'Actualizar Segmentación'; }
  }
};

async function sodieConfirmarActivacionCliente() {
  const btnActivate = document.getElementById('btn-client-activate-campaign');
  const textSpan = document.getElementById('btn-client-trigger-text');
  const timerSpan = document.getElementById('btn-client-trigger-timer');
  let timerInterval;

  if (btnActivate) btnActivate.disabled = true;
  if (textSpan) textSpan.textContent = 'Activando en Meta Ads... ⏳';
  if (timerSpan) {
    timerSpan.classList.remove('hidden');
    const startTime = Date.now();
    timerInterval = setInterval(() => {
      const e = Date.now() - startTime;
      const m = String(Math.floor((e % 3600000) / 60000)).padStart(2, '0');
      const s = String(Math.floor((e % 60000) / 1000)).padStart(2, '0');
      const ms = String(Math.floor((e % 1000) / 10)).padStart(2, '0');
      timerSpan.textContent = `${m}:${s}:${ms}`;
    }, 10);
  }

  try {
    const res = await fetch(`${getBaseUrl()}/api/facebook/activar-borrador`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: CLIENT_STATE.clientId, status: 'ACTIVE', timestamp: Date.now() })
    });
    if (!res.ok) throw new Error();
    clearInterval(timerInterval);
    showToast('Éxito', 'Campaña activada correctamente en Meta Ads.');
    if (textSpan) textSpan.textContent = '✓ Listo. Tiempo total: ';
  } catch {
    clearInterval(timerInterval);
    showToast('Error', 'No se pudo activar la campaña.', true);
    if (textSpan) textSpan.textContent = 'Activar Campaña';
    if (timerSpan) timerSpan.classList.add('hidden');
    if (btnActivate) btnActivate.disabled = false;
  }
}

/* ==========================================================================
   TEMPORIZADORES (72H Y CICLO GLOBAL 28 DÍAS)
   ========================================================================== */
async function initGlobalAndWeeklyTimers() {
  const globalTimerDisplay = document.getElementById('global-timer-display');
  const timer72hDisplay = document.getElementById('timer-24h-display');
  if (CLIENT_STATE.timerInterval) clearInterval(CLIENT_STATE.timerInterval);

  try {
    const res = await fetch(`${getBaseUrl()}/api/v1/timer/get-timer?clientId=${encodeURIComponent(CLIENT_STATE.clientId)}`);
    const data = await res.json();
    if (data.success && data.startTimeStamp) {
      CLIENT_STATE.startTimeStamp = data.startTimeStamp;
      CLIENT_STATE.durationSeconds = data.durationSeconds || (72 * 3600);
    } else {
      CLIENT_STATE.startTimeStamp = CLIENT_STATE.startTimeStamp || Date.now();
    }
  } catch {
    CLIENT_STATE.startTimeStamp = CLIENT_STATE.startTimeStamp || Date.now();
  }

  const totalCycleTime = 28 * 24 * 3600;
  const tick = () => {
    const elapsed = Math.max(0, Math.floor((Date.now() - CLIENT_STATE.startTimeStamp) / 1000));
    const rem72 = Math.max(0, CLIENT_STATE.durationSeconds - (elapsed % CLIENT_STATE.durationSeconds));
    const h72 = String(Math.floor(rem72 / 3600)).padStart(2, '0');
    const m72 = String(Math.floor((rem72 % 3600) / 60)).padStart(2, '0');
    const s72 = String(rem72 % 60).padStart(2, '0');
    if (timer72hDisplay) timer72hDisplay.textContent = `${h72}:${m72}:${s72}`;

    const remG = Math.max(0, totalCycleTime - elapsed);
    const dG = Math.floor(remG / 86400);
    const hG = String(Math.floor((remG % 86400) / 3600)).padStart(2, '0');
    const mG = String(Math.floor((remG % 3600) / 60)).padStart(2, '0');
    const sG = String(remG % 60).padStart(2, '0');
    if (globalTimerDisplay) globalTimerDisplay.textContent = `${dG}d ${hG}h ${mG}m ${sG}s`;
  };

  tick();
  CLIENT_STATE.timerInterval = setInterval(tick, 1000);
}

/* ==========================================================================
   MODO ADMIN: SELECTOR CLIENT 1-4 + TEST CONCURRENTE
   ========================================================================== */
async function switchSimulatedClient(clientId) {
  CLIENT_STATE.clientId = clientId;
  localStorage.setItem('sodie_client_id', clientId);

  const badge = document.getElementById('client-id-badge');
  if (badge) badge.textContent = `ADMIN → ${clientId}`;

  document.querySelectorAll('.admin-slot-btn').forEach((btn) => {
    const active = btn.getAttribute('data-slot') === clientId;
    btn.style.borderColor = active ? '#00ffcc' : '';
    btn.style.background = active ? 'rgba(0, 255, 204, 0.18)' : '';
    btn.style.color = active ? '#00ffcc' : '';
  });

  let metrics = MOCK_CLIENT_PROFILES[clientId] || MOCK_CLIENT_PROFILES['CLIENT-#01'];
  try {
    const res = await fetch(`${getBaseUrl()}/api/facebook/metrics?clientId=${encodeURIComponent(clientId)}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.hasActiveCampaign) metrics = { ...metrics, ...data };
    }
  } catch {}

  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };

  setTxt('metric-spend', `$${Number(metrics.spend || 0).toLocaleString('en-US')}`);
  setTxt('metric-reach', Number(metrics.reach || 0).toLocaleString('en-US'));
  setTxt('metric-reach-status', Number(metrics.impressions || 0).toLocaleString('en-US'));
  setTxt('metric-visitors', Number(metrics.visitors || 0).toLocaleString('en-US'));
  setTxt('metric-activos', Number(metrics.activos || 0).toLocaleString('en-US'));

  setVal('client-paises', metrics.paises || '');
  setVal('client-nicho', metrics.nicho || '');
  setVal('client-value', metrics.value || '');
}

async function runConcurrent4ClientTest() {
  const outputEl = document.getElementById('sim-4clients-output');
  const btn = document.getElementById('btn-run-4client-sim');
  const ids = ['CLIENT-#01', 'CLIENT-#02', 'CLIENT-#03', 'CLIENT-#04'];
  if (btn) btn.disabled = true;
  if (outputEl) { outputEl.classList.remove('hidden'); outputEl.innerHTML = 'Probando 4 sesiones...'; }

  const t0 = performance.now();
  const results = await Promise.all(ids.map(async (id) => {
    const start = performance.now();
    try {
      const [tRes, mRes] = await Promise.all([
        fetch(`${getBaseUrl()}/api/v1/timer/get-timer?clientId=${encodeURIComponent(id)}`),
        fetch(`${getBaseUrl()}/api/facebook/metrics?clientId=${encodeURIComponent(id)}`)
      ]);
      const ok = tRes.ok || mRes.ok;
      return { id, ok, ms: Math.round(performance.now() - start), status: ok ? 'AISLADO OK' : 'FALLO' };
    } catch {
      return { id, ok: false, ms: Math.round(performance.now() - start), status: 'SIN CONEXIÓN' };
    }
  }));

  if (outputEl) {
    outputEl.innerHTML = `
      <div style="margin-bottom:6px; color:#00ffcc;"><strong>Test 4 Clientes (${Math.round(performance.now() - t0)}ms):</strong></div>
      ${results.map(r => `<div>• <strong>${r.id}</strong>: ${r.ok ? '✅' : '⚠️'} ${r.status} (${r.ms}ms)</div>`).join('')}
    `;
  }
  if (btn) btn.disabled = false;
}

/* ==========================================================================
   INICIALIZACIÓN Y BIOMETRÍA CLIENTE
   ========================================================================== */
document.addEventListener('DOMContentLoaded', () => {
  const errorEl = document.getElementById('client-auth-error');

  // 1. Bypass Admin o sesión biométrica existente
  if (isAdminModeClientView()) {
    const initialId = new URLSearchParams(window.location.search).get('clientId');
    abrirDashboardCliente(MOCK_CLIENT_PROFILES[initialId] ? initialId : 'CLIENT-#01', true);
  } else {
    const bio = typeof SodieBiometria !== 'undefined' ? SodieBiometria.obtenerSesion() : null;
    if (bio && bio.role === 'CLIENT') {
      abrirDashboardCliente(bio.userId, false);
    }
  }

  // 2. Registro y Login Biométrico de Cliente
  document.getElementById('btn-client-bio-register')?.addEventListener('click', async () => {
    const id = (document.getElementById('client-id-input')?.value || '').trim().toUpperCase() || 'CLIENT-#01';
    if (errorEl) { errorEl.textContent = `⏳ Registrando biometría para ${id}...`; errorEl.classList.remove('hidden'); }
    const res = await SodieBiometria.registrar(id);
    if (errorEl) {
      errorEl.textContent = res.ok ? `✅ Biometría lista para ${id}. Ya puedes entrar.` : `❌ ${res.error}`;
      errorEl.classList.remove('hidden');
    }
  });

  document.getElementById('btn-client-bio-login')?.addEventListener('click', async () => {
    const id = (document.getElementById('client-id-input')?.value || '').trim().toUpperCase() || 'CLIENT-#01';
    if (errorEl) { errorEl.textContent = `⏳ Validando ${id}...`; errorEl.classList.remove('hidden'); }
    const res = await SodieBiometria.validar(id);
    if (res.ok) {
      abrirDashboardCliente(res.userId, res.role === 'ADMIN');
    } else if (errorEl) {
      errorEl.textContent = `❌ ${res.error}`;
      errorEl.classList.remove('hidden');
    }
  });

  // 3. Eventos del Dashboard
  document.getElementById('btn-client-activate-campaign')?.addEventListener('click', (e) => {
    e.preventDefault();
    sodieConfirmarActivacionCliente();
  });

  document.querySelectorAll('.admin-slot-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchSimulatedClient(btn.getAttribute('data-slot')));
  });

  document.getElementById('btn-run-4client-sim')?.addEventListener('click', runConcurrent4ClientTest);
});
