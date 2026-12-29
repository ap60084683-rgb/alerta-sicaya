import {
  usuarioActual, cerrarSesion,
  listarPendientes, contarVecinos, aprobarVecino, rechazarVecino,
  escucharReportes, despacharUnidad, resolverReporte, marcarFalsaAlarma,
  listarVecinos, suspenderVecino, reactivarVecino,
  designarRespondedor, quitarRespondedor, designarSubadmin, quitarSubadmin,
  restablecerClave, lugaresFrecuentes, agregarLugar, quitarLugar,
} from "./backend.js";
import { gravedadDe } from "./gravedad.js";
import { confirmar, avisar } from "./dialogo.js";
import { urlPunto, urlRuta, iniciarOrigen, agregarCapasMapa } from "./mapas.js";
import { alternarSonido, sonar } from "./alarma.js";

const $ = (id) => document.getElementById(id);
const yo = await usuarioActual();

let mapa = null;
let mapaAjustado = false;
const marcadores = new Map();
const vivos = new Map();
let puntoLugar = null;
let marcaLugar = null;
const conocidas = new Set();
let primeraCarga = true;
const tituloBase = document.title;
let parpadeo = null;
let ultimasAlertas = [];
let filtroTexto = "";
let solicitudesEnActualizacion = false;

if (!yo || (yo.rol !== "admin" && yo.rol !== "subadmin")) {
  location.replace("ingresar.html");
} else {
  iniciarOrigen();
  const esAdmin = yo.rol === "admin";
  const etiquetaRol = esAdmin ? "Administrador" : "Subadministrador";
  $("operador").textContent = yo.nombre;
  $("operador-inicial").textContent = (yo.nombre || "A").trim().charAt(0).toUpperCase();
  $("operador-rol").textContent = etiquetaRol;
  $("rol-etiqueta").textContent = etiquetaRol;

  $("abrir-menu").onclick = () => $("sidebar").classList.add("abierto");
  $("cerrar-menu").onclick = () => $("sidebar").classList.remove("abierto");
  $("sidebar").querySelectorAll("a").forEach((a) => {
    a.addEventListener("click", () => $("sidebar").classList.remove("abierto"));
  });

  $("buscar-alerta").oninput = (e) => {
    filtroTexto = e.target.value.trim().toLowerCase();
    pintarAlertas(ultimasAlertas, false);
  };

  $("salir").onclick = async () => {
    if (!(await confirmar("¿Cerrar sesión? La próxima vez tendrás que escribir tu contraseña otra vez.", { si: "Sí, salir" }))) return;
    await cerrarSesion();
    location.replace("ingresar.html");
  };
  pintar();
  setInterval(() => {
    if (document.visibilityState === "visible") actualizarSolicitudes();
  }, 10000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") actualizarSolicitudes();
  });
  iniciarMapa();
  $("sonido").onclick = async () => {
    const activo = await alternarSonido();
    const b = $("sonido");
    b.textContent = activo ? "Sonido activado" : "Activar sonido";
    b.className = activo
      ? "w-full rounded-lg border border-[var(--verde)] bg-green-50 px-3 py-2 text-sm font-bold text-[var(--verde)]"
      : "w-full rounded-lg bg-[var(--maiz)] px-3 py-2 text-sm font-bold text-[var(--texto)] hover:brightness-105";
  };
  escucharReportes((lista) => {
    ultimasAlertas = lista;
    pintarAlertas(lista, true);
  });
  $("visor-cerrar").onclick = () => $("visor").close();
  $("visor").onclick = (e) => { if (e.target.id === "visor") $("visor").close(); };
}

function boton(texto, clases, alHacerClic) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = texto;
  b.className = "rounded-lg px-4 py-2 text-sm font-semibold " + clases;
  b.onclick = alHacerClic;
  return b;
}

/* ---------- Solicitudes y Gestión de Equipo / Vecinos ---------- */

