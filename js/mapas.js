// Enlaces a Google Maps con el formato oficial: el pin marca el punto y la ruta llega a él.
// Google exige que la coma de las coordenadas se escriba codificada (%2C); si no, en algunos
// casos interpreta el texto como un nombre de lugar y marca otro sitio.

const coord = (n) => Number(n).toFixed(6); // 6 decimales = precisión de unos 10 centímetros
const punto = (lat, lng) => `${coord(lat)}%2C${coord(lng)}`;

// Abre Google Maps con un pin en el punto exacto
export const urlPunto = (lat, lng) =>
  `https://www.google.com/maps/search/?api=1&query=${punto(lat, lng)}`;

// Abre Google Maps con la ruta desde donde esté la persona hasta el punto
export const urlRuta = (lat, lng) =>
  `https://www.google.com/maps/dir/?api=1&destination=${punto(lat, lng)}&travelmode=driving`;