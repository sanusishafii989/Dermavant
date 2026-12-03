export interface PatientClinicalContext {
  vitals: {
    bloodGroup: string;
    bloodPressure: string;
    allergies: string[];
    chronicConditions: string[];
    currentMedications: string[];
  };
  latestTriage: {
    symptoms: string;
    recommendation: string;
    confidenceScore: number;
    needsImmediateCare: boolean;
    possibleConditions: Array<{
      condition: string;
      confidence: number;
      reasoning: string;
    }>;
    generatedAt: string | null;
  } | null;
}

export function buildPatientClinicalContext(patient: any, latestReport: any): PatientClinicalContext {
  const cleanList = (items: unknown): string[] =>
    Array.isArray(items)
      ? items.map((item) => String(item || "").trim()).filter(Boolean).slice(0, 12)
      : [];

  return {
    vitals: {
      bloodGroup: String(patient?.blood_group || "").trim(),
      bloodPressure: String(patient?.blood_pressure || "").trim(),
      allergies: cleanList(patient?.allergies),
      chronicConditions: cleanList(patient?.chronic_conditions),
      currentMedications: cleanList(patient?.current_medications),
    },
    latestTriage: latestReport
      ? {
          symptoms: String(latestReport.symptoms_text || "").trim(),
          recommendation: String(latestReport.recommendation || "").trim(),
          confidenceScore: Number(latestReport.confidence_score || 0),
          needsImmediateCare: Boolean(latestReport.needs_immediate_professional_care),
          possibleConditions: Array.isArray(latestReport.diagnosis)
            ? latestReport.diagnosis.slice(0, 3).map((item: any) => ({
                condition: String(item?.condition || "Unspecified"),
                confidence: Number(item?.confidence || 0),
                reasoning: String(item?.reasoning || ""),
              }))
            : [],
          generatedAt: latestReport.generated_at ? new Date(latestReport.generated_at).toISOString() : null,
        }
      : null,
  };
}
