import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useBet } from '../context/BetContext';
import { FiPlus, FiCheck, FiX, FiArrowLeft, FiTrash2, FiChevronDown, FiChevronUp, FiEye, FiArrowDown, FiAlertTriangle, FiShare2, FiImage, FiDownload, FiLock, FiRefreshCw } from 'react-icons/fi';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { generateTicketImageBlob } from '../utils/ticketImage';
import { isTucumanDirectUser } from '../utils/tucumanDirectUser';

function todayLabel() {
  const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const d = new Date();
  return `${dias[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

function Accordion({ title, count, open, onToggle, children }) {
  return (
    <div className="bg-gray-800/40 backdrop-blur-sm border border-indigo-500/10 rounded-2xl overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between p-4 text-white font-semibold hover:bg-gray-700/20 transition"
      >
        <span>{title} {count !== undefined && <span className="text-sm text-gray-400 font-normal">({count})</span>}</span>
        {open ? <FiChevronUp size={18} className="text-gray-400" /> : <FiChevronDown size={18} className="text-gray-400" />}
      </button>
      {open && <div className="p-4 pt-0">{children}</div>}
    </div>
  );
}

function fmt(n) {
  return Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function PlaceBetPage() {
  const { selectedByDraw, selectedDraws, lotteries, draws, cart, extractStatus, addToCart, removeFromCart, clearCart, submitBet, totalMultiplier, lotteryCountForDraw, consumeCopiedBet, copiedBet, toggleLotteryInDraw, clearSelection, fetchLotteries, fetchDraws } = useBet();
  const { user, fetchUser } = useAuth();
  const roles = Array.isArray(user?.roles) ? user.roles : [];
  const isSuperAdmin = roles.includes('super_admin');
  const isTucumanDirect = isTucumanDirectUser(user);
  const isTucOriginal = isTucumanDirect || user?.schedule_preferences?.tucuman_scheme === 'original';
  const navigate = useNavigate();
  const copiedBetRef = useRef(null);

  const [result, setResult] = useState(null);
  const [justReachedFreeLimit, setJustReachedFreeLimit] = useState(false);
  const [loadingDirect, setLoadingDirect] = useState(
    () => isTucumanDirect && (lotteries.length === 0 || draws.length === 0)
  );
  const [now, setNow] = useState(() => new Date());

  // Actualizar reloj cada 30s para reflejar cierres de horarios en vivo
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Usuario directo de Tucumán: cargar loterías, sorteos y estado de extractos al entrar a /bet
  useEffect(() => {
    if (!isTucumanDirect) return;
    let active = true;
    Promise.all([fetchLotteries(), fetchDraws()]).finally(() => {
      if (active) setLoadingDirect(false);
    });
    return () => { active = false; };
  }, [isTucumanDirect, fetchLotteries, fetchDraws]);

  useEffect(() => {
    if (!isTucumanDirect && !result && selectedDraws.length === 0) {
      navigate('/', { replace: true });
    }
  }, [isTucumanDirect, result, selectedDraws, navigate]);

  const hiddenScheduleSet = useMemo(() => {
    const list = Array.isArray(user?.schedule_preferences?.hidden_schedule_ids)
      ? user.schedule_preferences.hidden_schedule_ids
      : [];
    return new Set(list.map(Number));
  }, [user?.schedule_preferences]);

  const tucLottery = useMemo(
    () => lotteries.find((l) => l.initials === 'TUC') || null,
    [lotteries]
  );

  // Garantizar que el usuario directo de Tucumán solo opere con TUC (ej. si cambió de cuenta en la misma pestaña)
  useEffect(() => {
    if (!isTucumanDirect || !tucLottery) return;
    const hasForeignLottery = Object.values(selectedByDraw).some((ids) =>
      ids.some((id) => id !== tucLottery.id)
    );
    if (hasForeignLottery) {
      clearSelection();
    }
  }, [isTucumanDirect, tucLottery, selectedByDraw, clearSelection]);

  const tucumanSchedules = useMemo(() => {
    if (!tucLottery) return [];
    const byDraw = new Map();
    for (const s of tucLottery.schedules || []) {
      if (!s?.draw_id) continue;
      if (hiddenScheduleSet.has(Number(s.id))) continue;
      const prev = byDraw.get(s.draw_id);
      if (!prev || (s.draw_time || '') > (prev.draw_time || '')) {
        byDraw.set(s.draw_id, s);
      }
    }
    return Array.from(byDraw.values())
      .map((s) => {
        const drawObj = draws.find((d) => d.id === s.draw_id);
        return {
          scheduleId: s.id,
          drawId: s.draw_id,
          drawName: drawObj?.name || s.draw_name || '',
          drawTime: s.draw_time || '',
          closingTime: s.closing_time || '',
        };
      })
      .sort((a, b) => a.drawTime.localeCompare(b.drawTime));
  }, [tucLottery, draws, hiddenScheduleSet]);

  const orderedSelectedDraws = useMemo(() => {
    if (isTucumanDirect) {
      const byId = new Map(draws.map((d) => [d.id, d]));
      const ordered = [];
      const seen = new Set();
      for (const s of tucumanSchedules) {
        if (selectedDraws.includes(s.drawId)) {
          const d = byId.get(s.drawId) || { id: s.drawId, name: s.drawName };
          ordered.push({ ...d, drawTime: s.drawTime });
          seen.add(s.drawId);
        }
      }
      for (const drawId of selectedDraws) {
        if (!seen.has(drawId)) {
          const d = byId.get(drawId);
          if (d) ordered.push(d);
        }
      }
      return ordered;
    }
    return draws.filter((d) => selectedDraws.includes(d.id));
  }, [isTucumanDirect, draws, tucumanSchedules, selectedDraws]);


  // Auto-populate cart from copied bet
  useEffect(() => {
    if (copiedBet && copiedBet !== copiedBetRef.current) {
      copiedBetRef.current = copiedBet;
      const bet = consumeCopiedBet();
      if (bet?.items?.length) {
        bet.items.forEach(item => {
          const numLen = String(item.number).length;
          const max = numLen === 4 ? 1000 : 10000;
          addToCart({ ...item, amount: Math.min(item.amount, max), id: Date.now() + Math.random() });
        });
      }
      if (bet?.redoblonas?.length) {
        bet.redoblonas.forEach(item => {
          addToCart({ ...item, isRedoblona: true, amount: Math.min(item.amount, 10000), id: Date.now() + Math.random() });
        });
      }
    }
  }, [copiedBet, consumeCopiedBet, addToCart]);

  const [number, setNumber] = useState('');
  const [position, setPosition] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');

  const [redFirst, setRedFirst] = useState('');
  const [redSecond, setRedSecond] = useState('');
  const [redFirstRange, setRedFirstRange] = useState(1);
  const [redSecondRange, setRedSecondRange] = useState(5);
  const [redAmount, setRedAmount] = useState('');
  const [redModalOpen, setRedModalOpen] = useState(false);

  const numberInputRef = useRef(null);
  const redSecondInputRef = useRef(null);

  // Foco inicial del modal Redoblona: siempre en el input 2° Numero.
  useEffect(() => {
    if (redModalOpen) {
      const t = setTimeout(() => redSecondInputRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
  }, [redModalOpen]);

  const rangeLabel = { 1: 'A la cabeza', 5: 'A los 5', 10: 'A los 10', 15: 'A los 15', 20: 'A los 20' };

  // El 2° rango (Posicion) solo admite 5/10/15/20 y debe ser >= al 1° rango.
  useEffect(() => {
    if (redSecondRange < redFirstRange || ![5, 10, 15, 20].includes(redSecondRange)) {
      const valid = [5, 10, 15, 20].filter((r) => r >= redFirstRange);
      setRedSecondRange(valid[0]);
    }
  }, [redFirstRange, redSecondRange]);

  const [openSimple, setOpenSimple] = useState(true);
  const [openRedoblona, setOpenRedoblona] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [ticketBlob, setTicketBlob] = useState(null);
  const [showParaguayAlert, setShowParaguayAlert] = useState(false);
  const paraguayAlertShownRef = useRef(false);
  const [showNeuquenAlert, setShowNeuquenAlert] = useState(false);
  const neuquenAlertShownRef = useRef(false);

  const allSelectedLotteryIds = Array.from(new Set(Object.values(selectedByDraw).flat()));
  const drawNames = draws.filter((d) => selectedDraws.includes(d.id)).map((d) => d.name).join(' / ');
  const hasVespertina = draws.filter((d) => selectedDraws.includes(d.id)).some(d => d.name === 'Vespertina');
  const lotteryLabels = lotteries.filter((l) => allSelectedLotteryIds.includes(l.id)).map((l) => {
    if (hasVespertina && ['CAT', 'SGO', 'TUC', 'LRT'].includes(l.initials) && !(l.initials === 'TUC' && isTucOriginal)) {
      return `${l.initials} Tardecita`;
    }
    return l.initials;
  }).join(', ');
  const subtotal = cart.reduce((acc, i) => acc + Number(i.amount), 0);
  const total = subtotal * totalMultiplier;

  // Mostrar alerta de Paraguay una sola vez al montar la página si PAR está seleccionado
  const hasParaguay = lotteries
    .filter((l) => allSelectedLotteryIds.includes(l.id))
    .some((l) => l.initials === 'PAR');

  useEffect(() => {
    if (hasParaguay && !paraguayAlertShownRef.current) {
      paraguayAlertShownRef.current = true;
      setShowParaguayAlert(true);
    }
  }, [hasParaguay]);

  // Mostrar alerta de Neuquén una sola vez al montar la página si NQN está seleccionado
  const hasNeuquen = lotteries
    .filter((l) => allSelectedLotteryIds.includes(l.id))
    .some((l) => l.initials === 'NQN');

  useEffect(() => {
    if (hasNeuquen && !neuquenAlertShownRef.current) {
      neuquenAlertShownRef.current = true;
      setShowNeuquenAlert(true);
    }
  }, [hasNeuquen]);

  const scheduleFor = (drawId, lotteryId) => {
    const l = lotteries.find((x) => x.id === lotteryId);
    let matching = (l?.schedules || []).filter((s) => s.draw_id === drawId);
    if (matching.length === 0 && l?.initials === 'TUC') {
      const drawObj = draws.find((d) => d.id === drawId);
      const drawName = drawObj?.name;
      if (drawName === 'La Siesta') {
        matching = (l?.schedules || []).filter((s) => s.draw_name === 'La Siesta' || s.closing_time === '17:28' || s.draw_time === '17:30');
        if (matching.length === 0) {
          return { draw_id: drawId, draw_name: 'La Siesta', draw_time: '17:30', closing_time: '17:28' };
        }
      } else if (drawName === 'De la Tarde') {
        matching = (l?.schedules || []).filter((s) => s.draw_name === 'De la Tarde' || s.closing_time === '19:28' || s.draw_time === '19:30');
        if (matching.length === 0) {
          return { draw_id: drawId, draw_name: 'De la Tarde', draw_time: '19:30', closing_time: '19:28' };
        }
      } else if (drawName === 'Matutina') {
        matching = (l?.schedules || []).filter((s) => s.draw_name === 'Matutina');
      } else if (drawName === 'Vespertina') {
        matching = (l?.schedules || []).filter((s) => s.draw_name === 'Vespertina');
      }
    }
    if (matching.length === 0) return null;
    return matching.reduce((a, s) => (!a || s.draw_time > a.draw_time ? s : a));
  };

  const isClosedFor = (drawId, lotteryId, refNow = now) => {
    // 1. Verificar si el extracto ya fue cargado (al nivel que tenga algún número cargado)
    const drawStatus = extractStatus?.find(d => d.draw_id === drawId);
    if (drawStatus) {
      const lotStatus = drawStatus.lotteries.find(l => l.lottery_id === lotteryId);
      if (lotStatus && lotStatus.count > 0) {
        return true; // Ya tiene números cargados, se cierra la apuesta
      }
    }

    const sched = scheduleFor(drawId, lotteryId);
    if (!sched) return true;

    let timeStr = sched.closing_time;
    let offsetMs = 0;
    if (isSuperAdmin && sched.draw_time) {
      timeStr = sched.draw_time;
      offsetMs = 60000;
    }

    if (!timeStr) return true;
    const [h, m] = timeStr.split(':').map(Number);
    const close = new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate(), h, m);
    return refNow > new Date(close.getTime() - offsetMs);
  };

  const closedSelection = selectedDraws.find((drawId) =>
    (selectedByDraw[drawId] || []).some((lotId) => isClosedFor(drawId, lotId))
  );
  const hasClosedSelection = closedSelection !== undefined;

  const tucumanItems = isTucumanDirect && tucLottery
    ? tucumanSchedules.map((item) => {
        const selected = (selectedByDraw[item.drawId] || []).includes(tucLottery.id);
        const closed = isClosedFor(item.drawId, tucLottery.id, now);
        return { ...item, selected, closed };
      })
    : [];
  const openTucumanItems = tucumanItems.filter((item) => !item.closed);
  const allOpenTucumanSelected =
    openTucumanItems.length > 0 && openTucumanItems.every((item) => item.selected);
  const selectedTucumanCount = tucumanItems.filter((item) => item.selected).length;

  const handleToggleTucumanSchedule = (item) => {
    if (!tucLottery) return;
    // Permitir desmarcar un horario si cerró luego de seleccionarlo, pero nunca marcar uno cerrado.
    if (item.closed && !item.selected) return;
    toggleLotteryInDraw(item.drawId, tucLottery.id);
    setError('');
  };

  const handleToggleAllTucuman = () => {
    if (!tucLottery || openTucumanItems.length === 0) return;
    if (allOpenTucumanSelected) {
      openTucumanItems.forEach((item) => {
        if (item.selected) toggleLotteryInDraw(item.drawId, tucLottery.id);
      });
    } else {
      openTucumanItems.forEach((item) => {
        if (!item.selected) toggleLotteryInDraw(item.drawId, tucLottery.id);
      });
    }
    setError('');
  };


  // Paraguay completa su grilla con:
  //   CAT La Previa  → posiciones 1 y 15-20 ("La Primera")
  //   SGO turno anterior → posiciones 2-14
  // La condición correcta es verificar CAT en el draw "La Previa" (distinto al draw de PAR)
  // y SGO en cualquier draw donde realmente tenga horario y haya cerrado.
  // Se ubica DESPUÉS de isClosedFor para evitar TDZ.
  const parComplementClosed = (() => {
    if (!hasParaguay) return false;
    const catLot = lotteries.find((l) => l.initials === 'CAT');
    const sgoLot = lotteries.find((l) => l.initials === 'SGO');
    if (!catLot && !sgoLot) return false;

    const isSunday = new Date().getDay() === 0;

    return selectedDraws.some((drawId) => {
      const hasPar = (selectedByDraw[drawId] || []).some(
        (lotId) => lotteries.find((l) => l.id === lotId)?.initials === 'PAR'
      );
      if (!hasPar) return false;

      const currentDraw = draws.find((d) => d.id === drawId);
      if (!currentDraw) return false;

      const drawName = currentDraw.name.toLowerCase();

      if (isSunday) {
        if (/primera/.test(drawName)) {
          // Domingo - PAR Primera -> SGO Primera
          const primeraDraw = draws.find((d) => /primera/i.test(d.name));
          if (sgoLot && primeraDraw && isClosedFor(primeraDraw.id, sgoLot.id)) return true;
        } else if (/matutina/.test(drawName)) {
          // Domingo - PAR Matutina -> SGO Matutina
          const matutinaDraw = draws.find((d) => /matutina/i.test(d.name));
          if (sgoLot && matutinaDraw && isClosedFor(matutinaDraw.id, sgoLot.id)) return true;
        }
      } else {
        if (/previa/.test(drawName)) {
          // L-S - PAR Previa -> CAT Previa
          const previaDraw = draws.find((d) => /previa/i.test(d.name));
          if (catLot && previaDraw && isClosedFor(previaDraw.id, catLot.id)) return true;
        } else if (/matutina/.test(drawName)) {
          // L-S - PAR Matutina -> SGO Primera
          const primeraDraw = draws.find((d) => /primera/i.test(d.name));
          if (sgoLot && primeraDraw && isClosedFor(primeraDraw.id, sgoLot.id)) return true;
        } else if (/vespertina/.test(drawName)) {
          // L-S - PAR Vespertina -> SGO Matutina
          const matutinaDraw = draws.find((d) => /matutina/i.test(d.name));
          if (sgoLot && matutinaDraw && isClosedFor(matutinaDraw.id, sgoLot.id)) return true;
        } else if (/nocturna/.test(drawName)) {
          // L-S - PAR Nocturna -> SGO Vespertina
          const vespertinaDraw = draws.find((d) => /vespertina/i.test(d.name));
          if (sgoLot && vespertinaDraw && isClosedFor(vespertinaDraw.id, sgoLot.id)) return true;
        }
      }

      return false;
    });
  })();

  // Límite de posición para apuesta simple cuando Paraguay tiene complemento cerrado
  const parMaxPos = hasParaguay && parComplementClosed ? 14 : 20;

  const mapPositionToType = (pos) => {
    if (pos <= 1) return 'primera';
    if (pos <= 5) return 'a_los_5';
    if (pos <= 10) return 'a_los_10';
    if (pos <= 15) return 'a_los_15';
    return 'a_los_20';
  };

  const handleAddSimple = () => {
    if (!number || number.length < 1 || number.length > 4) {
      setError('El numero debe tener entre 1 y 4 digitos');
      return;
    }
    if (number.length === 4 && hasNeuquen && allSelectedLotteryIds.length === 1) {
      setError('NEUQUÉN: Solo se permiten apuestas (y pagos) a 3 y 2 cifras para esta lotería.');
      return;
    }
    const pos = parseInt(position);
    if (!pos || pos < 1 || pos > 20) {
      setError('La posicion debe ser un numero del 1 al 20');
      return;
    }
    // Restricción especial Paraguay: máximo posición 14 cuando complemento cerró
    if (hasParaguay && parComplementClosed && pos > 14) {
      setError('PARAGUAY: Las loterías complementarias ya cerraron. Solo se permiten jugadas hasta la posición 14.');
      return;
    }
    // Las apuestas a 1 cifra solo se permiten hasta el puesto 10.
    if (number.length === 1 && pos > 10) {
      setError('Las apuestas a 1 cifra solo se permiten hasta el puesto 10');
      return;
    }
    const val = parseFloat(amount.replace(/\./g, ''));
    if (!val || val <= 0) {
      setError('Ingrese un importe valido');
      return;
    }
    // Limits
    let maxSimple = 10000;
    if (number.length === 4) {
      maxSimple = user?.limit_4_cifras !== null && user?.limit_4_cifras !== undefined ? Number(user.limit_4_cifras) : 1000;
    } else if (number.length === 3) {
      maxSimple = user?.limit_3_cifras !== null && user?.limit_3_cifras !== undefined ? Number(user.limit_3_cifras) : 10000;
    } else if (number.length === 2) {
      maxSimple = user?.limit_2_cifras !== null && user?.limit_2_cifras !== undefined ? Number(user.limit_2_cifras) : 10000;
    }
    
    if (val > maxSimple && !isSuperAdmin) {
      setError(`Tu límite máximo para la jugada de ${number.length} cifra${number.length > 1 ? 's' : ''} es $${maxSimple.toLocaleString('es-AR')}`);
      return;
    }
    // 1 cifra: solo a cabeza (pos 1) o a los 10. Nunca a los 5.
    const type =
      number.length === 1
        ? pos === 1
          ? 'primera'
          : 'a_los_10'
        : mapPositionToType(pos);
    addToCart({ number, position: pos, type, amount: val });
    setError('');
    numberInputRef.current?.focus();
  };

  const handleAddSimpleReduced = () => {
    const lastSimple = [...cart].reverse().find((i) => !i.isRedoblona);
    const baseNumber = lastSimple ? lastSimple.number : number;
    const basePos = lastSimple ? String(lastSimple.position) : position;
    const baseAmount = lastSimple ? String(lastSimple.amount) : amount;

    if (!baseNumber) {
      setError('No hay ninguna jugada para replicar');
      return;
    }
    // Reducir sobre el numero tal cual se ingreso: 0003 -> 003 -> 03.
    // No strippear ceros a la izquierda: son parte de la jugada.
    const raw = baseNumber.trim();
    if (raw.length <= 2) {
      setError('La jugada ya tiene el minimo de 2 cifras');
      return;
    }
    const reduced = raw.slice(1);
    const pos = parseInt(basePos);
    const val = parseFloat(baseAmount.replace(/\./g, ''));
    if (!val || val <= 0) {
      setError('Importe invalido');
      return;
    }
    
    // Limits
    let maxLimit = 10000;
    if (reduced.length === 4) {
      maxLimit = user?.limit_4_cifras !== null && user?.limit_4_cifras !== undefined ? Number(user.limit_4_cifras) : 1000;
    } else if (reduced.length === 3) {
      maxLimit = user?.limit_3_cifras !== null && user?.limit_3_cifras !== undefined ? Number(user.limit_3_cifras) : 10000;
    } else if (reduced.length === 2) {
      maxLimit = user?.limit_2_cifras !== null && user?.limit_2_cifras !== undefined ? Number(user.limit_2_cifras) : 10000;
    }
    
    if (val > maxLimit && !isSuperAdmin) {
      setError(`Tu límite máximo para la jugada de ${reduced.length} cifra${reduced.length > 1 ? 's' : ''} es $${maxLimit.toLocaleString('es-AR')}`);
      return;
    }

    const type =
      reduced.length === 1
        ? pos === 1
          ? 'primera'
          : 'a_los_10'
        : mapPositionToType(pos);
    addToCart({ number: reduced, position: pos, type, amount: val });
    setNumber(reduced);
    setPosition(basePos);
    setAmount(baseAmount);
    setError('');
    numberInputRef.current?.focus();
  };

  const handleAddRedoblona = () => {
    if (redFirst.length !== 2 || redSecond.length !== 2) {
      setError('Ambos numeros deben tener exactamente 2 digitos');
      return;
    }
    const allowedFirstRanges = hasParaguay && parComplementClosed ? [1, 5, 10] : [1, 5, 10, 15, 20];
    const allowedSecondRanges = hasParaguay && parComplementClosed ? [5, 10] : [5, 10, 15, 20];
    if (!allowedFirstRanges.includes(redFirstRange)) {
      setError(hasParaguay && parComplementClosed
        ? 'PARAGUAY: El Rango 1° solo puede ser 1, 5 o 10 (complemento cerrado)'
        : 'El Rango 1° debe ser 1, 5, 10, 15 o 20');
      return;
    }
    if (!allowedSecondRanges.includes(redSecondRange) || redSecondRange < redFirstRange) {
      setError(hasParaguay && parComplementClosed
        ? 'PARAGUAY: La Posicion solo puede ser 5 o 10 (complemento cerrado)'
        : 'La Posicion debe ser 5, 10, 15 o 20 y mayor o igual al Rango 1°');
      return;
    }
    const val = parseFloat(redAmount.replace(/\./g, ''));
    if (!val || val <= 0) {
      setError('Ingrese un importe valido');
      return;
    }
    if (!isSuperAdmin && val > 10000) {
      setError('El importe maximo para Redoblona es $10.000');
      return;
    }
    addToCart({
      first_number: redFirst,
      second_number: redSecond,
      first_range: redFirstRange,
      second_range: redSecondRange,
      amount: val,
      isRedoblona: true,
    });
    setRedSecond('');
    setRedSecondRange(0);
    setError('');
  };

  const handleGenerate = async () => {
    if (submitting) return; // double-click edge case protection
    if (selectedDraws.length === 0) {
      setError('Seleccioná al menos un horario de Tucumán para generar la boleta.');
      setShowPreview(false);
      return;
    }
    const submitNow = new Date();
    const hasClosedNow = selectedDraws.some((drawId) =>
      (selectedByDraw[drawId] || []).some((lotId) => isClosedFor(drawId, lotId, submitNow))
    );
    if (hasClosedNow) {
      setError('No se pueden registrar apuestas: el horario de cierre de uno o más sorteos pasó o sus resultados ya fueron cargados.');
      setShowPreview(false);
      return;
    }
    for (const item of cart) {
      if (item.isRedoblona) {
        if (!isSuperAdmin && item.amount > 10000) {
          setError('El importe maximo para Redoblona es $10.000');
          return;
        }
      } else {
        const numLen = String(item.number).length;
        let max = 10000;
        if (numLen === 4) {
          max = user?.limit_4_cifras !== null && user?.limit_4_cifras !== undefined ? Number(user.limit_4_cifras) : 1000;
        } else if (numLen === 3) {
          max = user?.limit_3_cifras !== null && user?.limit_3_cifras !== undefined ? Number(user.limit_3_cifras) : 10000;
        } else if (numLen === 2) {
          max = user?.limit_2_cifras !== null && user?.limit_2_cifras !== undefined ? Number(user.limit_2_cifras) : 10000;
        }
        
        if (item.amount > max && !isSuperAdmin) {
          setError(`Tu límite máximo para jugadas de ${numLen} cifra${numLen > 1 ? 's' : ''} es $${max.toLocaleString('es-AR')}`);
          return;
        }
      }
    }
    setSubmitting(true);
    try {
      const data = await submitBet(
        isTucumanDirect ? orderedSelectedDraws.map((d) => d.id) : undefined
      );
      setResult(data);
      setShowPreview(false);
      if (user?.free_quota?.is_free) {
        try {
          const { data: freshMe } = await api.get('/me');
          if (freshMe?.free_quota?.limit_reached) {
            setJustReachedFreeLimit(true);
          } else {
            setJustReachedFreeLimit(false);
            await fetchUser();
          }
        } catch {
          if ((user.free_quota.used ?? 0) + 1 >= (user.free_quota.limit ?? 5)) {
            setJustReachedFreeLimit(true);
          }
        }
      }
    } catch (e) {
      const msg = e?.response?.data?.message;
      alert(msg || 'Error al generar la boleta');
    } finally {
      setSubmitting(false);
    }
  };

  const getTicketBlob = async (id) => {
    const { data } = await api.get(`/tickets/${id}/download`, { responseType: 'blob' });
    return data;
  };

  // Precargar el PDF apenas se crea la boleta para que al tocar "Compartir por WhatsApp"
  // no haya espera de red y el User Gesture Token (activación del usuario) en Android
  // (Chrome/Samsung Internet) siga activo de forma síncrona.
  useEffect(() => {
    let active = true;
    if (result && result[0]?.id) {
      getTicketBlob(result[0].id)
        .then((blob) => {
          if (active) setTicketBlob(blob);
        })
        .catch((err) => {
          console.warn('Error precargando boleta:', err);
        });
    } else {
      setTicketBlob(null);
    }
    return () => {
      active = false;
    };
  }, [result]);

  const downloadTicket = async (id, sequence) => {
    if (actionLoading) return;
    setActionLoading(true);
    try {
      const blob = ticketBlob || (await getTicketBlob(id));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `boleta-${sequence || id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      console.error('Error descargando PDF:', e);
      alert('Error descargando boleta PDF');
    } finally {
      setActionLoading(false);
    }
  };

  const downloadTicketImage = async (betsOrBet) => {
    if (actionLoading) return;
    setActionLoading(true);
    try {
      const firstBet = Array.isArray(betsOrBet) ? betsOrBet[0] : betsOrBet;
      const blob = await generateTicketImageBlob(betsOrBet, { user });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `boleta-${firstBet?.sequence || firstBet?.id || 'ticket'}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      console.error('Error descargando imagen JPG:', e);
      alert('Error generando imagen de la boleta');
    } finally {
      setActionLoading(false);
    }
  };

  const shareTicket = async (betsOrBet) => {
    if (actionLoading) return;
    setActionLoading(true);
    try {
      const firstBet = Array.isArray(betsOrBet) ? betsOrBet[0] : betsOrBet;
      const sequence = firstBet?.sequence || firstBet?.id || '';

      // Generar imagen JPG para compartir (las imágenes JPG tienen soporte universal nativo en Android/Samsung)
      let imageBlob = null;
      try {
        imageBlob = await generateTicketImageBlob(betsOrBet, { user });
      } catch (err) {
        console.warn('No se pudo generar imagen para share:', err);
      }

      const file = imageBlob
        ? new File([imageBlob], `boleta-${sequence}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
        : (ticketBlob ? new File([ticketBlob], `boleta-${sequence}.pdf`, { type: 'application/pdf', lastModified: Date.now() }) : null);

      // 1. Intentar Web Share API con archivo nativo
      if (file && typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: 'Boleta Agencia',
            text: `Boleta Secuencia: ${sequence}`,
          });
          return;
        } catch (shareErr) {
          if (shareErr.name === 'AbortError') {
            return;
          }
          console.warn('navigator.share con archivo falló, ejecutando fallback:', shareErr);
        }
      }

      // 2. Fallback sin error: Descargar automáticamente la imagen (o PDF) al dispositivo
      if (imageBlob) {
        const url = window.URL.createObjectURL(imageBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `boleta-${sequence}.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      } else if (ticketBlob) {
        const url = window.URL.createObjectURL(ticketBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `boleta-${sequence}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }

      // 3. Abrir WhatsApp para enviar el mensaje con la secuencia
      const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(
        `Boleta de Agencia Secuencia: ${sequence}. Se generó el comprobante.`
      )}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
    } catch (e) {
      if (e.name !== 'AbortError') {
        console.error('Error en shareTicket:', e);
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleAmountChange = (val, setter) => {
    const digits = val.replace(/\D/g, '');
    if (digits === '') { setter(''); return; }
    setter(digits);
  };

  const displayAmount = (v) => {
    if (!v) return '';
    const n = parseInt(v, 10);
    return n.toLocaleString('es-AR');
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      {isTucumanDirect ? (
        <div className="bg-gray-800/40 backdrop-blur-sm border border-indigo-500/20 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="bg-indigo-600 text-white text-xs font-bold px-2.5 py-1 rounded-lg tracking-wide shrink-0">
                TUC
              </span>
              <div className="min-w-0">
                <h2 className="text-white font-semibold text-sm leading-tight truncate">
                  Lotería Tucumán — Horarios
                </h2>
                <p className="text-[11px] text-gray-400 capitalize">{todayLabel()}</p>
              </div>
            </div>
            {!loadingDirect && openTucumanItems.length > 0 && (
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gray-900/60 border border-indigo-500/25 hover:border-indigo-400/50 text-xs font-medium text-indigo-200 cursor-pointer select-none transition">
                <input
                  type="checkbox"
                  checked={allOpenTucumanSelected}
                  onChange={handleToggleAllTucuman}
                  className="h-4 w-4 rounded border-gray-500 bg-gray-800 text-indigo-500 accent-indigo-500 focus:ring-indigo-500"
                />
                <span>Todos</span>
              </label>
            )}
          </div>

          {loadingDirect ? (
            <div className="flex items-center justify-center gap-2 py-5 text-sm text-gray-400">
              <FiRefreshCw className="animate-spin text-indigo-400" size={18} />
              <span>Cargando horarios de Tucumán...</span>
            </div>
          ) : !tucLottery || tucumanItems.length === 0 ? (
            <div className="text-center py-3 space-y-1.5">
              {now.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }) === '2026-12-24' && (
                <p className="text-xs font-semibold text-amber-300">
                  Cronograma especial de Navidad (Jueves 24/12)
                </p>
              )}
              <p className="text-xs text-gray-400">
                Tucumán no tiene sorteos activos hoy.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {tucumanItems.map((item) => {
                  const disabled = item.closed && !item.selected;
                  return (
                    <label
                      key={item.drawId}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border transition select-none ${
                        item.closed && item.selected
                          ? 'bg-red-500/15 border-red-500/50 text-red-200 cursor-pointer'
                          : item.closed
                          ? 'bg-gray-900/30 border-gray-800 text-gray-500 opacity-60 cursor-not-allowed'
                          : item.selected
                          ? 'bg-indigo-600/25 border-indigo-400/70 text-white cursor-pointer shadow-sm shadow-indigo-500/10'
                          : 'bg-gray-900/50 border-gray-700/70 hover:border-indigo-500/40 text-gray-200 cursor-pointer'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={item.selected}
                          disabled={disabled}
                          onChange={() => handleToggleTucumanSchedule(item)}
                          className="h-4 w-4 rounded border-gray-500 bg-gray-800 text-indigo-500 accent-indigo-500 focus:ring-indigo-500 shrink-0"
                        />
                        <span className="truncate text-sm">
                          {item.drawTime && (
                            <span className={`font-mono font-bold mr-1.5 ${item.closed && !item.selected ? 'text-gray-500' : 'text-indigo-300'}`}>
                              {item.drawTime}
                            </span>
                          )}
                          <span className="font-semibold">{item.drawName}</span>
                        </span>
                      </span>
                      {item.closed ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-400 shrink-0">
                          <FiLock size={11} /> Cerrado
                        </span>
                      ) : item.closingTime ? (
                        <span className="text-[11px] text-gray-400 font-mono shrink-0">
                          Cierre {item.closingTime}
                        </span>
                      ) : null}
                    </label>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
                {hasClosedSelection ? (
                  <p className="text-amber-400">
                    Uno o más horarios seleccionados ya cerraron. Desmarcalos para continuar.
                  </p>
                ) : selectedTucumanCount === 0 ? (
                  <p className="text-gray-400">
                    Seleccioná uno o más horarios para jugar en TUC.
                  </p>
                ) : (
                  <p className="text-indigo-300 font-medium">
                    Jugando en TUC · {selectedTucumanCount} {selectedTucumanCount === 1 ? 'horario' : 'horarios'}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <button onClick={() => navigate('/')} className="flex items-center gap-1 text-gray-400 hover:text-white transition text-sm shrink-0">
            <FiArrowLeft size={16} /> Volver
          </button>
          <div className="text-right min-w-0">
            <p className="text-white font-medium text-sm truncate">{drawNames}</p>
            <p className="text-indigo-300 text-xs flex items-center justify-end gap-1.5 flex-wrap">
              {allSelectedLotteryIds.length > 0 && (
                <span className="bg-white text-gray-900 text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0">
                  {allSelectedLotteryIds.length} Lot
                </span>
              )}
              <span className="truncate">{lotteryLabels}</span>
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm px-4 py-2 rounded-lg">
          {error}
        </div>
      )}

      <Accordion title="Apuesta Simple" open={openSimple} onToggle={() => setOpenSimple(!openSimple)}>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="text-xs text-gray-400 block mb-1 text-center">Numero</label>
            <input
              ref={numberInputRef}
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={number}
              onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))}
              className="no-spinner w-full bg-gray-700/50 border border-gray-600 rounded-lg text-center font-bold text-xl text-white focus:outline-none focus:border-indigo-500"
              style={{ padding: '1.5rem 0.5rem' }}
              placeholder="47 o 7"
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1 text-center">
              Posicion{hasParaguay && parComplementClosed && (
                <span className="text-amber-400 ml-1">(máx. {parMaxPos})</span>
              )}
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={2}
              value={position}
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, '');
                if (val !== '') {
                  const num = parseInt(val, 10);
                  if (num < 1 || num > 20) {
                    return;
                  }
                  if (hasParaguay && parComplementClosed && num > parMaxPos) {
                    setError(
                      `⚠ PARAGUAY: La lotería complementaria correspondiente a este turno ya cerró. Solo se admiten jugadas hasta la posición ${parMaxPos}.`
                    );
                    return; // no actualizar el campo
                  }
                }
                setError('');
                setPosition(val);
              }}
              className={`no-spinner w-full bg-gray-700/50 border rounded-lg text-center font-bold text-xl text-white focus:outline-none transition ${hasParaguay && parComplementClosed ? 'border-amber-500/50 focus:border-amber-400' : 'border-gray-600 focus:border-indigo-500'}`}
              style={{ padding: '1.5rem 0.5rem' }}
              placeholder={hasParaguay && parComplementClosed ? `1-${parMaxPos}` : '1-20'}
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1 text-center">Importe $</label>
            <input
              type="text"
              inputMode="numeric"
              value={displayAmount(amount)}
              onChange={(e) => handleAmountChange(e.target.value, setAmount)}
              className="no-spinner w-full bg-gray-700/50 border border-gray-600 rounded-lg text-center font-bold text-xl text-white focus:outline-none focus:border-indigo-500"
              style={{ padding: '1.5rem 0.5rem' }}
              placeholder="$"
            />
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button
            onClick={handleAddSimple}
            className="flex items-center gap-1 text-sm bg-indigo-600/40 hover:bg-indigo-600/60 text-indigo-200 px-4 py-2 rounded-lg transition"
          >
            <FiPlus size={14} /> Agregar
          </button>
          <button
            onClick={handleAddSimpleReduced}
            title="Replicar jugada con una cifra menos"
            className="flex items-center justify-center bg-white hover:bg-gray-100 text-black border border-gray-300 px-3 py-2 rounded-lg transition"
          >
            <FiArrowDown size={16} className="font-bold" />
          </button>
        </div>
      </Accordion>

      <Accordion title="La Redoblona" open={openRedoblona} onToggle={() => setOpenRedoblona(!openRedoblona)}>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="text-xs text-gray-400 block mb-1 text-center">1° Numero</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={2}
              value={redFirst}
              onChange={(e) => setRedFirst(e.target.value.replace(/\D/g, ''))}
              className="no-spinner w-full bg-gray-700/50 border border-gray-600 rounded-lg text-center font-bold text-xl text-white focus:outline-none focus:border-indigo-500"
              style={{ padding: '1.5rem 0.5rem' }}
              placeholder="01"
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1 text-center">Rango 1°</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={2}
              value={redFirstRange || ''}
              onChange={(e) => {
                const raw = e.target.value.replace(/\D/g, '');
                const v = Number(raw);
                if (raw === '' || [1, 2, 5, 10, 15, 20].includes(v)) {
                  setRedFirstRange(v);
                }
              }}
              className="no-spinner w-full bg-gray-700/50 border border-gray-600 rounded-lg text-center font-bold text-xl text-white focus:outline-none focus:border-indigo-500"
              style={{ padding: '1.5rem 0.5rem' }}
              placeholder="1/5/10/15/20"
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1 text-center">Importe $</label>
            <input
              type="text"
              inputMode="numeric"
              value={displayAmount(redAmount)}
              onChange={(e) => handleAmountChange(e.target.value, setRedAmount)}
              className="no-spinner w-full bg-gray-700/50 border border-gray-600 rounded-lg text-center font-bold text-xl text-white focus:outline-none focus:border-indigo-500"
              style={{ padding: '1.5rem 0.5rem' }}
              placeholder="$"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setRedModalOpen(true)}
          className="mt-3 w-full flex items-center justify-center rounded-lg bg-white text-gray-900 font-bold text-lg hover:bg-gray-200 transition"
          style={{ padding: '1.25rem 0' }}
        >
          R
        </button>
      </Accordion>

      {/* Modal de advertencia: Lotería Paraguay */}
      {showParaguayAlert && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-md bg-gray-900 border border-amber-500/40 rounded-2xl shadow-2xl overflow-hidden animate-[fadeInScale_0.2s_ease-out]">
            {/* Header */}
            <div className="flex items-center gap-3 px-5 py-4 bg-amber-500/10 border-b border-amber-500/20">
              <div className="flex-shrink-0 w-10 h-10 rounded-full bg-amber-500/20 flex items-center justify-center">
                <FiAlertTriangle size={22} className="text-amber-400" />
              </div>
              <div>
                <h3 className="text-amber-300 font-bold text-base tracking-wide">⚠ ATENCIÓN — Lotería PARAGUAY</h3>
                <p className="text-amber-400/70 text-xs mt-0.5">Información importante sobre la jugada</p>
              </div>
            </div>
            {/* Body */}
            <div className="px-5 py-5 space-y-3">
              <p className="text-gray-100 text-sm leading-relaxed">
                Recuerde que la lotería de <span className="text-amber-300 font-bold">PARAGUAY</span> completa
                sus jugadas para las <span className="font-semibold text-white">4 cifras</span> y del{' '}
                <span className="font-semibold text-white">15 al 20</span> con su{' '}
                <span className="text-amber-300 font-semibold">lotería complementaria</span> correspondiente.
              </p>
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg px-4 py-3">
                <p className="text-amber-300 text-xs font-semibold uppercase tracking-wider mb-2">Reglas de complemento</p>
                <ul className="text-gray-300 text-xs space-y-1.5 list-disc list-inside">
                  <li><span className="font-bold text-white">L a S:</span> Previa con CAT Previa.</li>
                  <li><span className="font-bold text-white">L a S:</span> Mat., Vesp., y Noct. con SGO del turno anterior.</li>
                  <li><span className="font-bold text-white">Domingos:</span> Primera y Matutina completan con SGO del mismo turno.</li>
                </ul>
              </div>
            </div>
            {/* Footer */}
            <div className="px-5 py-4 border-t border-gray-700/50 flex justify-end">
              <button
                onClick={() => setShowParaguayAlert(false)}
                className="flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-gray-900 font-bold px-6 py-2.5 rounded-lg text-sm transition shadow-lg shadow-amber-500/20"
              >
                <FiCheck size={16} /> Entendido
              </button>
            </div>
          </div>
        </div>, document.body
      )}

      {/* Modal de advertencia: Lotería Neuquén */}
      {showNeuquenAlert && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-md bg-gray-900 border border-blue-500/40 rounded-2xl shadow-2xl overflow-hidden animate-[fadeInScale_0.2s_ease-out]">
            {/* Header */}
            <div className="flex items-center gap-3 px-5 py-4 bg-blue-500/10 border-b border-blue-500/20">
              <div className="flex-shrink-0 w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center">
                <FiAlertTriangle size={22} className="text-blue-400" />
              </div>
              <div>
                <h3 className="text-blue-300 font-bold text-base tracking-wide">⚠ ATENCIÓN — Lotería NEUQUÉN</h3>
                <p className="text-blue-400/70 text-xs mt-0.5">Información importante sobre pagos</p>
              </div>
            </div>
            {/* Body */}
            <div className="px-5 py-5 space-y-3">
              <p className="text-gray-100 text-sm leading-relaxed">
                Recuerde que para la lotería de <span className="text-blue-300 font-bold">NEUQUÉN</span> solo se pagarán premios a las{' '}
                <span className="font-semibold text-white">3 y 2 cifras</span>.
              </p>
              <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg px-4 py-3">
                <p className="text-blue-300 text-xs font-semibold uppercase tracking-wider mb-2">Restricción de Pagos</p>
                <ul className="text-gray-300 text-xs space-y-1.5 list-disc list-inside">
                  <li>Las apuestas a <span className="font-bold text-white">4 cifras</span> no participan y no generarán pagos para esta lotería.</li>
                </ul>
              </div>
            </div>
            {/* Footer */}
            <div className="px-5 py-4 border-t border-gray-700/50 flex justify-end">
              <button
                onClick={() => setShowNeuquenAlert(false)}
                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white font-bold px-6 py-2.5 rounded-lg text-sm transition shadow-lg shadow-blue-500/20"
              >
                <FiCheck size={16} /> Entendido
              </button>
            </div>
          </div>
        </div>, document.body
      )}

      {redModalOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-gray-900 border border-indigo-500/20 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-700/50">
              <h3 className="text-base font-semibold text-white">Completar Redoblona</h3>
              <p className="text-xs text-gray-400">Ingresá el 2° numero y su posicion (5, 10, 15 o 20).</p>
            </div>
            <div className="p-5 grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-400 block mb-1 text-center">2° Numero</label>
                <input
                  ref={redSecondInputRef}
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  value={redSecond}
                  onChange={(e) => setRedSecond(e.target.value.replace(/\D/g, ''))}
                  className="no-spinner w-full bg-gray-700/50 border border-gray-600 rounded-lg text-center font-bold text-xl text-white focus:outline-none focus:border-indigo-500"
                  style={{ padding: '1.5rem 0.5rem' }}
                  placeholder="01"
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1 text-center">Posicion (2° rango)</label>
                {hasParaguay && parComplementClosed && (
                  <p className="text-amber-400 text-xs mb-1 text-center">⚠ PAR: solo hasta posición 10</p>
                )}
                <div className="flex gap-2">
                  {(hasParaguay && parComplementClosed ? [5, 10] : [5, 10, 15, 20]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRedSecondRange(r)}
                      className={`flex-1 text-center font-bold text-xl rounded-lg border transition ${
                        redSecondRange === r
                          ? 'bg-indigo-600 border-indigo-500 text-white'
                          : 'bg-gray-700/50 border-gray-600 text-gray-300 hover:bg-gray-700'
                      }`}
                      style={{ padding: '1.25rem 0' }}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-gray-700/50">
              <button
                onClick={() => setRedModalOpen(false)}
                className="text-sm text-gray-300 hover:text-white bg-gray-700/60 hover:bg-gray-700 px-4 py-2 rounded-lg transition"
              >
                Cancelar
              </button>
              <button
                onClick={() => { setRedModalOpen(false); handleAddRedoblona(); }}
                className="flex items-center gap-1 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-500 px-4 py-2 rounded-lg transition"
              >
                <FiPlus size={14} /> Agregar Redoblona
              </button>
            </div>
          </div>
        </div>, document.body
      )}

      {cart.length > 0 && (
        <div className="bg-gray-800/40 backdrop-blur-sm border border-indigo-500/10 rounded-2xl overflow-x-auto">
          <div className="p-3 border-b border-gray-700/50 flex items-center justify-between">
            <h3 className="text-white font-semibold text-sm">Jugadas ({cart.length})</h3>
            <span className="text-gray-300 font-bold">Sub total $ {fmt(subtotal)}</span>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-gray-700/30">
              <tr>
                <th className="text-left p-2 text-gray-400 font-medium">Numero</th>
                <th className="text-center p-2 text-gray-400 font-medium">Pos</th>
                <th className="text-right p-2 text-gray-400 font-medium">Importe</th>
                <th className="p-2 w-8"></th>
              </tr>
            </thead>
            <tbody>
              {cart.map((item) => (
                <tr key={item.id} className="border-t border-gray-700/30">
                  <td className="p-2 text-white font-mono">
                    {item.isRedoblona ? `${String(item.first_number).padStart(2, '0')}-${String(item.second_number).padStart(2, '0')}` : item.number}
                  </td>
                  <td className="p-2 text-gray-300 text-center text-xs">
                    {item.isRedoblona ? `${String(item.first_range).padStart(2, '0')} y ${String(item.second_range).padStart(2, '0')}` : `#${item.position}`}
                  </td>
                  <td className="p-2 text-right text-white">$ {fmt(item.amount)}</td>
                  <td className="p-2 text-right">
                    <button onClick={() => removeFromCart(item.id)} className="text-red-400 hover:text-red-300">
                      <FiTrash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="p-3 border-t border-gray-700/50 space-y-1 text-sm">
            <div className="flex justify-between text-gray-300">
              <span>Sub total ({cart.length} jugadas)</span>
              <span>$ {fmt(subtotal)}</span>
            </div>
            {orderedSelectedDraws.map((draw) => {
              const n = lotteryCountForDraw(draw.id);
              if (n === 0) return null;
              return (
                <div key={draw.id} className="flex justify-between text-gray-300">
                  <span>{isTucumanDirect && draw.drawTime ? `${draw.drawTime} ${draw.name}` : draw.name} × {n} Lot</span>
                  <span>$ {fmt(subtotal * n)}</span>
                </div>
              );
            })}
            <div className="flex justify-between text-white font-bold text-base pt-1 border-t border-dashed border-gray-600/50">
              <span>TOTAL</span>
              <span className="text-indigo-300">$ {fmt(total)}</span>
            </div>
            {isTucumanDirect && selectedDraws.length === 0 && (
              <p className="text-amber-400 text-xs pt-1">
                Seleccioná al menos un horario de Tucumán arriba para generar la boleta.
              </p>
            )}
            {isTucumanDirect && selectedDraws.length > 0 && hasClosedSelection && (
              <p className="text-amber-400 text-xs pt-1">
                Uno o más horarios seleccionados ya cerraron. Desmarcalos arriba para continuar.
              </p>
            )}
            <button
              onClick={() => {
                if (selectedDraws.length === 0) {
                  setError('Seleccioná al menos un horario de Tucumán para generar la boleta.');
                  return;
                }
                setShowPreview(true);
              }}
              disabled={isTucumanDirect && (selectedDraws.length === 0 || hasClosedSelection)}
              className="mt-2 w-full flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-2.5 rounded-lg text-sm transition shadow-lg shadow-indigo-500/20"
            >
              <FiEye size={16} /> Vista previa de Boleta
            </button>
          </div>
        </div>
      )}

      {showPreview && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-gray-900 border border-indigo-500/20 rounded-2xl w-full max-w-sm shadow-2xl overflow-y-auto max-h-[95vh] pointer-events-auto">
            <div className="p-4 bg-gray-800/80 text-center border-b border-dashed border-gray-600/50">
              <p className="text-xs text-gray-400 font-mono">{new Date().toLocaleString('es-AR')}</p>
              <p className="text-white font-bold font-mono text-xs mt-1">BOLETA</p>
            </div>
            <div className="p-4 font-mono text-xs space-y-3 text-gray-200">
              {orderedSelectedDraws.map((draw) => {
                const lotIds = selectedByDraw[draw.id] || [];
                if (lotIds.length === 0) return null;
                const lotInitials = lotIds
                  .map((id) => {
                    const l = lotteries.find((l) => l.id === id);
                    if (l) {
                      if (
                        draw.name === 'Vespertina' &&
                        ['CAT', 'SGO', 'TUC', 'LRT'].includes(l.initials) &&
                        !(l.initials === 'TUC' && isTucOriginal)
                      ) {
                        return `${l.initials} Tardecita`;
                      }
                      return l.initials;
                    }
                  })
                  .filter(Boolean);
                const n = lotIds.length;
                const simpleItems = cart.filter(i => !i.isRedoblona);
                const redItems = cart.filter(i => i.isRedoblona);
                const simpleBase = simpleItems.reduce((acc, i) => acc + Number(i.amount || 0), 0);
                const redBase = redItems.reduce((acc, r) => acc + Number(r.amount || 0), 0);
                return (
                  <div key={draw.id}>
                    <p className="text-center text-white font-bold text-sm mb-1">
                      {isTucumanDirect && draw.drawTime ? `${draw.drawTime} ${draw.name}` : draw.name}
                    </p>
                    <p className="text-center text-indigo-300 font-bold mb-2 flex items-center justify-center gap-1.5 flex-wrap">
                      <span className="bg-white text-gray-900 text-[10px] font-bold px-2 py-0.5 rounded-full">
                        {n} Lot
                      </span>
                      {lotInitials.join(' · ')}
                    </p>
                    {simpleItems.length > 0 && (
                      <>
                        <table className="w-full">
                          <thead>
                            <tr className="border-b border-dashed border-gray-600/50 text-gray-400">
                              <th className="text-left py-1">NUMERO</th>
                              <th className="text-center py-1">POS</th>
                              <th className="text-right py-1">IMPORTE</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr><td colSpan="3" className="text-center text-indigo-300 font-bold py-1">Jugada Simple</td></tr>
                            {simpleItems.map((item) => (
                              <tr key={item.id}>
                                <td className="py-1 text-white font-bold">{item.number}</td>
                                <td className="py-1 text-center text-gray-400">#{item.position}</td>
                                <td className="py-1 text-right text-white">${fmt(item.amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div className="flex justify-between text-gray-300 pt-1 border-t border-dashed border-gray-600/50">
                          <span>Jugada Simple x {n} Lot</span>
                          <span>${fmt(simpleBase * n)}</span>
                        </div>
                      </>
                    )}
                    {redItems.length > 0 && (
                      <>
                        <table className="w-full mt-2">
                          <thead>
                            <tr className="border-b border-dashed border-gray-600/50 text-gray-400">
                              <th className="text-left py-1">NUMERO</th>
                              <th className="text-center py-1">RANGOS</th>
                              <th className="text-right py-1">IMPORTE</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr><td colSpan="3" className="text-center text-indigo-300 font-bold py-1">REDOBLONA</td></tr>
                            {redItems.map((item) => (
                              <tr key={item.id}>
                                <td className="py-1 text-white font-bold">{String(item.first_number).padStart(2, '0')}-{String(item.second_number).padStart(2, '0')}</td>
                                <td className="py-1 text-center text-gray-400">{String(item.first_range).padStart(2, '0')} y {String(item.second_range).padStart(2, '0')}</td>
                                <td className="py-1 text-right text-white">${fmt(item.amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div className="flex justify-between text-gray-300 pt-1 border-t border-dashed border-gray-600/50">
                          <span>Redoblona x {n} Lot</span>
                          <span>${fmt(redBase * n)}</span>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
              <div className="border-t border-dashed border-indigo-500/40 pt-2">
                <div className="flex justify-between text-white font-bold text-base pt-1">
                  <span>TOTAL</span>
                  <span className="text-indigo-300">${fmt(total)}</span>
                </div>
              </div>
            </div>
            <div className="p-4 pt-0 flex gap-3">
              {submitting ? (
                <div className="w-full flex items-center justify-center py-2.5 bg-gray-800/80 rounded-lg text-green-400 font-bold border border-green-500/20 shadow-[0_0_15px_rgba(34,197,94,0.2)]">
                  <svg className="animate-spin -ml-1 mr-2 h-5 w-5 text-green-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Generando PDF...
                </div>
              ) : (
                <>
                  <button
                    onClick={() => setShowPreview(false)}
                    className="flex-1 flex items-center justify-center gap-2 bg-gray-700 hover:bg-gray-600 text-gray-200 font-medium py-2.5 rounded-lg text-sm transition"
                  >
                    <FiX size={16} className="text-red-400" /> Rechazar
                  </button>
                  <button
                    onClick={handleGenerate}
                    disabled={hasClosedSelection || selectedDraws.length === 0 || submitting}
                    className="flex-1 flex items-center justify-center gap-2 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg text-sm transition shadow-lg shadow-green-500/20"
                  >
                    {submitting ? (
                      <>
                        <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                        Procesando...
                      </>
                    ) : (
                      <>
                        <FiCheck size={16} /> Aceptar
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>, document.body
      )}

      {result && !showPreview && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-gray-800 border border-indigo-500/20 rounded-2xl w-full max-w-sm shadow-2xl p-6 text-center pointer-events-auto">
            <div className="w-14 h-14 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
              <FiCheck className="text-green-400" size={24} />
            </div>
            <h3 className="text-white font-bold mb-1">Boleta Generada</h3>
            <p className="text-indigo-300 font-mono text-sm mb-4">Secuencia: {result[0]?.sequence}</p>
            {justReachedFreeLimit && (
              <div className="mb-4 rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-2.5 text-left text-xs text-amber-200 leading-relaxed">
                <p className="font-bold text-amber-300 mb-0.5">Completaste tus 5/5 boletas gratis de hoy</p>
                <p>
                  Guardá o compartí este comprobante. Hasta mañana a las 00:00 hs tendrás acceso parcial solo a <strong>Jugadas, Extractos, Aciertos y Comisiones</strong>.
                </p>
              </div>
            )}
            <div className="flex flex-col gap-2">
              <button
                onClick={() => shareTicket(result)}
                disabled={actionLoading}
                className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-500 disabled:bg-gray-600 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg text-sm transition shadow-lg shadow-green-600/20"
              >
                {actionLoading ? (
                  <>
                    <svg className="animate-spin -ml-1 mr-2 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    Preparando...
                  </>
                ) : (
                  <>
                    <FiShare2 size={16} />
                    Compartir por WhatsApp
                  </>
                )}
              </button>
              <button
                onClick={() => downloadTicketImage(result)}
                disabled={actionLoading}
                className="flex items-center justify-center gap-2 bg-teal-600 hover:bg-teal-500 disabled:bg-gray-600 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg text-sm transition"
              >
                <FiImage size={16} />
                descargar Ticket ( JPG )
              </button>
              <button
                onClick={() => downloadTicket(result[0]?.id, result[0]?.sequence)}
                disabled={actionLoading}
                className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-600 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg text-sm transition"
              >
                <FiDownload size={16} />
                Descargar PDF
              </button>
              <button
                onClick={async () => {
                  const reachedLimit = justReachedFreeLimit;
                  setResult(null);
                  setJustReachedFreeLimit(false);
                  clearCart();
                  if (reachedLimit) {
                    await fetchUser();
                    navigate('/dashboard', { replace: true });
                    return;
                  }
                  if (isTucumanDirect) {
                    clearSelection();
                    Promise.all([fetchLotteries(), fetchDraws()]).catch(() => {});
                  } else {
                    navigate('/');
                  }
                }}
                disabled={actionLoading}
                className={`flex items-center justify-center gap-2 font-medium py-2 rounded-lg text-sm transition disabled:opacity-50 ${
                  justReachedFreeLimit
                    ? 'bg-amber-600 hover:bg-amber-500 text-white'
                    : 'bg-gray-700 hover:bg-gray-600 disabled:bg-gray-800 text-gray-200'
                }`}
              >
                {justReachedFreeLimit ? 'Ir a Jugadas' : 'Nueva Apuesta'}
              </button>
            </div>
          </div>
        </div>, document.body
      )}
    </div>
  );
}
