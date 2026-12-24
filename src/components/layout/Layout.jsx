import { useState, useEffect, useRef } from 'react';
import { Outlet, Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { isTucumanDirectUser } from '../../utils/tucumanDirectUser';
import SupportChatWidget from '../SupportChatWidget';
import {
  FiLogOut,
  FiDollarSign,
  FiTrendingUp,
  FiHome,
  FiCheckCircle,
  FiMenu,
  FiX,
  FiList,
  FiGrid,
  FiChevronDown,
  FiUsers,
  FiPercent,
  FiAlertTriangle,
  FiShield,
  FiLock,
  FiMessageCircle,
  FiRefreshCw,
} from 'react-icons/fi';

const SCRAPER_LINKS = [
  { to: '/scraper-dashboard/scrapear.html', label: 'Scraper' },
  { to: '/scraper-dashboard/admin.html', label: 'Admin' },
  { to: '/horarios', label: 'Horarios' },
];

export default function Layout() {
  const { user, logout, fetchUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const roles = Array.isArray(user?.roles) ? user.roles : [];
  const isAdmin = roles.some((r) => ['admin', 'super_admin'].includes(r));
  const isSuperAdmin = roles.includes('super_admin');
  const isPasador = roles.includes('usuario') && !isAdmin;
  const homePath = isTucumanDirectUser(user) ? '/bet' : '/';
  const [menuOpen, setMenuOpen] = useState(false);
  const [scraperOpen, setScraperOpen] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState('');
  const scraperRef = useRef(null);
  const scraperActive = SCRAPER_LINKS.some((sl) => location.pathname.startsWith(sl.to));

  const isDisabled = user?.is_active === false;
  const isExpiredRental = user?.rental_status === 'expired_grace_period';
  const freeQuota = user?.free_quota?.is_free ? user.free_quota : null;
  const hasFreeQuota = Boolean(freeQuota);
  const isFreeLimitReached = Boolean(freeQuota?.limit_reached);
  const isBlocked = Boolean(user && (isDisabled || isExpiredRental || isFreeLimitReached));
  const hasSupportChat = user?.support_chat_role === 'client';

  useEffect(() => {
    const handleClick = (e) => {
      if (scraperRef.current && !scraperRef.current.contains(e.target)) {
        setScraperOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Mientras la cuenta esté bloqueada, consultamos periódicamente /me para desbloquear automáticamente
  // si fue reactivada, pasó a Pago o llegó la medianoche (00:00).
  useEffect(() => {
    if (!isBlocked) {
      setStatusFeedback('');
      return undefined;
    }

    const refreshIfVisible = () => {
      if (!document.hidden) {
        fetchUser();
      }
    };

    const timer = setInterval(refreshIfVisible, 20000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [isBlocked, fetchUser]);

  // Para cuentas Free activas, sincronizar el contador compartido (admin + pasadores) cada 60s y al volver a la pestaña.
  useEffect(() => {
    if (!hasFreeQuota || isBlocked) {
      return undefined;
    }

    const refreshIfVisible = () => {
      if (!document.hidden) {
        fetchUser();
      }
    };

    const timer = setInterval(refreshIfVisible, 60000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [hasFreeQuota, isBlocked, fetchUser]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleCheckStatus = async () => {
    setCheckingStatus(true);
    setStatusFeedback('');
    try {
      const updated = await fetchUser();
      if (
        updated &&
        (updated.is_active === false ||
          updated.rental_status === 'expired_grace_period' ||
          updated.free_quota?.limit_reached === true)
      ) {
        setStatusFeedback(
          updated.is_active === false
            ? 'Tu cuenta todavía figura inhabilitada.'
            : updated.rental_status === 'expired_grace_period'
              ? 'Tu plazo de servicio todavía figura vencido.'
              : `Seguís con el límite diario Free completo (${updated.free_quota?.used ?? 5}/${updated.free_quota?.limit ?? 5}). Se reinicia automáticamente a las 00:00.`
        );
      }
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleOpenSupportChat = () => {
    window.dispatchEvent(new CustomEvent('open-support-chat'));
  };

  if (isBlocked) {
    const isFreeBlock = !isDisabled && !isExpiredRental && isFreeLimitReached;
    const isSuspendedForPayment = isDisabled && isExpiredRental;
    const isGracePeriod = !isDisabled && isExpiredRental;

    const badgeText = isFreeBlock
      ? 'Cuenta Free · 5/5 boletas hoy'
      : isSuspendedForPayment
        ? 'Cuenta suspendida'
        : isGracePeriod
          ? 'Plazo vencido'
          : 'Cuenta inhabilitada';

    const titleText = isFreeBlock
      ? 'Límite diario de boletas gratis alcanzado'
      : isSuspendedForPayment
        ? 'Cuenta suspendida por falta de pago'
        : isGracePeriod
          ? 'Aviso Importante'
          : 'Cuenta inhabilitada';

    return (
      <div className="min-h-screen flex flex-col">
        <nav className={`relative z-10 bg-gray-900/80 backdrop-blur-sm border-b px-4 py-3 flex items-center justify-between ${isFreeBlock ? 'border-amber-500/30' : 'border-red-500/25'}`}>
          <div className="flex items-center gap-2">
            <img src="/logo.png" alt="Agencia" className="h-8 w-auto" />
            <span className="text-xl font-bold bg-gradient-to-r from-indigo-400 to-purple-400 bg-clip-text text-transparent">
              AGENCIA
            </span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <span className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${isFreeBlock ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' : 'bg-red-500/15 border-red-500/40 text-red-300'}`}>
              {badgeText}
            </span>
            <span className="text-xs sm:text-sm text-indigo-300 font-medium max-w-[120px] sm:max-w-none truncate" title={user?.name}>
              {user?.name}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-1 text-sm text-gray-400 hover:text-red-400 transition p-1 cursor-pointer"
              title="Cerrar sesión"
            >
              <FiLogOut size={16} />
            </button>
          </div>
        </nav>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6 pb-24">
          <div
            className={`w-full max-w-lg rounded-2xl border p-6 sm:p-8 text-center shadow-2xl backdrop-blur-sm ${
              isExpiredRental
                ? 'bg-red-950/75 border-red-500/60 shadow-[0_0_50px_rgba(239,68,68,0.22)]'
                : 'bg-gray-900/90 border-amber-500/45 shadow-[0_0_50px_rgba(245,158,11,0.16)]'
            }`}
          >
            <div className="flex justify-center mb-4">
              <span
                className={`inline-flex h-16 w-16 items-center justify-center rounded-2xl border ${
                  isExpiredRental
                    ? 'bg-red-500/15 border-red-400/40 text-yellow-400'
                    : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                }`}
              >
                {isExpiredRental ? <FiAlertTriangle size={34} /> : <FiLock size={32} />}
              </span>
            </div>

            <div className="mb-2">
              <span
                className={`inline-block rounded-full px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider border ${
                  isExpiredRental
                    ? 'bg-red-500/20 text-red-200 border-red-400/40'
                    : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                }`}
              >
                {badgeText}
              </span>
            </div>

            <h2 className="text-white font-bold text-2xl mb-3">{titleText}</h2>

            {isFreeBlock && (
              <div className="mb-4 inline-flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-2 text-sm font-semibold text-amber-200">
                <span>Boletas jugadas hoy:</span>
                <span className="font-mono font-bold text-amber-300">
                  {freeQuota?.used ?? 5} / {freeQuota?.limit ?? 5}
                </span>
              </div>
            )}

            <p className="text-gray-200 text-sm sm:text-base leading-relaxed mb-6">
              {isFreeBlock ? (
                hasSupportChat ? (
                  <>
                    Estimado <strong>{user?.name}</strong>, tu cuenta <strong>Free</strong> alcanzó el límite de <strong>{freeQuota?.limit ?? 5} boletas gratis</strong> por hoy (compartidas entre administrador y pasadores). Tu cuenta permanecerá bloqueada hasta mañana a las <strong>00:00 hs</strong>, cuando el cupo diario volverá a 0 (las boletas no son acumulativas). Si deseás operar sin límites, escribinos por el <strong>chat de atención</strong> para pasar a plan Pago.
                  </>
                ) : (
                  <>
                    Estimado <strong>{user?.name}</strong>, la cuenta <strong>Free</strong> alcanzó el límite de <strong>{freeQuota?.limit ?? 5} boletas gratis</strong> por hoy (compartidas entre administrador y pasadores). Tu cuenta permanecerá bloqueada hasta mañana a las <strong>00:00 hs</strong>, cuando el cupo diario volverá a 0 (las boletas no son acumulativas). Para acceso ilimitado, comunicate con tu administrador.
                  </>
                )
              ) : isSuspendedForPayment ? (
                hasSupportChat ? (
                  <>
                    Estimado <strong>{user?.name}</strong>, tu cuenta se encuentra inhabilitada porque el plazo de uso de la plataforma está vencido. Para reactivar tu acceso, generá tu pago y compártenos el comprobante mediante el <strong>chat de atención</strong>. Desde ya muchas gracias.
                  </>
                ) : (
                  <>
                    Estimado <strong>{user?.name}</strong>, tu cuenta se encuentra inhabilitada porque el plazo de uso de la plataforma está vencido. Por favor, comunicate con tu administrador para regularizar tu acceso.
                  </>
                )
              ) : isGracePeriod ? (
                <>
                  Estimado <strong>{user?.name}</strong>, tu plazo de uso de la plataforma se encuentra vencido, por eso genera tu pago y compártenos el comprobante antes de las 8 am para no suspender tu cuenta. Desde ya muchas gracias.
                </>
              ) : hasSupportChat ? (
                <>
                  Estimado <strong>{user?.name}</strong>, tu cuenta se encuentra actualmente inhabilitada y no podés utilizar la plataforma. Si necesitás consultar el motivo o solicitar la reactivación, escribinos mediante el <strong>chat de atención</strong>.
                </>
              ) : isPasador ? (
                <>
                  Estimado <strong>{user?.name}</strong>, tu cuenta se encuentra actualmente inhabilitada y no podés utilizar la plataforma. Por favor, comunicate con tu administrador para consultar el motivo o solicitar la reactivación.
                </>
              ) : (
                <>
                  Estimado <strong>{user?.name}</strong>, tu cuenta se encuentra actualmente inhabilitada y no podés utilizar la plataforma. Comunicate con administración para más información.
                </>
              )}
            </p>

            {hasSupportChat && (
              <div className="mb-4 space-y-2">
                <button
                  type="button"
                  onClick={handleOpenSupportChat}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-semibold py-3 px-5 shadow-lg shadow-indigo-500/25 transition cursor-pointer"
                >
                  <FiMessageCircle size={18} />
                  {isFreeBlock ? 'Consultar plan Pago por chat' : 'Abrir chat de atención'}
                </button>
                <p className="text-xs text-indigo-200/80">
                  El chat de atención está siempre disponible en esta pantalla para ayudarte.
                </p>
              </div>
            )}

            {statusFeedback && (
              <div className="mb-4 rounded-lg bg-black/30 border border-white/10 px-3 py-2 text-xs text-gray-300">
                {statusFeedback}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={handleCheckStatus}
                disabled={checkingStatus}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-gray-100 text-sm font-medium py-2.5 px-4 transition disabled:opacity-50 cursor-pointer"
              >
                <FiRefreshCw size={15} className={checkingStatus ? 'animate-spin' : ''} />
                {checkingStatus ? 'Verificando...' : 'Verificar estado'}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-black/30 hover:bg-black/45 border border-white/10 text-gray-300 hover:text-white text-sm font-medium py-2.5 px-4 transition cursor-pointer"
              >
                <FiLogOut size={15} />
                Cerrar sesión
              </button>
            </div>
          </div>
        </main>

        <SupportChatWidget />
      </div>
    );
  }

  const links = [
    { to: homePath, label: 'Apuestas', icon: FiHome },
    { to: '/dashboard', label: 'Dashboard', icon: FiTrendingUp },
    { to: '/extracts/scrape', label: 'Extractos', icon: FiList },
    { to: '/aciertos', label: 'Aciertos', icon: FiCheckCircle },
    ...(isAdmin ? [
      { to: '/cash-register', label: 'Arqueo', icon: FiDollarSign },
      { to: '/comisiones', label: 'Comisiones', icon: FiPercent },
      { to: '/users', label: 'Usuarios', icon: FiUsers },
      { to: '/topes', label: 'Topes', icon: FiShield },
    ] : []),
    ...(isPasador ? [
      { to: '/comision', label: 'Comisión', icon: FiPercent },
    ] : []),
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <nav className="relative z-10 bg-gray-900/80 backdrop-blur-sm border-b border-indigo-500/20 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2 md:gap-6">
          <button onClick={() => setMenuOpen(!menuOpen)} className="md:hidden text-gray-300 hover:text-white transition p-1 -ml-1">
            {menuOpen ? <FiX size={22} /> : <FiMenu size={22} />}
          </button>
          <Link to={homePath} className="flex items-center gap-2">
            <img src="/logo.png" alt="Agencia" className="h-8 w-auto" />
            <span className="text-xl font-bold bg-gradient-to-r from-indigo-400 to-purple-400 bg-clip-text text-transparent">
              AGENCIA
            </span>
          </Link>
          <div className="hidden md:flex gap-1">
            {links.map((l) =>
              l.external ? (
                <a key={l.to} href={l.to} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-gray-300 hover:text-indigo-300 text-sm transition px-2 py-1.5 rounded-lg">
                  <l.icon size={16} /> {l.label}
                </a>
              ) : (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={l.to === '/'}
                  className={({ isActive }) =>
                    `flex items-center gap-1 text-sm transition px-2 py-1.5 rounded-lg ${
                      isActive
                        ? 'bg-indigo-500/20 text-indigo-300 font-semibold'
                        : 'text-gray-300 hover:text-indigo-300 hover:bg-white/5'
                    }`
                  }
                >
                  <l.icon size={16} /> {l.label}
                </NavLink>
              )
            )}
            {isSuperAdmin && (
              <div className="relative" ref={scraperRef}>
                <button
                  onClick={() => setScraperOpen((v) => !v)}
                  className={`flex items-center gap-1 text-sm transition px-2 py-1.5 rounded-lg cursor-pointer ${
                    scraperActive
                      ? 'bg-indigo-500/20 text-indigo-300 font-semibold'
                      : 'text-gray-300 hover:text-indigo-300 hover:bg-white/5'
                  }`}
                >
                  <FiGrid size={16} /> Silo <FiChevronDown size={12} className={`transition ${scraperOpen ? 'rotate-180' : ''}`} />
                </button>
                {scraperOpen && (
                  <div className="absolute top-full right-0 mt-1 bg-gray-900 border border-indigo-500/20 rounded-xl shadow-2xl overflow-hidden min-w-[160px] z-50">
                    {SCRAPER_LINKS.map((sl) => {
                      const active = location.pathname.startsWith(sl.to);
                      return (
                        <Link key={sl.to} to={sl.to} className={`block px-4 py-2 text-sm transition ${active ? 'text-indigo-300 bg-indigo-500/20 font-semibold' : 'text-gray-300 hover:text-white hover:bg-indigo-600/20'}`} onClick={() => setScraperOpen(false)}>
                          {sl.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {freeQuota && (
            <span
              className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                freeQuota.remaining <= 1
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-indigo-500/15 border-indigo-400/40 text-indigo-200'
              }`}
              title="Cupo diario compartido entre admin y pasadores (no acumulable)"
            >
              Free <span className="font-mono font-bold">{freeQuota.used}/{freeQuota.limit}</span>
            </span>
          )}
          <span className="text-xs sm:text-sm text-indigo-300 font-medium max-w-[120px] sm:max-w-none truncate" title={user?.name}>
            {user?.name}
          </span>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1 text-sm text-gray-400 hover:text-red-400 transition p-1"
            title="Cerrar sesion"
          >
            <FiLogOut size={16} />
          </button>
        </div>
      </nav>

      {freeQuota && (
        <div
          className={`border-b px-4 py-2 relative z-10 w-full ${
            freeQuota.remaining <= 1
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-100'
              : 'bg-indigo-950/70 border-indigo-500/30 text-indigo-100'
          }`}
        >
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                Cuenta Free
              </span>
              <span className="font-medium">
                Boletas jugadas hoy:{' '}
                <strong className="font-mono text-sm text-white">
                  {freeQuota.used} / {freeQuota.limit}
                </strong>
              </span>
              <div className="flex items-center gap-1" aria-label={`${freeQuota.used} de ${freeQuota.limit} boletas jugadas`}>
                {Array.from({ length: freeQuota.limit }, (_, idx) => (
                  <span
                    key={idx}
                    className={`h-2 w-4 rounded-full transition ${
                      idx < freeQuota.used
                        ? freeQuota.remaining <= 1
                          ? 'bg-amber-400'
                          : 'bg-indigo-400'
                        : 'bg-gray-700/80'
                    }`}
                  />
                ))}
              </div>
              <span className={freeQuota.remaining <= 1 ? 'text-amber-300 font-semibold' : 'text-gray-300'}>
                {freeQuota.remaining === 1
                  ? '· ¡Última boleta gratis disponible hoy!'
                  : `· Te quedan ${freeQuota.remaining} hoy`}
              </span>
            </div>
            <span className="text-[11px] text-gray-400">
              Cupo compartido (admin y pasadores) · No acumulable · Reinicia 00:00 hs
            </span>
          </div>
        </div>
      )}

      {user?.rental_status === 'expiring_today' && (
        <div className="bg-yellow-500/20 border-b border-yellow-500/50 text-yellow-200 px-4 py-2 text-center text-sm font-medium flex items-center justify-center gap-2 relative z-10 w-full animate-pulse shadow-lg cursor-default">
          <FiAlertTriangle size={16} /> Hoy es tu ultimo dia
        </div>
      )}

      {menuOpen && (
        <div className="md:hidden bg-gray-900/95 backdrop-blur-sm border-b border-indigo-500/20">
          <div className="flex flex-col px-4 py-3 gap-1">
            {links.map((l) =>
              l.external ? (
                <a key={l.to} href={l.to} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-gray-300 hover:text-indigo-300 text-sm transition py-2">
                  <l.icon size={16} /> {l.label}
                </a>
              ) : (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={l.to === '/'}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2 text-sm transition py-2 px-2 rounded-lg ${
                      isActive
                        ? 'bg-indigo-500/20 text-indigo-300 font-semibold'
                        : 'text-gray-300 hover:text-indigo-300 hover:bg-white/5'
                    }`
                  }
                >
                  <l.icon size={16} /> {l.label}
                </NavLink>
              )
            )}
            {isSuperAdmin && (
              <div className="pt-2 mt-2 border-t border-gray-700/50">
                <span className="text-xs text-gray-500 px-2 block mb-1">Dashboard Python</span>
                {SCRAPER_LINKS.map((sl) => {
                  const active = location.pathname.startsWith(sl.to);
                  return (
                    <Link key={sl.to} to={sl.to} className={`flex items-center gap-2 text-sm transition py-2 px-2 rounded-lg ${active ? 'bg-indigo-500/20 text-indigo-300 font-semibold' : 'text-gray-300 hover:text-indigo-300 hover:bg-white/5'}`} onClick={() => setMenuOpen(false)}>
                      {sl.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
      <main className="flex-1 p-4 md:p-6">
        <Outlet />
      </main>
      <SupportChatWidget />
    </div>
  );
}
