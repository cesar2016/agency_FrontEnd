import api from '../services/api';

const SW_PATH = '/sw-push.js';

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getPushServiceWorkerRegistration() {
  if (!isPushSupported()) return null;
  const existing = await navigator.serviceWorker.getRegistration(SW_PATH);
  if (existing) return existing;
  return navigator.serviceWorker.register(SW_PATH);
}

export async function getCurrentPushSubscription() {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration(SW_PATH);
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeToSupportPush() {
  if (!isPushSupported()) {
    throw new Error('Este navegador no soporta notificaciones push.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Las notificaciones están bloqueadas en el navegador. Habilitalas desde el candado de la barra de direcciones.'
        : 'No se otorgó permiso para notificaciones.'
    );
  }

  const { data: keyData } = await api.get('/support-chat/vapid-public-key');
  if (!keyData?.configured || !keyData?.public_key) {
    throw new Error('El servidor todavía no tiene configuradas las claves VAPID para push.');
  }

  const reg = await getPushServiceWorkerRegistration();
  await navigator.serviceWorker.ready;

  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.public_key),
    });
  }

  const json = subscription.toJSON();
  const encoding =
    Array.isArray(PushManager.supportedContentEncodings) &&
    PushManager.supportedContentEncodings.includes('aes128gcm')
      ? 'aes128gcm'
      : 'aesgcm';

  await api.post('/support-chat/push-subscriptions', {
    endpoint: json.endpoint,
    keys: {
      p256dh: json.keys?.p256dh,
      auth: json.keys?.auth,
    },
    content_encoding: encoding,
  });

  return subscription;
}

export async function unsubscribeFromSupportPush() {
  const subscription = await getCurrentPushSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  try {
    await api.delete('/support-chat/push-subscriptions', { data: { endpoint } });
  } finally {
    await subscription.unsubscribe();
  }
}

const NOTIFICATION_SOUND_URL = '/agua-plop.mp3';

let notificationAudio = null;
let audioUnlocked = false;
let unlockInFlight = false;
let soundRequested = false;
let unlockListenersAttached = false;

function getNotificationAudio() {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!notificationAudio) {
    notificationAudio = new Audio(NOTIFICATION_SOUND_URL);
    notificationAudio.preload = 'auto';
    notificationAudio.addEventListener('ended', () => {
      soundRequested = false;
    });
  }
  return notificationAudio;
}

export function unlockNotificationSound(onUnlocked) {
  if (audioUnlocked || unlockInFlight || soundRequested) {
    if (audioUnlocked && onUnlocked) onUnlocked();
    return;
  }
  const audio = getNotificationAudio();
  if (!audio) return;

  unlockInFlight = true;
  try {
    audio.muted = true;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          audioUnlocked = true;
          unlockInFlight = false;
          if (!soundRequested) {
            audio.pause();
            audio.currentTime = 0;
          }
          audio.muted = false;
          if (onUnlocked) onUnlocked();
        })
        .catch(() => {
          audio.muted = false;
          unlockInFlight = false;
        });
    } else {
      audioUnlocked = true;
      unlockInFlight = false;
      if (!soundRequested) {
        audio.pause();
        audio.currentTime = 0;
      }
      audio.muted = false;
      if (onUnlocked) onUnlocked();
    }
  } catch {
    audio.muted = false;
    unlockInFlight = false;
  }
}

export function initNotificationAudioUnlock() {
  if (typeof window === 'undefined' || audioUnlocked || unlockListenersAttached) return;
  unlockListenersAttached = true;

  const events = ['pointerdown', 'keydown', 'touchstart'];
  const detach = () => {
    events.forEach((evt) => window.removeEventListener(evt, handleGesture));
    unlockListenersAttached = false;
  };
  const handleGesture = () => {
    unlockNotificationSound(detach);
  };

  events.forEach((evt) => window.addEventListener(evt, handleGesture, { passive: true }));
}

function playFallbackBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(660, now);
    osc1.frequency.setValueAtTime(880, now + 0.11);
    gain1.gain.setValueAtTime(0.08, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.28);
  } catch {
    /* AudioContext bloqueado antes de interacción: ignorar */
  }
}

export function playNotificationSound() {
  const audio = getNotificationAudio();
  if (!audio) {
    playFallbackBeep();
    return;
  }

  try {
    soundRequested = true;
    audio.muted = false;
    audio.volume = 1;
    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          audioUnlocked = true;
        })
        .catch(() => {
          soundRequested = false;
          playFallbackBeep();
        });
    } else {
      audioUnlocked = true;
    }
  } catch {
    soundRequested = false;
    playFallbackBeep();
  }
}

export const playNotificationBeep = playNotificationSound;

