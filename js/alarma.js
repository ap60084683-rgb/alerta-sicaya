// Alarma sonora de emergencia estilo alerta estatal (SISMATE) / sirena de simulacro.
// Se genera por síntesis en el navegador (funciona offline, sin archivos MP3).
let audio = null;
let salida = null;
let activo = false;

async function prepararAudio() {
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  if (!salida) {
    const compresor = audio.createDynamicsCompressor();
    compresor.threshold.value = -12;
    compresor.knee.value = 12;
    compresor.ratio.value = 8;
    compresor.attack.value = 0.003;
    compresor.release.value = 0.15;

    salida = audio.createGain();
    salida.gain.value = 0.85;
    salida.connect(compresor).connect(audio.destination);
  }
  if (audio.state !== "running") {
    try {
      await audio.resume();
    } catch { /* el navegador aún requiere interacción */ }
  }
}

// En teléfonos, el navegador puede suspender el audio al cambiar de pestaña o bloquear pantalla;
// al tocar cualquier parte de la pantalla, lo reactivamos automáticamente si la alarma estaba encendida.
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
    // Pide permiso de notificaciones como respaldo cuando el teléfono está en segundo plano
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

// Pulso de doble tono disonante (853 Hz + 960 Hz), estándar de alertas de emergencia (EAS / SISMATE)
function dobleTono(inicio, duracion) {
  [853, 960].forEach((freq) => {
    const osc = audio.createOscillator();
    const env = audio.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, inicio);
    env.gain.setValueAtTime(0.0001, inicio);
    env.gain.exponentialRampToValueAtTime(0.42, inicio + 0.02);
    env.gain.setValueAtTime(0.42, inicio + duracion - 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, inicio + duracion);
    osc.connect(env).connect(salida);
    osc.start(inicio);
    osc.stop(inicio + duracion + 0.01);
  });
}

// Sirena modulada (sube y baja entre 520 Hz y 1180 Hz) estilo alarma de simulacro
function sirena(inicio, duracion) {
  const osc = audio.createOscillator();
  const env = audio.createGain();
  osc.type = "sawtooth";
  const mitad = inicio + duracion / 2;
  osc.frequency.setValueAtTime(520, inicio);
  osc.frequency.exponentialRampToValueAtTime(1180, mitad);
  osc.frequency.exponentialRampToValueAtTime(520, inicio + duracion);

  env.gain.setValueAtTime(0.0001, inicio);
  env.gain.exponentialRampToValueAtTime(0.75, inicio + 0.04);
  env.gain.setValueAtTime(0.75, inicio + duracion - 0.05);
  env.gain.exponentialRampToValueAtTime(0.0001, inicio + duracion);

  osc.connect(env).connect(salida);
  osc.start(inicio);
  osc.stop(inicio + duracion + 0.01);
}

export async function sonar(prueba = false) {
  if (!activo) return;
  await prepararAudio();
  if (!audio || !salida) return;
  const t = audio.currentTime;
  salida.gain.setValueAtTime(0.85, t);

  if (prueba) {
    // Prueba rápida (~1.2 s) al activar el botón
    dobleTono(t, 0.45);
    sirena(t + 0.55, 0.7);
    return;
  }

  // Alerta real (~4.4 s): 3 ráfagas SISMATE + 2 ciclos de sirena de simulacro
  dobleTono(t, 0.5);
  dobleTono(t + 0.62, 0.5);
  dobleTono(t + 1.24, 0.5);
  sirena(t + 1.85, 1.15);
  sirena(t + 3.1, 1.15);
  navigator.vibrate?.([400, 150, 400, 150, 600]);
}

export function notificarEnTelefono(titulo, cuerpo) {
  try {
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(titulo, { body: cuerpo, icon: "img/icon-192.png", tag: "alerta-sicaya" });
    }
  } catch { /* algunos navegadores móviles exigen service worker para Notification */ }
}