function tarjeta(v) {
  const li = document.createElement("li");
  li.className = "rounded-xl bg-[#f5f7f2] border border-[#cbd5c8] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between";

  const datos = document.createElement("div");
  const nombre = document.createElement("p");
  nombre.className = "titulo text-lg font-bold text-[var(--texto)]";
  nombre.textContent = v.nombre;
  const detalle = document.createElement("p");
  detalle.className = "text-sm text-slate-700";
  const identificador = v.dni ? `DNI ${v.dni}` : `Correo ${v.correo}`;
  const correo = v.dni && v.correo ? `, correo ${v.correo}` : "";
  detalle.textContent = `${identificador}, celular ${v.celular}${correo}, sector ${v.sector || "sin indicar"}`;
  datos.append(nombre, detalle);
  if (v.tutor_nombre) {
    const tutor = document.createElement("p");
    tutor.className = "text-sm font-semibold text-[var(--verde)]";
    tutor.textContent = `Menor de edad · Tutor: ${v.tutor_nombre} (${v.tutor_celular})`;
    datos.append(tutor);
  }

  const acciones = document.createElement("div");
  acciones.className = "flex gap-2";
  acciones.append(
    boton("Aprobar", "bg-[var(--verde)] text-white hover:brightness-110", async () => { await aprobarVecino(v.id); pintar(); }),
    boton("Rechazar", "border border-[#cbd5c8] bg-white text-slate-700 hover:bg-green-50", async () => {
      if (await confirmar(`¿Rechazar la solicitud de ${v.nombre}?`, { si: "Sí, rechazar" })) {
        await rechazarVecino(v.id);
        pintar();
      }
    }),
  );
  li.append(datos, acciones);
  return li;
}

async function pintar() {
  const [vecinos] = await Promise.all([listarVecinos(), actualizarSolicitudes()]);
  $("vecinos").replaceChildren(...vecinos.map(tarjetaGestion));
  pintarEquipo(vecinos);
  pintarLugares();
}

async function actualizarSolicitudes() {
  if (solicitudesEnActualizacion) return;
  solicitudesEnActualizacion = true;
  try {
    const [pendientes, conteo] = await Promise.all([listarPendientes(), contarVecinos()]);
    $("n-pendientes").textContent = conteo.pendientes;
    $("nav-pendientes").textContent = conteo.pendientes;
    $("n-aprobados").textContent = conteo.aprobados;
    $("lista").replaceChildren(...pendientes.map(tarjeta));
    $("vacio").hidden = pendientes.length > 0;
    $("error-solicitudes").hidden = true;
  } catch (err) {
    $("error-solicitudes").textContent = `No se pudieron actualizar las solicitudes: ${err.message}`;
    $("error-solicitudes").hidden = false;
  } finally {
    solicitudesEnActualizacion = false;
  }
}

function pintarEquipo(vecinos) {
  const miembros = vecinos.filter((v) => v.estado === "aprobado" && (v.rol === "subadmin" || v.rol === "respondedor"));
  if (!miembros.length) {
    const p = document.createElement("p");
    p.className = "text-xs text-slate-600";
    p.textContent = "Aún no asignaste subadministradores ni miembros de red comunitaria.";
    $("equipo-lista").replaceChildren(p);
    return;
  }
  $("equipo-lista").replaceChildren(...miembros.slice(0, 6).map((m) => {
    const li = document.createElement("li");
    li.className = "flex items-center justify-between gap-2 rounded-lg border border-[#cbd5c8] bg-[#f5f7f2] p-3";
    const izq = document.createElement("div");
    izq.className = "flex items-center gap-2 min-w-0";
    const av = document.createElement("span");
    av.className = "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--verde)] text-xs font-bold text-white";
    av.textContent = (m.nombre || "V").trim().charAt(0).toUpperCase();
    const info = document.createElement("div");
    const nom = document.createElement("p");
    nom.className = "text-xs font-bold text-[var(--texto)]";
    nom.textContent = m.nombre;
    const cel = document.createElement("p");
    cel.className = "text-xs text-slate-600";
    cel.textContent = m.celular;
    info.append(nom, cel);
    izq.append(av, info);

    const tag = document.createElement("span");
    tag.className = m.rol === "subadmin"
      ? "rounded-full bg-[var(--verde)] px-3 py-1 text-xs font-bold text-white"
      : "rounded-full bg-[var(--maiz)] px-3 py-1 text-xs font-bold text-[var(--texto)]";
    tag.textContent = m.rol === "subadmin" ? "Subadmin" : "Red";
    li.append(izq, tag);
    return li;
  }));
}

