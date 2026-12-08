"use client";

import { Upload, X } from "lucide-react";
import { useEffect } from "react";

interface OcrPlaceholderModalProps {
  open: boolean;
  onClose: () => void;
}

/** Temporary stand-in until Phase 4 ships bill OCR. */
export default function OcrPlaceholderModal({ open, onClose }: OcrPlaceholderModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ocr-modal-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="ocr-modal-title" className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Upload className="h-5 w-5 text-slate-500" aria-hidden />
            Bill Upload (OCR)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <p className="mt-3 text-sm text-slate-600">
          Reading a bill image or PDF is coming in the next phase. For now, type the numbers from your bill into the Bill
          Inspector. It recalculates instantly.
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
