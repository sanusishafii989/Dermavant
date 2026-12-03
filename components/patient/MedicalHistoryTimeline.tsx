"use client";

import Link from "next/link";

import { useState } from "react";
import { Activity, Calendar, FileText, Pill, Stethoscope, AlertCircle, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import type { MedicalHistoryItem, MedicalRecordCategory } from "@/types/history";

interface MedicalHistoryTimelineProps {
  items: MedicalHistoryItem[];
}

export function MedicalHistoryTimeline({ items }: MedicalHistoryTimelineProps) {
  const [activeFilter, setActiveFilter] = useState<string>("all");

  const filteredItems = items.filter((item) => {
    if (activeFilter === "all") return true;
    if (activeFilter === "ai_triage") return item.category === "ai_triage";
    if (activeFilter === "consultation") return item.category === "consultation";
    if (activeFilter === "prescription") return item.category === "prescription";
    return true;
  });

  const getCategoryBadge = (category: MedicalRecordCategory) => {
    switch (category) {
      case "ai_triage":
        return <Badge variant="cyan">AI Triage</Badge>;
      case "consultation":
        return <Badge variant="gold">Consultation</Badge>;
      case "prescription":
        return <Badge variant="cyan">Prescription</Badge>;
      case "vitals_update":
        return <Badge variant="default">Vitals Update</Badge>;
      default:
        return <Badge variant="default">Clinical Record</Badge>;
    }
  };

  const getCategoryIcon = (category: MedicalRecordCategory) => {
    switch (category) {
      case "ai_triage":
        return <Activity className="h-5 w-5 text-[var(--accent-cyan)]" />;
      case "consultation":
        return <Stethoscope className="h-5 w-5 text-[var(--accent-gold)]" />;
      case "prescription":
        return <Pill className="h-5 w-5 text-[var(--accent-cyan)]" />;
      default:
        return <FileText className="h-5 w-5 text-[var(--text-secondary)]" />;
    }
  };

  return (
    <div className="space-y-6">
      {/* Category Filter Tabs */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-border bg-surface p-1.5">
        {[
          { id: "all", label: `All Records (${items.length})` },
          { id: "ai_triage", label: "AI Triages" },
          { id: "consultation", label: "Consultations" },
          { id: "prescription", label: "Prescriptions" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveFilter(tab.id)}
            className={`rounded-xl px-4 py-2 text-xs font-semibold tracking-wide transition-all ${
              activeFilter === tab.id
                ? "bg-[var(--accent-primary)] text-white shadow-sm"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Timeline Items */}
      {filteredItems.length === 0 ? (
        <Card className="border-dashed border-[var(--border)] p-12 text-center text-[var(--text-secondary)]">
          <FileText className="mx-auto h-12 w-12 text-muted" />
          <p className="mt-3 text-sm font-medium">No medical history records found</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Records will automatically populate as you complete consultations and AI triages.
          </p>
        </Card>
      ) : (
        <div className="relative space-y-6 before:absolute before:left-6 before:top-3 before:bottom-3 before:w-0.5 before:bg-gradient-to-b before:from-cyan/40 before:via-[var(--border)] before:to-transparent">
          {filteredItems.map((item) => (
            <div key={item.id} className="relative pl-14">
              {/* Timeline Indicator Node */}
              <div className="absolute left-2.5 top-1.5 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full border border-teal-500/40 bg-[var(--bg-secondary)] shadow-md">
                {getCategoryIcon(item.category)}
              </div>

              {/* Item Detail Card */}
              <Card className="border border-border bg-surface p-5 transition-colors hover:border-[var(--border-hover)]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[var(--border)] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-[var(--text-primary)]">{item.title}</h3>
                      {getCategoryBadge(item.category)}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                      <Calendar className="h-3.5 w-3.5" />
                      <span>{new Date(item.date).toLocaleDateString(undefined, { dateStyle: "medium" })}</span>
                      {item.doctorName && (
                        <>
                          <span>•</span>
                          <span className="text-[var(--accent-cyan)] font-medium">{item.doctorName}</span>
                          {item.doctorSpecialization && (
                            <span className="text-[var(--text-muted)]">({item.doctorSpecialization})</span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {item.status && (
                    <div className="self-start sm:self-auto">
                      <span className="rounded-full bg-[var(--bg-card)] border border-[var(--border)] px-3 py-1 text-xs text-[var(--text-primary)]">
                        {item.status}
                      </span>
                    </div>
                  )}
                </div>

                {/* Symptoms / Clinical Notes */}
                {item.symptoms && (
                  <div className="mt-3 text-xs text-[var(--text-primary)]">
                    <span className="font-semibold text-[var(--accent-cyan)] uppercase tracking-wider text-[10px]">Reported Symptoms: </span>
                    <span className="italic">{item.symptoms}</span>
                  </div>
                )}

                {item.clinicalNotes && (
                  <div className="mt-3 text-xs text-[var(--text-primary)]">
                    <span className="font-semibold text-[var(--accent-cyan)] uppercase tracking-wider text-[10px]">Clinical Notes: </span>
                    <p className="mt-1 rounded-lg bg-[var(--bg-card)] p-2.5 text-[var(--text-primary)]">{item.clinicalNotes}</p>
                  </div>
                )}

                {/* Diagnosis Breakdown */}
                {item.diagnosis && item.diagnosis.length > 0 && (
                  <div className="mt-3">
                    <span className="font-semibold text-[var(--accent-gold)] uppercase tracking-wider text-[10px]">
                      {item.category === "ai_triage" ? "Possible Explanations (AI Triage):" : "Diagnosis Breakdown:"}
                    </span>
                    <div className="mt-1.5 space-y-1.5">
                      {Array.isArray(item.diagnosis) &&
                        item.diagnosis.map((d, idx) => {
                          if (typeof d === "string") {
                            return (
                              <div key={idx} className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent-cyan)]" />
                                <span>{d}</span>
                              </div>
                            );
                          }
                          return (
                            <div key={idx} className="flex items-center justify-between rounded-md bg-[var(--bg-card)] px-3 py-1.5 text-xs">
                              <span className="font-medium text-[var(--text-primary)]">{d.condition}</span>
                              <span className="text-[var(--accent-cyan)] font-semibold">
                                {item.category === "ai_triage" ? `AI estimate: ${(d.confidence * 100).toFixed(0)}%` : `${(d.confidence * 100).toFixed(0)}% confidence`}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                    {item.category === "ai_triage" ? (
                      <p className="mt-2 text-[10px] text-[var(--text-muted)]">
                        AI estimates are not validated diagnostic probabilities.
                      </p>
                    ) : null}
                  </div>
                )}

                {/* Prescriptions */}
                {item.prescriptions && item.prescriptions.length > 0 && (
                  <div className="mt-3">
                    <span className="font-semibold text-[var(--accent-cyan)] uppercase tracking-wider text-[10px]">Prescribed Medications:</span>
                    <div className="mt-1.5 space-y-2">
                      {item.prescriptions.map((p, idx) => (
                        <div key={idx} className="rounded-lg border border-teal-500/20 bg-teal-500/5 p-3 text-xs">
                          <div className="flex items-center justify-between font-semibold text-[var(--text-primary)]">
                            <span>{p.medication_name}</span>
                            <span className="text-[var(--accent-cyan)]">{p.dosage}</span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[var(--text-secondary)]">
                              {p.frequency} for {p.duration} {p.instructions ? `• ${p.instructions}` : ""}
                            </p>
                            <Link
                              href={`/patient/pharmacy?q=${encodeURIComponent(p.medication_name)}`}
                              className="font-semibold text-[var(--accent-cyan)] hover:underline"
                            >
                              Order in E-Pharmacy →
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Recommendation */}
                {item.recommendation && (
                  <div className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-[var(--accent-gold)]/90">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <AlertCircle className="h-4 w-4 text-[var(--accent-gold)]" />
                      <span>Recommendation</span>
                    </div>
                    <p className="mt-1 text-[var(--text-primary)]">{item.recommendation}</p>
                  </div>
                )}
              </Card>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
