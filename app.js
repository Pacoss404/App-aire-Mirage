// Brisa: control del aire hablando directo con la nube de Midea (sin servidor propio).
import { ErrorNube, NubeMidea } from "./js/midea.js";
import { comandoControl, consultaCompresor, consultaEstado, leerCompresor, leerEstado } from "./js/protocolo.js";
import { iniciarServicio, mostrarServicio, olvidarServicio, refrescarConsumo } from "./js/servicio.js";

// Personalizado para el Mirage Magnum 22 Inverter: funciones según lo que el propio aire
// reporta (consulta de capacidades B5): grados enteros 16–30, ventilador 1–100 % + auto,
// oscilación vertical/horizontal, eco, turbo e ionizador.
const MODOS = [["frio", "Frío"], ["calor", "Calor"], ["seco", "Seco"], ["ventilador", "Ventilar"], ["auto", "Auto"]];
const ETIQUETA = Object.fromEntries(MODOS);
const FUNCIONES = [
  // [campo del estado, campo del comando, texto, modos en que aplica (null = todos)]
  ["oscV", "oscV", "Oscilar ↕", null],
  ["oscH", "oscH", "Oscilar ↔", null],
  ["eco", "eco", "Eco", ["frio"]],
  ["turbo", "turbo", "Turbo", ["frio", "calor"]],
  ["purificador", "ionizador", "Ionizador", null],
];
const TEMP_MIN = 16, TEMP_MAX = 30, PASO = 1;
const ARCO = 405; // largo visible del arco del dial (de 540)
const CADA_MS = 10000;

const $ = (id) => document.getElementById(id);
const VISTAS = ["vista-login", "vista-aparatos", "vista-control", "vista-cuenta"];

