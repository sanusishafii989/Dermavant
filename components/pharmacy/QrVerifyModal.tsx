"use client";

import { useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { generateDeterministicQrMatrix } from "@/lib/qrVerify";
import { CheckCircle2, Loader2, QrCode, Search, ShieldAlert, Store } from "lucide-react";

export interface QrVerifyModalProps {
  open: boolean;
  onClose: () => void;
  initialCode?: string;
  initialMedicineId?: string;
  medicineName?: string;
}

interface VerificationResult {
  qrCode: string;
  medicineName: string;
  brand: string;
  category: string;
  expiryDate: string;
  pharmacyName: string;
  pharmacyAddress: string;
  authentic: boolean;
  expired: boolean;
  stockAvailable: boolean;
  partnerVerified: boolean;
  statusLabel: string;
}

export function QrVerifyModal({
  open,
  onClose,
  initialCode = "",
  initialMedicineId = "",
  medicineName,
}: QrVerifyModalProps) {
  const [codeInput, setCodeInput] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<VerificationResult | null>(null);

  const runVerify = async (params: { code?: string; medicineId?: string }) => {
    const query = new URLSearchParams();
    if (params.code?.trim()) query.set("code", params.code.trim());
    if (params.medicineId?.trim()) query.set("medicineId", params.medicineId.trim());
    if (!query.toString()) return;

    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/medicines/verify?${query.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setResult(null);
        setError(data.error || "Could not verify batch QR code.");
        return;
      }
      setResult(data.verification);
      if (data.verification?.qrCode) {
        setCodeInput(data.verification.qrCode);
      }
    } catch {
      setResult(null);
      setError("Network error while verifying batch QR.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setCodeInput(initialCode);
    setResult(null);
    setError("");
    if (initialCode || initialMedicineId) {
      void runVerify({ code: initialCode, medicineId: initialMedicineId });
    }
  }, [open, initialCode, initialMedicineId]);

  const activeCode = result?.qrCode || codeInput || "AETHERIS HEALTH";
  const matrix = useMemo(() => generateDeterministicQrMatrix(activeCode, 21), [activeCode]);

  return (
    <Modal open={open} onClose={onClose} title="Batch QR Authenticity Check">
      <div className="space-y-4">
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          Verify batch authenticity, pharmacy NAFDAC/license status, and expiry date directly against Aetheris Health&apos;s pharmacy registry.
        </p>

        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void runVerify({ code: codeInput });
          }}
        >
          <div className="flex-1">
            <Input
              label="Batch QR code"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="e.g. QR-674..."
            />
          </div>
          <Button type="submit" size="md" disabled={loading || !codeInput.trim()} className="shrink-0">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="mr-1.5 h-4 w-4" />}
            Verify
          </Button>
        </form>

        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-xs text-rose-700 dark:text-rose-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {loading && !result ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-[var(--text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-cyan)]" />
            Checking batch registry…
          </div>
        ) : null}

        {result ? (
          <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--bg-input)] p-4">
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
                <svg
                  viewBox={`0 0 ${matrix.length} ${matrix.length}`}
                  className="h-28 w-28"
                  role="img"
                  aria-label={`QR verification matrix for ${result.qrCode}`}
                >
                  <rect width={matrix.length} height={matrix.length} fill="#FFFFFF" />
                  {matrix.map((row, rIdx) =>
                    row.map((cell, cIdx) =>
                      cell ? <rect key={`${rIdx}-${cIdx}`} x={cIdx} y={rIdx} width={1} height={1} fill="#0A1628" /> : null
                    )
                  )}
                </svg>
              </div>

              <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                <Badge variant={result.authentic ? "success" : "danger"} className="gap-1">
                  {result.authentic ? <CheckCircle2 className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                  {result.statusLabel}
                </Badge>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">{result.medicineName}</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {result.brand} · {result.category}
                </p>
                <p className="break-all font-mono text-[11px] text-[var(--accent-cyan)]">
                  <QrCode className="mr-1 inline h-3.5 w-3.5" />
                  {result.qrCode}
                </p>
              </div>
            </div>

            <div className="grid gap-2 border-t border-[var(--border)] pt-3 text-xs sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-2.5">
                <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Dispensing Pharmacy</p>
                <p className="mt-1 flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  <Store className="h-3.5 w-3.5 text-[var(--accent-cyan)]" />
                  {result.pharmacyName}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  {result.partnerVerified ? "Verified licensed partner" : "Pending license verification"}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-2.5">
                <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Batch Validity</p>
                <p className="mt-1 font-medium text-[var(--text-primary)]">
                  Expires: {result.expiryDate ? new Date(result.expiryDate).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "—"}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  {result.expired ? "Batch expired" : result.stockAvailable ? "In stock & active" : "Out of stock"}
                </p>
              </div>
            </div>
          </div>
        ) : !loading && medicineName ? (
          <p className="text-xs text-[var(--text-secondary)]">Ready to verify {medicineName}.</p>
        ) : null}
      </div>
    </Modal>
  );
}
