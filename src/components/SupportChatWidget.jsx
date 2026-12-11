import { useState, useEffect, useRef, useCallback } from 'react';
import {
  FiMessageCircle,
  FiX,
  FiSend,
  FiBell,
  FiBellOff,
  FiSearch,
  FiArrowLeft,
  FiUsers,
  FiMessageSquare,
  FiMove,
} from 'react-icons/fi';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import {
  isPushSupported,
  getCurrentPushSubscription,
  subscribeToSupportPush,
  unsubscribeFromSupportPush,
  playNotificationSound,
  initNotificationAudioUnlock,
} from '../utils/supportPush';

const BUBBLE_POS_STORAGE_KEY = 'support_chat_bubble_pos_v1';
const GUEST_SESSION_STORAGE_KEY = 'support_chat_guest_session_v1';
const BUBBLE_MARGIN = 8;
const DRAG_THRESHOLD_PX = 6;

function loadGuestSession() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(GUEST_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.token === 'string' && parsed.token.length >= 32) {
      return {
        token: parsed.token,
        conversationId: parsed.conversationId || null,
        name: typeof parsed.name === 'string' ? parsed.name : '',
        contact: typeof parsed.contact === 'string' ? parsed.contact : '',
      };
    }
  } catch {
    /* silencioso */
  }
  return null;
}

function saveGuestSession(session) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(GUEST_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* silencioso */
  }
}

function clearGuestSession() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(GUEST_SESSION_STORAGE_KEY);
  } catch {
    /* silencioso */
  }
}

function loadSavedBubblePos() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(BUBBLE_POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    /* silencioso */
  }
  return null;
}

function clampBubblePos(x, y, width, height) {
  if (typeof window === 'undefined') return { x, y };
  const maxX = Math.max(BUBBLE_MARGIN, window.innerWidth - width - BUBBLE_MARGIN);
  const maxY = Math.max(BUBBLE_MARGIN, window.innerHeight - height - BUBBLE_MARGIN);
  return {
    x: Math.round(Math.min(Math.max(BUBBLE_MARGIN, x), maxX)),
    y: Math.round(Math.min(Math.max(BUBBLE_MARGIN, y), maxY)),
  };
}

