import {
  usuarioActual, cerrarSesion, enviarReporte, agregarDetalle, tiposIncidente, actualizarUbicacionViva, lugaresFrecuentes,
} from "./backend.js";
import { gravedadDe } from "./gravedad.js";
import { confirmar } from "./dialogo.js";
import { agregarCapasMapa } from "./mapas.js";

const $ = (id) => document.getElementById(id);
const yo = await usuarioActual();

// Todo el estado se declara antes de usarse
const GRUPOS = {
  "Seguridad": "🛡️",
  "Colegio": "🏫",
  "Salud y emergencias": "🚑",
  "Accidentes y desastres": "🔥",
  "Comunidad y campo": "🌽",
};
let paso = 1;
let catalogo = [];
let lugares = [];     // lugares conocidos que registró el serenazgo
let tipo = null;        // incidente elegido
let enPeligro = null;   // true, false o null (sin responder)
let foto = null;        // foto comprimida (data URL), se envía después del reporte
let reporteId = null;   // reporte ya enviado, al que se agregan la foto y la descripción
let resumenEnvio = "";
let pos = null;         // { lat, lng, precision, manual }
let mapa = null;
let pin = null;
let circulo = null;
let vigilante = null;
let relojUbicacion = null;
let busquedaUbicacion = 0;
let seguimiento = null; // ubicación en vivo: { id, vigilante, ultimo, bloqueo }
let validandoSiguiente = false;

if (!yo) {
  location.replace("ingresar.html");
} else if (yo.debeCambiarClave) {
  location.replace("cambiar-clave.html");
} else if (yo.rol === "admin" || yo.rol === "subadmin") {
  location.replace("panel.html");
} else {
  $("vecino").textContent = yo.nombre;
  if (yo.rol === "respondedor") $("ir-comunidad").hidden = false;
  $("salir").onclick = async () => {
    if (!(await confirmar("¿Cerrar sesión? La próxima vez tendrás que escribir tu contraseña otra vez.", { si: "Sí, salir" }))) return;
    await cerrarSesion();
    location.replace("ingresar.html");
  };
  iniciarMapa();
  ubicar();
  cargarCatalogo();
  cargarLugares();
  marcarPeligro(null);
  mostrarPaso(1);
}

function aviso(texto) {
  $("aviso").textContent = texto;
  $("aviso").hidden = !texto;
}

// Pequeño deslizamiento al cambiar de pantalla (se apaga solo para quien desactiva las animaciones)
function animar(elemento) {
  elemento.classList.remove("pantalla");
  void elemento.offsetWidth;
  elemento.classList.add("pantalla");
}

/* ---------- Pasos para enviar ---------- */

function mostrarPaso(n) {
  paso = n;
  [1, 2, 3].forEach((i) => { $(`paso-${i}`).hidden = i !== n; });
  animar($(`paso-${n}`));
  $("paso-texto").textContent = `Paso ${n} de 3`;
  $("barra").style.width = `${Math.round((n * 100) / 3)}%`;
  $("atras").hidden = n === 1;
  $("siguiente").hidden = n !== 2;
  $("enviar").hidden = n !== 3;
  aviso("");
  if (n === 2) {
    // El mapa estaba oculto: se reajusta al mostrarlo
    setTimeout(() => {
      mapa?.invalidateSize();
      if (pos) mapa?.setView([pos.lat, pos.lng], 18);
    }, 60);
  }
  if (n === 3) pintarResumen();
  if (typeof scrollTo === "function") scrollTo(0, 0);
}

$("atras").onclick = () => mostrarPaso(paso === 3 ? 2 : 1);

$("siguiente").onclick = async () => {
  if (validandoSiguiente) return;
  validandoSiguiente = true;
  $("siguiente").disabled = true;
  $("atras").disabled = true;
  try {
    if (!pos && !(await confirmar("No marcaste el lugar del incidente. ¿Continuar sin ubicación?", { si: "Continuar" }))) return;
    if (pos && !pos.manual && pos.precision > 100 &&
        !(await confirmar(`Tu ubicación es aproximada (unos ${pos.precision} metros de error). Para que lleguen al lugar exacto, toca en el mapa donde ocurre.`, { si: "Enviar así", no: "Marcar en el mapa" }))) return;
    mostrarPaso(3);
  } finally {
    validandoSiguiente = false;
    $("siguiente").disabled = false;
    $("atras").disabled = false;
  }
};

