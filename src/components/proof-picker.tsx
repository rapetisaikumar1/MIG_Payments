"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FileText, ImageUp, Paperclip, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type ExistingProof = {
  id: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  driveUrl: string | null;
};

const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 8;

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
  const [listOpen, setListOpen] = useState(false);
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
    // A payment holds at most MAX_FILES; say so instead of silently dropping the extra files.
    const room = Math.max(0, MAX_FILES - existing.length - pending.length);
    if (accepted.length > room) {
      toast.error(`A payment can have at most ${MAX_FILES} files. ${room ? `Only ${room} more can be added.` : "Remove one first."}`);
      accepted.splice(room);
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

  const dropHandlers = {
    onDragOver: (event: React.DragEvent) => {
      event.preventDefault();
      setDragOver(true);
    },
    onDragLeave: () => setDragOver(false),
    onDrop: (event: React.DragEvent) => {
      event.preventDefault();
      setDragOver(false);
      take([...event.dataTransfer.files]);
    },
  };

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept="image/png,image/jpeg,image/webp,application/pdf"
      multiple
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(event) => {
        take([...(event.target.files ?? [])]);
        event.target.value = "";
      }}
    />
  );

  const previewDialog = (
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
  );

  const existingItems = existing.map((proof) => ({
    key: proof.id,
    title: proof.originalName,
    pdf: proof.contentType === "application/pdf",
    src: `/api/proofs/${proof.id}`,
    pending: false,
    remove: undefined as (() => void) | undefined,
  }));
  const pendingItems = pendingUrls.map((item, index) => ({
    key: item.url,
    title: item.file.name || "Pasted screenshot",
    pdf: item.file.type === "application/pdf",
    src: item.url,
    pending: true,
    remove: () => onRemovePending(index),
  }));
  const items = [...existingItems, ...pendingItems];

  // Compact: one small "Attach" button (click to pick, drop files on it, or paste while it has
  // focus) plus a "[thumb] N" button that lists the files (open / remove) in a popover.
  // Keeps table rows at control height however many files are queued.
  if (compact) {
    return (
      <div className="inline-flex shrink-0 items-center" onPaste={onPaste} {...dropHandlers}>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => inputRef.current?.click()}
          title="Drop a screenshot, paste with Ctrl/Cmd+V, or choose a file."
          aria-label="Attach transaction screenshot. Drop a screenshot, paste with Ctrl/Cmd+V, or choose a file."
          className={cn(items.length && "rounded-r-none", dragOver && "border-primary bg-primary-soft")}
        >
          <Paperclip />
          Attach
        </Button>
        {fileInput}
        {items.length ? (
          <Popover open={listOpen} onOpenChange={setListOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="-ml-px gap-1 rounded-l-none px-2 tabular"
                  aria-label={`${items.length} ${items.length === 1 ? "file" : "files"} attached`}
                />
              }
            >
              {items[0].pdf ? (
                <FileText aria-hidden />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={items[0].src} alt="" className="size-4 rounded-sm border border-border object-cover" />
              )}
              {items.length}
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 gap-0 p-1">
              <ul className="grid gap-0.5">
                {items.map((item) => (
                  <li key={item.key}>
                    <ProofChip
                      title={item.title}
                      pdf={item.pdf}
                      src={item.src}
                      onOpen={() => {
                        setListOpen(false);
                        setPreview({ src: item.src, title: item.title, pdf: item.pdf });
                      }}
                      onRemove={item.remove}
                    />
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        ) : null}
        {previewDialog}
      </div>
    );
  }

  return (
    <div className="grid gap-2" onPaste={onPaste}>
      <div
        tabIndex={0}
        {...dropHandlers}
        className={cn(
          "flex items-center gap-2.5 rounded-md border border-dashed px-3 py-2.5 transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25",
          dragOver ? "border-primary bg-primary-soft" : "border-input bg-card hover:bg-muted/50",
        )}
      >
        <ImageUp aria-hidden className="size-4 shrink-0 text-subtle-foreground" />
        <p className="text-[13px] text-muted-foreground">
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
        {fileInput}
      </div>
      {items.length ? (
        <div className="flex flex-wrap gap-2">
          {items.map((item) => (
            <ProofThumb
              key={item.key}
              title={item.title}
              pdf={item.pdf}
              src={item.src}
              pending={item.pending}
              onOpen={() => setPreview({ src: item.src, title: item.title, pdf: item.pdf })}
              onRemove={item.remove}
            />
          ))}
        </div>
      ) : null}
      {previewDialog}
    </div>
  );
}

/** One file row in the compact picker's list: 20px thumbnail, name (opens preview), remove button. */
function ProofChip({
  title,
  src,
  pdf,
  onOpen,
  onRemove,
}: {
  title: string;
  src: string;
  pdf: boolean;
  onOpen: () => void;
  onRemove?: () => void;
}) {
  return (
    <span className="flex h-8 min-w-0 items-center gap-1 rounded-sm text-[13px] hover:bg-accent">
      <button
        type="button"
        onClick={onOpen}
        title={title}
        aria-label={`Open ${title}`}
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-sm px-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
      >
        {pdf ? (
          <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="size-5 shrink-0 rounded-sm border border-border object-cover" />
        )}
        <span className="truncate text-foreground">{title}</span>
      </button>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${title}`}
          className="mr-1 flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/25"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      ) : null}
    </span>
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
          "block size-14 overflow-hidden rounded-md border bg-card outline-none transition-colors hover:border-ring focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25",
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
          className="absolute -top-1.5 -right-1.5 size-5 rounded-full bg-card"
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
            className="size-8 overflow-hidden rounded-md border border-border bg-card outline-none transition-colors hover:border-ring focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
            onClick={() => setPreview(proof)}
            title={proof.originalName}
            aria-label={`Open ${proof.originalName}`}
          >
            {proof.contentType === "application/pdf" ? (
              <span className="flex h-full items-center justify-center text-muted-foreground">
                <FileText aria-hidden className="size-4" />
                <span className="sr-only">PDF</span>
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
