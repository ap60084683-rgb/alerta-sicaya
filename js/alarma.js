// Alarma sonora oficial tipo alerta de sismo en celular (patrón SISMATE / WEA: 853 Hz + 960 Hz).
// Se genera por síntesis en el navegador (funciona offline, sin archivos MP3).
let audio = null;
let salida = null;
let activo = false;

async function prepararAudio() {
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  if (!salida) {
    const compresor = audio.createDynamicsCompressor();
    compresor.threshold.value = -10;
    compresor.knee.value = 10;
    compresor.ratio.value = 10;
    compresor.attack.value = 0.002;
    compresor.release.value = 0.12;

    salida = audio.createGain();
    salida.gain.value = 0.9;
    salida.connect(compresor).connect(audio.destination);
  }
  if (audio.state !== "running") {
    try {
      await audio.resume();
    } catch { /* el navegador aún requiere interacción */ }
  }
}

// En teléfonos, al tocar cualquier parte de la pantalla reactiva el audio si fue suspendido
if (typeof document !== "undefined") {
  const reactivar = () => {
    if (activo && audio && audio.state !== "running") {
      audio.resume().catch(() => {});
    }
  };
  document.addEventListener("pointerdown", reactivar, { passive: true });
  document.addEventListener("touchstart", reactivar, { passive: true });
}

// Los navegadores exigen que una persona toque un botón antes de permitir sonidos
export async function alternarSonido() {
  if (!activo) {
    activo = true;
    await prepararAudio();
    try {
      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
    } catch { /* sin notificaciones */ }
    await sonar(true); // prueba corta al activar
  } else {
    activo = false;
    if (salida && audio) salida.gain.setValueAtTime(0, audio.currentTime);
  }
  return activo;
}

// Doble tono oficial de alerta sísmica / SISMATE (853 Hz + 960 Hz simultáneos)
function pulsoSismo(inicio, duracion) {
  [853, 960].forEach((freq) => {
    const osc = audio.createOscillator();
    const env = audio.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(freq, inicio);
    env.gain.setValueAtTime(0.0001, inicio);
    env.gain.exponentialRampToValueAtTime(0.45, inicio + 0.015);
    env.gain.setValueAtTime(0.45, inicio + duracion - 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, inicio + duracion);
    osc.connect(env).connect(salida);
    osc.start(inicio);
    osc.stop(inicio + duracion + 0.01);
  });
}

export async function sonar(prueba = false) {
  if (!activo) return;
  await prepararAudio();
  if (!audio || !salida) return;
  const t = audio.currentTime;
  salida.gain.setValueAtTime(0.9, t);

  if (prueba) {
    // Prueba rápida (~1.1 s) con la cadencia de sismo al activar el botón
    pulsoSismo(t, 0.5);
    pulsoSismo(t + 0.62, 0.35);
    return;
  }

  // Cadencia SISMATE / WEA de sismo (~4.5 s): largo - corto - corto - largo - largo
  pulsoSismo(t, 0.9);
  pulsoSismo(t + 1.08, 0.45);
  pulsoSismo(t + 1.68, 0.45);
  pulsoSismo(t + 2.3, 0.9);
  pulsoSismo(t + 3.38, 0.9);
  navigator.vibrate?.([900, 180, 450, 150, 450, 170, 900, 180, 900]);
}

export function notificarEnTelefono(titulo, cuerpo) {
  try {
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(titulo, { body: cuerpo, icon: "img/icon-192.png", tag: "alerta-sicaya" });
    }
  } catch { /* algunos navegadores móviles exigen service worker para Notification */ }
}
