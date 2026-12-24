import { useEffect, useState, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBet } from '../context/BetContext';
import { useAuth } from '../context/AuthContext';
import { FiArrowRight, FiRefreshCw, FiLock, FiChevronDown, FiChevronUp, FiMenu, FiAlertTriangle, FiCheck, FiSliders } from 'react-icons/fi';
import { createPortal } from 'react-dom';
import ScheduleVisibilityTab from '../components/ScheduleVisibilityTab';

function isClosed(closingTime, now, isSuperAdmin = false, drawTime = null) {
  if (isSuperAdmin && drawTime) {
    const [h, m] = drawTime.split(':').map(Number);
    const closeDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
    return now > new Date(closeDate.getTime() - 60000);
  }
  if (!closingTime) return true;
  const [h, m] = closingTime.split(':').map(Number);
  const close = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  return now > close;
}

function displayClosingTime(closingTime, isSuperAdmin = false, drawTime = null) {
  if (isSuperAdmin && drawTime) {
    const [h, m] = drawTime.split(':').map(Number);
    const date = new Date(2000, 0, 1, h, m);
    const bypassDate = new Date(date.getTime() - 60000);
    return `${String(bypassDate.getHours()).padStart(2, '0')}:${String(bypassDate.getMinutes()).padStart(2, '0')}`;
  }
  return closingTime;
}

function effectiveSchedule(schedules, drawId) {
  const matching = (schedules || []).filter((s) => s.draw_id === drawId);
  if (matching.length === 0) return null;
  return matching.reduce((latest, s) =>
    !latest || s.draw_time > latest.draw_time ? s : latest
  );
}

function todayLabel() {
  const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const meses = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  const d = new Date();
  return `${dias[d.getDay()]} ${d.getDate()}/${meses[d.getMonth()]}/${d.getFullYear()}`;
}

function getArgentinaDateStr(date = new Date()) {
  return date.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
}

const LOTTERY_ORDER = [
  'NAC', 'PBA', 'SF', 'CBA', 'CBAT', 'ER', 'ERT', 'MZA', 'CTES', 'CH', 'CAT', 'FSA', 'FSAQ',
  'JUJ', 'LR', 'MIS', 'NQN', 'RN', 'SAL', 'SALR', 'SL', 'SC', 'SGO', 'TUC',
  'CT', 'SJ', 'URU', 'PAR',
];

function lotteryRank(initials) {
  const i = LOTTERY_ORDER.indexOf(initials);
  return i === -1 ? 999 : i;
}

// Grupos de "Loterías Principales"
const PRINCIPAL_GROUPS = {
  5: ['NAC', 'PBA', 'CBA', 'SF', 'ER'],
  8: ['NAC', 'PBA', 'CBA', 'SF', 'ER', 'MZA', 'CTES', 'CH'],
  9: ['NAC', 'PBA', 'CBA', 'SF', 'ER', 'MZA', 'CTES', 'CH', 'URU'],
};

const PRINCIPAL_GROUP_LABEL = {
  5: '5 Principales',
  8: '8 Principales',
  9: '9 Principales',
};

const CANONICAL_DRAW_ORDER = [
  'La Previa',
  'Primera',
  'Matutina',
  'Matutina Plus',
  'La Siesta',
  'Vespertina',
  'De la Tarde',
  'Nocturna',
  'Noctura',
  'Nocturna Plus',
];

// Qué grupos de principales ofrece cada turno
const DRAW_PRINCIPAL_GROUPS = {
  'La Previa':   [5, 8],
  'Primera':     [5, 8],
  'Matutina':    [5, 9],
  'La Siesta':   [],
  'Vespertina':  [5, 8],
  'De la Tarde': [],
  'Nocturna':    [5, 9],
};

