import {
  usuarioActual, cerrarSesion,
  listarPendientes, contarVecinos, aprobarVecino, rechazarVecino,
  escucharReportes, despacharUnidad, resolverReporte, marcarFalsaAlarma,
  listarVecinos, suspenderVecino, reactivarVecino, designarRespondedor, quitarRespondedor, restablecerClave, lugaresFrecuentes, agregarLugar, quitarLugar,
} from "./backend.js";
import { gravedadDe } from "./gravedad.js";
import { confirmar, avisar } from "./dialogo.js";
import { urlPunto, urlRuta, iniciarOrigen, agregarCapasMapa } from "./mapas.js";

const $ = (id) => document.getElementById(id);
const yo = await usuarioActual();

// Estado del mapa, el sonido y los avisos (se declara antes de usarse)
let mapa = null;
let mapaAjustado = false;
const marcadores = new Map();
const vivos = new Map(); // ubicación en vivo de quien reportó
let puntoLugar = null;  // punto que el operador tocó en el mapa para registrar un lugar
let marcaLugar = null;
let audio = null;
let sonidoActivo = false;
const conocidas = new Set();
let primeraCarga = true;
const tituloBase = document.title;
let parpadeo = null;

if (!yo || yo.rol !== "admin") {
  location.replace("ingresar.html");
} else {
  iniciarOrigen();
  $("operador").textContent = yo.nombre;
  $("salir").onclick = async () => {
    if (!(await confirmar("¿Cerrar sesión? La próxima vez tendrás que escribir tu contraseña otra vez.", { si: "Sí, salir" }))) return;
    await cerrarSesion();
    location.replace("ingresar.html");
  };
  pintar();
  iniciarMapa();
  $("sonido").onclick = alternarSonido;
  escucharReportes(pintarAlertas);
  $("visor-cerrar").onclick = () => $("visor").close();
  $("visor").onclick = (e) => { if (e.target.id === "visor") $("visor").close(); };
}

function boton(texto, clases, alHacerClic) {
  const b = document.createElement("button");
  b.textContent = texto;
  b.className = "rounded-lg px-4 py-2 text-sm font-semibold " + clases;
  b.onclick = alHacerClic;
  return b;
}

function tarjeta(v) {
  const li = document.createElement("li");
  li.className = "rounded-xl bg-[#13241b] border border-[#1f3a2b] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between";

  const datos = document.createElement("div");
  const nombre = document.createElement("p");
  nombre.className = "titulo text-lg font-bold";
  nombre.textContent = v.nombre;
  const detalle = document.createElement("p");
  detalle.className = "text-sm text-green-100/80";
  detalle.textContent = `DNI ${v.dni}, celular ${v.celular}, sector ${v.sector || "sin indicar"}`;
  datos.append(nombre, detalle);
  if (v.tutor_nombre) {
    const menor = document.createElement("p");
    menor.className = "mt-1 text-sm font-semibold text-[var(--maiz)]";
    menor.textContent = `Menor de edad. Llamar al adulto responsable: ${v.tutor_nombre}, celular ${v.tutor_celular}`;
    datos.append(menor);
  }

  const acciones = document.createElement("div");
  acciones.className = "flex gap-2";
  acciones.append(
    boton("Aprobar", "bg-[var(--verde-vivo)] text-[var(--suelo)] hover:brightness-110", async () => {
      await aprobarVecino(v.id);
      pintar();
    }),
    boton("Rechazar", "border border-green-200/50 hover:bg-white/10", async () => {
      await rechazarVecino(v.id);
      pintar();
    }),
  );

  li.append(datos, acciones);
  return li;
}

async function pintar() {
  const pendientes = await listarPendientes();
  const { aprobados } = await contarVecinos();
  $("n-pendientes").textContent = pendientes.length;
  $("n-aprobados").textContent = aprobados;
  $("lista").replaceChildren(...pendientes.map(tarjeta));
  $("vacio").hidden = pendientes.length > 0;
  const vecinos = await listarVecinos();
  $("vecinos").replaceChildren(...vecinos.map(tarjetaGestion));
  await pintarLugares();
}

