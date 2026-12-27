/**
 * SODIE v4 - Motor de Firma Digital y Registro Legal de IP (js/contrato.js)
 * Vincula Client ID -> Contract ID (C-#01) y redirige al pipeline Apollo + LinkedIn V4 (?step=audiencia_v4)
 */

function getBaseUrl() {
  if (window.SODIE_CONFIG && window.SODIE_CONFIG.API_URL) {
    return window.SODIE_CONFIG.API_URL.replace(/\/$/, '');
  }
  return window.location.origin;
}

// Genera el ID de contrato sincronizado con el ID del cliente (ej: CLIENT-#01 -> C-#01)
function generateContractId(clientId) {
  const cleanId = (clientId || 'CLIENT-#01').trim().toUpperCase();
  if (cleanId === 'ADMIN' || cleanId.includes('ADMIN')) {
    return 'C-ADMIN';
  }
  const match = cleanId.match(/#?\d+/);
  if (match) {
    const numPart = match[0].startsWith('#') ? match[0] : `#${match[0]}`;
    return `C-${numPart}`;
  }
  return 'C-#01';
}

async function fetchPublicIp(timeoutMs = 3000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://api.ipify.org?format=json', { signal: controller.signal });
    if (!res.ok) return 'NO_DISPONIBLE';
    const data = await res.json();
    return data && data.ip ? data.ip : 'NO_DISPONIBLE';
  } catch {
    return 'NO_DISPONIBLE';
  } finally {
    clearTimeout(timeoutId);
  }
}

