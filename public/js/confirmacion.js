/**
 * SODIE v4 - Confirmación & Onboarding Post-Pago (js/confirmacion.js)
 * Flujo 100% V4: ID -> Contrato -> Apollo/LinkedIn V4 -> Borrador -> Radar 4h (BUILDING/READY)
 * Soporta flujo real de clientes y Bypass fluido para ADMIN / Modo Test
 */

function getBaseUrl() {
  if (window.SODIE_CONFIG && window.SODIE_CONFIG.API_URL) {
    return window.SODIE_CONFIG.API_URL.replace(/\/$/, '');
  }
  return window.location.origin;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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

  const urlParams = new URLSearchParams(window.location.search);
  const role = urlParams.get('role');
  const isAdminOrTest = (
    sessionStorage.getItem('sodie_admin_session') === 'active' ||
    localStorage.getItem('sodie_admin_session') === 'active' ||
    localStorage.getItem('sodie_admin_bypass') === 'true' ||
    urlParams.get('admin') === 'true' ||
    urlParams.get('test') === 'true' ||
    role === 'admin'
  );

  // Si entra sin ?step en modo admin/test, inicia en 'generar_id'
  const step = urlParams.get('step') || (isAdminOrTest ? 'generar_id' : null);
  const campaignIdParam = urlParams.get('campaignId') || '';
  const validEmailsParam = urlParams.get('sent') || '';
  const sessionId = urlParams.get('sessionId') || `sess_${Date.now()}`;
  const paymentType = urlParams.get('paymentType');
  const clientIdParam = urlParams.get('clientId');

  const titleEl = document.getElementById('conf-title');
  const bodyEl = document.getElementById('conf-body');
  const badgeEl = document.getElementById('conf-badge');
  const loaderEl = document.getElementById('loader-box');
  const stepsContainer = document.getElementById('steps-container');
  const actionBtn = document.getElementById('conf-action-btn');
  const verifyBtn = document.getElementById('conf-verify-btn');

  function syncClientStorage(id) {
    localStorage.setItem('sodie_client_id', id);
    localStorage.setItem('sodie_active_client_id', id);
  }

  function showToast(title, body, isError = false) {
    const toast = document.getElementById('toast-notification');
    const tTitle = document.getElementById('toast-title');
    const tBody = document.getElementById('toast-body');
    if (!toast || !tTitle || !tBody) return;
    tTitle.textContent = title;
    tBody.textContent = body;
    toast.style.borderColor = isError ? '#c084fc' : '#00ffcc';
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 4000);
  }

  // Obtiene o asigna ID del cliente (ADMIN en modo test salvo que se pase ?clientId=...)
  async function resolveClientId() {
    if (clientIdParam) {
      syncClientStorage(clientIdParam);
      return clientIdParam;
    }

    if (isAdminOrTest) {
      syncClientStorage('ADMIN');
      return 'ADMIN';
    }

    const savedId = localStorage.getItem('sodie_client_id') || localStorage.getItem('sodie_active_client_id');
    if (savedId) {
      syncClientStorage(savedId);
      return savedId;
    }

    // Verifica que GET /api/v1/clients/next-id siga montada en tu index.js V4
    try {
      const { ok, data } = await safeFetchJson(`${getBaseUrl()}/api/v1/clients/next-id`);
      if (ok && data?.clientId) {
        syncClientStorage(data.clientId);
        return data.clientId;
      }
    } catch {
      console.warn('Fallback a ID local por defecto');
    }

    const fallbackId = 'CLIENT-#01';
    syncClientStorage(fallbackId);
    return fallbackId;
  }

  async function fetchLatestLinkedInCampaign(clientId) {
    try {
      const { ok, data } = await safeFetchJson(
        `${getBaseUrl()}/api/v1/linkedin/cliente/${encodeURIComponent(clientId)}`
      );
      if (ok && data && Array.isArray(data.campanas) && data.campanas.length > 0) {
        return data.campanas[0];
      }
    } catch {}
    return null;
  }

  const adminQuerySuffix = isAdminOrTest ? '&admin=true' : '';

  // =========================================================================
  // PASO 1 DE 3: CONFIRMAR PAGO, ASIGNAR ID Y SALTAR A CONTRATO.HTML
  // =========================================================================
  if (step === 'confirmar_pago' || step === 'generar_id' || step === 'aceptar_rol' || paymentType === 'RESERVA') {
    if (loaderEl) loaderEl.style.display = 'none';

    const activeClientId = await resolveClientId();
    const safeClientId = escapeHtml(activeClientId);
    localStorage.setItem('sodie_payment_completed', 'true');

    if (badgeEl) badgeEl.textContent = `Paso 1 de 3 • Cliente ${activeClientId}`;
    if (titleEl) titleEl.textContent = '¡Pago Registrado con Éxito!';
    if (bodyEl) {
      bodyEl.textContent = `Se ha asignado el ID ${activeClientId} a tu perfil corporativo. Firma el contrato digital para habilitar tu pipeline Apollo + LinkedIn V4.`;
    }

    if (stepsContainer) {
      stepsContainer.innerHTML = `
        <ul class="steps-list">
          <li>
            <span class="step-number">1</span>
            <div>Identificador corporativo asignado: <strong>${safeClientId}</strong></div>
          </li>
          <li>
            <span class="step-number">2</span>
            <div>Firma del contrato digital y registro de IP de seguridad.</div>
          </li>
        </ul>
      `;
    }

    if (actionBtn) actionBtn.style.display = 'none';
    if (verifyBtn) {
      verifyBtn.style.display = 'inline-flex';
      verifyBtn.textContent = 'Firmar Contrato Digital ➔';
      verifyBtn.onclick = () => {
        verifyBtn.textContent = 'Redirigiendo a contrato.html...';
        window.location.href = `/contrato.html?clientId=${encodeURIComponent(activeClientId)}&sessionId=${encodeURIComponent(sessionId)}&status=paid_success${adminQuerySuffix}`;
      };
    }
  }

  // =========================================================================
  // PASO 2 DE 3: CONFIGURACIÓN DEL BORRADOR APOLLO + LINKEDIN V4
  // =========================================================================
  else if (step === 'audiencia_v4') {
    if (loaderEl) loaderEl.style.display = 'none';
    const activeClientId = await resolveClientId();
    const existingCampaign = await fetchLatestLinkedInCampaign(activeClientId);

    if (badgeEl) badgeEl.textContent = `Paso 2 de 3 • Cliente ${activeClientId}`;
    if (titleEl) titleEl.textContent = 'Audiencia Apollo + Borrador LinkedIn V4';
    if (bodyEl) {
      bodyEl.textContent = existingCampaign
        ? 'Detectamos una audiencia/campaña V4 ya creada para tu cuenta. Puedes pasar directo al seguimiento o generar un nuevo borrador.'
        : 'Define el volumen de leads de Apollo y el presupuesto diario inicial del borrador en LinkedIn Ads.';
    }

    const existingBannerHtml = existingCampaign
      ? `
        <div style="background: rgba(0, 255, 204, 0.08); border: 1px solid rgba(0, 255, 204, 0.4); border-radius: 12px; padding: 14px; margin-bottom: 18px; color: #fff;">
          <strong style="color: #00ffcc; font-size: 0.9rem;">✓ Campaña V4 Detectada</strong>
          <p style="margin: 6px 0 0 0; font-size: 0.84rem; color: #cbd5e1; line-height: 1.4;">
            ID: <strong>${escapeHtml(existingCampaign.campaignId)}</strong> • Estado de audiencia: <strong>${escapeHtml(existingCampaign.audienceStatus || 'BUILDING')}</strong>
          </p>
        </div>
      `
      : '';

    if (stepsContainer) {
      stepsContainer.innerHTML = `
        ${existingBannerHtml}
        <div class="credentials-form">
          <h4 style="margin: 0 0 14px 0; font-size: 1rem; color: #fff;">Parámetros del Borrador V4</h4>

          <div class="form-group">
            <label for="input-max-leads" style="color: #cbd5e1; font-size: 0.9rem;">Máximo de Leads Apollo (SHA256)</label>
            <input type="number" id="input-max-leads" value="1000" min="50" max="10000" style="width: 100%; padding: 12px; margin-top: 6px; border-radius: 8px; border: 1px solid rgba(0,255,204,0.35); background: rgba(0,0,0,0.35); color: white;">
          </div>

          <div class="form-group" style="margin-top: 16px;">
            <label for="input-daily-budget" style="color: #cbd5e1; font-size: 0.9rem;">Presupuesto Diario Borrador LinkedIn (USD)</label>
            <input type="number" id="input-daily-budget" value="50" min="10" style="width: 100%; padding: 12px; margin-top: 6px; border-radius: 8px; border: 1px solid rgba(0,255,204,0.35); background: rgba(0,0,0,0.35); color: white;">
          </div>
        </div>
      `;
    }

    if (actionBtn) {
      if (existingCampaign?.campaignId) {
        actionBtn.style.display = 'inline-flex';
        actionBtn.textContent = 'Ver Estado Actual ➔';
        actionBtn.onclick = () => {
          window.location.href = `/confirmacion.html?step=esperar_maduracion&clientId=${encodeURIComponent(activeClientId)}&campaignId=${encodeURIComponent(existingCampaign.campaignId)}&sessionId=${encodeURIComponent(sessionId)}${adminQuerySuffix}`;
        };
      } else {
        actionBtn.style.display = 'none';
      }
    }

    if (verifyBtn) {
      verifyBtn.style.display = 'inline-flex';
      verifyBtn.textContent = existingCampaign ? 'Crear Nuevo Borrador V4' : 'Generar Borrador LinkedIn V4 ➔';
      verifyBtn.onclick = () => {
        const maxLeadsRaw = parseInt(document.getElementById('input-max-leads')?.value || '1000', 10);
        const budgetRaw = parseFloat(document.getElementById('input-daily-budget')?.value || '50');
        const maxLeads = Number.isFinite(maxLeadsRaw) && maxLeadsRaw >= 50 ? maxLeadsRaw : 1000;
        const dailyBudgetAmount = Number.isFinite(budgetRaw) && budgetRaw >= 10 ? budgetRaw : 50;

        sessionStorage.setItem('sodie_v4_draft_params', JSON.stringify({ maxLeads, dailyBudgetAmount }));
        window.location.href = `/confirmacion.html?step=crear_borrador_v4&clientId=${encodeURIComponent(activeClientId)}&sessionId=${encodeURIComponent(sessionId)}${adminQuerySuffix}`;
      };
    }
  }

  // =========================================================================
  // PASO 2.5: INYECCIÓN AUTOMÁTICA APOLLO -> SHA256 -> LINKEDIN BORRADOR V4
  // =========================================================================
  else if (step === 'crear_borrador_v4') {
    if (loaderEl) loaderEl.style.display = 'inline-block';
    const activeClientId = await resolveClientId();

    let draftParams = { maxLeads: 1000, dailyBudgetAmount: 50 };
    try {
      const saved = JSON.parse(sessionStorage.getItem('sodie_v4_draft_params') || '{}');
      if (saved.maxLeads) draftParams.maxLeads = saved.maxLeads;
      if (saved.dailyBudgetAmount) draftParams.dailyBudgetAmount = saved.dailyBudgetAmount;
    } catch {}

    if (badgeEl) badgeEl.textContent = `Paso 2 de 3 • Cliente ${activeClientId}`;
    if (titleEl) titleEl.textContent = 'Extrayendo Apollo y Creando Borrador V4...';
    if (bodyEl) {
      bodyEl.textContent = 'El motor SODIE v4 está extrayendo decisores B2B, cifrando correos con SHA256 y creando tu borrador pausado en LinkedIn Ads.';
    }

    if (stepsContainer) {
      stepsContainer.innerHTML = `
        <p style="color: #a1a1aa; text-align: center; font-size: 0.92rem;">
          Solicitando hasta <strong>${draftParams.maxLeads}</strong> leads con presupuesto diario de <strong>$${draftParams.dailyBudgetAmount} USD</strong>...
        </p>
      `;
    }

    if (actionBtn) actionBtn.style.display = 'none';
    if (verifyBtn) verifyBtn.style.display = 'none';

    try {
      const { ok, status, data } = await safeFetchJson(`${getBaseUrl()}/api/v1/linkedin/borrador/v4`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: activeClientId,
          maxLeads: draftParams.maxLeads,
          dailyBudgetAmount: draftParams.dailyBudgetAmount,
          triggeredBy: isAdminOrTest ? 'ADMIN' : activeClientId,
          timestamp: Date.now()
        })
      });

      if (ok && data?.success) {
        const createdCampaignId = data.data?.campaignId || campaignIdParam || '';
        const sentCount = data.data?.validEmailsSent || 0;
        sessionStorage.removeItem('sodie_v4_draft_params');
        window.location.href = `/confirmacion.html?step=esperar_maduracion&clientId=${encodeURIComponent(activeClientId)}&campaignId=${encodeURIComponent(createdCampaignId)}&sent=${encodeURIComponent(sentCount)}&sessionId=${encodeURIComponent(sessionId)}${adminQuerySuffix}`;
        return;
      }

      if (isAdminOrTest) {
        showToast('Modo Test/Admin', `Respuesta HTTP ${status}. Avanzando a Paso 3.`, true);
        setTimeout(() => {
          window.location.href = `/confirmacion.html?step=esperar_maduracion&clientId=${encodeURIComponent(activeClientId)}&campaignId=${encodeURIComponent(campaignIdParam || 'camp_v4_test')}&sessionId=${encodeURIComponent(sessionId)}${adminQuerySuffix}`;
        }, 1600);
        return;
      }

      if (loaderEl) loaderEl.style.display = 'none';
      if (titleEl) titleEl.textContent = '⚠️ Error Creando Borrador V4';
      if (bodyEl) bodyEl.textContent = data?.error || `El servidor respondió HTTP ${status}.`;
      if (actionBtn) {
        actionBtn.style.display = 'inline-flex';
        actionBtn.textContent = '← Ajustar Parámetros';
        actionBtn.onclick = () => {
          window.location.href = `/confirmacion.html?step=audiencia_v4&clientId=${encodeURIComponent(activeClientId)}&sessionId=${encodeURIComponent(sessionId)}${adminQuerySuffix}`;
        };
      }
      if (verifyBtn) {
        verifyBtn.style.display = 'inline-flex';
        verifyBtn.textContent = 'Reintentar Borrador';
        verifyBtn.onclick = () => window.location.reload();
      }
    } catch {
      if (isAdminOrTest) {
        setTimeout(() => {
          window.location.href = `/confirmacion.html?step=esperar_maduracion&clientId=${encodeURIComponent(activeClientId)}&campaignId=${encodeURIComponent(campaignIdParam || 'camp_v4_test')}&sessionId=${encodeURIComponent(sessionId)}${adminQuerySuffix}`;
        }, 1600);
        return;
      }

      if (loaderEl) loaderEl.style.display = 'none';
      if (titleEl) titleEl.textContent = '💥 Error de Conexión';
      if (bodyEl) bodyEl.textContent = 'No se pudo conectar con /api/v1/linkedin/borrador/v4.';
      if (verifyBtn) {
        verifyBtn.style.display = 'inline-flex';
        verifyBtn.textContent = 'Reintentar';
        verifyBtn.onclick = () => window.location.reload();
      }
    }
  }

  // =========================================================================
  // PASO 3 DE 3: MADURACIÓN (24–48H) / RADAR 4H & VERIFICACIÓN EN LINKEDIN
  // =========================================================================
  else if (step === 'esperar_maduracion') {
    if (loaderEl) loaderEl.style.display = 'none';
    const activeClientId = await resolveClientId();

    let resolvedCampaignId = campaignIdParam;
    let initialStatus = 'BUILDING';
    let initialMatches = 0;

    if (!resolvedCampaignId) {
      const latest = await fetchLatestLinkedInCampaign(activeClientId);
      if (latest) {
        resolvedCampaignId = latest.campaignId || '';
        initialStatus = latest.audienceStatus || 'BUILDING';
        initialMatches = latest.matchedCount || 0;
      }
    }

    if (badgeEl) badgeEl.textContent = `Paso 3 de 3 • Cliente ${activeClientId}`;
    if (titleEl) titleEl.textContent = 'Borrador LinkedIn V4 en Maduración';
    if (bodyEl) {
      bodyEl.textContent = 'Tu campaña se creó en borrador mientras LinkedIn indexa los correos SHA256 (24–48h). El Radar 4h monitorea el estado y te enviará alerta Push al pasar a READY.';
    }

    const emailsNote = validEmailsParam
      ? `<p style="margin: 6px 0 0 0; font-size: 0.83rem; color: #00ffcc;">Correos válidos enviados: <strong>${escapeHtml(validEmailsParam)}</strong></p>`
      : '';

    if (stepsContainer) {
      stepsContainer.innerHTML = `
        <div style="background: rgba(0, 255, 204, 0.08); border: 1px solid rgba(0, 255, 204, 0.35); border-radius: 12px; padding: 16px; margin-bottom: 18px; color: #fff;">
          <h4 style="margin: 0 0 6px 0; color: #00ffcc; font-size: 0.95rem;">🛡️ Estado de Audiencia LinkedIn</h4>
          <p id="v4-live-status" style="margin: 0; font-size: 0.86rem; color: #cbd5e1; line-height: 1.4;">
            Estado actual: <strong>${escapeHtml(initialStatus)}</strong> • Matches: <strong>${escapeHtml(initialMatches)}</strong>
          </p>
          ${resolvedCampaignId ? `<p style="margin: 6px 0 0 0; font-size: 0.78rem; color: #94a3b8;">Campaña ID: ${escapeHtml(resolvedCampaignId)}</p>` : ''}
          ${emailsNote}
          ${resolvedCampaignId ? `<button id="btn-refresh-linkedin-status" type="button" style="margin-top: 12px; background: rgba(0,255,204,0.16); border: 1px solid #00ffcc; color: #00ffcc; padding: 7px 14px; border-radius: 8px; cursor: pointer; font-size: 0.8rem;">↻ Verificar Estado Ahora</button>` : ''}
        </div>
        <ul class="steps-list">
          <li>
            <span class="step-number">1</span>
            <div>Recibe la alerta Push cuando el Radar 4h confirme estado <strong>READY</strong>.</div>
          </li>
          <li>
            <span class="step-number">2</span>
            <div>Carga tus creativos y enciende la campaña en LinkedIn Campaign Manager.</div>
          </li>
        </ul>
      `;
    }

    async function refreshLinkedInStatus() {
      if (!resolvedCampaignId || resolvedCampaignId === 'camp_v4_test') return;
      const statusEl = document.getElementById('v4-live-status');
      if (statusEl) statusEl.innerHTML = 'Consultando estado en LinkedIn...';
      try {
        const { ok, data } = await safeFetchJson(
          `${getBaseUrl()}/api/v1/linkedin/estado/${encodeURIComponent(resolvedCampaignId)}`
        );
        if (ok && data?.success) {
          const st = escapeHtml(data.audienceStatus || 'BUILDING');
          const mc = escapeHtml(data.matchedCount ?? 0);
          if (statusEl) statusEl.innerHTML = `Estado actual: <strong>${st}</strong> • Matches: <strong>${mc}</strong>`;
          if (String(data.audienceStatus).toUpperCase() === 'READY') {
            showToast('Audiencia READY', `${data.matchedCount || '300+'} perfiles B2B listos en LinkedIn.`);
          }
          return;
        }
        if (statusEl) statusEl.innerHTML = `Estado actual: <strong>${escapeHtml(initialStatus)}</strong> (sin actualización remota)`;
      } catch {
        if (statusEl) statusEl.innerHTML = `Estado actual: <strong>${escapeHtml(initialStatus)}</strong> (error consultando servidor)`;
      }
    }

    if (resolvedCampaignId) {
      refreshLinkedInStatus();
      document.getElementById('btn-refresh-linkedin-status')?.addEventListener('click', refreshLinkedInStatus);
    }

    if (actionBtn) {
      actionBtn.style.display = 'inline-flex';
      actionBtn.textContent = 'Abrir LinkedIn Campaign Manager ↗';
      actionBtn.onclick = () => {
        window.open('https://www.linkedin.com/campaignmanager/', '_blank', 'noopener,noreferrer');
      };
    }

    const cleanClientId = activeClientId.trim().toUpperCase();
    const isAdminUser = isAdminOrTest || cleanClientId === 'ADMIN' || cleanClientId.includes('ADMIN');

    if (verifyBtn) {
      verifyBtn.style.display = 'inline-flex';
      verifyBtn.textContent = 'Ir a mi Dashboard ➔';
      verifyBtn.onclick = () => {
        window.location.href = isAdminUser
          ? `/client.html?clientId=ADMIN&admin=true&sessionId=${encodeURIComponent(sessionId)}&status=verifying`
          : `/client.html?clientId=${encodeURIComponent(cleanClientId)}&sessionId=${encodeURIComponent(sessionId)}&status=verifying`;
      };
    }
  }

  // =========================================================================
  // FALLBACK POR DEFECTO
  // =========================================================================
  else {
    if (loaderEl) loaderEl.style.display = 'none';
    const activeClientId = await resolveClientId();

    if (badgeEl) badgeEl.textContent = isAdminOrTest ? 'SODIE v4 Admin' : `SODIE v4 • ${activeClientId}`;
    if (titleEl) titleEl.textContent = 'Confirmación SODIE v4';
    if (bodyEl) bodyEl.textContent = 'Selecciona a dónde deseas dirigirte:';

    if (actionBtn) {
      actionBtn.style.display = 'inline-flex';
      actionBtn.textContent = 'Iniciar Flujo V4 (Paso 1) ➔';
      actionBtn.onclick = () => {
        window.location.href = `/confirmacion.html?step=generar_id&clientId=${encodeURIComponent(activeClientId)}${adminQuerySuffix}`;
      };
    }

    if (verifyBtn) {
      verifyBtn.style.display = 'inline-flex';
      verifyBtn.textContent = isAdminOrTest ? 'Ir a Vista Cliente (Admin)' : 'Ir al Dashboard';
      verifyBtn.onclick = () => {
        window.location.href = isAdminOrTest
          ? `/client.html?clientId=ADMIN&admin=true&sessionId=${encodeURIComponent(sessionId)}`
          : `/client.html?clientId=${encodeURIComponent(activeClientId)}&sessionId=${encodeURIComponent(sessionId)}`;
      };
    }
  }
});