function tarjetaGestion(v) {
  const suspendido = v.estado === "suspendido";
  const esSubadmin = v.rol === "subadmin";
  const li = document.createElement("li");
  li.className = "rounded-xl bg-[#f5f7f2] border border-[#cbd5c8] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between";

  const datos = document.createElement("div");
  const nombre = document.createElement("p");
  nombre.className = "titulo text-lg font-bold text-[var(--texto)]";
  const etiquetaRol = esSubadmin
    ? " · Subadmin (Junta Directiva + Red comunitaria)"
    : v.rol === "respondedor" ? " · Red comunitaria" : "";
  nombre.textContent = v.nombre + etiquetaRol + (suspendido ? " (Suspendido)" : "");
  const detalle = document.createElement("p");
  detalle.className = "text-sm text-slate-600";
  detalle.textContent = `${v.dni ? `DNI ${v.dni}` : `Correo ${v.correo}`}, celular ${v.celular}`;
  datos.append(nombre, detalle);

  const acciones = document.createElement("div");
  acciones.className = "flex flex-wrap gap-2";
  acciones.append(boton("Restablecer clave", "border border-[#cbd5c8] bg-white text-slate-700 hover:bg-green-50", () => restablecer(v)));
  if (!suspendido) {
    const esResp = v.rol === "respondedor";
    if (!esSubadmin) {
      acciones.append(boton(
        esResp ? "Quitar de la red" : "Sumar a la red",
        esResp ? "border border-[var(--verde)] bg-white text-[var(--verde)]" : "bg-[var(--maiz)] text-[var(--texto)] hover:brightness-105",
        async () => { await (esResp ? quitarRespondedor(v.id) : designarRespondedor(v.id)); pintar(); },
      ));
    }
    acciones.append(boton(
      esSubadmin ? "Quitar subadmin" : "Hacer subadmin",
      esSubadmin ? "border border-[var(--rojo)] bg-white text-[var(--rojo)]" : "bg-[var(--verde)] text-white hover:brightness-110",
      async () => { await (esSubadmin ? quitarSubadmin(v.id) : designarSubadmin(v.id)); pintar(); },
    ));
  }
  acciones.append(suspendido
    ? boton("Reactivar", "bg-[var(--verde-vivo)] text-[var(--texto)] hover:brightness-110", async () => { await reactivarVecino(v.id); pintar(); })
    : boton("Suspender", "border border-[#cbd5c8] bg-white text-slate-700 hover:bg-green-50", async () => { await suspenderVecino(v.id); pintar(); }));

  li.append(datos, acciones);
  return li;
}

/* ---------- Alertas en vivo y Gráficas reales ---------- */

