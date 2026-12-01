/**
 * SOCREDI - Recovery & Error Alert SDK (v2)
 * Rastrea abandono por: Botón, Dispositivo, Formulario extenso, Chatbot e Idioma.
 * Conecta con Push VAPID + Slack Webhook del cliente.
 */
const SodieRecoverySDK = (() => {
  const API_URL = 'https://apisimulacion-3re4.onrender.com'; // Tu backend en Render

  // 1. GENERAR O RECUPERAR LEAD ID ÚNICO POR VISITANTE
  let leadId = localStorage.getItem('sodie_lead_id');
  if (!leadId) {
    leadId = `LEAD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    localStorage.setItem('sodie_lead_id', leadId);
  }

  // Estado de sesión del visitante
  const sessionTrack = {
    apiKey: 'DEMO_KEY',
    slackWebhook: '', // Opcional: si el cliente lo configura desde su panel
    lastReason: null,
    lastDetail: '',
    formFieldsTouched: new Set(),
    formSubmitted: false,
    chatbotInteracted: false,
    clickMap: {} // Para detectar botones rotos (rage clicks)
  };

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
  }

  // 2. DETECTORES AUTOMÁTICOS DE FRICCIÓN
  function iniciarDetectores() {
    // A) IDIOMA: Compara idioma del navegador vs idioma de la web
    const userLang = (navigator.language || 'es').slice(0, 2).toLowerCase();
    const pageLang = (document.documentElement.lang || 'es').slice(0, 2).toLowerCase();
    if (userLang !== pageLang) {
      sessionTrack.lastReason = 'IDIOMA';
      sessionTrack.lastDetail = `Navegador en "${userLang}" pero web en "${pageLang}"`;
    }

    // B) DISPOSITIVO: Detecta desbordamiento horizontal (web rota en móvil)
    setTimeout(() => {
      if (document.documentElement.scrollWidth > window.innerWidth + 12) {
        sessionTrack.lastReason = 'DISPOSITIVO';
        sessionTrack.lastDetail = `Desbordamiento en pantalla (${window.innerWidth}px)`;
      }
    }, 1500);

    // C) FORMULARIO EXTENSO: Cuenta cuántos campos toca sin enviar
    document.addEventListener('focusin', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
        const fieldName = e.target.name || e.target.id || e.target.placeholder || 'campo';
        sessionTrack.formFieldsTouched.add(fieldName);
        if (sessionTrack.formFieldsTouched.size >= 3 && !sessionTrack.formSubmitted) {
          sessionTrack.lastReason = 'FORMULARIO_EXTENSO';
          sessionTrack.lastDetail = `Abandonó tras tocar ${sessionTrack.formFieldsTouched.size} campos`;
        }
      }
    });

    document.addEventListener('submit', () => {
      sessionTrack.formSubmitted = true;
      if (sessionTrack.lastReason === 'FORMULARIO_EXTENSO') {
        sessionTrack.lastReason = null;
      }
    });

    // D) BOTÓN ROTO (Rage Clicks: 3+ clics en el mismo botón en 1.5s) Y CHATBOT
    document.addEventListener('click', (e) => {
      const target = e.target.closest('button, a, [role="button"]');
      if (!target) return;

      // Detectar interacción con Chatbot
      const inChat = target.closest('[id*="chat"], [class*="chat"], [id*="bot"]');
      if (inChat) {
        sessionTrack.chatbotInteracted = true;
        sessionTrack.lastReason = 'CHATBOT';
        sessionTrack.lastDetail = 'Salió tras interactuar con el chatbot sin convertir';
        return;
      }

      // Detectar botón que no responde (3 clics rápidos seguidos)
      const btnKey = target.id || target.innerText.trim().slice(0, 25) || 'boton';
      const now = Date.now();
      if (!sessionTrack.clickMap[btnKey] || now - sessionTrack.clickMap[btnKey].first > 1500) {
        sessionTrack.clickMap[btnKey] = { count: 1, first: now };
      } else {
        sessionTrack.clickMap[btnKey].count++;
        if (sessionTrack.clickMap[btnKey].count >= 3) {
          sessionTrack.lastReason = 'BOTON_ERROR';
          sessionTrack.lastDetail = `Botón sin respuesta: "${btnKey}"`;
          enviarAlertaInmediata('BOTON_ERROR', sessionTrack.lastDetail);
        }
      }
    });

    // E) ERRORES REALES DE JAVASCRIPT EN EL NAVEGADOR
    window.addEventListener('error', (event) => {
      sessionTrack.lastReason = 'BOTON_ERROR';
      sessionTrack.lastDetail = `Error JS: ${event.message}`;
      enviarAlertaInmediata('BOTON_ERROR', sessionTrack.lastDetail);
    });

    // F) ENVÍO GARANTIZADO AL SALIR DE LA WEB (sendBeacon no se cancela al cerrar pestaña)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && sessionTrack.lastReason) {
        const payload = JSON.stringify({
          apiKey: sessionTrack.apiKey,
          leadId,
          reason: sessionTrack.lastReason,
          detail: sessionTrack.lastDetail,
          url: window.location.href,
          device: /Mobi|Android/i.test(navigator.userAgent) ? 'Mobile' : 'Desktop',
          lang: navigator.language,
          slackWebhook: sessionTrack.slackWebhook
        });
        navigator.sendBeacon(`${API_URL}/api/tracker/exit`, new Blob([payload], { type: 'application/json' }));
      }
    });
  }

  function enviarAlertaInmediata(reason, detail) {
    fetch(`${API_URL}/api/tracker/exit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey: sessionTrack.apiKey,
        leadId,
        reason,
        detail,
        url: window.location.href,
        device: /Mobi|Android/i.test(navigator.userAgent) ? 'Mobile' : 'Desktop',
        lang: navigator.language,
        slackWebhook: sessionTrack.slackWebhook
      })
    }).catch(() => {});
  }

  // 3. SUSCRIBIR AL VISITANTE (O AL EQUIPO) A PUSH VAPID CON SU LEAD_ID
  async function activarPush(role = 'VISITOR', statusElId = null) {
    const setStatus = (m) => { const el = document.getElementById(statusElId); if (el) el.textContent = m; };
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return;

      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing) await existing.unsubscribe();

      const { publicKey } = await (await fetch(`${API_URL}/api/push/public-key`)).json();
      const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });

      await fetch(`${API_URL}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role, leadId, subscription })
      });

      setStatus(`✅ Push activo (${role === 'VISITOR' ? leadId : role})`);
    } catch (err) {
      setStatus(`❌ Error Push: ${err.message}`);
    }
  }

  function init(config = {}) {
    if (config.apiKey) sessionTrack.apiKey = config.apiKey;
    if (config.slackWebhook) sessionTrack.slackWebhook = config.slackWebhook;
    iniciarDetectores();
  }

  return { init, activarPush, getLeadId: () => leadId };
})();

// Arranque automático si se carga como script directo
document.addEventListener('DOMContentLoaded', () => {
  SodieRecoverySDK.init({ apiKey: 'DEMO_CLIENT_KEY' });
});
