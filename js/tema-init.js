try {
  document.documentElement.dataset.tema = localStorage.getItem("as_tema") === "noche" ? "noche" : "dia";
} catch {
  document.documentElement.dataset.tema = "dia";
}