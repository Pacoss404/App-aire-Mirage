// Tramas del protocolo de aires Midea (tipo 0xAC).
// Portado de msmart-ng (MIT, (c) 2022-2026 Tucker Kern): msmart/frame.py, crc8.py, device/AC/command.py.

const CRC8 = [
  0x00, 0x5E, 0xBC, 0xE2, 0x61, 0x3F, 0xDD, 0x83, 0xC2, 0x9C, 0x7E, 0x20, 0xA3, 0xFD, 0x1F, 0x41,
  0x9D, 0xC3, 0x21, 0x7F, 0xFC, 0xA2, 0x40, 0x1E, 0x5F, 0x01, 0xE3, 0xBD, 0x3E, 0x60, 0x82, 0xDC,
  0x23, 0x7D, 0x9F, 0xC1, 0x42, 0x1C, 0xFE, 0xA0, 0xE1, 0xBF, 0x5D, 0x03, 0x80, 0xDE, 0x3C, 0x62,
  0xBE, 0xE0, 0x02, 0x5C, 0xDF, 0x81, 0x63, 0x3D, 0x7C, 0x22, 0xC0, 0x9E, 0x1D, 0x43, 0xA1, 0xFF,
  0x46, 0x18, 0xFA, 0xA4, 0x27, 0x79, 0x9B, 0xC5, 0x84, 0xDA, 0x38, 0x66, 0xE5, 0xBB, 0x59, 0x07,
  0xDB, 0x85, 0x67, 0x39, 0xBA, 0xE4, 0x06, 0x58, 0x19, 0x47, 0xA5, 0xFB, 0x78, 0x26, 0xC4, 0x9A,
  0x65, 0x3B, 0xD9, 0x87, 0x04, 0x5A, 0xB8, 0xE6, 0xA7, 0xF9, 0x1B, 0x45, 0xC6, 0x98, 0x7A, 0x24,
  0xF8, 0xA6, 0x44, 0x1A, 0x99, 0xC7, 0x25, 0x7B, 0x3A, 0x64, 0x86, 0xD8, 0x5B, 0x05, 0xE7, 0xB9,
  0x8C, 0xD2, 0x30, 0x6E, 0xED, 0xB3, 0x51, 0x0F, 0x4E, 0x10, 0xF2, 0xAC, 0x2F, 0x71, 0x93, 0xCD,
  0x11, 0x4F, 0xAD, 0xF3, 0x70, 0x2E, 0xCC, 0x92, 0xD3, 0x8D, 0x6F, 0x31, 0xB2, 0xEC, 0x0E, 0x50,
  0xAF, 0xF1, 0x13, 0x4D, 0xCE, 0x90, 0x72, 0x2C, 0x6D, 0x33, 0xD1, 0x8F, 0x0C, 0x52, 0xB0, 0xEE,
  0x32, 0x6C, 0x8E, 0xD0, 0x53, 0x0D, 0xEF, 0xB1, 0xF0, 0xAE, 0x4C, 0x12, 0x91, 0xCF, 0x2D, 0x73,
  0xCA, 0x94, 0x76, 0x28, 0xAB, 0xF5, 0x17, 0x49, 0x08, 0x56, 0xB4, 0xEA, 0x69, 0x37, 0xD5, 0x8B,
  0x57, 0x09, 0xEB, 0xB5, 0x36, 0x68, 0x8A, 0xD4, 0x95, 0xCB, 0x29, 0x77, 0xF4, 0xAA, 0x48, 0x16,
  0xE9, 0xB7, 0x55, 0x0B, 0x88, 0xD6, 0x34, 0x6A, 0x2B, 0x75, 0x97, 0xC9, 0x4A, 0x14, 0xF6, 0xA8,
  0x74, 0x2A, 0xC8, 0x96, 0x15, 0x4B, 0xA9, 0xF7, 0xB6, 0xE8, 0x0A, 0x54, 0xD7, 0x89, 0x6B, 0x35,
];

export function crc8(datos) {
  let c = 0;
  for (const b of datos) c = CRC8[(c ^ b) & 0xFF];
  return c;
}
const checksum = (datos) => (~datos.reduce((s, b) => s + b, 0) + 1) & 0xFF;

const TIPO_AC = 0xAC;
const CONSULTA = 0x03;
const CONTROL = 0x02;
let idMensaje = 0;

function trama(tipoTrama, datos) {
  idMensaje = (idMensaje + 1) & 0xFF;
  const carga = [...datos, idMensaje];
  carga.push(crc8(carga));
  const t = [0xAA, carga.length + 10, TIPO_AC, 0, 0, 0, 0, 0, 0, tipoTrama, ...carga];
  t.push(checksum(t.slice(1)));
  return Uint8Array.from(t);
}

