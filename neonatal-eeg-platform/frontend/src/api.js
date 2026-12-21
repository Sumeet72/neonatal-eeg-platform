// "same-origin" is for the build that the backend serves itself.
const configured = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
export const API_ORIGIN = configured === "same-origin" ? window.location.origin : configured.replace(/\/$/, "");
export const API_URL = `${API_ORIGIN}/api`;

function message(detail, status) {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d) => d.msg || "Invalid input").join("; ");
  return detail?.message || `The server returned an error (${status}).`;
}

/** Calls the API and throws an Error with a readable message. */
export async function request(path, { token, json, form, as = "json", method } = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: method || (json || form ? "POST" : "GET"),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(json ? { "Content-Type": "application/json" } : {}),
      },
      body: json ? JSON.stringify(json) : form,
    });
  } catch {
    throw new Error("The server cannot be reached. Check that the backend is running.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(message(body.detail, response.status));
    error.status = response.status;
    error.code = body.detail?.code;
    if (Array.isArray(body.detail)) error.fields = Object.fromEntries(body.detail.map((d) => [d.loc?.at(-1), d.msg]));
    if (response.status === 401 && token) window.dispatchEvent(new Event("neuroai-signed-out"));
    throw error;
  }
  return as === "blob" ? response.blob() : response.json();
}

export async function download(path, token, filename) {
  const url = URL.createObjectURL(await request(path, { token, as: "blob" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function clock(seconds) {
  const s = Math.round(seconds);
  const pad = (v) => String(v).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}