// ---------- Guardado local (puede fallar en modo privado) ----------
const guardado = {
  leer(k) { try { return JSON.parse(localStorage.getItem("brisa:" + k)); } catch { return null; } },
  poner(k, v) { try { localStorage.setItem("brisa:" + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
  quitar(k) { try { localStorage.removeItem("brisa:" + k); } catch { /* nada */ } },
};

let nube = null;
let aparato = null; // { id, nombre }
let estado = null;
let pendienteTemp = null;
let temporizadorTemp = null;
let ocupado = false;
let sondeo = null;

// ---------- Utilidades de interfaz ----------
function mostrar(...vistas) {
  for (const v of VISTAS) $(v).hidden = !vistas.includes(v);
  mostrarServicio(vistas.includes("vista-control"));
  $("menu").hidden = !nube || vistas.includes("vista-login");
}

function avisar(texto) {
  const el = $("aviso");
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(avisar.t);
  avisar.t = setTimeout(() => (el.hidden = true), 3500);
}

function conexion(ok, texto) {
  $("conexion").textContent = texto;
  $("conexion").classList.toggle("error", !ok);
}

function mensajeError(e) {
  if (!navigator.onLine) return "Sin internet";
  if (e instanceof ErrorNube) {
    if (["3102", "3101", "3105"].includes(e.codigo)) return "Correo o contraseña incorrectos. Si es correcta, espera unos segundos e inténtalo de nuevo.";
    return e.message;
  }
  if (e instanceof TypeError) return "No se pudo contactar a Midea";
  return e.message || "Error desconocido";
}

const grados = (t) => (t == null ? "--°" : `${Number(t).toFixed(1).replace(/\.0$/, "")}°`);

// ---------- Sesión ----------
async function entrar(correo, contrasena) {
  const n = new NubeMidea(correo, contrasena);
  const lista = (await n.aparatos()).filter((a) => String(a.type).toLowerCase() === "0xac");
  nube = n;
  guardado.poner("cuenta", { correo, contrasena });
  $("c-correo").textContent = correo;
  return lista;
}

function salir() {
  detenerSondeo();
  guardado.quitar("cuenta");
  guardado.quitar("aparato");
  olvidarServicio();
  nube = null;
  aparato = null;
  estado = null;
  $("form-login").reset();
  conexion(true, "Sin sesión");
  mostrar("vista-login");
}

function elegirAparato(lista) {
  const ul = $("lista-aparatos");
  ul.replaceChildren();
  for (const a of lista) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.className = "boton-lista";
    b.textContent = a.name || `Aire ${a.id}`;
    b.addEventListener("click", () => usarAparato({ id: a.id, nombre: a.name || "Aire" }));
    li.append(b);
    ul.append(li);
  }
  $("c-cambiar-aire").hidden = lista.length < 2;
  mostrar("vista-aparatos");
}

function usarAparato(a) {
  aparato = a;
  guardado.poner("aparato", a);
  $("t-control").textContent = a.nombre;
  mostrar("vista-control");
  conexion(true, "Conectando…");
  cargarEstado();
  iniciarSondeo();
}

// ---------- Estado del aire ----------
async function cargarEstado() {
  if (ocupado || !nube || !aparato) return;
  try {
    pintar(leerEstado(await nube.enviar(aparato.id, consultaEstado())));
    conexion(true, "Conectado");
  } catch (e) {
    conexion(false, mensajeError(e));
    return;
  }
  cargarCompresor();
}

const ACCION_COMPRESOR = { reposo: "En reposo", calentando: "Calentando", enfriando: "Enfriando", trabajando: "Trabajando" };
async function cargarCompresor() {
  let c;
  try { c = leerCompresor(await nube.enviar(aparato.id, consultaCompresor())); } catch { return; }
  $("compresor").hidden = false;
  $("cp-punto").dataset.accion = c.accion;
  $("cp-estado").textContent = c.frecuencia > 0 ? `${ACCION_COMPRESOR[c.accion]} · ${c.frecuencia} Hz`
    : c.frecuenciaObjetivo > 0 ? "Por arrancar" : "En reposo";
  $("cp-potencia").textContent = c.potenciaW ? `≈ ${c.potenciaW} W` : "";
  $("cp-frec").textContent = `${c.frecuencia} Hz`;
  $("cp-obj").textContent = `${c.frecuenciaObjetivo} Hz`;
  $("cp-corr").textContent = `${c.corriente} A`;
  $("cp-volt").textContent = `${c.voltaje} V`;
  $("cp-si").textContent = grados(c.serpentinInterior);
  $("cp-se").textContent = grados(c.serpentinExterior);
  $("cp-desc").textContent = `${c.descarga}°`;
}

async function cambiar(cambios) {
  if (!estado) return;
  ocupado = true;
  try {
    // Partir siempre del estado real más reciente para no pisar nada.
    const actual = leerEstado(await nube.enviar(aparato.id, consultaEstado()));
    const resp = await nube.enviar(aparato.id, comandoControl(actual, cambios));
    try { pintar(leerEstado(resp)); } catch { pintar(leerEstado(await nube.enviar(aparato.id, consultaEstado()))); }
    conexion(true, "Conectado");
  } catch (e) {
    avisar("No se pudo aplicar: " + mensajeError(e));
  } finally {
    ocupado = false;
  }
}

function pintar(e) {
  estado = e;
  const temp = pendienteTemp ?? e.temperatura;
  $("cuarto").textContent = grados(e.temperaturaCuarto);
  $("exterior").textContent = grados(e.temperaturaExterior);
  $("objetivo").textContent = grados(temp);

  const dial = $("dial");
  dial.dataset.encendido = e.encendido;
  dial.dataset.modo = e.modo;
  const fraccion = (temp - TEMP_MIN) / (TEMP_MAX - TEMP_MIN);
  $("avance").style.strokeDasharray = `${Math.max(0.01, fraccion) * ARCO} 540`;
  const textoVent = e.ventiladorAuto ? "Auto" : `${e.ventiladorNum} %`;
  $("resumen").textContent = e.encendido ? `${ETIQUETA[e.modo]} · ${textoVent}` : "Apagado";

  $("encender").setAttribute("aria-pressed", e.encendido);
  $("encender-texto").textContent = e.encendido ? "Apagar" : "Encender";
  $("bajar").disabled = temp <= TEMP_MIN;
  $("subir").disabled = temp >= TEMP_MAX;
  marcar("modos", e.modo);

  // Ventilador: no tocar el control mientras el usuario lo arrastra.
  $("vent-auto").setAttribute("aria-pressed", e.ventiladorAuto);
  if (!arrastrandoVent) {
    $("vent-valor").textContent = textoVent;
    if (!e.ventiladorAuto) $("vent-rango").value = e.ventiladorNum;
  }
  $("vent-rango").classList.toggle("inactivo", e.ventiladorAuto);

  for (const b of $("funciones").children) {
    const [campo, , , modos] = FUNCIONES[b.dataset.i];
    b.setAttribute("aria-pressed", !!e[campo]);
    b.disabled = !!modos && !modos.includes(e.modo);
  }
}

function marcar(contenedor, valor) {
  for (const b of $(contenedor).children) b.setAttribute("aria-checked", b.dataset.valor === valor);
}

function segmentos(contenedor, opciones, campo) {
  for (const [valor, texto] of opciones) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.dataset.valor = valor;
    b.textContent = texto;
    b.addEventListener("click", () => estado && estado[campo] !== valor && cambiar({ [campo]: valor }));
    $(contenedor).append(b);
  }
}

function ajustarTemp(delta) {
  if (!estado) return;
  const base = Math.round(pendienteTemp ?? estado.temperatura);
  pendienteTemp = Math.min(TEMP_MAX, Math.max(TEMP_MIN, base + delta));
  pintar(estado);
  // Junta toques seguidos en un solo envío.
  clearTimeout(temporizadorTemp);
  temporizadorTemp = setTimeout(async () => {
    const t = pendienteTemp;
    await cambiar({ temperatura: t });
    if (pendienteTemp === t) pendienteTemp = null;
    if (estado) pintar(estado);
  }, 700);
}

function iniciarSondeo() {
  detenerSondeo();
  sondeo = setInterval(() => document.visibilityState === "visible" && cargarEstado(), CADA_MS);
}
function detenerSondeo() { clearInterval(sondeo); }

// ---------- Eventos ----------
segmentos("modos", MODOS, "modo");
$("bajar").addEventListener("click", () => ajustarTemp(-PASO));
$("subir").addEventListener("click", () => ajustarTemp(PASO));

let arrastrandoVent = false;
const rango = $("vent-rango");
rango.addEventListener("input", () => {
  arrastrandoVent = true;
  $("vent-valor").textContent = `${rango.value} %`;
  rango.classList.remove("inactivo");
});
rango.addEventListener("change", async () => {
  await cambiar({ ventilador: Number(rango.value) });
  arrastrandoVent = false;
  if (estado) pintar(estado);
});
$("vent-auto").addEventListener("click", () => estado && !estado.ventiladorAuto && cambiar({ ventilador: "auto" }));

FUNCIONES.forEach(([campo, comando, texto], i) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "chip";
  b.dataset.i = i;
  b.textContent = texto;
  b.setAttribute("aria-pressed", "false");
  b.addEventListener("click", () => estado && cambiar({ [comando]: !estado[campo] }));
  $("funciones").append(b);
});
$("encender").addEventListener("click", () => estado && cambiar({ encendido: !estado.encendido }));

