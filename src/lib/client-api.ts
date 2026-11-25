export async function send<T = unknown>(url: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    throw new Error(data.error || "Something went wrong. Try again.");
  }
  return data as T;
}

export async function uploadProofFiles(instalmentId: string, files: File[]) {
  if (!files.length) return;
  const body = new FormData();
  for (const file of files) body.append("file", file);
  const response = await fetch(`/api/instalments/${instalmentId}/proofs`, { method: "POST", body });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(data.error || "Could not upload the screenshot");
}