/* ---------- Paso 1: qué está pasando ---------- */

async function cargarCatalogo() {
  try {
    catalogo = await tiposIncidente();
    const grupos = [...new Set(catalogo.map((t) => t.grupo))];
    $("grupos").replaceChildren(...grupos.map(tarjetaGrupo));
  } catch (err) {
    $("catalogo-error").textContent = `No se pudo cargar la lista de incidentes: ${err.message}`;
    $("catalogo-error").hidden = false;
  }
}

function tarjetaGrupo(nombre) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "flex flex-col items-center gap-2 rounded-2xl border-2 border-[#cbd5c8] bg-white px-3 py-5 text-center shadow-sm";
  const icono = document.createElement("span");
  icono.className = "text-4xl";
  icono.textContent = GRUPOS[nombre] || "📋";
  const texto = document.createElement("span");
  texto.className = "text-base font-bold leading-tight";
  texto.textContent = nombre;
  b.append(icono, texto);
  b.onclick = () => abrirGrupo(nombre);
  return b;
}

function abrirGrupo(nombre) {
  $("grupos").hidden = true;
  $("tipos").hidden = false;
  $("grupo-titulo").textContent = nombre;
  $("lista-tipos").replaceChildren(...catalogo.filter((t) => t.grupo === nombre).map(tarjetaTipo));
}

function tarjetaTipo(t) {
  const g = gravedadDe(t.gravedad);
  const b = document.createElement("button");
  b.type = "button";
  b.className = "flex w-full items-center gap-4 rounded-2xl px-4 py-4 text-left shadow-sm";
  b.style.background = g.color;
  b.style.color = g.texto;
  const icono = document.createElement("span");
  icono.className = "text-3xl";
  icono.textContent = t.icono || "";
  const textos = document.createElement("span");
  textos.className = "flex flex-col";
  const nombre = document.createElement("span");
  nombre.className = "text-lg font-bold leading-tight";
  nombre.textContent = t.nombre;
  const nivel = document.createElement("span");
  nivel.className = "text-sm font-semibold";
  nivel.textContent = g.sencillo;
  textos.append(nombre, nivel);
  b.append(icono, textos);
  b.onclick = () => {
    tipo = t;
    mostrarPaso(2);
  };
  return b;
}

$("volver-grupos").onclick = () => {
  $("tipos").hidden = true;
  $("grupos").hidden = false;
};

/* ---------- Paso 2: dónde ocurre ---------- */

function iniciarMapa() {
  if (typeof L === "undefined") return; // sin mapa se usa solo el GPS
  mapa = L.map("mapa-reporte").setView([-12.0152, -75.2802], 15); // plaza de Sicaya
  agregarCapasMapa(L, mapa, { defecto: "satelite" });
  // Tocar el mapa marca el punto exacto del incidente
  mapa.on("click", (e) => colocarPin(e.latlng.lat, e.latlng.lng, true, null));
}

function cancelarBusquedaUbicacion() {
  busquedaUbicacion += 1;
  if (relojUbicacion !== null) {
    clearTimeout(relojUbicacion);
    relojUbicacion = null;
  }
  if (vigilante !== null) {
    navigator.geolocation.clearWatch(vigilante);
    vigilante = null;
  }
  restaurarBotonReubicar();
}

function limpiarPin() {
  pin?.remove();
  circulo?.remove();
  pin = null;
  circulo = null;
}