function tarjetaGestion(v) {
  const suspendido = v.estado === "suspendido";
  const li = document.createElement("li");
  li.className = "rounded-xl bg-[#13241b] border border-[#1f3a2b] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between";

  const datos = document.createElement("div");
  const nombre = document.createElement("p");
  nombre.className = "titulo text-lg font-bold";
  nombre.textContent = v.nombre + (v.rol === "respondedor" ? " (red comunitaria)" : "") + (suspendido ? " (suspendido)" : "");
  const detalle = document.createElement("p");
  detalle.className = "text-sm text-green-100/80";
  detalle.textContent = `DNI ${v.dni}, celular ${v.celular}`;
  datos.append(nombre, detalle);

  const acciones = document.createElement("div");
  acciones.className = "flex flex-wrap gap-2";
  acciones.append(boton("Restablecer contraseña", "border border-green-200/50 hover:bg-white/10", () => restablecer(v)));
  if (!suspendido) {
    const esResp = v.rol === "respondedor";
    acciones.append(boton(
      esResp ? "Quitar de la red" : "Sumar a la red comunitaria",
      esResp ? "border border-[var(--maiz)] text-[var(--maiz)] hover:bg-white/10" : "bg-[var(--maiz)] text-[var(--suelo)] hover:brightness-105",
      async () => { await (esResp ? quitarRespondedor(v.id) : designarRespondedor(v.id)); pintar(); },
    ));
  }
  acciones.append(suspendido
    ? boton("Reactivar", "bg-[var(--verde-vivo)] text-[var(--suelo)] hover:brightness-110", async () => { await reactivarVecino(v.id); pintar(); })
    : boton("Suspender acceso", "border border-green-200/50 hover:bg-white/10", async () => { await suspenderVecino(v.id); pintar(); }));
  li.append(datos, acciones);
  return li;
}

/* ---------- Alertas en vivo ---------- */

// Rojo = nueva (urgente), maíz = en proceso, verde = resuelta
function estilo(estado) {
  if (estado === "en_proceso") return { texto: "En proceso", badge: "bg-[var(--maiz)] text-[var(--suelo)]", borde: "border-l-[var(--maiz)]" };
  if (estado === "falsa_alarma") return { texto: "Falsa alarma", badge: "bg-slate-500 text-white", borde: "border-l-slate-500" };
  if (estado === "resuelto") return { texto: "Resuelta", badge: "bg-[var(--verde-vivo)] text-[var(--suelo)]", borde: "border-l-[var(--verde-vivo)]" };
  return { texto: "Nueva", badge: "bg-[var(--rojo)] text-white", borde: "border-l-[var(--rojo)]" };
}