function estilo(estado) {
  if (estado === "en_proceso") return { texto: "En proceso", badge: "bg-[var(--maiz)] text-[var(--texto)]" };
  if (estado === "falsa_alarma") return { texto: "Falsa alarma", badge: "bg-slate-500 text-white" };
  if (estado === "resuelto") return { texto: "Resuelta", badge: "bg-[var(--verde-vivo)] text-[var(--texto)]" };
  return { texto: "Nueva", badge: "bg-[var(--rojo)] text-white" };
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
  li.className = "rounded-xl bg-white border border-[#cbd5c8] border-l-8 p-5 flex flex-col gap-3 shadow-sm";
  li.style.borderLeftColor = g.color;

  // 1. Cabecera
  const cabecera = document.createElement("div");
  cabecera.className = "flex flex-wrap items-start justify-between gap-3";
  const titular = document.createElement("div");
  titular.className = "flex flex-col gap-1";
  const tipo = document.createElement("p");
  tipo.className = "titulo text-xl font-extrabold leading-tight text-[var(--texto)]";
  tipo.textContent = r.tipo;
  const quien = document.createElement("p");
  quien.className = "text-sm text-slate-600";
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
    peligro.className = "rounded-full border border-[var(--rojo)] bg-red-100 px-3 py-1 text-xs font-bold tracking-wide text-red-900";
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
    detalleCaja.className = "rounded-lg border border-[#cbd5c8] bg-[#f5f7f2] p-3 flex flex-col gap-1 text-sm";
    if (r.lugar) {
      const sitio = document.createElement("p");
      sitio.className = "font-bold text-[var(--verde)]";
      sitio.textContent = `Lugar: ${r.lugar}`;
      detalleCaja.append(sitio);
    }
    if (r.texto) {
      const texto = document.createElement("p");
      texto.className = "font-semibold text-[var(--texto)]";
      texto.textContent = `"${r.texto}"`;
      detalleCaja.append(texto);
    }
    if (r.ultimoCambioPor) {
      const accion = document.createElement("p");
      accion.className = "text-xs text-slate-600";
      accion.textContent = `Última acción: ${e.texto.toLowerCase()} por ${r.ultimoCambioPor} (${cuando(r.ultimoCambioEn)})`;
      detalleCaja.append(accion);
    }
    li.append(detalleCaja);
  }

  // 3. Bloque central: ubicación (botones grandes) + foto grande contenida
  const cuerpo = document.createElement("div");
  cuerpo.className = r.foto ? "grid gap-3 md:grid-cols-2" : "flex flex-col gap-3";

  const lugar = document.createElement("div");
  lugar.className = "rounded-lg border border-[#cbd5c8] bg-[#f5f7f2] p-3 flex flex-col justify-between gap-3 text-sm";
  if (r.lat != null && r.lng != null) {
    const infoUbicacion = document.createElement("div");
    infoUbicacion.className = "flex flex-col gap-1";
    const etiqueta = document.createElement("p");
    etiqueta.className = "text-xs font-bold tracking-wide text-[var(--verde)]";
    etiqueta.textContent = "UBICACIÓN COMPARTIDA";
    const imprecisa = !r.ubicacionManual && r.precisionM && r.precisionM > 100;
    const detalle = document.createElement("p");
    detalle.className = imprecisa ? "font-semibold text-[var(--rojo)]" : "font-semibold text-[var(--texto)]";
    detalle.textContent = textoPrecision(r) + (imprecisa ? " (aproximada: confirma por teléfono)" : "");
    const coordenadas = document.createElement("p");
    coordenadas.className = "text-xs text-slate-600";
    coordenadas.textContent = `Coordenadas: ${Number(r.lat).toFixed(6)}, ${Number(r.lng).toFixed(6)}`;
    infoUbicacion.append(etiqueta, detalle, coordenadas);

    const filaMapa = document.createElement("div");
    filaMapa.className = "flex flex-col gap-2";
    const btnMapa = document.createElement("button");
    btnMapa.type = "button";
    btnMapa.textContent = "Ver en el mapa de arriba";
    btnMapa.className = "w-full rounded-lg px-4 py-3 text-base font-bold bg-[var(--maiz)] text-[var(--texto)] hover:brightness-105";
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
    enlace.className = "w-full rounded-lg border-2 border-[var(--verde)] bg-white px-4 py-3 text-center text-sm font-bold text-[var(--verde)] hover:bg-green-50";
    enlace.textContent = "Abrir en Google Maps";

    filaGoogle.append(ruta, enlace);
    filaMapa.append(btnMapa, filaGoogle);
    lugar.append(infoUbicacion, filaMapa);
  } else {
    const sin = document.createElement("p");
    sin.className = "font-semibold text-[var(--rojo)]";
    sin.textContent = "Se envió sin ubicación: llama al vecino para saber dónde es.";
    lugar.append(sin);
  }

  if (r.vivo && (r.estado === "nuevo" || r.estado === "en_proceso")) {
    const seg = Math.max(0, Math.round((Date.now() - new Date(r.vivo.actualizadoEn)) / 1000));
    const activo = seg < 60;
    const filaVivo = document.createElement("div");
    filaVivo.className = "flex flex-wrap items-center justify-between gap-2 border-t border-[#cbd5c8] pt-2 text-xs";
    const estadoVivo = document.createElement("p");
    estadoVivo.className = activo ? "font-semibold text-[var(--verde)]" : "font-semibold text-[var(--rojo)]";
    estadoVivo.textContent = activo
      ? `En vivo: actualizado hace ${seg} s`
      : `Sin señal en vivo hace ${Math.round(seg / 60)} min`;
    filaVivo.append(estadoVivo, boton("Ver al vecino en el mapa", "border border-[var(--verde)] bg-white text-[var(--verde)] hover:bg-green-50", () => enfocarVivo(r)));
    lugar.append(filaVivo);
  }

  cuerpo.append(lugar);

  if (r.foto) {
    const ver = document.createElement("button");
    ver.type = "button";
    ver.className = "w-full overflow-hidden rounded-lg border border-[#cbd5c8] bg-[#f5f7f2] p-2 flex flex-col gap-2 text-left hover:brightness-95";
    ver.setAttribute("aria-label", "Ver foto en grande");
    const mini = document.createElement("img");
    mini.src = r.foto;
    mini.alt = "Foto enviada por el vecino";
    mini.className = "w-full object-contain rounded bg-black/25";
    mini.style.height = "14rem";
    mini.loading = "lazy";
    mini.decoding = "async";
    const pieFoto = document.createElement("span");
    pieFoto.className = "text-xs font-bold text-[var(--verde)]";
    pieFoto.textContent = "Evidencia adjunta · Toca la imagen para ampliar";
    ver.append(mini, pieFoto);
    ver.onclick = () => abrirVisor(r.foto);
    cuerpo.append(ver);
  }
  li.append(cuerpo);

  const activos = (r.respuestas || []).filter((x) => x.estado !== "cancelado");
  if (activos.length && (r.estado === "nuevo" || r.estado === "en_proceso")) {
    const red = document.createElement("p");
    red.className = "text-sm font-semibold text-[var(--verde)]";
    red.textContent = "Red comunitaria: " + activos
      .map((x) => `${x.usuario_nombre} (${x.estado === "llegue" ? "llegó" : "en camino"}${x.usuario_celular ? ", " + x.usuario_celular : ""})`)
      .join("; ");
    li.append(red);
  }

  // 4. Pie: contacto rápido y acciones de gestión
  if (r.estado === "nuevo" || r.estado === "en_proceso") {
    const pie = document.createElement("div");
    pie.className = "flex flex-wrap items-center justify-between gap-3 border-t border-[#cbd5c8] pt-3";

    const contacto = document.createElement("div");
    contacto.className = "flex flex-wrap items-center gap-2 text-xs";
    if (r.usuarioCelular) {
      const llamar = document.createElement("a");
      llamar.href = `tel:${r.usuarioCelular}`;
      llamar.className = "boton-llamar rounded-lg border border-[#cbd5c8] bg-white px-3 py-1.5 font-semibold text-[var(--texto)] hover:bg-green-50";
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
      acciones.append(boton("Despachar unidad", "bg-[var(--maiz)] text-[var(--texto)] hover:brightness-105", () => despacharUnidad(r.id)));
    }
    acciones.append(
      boton("Marcar resuelta", "bg-[var(--verde)] text-white hover:brightness-110", () => resolverReporte(r.id)),
      boton("Falsa alarma", "border border-[#cbd5c8] bg-white text-slate-600 hover:bg-green-50", () => marcarFalsaAlarma(r.id)),
    );
    pie.append(contacto, acciones);
    li.append(pie);
  }
  return li;
}

