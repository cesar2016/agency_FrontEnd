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
  FiCheck,
  FiMessageSquare,
} from 'react-icons/fi';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import {
  isPushSupported,
  getCurrentPushSubscription,
  subscribeToSupportPush,
  unsubscribeFromSupportPush,
  playNotificationBeep,
} from '../utils/supportPush';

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

export default function SupportChatWidget() {
  const { user } = useAuth();
  const chatRole = user?.support_chat_role || null;
  const isAgent = chatRole === 'agent';
  const isClient = chatRole === 'client';
  const enabled = isAgent || isClient;

  const [isOpen, setIsOpen] = useState(false);
  const [totalUnread, setTotalUnread] = useState(0);
  const [conversations, setConversations] = useState([]);
  const [clients, setClients] = useState([]);
  const [agentTab, setAgentTab] = useState('chats'); // 'chats' | 'clients'
  const [searchTerm, setSearchTerm] = useState('');

  const [activeConversationId, setActiveConversationId] = useState(null);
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

  // Banner flotante temporal cuando llega un mensaje nuevo con el chat cerrado
  const [incomingBanner, setIncomingBanner] = useState(null);

  const lastMessageIdRef = useRef(0);
  const lastSummaryNotifIdRef = useRef(null);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const openConversationFromNotifRef = useRef(null);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    });
  }, []);

  // Marcar conversación como leída
  const markConversationRead = useCallback(async (convId) => {
    if (!convId) return;
    try {
      await api.post(`/support-chat/conversations/${convId}/read`);
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c))
      );
    } catch {
      /* silencioso */
    }
  }, []);

  // Cargar lista de conversaciones
  const fetchConversations = useCallback(async () => {
    if (!enabled) return [];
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
  }, [enabled]);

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

  // Cargar mensajes (inicial o incremental con after_id)
  const fetchMessages = useCallback(
    async (convId, { incremental = false } = {}) => {
      if (!convId) return;
      if (!incremental) setLoadingMessages(true);
      try {
        const afterId = incremental ? lastMessageIdRef.current : 0;
        const { data } = await api.get(`/support-chat/conversations/${convId}/messages`, {
          params: afterId > 0 ? { after_id: afterId } : undefined,
        });
        const incoming = Array.isArray(data?.messages) ? data.messages : [];

        if (!incremental) {
          setMessages(incoming);
          lastMessageIdRef.current = incoming.length > 0 ? incoming[incoming.length - 1].id : 0;
          scrollToBottom();
          markConversationRead(convId);
        } else if (incoming.length > 0) {
          setMessages((prev) => {
            const existingIds = new Set(prev.map((m) => m.id));
            const uniqueNew = incoming.filter((m) => !existingIds.has(m.id));
            if (uniqueNew.length === 0) return prev;
            const hasFromOpposite = uniqueNew.some((m) => m.sender_role !== chatRole);
            if (hasFromOpposite) {
              playNotificationBeep();
              markConversationRead(convId);
            }
            return [...prev, ...uniqueNew];
          });
          lastMessageIdRef.current = incoming[incoming.length - 1].id;
          scrollToBottom();
        }
      } catch {
        if (!incremental) setErrorMsg('No se pudieron cargar los mensajes.');
      } finally {
        if (!incremental) setLoadingMessages(false);
      }
    },
    [chatRole, markConversationRead, scrollToBottom]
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

  // Abrir desde notificación push o query param ?openSupportChat=
  const openFromNotification = useCallback(
    async (convId) => {
      setIsOpen(true);
      setIncomingBanner(null);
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

  // Polling ligero de resumen (cuando el chat está cerrado o para badges en segundo plano)
  useEffect(() => {
    if (!enabled) return;

    const pollSummary = async () => {
      if (document.hidden) return;
      try {
        const { data } = await api.get('/support-chat/summary');
        const unread = Number(data?.total_unread || 0);
        setTotalUnread(unread);

        if (isClient && data?.conversation_id && !activeConversationId) {
          setActiveConversationId(data.conversation_id);
        }

        const latest = isAgent ? data?.latest_client_message : data?.latest_agent_message;
        if (latest?.id) {
          if (lastSummaryNotifIdRef.current === null) {
            lastSummaryNotifIdRef.current = latest.id;
          } else if (latest.id > lastSummaryNotifIdRef.current) {
            lastSummaryNotifIdRef.current = latest.id;
            if (!isOpen) {
              playNotificationBeep();
              setIncomingBanner({
                title: isAgent ? `Nueva charla: ${latest.client_name || 'Cliente'}` : 'Respuesta de Soporte',
                body: latest.body || 'Tenés un mensaje nuevo',
                conversationId: latest.conversation_id || data?.conversation_id || null,
              });
            }
          }
        }
      } catch {
        /* silencioso */
      }
    };

    pollSummary();
    const timer = setInterval(pollSummary, isOpen ? 10000 : 8000);
    const onVis = () => {
      if (!document.hidden) pollSummary();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, isAgent, isClient, isOpen, activeConversationId]);

  // Al abrir el panel, cargar conversaciones y mensajes
  useEffect(() => {
    if (!enabled || !isOpen) return;

    let cancelled = false;
    (async () => {
      const list = await fetchConversations();
      if (cancelled) return;
      if (isAgent) {
        fetchClients();
      } else if (isClient) {
        const myConvId = list[0]?.id || activeConversationId;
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
  }, [enabled, isOpen]);

  // Polling vivo cada 3s de mensajes nuevos cuando el chat está abierto
  useEffect(() => {
    if (!enabled || !isOpen) return;

    const msgTimer = setInterval(() => {
      if (document.hidden) return;
      if (activeConversationId) {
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
  }, [enabled, isOpen, isAgent, activeConversationId, fetchMessages, fetchConversations]);

  // Enviar mensaje
  const handleSend = async (e) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;

    setSending(true);
    setErrorMsg('');
    try {
      let res;
      if (activeConversationId) {
        res = await api.post(`/support-chat/conversations/${activeConversationId}/messages`, { body });
      } else if (isClient) {
        res = await api.post('/support-chat/messages', { body });
      } else if (isAgent && pendingClient) {
        res = await api.post('/support-chat/messages', {
          client_user_id: pendingClient.id,
          body,
        });
      } else {
        setSending(false);
        return;
      }

      const newConv = res.data?.conversation;
      const newMsg = res.data?.message;

      if (newConv?.id && !activeConversationId) {
        setActiveConversationId(newConv.id);
        setPendingClient(null);
      }

      if (newMsg) {
        setMessages((prev) => (prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]));
        lastMessageIdRef.current = Math.max(lastMessageIdRef.current, newMsg.id);
        scrollToBottom();
      }

      setDraft('');
      fetchConversations();
      if (isAgent) fetchClients();
    } catch (err) {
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

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end gap-2">
      {/* Aviso flotante cuando llega un mensaje y la burbuja está cerrada */}
      {!isOpen && incomingBanner && (
        <div
          onClick={() => openFromNotification(incomingBanner.conversationId)}
          className="max-w-xs cursor-pointer bg-gray-900 border border-indigo-400/50 text-white rounded-2xl px-4 py-3 shadow-2xl flex items-start gap-3 hover:border-indigo-300 transition"
        >
          <div className="w-8 h-8 rounded-full bg-indigo-600/30 text-indigo-300 flex items-center justify-center shrink-0 mt-0.5">
            <FiMessageCircle size={16} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-indigo-300 truncate">{incomingBanner.title}</div>
            <div className="text-xs text-gray-200 line-clamp-2 mt-0.5">{incomingBanner.body}</div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIncomingBanner(null);
            }}
            className="text-gray-400 hover:text-white p-0.5"
            aria-label="Cerrar aviso"
          >
            <FiX size={14} />
          </button>
        </div>
      )}

      {/* Ventana del chat abierta */}
      {isOpen && (
        <div
          className={`bg-gray-900/95 backdrop-blur-md border border-indigo-500/30 rounded-2xl shadow-2xl flex flex-col overflow-hidden ${
            isAgent
              ? 'w-[calc(100vw-2rem)] sm:w-[700px] h-[560px] max-h-[82vh]'
              : 'w-[calc(100vw-2rem)] sm:w-[390px] h-[520px] max-h-[80vh]'
          }`}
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
                    ? 'Exclusivo Cesar SAdmin • Clientes Admin'
                    : 'Comunicación directa con administración'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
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
                              <span className="text-xs font-bold text-white truncate">
                                {conv.client?.name || 'Cliente Admin'}
                              </span>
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
                            <div className="text-[11px] text-gray-400 truncate">
                              {conv.last_message_preview || 'Sin mensajes'}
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
                        <div className="text-sm font-bold text-white truncate">
                          {activeClientInfo.name}
                        </div>
                        <div className="text-[11px] text-gray-400 truncate">
                          @{activeClientInfo.username}
                          {activeClientInfo.whatsapp ? ` • ${activeClientInfo.whatsapp}` : ''}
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
                                  {mine && m.read_at && <FiCheck size={11} title="Leído" />}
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
            /* Vista Cliente Admin */
            <div className="flex-1 flex flex-col min-h-0 bg-gray-900/60">
              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                {loadingMessages ? (
                  <div className="text-center text-xs text-gray-400 py-8">Cargando mensajes...</div>
                ) : messages.length === 0 ? (
                  <div className="bg-indigo-950/50 border border-indigo-500/20 rounded-xl p-4 text-center my-6">
                    <FiMessageCircle size={28} className="text-indigo-400 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-white">
                      ¡Hola {user?.name}!
                    </p>
                    <p className="text-xs text-gray-300 mt-1 leading-relaxed">
                      Escribinos tu consulta acá para hablar en vivo con soporte técnico de administración.
                    </p>
                  </div>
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
                            {mine && m.read_at && <FiCheck size={11} title="Leído" />}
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

      {/* Burbuja flotante */}
      <button
        type="button"
        onClick={() => {
          setIsOpen((prev) => !prev);
          setIncomingBanner(null);
        }}
        className={`relative group flex items-center gap-2 rounded-full px-4 py-3.5 text-white font-semibold shadow-2xl transition-all hover:scale-105 cursor-pointer ${
          isAgent
            ? 'bg-gradient-to-r from-emerald-600 to-indigo-600 hover:from-emerald-500 hover:to-indigo-500 shadow-emerald-500/30'
            : 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 shadow-indigo-500/35'
        }`}
        aria-label={isAgent ? 'Abrir chat de soporte con clientes' : 'Abrir soporte en vivo'}
      >
        {totalUnread > 0 && (
          <span className="absolute -top-1 -right-1 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-extrabold text-white ring-2 ring-gray-900 animate-bounce">
            {totalUnread > 99 ? '99+' : totalUnread}
          </span>
        )}
        {isAgent && pushSupported && !pushSubscribed && totalUnread === 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 flex h-3.5 w-3.5 rounded-full bg-amber-400 ring-2 ring-gray-900"
            title="Activá las notificaciones push dentro del chat"
          />
        )}
        {isOpen ? <FiX size={22} /> : <FiMessageCircle size={22} />}
        <span className="hidden sm:inline text-sm">
          {isAgent ? 'Chat Clientes' : 'Soporte en vivo'}
        </span>
      </button>
    </div>
  );
}
