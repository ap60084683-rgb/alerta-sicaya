// Enlaces a Google Maps con el formato oficial: el pin marca el punto y la ruta llega a él.
// Google exige que la coma de las coordenadas se escriba codificada (%2C); si no, en algunos
// casos interpreta el texto como un nombre de lugar y marca otro sitio.

const PLAZA_SICAYA = { lat: -12.0152, lng: -75.2802 };
const esMovil = typeof navigator !== "undefined" && /android|iphone|ipad|ipod/i.test(navigator.userAgent);
let origenReal = null;

const coord = (n) => Number(n).toFixed(6); // 6 decimales = precisión de unos 10 centímetros
const punto = (lat, lng) => `${coord(lat)}%2C${coord(lng)}`;

// Intenta obtener la ubicación real en dispositivos con GPS preciso (<= 150 m).
// En PC la ubicación por IP suele apuntar a Lima, por eso se descarta.
export function iniciarOrigen() {
  if (typeof navigator === "undefined" || !navigator.geolocation || !window.isSecureContext) return;
  navigator.geolocation.getCurrentPosition(
    (p) => {
      if (Number.isFinite(p.coords.accuracy) && p.coords.accuracy <= 150) {
        origenReal = { lat: p.coords.latitude, lng: p.coords.longitude };
      }
    },
    () => {},
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
  );
}

// Abre Google Maps con un pin en el punto exacto
export const urlPunto = (lat, lng) =>
  `https://www.google.com/maps/search/?api=1&query=${punto(lat, lng)}`;

// Abre Google Maps con navegación en auto hasta el punto exacto:
// - En celular, omite origin y activa dir_action=navigate para usar el GPS real en movimiento.
// - En PC sin GPS preciso, fija el origen en la Plaza de Sicaya para evitar rutas desde Lima por IP.
export const urlRuta = (lat, lng, origen = null) => {
  const inicio = origen || (!esMovil ? (origenReal || PLAZA_SICAYA) : null);
  const paramOrigen = inicio ? `&origin=${punto(inicio.lat, inicio.lng)}` : "";
  return `https://www.google.com/maps/dir/?api=1${paramOrigen}&destination=${punto(lat, lng)}&travelmode=driving&dir_action=navigate`;
};