function pintarGraficaSemana(lista) {
  const dias = [];
  const nombres = ["D", "L", "M", "X", "J", "V", "S"];
  const hoy = new Date();
  for (let i = 6; i >= 0; i--) {
    const f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - i);
    const clave = f.toISOString().slice(0, 10);
    dias.push({ clave, letra: nombres[f.getDay()], total: 0 });
  }
  const mapaDias = new Map(dias.map((d) => [d.clave, d]));
  lista.forEach((r) => {
    const c = (r.creadoEn || "").slice(0, 10);
    if (mapaDias.has(c)) mapaDias.get(c).total += 1;
  });
  const max = Math.max(1, ...dias.map((d) => d.total));

  $("grafica-semana").replaceChildren(...dias.map((d) => {
    const col = document.createElement("div");
    col.className = "dash-barra-col";
    const num = document.createElement("span");
    num.className = "text-xs font-bold text-slate-600";
    num.textContent = d.total > 0 ? String(d.total) : "";
    const bar = document.createElement("div");
    bar.className = "dash-barra-pildora " + (d.total > 0 ? "dash-barra-llena" : "dash-barra-vacia");
    bar.style.height = d.total > 0 ? `${Math.max(24, Math.round((d.total / max) * 100))}%` : "28%";
    const lbl = document.createElement("span");
    lbl.className = "text-xs font-semibold text-slate-600";
    lbl.textContent = d.letra;
    col.append(num, bar, lbl);
    return col;
  }));
}