export const MODOS = { auto: 1, frio: 2, seco: 3, calor: 4, ventilador: 5 };
const MODO_DE = { 1: "auto", 2: "frio", 3: "seco", 4: "calor", 5: "ventilador", 6: "seco" };
export const VENTILADORES = { silencio: 20, baja: 40, media: 60, alta: 80, maxima: 100, auto: 102 };

export function ventiladorDe(n) {
  if (n == null || n > 100) return "auto";
  let mejor = "baja";
  for (const [k, v] of Object.entries(VENTILADORES)) {
    if (k !== "auto" && Math.abs(v - n) < Math.abs(VENTILADORES[mejor] - n)) mejor = k;
  }
  return mejor;
}

export function consultaEstado() {
  return trama(CONSULTA, [0x41, 0x81, 0x00, 0xFF, 0x03, 0xFF, 0x00, 0x02, ...new Array(12).fill(0), 0x03]);
}

function decodificarTemporizador(byte, resto) {
  if (!(byte & 0x80) || byte === 0x7F || byte === 0xFF) return null;
  return ((byte & 0x7C) >> 2) * 60 + (byte & 0x3) * 15 + resto;
}

// Oscilación (swing): vertical = 0xC, horizontal = 0x3.
const OSC_V = 0xC, OSC_H = 0x3;

/**
 * Comando de control que conserva el estado actual `e` (de leerEstado) y aplica solo `c`:
 * encendido, temperatura, modo, ventilador ("auto" | nombre | 1-100), oscV, oscH, eco, turbo, ionizador.
 * Los temporizadores del aire se reenvían tal cual (por la nube el aire no los acepta).
 */
export function comandoControl(e, c = {}) {
  const v = (x, d) => (x === undefined || x === null ? d : x);
  const encendido = v(c.encendido, e.encendido);
  const temp = v(c.temperatura, e.temperatura);
  const modo = c.modo ? MODOS[c.modo] : e.modoNum;
  const vent = c.ventilador === undefined ? e.ventiladorNum
    : typeof c.ventilador === "number" ? Math.min(100, Math.max(1, Math.round(c.ventilador)))
    : VENTILADORES[c.ventilador];
  const oscV = v(c.oscV, e.oscV), oscH = v(c.oscH, e.oscH);
  const osc = (e.oscilacion & ~(OSC_V | OSC_H)) | (oscV ? OSC_V : 0) | (oscH ? OSC_H : 0);
  const turbo = v(c.turbo, e.turbo), eco = v(c.eco, e.eco), ion = v(c.ionizador, e.purificador);

  const entero = Math.trunc(temp);
  let t = 0, tAlt = 0;
  if (entero >= 17 && entero <= 30) t = (entero - 16) & 0xF;
  else tAlt = (entero - 12) & 0x1F;
  if (temp % 1 > 0) t |= 0x10;

  const k = e.crudo;

  return trama(CONTROL, [
    0x40,
    0x02 | 0x40 | (encendido ? 1 : 0), // fuente app + pitido + encendido
    t | ((modo & 0x7) << 5),
    vent,
    k.timerOn, k.timerOff, ((k.restoOn & 0xF) << 4) | (k.restoOff & 0xF),
    0x30 | (osc & 0x3F),
    (e.followMe ? 0x80 : 0) | (turbo ? 0x20 : 0),
    (eco ? 0x80 : 0) | (ion ? 0x20 : 0) | (e.calorAux ? 0x08 : 0),
    (e.dormir ? 0x01 : 0) | (turbo ? 0x02 : 0) | (e.fahrenheit ? 0x04 : 0),
    0, 0, 0, 0, 0, 0, 0,
    tAlt,
    e.humedad & 0x7F,
    0,
    e.anticongelante ? 0x80 : 0,
    e.calorAuxIndep ? 0x08 : 0,
    0,
  ]);
}

function temperaturaDe(dato, decimales, fahrenheit) {
  if (dato === 0xFF) return null;
  const t = (dato - 50) / 2;
  if (!fahrenheit && decimales) return Math.trunc(t) + (t >= 0 ? decimales : -decimales);
  if (decimales >= 0.5) return Math.trunc(t) + (t >= 0 ? 0.5 : -0.5);
  return t;
}