function colocarPin(lat, lng, manual, precision, lugar = null) {
  if (manual) {
    cancelarBusquedaUbicacion();
    if (!lugar) $("lugares").value = "";
    mostrarGuiaPermiso(false);
    aviso("");
  }
  pos = { lat, lng, manual, precision, lugar };
  if (mapa) {
    if (!pin) {
      pin = L.marker([lat, lng], {
        draggable: true,
        icon: L.divIcon({ className: "", html: '<div class="pin-reporte"></div>', iconSize: [28, 28], iconAnchor: [14, 28] }),
      }).addTo(mapa);
      pin.on("dragend", () => {
        const p = pin.getLatLng();
        colocarPin(p.lat, p.lng, true, null);
      });
    } else {
      pin.setLatLng([lat, lng]);
    }
    circulo?.remove();
    circulo = null;
    if (!manual && precision) {
      circulo = L.circle([lat, lng], { radius: precision, color: "#14532d", weight: 1, fillOpacity: 0.12, interactive: false }).addTo(mapa);
    }
  }
  pintarUbicacion();
}

// Explica con palabras sencillas qué tan exacta es la ubicación
function pintarUbicacion() {
  if (!pos) return;
  const cuadro = $("ubicacion");
  const buscando = vigilante !== null && !pos.manual;
  let texto;
  let aproximada = false;
  if (pos.lugar) {
    texto = `Lugar elegido: ${pos.lugar}. Puedes arrastrar el pin si necesitas ajustarlo.`;
  } else if (pos.manual) {
    texto = "Marcaste el punto en el mapa. Puedes arrastrar el pin para ajustarlo.";
  } else if (pos.precision <= 20) {
    texto = `Ubicación muy precisa (unos ${pos.precision} metros).`;
  } else if (pos.precision <= 100) {
    texto = `Ubicación buena (unos ${pos.precision} metros). Si no es exacta, toca el mapa o arrastra el pin.`;
  } else {
    aproximada = true;
    texto = `Ubicación aproximada (unos ${pos.precision} metros). Sal a un lugar abierto, activa el GPS y elige ubicación "precisa", o toca el mapa donde ocurre.`;
  }
  cuadro.textContent = texto + (buscando ? " Mejorando la precisión..." : "");
  cuadro.style.color = aproximada ? "#dc2626" : "";
}

function restaurarBotonReubicar() {
  const boton = $("reubicar");
  if (!boton) return;
  boton.disabled = false;
  boton.textContent = "📍 Estoy aquí: buscar mi ubicación";
}

/** Muestra u oculta la guía visual paso a paso para activar el permiso */
function mostrarGuiaPermiso(visible) {
  const guia = $("guia-permiso");
  if (guia) guia.hidden = !visible;
}

/** Verifica el estado del permiso de geolocalización antes de intentarlo.
 *  Retorna: 'granted' | 'denied' | 'prompt' | 'unknown'
 */
async function estadoPermisoGPS() {
  try {
    if (!navigator.permissions) return "unknown";
    const resultado = await navigator.permissions.query({ name: "geolocation" });
    return resultado.state; // 'granted' | 'denied' | 'prompt'
  } catch {
    return "unknown";
  }
}

