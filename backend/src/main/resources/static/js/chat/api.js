// Klien API halaman chat SSR: token diterbitkan server saat halaman dimuat.
let authToken = "";

export function setToken(value) {
  authToken = value || "";
}

export function currentToken() {
  return authToken;
}

export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export async function api(path, { method = "GET", body, query } = {}) {
  const url = new URL(path, location.origin);
  if (query) for (const [key, value] of Object.entries(query)) if (value != null) url.searchParams.set(key, value);

  const headers = { Accept: "application/json" };
  if (authToken) headers.Authorization = "Bearer " + authToken;
  let payload;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  let res;
  try {
    // Cookie sesi form-login sengaja tidak dikirim: API memakai Bearer dan harus stateless,
    // kalau cookie ikut, rantai API memutar JSESSIONID dan sesi halaman ikut hilang.
    res = await fetch(url, { method, headers, body: payload, credentials: "omit" });
  } catch {
    throw new ApiError(0, "Tidak dapat menghubungi server. Periksa koneksi lalu muat ulang halaman.");
  }

  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (!res.ok) {
    const message = res.status === 401
      ? "Sesi chat kedaluwarsa. Muat ulang halaman untuk memperbarui token."
      : (data && (data.detail || data.message)) || res.statusText || "Permintaan gagal";
    throw new ApiError(res.status, message, data);
  }
  return data;
}