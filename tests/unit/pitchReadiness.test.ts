import test from "node:test";
import assert from "node:assert/strict";
import { evaluateMedicineVerification, generateDeterministicQrMatrix } from "../../lib/qrVerify";
import { getPaystackPublicKey, validatePaystackEnvKeys } from "../../lib/paystackKeys";
import { buildPatientClinicalContext } from "../../lib/consultationContext";
import { getWebRtcConfiguration } from "../../lib/webrtc";

test("evaluateMedicineVerification marks verified non-expired active stock as authentic", () => {
  const futureDate = new Date(Date.now() + 86400_000 * 30).toISOString();
  const res = evaluateMedicineVerification({
    status: "active",
    expiryDate: futureDate,
    quantity: 12,
    partnerStatus: "verified",
  });
  assert.equal(res.authentic, true);
  assert.equal(res.expired, false);
  assert.equal(res.stockAvailable, true);
  assert.equal(res.statusLabel, "Verified Authentic");
});

test("evaluateMedicineVerification flags expired, delisted, and unverified batches", () => {
  const pastDate = new Date(Date.now() - 86400_000).toISOString();
  const futureDate = new Date(Date.now() + 86400_000 * 10).toISOString();

  assert.equal(
    evaluateMedicineVerification({ status: "active", expiryDate: pastDate, quantity: 5, partnerStatus: "verified" }).statusLabel,
    "Expired Batch"
  );
  assert.equal(
    evaluateMedicineVerification({ status: "delisted", expiryDate: futureDate, quantity: 5, partnerStatus: "verified" }).statusLabel,
    "Delisted Batch"
  );
  assert.equal(
    evaluateMedicineVerification({ status: "active", expiryDate: futureDate, quantity: 5, partnerStatus: "pending" }).statusLabel,
    "Unverified Pharmacy"
  );
});

test("generateDeterministicQrMatrix generates deterministic 21x21 finder-anchored matrix", () => {
  const a = generateDeterministicQrMatrix("QR-BATCH-123", 21);
  const b = generateDeterministicQrMatrix("QR-BATCH-123", 21);
  const c = generateDeterministicQrMatrix("QR-BATCH-999", 21);
  assert.equal(a.length, 21);
  assert.equal(a[0].length, 21);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  // Top-left 7x7 finder corners must be solid dark
  assert.equal(a[0][0], true);
  assert.equal(a[3][3], true);
  assert.equal(a[0][6], true);
  assert.equal(a[6][0], true);
});

test("validatePaystackEnvKeys trims whitespace, supports NEXT_PUBLIC_ fallback, and rejects test/live mismatch", () => {
  const prevSecret = process.env.PAYSTACK_SECRET_KEY;
  const prevPub = process.env.PAYSTACK_PUBLIC_KEY;
  const prevNextPub = process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY;

  try {
    process.env.PAYSTACK_SECRET_KEY = " sk_test_abc123 ";
    delete process.env.PAYSTACK_PUBLIC_KEY;
    process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY = " pk_test_xyz789 ";

    assert.equal(getPaystackPublicKey(), "pk_test_xyz789");
    assert.deepEqual(validatePaystackEnvKeys(), { ok: true });

    process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY = "pk_live_mismatch";
    const mismatch = validatePaystackEnvKeys();
    assert.equal(mismatch.ok, false);
    assert.match(mismatch.error || "", /mismatch/i);
  } finally {
    process.env.PAYSTACK_SECRET_KEY = prevSecret;
    process.env.PAYSTACK_PUBLIC_KEY = prevPub;
    process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY = prevNextPub;
  }
});

test("buildPatientClinicalContext formats vitals and latest AI triage safely", () => {
  const ctx = buildPatientClinicalContext(
    {
      blood_group: "O+",
      blood_pressure: "118/78",
      allergies: ["Penicillin", ""],
      chronic_conditions: ["Eczema"],
      current_medications: ["Hydrocortisone 1%"],
    },
    {
      symptoms_text: "Itchy forearm patches for 5 days",
      recommendation: "Avoid harsh soaps and consult dermatologist",
      confidence_score: 0.78,
      needs_immediate_professional_care: false,
      diagnosis: [{ condition: "Atopic Dermatitis", confidence: 0.78, reasoning: "Typical flexural pattern" }],
      generated_at: "2026-12-01T10:00:00.000Z",
    }
  );

  assert.equal(ctx.vitals.bloodGroup, "O+");
  assert.deepEqual(ctx.vitals.allergies, ["Penicillin"]);
  assert.equal(ctx.latestTriage?.possibleConditions[0].condition, "Atopic Dermatitis");
});

test("getWebRtcConfiguration returns STUN servers and includes TURN when env provided", () => {
  const base = getWebRtcConfiguration({});
  assert.ok((base.iceServers?.length || 0) >= 3);

  const withTurn = getWebRtcConfiguration({
    NEXT_PUBLIC_WEBRTC_TURN_URL: "turn:relay.example.com:3478",
    NEXT_PUBLIC_WEBRTC_TURN_USERNAME: "demo",
    NEXT_PUBLIC_WEBRTC_TURN_CREDENTIAL: "secret",
  });
  const turnServer = withTurn.iceServers?.find((s) => String(s.urls).includes("turn:relay.example.com"));
  assert.ok(turnServer);
  assert.equal(turnServer?.username, "demo");
});
