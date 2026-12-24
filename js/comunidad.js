import { usuarioActual, cerrarSesion, alertasComunidad, responderAlerta } from "./backend.js";
import { alternarSonido, sonar, notificarEnTelefono } from "./alarma.js";
import { gravedadDe } from "./gravedad.js";
import { confirmar } from "./dialogo.js";
import { urlPunto, urlRuta, iniciarOrigen, agregarCapasMapa } from "./mapas.js";

const $ = (id) => document.getElementById(id);
const yo = await usuarioActual();

let mapa = null;
let ajustado = false;
const marcadores = new Map();
const conocidas = new Set();
let primeraCarga = true;

if (!yo) {
  location.replace("ingresar.html");
} else if (yo.debeCambiarClave) {
  location.replace("cambiar-clave.html");
} else if (yo.rol !== "respondedor" && yo.rol !== "subadmin" && yo.rol !== "admin") {
  location.replace("reporte.html");
} else {
  iniciar();
}

function actualizarBotonSonido(activo) {
  const boton = $("sonido");
  const banner = $("activar-alarma-banner");
  boton.textContent = activo ? "Sonido activado" : "Activar sonido";
  boton.className = activo
    ? "rounded-lg border border-green-200/60 px-3 py-1.5 text-sm font-semibold text-white"
    : "rounded-lg bg-[var(--maiz)] px-3 py-1.5 text-sm font-semibold text-[var(--suelo)]";
  if (banner) banner.hidden = activo;
}

async function pulsarSonido() {
  const activo = await alternarSonido();
  actualizarBotonSonido(activo);
}

function iniciar() {
  iniciarOrigen();
  $("nombre").textContent = yo.nombre;
  if (yo.rol === "admin" || yo.rol === "subadmin") {
    $("panel-link").hidden = false;
  }
  $("salir").onclick = async () => {
    if (!(await confirmar("¿Cerrar sesión? La próxima vez tendrás que escribir tu contraseña otra vez.", { si: "Sí, salir" }))) return;
    await cerrarSesion();
    location.replace("ingresar.html");
  };
  $("sonido").onclick = pulsarSonido;
  $("activar-alarma-banner").onclick = pulsarSonido;
  $("visor-cerrar").onclick = () => $("visor").close();
  $("visor").onclick = (e) => { if (e.target.id === "visor") $("visor").close(); };
  iniciarMapa();
  cargar();
  setInterval(cargar, 10000); // se actualiza sola cada 10 segundos
}

async function cargar() {
  try {
    const lista = await alertasComunidad();
    $("error").hidden = true;
    pintar(lista);
    avisarNuevas(lista);
  } catch (err) {
    $("error").textContent = err.message;
    $("error").hidden = false;
  }
}

async function responder(id, estado) {
  try {
    await responderAlerta(id, estado);
    await cargar();
  } catch (err) {
    $("error").textContent = err.message;
    $("error").hidden = false;
  }
}

function haceCuanto(iso) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  return `hace ${Math.floor(min / 60)} h`;
}

function estiloEstado(estado) {
  if (estado === "en_proceso") return { texto: "En proceso", badge: "bg-[var(--maiz)] text-[var(--suelo)]" };
  return { texto: "Nueva", badge: "bg-[var(--rojo)] text-white" };
}

function textoPrecision(r) {
  if (r.ubicacionManual) return "Punto marcado a mano por el vecino";
  if (r.precisionM) return `GPS con precisión de ±${Math.round(r.precisionM)} m`;
  return "Ubicación del incidente";
}

function abrirVisor(src) {
  $("visor-img").src = src;
  $("visor").showModal();
}

function enfocarEnMapa(r) {
  if (!mapa || r.lat == null || r.lng == null) return;
  $("mapa").scrollIntoView({ behavior: "smooth", block: "center" });
  mapa.flyTo([r.lat, r.lng], 18);
  marcadores.get(r.id)?.openPopup();
}

function boton(texto, clases, alHacerClic) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = texto;
  b.className = "rounded-lg px-4 py-2.5 text-sm font-semibold " + clases;
  b.onclick = alHacerClic;
  return b;
}