export default function SelectLotteryDraw() {
  const { lotteries, draws, selectedByDraw, selectedGroupsByDraw, toggleLotteryInDraw, toggleGroupInDraw, toggleAllInDraw, fetchLotteries, fetchDraws } = useBet();
  const { user, updateUser } = useAuth();
  const roles = Array.isArray(user?.roles) ? user.roles : [];
  const isSuperAdmin = roles.includes('super_admin');
  const isAdmin = roles.some((r) => ['admin', 'super_admin'].includes(r));
  const [activeTab, setActiveTab] = useState('play');
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [openDraws, setOpenDraws] = useState(() => new Set());
  const [lotteryOrder, setLotteryOrder] = useState(() => {
    try {
      const server = user?.schedule_preferences?.lottery_order;
      if (server && typeof server === 'object' && Object.keys(server).length > 0) return server;
      const key = user?.id ? `lotteryOrder_${user.id}` : 'lotteryOrder';
      return JSON.parse(localStorage.getItem(key) || '{}');
    } catch { return {}; }
  });
  const [drawOrder, setDrawOrder] = useState(() => {
    try {
      const server = user?.schedule_preferences?.draw_order;
      if (Array.isArray(server) && server.length > 0) return server;
      const key = user?.id ? `drawOrder_${user.id}` : 'drawOrder';
      return JSON.parse(localStorage.getItem(key) || '[]');
    } catch { return []; }
  });
  const [drawDragId, setDrawDragId] = useState(null);
  const [dragState, setDragState] = useState({ drawId: null, fromId: null });
  const [now, setNow] = useState(new Date());
  
  const [showNqnWarning, setShowNqnWarning] = useState(false);

  // Sincronizar órdenes drag-and-drop cuando cambia el usuario o sus preferencias
  useEffect(() => {
    if (user?.id) {
      const serverDraw = user?.schedule_preferences?.draw_order;
      let localDraw = null;
      try {
        const d = localStorage.getItem(`drawOrder_${user.id}`);
        localDraw = d ? JSON.parse(d) : null;
      } catch { localDraw = null; }

      if (Array.isArray(serverDraw) && serverDraw.length > 0) {
        setDrawOrder(serverDraw);
        try { localStorage.setItem(`drawOrder_${user.id}`, JSON.stringify(serverDraw)); } catch {}
      } else if (Array.isArray(localDraw)) {
        setDrawOrder(localDraw);
      } else {
        setDrawOrder([]);
      }

      const serverLot = user?.schedule_preferences?.lottery_order;
      let localLot = null;
      try {
        const l = localStorage.getItem(`lotteryOrder_${user.id}`);
        localLot = l ? JSON.parse(l) : null;
      } catch { localLot = null; }

      if (serverLot && typeof serverLot === 'object' && Object.keys(serverLot).length > 0) {
        setLotteryOrder(serverLot);
        try { localStorage.setItem(`lotteryOrder_${user.id}`, JSON.stringify(serverLot)); } catch {}
      } else if (localLot && typeof localLot === 'object') {
        setLotteryOrder(localLot);
      } else {
        setLotteryOrder({});
      }
    }
  }, [user?.id, user?.schedule_preferences?.draw_order, user?.schedule_preferences?.lottery_order]);

  // Actualizar cada minuto para re-evaluar turnos cerrados en tiempo real
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const persistOrder = useCallback((next) => {
    setLotteryOrder(next);
    const key = user?.id ? `lotteryOrder_${user.id}` : 'lotteryOrder';
    localStorage.setItem(key, JSON.stringify(next));
    if (user?.id) {
      api.post('/user/schedule-preferences', { lottery_order: next }).catch(() => {});
      updateUser?.({
        schedule_preferences: {
          ...user?.schedule_preferences,
          lottery_order: next,
        },
      });
    }
  }, [user?.id, user?.schedule_preferences, updateUser]);

  const reorderLottery = useCallback((drawId, fromId, toId, allIds) => {
    if (fromId === toId) return;
    const ids = (lotteryOrder[drawId] && lotteryOrder[drawId].length) ? [...lotteryOrder[drawId]] : [...allIds];
    const fi = ids.indexOf(fromId);
    const ti = ids.indexOf(toId);
    if (fi === -1 || ti === -1) return;
    ids.splice(fi, 1);
    ids.splice(ti, 0, fromId);
    persistOrder({ ...lotteryOrder, [drawId]: ids });
  }, [lotteryOrder, persistOrder]);

  // Orden kanban de las cards padres (turnos)
  const persistDrawOrder = useCallback((next) => {
    setDrawOrder(next);
    const key = user?.id ? `drawOrder_${user.id}` : 'drawOrder';
    localStorage.setItem(key, JSON.stringify(next));
    if (user?.id) {
      api.post('/user/schedule-preferences', { draw_order: next }).catch(() => {});
      updateUser?.({
        schedule_preferences: {
          ...user?.schedule_preferences,
          draw_order: next,
        },
      });
    }
  }, [user?.id, user?.schedule_preferences, updateUser]);

  const reorderDraw = useCallback((fromId, toId, allIds) => {
    if (fromId === toId) return;
    const base = drawOrder.length ? drawOrder.filter((id) => allIds.includes(id)) : [];
    const ids = [...base, ...allIds.filter((id) => !base.includes(id))];
    const fi = ids.indexOf(fromId);
    const ti = ids.indexOf(toId);
    if (fi === -1 || ti === -1) return;
    ids.splice(fi, 1);
    ids.splice(ti, 0, fromId);
    persistDrawOrder(ids);
  }, [drawOrder, persistDrawOrder]);

  useEffect(() => {
    Promise.all([fetchLotteries(), fetchDraws()]).finally(() => setLoading(false));
  }, [fetchLotteries, fetchDraws]);

  const toggleOpen = (drawId) => {
    setOpenDraws((prev) => {
      const next = new Set(prev);
      if (next.has(drawId)) next.delete(drawId);
      else next.add(drawId);
      return next;
    });
  };

  const hasSelection = Object.values(selectedByDraw).some((arr) => arr.length > 0);

  const hiddenScheduleSet = useMemo(() => {
    const list = Array.isArray(user?.schedule_preferences?.hidden_schedule_ids)
      ? user.schedule_preferences.hidden_schedule_ids
      : [];
    return new Set(list.map(Number));
  }, [user?.schedule_preferences]);

  // Agrupar loterías por sorteo (draw) usando los schedules y respetando preferencias individuales
  const drawsGrouped = useMemo(() => {
    return draws
      .slice()
      .sort((a, b) => {
        const ai = CANONICAL_DRAW_ORDER.indexOf(a.name);
        const bi = CANONICAL_DRAW_ORDER.indexOf(b.name);
        if (ai !== -1 && bi !== -1) return ai - bi;
        return (a.order ?? 0) - (b.order ?? 0);
      })
      .map((draw) => {
        const items = lotteries
          .map((l) => {
            const sched = effectiveSchedule(l.schedules, draw.id);
            if (!sched) return null;
            if (hiddenScheduleSet.has(Number(sched.id))) {
              return null;
            }
            return { lottery: l, closingTime: sched.closing_time, drawTime: sched.draw_time };
          })
          .filter(Boolean);
        const customOrder = lotteryOrder[draw.id];
        if (customOrder) {
          items.sort((a, b) => {
            const ai = customOrder.indexOf(a.lottery.id);
            const bi = customOrder.indexOf(b.lottery.id);
            const aIdx = ai === -1 ? 999 : ai;
            const bIdx = bi === -1 ? 999 : bi;
            return aIdx - bIdx;
          });
        } else {
          items.sort((a, b) => lotteryRank(a.lottery.initials) - lotteryRank(b.lottery.initials));
        }
        return { draw, items };
      })
      .filter(({ items }) => items.length > 0);
  }, [lotteries, draws, lotteryOrder, isAdmin, hiddenScheduleSet]);

  const toggleLottery = (lotteryId, drawId) => {
    const l = lotteries.find((x) => x.id === lotteryId);
    const isCurrentlySelected = (selectedByDraw[drawId] || []).includes(lotteryId);
    
    // Si se está activando Neuquén, mostramos alerta
    if (l && l.initials === 'NQN' && !isCurrentlySelected) {
      setShowNqnWarning(true);
    }
    
    toggleLotteryInDraw(drawId, lotteryId);
  };

  const toggleAllInDrawLocal = (drawId, openItems, drawLots) => {
    const openIds = openItems.map((it) => it.lottery.id);
    const allSelected = openItems.length > 0 && openItems.every((it) => drawLots.includes(it.lottery.id));
    
    // Si estamos encendiendo todas y Neuquén está en la lista de items abiertos, mostrar alerta
    if (!allSelected) {
      const hasNqn = openItems.some((it) => it.lottery.initials === 'NQN');
      if (hasNqn) {
        setShowNqnWarning(true);
      }
    }
    
    toggleAllInDraw(drawId, openIds, !allSelected);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <FiRefreshCw className="animate-spin text-indigo-400" size={32} />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-24 relative">
      <div className="text-center space-y-2">
        <h2 className="text-lg font-semibold text-white">Sorteos y Loterías</h2>
        <p className="text-xs text-gray-400">{todayLabel()}</p>
        <div className="inline-flex bg-gray-800/80 border border-indigo-500/20 rounded-xl p-1 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('play')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                activeTab === 'play'
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Jugar
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('config')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                activeTab === 'config'
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <FiSliders size={13} /> Turnos y Loterías
            </button>
          </div>
        {activeTab === 'play' && drawOrder.length > 0 && (
          <div>
            <button
              onClick={() => persistDrawOrder([])}
              className="mt-1 text-xs text-indigo-400 hover:text-indigo-300 underline transition"
            >
              Restablecer orden de turnos
            </button>
          </div>
        )}
      </div>

      {activeTab === 'config' ? (
        <ScheduleVisibilityTab
          onChanged={() => {
            fetchLotteries();
            fetchDraws();
          }}
        />
      ) : (
        <>
      {getArgentinaDateStr(now) === '2026-12-24' && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-3.5 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <FiAlertTriangle className="text-amber-400 shrink-0 mt-0.5" size={18} />
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-amber-300">
                Cronograma especial de Navidad — Jueves 24/12
              </h3>
              <p className="text-xs text-gray-300 leading-relaxed">
                Hoy Nochebuena no se trabaja con los cinco turnos habituales. Solo rigen estos 3 turnos con horario especial:
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-1.5 text-xs pl-7">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 bg-gray-900/50 border border-amber-500/15 rounded-lg px-2.5 py-1.5">
              <span className="font-mono font-bold text-amber-300">10:15 hs</span>
              <span className="font-semibold text-white">La Previa</span>
              <span className="text-gray-400">· NAC, PBA, SF, ER y CBA</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 bg-gray-900/50 border border-amber-500/15 rounded-lg px-2.5 py-1.5">
              <span className="font-mono font-bold text-amber-300">13:00 hs</span>
              <span className="font-semibold text-white">Primera (El Primero)</span>
              <span className="text-gray-400">· NAC, PBA, SF, ER y CBA</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 bg-gray-900/50 border border-amber-500/15 rounded-lg px-2.5 py-1.5">
              <span className="font-mono font-bold text-amber-300">15:00 hs</span>
              <span className="font-semibold text-white">Nocturna</span>
              <span className="text-gray-400">· NAC, PBA, SF, URU, ER y CBA</span>
            </div>
          </div>
          <p className="text-[11px] text-amber-200/75 pl-7">
            Solo aplica para hoy jueves 24/12. A partir de mañana vuelve el tablero habitual.
          </p>
        </div>
      )}

      {drawsGrouped
        .slice()
        .sort((a, b) => {
          if (drawOrder.length) {
            const ai = drawOrder.indexOf(a.draw.id);
            const bi = drawOrder.indexOf(b.draw.id);
            const aIdx = ai === -1 ? 999 : ai;
            const bIdx = bi === -1 ? 999 : bi;
            if (aIdx !== bIdx) return aIdx - bIdx;
          }
          const aHasOpen = a.items.some((it) => !isClosed(it.closingTime, now, isSuperAdmin, it.drawTime));
          const bHasOpen = b.items.some((it) => !isClosed(it.closingTime, now, isSuperAdmin, it.drawTime));
          return (aHasOpen === bHasOpen ? 0 : aHasOpen ? -1 : 1);
        })
        .map(({ draw, items }) => {
        const open = openDraws.has(draw.id);
        const drawLots = selectedByDraw[draw.id] || [];
        const openItems = items.filter((it) => !isClosed(it.closingTime, now, isSuperAdmin, it.drawTime));
        const closedItems = items.filter((it) => isClosed(it.closingTime, now, isSuperAdmin, it.drawTime));
        const hasOpen = openItems.length > 0;
        return (
          <div
            key={draw.id}
            className={`relative bg-gray-800/40 backdrop-blur-sm border border-indigo-500/10 rounded-2xl overflow-hidden ${hasOpen ? '' : 'opacity-60'} ${drawDragId === draw.id ? 'opacity-30 ring-2 ring-indigo-500' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              if (drawDragId !== null && drawDragId !== draw.id) {
                reorderDraw(drawDragId, draw.id, drawsGrouped.map((d) => d.draw.id));
              }
            }}
          >
            {!hasOpen && (
              <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1">
                <FiLock className="text-red-500" size={26} />
                <span className="text-xs font-semibold text-red-500">Cerrado</span>
              </div>
            )}
            <div
              className="flex items-center justify-between p-4 cursor-grab active:cursor-grabbing"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                setDrawDragId(draw.id);
              }}
              onDragEnd={() => setDrawDragId(null)}
            >
              <button
                onClick={() => toggleOpen(draw.id)}
                className="flex items-center gap-2 text-left"
              >
                {open ? <FiChevronUp className="text-gray-400" /> : <FiChevronDown className="text-gray-400" />}
                <span className="text-white font-semibold text-base">{draw.name}</span>
                <span className="text-xs text-gray-500 bg-gray-700/50 px-2 py-0.5 rounded-full">{items.length}</span>
              </button>
              <FiMenu className="text-gray-600" size={16} />
            </div>

            {open && (
              <div className="border-t border-gray-700/30">
                <div className="flex flex-wrap items-center gap-3 px-4 py-2 bg-gray-700/20">
                  <div className="flex flex-wrap items-center gap-3">
                    {(DRAW_PRINCIPAL_GROUPS[draw.name] || []).map((g) => {
                      const groupIds = openItems
                        .filter((it) => PRINCIPAL_GROUPS[g].includes(it.lottery.initials))
                        .map((it) => it.lottery.id);
                      const active = (selectedGroupsByDraw[draw.id] || []).includes(g);
                      return (
                        <label
                          key={g}
                          className={`flex items-center gap-1.5 text-xs ${hasOpen && groupIds.length > 0 ? 'cursor-pointer text-emerald-300' : 'cursor-not-allowed text-gray-600'}`}
                          title={`Lección rápida: ${PRINCIPAL_GROUP_LABEL[g]}`}
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            disabled={!hasOpen || groupIds.length === 0}
                            onChange={() => toggleGroupInDraw(draw.id, g, groupIds)}
                            className="w-3.5 h-3.5 rounded border-gray-600 bg-gray-700 text-emerald-600 focus:ring-emerald-500"
                          />
                          {PRINCIPAL_GROUP_LABEL[g]}
                        </label>
                      );
                    })}
                  </div>
                   <label className={`flex items-center gap-1.5 text-xs ${hasOpen ? 'cursor-pointer text-indigo-300' : 'cursor-not-allowed text-gray-600'}`}>
                     <input
                       type="checkbox"
                       checked={openItems.length > 0 && openItems.every((it) => drawLots.includes(it.lottery.id))}
                        disabled={!hasOpen || openItems.length === 0}
                        onChange={() => toggleAllInDrawLocal(draw.id, openItems, drawLots)}
                       className="w-3.5 h-3.5 rounded border-gray-600 bg-gray-700 text-indigo-600 focus:ring-indigo-500"
                     />
                     Todas
                   </label>
                </div>
                <div className="divide-y divide-gray-700/20 max-h-80 overflow-y-auto">
                  {openItems.map(({ lottery, closingTime, drawTime }, _index) => {
                    const selected = drawLots.includes(lottery.id);
                    const isDragging = dragState.fromId === lottery.id;
                    return (
                      <div
                        key={lottery.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'move';
                          setDragState({ drawId: draw.id, fromId: lottery.id });
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                        }}
                        onDragEnter={(e) => {
                          e.preventDefault();
                          if (dragState.fromId && dragState.fromId !== lottery.id) {
                            reorderLottery(draw.id, dragState.fromId, lottery.id, openItems.map((it) => it.lottery.id));
                          }
                        }}
                        onDragEnd={() => setDragState({ drawId: null, fromId: null })}
                        className={`flex flex-col sm:flex-row sm:items-center sm:justify-between px-4 py-2.5 text-sm transition hover:bg-gray-700/30 ${selected ? 'bg-indigo-600/10' : ''} ${isDragging ? 'opacity-30' : ''}`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-gray-600 cursor-grab active:cursor-grabbing touch-none">
                            <FiMenu size={14} />
                          </span>
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleLottery(lottery.id, draw.id)}
                            className="w-4 h-4 rounded border-gray-600 bg-gray-700 text-indigo-600 focus:ring-indigo-500"
                          />
                          <span className="font-mono font-bold text-indigo-300 w-10">{lottery.initials}</span>
                          <span className="text-gray-200">{lottery.name}</span>
                        </div>
                        <div className="flex items-center gap-3 text-xs pl-10 sm:pl-0">
                          <span className="text-gray-500">Sorteo {drawTime}</span>
                          <span className="text-yellow-400">Cierre {displayClosingTime(closingTime, isSuperAdmin, drawTime)}</span>
                        </div>
                      </div>
                    );
                  })}
                  {closedItems.length > 0 && (
                    <>
                      <div className="px-4 py-2 text-center">
                        <span className="text-xs text-gray-500 uppercase tracking-wider">Cerrados</span>
                      </div>
                      <div className="divide-y divide-gray-700/20">
                        {closedItems.map(({ lottery, drawTime }) => {
                          const selected = drawLots.includes(lottery.id);
                          return (
                            <div
                              key={lottery.id}
                              className="flex flex-col sm:flex-row sm:items-center sm:justify-between px-4 py-2.5 text-sm opacity-50 bg-gray-800/50"
                            >
                              <div className="flex items-center gap-3">
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  disabled
                                  className="w-4 h-4 rounded border-gray-600 bg-gray-700 text-indigo-600 cursor-not-allowed"
                                />
                                <span className="font-mono font-bold text-indigo-300 w-10">{lottery.initials}</span>
                                <span className="text-gray-200">{lottery.name}</span>
                              </div>
                              <div className="flex items-center gap-3 text-xs pl-10 sm:pl-0">
                                <span className="text-gray-500">Sorteo {drawTime}</span>
                                <span className="flex items-center gap-1 text-red-500/80"><FiLock size={12} /> Cerrado</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}


      <button
        onClick={() => navigate('/bet')}
        disabled={!hasSelection}
        className="fixed bottom-4 left-1/2 -translate-x-1/2 w-full max-w-2xl flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium py-3 rounded-xl transition shadow-lg shadow-indigo-500/20 z-50"
      >
        Continuar <FiArrowRight size={18} />
      </button>

      {/* Modal de advertencia: Lotería Neuquén */}
      {showNqnWarning && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-md bg-gray-900 border border-blue-500/40 rounded-2xl shadow-2xl overflow-hidden animate-[fadeInScale_0.2s_ease-out]">
            <div className="flex items-center gap-3 px-5 py-4 bg-blue-500/10 border-b border-blue-500/20">
              <div className="flex-shrink-0 w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center">
                <FiAlertTriangle size={22} className="text-blue-400" />
              </div>
              <div>
                <h3 className="text-blue-300 font-bold text-base tracking-wide">⚠ ATENCIÓN — Lotería NEUQUÉN</h3>
                <p className="text-blue-400/70 text-xs mt-0.5">Información importante sobre pagos</p>
              </div>
            </div>
            <div className="px-5 py-5 space-y-3">
              <p className="text-gray-100 text-sm leading-relaxed">
                Le recordamos que para la lotería de <span className="text-blue-300 font-bold">NEUQUÉN</span> solo se pagarán premios a las{' '}
                <span className="font-semibold text-white">3 y 2 cifras</span>.
              </p>
              <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg px-4 py-3">
                <p className="text-blue-300 text-xs font-semibold uppercase tracking-wider mb-2">Restricción de Pagos</p>
                <ul className="text-gray-300 text-xs space-y-1.5 list-disc list-inside">
                  <li>Las apuestas a <span className="font-bold text-white">4 cifras</span> no participan y no generarán premios para esta lotería.</li>
                </ul>
              </div>
            </div>
            <div className="px-5 py-4 border-t border-gray-700/50 flex justify-end">
              <button
                onClick={() => setShowNqnWarning(false)}
                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white font-bold px-6 py-2.5 rounded-lg text-sm transition shadow-lg shadow-blue-500/20"
              >
                <FiCheck size={16} /> Entendido
              </button>
            </div>
          </div>
        </div>, document.body
      )}
        </>
      )}
    </div>
  );
}
