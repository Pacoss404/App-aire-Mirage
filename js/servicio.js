// Conexión con el servicio de Brisa en Cloudflare (horarios y consumo estimado).
const $ = (id) => document.getElementById(id);
const DIAS = ["L", "M", "M", "J", "V", "S", "D"];
const NOMBRE_DIA = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
const MODOS = [["frio", "Frío"], ["calor", "Calor"], ["seco", "Seco"], ["ventilador", "Ventilar"], ["auto", "Auto"]];
const ETIQUETA_MODO = Object.fromEntries(MODOS);

let config = null; // { url, clave }
let avisar = () => {};
let guardado = null;
let ultimoResumen = null;

async function api(ruta, opciones = {}) {
  const r = await fetch(config.url.replace(/\/+$/, "") + ruta, {
    ...opciones,
    headers: { Authorization: `Bearer ${config.clave}`, "Content-Type": "application/json" },
  });
  if (r.status === 401) throw new Error("Clave de Brisa incorrecta");
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Error ${r.status}`);
  return r.status === 204 ? null : r.json();
}

const kwh = (x) => `${x < 10 ? x.toFixed(2) : x.toFixed(1)} kWh`;
const pesos = (x) => `$${x.toFixed(2)}`;
const fechaCorta = (dia) => { const [, m, d] = dia.split("-"); return `${Number(d)}/${Number(m)}`; };

// ---------- Consumo ----------
function pintarEnergia(r) {
  ultimoResumen = r;
  const hoy = r.dias[r.dias.length - 1];
  const mesActual = hoy.dia.slice(0, 7);
  const mes = r.dias.filter((d) => d.dia.startsWith(mesActual)).reduce((s, d) => s + d.kwh, 0);
  const precio = r.precioKwh;
  $("e-hoy").textContent = kwh(hoy.kwh);
  $("e-mes").textContent = kwh(mes);
  $("e-hoy-costo").textContent = precio ? `≈ ${pesos(hoy.kwh * precio)}` : "";
  $("e-mes-costo").textContent = precio ? `≈ ${pesos(mes * precio)}` : "Pon el precio por kWh";
  if (precio && document.activeElement !== $("e-precio")) $("e-precio").value = precio;

  const ultimos = r.dias.slice(-14);
  const max = Math.max(...ultimos.map((d) => d.kwh), 0.1);
  $("g-max").textContent = kwh(max);
  $("g-inicio").textContent = fechaCorta(ultimos[0].dia);
  $("g-fin").textContent = "hoy";
  const barras = $("g-barras");
  barras.replaceChildren();
  for (const d of ultimos) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "g-barra" + (d.kwh ? "" : " vacia");
    b.setAttribute("role", "listitem");
    const texto = `${fechaCorta(d.dia)}: ${kwh(d.kwh)}${precio ? ` · ≈ ${pesos(d.kwh * precio)}` : ""} · ${Math.round(d.minutosEncendido / 6) / 10} h encendido`;
    b.setAttribute("aria-label", texto);
    b.title = texto;
    const s = document.createElement("span");
    s.style.height = `${(d.kwh / max) * 100}%`;
    b.append(s);
    const elegir = () => {
      for (const o of barras.children) o.setAttribute("aria-pressed", o === b);
      $("g-detalle").textContent = texto;
    };
    b.addEventListener("click", elegir);
    b.addEventListener("mouseenter", elegir);
    barras.append(b);
  }
  $("e-tabla").replaceChildren(...[...ultimos].reverse().map((d) => {
    const tr = document.createElement("tr");
    for (const v of [fechaCorta(d.dia), d.kwh.toFixed(2), `${Math.round(d.minutosEncendido / 6) / 10} h`]) {
      const td = document.createElement("td");
      td.textContent = v;
      tr.append(td);
    }
    return tr;
  }));
}

async function cargarEnergia() {
  try { pintarEnergia(await api("/api/energia")); } catch (e) { avisar("Consumo: " + e.message); }
}

// ---------- Horarios ----------
function describir(h) {
  const a = h.accion;
  if (a.encendido === false) return "Apagar";
  const partes = [a.encendido ? "Encender" : "Ajustar"];
  if (a.temperatura != null) partes.push(`${a.temperatura}°`);
  if (a.modo) partes.push(ETIQUETA_MODO[a.modo].toLowerCase());
  return partes.join(" · ");
}

function textoDias(dias) {
  if (dias.length === 7) return "Todos los días";
  if (dias.join() === "0,1,2,3,4") return "Lunes a viernes";
  if (dias.join() === "5,6") return "Fines de semana";
  return dias.map((d) => NOMBRE_DIA[d]).join(", ");
}

async function cargarHorarios() {
  let lista;
  try { lista = await api("/api/horarios"); } catch (e) { avisar("Horarios: " + e.message); return; }
  lista.sort((a, b) => a.hora.localeCompare(b.hora));
  const ul = $("lista-horarios");
  ul.replaceChildren();
  $("sin-horarios").hidden = lista.length > 0;
  for (const h of lista) {
    const li = document.createElement("li");
    li.dataset.activo = h.activo;
    li.innerHTML = `
      <span class="h-hora"></span>
      <span class="h-info"><strong></strong><span></span></span>
      <label class="interruptor"><input type="checkbox" aria-label="Activo"><span></span></label>
      <button class="borrar" aria-label="Borrar horario">×</button>`;
    li.querySelector(".h-hora").textContent = h.hora;
    li.querySelector(".h-info strong").textContent = h.nombre || describir(h);
    li.querySelector(".h-info span").textContent = (h.nombre ? describir(h) + " · " : "") + textoDias(h.dias);
    const check = li.querySelector("input");
    check.checked = h.activo;
    check.addEventListener("change", async () => {
      const { id, ...resto } = h;
      try { await api(`/api/horarios/${id}`, { method: "PUT", body: JSON.stringify({ ...resto, activo: check.checked }) }); }
      catch (e) { avisar("No se pudo guardar: " + e.message); }
      cargarHorarios();
    });
    li.querySelector(".borrar").addEventListener("click", async () => {
      if (!confirm(`¿Borrar el horario de las ${h.hora}?`)) return;
      try { await api(`/api/horarios/${h.id}`, { method: "DELETE" }); } catch (e) { avisar(e.message); }
      cargarHorarios();
    });
    ul.append(li);
  }
}

function prepararFormulario(obtenerEstado) {
  const form = $("form-horario");
  const dias = $("h-dias");
  DIAS.forEach((letra, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = letra;
    b.dataset.dia = i;
    b.setAttribute("aria-label", NOMBRE_DIA[i]);
    b.setAttribute("aria-pressed", "true");
    b.addEventListener("click", () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"));
    dias.append(b);
  });
  for (const [valor, texto] of MODOS) $("h-modo").add(new Option(texto, valor));
  const accion = $("h-accion");
  const alternar = () => {
    const enciende = accion.value === "encender";
    $("h-temp-wrap").hidden = !enciende;
    $("h-modo-wrap").hidden = !enciende;
  };
  accion.addEventListener("change", alternar);
  alternar();

  $("nuevo-horario").addEventListener("click", () => {
    form.hidden = !form.hidden;
    const e = obtenerEstado();
    if (!form.hidden && e) {
      $("h-temp").value = Math.round(e.temperatura);
      $("h-modo").value = e.modo;
    }
  });
  $("h-cancelar").addEventListener("click", () => (form.hidden = true));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const elegidos = [...dias.children].filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => +b.dataset.dia);
    if (!elegidos.length) return avisar("Elige al menos un día");
    const enciende = accion.value === "encender";
    const cuerpo = {
      hora: $("h-hora").value,
      dias: elegidos,
      nombre: $("h-nombre").value.trim(),
      accion: enciende
        ? { encendido: true, temperatura: Math.round(Number($("h-temp").value)), modo: $("h-modo").value }
        : { encendido: false },
    };
    try {
      await api("/api/horarios", { method: "POST", body: JSON.stringify(cuerpo) });
      form.hidden = true;
      form.reset();
      [...dias.children].forEach((b) => b.setAttribute("aria-pressed", "true"));
      alternar();
      avisar("Horario guardado");
      cargarHorarios();
    } catch (e) { avisar("No se pudo guardar: " + e.message); }
  });
}

// ---------- Público ----------
export function iniciarServicio({ guardar, aviso, obtenerEstado }) {
  guardado = guardar;
  avisar = aviso;
  config = guardado.leer("servicio");
  if (config) $("s-url").value = config.url;
  prepararFormulario(obtenerEstado);

  $("form-servicio").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const nuevo = { url: $("s-url").value.trim(), clave: $("s-clave").value };
    const anterior = config;
    config = nuevo;
    $("s-estado").textContent = "Probando…";
    try {
      await api("/api/horarios");
      guardado.poner("servicio", nuevo);
      $("s-clave").value = "";
      $("s-estado").textContent = "Conectado ✓";
      mostrarServicio(true);
    } catch (e) {
      config = anterior;
      $("s-estado").textContent = "No se pudo conectar: " + e.message;
    }
  });

  $("e-guardar-precio").addEventListener("click", async () => {
    const precio = Number($("e-precio").value);
    try {
      await api("/api/config", { method: "PUT", body: JSON.stringify({ precioKwh: precio }) });
      avisar("Precio guardado");
      if (ultimoResumen) pintarEnergia({ ...ultimoResumen, precioKwh: precio });
    } catch (e) { avisar(e.message); }
  });
}

export function mostrarServicio(visible) {
  const activo = visible && !!config;
  $("vista-energia").hidden = !activo;
  $("vista-horarios").hidden = !activo;
  if (config) $("s-estado").textContent = $("s-estado").textContent || "Conectado ✓";
  if (activo) { cargarEnergia(); cargarHorarios(); }
}

export function refrescarConsumo() {
  if (config && !$("vista-energia").hidden) cargarEnergia();
}

export function olvidarServicio() {
  config = null;
  guardado?.quitar("servicio");
  mostrarServicio(false);
}
