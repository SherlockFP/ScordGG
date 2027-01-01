// HTTP istemcisi. Hata durumunda sunucunun Türkçe mesajıyla Error fırlatır.
import { pref } from "./store.js";

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function request(method, path, body, headers = {}) {
  let res;
  try {
    const raw = body instanceof Blob;
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined || raw ? headers : { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Sunucuya ulaşılamadı. Bağlantını kontrol et.", 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.detail || "Bir şeyler ters gitti.", res.status);
  return data;
}

export const get = (path, params) => {
  const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  const url = path + (q.size ? `?${q}` : ""), w = early.get(url);
  if (!w) return request("GET", url);
  early.delete(url);
  return w.data.then(r => r && w.fresh(r) ? r : request("GET", url));
};
const early = new Map();
/** Birazdan istenecek adresi şimdiden ister, ilk `get` yanıtı ondan alır. fresh(yanıt): hâlâ güncel mi? Değilse yeniden sorulur. */
export const warm = (url, fresh) => early.set(url, { data: request("GET", url).catch(() => null), fresh });
export const post = (path, body = {}) => request("POST", path, body);
export const put = (path, body = {}) => request("PUT", path, body);
export const patch = (path, body = {}) => request("PATCH", path, body);
export const del = (path, body) => request("DELETE", path, body);

/** Fotoğrafı en uzun kenarı `max` olacak biçimde WebP yapar (konum bilgisi de silinir). Kazanç yoksa ya da canlandırmalıysa dosyayı olduğu gibi döndürür. */
export async function shrink(file, max = 2560) {
  if (!/^image\/(png|jpeg)$/.test(file.type) || file.size < 400_000) return file;
  if (file.type === "image/png" && /acTL/.test(await file.slice(0, 4096).text())) return file; // canlı PNG
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const ctx = c.getContext("2d"); ctx.imageSmoothingQuality = "high"; ctx.drawImage(img, 0, 0, c.width, c.height); img.close();
  const blob = await new Promise(r => c.toBlob(r, "image/webp", .88));
  return blob?.type === "image/webp" && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".webp", { type: blob.type }) : file;
}

/** Kullanıcının tercihine göre küçültülmüş ya da özgün dosya. */
export const photo = async file => pref("shrink") ? shrink(file) : file;

/** Dosyayı yükler → {url,name,size,type}. onProgress(0..1) isteğe bağlı. */
export function upload(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/uploads");
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.setRequestHeader("X-Filename", encodeURIComponent(file.name || "dosya"));
    xhr.responseType = "json";
    if (onProgress) xhr.upload.onprogress = e => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => xhr.status < 300 ? resolve(xhr.response) : reject(new ApiError(xhr.response?.detail || "Dosya yüklenemedi.", xhr.status));
    xhr.onerror = () => reject(new ApiError("Dosya yüklenemedi. Bağlantını kontrol et.", 0));
    xhr.send(file);
  });
}