function tarjeta(r) {
  const li = document.createElement("li");
  const g = gravedadDe(r.gravedad);
  const est = estiloEstado(r.estado);
  li.className = "flex flex-col gap-3 rounded-xl border border-[#1f3a2b] border-l-8 bg-[#13241b] p-4";
  li.style.borderLeftColor = g.color;

  // 1. Cabecera: tipo + tiempo a la izquierda, insignias a la derecha
  const cabecera = document.createElement("div");
  cabecera.className = "flex flex-wrap items-start justify-between gap-3";
  const titular = document.createElement("div");
  titular.className = "flex flex-col gap-1";
  const tipo = document.createElement("p");
  tipo.className = "titulo text-xl font-extrabold leading-tight";
  tipo.textContent = r.tipo;
  const cuando = document.createElement("span");
  cuando.className = "text-sm text-green-100/80";
  cuando.textContent = `Reportado ${haceCuanto(r.creadoEn)}`;
  titular.append(tipo, cuando);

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
  badge.className = `rounded-full px-3 py-1 text-xs font-bold ${est.badge}`;
  badge.textContent = est.texto;
  insignias.append(badge);
  cabecera.append(titular, insignias);
  li.append(cabecera);

  // 2. Detalle del incidente y lugar (si existe)
  if (r.lugar || r.texto) {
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
    li.append(detalleCaja);
  }

  // 3. Ubicación con botones claros + foto (si está disponible)
  if ((r.lat != null && r.lng != null) || r.foto) {
    const cuerpo = document.createElement("div");
    cuerpo.className = r.foto && r.lat != null ? "grid gap-3 md:grid-cols-2" : "flex flex-col gap-3";

    if (r.lat != null && r.lng != null) {
      const lugar = document.createElement("div");
      lugar.className = "rounded-lg border border-[#1f3a2b] bg-[var(--suelo)] p-3 flex flex-col justify-between gap-3 text-sm";

      const info = document.createElement("div");
      info.className = "flex flex-col gap-1";
      const etiqueta = document.createElement("p");
      etiqueta.className = "text-xs font-bold tracking-wide text-[var(--maiz)]";
      etiqueta.textContent = "UBICACIÓN COMPARTIDA";
      const imprecisa = !r.ubicacionManual && r.precisionM && r.precisionM > 100;
      const detalle = document.createElement("p");
      detalle.className = imprecisa ? "font-semibold text-red-300" : "font-semibold text-green-100";
      detalle.textContent = textoPrecision(r) + (imprecisa ? " (aproximada)" : "");
      const coordenadas = document.createElement("p");
      coordenadas.className = "text-xs text-green-100/70";
      coordenadas.textContent = `Coordenadas: ${Number(r.lat).toFixed(6)}, ${Number(r.lng).toFixed(6)}`;
      info.append(etiqueta, detalle, coordenadas);

      const filaMapa = document.createElement("div");
      filaMapa.className = "flex flex-col gap-2";
      const btnMapa = document.createElement("button");
      btnMapa.type = "button";
      btnMapa.textContent = "Ver en el mapa de arriba";
      btnMapa.className = "w-full rounded-lg px-4 py-3 text-base font-bold bg-[var(--maiz)] text-[var(--suelo)] hover:brightness-105";
      btnMapa.onclick = () => enfocarEnMapa(r);

      const filaGoogle = document.createElement("div");
      filaGoogle.className = "grid grid-cols-2 gap-2";
      const ruta = document.createElement("a");
      ruta.href = urlRuta(r.lat, r.lng);
      ruta.target = "_blank";
      ruta.rel = "noopener";
      ruta.className = "w-full rounded-lg bg-[var(--verde)] px-4 py-3 text-center text-sm font-bold text-white hover:brightness-110";
      ruta.textContent = "Cómo llegar";
      ruta.onclick = () => { ruta.href = urlRuta(r.lat, r.lng); };

      const enlace = document.createElement("a");
      enlace.href = urlPunto(r.lat, r.lng);
      enlace.target = "_blank";
      enlace.rel = "noopener";
      enlace.className = "w-full rounded-lg border border-[var(--maiz)] px-4 py-3 text-center text-sm font-bold text-[var(--maiz)] hover:bg-white/10";
      enlace.textContent = "Abrir en Google Maps";

      filaGoogle.append(ruta, enlace);
      filaMapa.append(btnMapa, filaGoogle);
      lugar.append(info, filaMapa);
      cuerpo.append(lugar);
    }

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
  }

  // 4. Pie: estado de respuesta vecinal y acción para acudir
  const pie = document.createElement("div");
  pie.className = "flex flex-wrap items-center justify-between gap-3 border-t border-[#1f3a2b] pt-3";
  const camino = document.createElement("p");
  camino.className = "text-sm font-semibold text-[var(--verde-vivo)]";
  camino.textContent = r.enCamino === 0 ? "Nadie ha salido todavía" : `${r.enCamino} en camino o ya en el lugar`;

  const acciones = document.createElement("div");
  acciones.className = "flex flex-wrap gap-2";
  if (r.miEstado === "en_camino") {
    acciones.append(
      boton("Ya llegué", "bg-[var(--maiz)] text-[var(--suelo)] hover:brightness-105", () => responder(r.id, "llegue")),
      boton("Ya no puedo ir", "border border-green-200/50 hover:bg-white/10", () => responder(r.id, "cancelado")),
    );
  } else if (r.miEstado === "llegue") {
    const ok = document.createElement("p");
    ok.className = "text-sm font-semibold text-[var(--maiz)]";
    ok.textContent = "Marcaste que ya llegaste. Gracias.";
    acciones.append(ok);
  } else {
    acciones.append(boton("Voy en camino", "bg-[var(--verde-vivo)] text-[var(--suelo)] hover:brightness-110", () => responder(r.id, "en_camino")));
  }
  pie.append(camino, acciones);
  li.append(pie);
  return li;
}

