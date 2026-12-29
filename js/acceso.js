// Convierte el DNI a la dirección interna que usa Supabase; los correos se usan directamente.
// Con el envío de correos de Supabase apagado, las direcciones internas no reciben mensajes.
// Si Supabase rechaza este dominio al registrar, cámbialo por otro dominio real.
const DOMINIO_INTERNO = "sicaya.pe";

export function esDNI(valor) {
  return /^[0-9]{8}$/.test(valor.trim());
}

export function esCorreo(valor) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor.trim());
}

export function aCorreoInterno(valor) {
  const v = valor.trim().toLowerCase();
  if (esCorreo(v)) return v;
  if (!esDNI(v)) throw new Error("Escribe un DNI de 8 números o un correo electrónico válido.");
  return `${v}@${DOMINIO_INTERNO}`;
}