function ubicar(desdeBoton = false) {
  cancelarBusquedaUbicacion();
  const busquedaActual = busquedaUbicacion;
  const cuadro = $("ubicacion");
  cuadro.style.color = "";
  cuadro.textContent = "Buscando tu ubicación...";
  if (desdeBoton) {
    aviso("");
    mostrarGuiaPermiso(false);
  }

  const mostrarError = (codigo) => {
    mostrarGuiaPermiso(false);
    const mensajeBase = {
      1: "No tienes el permiso de ubicación activado.",
      2: "El GPS no está disponible ahora. Activa la ubicación del teléfono o toca el mapa.",
      3: "Tardó demasiado. Sal a un lugar abierto o toca el mapa para marcar el lugar.",
    }[codigo] || "No se pudo obtener la ubicación. Intenta de nuevo o toca el mapa.";
    cuadro.style.color = "#dc2626";
    cuadro.textContent = mensajeBase;
    if (codigo === 1) {
      // Permiso denegado: muestra la guía visual paso a paso
      mostrarGuiaPermiso(true);
      if (desdeBoton) aviso("Sigue los pasos de abajo para activar la ubicación, luego toca el botón otra vez.");
    } else {
      if (desdeBoton) aviso(mensajeBase);
    }
  };

  if (!window.isSecureContext) {
    restaurarBotonReubicar();
    const msg = "La ubicación solo funciona con HTTPS. Toca el mapa para marcar el lugar.";
    cuadro.style.color = "#dc2626";
    cuadro.textContent = msg;
    if (desdeBoton) aviso(msg);
    return;
  }

  if (!navigator.geolocation) {
    restaurarBotonReubicar();
    const msg = "Este navegador no permite obtener la ubicación. Toca el mapa para marcar el lugar.";
    cuadro.textContent = msg;
    if (desdeBoton) aviso(msg);
    return;
  }

  if (desdeBoton) {
    $("reubicar").disabled = true;
    $("reubicar").textContent = "Buscando tu ubicación...";
  }

  let mejor = Infinity;
  let obtuvoLectura = false;

  const detener = (silencioso = false) => {
    if (busquedaActual !== busquedaUbicacion) return;
    if (relojUbicacion !== null) {
      clearTimeout(relojUbicacion);
      relojUbicacion = null;
    }
    if (vigilante !== null) {
      navigator.geolocation.clearWatch(vigilante);
      vigilante = null;
    }
    restaurarBotonReubicar();
    if (pos) {
      mostrarGuiaPermiso(false);
      pintarUbicacion();
    } else if (!silencioso) {
      mostrarError(3);
    }
  };

  const alRecibirPosicion = (p) => {
    if (busquedaActual !== busquedaUbicacion) return;
    if (pos?.manual) {
      detener(true);
      return; // si el vecino ya marcó el punto en el mapa, no se lo cambiamos
    }
    const precision = Number.isFinite(p.coords.accuracy) ? Math.round(p.coords.accuracy) : 9999;
    const lejosDeSicaya = Math.hypot(p.coords.latitude - (-12.0152), p.coords.longitude - (-75.2802)) > 0.3;
    if (precision > 1000 && lejosDeSicaya) {
      // Descarta ubicaciones imprecisas de red/IP (p. ej. ISP en Lima desde PC o Wi-Fi sin GPS)
      if (!pos) {
        cuadro.style.color = "#dc2626";
        cuadro.textContent = "La red devolvió una ubicación lejana (sin GPS). Activa el GPS o toca el mapa en Sicaya.";
      }
      return;
    }
    obtuvoLectura = true;
    mostrarGuiaPermiso(false);
    if (precision < mejor) {
      mejor = precision;
      colocarPin(p.coords.latitude, p.coords.longitude, false, precision);
      mapa?.setView([p.coords.latitude, p.coords.longitude], 18);
    }
    if (desdeBoton) aviso("");
    if (precision <= 15) detener();
  };

  // Verificar estado del permiso primero para mostrar el pre-aviso correcto
  estadoPermisoGPS().then((estado) => {
    if (busquedaActual !== busquedaUbicacion) return;
    if (estado === "denied") {
      // Permiso ya bloqueado: mostrar guía de inmediato sin intentar el GPS
      restaurarBotonReubicar();
      cuadro.style.color = "#dc2626";
      cuadro.textContent = "No tienes el permiso de ubicación activado.";
      mostrarGuiaPermiso(true);
      if (desdeBoton) aviso("Sigue los pasos de abajo para activar la ubicación, luego toca el botón otra vez.");
      return;
    }

    if (estado === "prompt" && desdeBoton) {
      // Primera vez: mostrar aviso de que Chrome va a preguntar
      cuadro.style.color = "";
      cuadro.textContent = "⏳ Chrome te pedirá permiso ahora — toca PERMITIR para que podamos ubicarte.";
    }

    // Escucha el GPS; si falla en interiores, intenta con red/Wi-Fi como respaldo
    try {
      vigilante = navigator.geolocation.watchPosition(
        alRecibirPosicion,
        (e) => {
          if (busquedaActual !== busquedaUbicacion) return;
          if (vigilante !== null) {
            navigator.geolocation.clearWatch(vigilante);
            vigilante = null;
          }
          if (!obtuvoLectura && (e.code === 2 || e.code === 3)) {
            // Intento de respaldo: ubicación por red/Wi-Fi (menos precisa pero disponible en interiores)
            navigator.geolocation.getCurrentPosition(
              (p) => {
                if (busquedaActual !== busquedaUbicacion) return;
                alRecibirPosicion(p);
                detener(true);
              },
              (e2) => {
                if (busquedaActual !== busquedaUbicacion) return;
                detener(true);
                if (!obtuvoLectura) mostrarError(e2.code);
              },
              { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
            );
            return;
          }
          detener(true);
          if (!obtuvoLectura) mostrarError(e.code);
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 },
      );
    } catch {
      detener(true);
      mostrarError(2);
      return;
    }

    const miVigilante = vigilante;
    relojUbicacion = setTimeout(() => {
      if (busquedaActual === busquedaUbicacion && vigilante === miVigilante) detener();
    }, 20000);
  });
}

$("reubicar").onclick = () => {
  $("lugares").value = "";
  pos = null;
  limpiarPin();
  ubicar(true);
};

/* ---------- Paso 3: lo único que falta para enviar ---------- */

function estiloOpcion(boton, activo, color) {
  boton.style.background = activo ? color : "var(--tarjeta-boton)";
  boton.style.color = activo ? "#ffffff" : "var(--texto-boton)";
  boton.style.borderColor = color;
}

function marcarPeligro(valor) {
  enPeligro = valor;
  estiloOpcion($("peligro-si"), valor === true, "#dc2626");
  estiloOpcion($("peligro-no"), valor === false, "#14532d");
  pintarResumen();
}

function pintarResumen() {
  if (!tipo) return;
  const g = gravedadDe(enPeligro ? "critico" : tipo.gravedad);
  const caja = $("resumen");
  caja.style.background = g.color;
  caja.style.color = g.texto;
  caja.textContent = `${tipo.icono || ""} ${tipo.nombre}: ${g.sencillo}`;
}

$("peligro-si").onclick = () => marcarPeligro(true);
$("peligro-no").onclick = () => marcarPeligro(false);

$("form").onsubmit = async (e) => {
  e.preventDefault();
  if (paso !== 3 || $("enviar").disabled) return; // evita enviar por error con la tecla Enter en los pasos anteriores
  if (!tipo) return aviso("Elige qué está pasando.");
  if (enPeligro === null) return aviso("Responde si hay alguien herido o en peligro ahora.");
  aviso("");
  $("enviar").disabled = true;
  $("enviar").textContent = "Enviando reporte...";
  $("atras").disabled = true;
  $("peligro-si").disabled = true;
  $("peligro-no").disabled = true;
  $("en-vivo").disabled = true;
  try {
    reporteId = await enviarReporte({
      tipo: tipo.nombre,
      texto: "",
      foto: null,
      lat: pos ? pos.lat : null,
      lng: pos ? pos.lng : null,
      precision: pos ? pos.precision : null,
      manual: pos ? pos.manual : false,
      lugar: pos ? pos.lugar : null,
      enPeligro,
    });
    resumenEnvio = `Tu reporte de "${tipo.nombre}" llegó al serenazgo el ${new Date().toLocaleString("es-PE")}.` +
      (pos ? "" : " Se envió sin ubicación.");
    navigator.vibrate?.(200);
    $("form").hidden = true;
    $("progreso").hidden = true;
    irAExtra("foto");
    if ($("en-vivo").checked && reporteId) {
      if (navigator.geolocation) iniciarSeguimiento(reporteId);
      else {
        $("vivo-panel").hidden = false;
        $("vivo-parar").hidden = true;
        $("vivo-estado").textContent = "Este navegador no permite compartir la ubicación en vivo.";
      }
    }
  } catch (err) {
    aviso(err.message);
  } finally {
    $("enviar").disabled = false;
    $("enviar").textContent = "Enviar reporte";
    $("atras").disabled = false;
    $("peligro-si").disabled = false;
    $("peligro-no").disabled = false;
    $("en-vivo").disabled = false;
  }
};

/* ---------- Después de enviar: foto, descripción y final (todo opcional) ---------- */

function irAExtra(nombre) {
  ["extra-foto", "extra-texto", "exito"].forEach((id) => { $(id).hidden = true; });
  const destino = { foto: "extra-foto", texto: "extra-texto", fin: "exito" }[nombre];
  if (nombre === "fin") $("exito-detalle").textContent = resumenEnvio;
  $(destino).hidden = false;
  animar($(destino));
  if (typeof scrollTo === "function") scrollTo(0, 0);
}

function avisoFoto(texto) {
  $("foto-aviso").textContent = texto;
  $("foto-aviso").hidden = !texto;
}

/* Reduce la foto para que pese poco (importante con datos móviles). */
function comprimir(archivo, max = 900, calidad = 0.6) {
  return new Promise((ok, fallo) => {
    const img = new Image();
    const url = URL.createObjectURL(archivo);
    let terminado = false;
    const finalizar = (resultado, error = null) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(limite);
      URL.revokeObjectURL(url);
      if (error) fallo(error);
      else ok(resultado);
    };
    const limite = setTimeout(() => finalizar(null, new Error("La foto tardó demasiado en prepararse. Intenta con otra.")), 20000);
    img.onload = () => {
      try {
        const escala = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * escala);
        c.height = Math.round(img.height * escala);
        const contexto = c.getContext("2d");
        if (!contexto) throw new Error("No se pudo preparar la foto.");
        contexto.drawImage(img, 0, 0, c.width, c.height);
        finalizar(c.toDataURL("image/jpeg", calidad));
      } catch (err) {
        finalizar(null, err);
      }
    };
    img.onerror = () => finalizar(null, new Error("No se pudo leer la foto."));
    img.src = url;
  });
}

