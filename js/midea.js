// Cliente de la nube de Midea (backend Midea Air, mapp.appsmb.com) para el navegador.
// Detalles del protocolo documentados en servidor/nube_midea.py.
import {
  aHex, cifrarCbc, deHex, descifrarCbc, deUtf8, md5, md5Hex, sha256Hex, unir, utf8,
} from "./cripto.js";

const BASE = "https://mapp.appsmb.com";
const APP_ID = "1117";
const APP_KEY = "ff0cf6f5f0c3471de36341cab3f7a9af";
const CLAVE_FIRMA = utf8("xhdiwjnchekd4d512chdjx5d8e4c394D2D7S");
const SESION_INVALIDA = new Set(["3106", "3144", "3004"]);

export class ErrorNube extends Error {
  constructor(codigo, msg) {
    super(`Midea (${codigo}): ${msg}`);
    this.codigo = String(codigo);
  }
}

const sello = () => new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
const reqId = () => aHex(crypto.getRandomValues(new Uint8Array(16)));
// Igual que unquote_plus(urlencode(sorted(...))) de Python: pares ordenados sin escapar.
const textoFirma = (obj) => Object.keys(obj).sort().map((k) => `${k}=${obj[k]}`).join("&");

function empaquetar(applianceId, trama) {
  const cab = new Uint8Array(40);
  const v = new DataView(cab.buffer);
  cab.set([0x5A, 0x5A, 0x01, 0x10]);
  v.setUint16(4, 40 + trama.length + 16, true);
  cab.set([0x20, 0x00, 0x50, 0x00, 0x00, 0x00], 6);
  const d = new Date();
  cab.set([Math.floor(d.getUTCMilliseconds() / 10), d.getUTCSeconds(), d.getUTCMinutes(), d.getUTCHours(),
    d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear() % 100, Math.floor(d.getUTCFullYear() / 100)], 12);
  v.setBigUint64(20, BigInt(applianceId), true);
  cab.set([0xB6, 0x05, 0x02, 0x04, 0x05, 0x04], 28);
  const paquete = unir(cab, trama);
  return unir(paquete, md5(unir(paquete, CLAVE_FIRMA)));
}

function extraerTrama(datos) {
  if (datos[0] === 0x5A && datos[1] === 0x5A) {
    const largo = datos[4] | (datos[5] << 8);
    return datos.slice(40, largo - 16);
  }
  return datos;
}

const aCsv = (b) => Array.from(b, (x) => (x > 127 ? x - 256 : x)).join(",");
const deCsv = (s) => Uint8Array.from(s.split(",").filter((x) => x.trim()).map((x) => Number(x) & 0xFF));

export class NubeMidea {
  constructor(correo, contrasena) {
    this.correo = correo;
    this.contrasena = contrasena;
    this.sesion = null; // { id, clave, iv }
    this.cola = Promise.resolve();
  }

  async pedir(ruta, datos) {
    const cuerpo = {
      src: APP_ID, format: "2", appId: APP_ID, clientType: "1", language: "en_US",
      reqId: reqId(), stamp: sello(), ...datos,
    };
    if (this.sesion) cuerpo.sessionId = this.sesion.id;
    cuerpo.sign = await sha256Hex(ruta + textoFirma(cuerpo) + APP_KEY);
    const r = await fetch(BASE + ruta, { method: "POST", body: new URLSearchParams(cuerpo) });
    const j = await r.json();
    if (String(j.errorCode) !== "0") throw new ErrorNube(j.errorCode, j.msg ?? "");
    return j.result ?? {};
  }

  // Dos inicios de sesión simultáneos con la misma cuenta se invalidan el loginId entre sí
  // (Midea responde 3144 o, engañosamente, 3102 "contraseña incorrecta"): se reintenta.
  async entrar() {
    for (let intento = 0; ; intento++) {
      try {
        return await this.entrarUnaVez();
      } catch (e) {
        if (!(e instanceof ErrorNube) || !["3144", "3102"].includes(e.codigo) || intento >= 2) throw e;
        await new Promise((r) => setTimeout(r, 400 + Math.random() * 1200));
      }
    }
  }

  async entrarUnaVez() {
    this.sesion = null;
    const { loginId } = await this.pedir("/v1/user/login/id/get", { loginAccount: this.correo });
    const res = await this.pedir("/v1/user/login/new", {
      clientType: "2", encryptVersion: "1", phoneModel: "iOS", phoneSysVNum: "18.7.8",
      terminalId: md5Hex("brisa:" + this.correo),
      loginAccount: this.correo,
      password: await sha256Hex(loginId + (await sha256Hex(this.contrasena)) + APP_KEY),
      iampwd: await sha256Hex(loginId + md5Hex(md5Hex(this.contrasena)) + APP_KEY),
    });
    const digest = await sha256Hex(APP_KEY);
    const k = utf8(digest.slice(0, 16)), iv = utf8(digest.slice(16, 32));
    this.sesion = {
      id: res.sessionId,
      clave: await descifrarCbc(k, iv, deHex(res.accessToken)),
      iv: await descifrarCbc(k, iv, deHex(res.randomData)),
    };
  }

  /** Sesión serializable (para reusarla entre ejecuciones del Worker). */
  exportarSesion() {
    const s = this.sesion;
    return s ? { id: s.id, clave: aHex(s.clave), iv: aHex(s.iv) } : null;
  }
  importarSesion(s) {
    this.sesion = s?.id ? { id: s.id, clave: deHex(s.clave), iv: deHex(s.iv) } : null;
  }

  // Serializa las llamadas (una sesión, un comando a la vez).
  enCola(fn) {
    const p = this.cola.then(fn, fn);
    this.cola = p.catch(() => {});
    return p;
  }

  aparatos() {
    return this.enCola(async () => {
      if (!this.sesion) await this.entrar();
      return (await this.pedir("/v1/appliance/user/list/get", {})).list ?? [];
    });
  }

  /** Manda una trama 0xAA al aire y devuelve la trama 0xAA de respuesta. */
  enviar(applianceId, trama) {
    return this.enCola(async () => {
      for (let intento = 0; intento < 2; intento++) {
        if (!this.sesion) await this.entrar();
        const s = this.sesion;
        const orden = aHex(await cifrarCbc(s.clave, s.iv, utf8(aCsv(empaquetar(applianceId, trama)))));
        try {
          const res = await this.pedir("/v1/appliance/transparent/send/new", {
            applianceId: String(applianceId), funId: "FC02", order: orden,
          });
          const plano = await descifrarCbc(s.clave, s.iv, deHex(res.reply));
          return extraerTrama(deCsv(deUtf8(plano)));
        } catch (e) {
          if (e instanceof ErrorNube && SESION_INVALIDA.has(e.codigo) && intento === 0) {
            this.sesion = null;
            continue;
          }
          throw e;
        }
      }
      throw new Error("No se pudo enviar el comando");
    });
  }
}