function cuando(iso) {
  return new Date(iso).toLocaleString("es-PE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function abrirVisor(src) {
  $("visor-img").src = src;
  $("visor").showModal();
}

function tarjetaAlerta(r) {
  const e = estilo(r.estado);
  const li = document.createElement("li");
  const g = gravedadDe(r.gravedad);
  li.className = "rounded-xl bg-[#13241b] border border-[#1f3a2b] border-l-8 p-4 flex flex-col gap-3";
  li.style.borderLeftColor = g.color;

  // 1. Cabecera: título + autor a la izquierda, insignias resaltadas a la derecha
  const cabecera = document.createElement("div");
  cabecera.className = "flex flex-wrap items-start justify-between gap-3";
  const titular = document.createElement("div");
  titular.className = "flex flex-col gap-1";
  const tipo = document.createElement("p");
  tipo.className = "titulo text-xl font-extrabold leading-tight";
  tipo.textContent = r.tipo;
  const quien = document.createElement("p");
  quien.className = "text-sm text-green-100/80";
  quien.textContent = `Reportó ${r.usuarioNombre} · ${cuando(r.creadoEn)}`;
  titular.append(tipo, quien);

  const insignias = document.createElement("div");
  insignias.className = "flex flex-wrap items-center justify-end gap-2";
  const nivel = document.createElement("span");
  nivel.className = "rounded-full px-3 py-1 text-xs font-bold tracking-wide";
  nivel.style.background = g.color;
  nivel.style.color = g.texto;
  nivel.textContent = g.nombre.toUpperCase();
  insignias.append(nivel);
  if (r.enPeligro) {
    const peligro = document.createElement("span");
    peligro.className = "rounded-full px-3 py-1 text-xs font-bold tracking-wide";
    peligro.style.background = "#ffffff";
    peligro.style.color = "#b91c1c";
    peligro.textContent = "PERSONA EN PELIGRO";
    insignias.append(peligro);
  }
  const badge = document.createElement("span");
  badge.className = `rounded-full px-3 py-1 text-xs font-bold ${e.badge}`;
  badge.textContent = e.texto;
  insignias.append(badge);
  cabecera.append(titular, insignias);
  li.append(cabecera);

  // 2. Detalle del vecino y lugar destacado
  if (r.lugar || r.texto || r.ultimoCambioPor) {
    const detalleCaja = document.createElement("div");
    detalleCaja.className = "rounded-lg border border-[#1f3a2b] bg-[var(--suelo)] p-3 flex flex-col gap-1 text-sm";
    if (r.lugar) {
      const sitio = document.createElement("p");
      sitio.className = "font-bold text-[var(--maiz)]";
      sitio.textContent = `Lugar: ${r.lugar}`;
      detalleCaja.append(sitio);
    }
    if (r.texto) {
      const texto = document.createElement("p");
      texto.className = "font-semibold text-white";
      texto.textContent = `"${r.texto}"`;
      detalleCaja.append(texto);
    }
    if (r.ultimoCambioPor) {
      const accion = document.createElement("p");
      accion.className = "text-xs text-green-100/80";
      accion.textContent = `Última acción: ${e.texto.toLowerCase()} por ${r.ultimoCambioPor} (${cuando(r.ultimoCambioEn)})`;
      detalleCaja.append(accion);
    }
    li.append(detalleCaja);
  }

  // 3. Bloque central: ubicación (con botones claros) + foto grande contenida en su recuadro
  const cuerpo = document.createElement("div");
  cuerpo.className = r.foto ? "grid gap-3 md:grid-cols-2" : "flex flex-col gap-3";

  const lugar = document.createElement("div");
  lugar.className = "rounded-lg border border-[#1f3a2b] bg-[var(--suelo)] p-3 flex flex-col justify-between gap-3 text-sm";
  if (r.lat != null && r.lng != null) {
    const infoUbicacion = document.createElement("div");
    infoUbicacion.className = "flex flex-col gap-1";
    const etiqueta = document.createElement("p");
    etiqueta.className = "text-xs font-bold tracking-wide text-[var(--maiz)]";
    etiqueta.textContent = "UBICACIÓN COMPARTIDA";
    const imprecisa = !r.ubicacionManual && r.precisionM && r.precisionM > 100;
    const detalle = document.createElement("p");
    detalle.className = imprecisa ? "font-semibold text-red-300" : "font-semibold text-green-100";
    detalle.textContent = textoPrecision(r) + (imprecisa ? " (aproximada: confirma por teléfono)" : "");
    const coordenadas = document.createElement("p");
    coordenadas.className = "text-xs text-green-100/70";
    coordenadas.textContent = `Coordenadas: ${Number(r.lat).toFixed(6)}, ${Number(r.lng).toFixed(6)}`;
    infoUbicacion.append(etiqueta, detalle, coordenadas);

    const filaMapa = document.createElement("div");
    filaMapa.className = "flex flex-col gap-2";
    const btnMapa = document.createElement("button");
    btnMapa.type = "button";
    btnMapa.textContent = "Ver en el mapa de arriba";
    btnMapa.className = "w-full rounded-lg px-4 py-3 text-base font-bold bg-[var(--maiz)] text-[var(--suelo)] hover:brightness-105";
    btnMapa.onclick = () => enfocarEnMapa(r);
    const filaGoogle = document.createElement("div");
    filaGoogle.className = "grid grid-cols-2 gap-2";
    const enlace = document.createElement("a");
    enlace.href = urlPunto(r.lat, r.lng);
    enlace.target = "_blank";
    enlace.rel = "noopener";
    enlace.className = "w-full rounded-lg border border-[var(--maiz)] px-4 py-3 text-center text-sm font-bold text-[var(--maiz)] hover:bg-white/10";
    enlace.textContent = "Abrir en Google Maps";
    const ruta = document.createElement("a");
    ruta.href = urlRuta(r.lat, r.lng);
    ruta.target = "_blank";
    ruta.rel = "noopener";
    ruta.className = "w-full rounded-lg bg-[var(--verde)] px-4 py-3 text-center text-sm font-bold text-white hover:brightness-110";
    ruta.textContent = "Cómo llegar";
    ruta.onclick = () => { ruta.href = urlRuta(r.lat, r.lng); };
    filaGoogle.append(ruta, enlace);
    filaMapa.append(btnMapa, filaGoogle);
    lugar.append(infoUbicacion, filaMapa);
  } else {
    const sin = document.createElement("p");
    sin.className = "font-semibold text-red-300";
    sin.textContent = "Se envió sin ubicación: llama al vecino para saber dónde es.";
    lugar.append(sin);
  }

  if (r.vivo && (r.estado === "nuevo" || r.estado === "en_proceso")) {
    const seg = Math.max(0, Math.round((Date.now() - new Date(r.vivo.actualizadoEn)) / 1000));
    const activo = seg < 60;
    const filaVivo = document.createElement("div");
    filaVivo.className = "flex flex-wrap items-center justify-between gap-2 border-t border-[#1f3a2b] pt-2 text-xs";
    const estadoVivo = document.createElement("p");
    estadoVivo.className = activo ? "font-semibold text-sky-300" : "font-semibold text-red-300";
    estadoVivo.textContent = activo
      ? `En vivo: actualizado hace ${seg} s`
      : `Sin señal en vivo hace ${Math.round(seg / 60)} min`;
    filaVivo.append(estadoVivo, boton("Ver al vecino en el mapa", "border border-sky-300 text-sky-300 hover:bg-white/10", () => enfocarVivo(r)));
    lugar.append(filaVivo);
  }

  cuerpo.append(lugar);

  if (r.foto) {
    const ver = document.createElement("button");
    ver.type = "button";
    ver.className = "w-full overflow-hidden rounded-lg border border-[#1f3a2b] bg-[var(--suelo)] p-2 flex flex-col gap-2 text-left hover:brightness-110";
    ver.setAttribute("aria-label", "Ver foto en grande");
    const mini = document.createElement("img");
    mini.src = r.foto;
    mini.alt = "Foto enviada por el vecino";
    mini.className = "w-full object-contain rounded bg-black/25";
    mini.style.height = "14rem";
    mini.loading = "lazy";
    mini.decoding = "async";
    const pieFoto = document.createElement("span");
    pieFoto.className = "text-xs font-semibold text-[var(--maiz)]";
    pieFoto.textContent = "Evidencia adjunta · Toca la imagen para ampliar";
    ver.append(mini, pieFoto);
    ver.onclick = () => abrirVisor(r.foto);
    cuerpo.append(ver);
  }
  li.append(cuerpo);

  const activos = (r.respuestas || []).filter((x) => x.estado !== "cancelado");
  if (activos.length && (r.estado === "nuevo" || r.estado === "en_proceso")) {
    const red = document.createElement("p");
    red.className = "text-sm font-semibold text-[var(--verde-vivo)]";
    red.textContent = "Red comunitaria: " + activos
      .map((x) => `${x.usuario_nombre} (${x.estado === "llegue" ? "llegó" : "en camino"}${x.usuario_celular ? ", " + x.usuario_celular : ""})`)
      .join("; ");
    li.append(red);
  }

  // 4. Pie: contacto rápido y acciones de gestión ordenadas y discretas
  if (r.estado === "nuevo" || r.estado === "en_proceso") {
    const pie = document.createElement("div");
    pie.className = "flex flex-wrap items-center justify-between gap-3 border-t border-[#1f3a2b] pt-3";

    const contacto = document.createElement("div");
    contacto.className = "flex flex-wrap items-center gap-2 text-xs";
    if (r.usuarioCelular) {
      const llamar = document.createElement("a");
      llamar.href = `tel:${r.usuarioCelular}`;
      llamar.className = "rounded-lg border border-green-200/50 px-3 py-1.5 font-semibold hover:bg-white/10";
      llamar.textContent = `Llamar: ${r.usuarioCelular}`;
      contacto.append(llamar);
    }
    const compartir = document.createElement("a");
    compartir.href = textoWhatsApp(r);
    compartir.target = "_blank";
    compartir.rel = "noopener";
    compartir.className = "rounded-lg bg-[#25D366] px-3 py-1.5 font-semibold text-[var(--suelo)] hover:brightness-110";
    compartir.textContent = "WhatsApp";
    contacto.append(compartir);

    const acciones = document.createElement("div");
    acciones.className = "flex flex-wrap gap-2 text-xs";
    if (r.estado === "nuevo") {
      acciones.append(boton("Despachar unidad", "border border-[var(--maiz)] text-[var(--maiz)] hover:bg-white/10", () => despacharUnidad(r.id)));
    }
    acciones.append(
      boton("Marcar resuelta", "bg-[var(--verde-vivo)] text-[var(--suelo)] hover:brightness-110", () => resolverReporte(r.id)),
      boton("Falsa alarma", "border border-green-200/50 text-green-100/80 hover:bg-white/10", () => marcarFalsaAlarma(r.id)),
    );
    pie.append(contacto, acciones);
    li.append(pie);
  }
  return li;
}

function pintarAlertas(lista) {
  const orden = { nuevo: 0, en_proceso: 1, resuelto: 2, falsa_alarma: 3 };
  const ordenadas = [...lista].sort((a, b) => orden[a.estado] - orden[b.estado] || gravedadDe(a.gravedad).rango - gravedadDe(b.gravedad).rango || b.creadoEn.localeCompare(a.creadoEn));
  $("n-nuevas").textContent = lista.filter((r) => r.estado === "nuevo").length;
  $("n-proceso").textContent = lista.filter((r) => r.estado === "en_proceso").length;
  $("n-resueltas").textContent = lista.filter((r) => r.estado === "resuelto").length;
  $("alertas").replaceChildren(...ordenadas.map(tarjetaAlerta));
  $("sin-alertas").hidden = lista.length > 0;
  actualizarMapa(lista);
  avisarNuevas(lista);
}

/* ---------- Mapa en vivo ---------- */

function iniciarMapa() {
  if (typeof L === "undefined") {
    $("mapa").textContent = "No se pudo cargar el mapa. Revisa tu conexión a internet.";
    return;
  }
  // Centro: plaza de Sicaya. Se ajusta solo cuando hay alertas abiertas.
  mapa = L.map("mapa").setView([-12.0152, -75.2802], 15);
  agregarCapasMapa(L, mapa, { defecto: "satelite" });
  mapa.on("click", elegirPuntoLugar);
}

function colorMapa(r) {
  if (r.estado === "nuevo" || r.estado === "en_proceso") return gravedadDe(r.gravedad).color;
  return r.estado === "resuelto" ? "#22c55e" : "#64748b";
}

function colorEstado(estado) {
  return { nuevo: "#dc2626", en_proceso: "#facc15", resuelto: "#22c55e", falsa_alarma: "#64748b" }[estado] || "#64748b";
}

function textoPrecision(r) {
  if (r.ubicacionManual) return "Punto marcado a mano por el vecino";
  if (r.precisionM) return `GPS con precisión de ±${Math.round(r.precisionM)} m`;
  return "Precisión no registrada";
}

function enfocarEnMapa(r) {
  if (!mapa || r.lat == null || r.lng == null) return;
  $("mapa").scrollIntoView({ behavior: "smooth", block: "center" });
  mapa.flyTo([r.lat, r.lng], 18);
  marcadores.get(r.id)?.openPopup();
}

function actualizarMapa(lista) {
  if (!mapa) return;
  const vigentes = new Set();
  const abiertas = [];
  lista.filter((r) => r.lat != null && r.lng != null).forEach((r) => {
    vigentes.add(r.id);
    const abierta = r.estado === "nuevo" || r.estado === "en_proceso";
    let m = marcadores.get(r.id);
    if (!m) {
      m = L.circleMarker([r.lat, r.lng], { radius: 13, weight: 4 }).addTo(mapa);
      m.circulo = null;
      marcadores.set(r.id, m);
    }
    m.setLatLng([r.lat, r.lng]);
    m.setRadius(abierta ? 13 : 8);
    m.setStyle({ color: "#ffffff", fillColor: colorMapa(r), fillOpacity: abierta ? 1 : 0.35, opacity: abierta ? 1 : 0.4 });
    m.bindPopup(`<strong>${r.tipo}</strong><br>Gravedad: ${gravedadDe(r.gravedad).nombre}<br>${cuando(r.creadoEn)}<br>${estilo(r.estado).texto}<br>${textoPrecision(r)}`);
    // Círculo con el margen de error del GPS (solo en alertas abiertas)
    const radio = abierta && !r.ubicacionManual && r.precisionM ? Math.min(r.precisionM, 3000) : 0;
    if (radio && !m.circulo) {
      m.circulo = L.circle([r.lat, r.lng], { radius: radio, color: colorMapa(r), weight: 1, fillOpacity: 0.12, interactive: false }).addTo(mapa);
    } else if (radio) {
      m.circulo.setLatLng([r.lat, r.lng]);
      m.circulo.setRadius(radio);
    } else if (m.circulo) {
      m.circulo.remove();
      m.circulo = null;
    }
    if (abierta) abiertas.push([r.lat, r.lng]);
  });
  // Ubicación en vivo de quien reportó (punto celeste)
  const vivosVigentes = new Set();
  lista.forEach((r) => {
    if (!r.vivo || (r.estado !== "nuevo" && r.estado !== "en_proceso")) return;
    vivosVigentes.add(r.id);
    let v = vivos.get(r.id);
    if (!v) {
      v = L.circleMarker([r.vivo.lat, r.vivo.lng], { radius: 9, weight: 3, color: "#ffffff", fillColor: "#0ea5e9", fillOpacity: 1 }).addTo(mapa);
      vivos.set(r.id, v);
    }
    v.setLatLng([r.vivo.lat, r.vivo.lng]);
    v.bindPopup(`<strong>Vecino (en vivo)</strong><br>${r.tipo}`);
  });
  vivos.forEach((v, id) => {
    if (!vivosVigentes.has(id)) {
      v.remove();
      vivos.delete(id);
    }
  });

  marcadores.forEach((m, id) => {
    if (!vigentes.has(id)) {
      m.circulo?.remove();
      m.remove();
      marcadores.delete(id);
    }
  });
  if (!mapaAjustado && abiertas.length) {
    if (abiertas.length === 1) mapa.setView(abiertas[0], 17);
    else mapa.fitBounds(abiertas, { padding: [40, 40], maxZoom: 17 });
    mapaAjustado = true;
  }
}

/* ---------- Sonido y avisos de alertas nuevas ---------- */

function alternarSonido() {
  const boton = $("sonido");
  if (!sonidoActivo) {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    sonidoActivo = true;
    boton.textContent = "Sonido activado";
    boton.className = "rounded-lg border border-green-200/60 px-3 py-1.5 text-sm font-semibold text-white";
    sonar();
  } else {
    sonidoActivo = false;
    boton.textContent = "Activar sonido";
    boton.className = "rounded-lg bg-[var(--maiz)] px-3 py-1.5 text-sm font-semibold text-[var(--suelo)]";
  }
}

function sonar() {
  if (!sonidoActivo || !audio) return;
  const t = audio.currentTime;
  [0, 0.28, 0.56].forEach((retraso, i) => {
    const onda = audio.createOscillator();
    const volumen = audio.createGain();
    onda.type = "square";
    onda.frequency.value = i % 2 ? 880 : 660;
    volumen.gain.setValueAtTime(0.0001, t + retraso);
    volumen.gain.exponentialRampToValueAtTime(0.25, t + retraso + 0.02);
    volumen.gain.exponentialRampToValueAtTime(0.0001, t + retraso + 0.24);
    onda.connect(volumen).connect(audio.destination);
    onda.start(t + retraso);
    onda.stop(t + retraso + 0.26);
  });
}

function mostrarAviso(texto) {
  const caja = $("aviso-alerta");
  caja.textContent = texto;
  caja.hidden = false;
  setTimeout(() => { caja.hidden = true; }, 8000);
}

function parpadearTitulo(cantidad) {
  if (!document.hidden) return;
  clearInterval(parpadeo);
  let encendido = false;
  parpadeo = setInterval(() => {
    document.title = encendido ? tituloBase : `(${cantidad}) NUEVA ALERTA`;
    encendido = !encendido;
  }, 1000);
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    clearInterval(parpadeo);
    document.title = tituloBase;
  }
});