function pintar(lista) {
  $("alertas").replaceChildren(...lista.map(tarjeta));
  $("sin-alertas").hidden = lista.length > 0;
  actualizarMapa(lista);
}

/* ---------- Mapa ---------- */

function iniciarMapa() {
  if (typeof L === "undefined") {
    $("mapa").textContent = "No se pudo cargar el mapa. Revisa tu conexión a internet.";
    return;
  }
  mapa = L.map("mapa").setView([-12.0152, -75.2802], 15);
  agregarCapasMapa(L, mapa, { defecto: "satelite" });
}

function actualizarMapa(lista) {
  if (!mapa) return;
  const vigentes = new Set();
  const puntos = [];
  lista.filter((r) => r.lat != null && r.lng != null).forEach((r) => {
    vigentes.add(r.id);
    let m = marcadores.get(r.id);
    if (!m) {
      m = L.circleMarker([r.lat, r.lng], { radius: 11, weight: 3, color: "#ffffff", fillOpacity: 0.95 }).addTo(mapa);
      marcadores.set(r.id, m);
    }
    m.setStyle({ fillColor: gravedadDe(r.gravedad).color });
    m.bindPopup(`<strong>${r.tipo}</strong><br>${haceCuanto(r.creadoEn)}`);
    puntos.push([r.lat, r.lng]);
  });
  marcadores.forEach((m, id) => {
    if (!vigentes.has(id)) {
      m.remove();
      marcadores.delete(id);
    }
  });
  if (!ajustado && puntos.length) {
    mapa.fitBounds(puntos, { padding: [40, 40], maxZoom: 16 });
    ajustado = true;
  }
}

/* ---------- Aviso de alertas nuevas ---------- */

async function avisarNuevas(lista) {
  const nuevas = lista.filter((r) => !conocidas.has(r.id));
  lista.forEach((r) => conocidas.add(r.id));
  if (primeraCarga) {
    primeraCarga = false;
    return;
  }
  if (!nuevas.length) return;
  const textoAviso = `Nueva alerta: ${nuevas[0].tipo}` + (nuevas.length > 1 ? ` (y ${nuevas.length - 1} más)` : "");
  const caja = $("aviso-alerta");
  caja.textContent = textoAviso;
  caja.hidden = false;
  setTimeout(() => { caja.hidden = true; }, 8000);
  await sonar();
  notificarEnTelefono("Alerta Sicaya - Red comunitaria", textoAviso);
  if (mapa && nuevas[0].lat != null) mapa.flyTo([nuevas[0].lat, nuevas[0].lng], 17);
}
