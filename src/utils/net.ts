/** Pide un JSON de internet y, si falla, dice qué ha pasado con palabras normales. */
export async function getJson<T>(url: string, who: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch {
    // Safari y WebKit solo dicen «Load failed»; Chromium, «Failed to fetch».
    throw new Error(`No se pudo conectar con ${who}. Revisa tu conexión a internet y vuelve a intentarlo.`);
  }
  if (!res.ok) throw new Error(`${who} no responde bien ahora mismo (error ${res.status}). Prueba dentro de un rato.`);
  return (await res.json()) as T;
}
