/* Installation and offline readiness. No attendance records leave this device. */
(() => {
  'use strict';
  let registration = null;
  let installPrompt = null;
  let offlineReady = false;
  let statusSequence = 0;
  let retrying = false;
  const status = document.getElementById('offline-status');
  const installButton = document.getElementById('install-app');
  const retryButton = document.getElementById('offline-retry');
  const updateNote = document.getElementById('pwa-update');
  const help = document.getElementById('install-help');

  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  }

  function renderInstallButton() {
    if (!installButton) return;
    installButton.hidden = !installPrompt || isStandalone();
    installButton.disabled = !offlineReady;
  }

  function setStatus(message, ready = false, canRetry = false) {
    offlineReady = ready;
    if (status) {
      status.textContent = message;
      status.dataset.ready = String(ready);
    }
    if (retryButton) {
      retryButton.hidden = !canRetry;
      retryButton.disabled = retrying;
    }
    renderInstallButton();
  }

  function setReadyStatus() {
    setStatus(navigator.onLine
      ? 'Prêt hors connexion : pointage et exports disponibles.'
      : 'Hors connexion : pointage et exports disponibles sur ce téléphone.', true);
  }

  function showUpdate() {
    if (updateNote) updateNote.hidden = false;
  }

  function askWorker(worker, type = 'POINTAGE_CACHE_STATUS') {
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = window.setTimeout(() => {
        channel.port1.close();
        reject(new Error('Offline readiness timed out'));
      }, type === 'POINTAGE_PREPARE_OFFLINE' ? 30000 : 5000);
      channel.port1.onmessage = event => {
        window.clearTimeout(timer);
        channel.port1.close();
        resolve(event.data);
      };
      try {
        worker.postMessage({ type }, [channel.port2]);
      } catch (error) {
        window.clearTimeout(timer);
        channel.port1.close();
        reject(error);
      }
    });
  }

  async function checkReadiness() {
    const sequence = ++statusSequence;
    const worker = navigator.serviceWorker.controller || (registration && registration.active);
    if (!worker || worker.state !== 'activated') {
      setStatus(navigator.onLine
        ? 'Préparation du mode hors connexion… Gardez cette page ouverte.'
        : 'Mode hors connexion non prêt. Reconnectez-vous pour terminer la préparation.', false, !navigator.onLine);
      return;
    }
    try {
      const result = await askWorker(worker);
      if (sequence !== statusSequence) return;
      if (result && result.type === 'POINTAGE_CACHE_STATUS' && result.ready) {
        setReadyStatus();
      } else {
        setStatus('Mode hors connexion incomplet. Reconnectez-vous puis réessayez.', false, true);
      }
    } catch (_) {
      if (sequence === statusSequence) {
        setStatus('Mode hors connexion non confirmé. Reconnectez-vous puis réessayez.', false, true);
      }
    }
  }

  function observeWorker(worker) {
    if (!worker) return;
    const handleState = () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdate();
      if (worker.state === 'activated') checkReadiness();
      if (worker.state === 'redundant') {
        if (registration && registration.active) checkReadiness();
        else setStatus('Préparation hors connexion échouée. Reconnectez-vous puis réessayez.', false, true);
      }
    };
    worker.addEventListener('statechange', handleState);
    handleState();
  }

  async function register() {
    try {
      // Relative URLs keep this app within its hosting directory, including
      // https://<user>.github.io/pointage-pro/ and a custom static-host subpath.
      registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
      if (registration.waiting) showUpdate();
      observeWorker(registration.installing);
      observeWorker(registration.active);
      registration.addEventListener('updatefound', () => observeWorker(registration.installing));
      await checkReadiness();
    } catch (_) {
      // An update check can fail offline while the existing worker and its
      // complete cache remain usable. Verify that worker before warning.
      if (navigator.serviceWorker.controller) await checkReadiness();
      else setStatus('Préparation hors connexion impossible. Vérifiez la connexion puis réessayez.', false, true);
    }
  }

  if (help) {
    help.textContent = isStandalone()
      ? 'L’application est ouverte depuis votre écran d’accueil. Avant de partir sur le terrain, vérifiez « Prêt hors connexion », puis essayez de la rouvrir en mode avion.'
      : 'Android (Chrome) : menu ⋮ → Installer l’application ou Ajouter à l’écran d’accueil. iPhone : menu Partager → Sur l’écran d’accueil. Avant de partir, attendez « Prêt hors connexion », puis testez en mode avion.';
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    renderInstallButton();
  });

  if (installButton) installButton.addEventListener('click', async () => {
    if (!installPrompt || !offlineReady) return;
    const prompt = installPrompt;
    installPrompt = null;
    renderInstallButton();
    try {
      await prompt.prompt();
      await prompt.userChoice;
      // The browser's acceptance is not proof that installation completed.
      // appinstalled / standalone mode are the authoritative signals.
    } catch (_) {
      if (help) help.textContent = 'Utilisez le menu du navigateur : Installer l’application ou Ajouter à l’écran d’accueil.';
    }
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    renderInstallButton();
    if (help) help.textContent = 'Installation terminée. Ouvrez POINTAGE PRO depuis l’écran d’accueil, puis testez le mode avion avant de partir sur le terrain.';
  });

  if (!/^https?:$/.test(location.protocol)) {
    setStatus('Mode fichier local : ouvrez la version HTTPS pour installer et préparer le mode hors connexion.');
    return;
  }
  if (!window.isSecureContext || !('serviceWorker' in navigator)) {
    setStatus('Ce navigateur ne permet pas de préparer le mode hors connexion ici. Ouvrez le lien HTTPS dans Chrome ou Safari.');
    return;
  }

  if (retryButton) retryButton.addEventListener('click', async () => {
    if (retrying) return;
    retrying = true;
    retryButton.disabled = true;
    setStatus('Nouvelle tentative de préparation hors connexion…');
    try {
      await register();
      if (registration) await registration.update();
      const worker = navigator.serviceWorker.controller || (registration && registration.active);
      if (worker && worker.state === 'activated' && !offlineReady && !registration.waiting) {
        await askWorker(worker, 'POINTAGE_PREPARE_OFFLINE');
      }
      await checkReadiness();
    } catch (_) {
      setStatus('Préparation hors connexion échouée. Vérifiez la connexion puis réessayez.', false, true);
    } finally {
      retrying = false;
      retryButton.disabled = false;
    }
  });

  navigator.serviceWorker.addEventListener('controllerchange', checkReadiness);
  window.addEventListener('online', checkReadiness);
  window.addEventListener('offline', checkReadiness);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkReadiness();
  });
  register();
})();
