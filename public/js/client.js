/**
 * SODIE v4 - Client Dashboard Engine (js/client.js)
 * Autenticación Biométrica por ID + Bypass Admin + Selector CLIENT 1-4 + LinkedIn Ads V4 + SSE
 */

function getBaseUrl() {
  if (window.SODIE_CONFIG && window.SODIE_CONFIG.API_URL) {
    return window.SODIE_CONFIG.API_URL.replace(/\/$/, '');
  }
  return window.location.origin;
}

const CLIENT_STATE = {
  clientId: null,
  campaignId: null,
  audienceStatus: null,
  isAuthenticated: false,
  isAdminView: false,
  timerInterval: null,
  sseSource: null,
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
  initClientSSE();
}

/* ==========================================================================
   SSE EN TIEMPO REAL: REFRESCA CUANDO EL RADAR 4H MARCA AUDIENCE_READY
   ========================================================================== */
function initClientSSE() {
  if (!window.EventSource) return;
  if (CLIENT_STATE.sseSource) CLIENT_STATE.sseSource.close();

  try {
    const es = new EventSource(`${getBaseUrl()}/api/v1/metrics/sse`);
    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'AUDIENCE_READY' && data.clientId === CLIENT_STATE.clientId) {
          CLIENT_STATE.audienceStatus = 'READY';
          showToast('¡Audiencia Lista!', `LinkedIn indexó ${data.matchedCount || '300+'} perfiles B2B.`);
          fetchClientMetrics();
        }
      } catch {}
    };
    es.onerror = () => es.close();
    CLIENT_STATE.sseSource = es;
  } catch {}
}

/* ==========================================================================
   MÉTRICAS LINKEDIN V4, INYECCIÓN APOLLO Y VERIFICACIÓN DE ESTADO
   ========================================================================== */
async function obtenerMetricasLinkedInV4(clientId) {
  const listRes = await fetch(`${getBaseUrl()}/api/v1/linkedin/cliente/${encodeURIComponent(clientId)}`);
  if (!listRes.ok) throw new Error(`HTTP ${listRes.status}`);
  const listData = await listRes.json();

  const campanas = Array.isArray(listData.campanas) ? listData.campanas : [];
  if (campanas.length === 0) return null;

  const latest = campanas[0];
  const activeCount = campanas.filter((c) => c.campaignStatus === 'ACTIVE').length;

  let stats = { impressions: 0, clicks: 0, costInUsd: 0 };
  try {
    const mRes = await fetch(`${getBaseUrl()}/api/v1/linkedin/metricas/${encodeURIComponent(latest.campaignId)}`);
    if (mRes.ok) stats = await mRes.json();
  } catch {}

  return {
    campaignId: latest.campaignId,
    audienceStatus: latest.audienceStatus || 'BUILDING',
    matchedCount: latest.matchedCount || 0,
    campaignStatus: latest.campaignStatus || 'DRAFT',
    spend: Number(stats.costInUsd || 0),
    impressions: Number(stats.impressions || 0),
    clicks: Number(stats.clicks || 0),
    activos: activeCount
  };
}

async function fetchClientMetrics() {
  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  try {
    const data = await obtenerMetricasLinkedInV4(CLIENT_STATE.clientId);
    if (!data) {
      CLIENT_STATE.campaignId = null;
      CLIENT_STATE.audienceStatus = null;
      setTxt('metric-spend', '$0');
      setTxt('metric-reach', '0');
      setTxt('metric-visitors', '0');
      setTxt('metric-activos', '0');
      return;
    }

    CLIENT_STATE.campaignId = data.campaignId;
    CLIENT_STATE.audienceStatus = data.audienceStatus;

    setTxt('metric-spend', `$${data.spend.toLocaleString('en-US', { maximumFractionDigits: data.spend % 1 === 0 ? 0 : 2 })}`);
    setTxt('metric-reach', data.impressions.toLocaleString('en-US'));
    setTxt('metric-visitors', data.clicks.toLocaleString('en-US'));
    setTxt('metric-activos', String(data.activos));
    setTxt('metric-reach-status', data.matchedCount > 0 ? data.matchedCount.toLocaleString('en-US') : data.audienceStatus);

    const btnCheck = document.getElementById('btn-client-activate-campaign');
    const textSpan = document.getElementById('btn-client-trigger-text');
    if (btnCheck) btnCheck.classList.remove('hidden');
    if (textSpan) {
      textSpan.textContent = data.audienceStatus === 'READY'
        ? `Audiencia READY (${data.matchedCount} perfiles)`
        : 'Verificar Estado en LinkedIn';
    }
  } catch {
    setTxt('metric-spend', '$0');
    setTxt('metric-reach', '0');
    setTxt('metric-visitors', '0');
  }
}

