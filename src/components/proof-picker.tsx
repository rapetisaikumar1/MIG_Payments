"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FileText, ImageUp, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type ExistingProof = {
  id: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  driveUrl: string | null;
};

const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);
const MAX_BYTES = 8 * 1024 * 1024;

export function ProofPicker({
  existing,
  pending,
  onAdd,
  onRemovePending,
  compact = false,
}: {
  existing: ExistingProof[];
  pending: File[];
  onAdd: (files: File[]) => void;
  onRemovePending: (index: number) => void;
  compact?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<{ src: string; title: string; pdf: boolean } | null>(null);
  const pendingUrls = useMemo(() => pending.map((file) => ({ file, url: URL.createObjectURL(file) })), [pending]);

  useEffect(() => {
    return () => {
      for (const item of pendingUrls) URL.revokeObjectURL(item.url);
    };
  }, [pendingUrls]);

  function take(list: File[]) {
    const accepted: File[] = [];
    for (const file of list) {
      const named = /\.(png|jpe?g|webp|pdf)$/i.test(file.name);
      if (file.type && !ALLOWED.has(file.type) && !named) {
        toast.error(`${file.name || "That file"} must be a PNG, JPG, WEBP, or PDF`);
        continue;
      }
      if (!file.type && !named) {
        toast.error("Use a PNG, JPG, WEBP, or PDF");
        continue;
      }
      if (file.size > MAX_BYTES) {
        toast.error(`${file.name || "That file"} is larger than 8 MB`);
        continue;
      }
      accepted.push(file);
    }
    if (accepted.length) onAdd(accepted);
  }

  function onPaste(event: React.ClipboardEvent) {
    const files: File[] = [];
    for (const item of event.clipboardData.items) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
    if (!files.length) return;
    event.preventDefault();
    take(files);
  }

  return (
    <div className="grid gap-2" onPaste={onPaste}>
      <div
        tabIndex={0}
        onDragOver={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragOver(false);
          take([...event.dataTransfer.files]);
        }}
        className={cn(
          "flex items-center gap-3 rounded-lg border border-dashed px-3 outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25",
          compact ? "py-2" : "py-3",
          dragOver ? "border-primary bg-primary-soft" : "border-input bg-muted/40 hover:bg-muted/70",
        )}
      >
        {compact ? null : (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground">
            <ImageUp aria-hidden className="size-4" />
          </span>
        )}
        <p className={compact ? "text-xs text-muted-foreground" : "text-[13px] text-muted-foreground"}>
          Drop a screenshot, paste with Ctrl/Cmd+V, or{" "}
          <button
            type="button"
            className="rounded-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:underline focus-visible:ring-3 focus-visible:ring-ring/25"
            onClick={() => inputRef.current?.click()}
          >
            choose a file
          </button>
          .
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          multiple
          className="sr-only"
          onChange={(event) => {
            take([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />
      </div>
      {existing.length || pendingUrls.length ? (
        <div className="flex flex-wrap gap-2">
          {existing.map((proof) => (
            <ProofThumb
              key={proof.id}
              title={proof.originalName}
              pdf={proof.contentType === "application/pdf"}
              src={`/api/proofs/${proof.id}`}
              onOpen={() =>
                setPreview({
                  src: `/api/proofs/${proof.id}`,
                  title: proof.originalName,
                  pdf: proof.contentType === "application/pdf",
                })
              }
            />
          ))}
          {pendingUrls.map((item, index) => (
            <ProofThumb
              key={item.url}
              title={item.file.name || "Pasted screenshot"}
              pdf={item.file.type === "application/pdf"}
              src={item.url}
              pending
              onOpen={() =>
                setPreview({
                  src: item.url,
                  title: item.file.name || "Pasted screenshot",
                  pdf: item.file.type === "application/pdf",
                })
              }
              onRemove={() => onRemovePending(index)}
            />
          ))}
        </div>
      ) : null}
      <Dialog open={Boolean(preview)} onOpenChange={(open) => !open && setPreview(null)}>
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
    </div>
  );
}

function ProofThumb({
  title,
  src,
  pdf,
  pending,
  onOpen,
  onRemove,
}: {
  title: string;
  src: string;
  pdf: boolean;
  pending?: boolean;
  onOpen: () => void;
  onRemove?: () => void;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "block size-16 overflow-hidden rounded-md border bg-card shadow-xs outline-none transition-colors hover:border-ring focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25",
          pending ? "border-primary/40" : "border-border",
        )}
        title={title}
        aria-label={`Open ${title}`}
      >
        {pdf ? (
          <span className="flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-muted-foreground">
            <FileText className="size-4" />
            PDF
          </span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={title} className="h-full w-full object-cover" />
        )}
      </button>
      {pending && onRemove ? (
        <Button
          type="button"
          size="icon-xs"
          variant="outline"
          className="absolute -top-1.5 -right-1.5 rounded-full bg-card shadow-sm"
          onClick={onRemove}
          aria-label={`Remove ${title}`}
        >
          <X />
        </Button>
      ) : null}
    </div>
  );
}

export function ProofGallery({ proofs }: { proofs: ExistingProof[] }) {
  const [preview, setPreview] = useState<ExistingProof | null>(null);
  if (!proofs.length) return <span className="text-subtle-foreground">—</span>;
  return (
    <>
      <div className="flex flex-wrap gap-1">
        {proofs.map((proof) => (
          <button
            key={proof.id}
            type="button"
            className="size-9 overflow-hidden rounded-md border border-border bg-card outline-none transition-colors hover:border-ring focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
            onClick={() => setPreview(proof)}
            title={proof.originalName}
            aria-label={`Open ${proof.originalName}`}
          >
            {proof.contentType === "application/pdf" ? (
              <span className="flex h-full flex-col items-center justify-center text-[9px] font-medium text-muted-foreground">
                <FileText aria-hidden className="size-3.5" />
                PDF
              </span>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/proofs/${proof.id}`} alt={proof.originalName} className="h-full w-full object-cover" />
            )}
          </button>
        ))}
      </div>
      <Dialog open={Boolean(preview)} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="truncate">{preview?.originalName}</DialogTitle>
          </DialogHeader>
          {preview?.contentType === "application/pdf" ? (
            <iframe title={preview.originalName} src={`/api/proofs/${preview.id}`} className="h-[70vh] w-full rounded-md border border-border" />
          ) : preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/proofs/${preview.id}`} alt={preview.originalName} className="max-h-[70vh] w-full rounded-md border border-border bg-muted object-contain" />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
