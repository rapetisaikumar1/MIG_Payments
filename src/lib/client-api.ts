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

type ProofUploadPlan =
  | { mode: "form" }
  | { mode: "direct"; uploads: { path: string; signedUrl: string; contentType: string }[] };

async function readUploadResponse<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(data.error || "Could not upload the screenshot");
  return data as T;
}

export async function uploadProofFiles(instalmentId: string, files: File[]) {
  if (!files.length) return;
  const url = `/api/instalments/${instalmentId}/proofs`;
  // Ask the server how to upload: straight to storage via signed URLs, or as multipart form data.
  const plan = await readUploadResponse<ProofUploadPlan>(
    await fetch(`${url}/uploads`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ files: files.map((file) => ({ name: file.name, type: file.type, size: file.size })) }),
    }),
  );

  if (plan.mode !== "direct") {
    const body = new FormData();
    for (const file of files) body.append("file", file);
    await readUploadResponse(await fetch(url, { method: "POST", body }));
    return;
  }

  await Promise.all(
    plan.uploads.map(async (upload, index) => {
      const response = await fetch(upload.signedUrl, {
        method: "PUT",
        headers: { "content-type": upload.contentType, "x-upsert": "false" },
        body: files[index],
      });
      if (!response.ok) throw new Error("Could not upload the screenshot");
    }),
  );
  await readUploadResponse(
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploads: plan.uploads.map((upload, index) => ({
          path: upload.path,
          originalName: files[index].name || "screenshot",
          declaredType: files[index].type,
        })),
      }),
    }),
  );
}
