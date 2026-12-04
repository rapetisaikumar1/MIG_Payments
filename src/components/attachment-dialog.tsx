"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, ImageOff, Loader2, Paperclip, Trash2, Upload, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ExistingProof } from "@/components/proof-picker";
import { send, uploadProofFiles } from "@/lib/client-api";
import { checkProofFile, isPdfFile, PROOF_ACCEPT, PROOF_MAX_FILES, proofLimitMessage } from "@/lib/proof-files";

export type AttachmentDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  instalmentId: string;
  /** Who/what the files are for, e.g. "Instalment 2 · Amelia Chen". */
  title: string;
  /** Extra context, e.g. "Due Jan 1, 2027 · CAD 833.33". */
  description?: string;
  existing: ExistingProof[];
  currentUserId: string;
  /** The user may remove anyone's files (payment:verify); otherwise only their own. */
  canRemoveAny: boolean;
};

type Queued = { key: string; file: File; url: string };
type Preview = { src: string; title: string; pdf: boolean };

/**
 * Dialog for attaching transaction screenshots / PDFs to one payment, on their own (no payment
 * fields). Files are queued (browse, drag and drop, or paste anywhere while open), checked with
 * the same rules as the payment dialog's picker, and uploaded together on "Upload".
 * Already attached files can be previewed and, where allowed, removed.
 */