function pintarUltimaAlerta(ordenadas) {
  const activa = ordenadas.find((r) => r.estado === "nuevo" || r.estado === "en_proceso");
  if (!activa) {
    const p = document.createElement("p");
    p.className = "text-slate-600";
    p.textContent = "Sin alertas abiertas por ahora.";
    $("ultima-alerta").replaceChildren(p);
    return;
  }
  const g = gravedadDe(activa.gravedad);
  const titulo = document.createElement("p");
  titulo.className = "titulo text-lg font-extrabold text-[var(--verde)]";
  titulo.textContent = activa.tipo;
  const meta = document.createElement("p");
  meta.className = "text-xs text-slate-600";
  meta.textContent = `${activa.usuarioNombre} · ${cuando(activa.creadoEn)} · ${g.nombre}`;
  const btn = boton("Ver en el mapa", "w-full rounded-full bg-[var(--verde)] text-white hover:brightness-110", () => enfocarEnMapa(activa));
  $("ultima-alerta").replaceChildren(titulo, meta, btn);
}

function pintarProgreso(total, resueltas) {
  const pct = total > 0 ? Math.round((resueltas * 100) / total) : 0;
  const arco = $("arco-progreso");
  if (arco) {
    const largo = 251.3;
    arco.setAttribute("stroke-dashoffset", String(largo - (largo * pct) / 100));
  }
  $("pct-resueltas").textContent = `${pct}%`;
}

function pintarAlertas(lista, conSonido = true) {
  const orden = { nuevo: 0, en_proceso: 1, resuelto: 2, falsa_alarma: 3 };
  const ordenadas = [...lista].sort((a, b) => orden[a.estado] - orden[b.estado] || gravedadDe(a.gravedad).rango - gravedadDe(b.gravedad).rango || b.creadoEn.localeCompare(a.creadoEn));

  const nuevas = lista.filter((r) => r.estado === "nuevo").length;
  const proceso = lista.filter((r) => r.estado === "en_proceso").length;
  const resueltas = lista.filter((r) => r.estado === "resuelto").length;

  $("n-total").textContent = lista.length;
  $("n-nuevas").textContent = nuevas;
  $("nav-nuevas").textContent = nuevas;
  $("n-proceso").textContent = proceso;
  $("n-resueltas").textContent = resueltas;

  pintarGraficaSemana(lista);
  pintarUltimaAlerta(ordenadas);
  pintarProgreso(lista.length, resueltas);

  const visibles = filtroTexto
    ? ordenadas.filter((r) =>
        `${r.tipo} ${r.usuarioNombre} ${r.lugar || ""} ${r.texto || ""}`.toLowerCase().includes(filtroTexto))
    : ordenadas;

  $("alertas").replaceChildren(...visibles.map(tarjetaAlerta));
  $("sin-alertas").hidden = visibles.length > 0;
  actualizarMapa(lista);
  if (conSonido) avisarNuevas(lista);
}

/* ---------- Mapa en vivo ---------- */