/** Valida una trama 0xAA de respuesta de estado (0xC0) y la convierte en objeto. */
export function leerEstado(t) {
  if (t[0] !== 0xAA || t.length < 12) throw new Error("Trama inválida");
  if (checksum(Array.from(t.slice(1, -1))) !== t[t.length - 1]) throw new Error("Checksum inválido");
  if (t[2] !== TIPO_AC) throw new Error("No es un aire acondicionado");
  if (t[10] !== 0xC0) throw new Error(`Respuesta inesperada 0x${t[10].toString(16)}`);
  const p = t.slice(10, -2);
  const fahrenheit = !!(p[10] & 0x4);
  let temperatura = (p[2] & 0xF) + 16 + (p[2] & 0x10 ? 0.5 : 0);
  const alt = p[13] & 0x1F;
  if (alt) temperatura = alt + 12 + (p[2] & 0x10 ? 0.5 : 0);
  const modoNum = (p[2] >> 5) & 0x7;
  const ventiladorNum = p[3] & 0x7F;
  return {
    encendido: !!(p[1] & 0x1),
    temperatura,
    modo: MODO_DE[modoNum] ?? "auto",
    ventilador: ventiladorDe(ventiladorNum),
    temperaturaCuarto: temperaturaDe(p[11], (p[15] & 0xF) / 10, fahrenheit),
    temperaturaExterior: temperaturaDe(p[12], (p[15] >> 4) / 10, fahrenheit),
    encenderEnMin: decodificarTemporizador(p[4], (p[6] >> 4) & 0xF),
    apagarEnMin: decodificarTemporizador(p[5], p[6] & 0xF),
    // Campos que hay que conservar al mandar cambios:
    modoNum, ventiladorNum,
    oscilacion: p[7] & 0xF,
    oscV: (p[7] & OSC_V) !== 0,
    oscH: (p[7] & OSC_H) !== 0,
    ventiladorAuto: ventiladorNum > 100,
    turbo: !!(p[8] & 0x20) || !!(p[10] & 0x2),
    calorAuxIndep: !!(p[8] & 0x40),
    followMe: !!(p[8] & 0x80),
    eco: !!(p[9] & 0x10),
    purificador: !!(p[9] & 0x20),
    calorAux: !!(p[9] & 0x08),
    dormir: !!(p[10] & 0x1),
    fahrenheit,
    humedad: p.length >= 20 ? p[19] & 0x7F : 40,
    anticongelante: p.length >= 22 ? !!(p[21] & 0x80) : false,
    crudo: { timerOn: p[4], timerOff: p[5], restoOn: (p[6] >> 4) & 0xF, restoOff: p[6] & 0xF },
  };
}

// ---------- Energía (consulta de grupo 4) ----------
export function consultaEnergia() {
  return trama(CONSULTA, [0x41, 0x21, 0x01, 0x40 | 4, ...new Array(16).fill(0)]);
}

/**
 * Contador del compresor de la corrida actual (bytes 12-13 de la respuesta 0xC1/0x44).
 * Verificado en el Magnum 22: sube ~1 por minuto con el compresor a tope, se detiene con el
 * compresor en reposo y se reinicia al cambiar de modo o apagar. Unidad supuesta: 0.01 kWh.
 */
export function leerEnergia(t) {
  if (t[0] !== 0xAA || checksum(Array.from(t.slice(1, -1))) !== t[t.length - 1]) throw new Error("Trama inválida");
  const p = t.slice(10, -2);
  if (p[0] !== 0xC1 || p[3] !== 0x44) throw new Error("No es respuesta de energía");
  return { contador: (p[12] << 8) | p[13], potenciaW: ((p[16] << 16) | (p[17] << 8) | p[18]) / 10 };
}

// ---------- Compresor (consulta de grupo 1: unidad exterior) ----------
export function consultaCompresor() {
  return trama(CONSULTA, [0x41, 0x21, 0x01, 0x40 | 1, ...new Array(16).fill(0)]);
}

/**
 * Datos de la unidad exterior. Verificado en el Magnum 22 (2026-12-08): ~66 Hz, 3 A y 249 V
 * calentando; 0 Hz en reposo. La corriente viene en amperes enteros (resolución gruesa).
 */
export function leerCompresor(t) {
  if (t[0] !== 0xAA || checksum(Array.from(t.slice(1, -1))) !== t[t.length - 1]) throw new Error("Trama inválida");
  const p = t.slice(10, -2);
  if (p[0] !== 0xC1 || p[3] !== 0x41) throw new Error("No es respuesta del compresor");
  const frecuencia = p[4];
  const serpentinInterior = (p[11] - 30) / 2;
  const cuarto = (p[10] - 30) / 2;
  let accion = "reposo";
  if (frecuencia > 0) accion = serpentinInterior > cuarto + 3 ? "calentando" : serpentinInterior < cuarto - 3 ? "enfriando" : "trabajando";
  return {
    frecuencia,
    frecuenciaObjetivo: p[5],
    corriente: p[7],
    voltaje: p[8],
    cuarto,
    serpentinInterior,
    serpentinExterior: (p[12] - 50) / 2,
    exterior: (p[13] - 50) / 2,
    descarga: p[14],
    accion,
    // Potencia aproximada solo con el compresor en marcha (factor de potencia supuesto 0.9).
    potenciaW: frecuencia > 0 ? Math.round(p[7] * p[8] * 0.9) : null,
  };
}
