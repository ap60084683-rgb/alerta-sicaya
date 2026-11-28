// Ventanas de confirmación y de aviso dentro de la propia página.
// Funcionan en cualquier navegador, incluidos los de WhatsApp o Facebook, donde
// confirm() y alert() a veces no responden y dejan los botones "muertos".

function crearVentana(mensaje, botones) {
  const caja = document.createElement("dialog");
  caja.className = "dialogo-confirmar";
  const texto = document.createElement("p");
  texto.textContent = mensaje;
  const fila = document.createElement("div");
  fila.className = "dialogo-botones";
  fila.append(...botones);
  caja.append(texto, fila);
  document.body.append(caja);
  if (typeof caja.showModal === "function") caja.showModal();
  else caja.setAttribute("open", "");
  return caja;
}

function boton(texto, clase, alHacerClic) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = clase;
  b.textContent = texto;
  b.onclick = alHacerClic;
  return b;
}

// Pregunta Sí o No. Devuelve una promesa: true si aceptan, false si cancelan.
export function confirmar(mensaje, { si = "Sí", no = "Cancelar" } = {}) {
  return new Promise((resolver) => {
    let caja;
    const cerrar = (valor) => {
      caja.close?.();
      caja.remove();
      resolver(valor);
    };
    caja = crearVentana(mensaje, [
      boton(no, "secundario", () => cerrar(false)),
      boton(si, "principal", () => cerrar(true)),
    ]);
    caja.addEventListener("cancel", (e) => { // tecla Esc
      e.preventDefault();
      cerrar(false);
    });
  });
}

// Muestra un mensaje con un solo botón.
export function avisar(mensaje) {
  return new Promise((resolver) => {
    let caja;
    const cerrar = () => {
      caja.close?.();
      caja.remove();
      resolver();
    };
    caja = crearVentana(mensaje, [boton("Entendido", "principal", cerrar)]);
  });
}