function iniciarMapa() {
  if (typeof L === "undefined") {
    $("mapa").textContent = "No se pudo cargar el mapa. Revisa tu conexión a internet.";
    return;
  }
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
  const puntos = [];
  lista.filter((r) => r.lat != null && r.lng != null).forEach((r) => {
    vigentes.add(r.id);
    let m = marcadores.get(r.id);
    if (!m) {
      m = L.circleMarker([r.lat, r.lng], { radius: 11, weight: 3, color: "#ffffff", fillOpacity: 0.95 }).addTo(mapa);
      marcadores.set(r.id, m);
    }
    m.setStyle({ fillColor: colorMapa(r), opacity: r.estado === "resuelto" ? 0.5 : 1 });
    m.bindPopup(`<strong>${r.tipo}</strong><br>${r.usuarioNombre} (${estilo(r.estado).texto})`);
    if (r.estado === "nuevo" || r.estado === "en_proceso") puntos.push([r.lat, r.lng]);
  });
  marcadores.forEach((m, id) => {
    if (!vigentes.has(id)) {
      m.remove();
      marcadores.delete(id);
    }
  });

  const vivosVigentes = new Set();
  lista.filter((r) => r.vivo && (r.estado === "nuevo" || r.estado === "en_proceso")).forEach((r) => {
    vivosVigentes.add(r.id);
    let m = vivos.get(r.id);
    if (!m) {
      m = L.circleMarker([r.vivo.lat, r.vivo.lng], { radius: 8, weight: 3, color: "#ffffff", fillColor: "#0284c7", fillOpacity: 1 }).addTo(mapa);
      vivos.set(r.id, m);
    } else {
      m.setLatLng([r.vivo.lat, r.vivo.lng]);
    }
    m.bindPopup(`<strong>Vecino en vivo: ${r.usuarioNombre}</strong><br>${r.tipo}`);
  });
  vivos.forEach((m, id) => {
    if (!vivosVigentes.has(id)) {
      m.remove();
      vivos.delete(id);
    }
  });

  if (!mapaAjustado && puntos.length) {
    mapa.fitBounds(puntos, { padding: [40, 40], maxZoom: 16 });
    mapaAjustado = true;
  }
}

/* ---------- Avisos y sonido cuando llega una alerta nueva ---------- */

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
  if (primeraCarga) {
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

/* ---------- Compartir por WhatsApp ---------- */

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

/* ---------- Restablecer contraseña ---------- */

async function restablecer(v) {
  if (!(await confirmar(`¿Restablecer la contraseña de ${v.nombre}? La contraseña actual dejará de funcionar.`, { si: "Sí, restablecer" }))) return;
  try {
    const clave = await restablecerClave(v.id);
    const identificador = v.dni ? `DNI ${v.dni}` : `correo ${v.correo}`;
    $("dlg-nombre").textContent = `${v.nombre}, ${identificador}, celular ${v.celular}`;
    $("dlg-valor").textContent = clave;
    $("dlg-copiar").onclick = () => navigator.clipboard?.writeText(clave);
    $("dlg-cerrar").onclick = () => {
      $("dlg-valor").textContent = "";
      $("dlg-clave").close();
    };
    $("dlg-clave").showModal();
  } catch (err) {
    await avisar(err.message);
  }
}

/* ---------- Lugares conocidos ---------- */

function elegirPuntoLugar(e) {
  puntoLugar = { lat: e.latlng.lat, lng: e.latlng.lng };
  marcaLugar?.remove();
  marcaLugar = L.circleMarker([puntoLugar.lat, puntoLugar.lng], { radius: 10, weight: 3, color: "#ffffff", fillColor: "#a855f7", fillOpacity: 1 }).addTo(mapa);
  $("lugar-punto").textContent = `Punto elegido en el mapa: ${puntoLugar.lat.toFixed(6)}, ${puntoLugar.lng.toFixed(6)}`;
}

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
  li.className = "flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f5f7f2] border border-[#cbd5c8] p-3";
  const datos = document.createElement("div");
  const nombre = document.createElement("p");
  nombre.className = "font-semibold text-[var(--texto)]";
  nombre.textContent = l.nombre;
  const coordenadas = document.createElement("p");
  coordenadas.className = "text-xs text-slate-600";
  coordenadas.textContent = `${Number(l.lat).toFixed(6)}, ${Number(l.lng).toFixed(6)}`;
  datos.append(nombre, coordenadas);
  const acciones = document.createElement("div");
  acciones.className = "flex gap-2";
  acciones.append(
    boton("Ver en el mapa", "border border-[#cbd5c8] bg-white text-[var(--verde)] hover:bg-green-50", () => {
      $("mapa").scrollIntoView({ behavior: "smooth", block: "center" });
      mapa?.flyTo([l.lat, l.lng], 18);
    }),
  );
  acciones.append(
    boton("Quitar", "border border-[#cbd5c8] bg-white text-slate-700 hover:bg-green-50", async () => {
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
