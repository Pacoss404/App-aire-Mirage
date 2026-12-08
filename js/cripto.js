// Utilidades de bytes y cifrado (WebCrypto + MD5 propio).
import { md5 } from "./md5.js";

const cod = new TextEncoder();
const dec = new TextDecoder();

export const utf8 = (s) => cod.encode(s);
export const deUtf8 = (b) => dec.decode(b);
export const aHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export function deHex(h) {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}
export function unir(...partes) {
  const out = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of partes) { out.set(p, i); i += p.length; }
  return out;
}

export const md5Hex = (s) => aHex(md5(typeof s === "string" ? utf8(s) : s));
export { md5 };

export async function sha256Hex(s) {
  const h = await crypto.subtle.digest("SHA-256", typeof s === "string" ? utf8(s) : s);
  return aHex(new Uint8Array(h));
}

// AES-128-CBC con relleno PKCS#7 (WebCrypto lo aplica solo).
async function claveAes(clave) {
  return crypto.subtle.importKey("raw", clave, { name: "AES-CBC" }, false, ["encrypt", "decrypt"]);
}
export async function cifrarCbc(clave, iv, datos) {
  return new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv }, await claveAes(clave), datos));
}
export async function descifrarCbc(clave, iv, datos) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv }, await claveAes(clave), datos));
}
