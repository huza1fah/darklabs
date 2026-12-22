export const query = (o: object) =>
  new URLSearchParams(
    Object.entries(o)
      .filter(([, v]) => !!v)
      .map(([k, v]) => [k, String(v)]),
  ).toString()

export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public demo = false,
  ) {
    super(message)
  }
}

export async function api<T = any>(path: string, payload?: object): Promise<T> {
  let r: Response
  try {
    r = await fetch(path, {
      cache: "no-store",
      ...(payload
        ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }
        : {}),
    })
  } catch {
    throw new RequestError("The portal can’t be reached. Check your connection and try again.", 0)
  }
  const data = await r.json().catch(() => null)
  if (!r.ok || data === null)
    throw new RequestError(
      data?.error ||
        (r.status === 429 ? "Too many attempts. Wait a few minutes, then try again." : data?.message) ||
        "That didn’t load. Try again in a moment.",
      r.status,
      data?.demo,
    )
  return data
}