function computeChatPanelRect({ isAgent, bubblePos, bubbleSize, viewport }) {
  const margin = viewport.w < 640 ? 8 : 16;
  const gap = 12;
  const width = isAgent
    ? Math.min(700, Math.max(280, viewport.w - margin * 2))
    : Math.min(390, Math.max(280, viewport.w - margin * 2));
  const height = isAgent
    ? Math.min(560, Math.max(320, Math.floor(viewport.h * 0.82)))
    : Math.min(520, Math.max(320, Math.floor(viewport.h * 0.8)));

  const defaultOffset = viewport.w < 640 ? 16 : 24;
  const bLeft = bubblePos ? bubblePos.x : viewport.w - defaultOffset - bubbleSize.w;
  const bTop = bubblePos ? bubblePos.y : viewport.h - defaultOffset - bubbleSize.h;
  const bRight = bLeft + bubbleSize.w;
  const bBottom = bTop + bubbleSize.h;
  const bCenterX = bLeft + bubbleSize.w / 2;

  const spaceAbove = bTop - gap - margin;
  const spaceBelow = viewport.h - bBottom - gap - margin;

  let top;
  if (spaceAbove >= height) {
    top = bTop - gap - height;
  } else if (spaceBelow >= height) {
    top = bBottom + gap;
  } else if (spaceAbove >= spaceBelow) {
    top = bTop - gap - height;
  } else {
    top = bBottom + gap;
  }

  let left = bCenterX >= viewport.w / 2 ? bRight - width : bLeft;

  const maxLeft = Math.max(margin, viewport.w - width - margin);
  const maxTop = Math.max(margin, viewport.h - height - margin);

  return {
    left: Math.round(Math.min(Math.max(margin, left), maxLeft)),
    top: Math.round(Math.min(Math.max(margin, top), maxTop)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  const time = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  if (isToday) return time;
  const date = d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  return `${date} ${time}`;
}

function resolveMessageStatus(message) {
  if (!message) return 'sent';
  if (message.status === 'sending') return 'sending';
  if (message.read_at || message.status === 'read') return 'read';
  if (message.delivered_at || message.status === 'delivered') return 'delivered';
  return 'sent';
}

function applyMessageReceipts(list, receipts, viewerRole) {
  if (!receipts) return list;
  const maxDeliveredId = Number(receipts.max_delivered_id || 0);
  const maxReadId = Number(receipts.max_read_id || 0);
  if (maxDeliveredId <= 0 && maxReadId <= 0) return list;

  let changed = false;
  const nowIso = new Date().toISOString();
  const next = list.map((m) => {
    if (m.sender_role !== viewerRole || typeof m.id !== 'number') return m;
    if (maxReadId > 0 && m.id <= maxReadId && (!m.read_at || m.status !== 'read')) {
      changed = true;
      return {
        ...m,
        delivered_at: m.delivered_at || nowIso,
        read_at: m.read_at || nowIso,
        status: 'read',
      };
    }
    if (
      maxDeliveredId > 0 &&
      m.id <= maxDeliveredId &&
      !m.read_at &&
      (!m.delivered_at || m.status !== 'delivered')
    ) {
      changed = true;
      return {
        ...m,
        delivered_at: m.delivered_at || nowIso,
        status: 'delivered',
      };
    }
    return m;
  });

  return changed ? next : list;
}

// Indicador de estado tipo WhatsApp:
// - sending: relojito gris (enviando)
// - sent: 1 check gris (enviado al servidor)
// - delivered: 2 checks grises (entregado al destinatario)
// - read: 2 checks celestes (visto / leído)
function MessageStatusChecks({ status, deliveredAt, readAt, variant = 'bubble' }) {
  const isList = variant === 'list';
  const mutedClass = isList ? 'text-gray-400' : 'text-slate-200/75';
  const deliveredClass = isList ? 'text-gray-400' : 'text-slate-200/85';
  const readClass = 'text-[#5ce1ff] drop-shadow-[0_0_2px_rgba(92,225,255,0.55)]';

  if (status === 'sending') {
    return (
      <span
        className={`inline-flex items-center shrink-0 ${mutedClass}`}
        title="Enviando..."
        aria-label="Enviando"
      >
        <svg
          width={isList ? 12 : 13}
          height={isList ? 12 : 13}
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="8" cy="8" r="6" />
          <path d="M8 4.8V8l2.2 1.4" />
        </svg>
      </span>
    );
  }

  if (status === 'sent') {
    return (
      <span
        className={`inline-flex items-center shrink-0 ${mutedClass}`}
        title="Enviado"
        aria-label="Enviado"
      >
        <svg
          width={isList ? 13 : 14}
          height={isList ? 10 : 11}
          viewBox="0 0 16 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2.5 6.4 6 9.9 13.5 2.3" />
        </svg>
      </span>
    );
  }

  const isRead = status === 'read';
  const label = isRead
    ? readAt
      ? `Visto ${formatTime(readAt)}`
      : 'Visto'
    : deliveredAt
      ? `Entregado ${formatTime(deliveredAt)}`
      : 'Entregado';

  return (
    <span
      className={`inline-flex items-center shrink-0 ${isRead ? readClass : deliveredClass}`}
      title={label}
      aria-label={label}
    >
      <svg
        width={isList ? 16 : 18}
        height={isList ? 10 : 11}
        viewBox="0 0 21 12"
        fill="none"
        stroke="currentColor"
        strokeWidth={isRead ? '2.15' : '1.9'}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M1.5 6.4 5 9.9 12.5 2.3" />
        <path d="M7.2 6.4 10.7 9.9 18.2 2.3" />
      </svg>
    </span>
  );
}

export default function SupportChatWidget({ guestMode = false, initialGuestContact = '' } = {}) {
  const { user } = useAuth();
  const chatRole = guestMode ? 'client' : user?.support_chat_role || null;
  const isAgent = !guestMode && chatRole === 'agent';
  const isClient = guestMode || chatRole === 'client';
  const enabled = guestMode || isAgent || isClient;

  const initialGuest = guestMode ? loadGuestSession() : null;
  const [guestSession, setGuestSession] = useState(initialGuest);
  const [guestName, setGuestName] = useState(() => initialGuest?.name || '');
  const [guestContact, setGuestContact] = useState(
    () => initialGuest?.contact || initialGuestContact || ''
  );

  const [isOpen, setIsOpen] = useState(false);
  const [totalUnread, setTotalUnread] = useState(0);
  const [conversations, setConversations] = useState([]);
  const [clients, setClients] = useState([]);
  const [agentTab, setAgentTab] = useState('chats'); // 'chats' | 'clients'
  const [searchTerm, setSearchTerm] = useState('');

  const [activeConversationId, setActiveConversationId] = useState(
    () => initialGuest?.conversationId || null
  );
  const [pendingClient, setPendingClient] = useState(null); // cliente seleccionado sin charla previa
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Estado de Web Push (exclusivo para Cesar SAdmin)
  const [pushSupported] = useState(() => isPushSupported());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushPermission, setPushPermission] = useState(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState('');

  // Aviso dentro del panel para Cesar SAdmin cuando entra mensaje de otra charla mientras ya está chateando
  const [incomingBanner, setIncomingBanner] = useState(null);

  // Posición arrastrable de la burbuja flotante
  const [bubblePos, setBubblePos] = useState(() => loadSavedBubblePos());
  const [isDragging, setIsDragging] = useState(false);
  const [bubbleSize, setBubbleSize] = useState({ w: 170, h: 52 });
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  const guestTokenRef = useRef(initialGuest?.token || '');
  const guestNameInputRef = useRef(null);
  const lastMessageIdRef = useRef(0);
  const summaryInitializedRef = useRef(false);
  const lastSummaryNotifIdRef = useRef(0);
  const lastPlayedMsgIdRef = useRef(0);
  const isOpenRef = useRef(false);
  const skipNextOpenLoadRef = useRef(false);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const openConversationFromNotifRef = useRef(null);
  const bubbleRef = useRef(null);
  const dragRef = useRef(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    guestTokenRef.current = guestSession?.token || '';
  }, [guestSession]);

  useEffect(() => {
    if (guestMode && initialGuestContact && !guestSession?.token) {
      setGuestContact((prev) => prev || initialGuestContact);
    }
  }, [guestMode, initialGuestContact, guestSession?.token]);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  // Preparar desbloqueo del sonido /agua-plop.mp3 en la primera interacción del usuario
  useEffect(() => {
    if (!enabled) return;
    initNotificationAudioUnlock();
  }, [enabled]);

  // Reiniciar estado de seguimiento si cambia el usuario logueado
  useEffect(() => {
    if (guestMode) return;
    summaryInitializedRef.current = false;
    lastSummaryNotifIdRef.current = 0;
    lastPlayedMsgIdRef.current = 0;
    lastMessageIdRef.current = 0;
  }, [user?.id, guestMode]);

  const resetGuestSession = useCallback(() => {
    clearGuestSession();
    guestTokenRef.current = '';
    setGuestSession(null);
    setActiveConversationId(null);
    setMessages([]);
    setTotalUnread(0);
    setErrorMsg('');
    lastMessageIdRef.current = 0;
    summaryInitializedRef.current = false;
    lastSummaryNotifIdRef.current = 0;
    lastPlayedMsgIdRef.current = 0;
  }, []);

  // Mantener la burbuja dentro de los límites visibles de la pantalla y actualizar viewport
  useEffect(() => {
    if (!enabled) return;

    const syncBounds = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport({ w: vw, h: vh });

      const rect = bubbleRef.current?.getBoundingClientRect();
      const w = rect?.width || 170;
      const h = rect?.height || 52;
      setBubbleSize({ w, h });

      setBubblePos((prev) => {
        if (!prev) return null;
        const clamped = clampBubblePos(prev.x, prev.y, w, h);
        return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
      });
    };

    syncBounds();
    window.addEventListener('resize', syncBounds);
    return () => window.removeEventListener('resize', syncBounds);
  }, [enabled, isOpen]);

  const notifyIncomingMessage = useCallback((msgId) => {
    const numericId = Number(msgId || 0);
    if (numericId > 0 && numericId <= lastPlayedMsgIdRef.current) return;
    if (numericId > 0) {
      lastPlayedMsgIdRef.current = numericId;
    }
    playNotificationSound();
  }, []);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    });
  }, []);

  const activeConversationIdRef = useRef(activeConversationId);
  const pendingClientRef = useRef(pendingClient);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    pendingClientRef.current = pendingClient;
  }, [pendingClient]);

  // Marcar conversación como leída
  const markConversationRead = useCallback(
    async (convId) => {
      if (guestMode) {
        if (!guestTokenRef.current) return;
        try {
          await api.post(
            '/public/support-chat/read',
            {},
            { headers: { 'X-Support-Guest-Token': guestTokenRef.current } }
          );
          setTotalUnread(0);
        } catch {
          /* silencioso */
        }
        return;
      }

      if (!convId) return;
      try {
        await api.post(`/support-chat/conversations/${convId}/read`);
        setConversations((prev) => {
          const next = prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c));
          setTotalUnread(next.reduce((sum, c) => sum + Number(c.unread_count || 0), 0));
          return next;
        });
        if (isClient) {
          setTotalUnread(0);
        }
      } catch {
        /* silencioso */
      }
    },
    [guestMode, isClient]
  );

  // Cargar lista de conversaciones
  const fetchConversations = useCallback(async () => {
    if (!enabled) return [];
    if (guestMode) {
      return activeConversationIdRef.current ? [{ id: activeConversationIdRef.current }] : [];
    }
    try {
      const { data } = await api.get('/support-chat/conversations');
      const list = Array.isArray(data?.conversations) ? data.conversations : [];
      setConversations(list);
      const unreadSum = list.reduce((sum, c) => sum + Number(c.unread_count || 0), 0);
      setTotalUnread(unreadSum);
      return list;
    } catch {
      return [];
    }
  }, [enabled, guestMode]);

  // Cargar lista de clientes admin (solo Cesar SAdmin)
  const fetchClients = useCallback(async () => {
    if (!isAgent) return;
    try {
      const { data } = await api.get('/support-chat/clients');
      setClients(Array.isArray(data?.clients) ? data.clients : []);
    } catch {
      /* silencioso */
    }
  }, [isAgent]);

  // Cargar mensajes (inicial o incremental con after_id) + actualizar estados de entrega/lectura
  const fetchMessages = useCallback(
    async (convId, { incremental = false } = {}) => {
      if (guestMode) {
        if (!guestTokenRef.current) return;
      } else if (!convId) {
        return;
      }

      if (!incremental) setLoadingMessages(true);
      try {
        const afterId = incremental ? lastMessageIdRef.current : 0;
        const { data } = guestMode
          ? await api.get('/public/support-chat/messages', {
              params: afterId > 0 ? { after_id: afterId } : undefined,
              headers: { 'X-Support-Guest-Token': guestTokenRef.current },
            })
          : await api.get(`/support-chat/conversations/${convId}/messages`, {
              params: afterId > 0 ? { after_id: afterId } : undefined,
            });
        const incoming = Array.isArray(data?.messages) ? data.messages : [];
        const receipts = data?.receipts || null;
        const resolvedConvId = data?.conversation?.id || convId;

        if (guestMode && resolvedConvId && resolvedConvId !== activeConversationIdRef.current) {
          setActiveConversationId(resolvedConvId);
        }

        if (!incremental) {
          setMessages(applyMessageReceipts(incoming, receipts, chatRole));
          lastMessageIdRef.current = incoming.length > 0 ? Number(incoming[incoming.length - 1].id) : 0;
          const oppositeMsgs = incoming.filter((m) => m.sender_role !== chatRole);
          if (oppositeMsgs.length > 0) {
            const maxOppositeId = Math.max(...oppositeMsgs.map((m) => Number(m.id)));
            lastSummaryNotifIdRef.current = Math.max(lastSummaryNotifIdRef.current, maxOppositeId);
            lastPlayedMsgIdRef.current = Math.max(lastPlayedMsgIdRef.current, maxOppositeId);
          }
          scrollToBottom();
          markConversationRead(resolvedConvId);
        } else {
          const prevLastId = lastMessageIdRef.current;
          const fresh = incoming.filter((m) => Number(m.id) > prevLastId);
          if (fresh.length > 0) {
            lastMessageIdRef.current = Math.max(...fresh.map((m) => Number(m.id)));
          }

          if (fresh.length > 0 || receipts) {
            setMessages((prev) => {
              let next = prev;
              if (fresh.length > 0) {
                const existingIds = new Set(prev.map((m) => m.id));
                const toAppend = fresh.filter((m) => !existingIds.has(m.id));
                if (toAppend.length > 0) {
                  next = [...prev, ...toAppend];
                }
              }
              return applyMessageReceipts(next, receipts, chatRole);
            });
          }

          if (fresh.length > 0) {
            const oppositeMsgs = fresh.filter((m) => m.sender_role !== chatRole);
            if (oppositeMsgs.length > 0) {
              const maxOppositeId = Math.max(...oppositeMsgs.map((m) => Number(m.id)));
              summaryInitializedRef.current = true;
              lastSummaryNotifIdRef.current = Math.max(lastSummaryNotifIdRef.current, maxOppositeId);
              notifyIncomingMessage(maxOppositeId);
              markConversationRead(resolvedConvId);
            }
            scrollToBottom();
          }
        }
      } catch (err) {
        if (guestMode && err?.response?.status === 404) {
          resetGuestSession();
        } else if (!incremental) {
          setErrorMsg('No se pudieron cargar los mensajes.');
        }
      } finally {
        if (!incremental) setLoadingMessages(false);
      }
    },
    [chatRole, guestMode, markConversationRead, notifyIncomingMessage, resetGuestSession, scrollToBottom]
  );

  // Abrir una conversación específica
  const selectConversation = useCallback(
    (convId) => {
      setPendingClient(null);
      setActiveConversationId(convId);
      setErrorMsg('');
      lastMessageIdRef.current = 0;
      fetchMessages(convId, { incremental: false });
      setTimeout(() => inputRef.current?.focus(), 100);
    },
    [fetchMessages]
  );

  // Abrir charla con un cliente admin desde la pestaña "Clientes"
  const selectClientToChat = useCallback(
    (client) => {
      if (client.conversation_id) {
        setAgentTab('chats');
        selectConversation(client.conversation_id);
        return;
      }
      const existing = conversations.find((c) => c.client_user_id === client.id);
      if (existing) {
        setAgentTab('chats');
        selectConversation(existing.id);
        return;
      }
      setActiveConversationId(null);
      setPendingClient(client);
      setMessages([]);
      lastMessageIdRef.current = 0;
      setErrorMsg('');
      setTimeout(() => inputRef.current?.focus(), 100);
    },
    [conversations, selectConversation]
  );

  // Abrir desde notificación push, respuesta entrante o query param ?openSupportChat=
  const openFromNotification = useCallback(
    async (convId) => {
      if (!isOpenRef.current) {
        skipNextOpenLoadRef.current = true;
      }
      setIsOpen(true);
      setIncomingBanner(null);
      if (isAgent) setAgentTab('chats');
      const list = await fetchConversations();
      if (isAgent) fetchClients();
      if (convId && Number(convId) > 0) {
        selectConversation(Number(convId));
      } else if (isClient && list.length > 0) {
        selectConversation(list[0].id);
      }
    },
    [fetchClients, fetchConversations, isAgent, isClient, selectConversation]
  );

  useEffect(() => {
    openConversationFromNotifRef.current = openFromNotification;
  }, [openFromNotification]);

  // Detectar ?openSupportChat= en URL y mensajes del Service Worker
  useEffect(() => {
    if (!enabled) return;

    const params = new URLSearchParams(window.location.search);
    const openParam = params.get('openSupportChat');
    if (openParam) {
      const parsedId = parseInt(openParam, 10);
      openConversationFromNotifRef.current?.(Number.isNaN(parsedId) ? null : parsedId);
      params.delete('openSupportChat');
      const nextSearch = params.toString();
      const nextUrl = window.location.pathname + (nextSearch ? `?${nextSearch}` : '') + window.location.hash;
      window.history.replaceState({}, '', nextUrl);
    }

    const handleSwMessage = (event) => {
      if (event.data?.type === 'OPEN_SUPPORT_CHAT') {
        openConversationFromNotifRef.current?.(event.data.conversationId || null);
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
      return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    }
    return undefined;
  }, [enabled]);

  // Verificar estado actual de suscripción Push para Cesar SAdmin y sincronizar si ya estaba activa
  useEffect(() => {
    if (!isAgent || !pushSupported) return;
    let cancelled = false;
    (async () => {
      const sub = await getCurrentPushSubscription();
      if (cancelled) return;
      if (sub) {
        setPushSubscribed(true);
        setPushPermission(Notification.permission);
        // Re-sincronizar silenciosamente el endpoint con el backend por si cambió el servidor/BD
        try {
          const json = sub.toJSON();
          await api.post('/support-chat/push-subscriptions', {
            endpoint: json.endpoint,
            keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
            content_encoding: 'aes128gcm',
          });
        } catch {
          /* silencioso */
        }
      } else {
        setPushSubscribed(false);
        setPushPermission(Notification.permission);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAgent, pushSupported]);

  // Polling ligero de resumen: detecta respuestas nuevas, reproduce /agua-plop.mp3 y abre la ventana sola
  useEffect(() => {
    if (!enabled) return;
    if (guestMode && !guestSession?.token) return;

    const pollSummary = async () => {
      if (guestMode && !guestTokenRef.current) return;
      try {
        const { data } = guestMode
          ? await api.get('/public/support-chat/summary', {
              headers: { 'X-Support-Guest-Token': guestTokenRef.current },
            })
          : await api.get('/support-chat/summary');

        if (guestMode && data?.active === false) {
          resetGuestSession();
          return;
        }

        const unread = Number(data?.total_unread || 0);
        setTotalUnread(unread);

        if (isClient && data?.conversation_id && !activeConversationIdRef.current) {
          setActiveConversationId(data.conversation_id);
        }

        const latest = isAgent ? data?.latest_client_message : data?.latest_agent_message;
        const latestId = Number(latest?.id || 0);

        if (!summaryInitializedRef.current) {
          summaryInitializedRef.current = true;
          lastSummaryNotifIdRef.current = latestId;
          if (latestId > 0) {
            lastPlayedMsgIdRef.current = Math.max(lastPlayedMsgIdRef.current, latestId);
          }
          return;
        }

        if (latestId > lastSummaryNotifIdRef.current) {
          lastSummaryNotifIdRef.current = latestId;
          const targetConvId = latest?.conversation_id || data?.conversation_id || null;
          notifyIncomingMessage(latestId);

          if (!isOpenRef.current) {
            // Abrir automáticamente la ventana del chat al recibir una respuesta o mensaje nuevo
            openConversationFromNotifRef.current?.(targetConvId);
          } else if (isClient) {
            if (targetConvId && targetConvId === activeConversationIdRef.current) {
              fetchMessages(targetConvId, { incremental: true });
            } else {
              openConversationFromNotifRef.current?.(targetConvId);
            }
          } else if (isAgent) {
            fetchConversations();
            if (targetConvId && targetConvId === activeConversationIdRef.current) {
              fetchMessages(targetConvId, { incremental: true });
            } else if (!activeConversationIdRef.current && !pendingClientRef.current) {
              openConversationFromNotifRef.current?.(targetConvId);
            } else {
              setIncomingBanner({
                title: `Nuevo mensaje de ${latest?.client_name || 'Cliente'}`,
                body: latest?.body || 'Tenés un mensaje nuevo',
                conversationId: targetConvId,
              });
            }
          }
        }
      } catch {
        /* silencioso */
      }
    };

    pollSummary();
    const timer = setInterval(pollSummary, isOpen ? 8000 : 5000);
    const onVis = () => {
      if (!document.hidden) pollSummary();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    enabled,
    guestMode,
    guestSession?.token,
    isAgent,
    isClient,
    isOpen,
    fetchConversations,
    fetchMessages,
    notifyIncomingMessage,
    resetGuestSession,
  ]);

  // Al abrir el panel manualmente, cargar conversaciones y mensajes
  useEffect(() => {
    if (!enabled || !isOpen) return;

    if (skipNextOpenLoadRef.current) {
      skipNextOpenLoadRef.current = false;
      return;
    }

    if (guestMode) {
      if (guestTokenRef.current) {
        lastMessageIdRef.current = 0;
        fetchMessages(activeConversationIdRef.current || 'guest', { incremental: false });
      } else {
        setMessages([]);
        setTimeout(() => guestNameInputRef.current?.focus(), 100);
      }
      return undefined;
    }

    let cancelled = false;
    (async () => {
      const list = await fetchConversations();
      if (cancelled) return;
      if (isAgent) {
        fetchClients();
      } else if (isClient) {
        const myConvId = list[0]?.id || activeConversationIdRef.current;
        if (myConvId) {
          setActiveConversationId(myConvId);
          lastMessageIdRef.current = 0;
          fetchMessages(myConvId, { incremental: false });
        } else {
          setMessages([]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, isOpen, guestMode]);

  // Polling vivo cada 3s de mensajes nuevos cuando el chat está abierto
  useEffect(() => {
    if (!enabled || !isOpen) return;

    const msgTimer = setInterval(() => {
      if (document.hidden) return;
      if (guestMode) {
        if (guestTokenRef.current) {
          fetchMessages(activeConversationId || 'guest', { incremental: true });
        }
      } else if (activeConversationId) {
        fetchMessages(activeConversationId, { incremental: true });
      }
    }, 3000);

    const listTimer = isAgent
      ? setInterval(() => {
          if (!document.hidden) fetchConversations();
        }, 5000)
      : null;

    return () => {
      clearInterval(msgTimer);
      if (listTimer) clearInterval(listTimer);
    };
  }, [enabled, isOpen, guestMode, isAgent, activeConversationId, fetchMessages, fetchConversations]);

  // Enviar mensaje (con estado optimista "sending" -> "sent")
  const handleSend = async (e) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;

    if (guestMode && !guestTokenRef.current) {
      if (!guestName.trim()) {
        setErrorMsg('Ingresá tu nombre para iniciar el chat con soporte.');
        guestNameInputRef.current?.focus();
        return;
      }
    }

    const canSend =
      guestMode || Boolean(activeConversationId) || isClient || (isAgent && Boolean(pendingClient));
    if (!canSend) return;

    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg = {
      id: tempId,
      conversation_id: activeConversationId,
      sender_role: chatRole,
      body,
      status: 'sending',
      delivered_at: null,
      read_at: null,
      created_at: new Date().toISOString(),
    };

    setSending(true);
    setErrorMsg('');
    setDraft('');
    setMessages((prev) => [...prev, optimisticMsg]);
    scrollToBottom();

    try {
      let res;
      if (guestMode) {
        res = await api.post(
          '/public/support-chat/messages',
          {
            body,
            guest_name: guestName.trim() || undefined,
            guest_contact: guestContact.trim() || undefined,
          },
          {
            headers: guestTokenRef.current
              ? { 'X-Support-Guest-Token': guestTokenRef.current }
              : undefined,
          }
        );
      } else if (activeConversationId) {
        res = await api.post(`/support-chat/conversations/${activeConversationId}/messages`, { body });
      } else if (isClient) {
        res = await api.post('/support-chat/messages', { body });
      } else {
        res = await api.post('/support-chat/messages', {
          client_user_id: pendingClient.id,
          body,
        });
      }

      const newConv = res.data?.conversation;
      const newMsg = res.data?.message;

      if (guestMode && res.data?.guest_token) {
        const nextSession = {
          token: res.data.guest_token,
          conversationId: newConv?.id || null,
          name: guestName.trim(),
          contact: guestContact.trim(),
        };
        guestTokenRef.current = nextSession.token;
        summaryInitializedRef.current = true;
        saveGuestSession(nextSession);
        setGuestSession(nextSession);
      }

      if (newConv?.id && !activeConversationId) {
        setActiveConversationId(newConv.id);
        setPendingClient(null);
      }

      if (newMsg) {
        setMessages((prev) => {
          const withoutTemp = prev.filter((m) => m.id !== tempId);
          if (withoutTemp.some((m) => m.id === newMsg.id)) return withoutTemp;
          return [...withoutTemp, newMsg];
        });
        lastMessageIdRef.current = Math.max(lastMessageIdRef.current, Number(newMsg.id));
        scrollToBottom();
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
      }

      if (!guestMode) {
        fetchConversations();
        if (isAgent) fetchClients();
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setDraft((prev) => prev || body);
      setErrorMsg(err.response?.data?.message || 'No se pudo enviar el mensaje.');
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const handleEnablePush = async () => {
    setPushBusy(true);
    setPushFeedback('');
    try {
      await subscribeToSupportPush();
      setPushSubscribed(true);
      setPushPermission('granted');
      setPushFeedback('Notificaciones push activadas en este dispositivo.');
    } catch (err) {
      setPushPermission(typeof Notification !== 'undefined' ? Notification.permission : 'default');
      setPushFeedback(err.message || 'No se pudieron activar las notificaciones push.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushBusy(true);
    setPushFeedback('');
    try {
      await unsubscribeFromSupportPush();
      setPushSubscribed(false);
      setPushFeedback('Notificaciones push desactivadas en este dispositivo.');
    } catch {
      setPushFeedback('Error al desactivar las notificaciones.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    setPushBusy(true);
    setPushFeedback('');
    try {
      const { data } = await api.post('/support-chat/push-test');
      setPushFeedback(
        data?.ok
          ? 'Notificación de prueba enviada.'
          : 'No se pudo entregar la notificación (revisá los permisos del navegador).'
      );
    } catch (err) {
      setPushFeedback(err.response?.data?.message || 'Error al probar push.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleBubblePointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = bubbleRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLeft: rect.left,
      startTop: rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
      lastPos: { x: Math.round(rect.left), y: Math.round(rect.top) },
    };
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* silencioso */
    }
  };

  const handleBubblePointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    if (!drag.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      drag.moved = true;
      setIsDragging(true);
    }

    const nextPos = clampBubblePos(
      drag.startLeft + dx,
      drag.startTop + dy,
      drag.width,
      drag.height
    );
    drag.lastPos = nextPos;
    setBubblePos(nextPos);
  };

  const finishBubbleDrag = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* silencioso */
    }

    if (drag.moved) {
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 120);
      try {
        localStorage.setItem(BUBBLE_POS_STORAGE_KEY, JSON.stringify(drag.lastPos));
      } catch {
        /* silencioso */
      }
    }

    dragRef.current = null;
    setIsDragging(false);
  };

  const handleBubbleClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setIsOpen((prev) => !prev);
    setIncomingBanner(null);
  };

  if (!enabled) return null;

  const activeConversation = conversations.find((c) => c.id === activeConversationId) || null;
  const activeClientInfo = activeConversation?.client || pendingClient || null;

  const filteredConversations = conversations.filter((c) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    const name = (c.client?.name || '').toLowerCase();
    const uname = (c.client?.username || '').toLowerCase();
    return name.includes(q) || uname.includes(q);
  });

  const filteredClients = clients.filter((c) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      (c.name || '').toLowerCase().includes(q) ||
      (c.username || '').toLowerCase().includes(q)
    );
  });

  const agentShowingThread = isAgent && Boolean(activeConversationId || pendingClient);
  const panelRect = isOpen
    ? computeChatPanelRect({ isAgent, bubblePos, bubbleSize, viewport })
    : null;

  return (
    <>
      {/* Ventana del chat abierta (posicionada dinámicamente cerca de la burbuja sin salirse de pantalla) */}
      {isOpen && panelRect && (
        <div
          style={{
            left: `${panelRect.left}px`,
            top: `${panelRect.top}px`,
            width: `${panelRect.width}px`,
            height: `${panelRect.height}px`,
          }}
          className="fixed z-[51] bg-gray-900/95 backdrop-blur-md border border-indigo-500/30 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-indigo-900/90 to-purple-900/90 border-b border-indigo-500/30 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
              <div className="min-w-0">
                <div className="text-sm font-bold text-white truncate">
                  {isAgent ? 'Chat Soporte en Vivo' : 'Soporte en Vivo'}
                </div>
                <div className="text-[11px] text-indigo-200/80 truncate">
                  {isAgent
                    ? 'Exclusivo Cesar SAdmin • Clientes Admin y Login'
                    : guestMode
                      ? guestSession?.name
                        ? `Conectado como ${guestSession.name}`
                        : 'Consultá en vivo con administración'
                      : 'Comunicación directa con administración'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {guestMode && guestSession?.token && (
                <button
                  type="button"
                  onClick={resetGuestSession}
                  title="Iniciar una consulta nueva"
                  className="text-[11px] font-medium text-indigo-200 hover:text-white bg-white/10 hover:bg-white/20 px-2 py-1 rounded-lg transition cursor-pointer"
                >
                  Nueva
                </button>
              )}

              {isAgent && pushSupported && (
                pushSubscribed ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleTestPush}
                      title="Enviar notificación push de prueba"
                      className="text-[11px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 hover:bg-emerald-500/30 px-2 py-1 rounded-lg flex items-center gap-1 transition cursor-pointer"
                    >
                      <FiBell size={12} /> Push activo
                    </button>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleDisablePush}
                      title="Desactivar push en este dispositivo"
                      className="text-gray-300 hover:text-red-300 p-1 rounded-lg hover:bg-white/10 transition cursor-pointer"
                    >
                      <FiBellOff size={14} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={handleEnablePush}
                    title={
                      pushPermission === 'denied'
                        ? 'Permiso bloqueado en el navegador'
                        : 'Activar notificaciones push en este dispositivo'
                    }
                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 transition cursor-pointer ${
                      pushPermission === 'denied'
                        ? 'bg-red-500/20 text-red-200 border border-red-400/40'
                        : 'bg-amber-500/25 text-amber-200 border border-amber-400/50 hover:bg-amber-500/40'
                    }`}
                  >
                    <FiBell size={12} /> {pushBusy ? 'Activando...' : 'Activar Push'}
                  </button>
                )
              )}

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-gray-300 hover:text-white p-1 rounded-lg hover:bg-white/10 transition cursor-pointer"
                aria-label="Cerrar chat"
              >
                <FiX size={18} />
              </button>
            </div>
          </div>

          {isAgent && pushFeedback && (
            <div className="bg-indigo-950/90 border-b border-indigo-500/30 px-4 py-1.5 text-xs text-indigo-200 flex items-center justify-between gap-2 shrink-0">
              <span>{pushFeedback}</span>
              <button
                type="button"
                onClick={() => setPushFeedback('')}
                className="text-indigo-300 hover:text-white"
              >
                <FiX size={13} />
              </button>
            </div>
          )}

          {isAgent && incomingBanner && (
            <div
              onClick={() => openFromNotification(incomingBanner.conversationId)}
              className="bg-emerald-950/85 hover:bg-emerald-900/80 border-b border-emerald-500/40 px-4 py-2 text-xs text-emerald-100 flex items-center justify-between gap-2 shrink-0 cursor-pointer transition"
            >
              <div className="min-w-0 flex-1 truncate">
                <span className="font-bold text-emerald-300">{incomingBanner.title}:</span>{' '}
                <span>{incomingBanner.body}</span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIncomingBanner(null);
                }}
                className="text-emerald-300 hover:text-white shrink-0"
                aria-label="Cerrar aviso"
              >
                <FiX size={13} />
              </button>
            </div>
          )}

          {/* Cuerpo: vista doble para Cesar SAdmin, vista simple para cliente admin */}
          {isAgent ? (
            <div className="flex-1 flex min-h-0 overflow-hidden">
              {/* Columna izquierda: Bandeja de charlas / clientes */}
              <div
                className={`${
                  agentShowingThread ? 'hidden sm:flex' : 'flex'
                } w-full sm:w-64 border-r border-indigo-500/20 flex-col bg-gray-950/50 shrink-0`}
              >
                <div className="p-2 border-b border-indigo-500/20 space-y-2">
                  <div className="grid grid-cols-2 gap-1 bg-gray-900 p-1 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setAgentTab('chats')}
                      className={`text-xs font-semibold py-1.5 rounded-md flex items-center justify-center gap-1 transition cursor-pointer ${
                        agentTab === 'chats'
                          ? 'bg-indigo-600 text-white'
                          : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      <FiMessageSquare size={12} /> Charlas ({conversations.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAgentTab('clients')}
                      className={`text-xs font-semibold py-1.5 rounded-md flex items-center justify-center gap-1 transition cursor-pointer ${
                        agentTab === 'clients'
                          ? 'bg-indigo-600 text-white'
                          : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      <FiUsers size={12} /> Admins ({clients.length})
                    </button>
                  </div>

                  <div className="relative">
                    <FiSearch
                      size={13}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                    />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Buscar cliente..."
                      className="w-full bg-gray-900 border border-gray-700 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-gray-400 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-gray-800/70">
                  {agentTab === 'chats' ? (
                    filteredConversations.length === 0 ? (
                      <div className="p-4 text-center text-xs text-gray-400">
                        Sin charlas activas todavía.
                      </div>
                    ) : (
                      filteredConversations.map((conv) => {
                        const isSelected = conv.id === activeConversationId;
                        return (
                          <button
                            key={conv.id}
                            type="button"
                            onClick={() => selectConversation(conv.id)}
                            className={`w-full text-left px-3 py-2.5 transition flex flex-col gap-1 cursor-pointer ${
                              isSelected
                                ? 'bg-indigo-600/25 border-l-2 border-indigo-400'
                                : 'hover:bg-white/5'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs font-bold text-white truncate">
                                  {conv.client?.name || 'Cliente Admin'}
                                </span>
                                {conv.is_guest && (
                                  <span className="bg-amber-500/20 text-amber-300 border border-amber-400/35 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide shrink-0">
                                    Login
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {conv.unread_count > 0 && (
                                  <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none">
                                    {conv.unread_count}
                                  </span>
                                )}
                                <span className="text-[10px] text-gray-400">
                                  {formatTime(conv.last_message_at)}
                                </span>
                              </div>
                            </div>
                            <div className="text-[11px] text-gray-400 flex items-center gap-1 min-w-0">
                              {conv.last_message_sender_role === 'agent' && conv.last_message_status && (
                                <MessageStatusChecks status={conv.last_message_status} variant="list" />
                              )}
                              <span className="truncate">
                                {conv.last_message_preview || 'Sin mensajes'}
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )
                  ) : filteredClients.length === 0 ? (
                    <div className="p-4 text-center text-xs text-gray-400">
                      No se encontraron clientes admin.
                    </div>
                  ) : (
                    filteredClients.map((cl) => (
                      <button
                        key={cl.id}
                        type="button"
                        onClick={() => selectClientToChat(cl)}
                        className="w-full text-left px-3 py-2.5 hover:bg-white/5 transition flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{cl.name}</div>
                          <div className="text-[11px] text-gray-400 truncate">@{cl.username}</div>
                        </div>
                        <FiMessageCircle size={14} className="text-indigo-400 shrink-0" />
                      </button>
                    ))
                  )}
                </div>
              </div>

              {/* Columna derecha: Hilo de mensajes activo */}
              <div
                className={`${
                  agentShowingThread ? 'flex' : 'hidden sm:flex'
                } flex-1 flex-col min-w-0 bg-gray-900/60`}
              >
                {!activeClientInfo ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-gray-400">
                    <FiMessageCircle size={36} className="text-indigo-400/50 mb-3" />
                    <p className="text-sm font-medium text-gray-300">Seleccioná una charla</p>
                    <p className="text-xs text-gray-400 mt-1">
                      Elegí un cliente admin de la lista o iniciá una charla nueva desde la pestaña Admins.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="px-3 py-2.5 border-b border-indigo-500/20 bg-gray-900/90 flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveConversationId(null);
                          setPendingClient(null);
                        }}
                        className="sm:hidden text-gray-300 hover:text-white p-1"
                        aria-label="Volver a charlas"
                      >
                        <FiArrowLeft size={16} />
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-white truncate">
                            {activeClientInfo.name}
                          </span>
                          {activeClientInfo.is_guest && (
                            <span className="bg-amber-500/20 text-amber-300 border border-amber-400/35 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide shrink-0">
                              Login
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-gray-400 truncate">
                          {activeClientInfo.is_guest
                            ? activeClientInfo.username && activeClientInfo.username !== 'desde-login'
                              ? `Contacto: ${activeClientInfo.username}`
                              : 'Chat iniciado desde la pantalla de Login'
                            : `@${activeClientInfo.username}${activeClientInfo.whatsapp ? ` • ${activeClientInfo.whatsapp}` : ''}`}
                        </div>
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                      {loadingMessages ? (
                        <div className="text-center text-xs text-gray-400 py-8">
                          Cargando mensajes...
                        </div>
                      ) : messages.length === 0 ? (
                        <div className="text-center text-xs text-gray-400 py-8">
                          Todavía no hay mensajes con {activeClientInfo.name}. Escribí el primero abajo.
                        </div>
                      ) : (
                        messages.map((m) => {
                          const mine = m.sender_role === 'agent';
                          return (
                            <div
                              key={m.id}
                              className={`flex ${mine ? 'justify-end' : 'justify-start'}`}
                            >
                              <div
                                className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm shadow ${
                                  mine
                                    ? 'bg-indigo-600 text-white rounded-br-sm'
                                    : 'bg-gray-800 border border-gray-700 text-gray-100 rounded-bl-sm'
                                }`}
                              >
                                <div className="whitespace-pre-wrap break-words leading-snug">
                                  {m.body}
                                </div>
                                <div
                                  className={`text-[10px] mt-1 flex items-center justify-end gap-1 ${
                                    mine ? 'text-indigo-200' : 'text-gray-400'
                                  }`}
                                >
                                  <span>{formatTime(m.created_at)}</span>
                                  {mine && (
                                    <MessageStatusChecks
                                      status={resolveMessageStatus(m)}
                                      deliveredAt={m.delivered_at}
                                      readAt={m.read_at}
                                    />
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                      <div ref={messagesEndRef} />
                    </div>

                    {errorMsg && (
                      <div className="px-3 py-1.5 text-xs text-red-300 bg-red-950/60 border-t border-red-500/30">
                        {errorMsg}
                      </div>
                    )}

                    <form
                      onSubmit={handleSend}
                      className="p-2.5 border-t border-indigo-500/20 bg-gray-900 flex items-center gap-2 shrink-0"
                    >
                      <input
                        ref={inputRef}
                        type="text"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder={`Responder a ${activeClientInfo.name}...`}
                        maxLength={2000}
                        className="flex-1 bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-sm text-white placeholder-gray-400 focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="submit"
                        disabled={sending || !draft.trim()}
                        className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white p-2.5 rounded-xl transition cursor-pointer shrink-0"
                        aria-label="Enviar mensaje"
                      >
                        <FiSend size={16} />
                      </button>
                    </form>
                  </>
                )}
              </div>
            </div>
          ) : (
            /* Vista Cliente Admin o Visitante en Login */
            <div className="flex-1 flex flex-col min-h-0 bg-gray-900/60">
              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                {loadingMessages ? (
                  <div className="text-center text-xs text-gray-400 py-8">Cargando mensajes...</div>
                ) : messages.length === 0 ? (
                  guestMode && !guestSession?.token ? (
                    <div className="bg-indigo-950/50 border border-indigo-500/25 rounded-xl p-4 my-2 space-y-3">
                      <div className="text-center">
                        <FiMessageCircle size={26} className="text-indigo-400 mx-auto mb-1.5" />
                        <p className="text-sm font-semibold text-white">
                          ¡Hola! ¿Necesitás ayuda?
                        </p>
                        <p className="text-xs text-gray-300 mt-1 leading-relaxed">
                          Completá tu nombre y escribinos tu consulta abajo para hablar en vivo con soporte.
                        </p>
                      </div>
                      <div className="space-y-2">
                        <div>
                          <label className="text-[11px] font-medium text-indigo-200 block mb-1">
                            Tu nombre *
                          </label>
                          <input
                            ref={guestNameInputRef}
                            type="text"
                            value={guestName}
                            onChange={(e) => {
                              setGuestName(e.target.value);
                              if (errorMsg) setErrorMsg('');
                            }}
                            placeholder="Ej: Juan Pérez"
                            maxLength={120}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-gray-400 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-medium text-gray-300 block mb-1">
                            Usuario o contacto (opcional)
                          </label>
                          <input
                            type="text"
                            value={guestContact}
                            onChange={(e) => setGuestContact(e.target.value)}
                            placeholder="Usuario de agencia, email o teléfono"
                            maxLength={160}
                            className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-gray-400 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-indigo-950/50 border border-indigo-500/20 rounded-xl p-4 text-center my-6">
                      <FiMessageCircle size={28} className="text-indigo-400 mx-auto mb-2" />
                      <p className="text-sm font-semibold text-white">
                        ¡Hola {guestMode ? guestSession?.name || '' : user?.name}!
                      </p>
                      <p className="text-xs text-gray-300 mt-1 leading-relaxed">
                        Escribinos tu consulta acá para hablar en vivo con soporte técnico de administración.
                      </p>
                    </div>
                  )
                ) : (
                  messages.map((m) => {
                    const mine = m.sender_role === 'client';
                    return (
                      <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow ${
                            mine
                              ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-br-sm'
                              : 'bg-gray-800 border border-gray-700 text-gray-100 rounded-bl-sm'
                          }`}
                        >
                          {!mine && (
                            <div className="text-[10px] font-bold text-emerald-400 mb-0.5">
                              Soporte
                            </div>
                          )}
                          <div className="whitespace-pre-wrap break-words leading-snug">
                            {m.body}
                          </div>
                          <div
                            className={`text-[10px] mt-1 flex items-center justify-end gap-1 ${
                              mine ? 'text-indigo-200' : 'text-gray-400'
                            }`}
                          >
                            <span>{formatTime(m.created_at)}</span>
                            {mine && (
                              <MessageStatusChecks
                                status={resolveMessageStatus(m)}
                                deliveredAt={m.delivered_at}
                                readAt={m.read_at}
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {errorMsg && (
                <div className="px-3 py-1.5 text-xs text-red-300 bg-red-950/60 border-t border-red-500/30">
                  {errorMsg}
                </div>
              )}

              <form
                onSubmit={handleSend}
                className="p-2.5 border-t border-indigo-500/20 bg-gray-900 flex items-center gap-2 shrink-0"
              >
                <input
                  ref={inputRef}
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Escribí tu mensaje..."
                  maxLength={2000}
                  className="flex-1 bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-sm text-white placeholder-gray-400 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  className="bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-40 text-white p-2.5 rounded-xl transition cursor-pointer shrink-0"
                  aria-label="Enviar mensaje"
                >
                  <FiSend size={16} />
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Burbuja flotante arrastrable */}
      <button
        ref={bubbleRef}
        type="button"
        onPointerDown={handleBubblePointerDown}
        onPointerMove={handleBubblePointerMove}
        onPointerUp={finishBubbleDrag}
        onPointerCancel={finishBubbleDrag}
        onDragStart={(e) => e.preventDefault()}
        onClick={handleBubbleClick}
        style={
          bubblePos
            ? { left: `${bubblePos.x}px`, top: `${bubblePos.y}px` }
            : undefined
        }
        title="Clic para abrir • Arrastrá para mover por la pantalla"
        className={`fixed z-50 group flex items-center gap-2 rounded-full px-4 py-3.5 text-white font-semibold shadow-2xl touch-none select-none ${
          bubblePos ? '' : 'bottom-4 right-4 sm:bottom-6 sm:right-6'
        } ${
          isDragging
            ? 'scale-105 cursor-grabbing ring-2 ring-white/40'
            : 'transition-transform hover:scale-105 cursor-grab'
        } ${
          isAgent
            ? 'bg-gradient-to-r from-emerald-600 to-indigo-600 hover:from-emerald-500 hover:to-indigo-500 shadow-emerald-500/30'
            : 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 shadow-indigo-500/35'
        }`}
        aria-label={isAgent ? 'Abrir chat de soporte con clientes' : 'Abrir soporte en vivo'}
      >
        {totalUnread > 0 && (
          <span className="absolute -top-1 -right-1 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-extrabold text-white ring-2 ring-gray-900 animate-bounce pointer-events-none">
            {totalUnread > 99 ? '99+' : totalUnread}
          </span>
        )}
        {isAgent && pushSupported && !pushSubscribed && totalUnread === 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 flex h-3.5 w-3.5 rounded-full bg-amber-400 ring-2 ring-gray-900 pointer-events-none"
            title="Activá las notificaciones push dentro del chat"
          />
        )}
        {isOpen ? <FiX size={22} /> : <FiMessageCircle size={22} />}
        <span className="hidden sm:inline text-sm">
          {isAgent ? 'Chat Clientes' : 'Soporte en vivo'}
        </span>
        <FiMove
          size={13}
          className="hidden sm:inline opacity-65 group-hover:opacity-100 transition-opacity"
          aria-hidden="true"
        />
      </button>
    </>
  );
}