function avisarNuevas(lista) {
  const nuevas = lista.filter((r) => r.estado === "nuevo" && !conocidas.has(r.id));
  lista.forEach((r) => conocidas.add(r.id));
  if (primeraCarga) { // al abrir el panel no suena por las alertas que ya estaban
    primeraCarga = false;
    return;
  }
  if (!nuevas.length) return;
  const r = nuevas[0];
  mostrarAviso(`Nueva alerta: ${r.tipo}` + (nuevas.length > 1 ? ` (y ${nuevas.length - 1} más)` : ""));
  sonar();
  parpadearTitulo(nuevas.length);
  if (mapa && r.lat != null && r.lng != null) mapa.flyTo([r.lat, r.lng], 17);
}

/* ---------- Compartir una alerta por WhatsApp (sin datos personales del vecino) ---------- */

function textoWhatsApp(r) {
  const detalle = r.texto ? `\n${r.texto}` : "";
  const lugar = r.lat != null ? `\nUbicación: ${urlPunto(r.lat, r.lng)}` : "";
  const sitio = r.lugar ? `\nLugar: ${r.lugar}` : "";
  const mensaje = `ALERTA ${r.tipo.toUpperCase()} (${cuando(r.creadoEn)})${sitio}${detalle}${lugar}`;
  return `https://wa.me/?text=${encodeURIComponent(mensaje)}`;
}