async function safeFetchJson(url, options = {}) {
  const res = await fetch(url, options);
  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

document.addEventListener('DOMContentLoaded', async () => {
  if (window.SODIE_CONFIG_READY) {
    try {
      await window.SODIE_CONFIG_READY;
    } catch {}
  }

  // Limpiar rastro viejo de Meta V3.5
  localStorage.removeItem('sodie_fb_user');

  const urlParams = new URLSearchParams(window.location.search);
  const isAdminOrTest = (
    sessionStorage.getItem('sodie_admin_session') === 'active' ||
    localStorage.getItem('sodie_admin_session') === 'active' ||
    localStorage.getItem('sodie_admin_bypass') === 'true' ||
    urlParams.get('admin') === 'true' ||
    urlParams.get('test') === 'true'
  );

  // 1. Extraer y persistir clientId, contractId y sessionId
  const clientId = (
    urlParams.get('clientId') ||
    (isAdminOrTest
      ? 'ADMIN'
      : localStorage.getItem('sodie_client_id') || localStorage.getItem('sodie_active_client_id') || 'CLIENT-#01')
  ).trim();
  const contractId = (urlParams.get('contractId') || generateContractId(clientId)).trim();
  const sessionId = urlParams.get('sessionId') || `sess_${Date.now()}`;

  localStorage.setItem('sodie_client_id', clientId);
  localStorage.setItem('sodie_active_client_id', clientId);
  localStorage.setItem('sodie_contract_id', contractId);

  // Autocompletar campos visuales si existen en contrato.html
  const contractIdInput = document.getElementById('contract_id');
  if (contractIdInput) contractIdInput.value = contractId;

  const contractBadge = document.getElementById('contract-id-display');
  if (contractBadge) contractBadge.textContent = `${clientId} • ${contractId}`;

  // Timestamp inicial de referencia (se actualiza al momento exacto de firmar)
  const timestampInput = document.getElementById('timestamp');
  if (timestampInput) timestampInput.value = new Date().toISOString();

  // Resolver IP pública en paralelo (evita race condition si firman rápido)
  const ipInput = document.getElementById('ip_address');
  const ipPromise = fetchPublicIp(3000);
  ipPromise.then((ip) => {
    if (ipInput) ipInput.value = ip;
  });

  function redirectToConfirmation() {
    const adminSuffix = isAdminOrTest ? '&admin=true' : '';
    const nextUrl = `/confirmacion.html?step=audiencia_v4&clientId=${encodeURIComponent(clientId)}&contractId=${encodeURIComponent(contractId)}&sessionId=${encodeURIComponent(sessionId)}${adminSuffix}`;
    window.location.href = nextUrl;
  }

  // 2. Manejador del Formulario de Firma Digital
  const contractForm = document.getElementById('contract-form');
  if (!contractForm) return;

  contractForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const fullNameEl = document.getElementById('user_fullname');
    const emailEl = document.getElementById('user_email');
    const termsEl = document.getElementById('accept_terms');
    const btnSubmit = contractForm.querySelector('.btn-submit') || contractForm.querySelector('button[type="submit"]');
    const originalBtnText = btnSubmit ? btnSubmit.textContent : 'Firmar Contrato';

    const rawName = fullNameEl ? fullNameEl.value.trim() : '';
    const rawEmail = emailEl ? emailEl.value.trim() : '';
    const acceptedTerms = termsEl ? termsEl.checked : false;

    if (!isAdminOrTest) {
      if (fullNameEl && !rawName) {
        alert('⚠️ Por favor ingresa tu nombre completo.');
        return;
      }
      if (emailEl && !rawEmail) {
        alert('⚠️ Por favor ingresa tu correo corporativo.');
        return;
      }
      if (termsEl && !acceptedTerms) {
        alert('⚠️ Debes aceptar los términos del contrato para continuar.');
        return;
      }
    }

    if (btnSubmit) {
      btnSubmit.disabled = true;
      btnSubmit.textContent = `Registrando ${contractId} y vinculando IP...`;
    }

    const resolvedIp = (ipInput && ipInput.value && ipInput.value !== 'NO_DISPONIBLE')
      ? ipInput.value
      : await ipPromise;
    if (ipInput) ipInput.value = resolvedIp;

    // Hora exacta del momento de la firma
    const signedAt = new Date().toISOString();
    if (timestampInput) timestampInput.value = signedAt;

    const payload = {
      clientId,
      contractId,
      sessionId,
      fullName: rawName || (isAdminOrTest ? 'Admin Test' : ''),
      email: rawEmail || (isAdminOrTest ? 'admin@socredi.com' : ''),
      ipAddress: resolvedIp,
      timestamp: signedAt,
      signedAt,
      acceptedTerms: isAdminOrTest ? true : acceptedTerms,
      platform: 'LINKEDIN_ADS_V4',
      softwareName: 'SODIE',
      softwareVersion: '4.0.0'
    };

    try {
      const { ok, status, data } = await safeFetchJson(`${getBaseUrl()}/api/webhook/contrato-firmado`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (ok && (!data || data.success !== false)) {
        localStorage.setItem('sodie_contract_webhook_synced', 'true');
        localStorage.removeItem('sodie_contract_pending_payload');
      } else {
        localStorage.setItem('sodie_contract_webhook_synced', 'false');
        localStorage.setItem('sodie_contract_pending_payload', JSON.stringify(payload));

        if (!isAdminOrTest) {
          alert(`⚠️ ${data?.error || `No se pudo registrar el contrato (HTTP ${status}). Intenta nuevamente.`}`);
          if (btnSubmit) {
            btnSubmit.disabled = false;
            btnSubmit.textContent = originalBtnText;
          }
          return;
        }
        console.warn(`👑 [MODO TEST/ADMIN] Webhook respondió HTTP ${status}, continuando a audiencia_v4...`);
      }
    } catch (error) {
      localStorage.setItem('sodie_contract_webhook_synced', 'false');
      localStorage.setItem('sodie_contract_pending_payload', JSON.stringify(payload));

      if (!isAdminOrTest) {
        alert('💥 Error de conexión al registrar tu firma. Verifica tu red e intenta nuevamente.');
        if (btnSubmit) {
          btnSubmit.disabled = false;
          btnSubmit.textContent = originalBtnText;
        }
        return;
      }
      console.warn('👑 [MODO TEST/ADMIN] Webhook no disponible, continuando a audiencia_v4...', error);
    }

    localStorage.setItem('sodie_contract_signed', 'true');
    localStorage.setItem('sodie_contract_completed', 'true');

    redirectToConfirmation();
  });
});