export function AttachmentDialog(props: AttachmentDialogProps) {
  const { open, onOpenChange } = props;
  const [uploading, setUploading] = useState(false);

  function handleOpenChange(next: boolean) {
    // Keep the dialog (and its queue) while an upload is in flight.
    if (!next && uploading) return;
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        data-slot="attachment-dialog"
        className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        showCloseButton={!uploading}
      >
        {/* The panel mounts with the popup and unmounts after it closes, so the queue resets on close. */}
        <AttachmentPanel {...props} uploading={uploading} setUploading={setUploading} close={() => handleOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function AttachmentPanel({
  open,
  onOpenChange,
  instalmentId,
  title,
  description,
  existing,
  currentUserId,
  canRemoveAny,
  uploading,
  setUploading,
  close,
}: AttachmentDialogProps & { uploading: boolean; setUploading: (value: boolean) => void; close: () => void }) {
  const router = useRouter();
  const browseRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const replaceKey = useRef<string | null>(null);
  const nextKey = useRef(0);
  const [queue, setQueue] = useState<Queued[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  // Keyboard focus: the confirm's Cancel takes focus when it opens, and gives it back to the
  // file's Remove button when it closes (both buttons unmount, which would drop focus).
  const refocusRemove = useRef<string | null>(null);

  const attached = existing.filter((proof) => !removed.has(proof.id));
  const room = Math.max(0, PROOF_MAX_FILES - attached.length - queue.length);
  const busy = uploading || removingId !== null;

  // Object URLs: revoke whatever is still queued when the panel unmounts (dialog closed).
  const queueRef = useRef(queue);
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);
  useEffect(() => () => queueRef.current.forEach((item) => URL.revokeObjectURL(item.url)), []);

  function add(list: File[]) {
    if (busy) return;
    const accepted: File[] = [];
    for (const file of list) {
      const problem = checkProofFile(file);
      if (problem) {
        toast.error(problem);
        continue;
      }
      accepted.push(file);
    }
    if (accepted.length > room) {
      toast.error(proofLimitMessage(room));
      accepted.splice(room);
    }
    if (!accepted.length) return;
    setQueue((current) => [
      ...current,
      ...accepted.map((file) => ({ key: `file-${nextKey.current++}`, file, url: URL.createObjectURL(file) })),
    ]);
  }

  function replace(key: string, file: File) {
    const problem = checkProofFile(file);
    if (problem) {
      toast.error(problem);
      return;
    }
    setQueue((current) =>
      current.map((item) => {
        if (item.key !== key) return item;
        URL.revokeObjectURL(item.url);
        return { key: item.key, file, url: URL.createObjectURL(file) };
      }),
    );
  }

  function unqueue(key: string) {
    setQueue((current) =>
      current.filter((item) => {
        if (item.key === key) URL.revokeObjectURL(item.url);
        return item.key !== key;
      }),
    );
  }

  // Paste and drop work anywhere while the dialog is open, not only on the drop zone.
  // A ref keeps the document listeners on the latest `add` without re-subscribing each render.
  const addRef = useRef(add);
  useEffect(() => {
    addRef.current = add;
  });
  useEffect(() => {
    if (!open) return;
    const hasFiles = (event: DragEvent) => Boolean(event.dataTransfer && [...event.dataTransfer.types].includes("Files"));
    const onPaste = (event: ClipboardEvent) => {
      const files: File[] = [];
      for (const item of event.clipboardData?.items ?? []) {
        if (item.kind !== "file") continue;
        const file = item.getAsFile();
        if (!file) continue;
        // Some clipboards give screenshots no name; give them one with the right extension
        // so the saved file keeps a readable name (e.g. "screenshot-2026-12-03-141502.png").
        if (file.name) {
          files.push(file);
        } else {
          const extension = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf" }[file.type] ?? "png";
          const now = new Date();
          const pad = (value: number) => String(value).padStart(2, "0");
          const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
          files.push(new File([file], `screenshot-${stamp}.${extension}`, { type: file.type }));
        }
      }
      if (!files.length) return;
      event.preventDefault();
      addRef.current(files);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      setDragOver(true);
    };
    const onDragLeave = (event: DragEvent) => {
      // relatedTarget is null only when the pointer leaves the window.
      if (!event.relatedTarget) setDragOver(false);
    };
    const onDrop = (event: DragEvent) => {
      setDragOver(false);
      if (!hasFiles(event)) return;
      // Never let the browser navigate to a dropped file while the dialog is open.
      event.preventDefault();
      addRef.current([...(event.dataTransfer?.files ?? [])]);
    };
    document.addEventListener("paste", onPaste);
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("dragleave", onDragLeave);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("dragleave", onDragLeave);
      document.removeEventListener("drop", onDrop);
    };
  }, [open]);

  async function upload() {
    if (!queue.length || busy) return;
    setUploading(true);
    try {
      await uploadProofFiles(
        instalmentId,
        queue.map((item) => item.file),
      );
      const count = queue.length;
      toast.success(`${count} ${count === 1 ? "file" : "files"} attached`);
      router.refresh();
      queue.forEach((item) => URL.revokeObjectURL(item.url));
      setQueue([]);
      setUploading(false);
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not upload the files");
      setUploading(false);
    }
  }

  async function removeExisting(proof: ExistingProof) {
    setRemovingId(proof.id);
    try {
      await send(`/api/proofs/${proof.id}`, "DELETE");
      setRemoved((current) => new Set(current).add(proof.id));
      setConfirmId(null);
      toast.success(`${proof.originalName} removed`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the file");
    } finally {
      setRemovingId(null);
    }
  }

  const count = queue.length;
  const uploadLabel = count === 0 ? "Upload" : count === 1 ? "Upload 1 file" : `Upload ${count} files`;

  return (
    <>
      <DialogHeader className="px-4 pt-4 pb-3">
        <DialogTitle>Attach files</DialogTitle>
        <DialogDescription>
          {title}
          {description ? (
            <>
              {/* Real spaces (not margins) so the accessible description doesn't run the words together. */}{" "}
              <span aria-hidden className="text-subtle-foreground">
                ·
              </span>{" "}
              <span className="tabular">{description}</span>
            </>
          ) : null}
        </DialogDescription>
      </DialogHeader>

      <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-4 overflow-y-auto px-4 pb-4">
        <div
          data-slot="attachment-dropzone"
          data-drag-over={dragOver || undefined}
          role="group"
          aria-label="Add files"
          className={cn(
            "flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-5 text-center transition-colors",
            dragOver ? "border-primary bg-primary-soft" : "border-input bg-card",
          )}
        >
          <Upload aria-hidden className={cn("size-5", dragOver ? "text-primary" : "text-subtle-foreground")} />
          <p className="text-[13px] text-muted-foreground">
            {dragOver ? "Drop to add" : "Drag and drop files here, or paste a screenshot (Ctrl/Cmd+V)"}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || room === 0}
            onClick={() => browseRef.current?.click()}
          >
            Browse files
          </Button>
          <p className="text-xs text-muted-foreground" data-slot="attachment-hint">
            PNG, JPG, WEBP or PDF <span aria-hidden className="text-subtle-foreground">·</span> up to 8 MB each{" "}
            <span aria-hidden className="text-subtle-foreground">·</span>{" "}
            {room === 0 ? (
              "No slots left. Remove a file to add another."
            ) : (
              <span className="whitespace-nowrap tabular">
                {room} of {PROOF_MAX_FILES} slots left
              </span>
            )}
          </p>
          <input
            ref={browseRef}
            type="file"
            multiple
            accept={PROOF_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            data-slot="attachment-input"
            onChange={(event) => {
              add([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
          <input
            ref={replaceRef}
            type="file"
            accept={PROOF_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            data-slot="attachment-replace-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              const key = replaceKey.current;
              event.target.value = "";
              replaceKey.current = null;
              if (file && key) replace(key, file);
            }}
          />
        </div>

        {queue.length ? (
          <FileSection title="Ready to upload" count={queue.length}>
            {queue.map((item) => {
              const name = item.file.name || "Pasted screenshot";
              const pdf = isPdfFile(item.file);
              return (
                <li key={item.key} data-slot="attachment-queued" className="flex items-center gap-3 px-3 py-2">
                  <FilePreviewButton
                    name={name}
                    meta={formatSize(item.file.size)}
                    pdf={pdf}
                    src={item.url}
                    onOpen={() => setPreview({ src: item.url, title: name, pdf })}
                  />
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={`Replace ${name}`}
                      onClick={() => {
                        replaceKey.current = item.key;
                        replaceRef.current?.click();
                      }}
                    >
                      Replace
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={busy}
                      aria-label={`Remove ${name} from the upload`}
                      title="Remove"
                      onClick={() => unqueue(item.key)}
                    >
                      <X />
                    </Button>
                  </div>
                </li>
              );
            })}
          </FileSection>
        ) : null}

        {attached.length ? (
          <FileSection title="Already attached" count={attached.length}>
            {attached.map((proof) => {
              const pdf = proof.contentType === "application/pdf";
              const src = `/api/proofs/${proof.id}`;
              const mayRemove = canRemoveAny || proof.uploadedById === currentUserId;
              const confirming = confirmId === proof.id;
              return (
                <li key={proof.id} data-slot="attachment-existing" data-proof-id={proof.id} className="px-3 py-2">
                  <div className="flex items-center gap-3">
                    <FilePreviewButton
                      name={proof.originalName}
                      meta={formatSize(proof.sizeBytes)}
                      pdf={pdf}
                      src={src}
                      onOpen={() => setPreview({ src, title: proof.originalName, pdf })}
                    />
                    {mayRemove && !confirming ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={busy}
                        aria-label={`Remove ${proof.originalName}`}
                        title="Remove"
                        ref={(element: HTMLButtonElement | null) => {
                          if (element && refocusRemove.current === proof.id) {
                            refocusRemove.current = null;
                            element.focus();
                          }
                        }}
                        onClick={() => setConfirmId(proof.id)}
                      >
                        <Trash2 />
                      </Button>
                    ) : null}
                  </div>
                  {confirming ? (
                    <div
                      role="group"
                      aria-label={`Confirm removing ${proof.originalName}`}
                      data-slot="attachment-remove-confirm"
                      className="mt-2 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 rounded-md bg-danger-soft px-3 py-2"
                    >
                      <p className="min-w-0 flex-1 basis-56 text-[13px] text-danger">
                        Remove this file? If the payment was already verified it goes back to pending verification.
                      </p>
                      <div className="flex shrink-0 gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={removingId === proof.id}
                          autoFocus
                          onClick={() => {
                            refocusRemove.current = proof.id;
                            setConfirmId(null);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={busy}
                          onClick={() => removeExisting(proof)}
                        >
                          {removingId === proof.id ? <Loader2 className="animate-spin" /> : null}
                          {removingId === proof.id ? "Removing…" : "Remove"}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </FileSection>
        ) : null}
      </div>

      <DialogFooter className="mx-0 mb-0 shrink-0">
        <Button type="button" variant="outline" disabled={uploading} onClick={close}>
          Cancel
        </Button>
        <Button type="button" disabled={!count || busy} onClick={upload} data-slot="attachment-upload">
          {uploading ? <Loader2 className="animate-spin" /> : null}
          {uploading ? "Uploading…" : uploadLabel}
        </Button>
      </DialogFooter>

      <Dialog open={Boolean(preview)} onOpenChange={(next) => !next && setPreview(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="truncate">{preview?.title}</DialogTitle>
          </DialogHeader>
          {preview?.pdf ? (
            <iframe title={preview.title} src={preview.src} className="h-[70vh] w-full rounded-md border border-border" />
          ) : preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.src} alt={preview.title} className="max-h-[70vh] w-full rounded-md border border-border bg-muted object-contain" />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function FileSection({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-2" aria-label={title}>
      <h3 className="text-[13px] font-medium text-foreground">
        {title} <span className="font-normal text-muted-foreground tabular">({count})</span>
      </h3>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">{children}</ul>
    </section>
  );
}

/** 40px thumbnail + name + size; the whole block opens the preview. */
function FilePreviewButton({
  name,
  meta,
  pdf,
  src,
  onOpen,
}: {
  name: string;
  meta: string;
  pdf: boolean;
  src: string;
  onOpen: () => void;
}) {
  // A file named .png that isn't really an image can't be drawn; show a plain tile, not a broken image.
  // Tracked per src, so replacing a queued file with a good one shows its thumbnail again.
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const broken = brokenSrc === src;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Preview ${name}`}
      title={name}
      className="group/file flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
    >
      <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted transition-colors group-hover/file:border-ring">
        {pdf ? (
          <span className="flex flex-col items-center gap-0.5 text-[10px] leading-none font-medium text-muted-foreground">
            <FileText aria-hidden className="size-4" />
            PDF
          </span>
        ) : broken ? (
          <ImageOff aria-hidden className="size-4 text-muted-foreground" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt=""
            width={40}
            height={40}
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
            onError={() => setBrokenSrc(src)}
          />
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium text-foreground group-hover/file:underline">{name}</span>
        <span className="block text-xs text-muted-foreground tabular">{meta}</span>
      </span>
    </button>
  );
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type AttachButtonProps = Omit<AttachmentDialogProps, "open" | "onOpenChange"> & {
  size?: "sm" | "default";
  className?: string;
  /** Button text; defaults to "Attach". */
  label?: string;
  /** Paperclip only (label and count go to the accessible name), for tables with no room to spare. */
  iconOnly?: boolean;
};

/** Compact "Attach" button (with the attached-file count) that opens the AttachmentDialog. */
export function AttachButton({ size = "sm", className, label = "Attach", iconOnly = false, ...dialog }: AttachButtonProps) {
  const [open, setOpen] = useState(false);
  const count = dialog.existing.length;
  const counted = count ? `${label}, ${count} attached` : label;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={iconOnly ? (size === "sm" ? "icon-sm" : "icon") : size}
        className={className}
        onClick={() => setOpen(true)}
        title={`Attach files to ${dialog.title}`}
        aria-label={iconOnly ? counted : undefined}
        data-slot="attach-button"
      >
        <Paperclip />
        {iconOnly ? null : label}
        {count && !iconOnly ? (
          <span className="text-muted-foreground tabular">
            <span className="sr-only">, </span>
            {count}
            <span className="sr-only"> attached</span>
          </span>
        ) : null}
      </Button>
      <AttachmentDialog open={open} onOpenChange={setOpen} {...dialog} />
    </>
  );
}