function enfocarVivo(r) {
  if (!mapa || !r.vivo) return;
  $("mapa").scrollIntoView({ behavior: "smooth", block: "center" });
  mapa.flyTo([r.vivo.lat, r.vivo.lng], 18);
  vivos.get(r.id)?.openPopup();
}

/* ---------- Restablecer la contraseña de un vecino ---------- */

async function restablecer(v) {
  if (!(await confirmar(`¿Restablecer la contraseña de ${v.nombre}? La contraseña actual dejará de funcionar.`, { si: "Sí, restablecer" }))) return;
  try {
    const clave = await restablecerClave(v.id);
    $("dlg-nombre").textContent = `${v.nombre}, DNI ${v.dni}, celular ${v.celular}`;
    $("dlg-valor").textContent = clave;
    $("dlg-copiar").onclick = () => navigator.clipboard?.writeText(clave);
    $("dlg-cerrar").onclick = () => {
      $("dlg-valor").textContent = ""; // la contraseña no se vuelve a mostrar
      $("dlg-clave").close();
    };
    $("dlg-clave").showModal();
  } catch (err) {
    await avisar(err.message);
  }
}

/* ---------- Lugares conocidos: el serenazgo los registra una vez ---------- */

function elegirPuntoLugar(e) {
  puntoLugar = { lat: e.latlng.lat, lng: e.latlng.lng };
  marcaLugar?.remove();
  marcaLugar = L.circleMarker([puntoLugar.lat, puntoLugar.lng], { radius: 10, weight: 3, color: "#ffffff", fillColor: "#a855f7", fillOpacity: 1 }).addTo(mapa);
  $("lugar-punto").textContent = `Punto elegido en el mapa: ${puntoLugar.lat.toFixed(6)}, ${puntoLugar.lng.toFixed(6)}`;
}