$("form-login").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const boton = $("l-entrar");
  boton.disabled = true;
  boton.textContent = "Entrando…";
  $("l-error").hidden = true;
  try {
    const lista = await entrar($("l-correo").value.trim(), $("l-contrasena").value);
    if (!lista.length) throw new Error("Tu cuenta no tiene ningún aire acondicionado");
    if (lista.length === 1) usarAparato({ id: lista[0].id, nombre: lista[0].name || "Aire" });
    else elegirAparato(lista);
  } catch (e) {
    nube = null;
    $("l-error").textContent = mensajeError(e);
    $("l-error").hidden = false;
  } finally {
    boton.disabled = false;
    boton.textContent = "Entrar";
  }
});

$("menu").addEventListener("click", () => {
  const abierta = !$("vista-cuenta").hidden;
  $("vista-cuenta").hidden = abierta;
  if (!abierta) $("vista-cuenta").scrollIntoView({ behavior: "smooth" });
});
$("c-salir").addEventListener("click", () => confirm("¿Cerrar sesión en este dispositivo?") && salir());
$("c-cambiar-aire").addEventListener("click", async () => {
  try { elegirAparato((await nube.aparatos()).filter((a) => String(a.type).toLowerCase() === "0xac")); }
  catch (e) { avisar(mensajeError(e)); }
});

document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && cargarEstado());
window.addEventListener("online", cargarEstado);

iniciarServicio({ guardar: guardado, aviso: avisar, obtenerEstado: () => estado });
setInterval(() => document.visibilityState === "visible" && refrescarConsumo(), 5 * 60 * 1000);

// ---------- Arranque ----------
const VERSION_APP = "7";
$("version").textContent = `Brisa versión ${VERSION_APP}`;
const tema = new URLSearchParams(location.search).get("tema");
if (tema === "claro" || tema === "oscuro") document.documentElement.dataset.theme = tema === "claro" ? "light" : "dark";

(function arrancar() {
  const cuenta = guardado.leer("cuenta");
  const elegido = guardado.leer("aparato");
  if (cuenta?.correo && cuenta?.contrasena) {
    nube = new NubeMidea(cuenta.correo, cuenta.contrasena);
    $("c-correo").textContent = cuenta.correo;
    if (elegido?.id) return usarAparato(elegido);
    entrar(cuenta.correo, cuenta.contrasena)
      .then((lista) => (lista.length === 1 ? usarAparato({ id: lista[0].id, nombre: lista[0].name || "Aire" }) : elegirAparato(lista)))
      .catch((e) => { conexion(false, mensajeError(e)); mostrar("vista-login"); });
    return;
  }
  conexion(true, "Sin sesión");
  mostrar("vista-login");
})();

if ("serviceWorker" in navigator) {
  // Al abrir, busca versión nueva; si hay, la activa y recarga una sola vez.
  const habia = !!navigator.serviceWorker.controller;
  let recargado = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (habia && !recargado) { recargado = true; location.reload(); }
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
    .then((r) => {
      r.update();
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && r.update());
    })
    .catch(() => { /* la app funciona sin SW */ });
}