window.sodieFlujoInyeccionCliente = async function(overrideClientId = null) {
  const btnUpload = document.getElementById('btn-client-upload-excel');
  const paises = document.getElementById('client-paises')?.value || 'US, BR';
  const nicho = document.getElementById('client-nicho')?.value || 'SaaS B2B';
  const value = document.getElementById('client-value')?.value || '1500';
  const edadMin = document.getElementById('client-edad-min')?.value || '22';
  const edadMax = document.getElementById('client-edad-max')?.value || '55';
  const minRevenue = parseFloat(document.getElementById('client-min-revenue')?.value || '1000000');
  const maxRevenue = parseFloat(document.getElementById('client-max-revenue')?.value || '10000000');
  const maxLeads = parseInt(document.getElementById('client-max-leads')?.value || '1000', 10);
  const clientId = overrideClientId || CLIENT_STATE.clientId || 'CLIENT-#01';

  if (btnUpload) { btnUpload.disabled = true; btnUpload.textContent = 'Extrayendo Apollo y enviando a LinkedIn...'; }
  try {
    const res = await fetch(`${getBaseUrl()}/api/v1/segmentacion/procesar`, {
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
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Fallo al procesar segmentación V4');

    CLIENT_STATE.campaignId = data.linkedin?.campaignId || null;
    CLIENT_STATE.audienceStatus = data.linkedin?.audienceStatus || 'BUILDING';

    showToast('Audiencia V4 Enviada', `${data.totalRegistros || 0} correos inyectados en LinkedIn (${CLIENT_STATE.audienceStatus}).`);
    if (btnUpload) { btnUpload.disabled = false; btnUpload.textContent = '✓ Audiencia en LinkedIn (BUILDING 24–48h)'; }
    document.getElementById('btn-client-activate-campaign')?.classList.remove('hidden');
  } catch (err) {
    showToast('Error', err.message, true);
    if (btnUpload) { btnUpload.disabled = false; btnUpload.textContent = 'Actualizar Segmentación V4'; }
  }
};

// Reemplaza la antigua llamada muerta a /api/facebook/activar-borrador por verificación real en LinkedIn
async function sodieVerificarEstadoCampanaCliente() {
  const btn = document.getElementById('btn-client-activate-campaign');
  const textSpan = document.getElementById('btn-client-trigger-text');
  const timerSpan = document.getElementById('btn-client-trigger-timer');
  let timerInterval;

  if (btn) btn.disabled = true;
  if (textSpan) textSpan.textContent = 'Consultando estado en LinkedIn... ⏳';
  if (timerSpan) {
    timerSpan.classList.remove('hidden');
    const startTime = Date.now();
    timerInterval = setInterval(() => {
      const e = Date.now() - startTime;
      const m = String(Math.floor((e % 3600000) / 60000)).padStart(2, '0');
      const s = String(Math.floor((e % 60000) / 1000)).padStart(2, '0');
      const ms = String(Math.floor((e % 1000) / 10)).toString().padStart(2, '0');
      timerSpan.textContent = `${m}:${s}:${ms}`;
    }, 10);
  }

  try {
    let targetCampaignId = CLIENT_STATE.campaignId;
    if (!targetCampaignId) {
      const listData = await obtenerMetricasLinkedInV4(CLIENT_STATE.clientId);
      targetCampaignId = listData?.campaignId || null;
      CLIENT_STATE.campaignId = targetCampaignId;
    }

    if (!targetCampaignId) {
      throw new Error('Aún no hay borrador V4 creado para este cliente.');
    }

    const res = await fetch(`${getBaseUrl()}/api/v1/linkedin/estado/${encodeURIComponent(targetCampaignId)}`);
    const data = await res.json();
    clearInterval(timerInterval);

    if (!res.ok || !data.success) throw new Error(data.error || 'Error consultando LinkedIn');

    CLIENT_STATE.audienceStatus = data.audienceStatus;

    if (data.audienceStatus === 'READY' || data.audienceStatus === 'ACTIVE') {
      showToast('Audiencia READY', `${data.matchedCount || '300+'} perfiles B2B listos. Ya puedes cargar visuales y encender en LinkedIn.`);
      if (textSpan) textSpan.textContent = `✓ READY (${data.matchedCount || '300+'} perfiles) • `;
      fetchClientMetrics();
    } else if (['FAILED', 'ERROR', 'INVALID'].includes(String(data.audienceStatus).toUpperCase())) {
      showToast('Audiencia Fallida', `LinkedIn reportó estado: ${data.audienceStatus}`, true);
      if (textSpan) textSpan.textContent = `⚠️ ${data.audienceStatus} • `;
    } else {
      showToast('En Construcción (24–48h)', `Estado actual: ${data.audienceStatus}. Matches: ${data.matchedCount || 0}.`);
      if (textSpan) textSpan.textContent = `⏳ ${data.audienceStatus} • `;
    }
    if (btn) btn.disabled = false;
  } catch (err) {
    clearInterval(timerInterval);
    showToast('Error', err.message || 'No se pudo consultar el estado en LinkedIn.', true);
    if (textSpan) textSpan.textContent = 'Verificar Estado en LinkedIn';
    if (timerSpan) timerSpan.classList.add('hidden');
    if (btn) btn.disabled = false;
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
   MODO ADMIN: SELECTOR CLIENT 1-4 + TEST CONCURRENTE V4
   ========================================================================== */
async function switchSimulatedClient(clientId) {
  CLIENT_STATE.clientId = clientId;
  CLIENT_STATE.campaignId = null;
  CLIENT_STATE.audienceStatus = null;
  localStorage.setItem('sodie_client_id', clientId);

  const badge = document.getElementById('client-id-badge');
  if (badge) badge.textContent = `ADMIN → ${clientId}`;

  document.querySelectorAll('.admin-slot-btn').forEach((btn) => {
    const active = btn.getAttribute('data-slot') === clientId;
    btn.style.borderColor = active ? '#00ffcc' : '';
    btn.style.background = active ? 'rgba(0, 255, 204, 0.18)' : '';
    btn.style.color = active ? '#00ffcc' : '';
  });

  const fallback = MOCK_CLIENT_PROFILES[clientId] || MOCK_CLIENT_PROFILES['CLIENT-#01'];
  let view = {
    spend: fallback.spend,
    impressions: fallback.impressions,
    visitors: fallback.visitors,
    activos: fallback.activos,
    reach: fallback.reach,
    paises: fallback.paises,
    nicho: fallback.nicho,
    value: fallback.value
  };

  try {
    const live = await obtenerMetricasLinkedInV4(clientId);
    if (live) {
      CLIENT_STATE.campaignId = live.campaignId;
      CLIENT_STATE.audienceStatus = live.audienceStatus;
      view = {
        ...view,
        spend: live.spend,
        impressions: live.impressions,
        visitors: live.clicks,
        activos: live.activos,
        reach: live.matchedCount > 0 ? live.matchedCount : live.impressions
      };
    }
  } catch {}

  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };

  setTxt('metric-spend', `$${Number(view.spend || 0).toLocaleString('en-US')}`);
  setTxt('metric-reach', Number(view.reach || 0).toLocaleString('en-US'));
  setTxt('metric-reach-status', Number(view.impressions || 0).toLocaleString('en-US'));
  setTxt('metric-visitors', Number(view.visitors || 0).toLocaleString('en-US'));
  setTxt('metric-activos', Number(view.activos || 0).toLocaleString('en-US'));

  setVal('client-paises', view.paises || '');
  setVal('client-nicho', view.nicho || '');
  setVal('client-value', view.value || '');
}

async function runConcurrent4ClientTest() {
  const outputEl = document.getElementById('sim-4clients-output');
  const btn = document.getElementById('btn-run-4client-sim');
  const ids = ['CLIENT-#01', 'CLIENT-#02', 'CLIENT-#03', 'CLIENT-#04'];
  if (btn) btn.disabled = true;
  if (outputEl) { outputEl.classList.remove('hidden'); outputEl.innerHTML = 'Probando 4 sesiones V4...'; }

  const t0 = performance.now();
  const results = await Promise.all(ids.map(async (id) => {
    const start = performance.now();
    try {
      const [tRes, lRes] = await Promise.all([
        fetch(`${getBaseUrl()}/api/v1/timer/get-timer?clientId=${encodeURIComponent(id)}`),
        fetch(`${getBaseUrl()}/api/v1/linkedin/cliente/${encodeURIComponent(id)}`)
      ]);
      const ok = tRes.ok && lRes.ok;
      return { id, ok, ms: Math.round(performance.now() - start), status: ok ? 'AISLADO V4 OK' : 'FALLO PARCIAL' };
    } catch {
      return { id, ok: false, ms: Math.round(performance.now() - start), status: 'SIN CONEXIÓN' };
    }
  }));

  if (outputEl) {
    outputEl.innerHTML = `
      <div style="margin-bottom:6px; color:#00ffcc;"><strong>Test 4 Clientes V4 (${Math.round(performance.now() - t0)}ms):</strong></div>
      ${results.map((r) => `<div>• <strong>${r.id}</strong>: ${r.ok ? '✅' : '⚠️'} ${r.status} (${r.ms}ms)</div>`).join('')}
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
    sodieVerificarEstadoCampanaCliente();
  });

  document.querySelectorAll('.admin-slot-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchSimulatedClient(btn.getAttribute('data-slot')));
  });

  document.getElementById('btn-run-4client-sim')?.addEventListener('click', runConcurrent4ClientTest);

  window.addEventListener('beforeunload', () => {
    if (CLIENT_STATE.sseSource) CLIENT_STATE.sseSource.close();
  });
});
