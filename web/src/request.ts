export async function request<T>(
  path: string,
  body?: object,
  method = "POST",
  headers?: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body
      ? {
          method,
          signal,
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { headers, signal },
  );
  if (response.status === 401 && (path !== "session" || !body))
    window.dispatchEvent(new Event("signed-out"));
  const data = await response.json();
  if (!response.ok)
    throw Error(typeof data === "string" ? data : "Request failed");
  return data;
}