// Entiende coordenadas pegadas desde Google Maps, por ejemplo: -12.015200, -75.280200
function leerCoordenadas(texto) {
  const m = texto.match(/(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

async function pintarLugares() {
  let lista = [];
  try {
    lista = await lugaresFrecuentes();
  } catch {
    $("lugares-lista").textContent = "Falta ejecutar mejoras_9.sql en Supabase para usar los lugares conocidos.";
    return;
  }
  $("lugares-lista").replaceChildren(...lista.map(tarjetaLugar));
}

function tarjetaLugar(l) {
  const li = document.createElement("li");
  li.className = "flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#13241b] border border-[#1f3a2b] p-3";
  const datos = document.createElement("div");
  const nombre = document.createElement("p");
  nombre.className = "font-semibold";
  nombre.textContent = l.nombre;
  const coordenadas = document.createElement("p");
  coordenadas.className = "text-xs text-green-100/70";
  coordenadas.textContent = `${Number(l.lat).toFixed(6)}, ${Number(l.lng).toFixed(6)}`;
  datos.append(nombre, coordenadas);
  const acciones = document.createElement("div");
  acciones.className = "flex gap-2";
  acciones.append(
    boton("Ver en el mapa", "border border-green-200/50 hover:bg-white/10", () => {
      $("mapa").scrollIntoView({ behavior: "smooth", block: "center" });
      mapa?.flyTo([l.lat, l.lng], 18);
    }),
    boton("Quitar", "border border-green-200/50 hover:bg-white/10", async () => {
      if (!(await confirmar(`¿Quitar "${l.nombre}" de la lista? Los reportes que ya lo usaron no se borran.`, { si: "Sí, quitar" }))) return;
      try {
        await quitarLugar(l.id);
        await pintarLugares();
      } catch (err) {
        await avisar(err.message);
      }
    }),
  );
  li.append(datos, acciones);
  return li;
}

$("lugar-guardar").onclick = async () => {
  const nombre = $("lugar-nombre").value.trim();
  const escritas = $("lugar-coords").value.trim();
  const delTexto = escritas ? leerCoordenadas(escritas) : null;
  if (escritas && !delTexto) {
    return avisar("No entendí las coordenadas. Cópialas de Google Maps, por ejemplo: -12.015200, -75.280200");
  }
  const punto = delTexto || puntoLugar;
  if (!nombre) return avisar("Escribe el nombre del lugar.");
  if (!punto) return avisar("Toca en el mapa de arriba donde está el lugar, o pega sus coordenadas.");
  try {
    await agregarLugar({ nombre, lat: punto.lat, lng: punto.lng });
    $("lugar-nombre").value = "";
    $("lugar-coords").value = "";
    marcaLugar?.remove();
    marcaLugar = null;
    puntoLugar = null;
    $("lugar-punto").textContent = "Lugar guardado. Ya pueden elegirlo los vecinos.";
    await pintarLugares();
  } catch (err) {
    await avisar(err.message);
  }
};