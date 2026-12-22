export async function request<T>(
  path: string,
  body?: object,
  method = "POST",
): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body
      ? {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (response.status === 401 && (path !== "session" || !body))
    window.dispatchEvent(new Event("signed-out"));
  const data = await response.json();
  if (!response.ok)
    throw Error(typeof data === "string" ? data : "Request failed");
  return data;
}
