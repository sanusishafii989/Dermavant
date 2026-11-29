import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Appointment, User, Wallet, WalletTransaction } from "@/models";
import { settlePaidConsultation } from "@/lib/consultation-settlement";

export const dynamic = "force-dynamic";
const COMPANY_WALLET_OWNER_ID = "000000000000000000000000";

export async function GET() {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    await connectDB();
    const adminUser = await User.findOne({ clerkId: userId }).lean();
    if (!adminUser || adminUser.role !== "admin") {
      return NextResponse.json({ ok: false, error: "Forbidden: Admin access required" }, { status: 403 });
    }

    const adminWallet = await Wallet.findOne({ ownerId: COMPANY_WALLET_OWNER_ID as any, ownerRole: "admin" }).lean();

    // Backfill ledger entries for older sessions that were marked paid/completed
    // before appointment payments were connected to doctor and platform wallets.
    const completedPaidAppointments = await Appointment.find({ payment_status: "paid", consultation_status: "completed" } as any)
      .select("_id")
      .limit(500)
      .lean();
    await Promise.allSettled(completedPaidAppointments.map((appointment) => settlePaidConsultation(appointment._id.toString())));

    const [consultationCredits, platformCredits, topups, withdrawals, allTransactions] = await Promise.all([
      WalletTransaction.find({ type: "consultation_fee", direction: "credit", status: "completed" } as any).lean(),
      adminWallet ? WalletTransaction.find({ wallet_id: adminWallet._id, direction: "credit", status: "completed" } as any).lean() : [],
      WalletTransaction.aggregate([{ $match: { type: "top_up", direction: "credit", status: "completed" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
      WalletTransaction.aggregate([{ $match: { type: "withdrawal", direction: "debit", status: "completed" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
      WalletTransaction.find().sort({ created_at: -1 }).limit(50).lean(),
    ]);

    const consultationVolume = consultationCredits.reduce((sum, tx: any) => sum + Number(tx.metadata?.gross_amount || tx.amount || 0), 0);
    const pharmacyCommissions = platformCredits.filter((tx: any) => tx.metadata?.source === "pharmacy_commission");
    const consultationCommissions = platformCredits.filter((tx: any) => tx.metadata?.source === "consultation_commission");
    const pharmacyOrderVolume = pharmacyCommissions.reduce((sum, tx: any) => sum + Number(tx.metadata?.gross_amount || 0), 0);
    const estimatedDoctorCommission = consultationCommissions.reduce((sum, tx: any) => sum + Number(tx.amount || 0), 0);
    const estimatedPharmacyMargin = pharmacyCommissions.reduce((sum, tx: any) => sum + Number(tx.amount || 0), 0);
    const totalAISuite = 0;
    const totalPlatformRevenue = estimatedDoctorCommission + estimatedPharmacyMargin;

    return NextResponse.json({
      ok: true,
      revenue: {
        adminWalletBalance: adminWallet?.balance || 0,
        currency: adminWallet?.currency || "NGN",
        totals: {
          platformRevenue: totalPlatformRevenue,
          consultationVolume,
          pharmacyOrderVolume,
          aiSuiteVolume: totalAISuite,
          topupVolume: topups[0]?.total || 0,
          withdrawalVolume: withdrawals[0]?.total || 0,
          doctorCommissionEarned: estimatedDoctorCommission,
          pharmacyMarginEarned: estimatedPharmacyMargin,
        },
        transactions: allTransactions.map((tx: any) => ({
          _id: tx._id.toString(),
          type: tx.type,
          purpose: (tx.metadata as any)?.source || tx.type,
          amount: tx.amount,
          reference: tx.reference,
          status: tx.status,
          gateway: (tx.metadata as any)?.payment_method || "wallet",
          createdAt: tx.created_at,
        })),
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Failed to fetch platform revenue stats", details: error?.message || String(error) },
      { status: 500 }
    );
  }
}
