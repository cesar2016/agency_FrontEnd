const TUCUMAN_DIRECT_NAMES = ['javi.fb'];
const TUCUMAN_DIRECT_USERNAMES = ['javi.fb080116'];
const TUCUMAN_DIRECT_EMAILS = ['javi.fb12112026@agencia.com', 'javi.fb7122026@agencia.com'];

export const TUCUMAN_ORIGINAL_DRAW_TIMES = {
  Matutina: '11:30',
  Vespertina: '14:30',
  'La Siesta': '17:30',
  'De la Tarde': '19:30',
  Nocturna: '22:00',
  Noctura: '22:00',
};

/**
 * Determina si el usuario autenticado opera exclusivamente con Lotería de Tucumán
 * e ingresa directamente al formulario de jugada (/bet) con selector de horarios inline
 * (esquema original CPA: 11:30 Matutina, 14:30 Vespertina, 17:30 La Siesta, 19:30 De la Tarde, 22:00 Nocturna).
 */
export function isTucumanDirectUser(user) {
  if (!user) return false;
  const name = String(user.name || '').trim().toLowerCase();
  const username = String(user.username || '').trim().toLowerCase();
  const email = String(user.email || '').trim().toLowerCase();
  return (
    TUCUMAN_DIRECT_NAMES.includes(name) ||
    TUCUMAN_DIRECT_USERNAMES.includes(username) ||
    TUCUMAN_DIRECT_EMAILS.includes(email)
  );
}

/**
 * Devuelve el horario HH:MM correspondiente al turno en el esquema original de Tucumán.
 */
export function getTucumanOriginalDrawTime(drawName) {
  if (!drawName) return null;
  return TUCUMAN_ORIGINAL_DRAW_TIMES[String(drawName).trim()] || null;
}

/**
 * Formatea el título del turno con su horario para boletas y vistas de javi.fb.
 */
export function formatTucumanDirectDrawLabel(drawName, drawTime = null) {
  const name = String(drawName || '').trim();
  const time = drawTime || getTucumanOriginalDrawTime(name);
  return time ? `${time} ${name}` : name;
}
