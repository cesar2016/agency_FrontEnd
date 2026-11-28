const TUCUMAN_DIRECT_USERNAMES = ['javi.fb080116'];
const TUCUMAN_DIRECT_EMAILS = ['javi.fb12112026@agencia.com'];

/**
 * Determina si el usuario autenticado opera exclusivamente con Lotería de Tucumán
 * e ingresa directamente al formulario de jugada (/bet) con selector de horarios inline.
 */
export function isTucumanDirectUser(user) {
  if (!user) return false;
  const username = String(user.username || '').trim().toLowerCase();
  const email = String(user.email || '').trim().toLowerCase();
  return (
    TUCUMAN_DIRECT_USERNAMES.includes(username) ||
    TUCUMAN_DIRECT_EMAILS.includes(email)
  );
}
