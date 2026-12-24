import { registrarVecino, iniciarSesion, usuarioActual, cerrarSesion } from "./backend.js";

const $ = (id) => document.getElementById(id);
const pestanas = { ingresar: $("tab-ingresar"), registro: $("tab-registro") };
const formularios = { ingresar: $("form-ingresar"), registro: $("form-registro") };

function mostrar(cual) {
  for (const k of Object.keys(pestanas)) {
    const activa = k === cual;
    pestanas[k].setAttribute("aria-selected", activa);
    pestanas[k].classList.toggle("bg-[var(--verde)]", activa);
    pestanas[k].classList.toggle("text-white", activa);
    formularios[k].hidden = !activa;
  }
  aviso("");
}

function aviso(texto, tipo = "error") {
  const caja = $("aviso");
  caja.textContent = texto;
  caja.hidden = !texto;
  caja.className = "mt-4 rounded-lg px-4 py-3 text-sm font-medium " +
    (tipo === "ok" ? "bg-green-100 text-green-900" : "bg-red-100 text-red-900");
}

pestanas.ingresar.onclick = () => mostrar("ingresar");
pestanas.registro.onclick = () => mostrar("registro");

// El botón dice "Entrando..." mientras trabaja, para que se vea que la página no está trabada
function ocupado(boton, texto, activo) {
  if (activo) {
    boton.dataset.texto = boton.textContent;
    boton.textContent = texto;
    boton.disabled = true;
  } else {
    boton.textContent = boton.dataset.texto || boton.textContent;
    boton.disabled = false;
  }
}

formularios.ingresar.onsubmit = async (e) => {
  e.preventDefault();
  const boton = $("btn-ingresar");
  ocupado(boton, "Entrando...", true);
  try {
    const u = await iniciarSesion($("in-correo").value, $("in-clave").value);
    if (u.debeCambiarClave) {
      location.href = "cambiar-clave.html";
      return;
    }
    if (u.rol === "admin" || u.rol === "subadmin") {
      location.href = "panel.html";
      return;
    }
    location.href = u.rol === "respondedor" ? "comunidad.html" : "reporte.html";
  } catch (err) {
    aviso(err.message);
    ocupado(boton, "", false);
  }
};

formularios.registro.onsubmit = async (e) => {
  e.preventDefault();
  const boton = $("btn-registro");
  ocupado(boton, "Enviando...", true);
  try {
    await registrarVecino({
      nombre: $("rg-nombre").value.trim(),
      dni: $("rg-dni").value.trim(),
      correo: $("rg-correo").value.trim().toLowerCase(),
      celular: $("rg-celular").value.trim(),
      sector: $("rg-sector").value,
      nacimiento: $("rg-nacimiento").value,
      tutorNombre: $("rg-tutor-nombre").value.trim(),
      tutorCelular: $("rg-tutor-celular").value.trim(),
      clave: $("rg-clave").value,
    });
    formularios.registro.reset();
    aviso("Solicitud enviada. El serenazgo te llamará o escribirá a tu celular para confirmar. Para ingresar usarás tu DNI y tu contraseña.", "ok");
  } catch (err) {
    aviso(err.message);
  } finally {
    ocupado(boton, "", false);
  }
};

mostrar("ingresar");
const sesion = await usuarioActual();
if (sesion) {
  const destino = sesion.debeCambiarClave ? "cambiar-clave.html"
    : sesion.rol === "admin" || sesion.rol === "subadmin" ? "panel.html"
    : sesion.rol === "respondedor" ? "comunidad.html"
    : "reporte.html";
  $("sesion-nombre").textContent = sesion.nombre;
  $("sesion-abierta").hidden = false;
  const espera = setTimeout(() => location.replace(destino), 700);
  // Si la persona toca o escribe algo, no se la lleva sola: puede estar queriendo entrar con otra cuenta
  for (const evento of ["pointerdown", "keydown"]) addEventListener(evento, () => clearTimeout(espera), { once: true });
  $("sesion-cambiar").onclick = async () => {
    clearTimeout(espera);
    $("sesion-cambiar").disabled = true;
    await cerrarSesion();
    try {
      localStorage.removeItem("as_ultimo_usuario");
    } catch { /* sin almacenamiento */ }
    location.reload();
  };
}