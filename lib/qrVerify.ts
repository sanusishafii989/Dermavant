export interface MedicineVerificationAssessment {
  authentic: boolean;
  expired: boolean;
  stockAvailable: boolean;
  partnerVerified: boolean;
  statusLabel: "Verified Authentic" | "Expired Batch" | "Delisted Batch" | "Unverified Pharmacy";
}

export function evaluateMedicineVerification(input: {
  status?: string | null;
  expiryDate?: string | Date | null;
  quantity?: number | null;
  partnerStatus?: string | null;
  now?: Date;
}): MedicineVerificationAssessment {
  const now = input.now ?? new Date();
  const parsedExpiry = input.expiryDate ? new Date(input.expiryDate) : null;
  const expired = Boolean(parsedExpiry && !Number.isNaN(parsedExpiry.getTime()) && parsedExpiry.getTime() < now.getTime());
  const stockAvailable = Number(input.quantity ?? 0) > 0;
  const partnerVerified = input.partnerStatus === "verified";
  const isActive = input.status === "active";

  if (!isActive) {
    return {
      authentic: false,
      expired,
      stockAvailable,
      partnerVerified,
      statusLabel: "Delisted Batch",
    };
  }

  if (!partnerVerified) {
    return {
      authentic: false,
      expired,
      stockAvailable,
      partnerVerified,
      statusLabel: "Unverified Pharmacy",
    };
  }

  if (expired) {
    return {
      authentic: false,
      expired: true,
      stockAvailable,
      partnerVerified,
      statusLabel: "Expired Batch",
    };
  }

  return {
    authentic: true,
    expired: false,
    stockAvailable,
    partnerVerified,
    statusLabel: "Verified Authentic",
  };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function generateDeterministicQrMatrix(code: string, size = 21): boolean[][] {
  const safeCode = (code || "AETHERIS HEALTH").trim() || "AETHERIS HEALTH";
  const matrix: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const placeFinder = (rowOffset: number, colOffset: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = rowOffset + r;
        const cc = colOffset + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        reserved[rr][cc] = true;
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          matrix[rr][cc] = false;
        } else {
          const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
          const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          matrix[rr][cc] = isBorder || isCenter;
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    reserved[6][i] = true;
    reserved[i][6] = true;
    const bit = i % 2 === 0;
    matrix[6][i] = bit;
    matrix[i][6] = bit;
  }

  let state = hashSeed(safeCode);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (reserved[r][c]) continue;
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      matrix[r][c] = ((state >>> 24) & 1) === 1;
    }
  }

  return matrix;
}
