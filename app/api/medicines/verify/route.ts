import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { evaluateMedicineVerification } from "@/lib/qrVerify";
import { Medicine, Partner } from "@/models";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const code = url.searchParams.get("code")?.trim() || "";
    const medicineId = url.searchParams.get("medicineId")?.trim() || "";

    if (!code && !medicineId) {
      return NextResponse.json(
        { ok: false, error: "Provide a batch QR code or medicine ID to verify." },
        { status: 400 }
      );
    }

    await connectDB();

    let medicine: any = null;
    if (code) {
      medicine = await Medicine.findOne({ qr_code: code }).lean();
    }
    if (!medicine && medicineId) {
      const filters: Record<string, unknown>[] = [{ medicine_id: medicineId }];
      if (mongoose.Types.ObjectId.isValid(medicineId)) {
        filters.unshift({ _id: medicineId });
      }
      medicine = await Medicine.findOne({ $or: filters } as any).lean();
    }

    if (!medicine) {
      return NextResponse.json(
        { ok: false, error: "No medicine batch matched that QR code." },
        { status: 404 }
      );
    }

    const partner = medicine.partner_id
      ? await Partner.findById(medicine.partner_id as any)
          .select("business_name address status")
          .lean()
      : null;

    const assessment = evaluateMedicineVerification({
      status: medicine.status,
      expiryDate: medicine.expiry_date,
      quantity: medicine.quantity,
      partnerStatus: partner?.status,
    });

    return NextResponse.json({
      ok: true,
      verification: {
        qrCode: medicine.qr_code,
        medicineId: medicine._id.toString(),
        medicineName: medicine.name,
        brand: medicine.brand || "Generic",
        category: medicine.category || "General",
        expiryDate: medicine.expiry_date,
        status: medicine.status,
        pharmacyName: partner?.business_name || "Unlisted Pharmacy",
        pharmacyAddress: partner?.address || "",
        ...assessment,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Unable to verify medicine batch.", details: error?.message || String(error) },
      { status: 500 }
    );
  }
}