$("foto").onchange = async (e) => {
  const archivo = e.target.files[0];
  if (!archivo) return;
  foto = null;
  $("vista").hidden = true;
  $("foto-enviar").hidden = true;
  avisoFoto("");
  $("foto").disabled = true;
  $("tomar-foto").textContent = "Preparando foto...";
  try {
    foto = await comprimir(archivo);
    $("vista").src = foto;
    $("vista").hidden = false;
    $("foto-enviar").hidden = false;
  } catch (err) {
    foto = null;
    $("foto").value = "";
    avisoFoto(err.message);
  } finally {
    $("foto").disabled = false;
    $("tomar-foto").textContent = foto ? "Tomar otra foto" : "Tomar foto";
  }
};

$("foto-enviar").onclick = async () => {
  if (!foto) return;
  $("foto-enviar").disabled = true;
  $("foto-enviar").textContent = "Enviando foto...";
  $("foto-omitir").disabled = true;
  $("foto").disabled = true;
  try {
    await agregarDetalle(reporteId, { foto });
    irAExtra("texto");
  } catch (err) {
    avisoFoto(err.message);
  } finally {
    $("foto-enviar").disabled = false;
    $("foto-enviar").textContent = "Enviar esta foto";
    $("foto-omitir").disabled = false;
    $("foto").disabled = false;
  }
};

$("foto-omitir").onclick = () => irAExtra("texto");

$("texto-enviar").onclick = async () => {
  const texto = $("texto").value.trim();
  if (!texto) return irAExtra("fin");
  $("texto-enviar").disabled = true;
  $("texto-enviar").textContent = "Enviando...";
  $("texto-omitir").disabled = true;
  try {
    await agregarDetalle(reporteId, { texto });
    irAExtra("fin");
  } catch (err) {
    $("texto-aviso").textContent = err.message;
    $("texto-aviso").hidden = false;
  } finally {
    $("texto-enviar").disabled = false;
    $("texto-enviar").textContent = "Enviar";
    $("texto-omitir").disabled = false;
  }
};

$("texto-omitir").onclick = () => irAExtra("fin");

/* ---------- Ubicación en vivo (se apaga sola al cerrar la alerta) ---------- */

function iniciarSeguimiento(id) {
  detenerSeguimiento(false);
  const actual = { id, vigilante: null, ultimo: 0, bloqueo: null };
  seguimiento = actual;
  $("vivo-panel").hidden = false;
  $("vivo-parar").hidden = false;
  $("vivo-estado").textContent = "Compartiendo tu ubicación en vivo. Mantén esta pantalla abierta.";
  // Evita que la pantalla se apague mientras se comparte la ubicación
  navigator.wakeLock?.request("screen")
    .then((b) => { if (seguimiento === actual) actual.bloqueo = b; else b.release(); })
    .catch(() => {});
  try {
    actual.vigilante = navigator.geolocation.watchPosition(
      (p) => enviarPosicion(actual, p),
      (error) => {
        if (seguimiento !== actual) return;
        if (error.code === 1) {
          detenerSeguimiento(false);
          $("vivo-estado").textContent = "El permiso de ubicación se quitó. Dejamos de compartir tu ubicación.";
        } else {
          $("vivo-estado").textContent = "No se pudo leer tu ubicación para compartirla en vivo.";
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
  } catch {
    detenerSeguimiento(false);
    $("vivo-estado").textContent = "No se pudo iniciar la ubicación en vivo.";
  }
}

async function enviarPosicion(s, p) {
  if (seguimiento !== s || Date.now() - s.ultimo < 10000) return; // como máximo una vez cada 10 segundos
  s.ultimo = Date.now();
  try {
    await actualizarUbicacionViva(s.id, p.coords.latitude, p.coords.longitude, Math.round(p.coords.accuracy));
    if (seguimiento !== s) return;
    $("vivo-estado").textContent = `Compartiendo tu ubicación en vivo (última vez: ${new Date().toLocaleTimeString("es-PE")}). Mantén esta pantalla abierta.`;
  } catch (err) {
    if (seguimiento !== s) return;
    if (/cerrada|permiso/i.test(err.message)) detenerSeguimiento(true); // la alerta ya se cerró
    else $("vivo-estado").textContent = "No se pudo actualizar tu ubicación. Revisa tu conexión; volveremos a intentarlo.";
  }
}

function detenerSeguimiento(porCierre) {
  if (!seguimiento) return;
  if (seguimiento.vigilante !== null) navigator.geolocation.clearWatch(seguimiento.vigilante);
  seguimiento.bloqueo?.release?.();
  seguimiento = null;
  $("vivo-estado").textContent = porCierre
    ? "La alerta se cerró. Dejamos de compartir tu ubicación. Gracias."
    : "Dejaste de compartir tu ubicación.";
  $("vivo-parar").hidden = true;
}

$("vivo-parar").onclick = () => detenerSeguimiento(false);

/* ---------- Enviar otro reporte ---------- */

$("otro").onclick = async () => {
  if (seguimiento && !(await confirmar("Si envías otro reporte dejarás de compartir tu ubicación del anterior. ¿Continuar?", { si: "Continuar" }))) return;
  detenerSeguimiento(false);
  cancelarBusquedaUbicacion();
  $("form").reset();
  tipo = null;
  foto = null;
  reporteId = null;
  $("foto").value = "";
  $("texto").value = "";
  $("lugares").value = "";
  $("vista").hidden = true;
  $("foto-enviar").hidden = true;
  $("tomar-foto").textContent = "Tomar foto";
  avisoFoto("");
  $("texto-aviso").hidden = true;
  $("vivo-panel").hidden = true;
  ["extra-foto", "extra-texto", "exito"].forEach((id) => { $(id).hidden = true; });
  $("form").hidden = false;
  $("progreso").hidden = false;
  $("grupos").hidden = false;
  $("tipos").hidden = true;
  limpiarPin();
  pos = null;
  marcarPeligro(null);
  mostrarPaso(1);
  ubicar();
};

/* ---------- Lugares conocidos: elegir uno deja el punto exacto ---------- */

async function cargarLugares() {
  try {
    lugares = await lugaresFrecuentes();
  } catch {
    return; // si aún no existe la lista, el reporte funciona igual
  }
  if (!lugares.length) return;
  $("lugares").append(...lugares.map((l) => {
    const opcion = document.createElement("option");
    opcion.value = l.id;
    opcion.textContent = l.nombre;
    return opcion;
  }));
  $("lugares-caja").hidden = false;
}

$("lugares").onchange = () => {
  const lugar = lugares.find((l) => l.id === $("lugares").value);
  if (!lugar) return;
  colocarPin(lugar.lat, lugar.lng, true, null, lugar.nombre);
  mapa?.setView([lugar.lat, lugar.lng], 18);
};