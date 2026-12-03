"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { QrCode } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { QrVerifyModal } from "@/components/pharmacy/QrVerifyModal";

export type MedicineItem = {
  _id: string;
  medicine_id: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  quantity: number;
  image: string;
  partner_id: string;
  partner_name?: string;
  status: string;
  qr_code: string;
};

export default function PatientPharmacyShop() {
  const [query, setQuery] = useState("");
  const [queryReady, setQueryReady] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [walletBalance, setWalletBalance] = useState(0);
  const [payWithWallet, setPayWithWallet] = useState(false);
  const [fulfillmentType, setFulfillmentType] = useState<"delivery" | "pickup">("delivery");
  const [items, setItems] = useState<MedicineItem[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [error, setError] = useState("");
  const [pendingSwitchItem, setPendingSwitchItem] = useState<MedicineItem | null>(null);
  const [verifyTarget, setVerifyTarget] = useState<{ open: boolean; code?: string; medicineId?: string; name?: string }>({ open: false });

  useEffect(() => {
    const urlQuery = new URLSearchParams(window.location.search).get("q")?.trim();
    if (urlQuery) {
      setQuery(urlQuery);
    }
    setQueryReady(true);

    const loadProfile = async () => {
      try {
        const res = await fetch("/api/patient/wallet");
        const data = await res.json();
        if (data.ok) setWalletBalance(data.balance || 0);
      } catch {}
      try {
        const res = await fetch("/api/patient/profile");
        const data = await res.json();
        if (data.ok && data.profile?.address) {
          setDeliveryAddress(data.profile.address);
        }
      } catch {}
    };
    void loadProfile();
  }, []);

  useEffect(() => {
    if (!queryReady) return;
    const fetchItems = async () => {
      setLoading(true);
      try {
        const url = new URL("/api/medicines/search", window.location.origin);
        if (query) url.searchParams.set("q", query);
        const response = await fetch(url.toString());
        const data = await response.json();
        if (response.ok && data.ok) {
          setItems(data.medicines || []);
        } else {
          setError(data.error || "Unable to load medicines.");
        }
      } catch {
        setError("Unable to load medicines.");
      } finally {
        setLoading(false);
      }
    };

    void fetchItems();
  }, [query, queryReady]);

  const cartItems = useMemo(
    () =>
      items
        .filter((item) => cart[item.medicine_id] > 0)
        .map((item) => ({
          item,
          qty: cart[item.medicine_id],
          subtotal: item.price * cart[item.medicine_id],
        })),
    [cart, items]
  );

  const total = cartItems.reduce((sum, entry) => sum + entry.subtotal, 0);

  const addToCart = (candidate: MedicineItem) => {
    const activePartnerId = cartItems[0]?.item.partner_id;
    if (activePartnerId && candidate.partner_id && activePartnerId !== candidate.partner_id) {
      setPendingSwitchItem(candidate);
      return;
    }
    setPendingSwitchItem(null);
    setError("");
    setCart((current) => ({
      ...current,
      [candidate.medicine_id]: (current[candidate.medicine_id] || 0) + 1,
    }));
  };

  const confirmSwitchPharmacy = () => {
    if (!pendingSwitchItem) return;
    setCart({ [pendingSwitchItem.medicine_id]: 1 });
    setPendingSwitchItem(null);
    setError("");
  };

  const removeFromCart = (itemId: string) => {
    setCart((current) => {
      const next = { ...current };
      if (next[itemId] > 1) {
        next[itemId] -= 1;
      } else {
        delete next[itemId];
      }
      return next;
    });
  };

  const checkout = async () => {
    if (cartItems.length === 0) {
      setError("Add at least one item to the cart before checkout.");
      return;
    }

    setCheckoutLoading(true);
    setError("");

    const resolvedAddress =
      fulfillmentType === "pickup" ? "Pickup at pharmacy" : deliveryAddress || "Delivery address needed";

    try {
      if (payWithWallet && walletBalance >= total) {
        const initResponse = await fetch("/api/payment/paystack/init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            purpose: "pharmacy_order",
            items: cartItems.map((entry) => ({
              medicineId: entry.item._id,
              name: entry.item.name,
              qty: entry.qty,
              unitPrice: entry.item.price,
              partnerId: entry.item.partner_id,
              partnerName: entry.item.partner_name,
            })),
            total,
            deliveryAddress: resolvedAddress,
            fulfillmentType,
            partnerId: cartItems[0]?.item.partner_id,
            callbackUrl: `${window.location.origin}/patient/dashboard/payment/success`,
          }),
        });

        const initData = await initResponse.json();
        if (!initData.ok) {
          setError(initData.error || "Failed to create order.");
          return;
        }

        const walletResponse = await fetch("/api/payment/wallet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "pharmacy",
            orderId: initData.reference.replace(/^pharm_/, "").replace(/_\d+$/, ""),
          }),
        });

        const walletData = await walletResponse.json();
        if (walletData.ok) {
          window.location.href = walletData.redirectUrl;
          return;
        } else {
          setError(walletData.error || "Wallet payment failed");
          return;
        }
      }

      const response = await fetch("/api/payment/paystack/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purpose: "pharmacy_order",
          items: cartItems.map((entry) => ({
            medicineId: entry.item._id,
            name: entry.item.name,
            qty: entry.qty,
            unitPrice: entry.item.price,
            partnerId: entry.item.partner_id,
            partnerName: entry.item.partner_name,
          })),
          total,
          deliveryAddress: resolvedAddress,
          fulfillmentType,
          partnerId: cartItems[0]?.item.partner_id,
          callbackUrl: `${window.location.origin}/patient/dashboard/payment/success`,
        }),
      });

      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        setError(payload.error || "Unable to initialize payment.");
        return;
      }

      window.location.href = payload.authorization_url;
    } catch (err: any) {
      setError(err?.message || "Unable to initialize payment.");
    } finally {
      setCheckoutLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent-cyan)]">E-Pharmacy</p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">Browse medicines</h1>
          </div>
          <div className="flex flex-1 flex-col gap-2 sm:max-w-xl sm:flex-row sm:items-center">
            <div className="flex-1">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search medicines, brands, or categories"
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="md"
              className="shrink-0"
              onClick={() => setVerifyTarget({ open: true })}
            >
              <QrCode className="mr-1.5 h-4 w-4 text-[var(--accent-cyan)]" />
              Verify Batch QR
            </Button>
          </div>
        </div>
      </Card>

      {error ? (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200">
          {error}
        </div>
      ) : null}

      {pendingSwitchItem ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-[var(--text-primary)] sm:flex-row sm:items-center sm:justify-between">
          <span>
            Your cart currently holds items from <strong>{cartItems[0]?.item.partner_name}</strong>. Orders ship from one pharmacy per checkout.
          </span>
          <div className="flex shrink-0 gap-2">
            <Button size="sm" variant="ghost" onClick={() => setPendingSwitchItem(null)}>
              Keep current cart
            </Button>
            <Button size="sm" variant="primary" onClick={confirmSwitchPharmacy}>
              Switch to {pendingSwitchItem.partner_name || "this pharmacy"}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
        <div className="space-y-4">
          {loading ? (
            <Card className="p-6 text-[var(--text-secondary)]">Loading medicines…</Card>
          ) : items.length === 0 ? (
            <Card className="p-6 text-[var(--text-secondary)]">No medicines match your search.</Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {items.map((item) => (
                <Card key={item._id} className="space-y-4">
                  <div className="flex items-start gap-4">
                    <Image
                      src={item.image && item.image !== "/placeholder-pill.png" ? item.image : "/placeholder-pill.svg"}
                      alt={item.name}
                      width={76}
                      height={76}
                      className="h-20 w-20 shrink-0 rounded-2xl object-cover"
                      unoptimized
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <span>{item.brand || "Generic"}</span>
                        <span>·</span>
                        <span>{item.category}</span>
                      </div>
                      <h2 className="mt-1 text-base sm:text-lg font-semibold text-[var(--text-primary)]">{item.name}</h2>
                      {item.partner_name ? (
                        <p className="mt-1 truncate text-xs text-[var(--accent-cyan)]">Sold by: {item.partner_name}</p>
                      ) : null}
                      <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                        Stock: {item.quantity > 0 ? item.quantity : "Out of stock"}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                    <span className="text-lg font-semibold text-[var(--text-primary)]">₦{item.price.toLocaleString()}</span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setVerifyTarget({
                            open: true,
                            code: item.qr_code,
                            medicineId: item._id,
                            name: item.name,
                          })
                        }
                      >
                        <QrCode className="mr-1 h-3.5 w-3.5 text-[var(--accent-cyan)]" />
                        Verify QR
                      </Button>
                      <Button
                        size="sm"
                        disabled={item.quantity === 0}
                        onClick={() => addToCart(item)}
                      >
                        Add to cart
                      </Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>

        <Card className="h-fit space-y-4 p-4 sm:p-6">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent-cyan)]">Cart</p>
            <h2 className="mt-1 text-xl font-semibold text-[var(--text-primary)]">Your order</h2>
          </div>
          {cartItems.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">Add medicines to your cart to start checkout.</p>
          ) : (
            <div className="space-y-3">
              {cartItems.map((entry) => (
                <div key={entry.item.medicine_id} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--text-primary)]">{entry.item.name}</p>
                      <p className="text-xs text-[var(--text-secondary)]">Qty: {entry.qty}</p>
                    </div>
                    <div className="shrink-0 text-right text-sm text-[var(--text-secondary)]">
                      <p>₦{entry.subtotal.toLocaleString()}</p>
                      <button
                        type="button"
                        className="text-xs text-[var(--accent-cyan)] hover:underline"
                        onClick={() => removeFromCart(entry.item.medicine_id)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4">
                <div className="flex items-center justify-between text-sm font-semibold text-[var(--text-primary)]">
                  <span>Total</span>
                  <span>₦{total.toLocaleString()}</span>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-[var(--text-secondary)]">Fulfillment option</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFulfillmentType("delivery")}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors ${
                      fulfillmentType === "delivery"
                        ? "border-[var(--accent-cyan)] bg-teal-500/10 text-[var(--accent-cyan)]"
                        : "border-[var(--border)] bg-[var(--bg-input)] text-[var(--text-secondary)]"
                    }`}
                  >
                    Delivery
                  </button>
                  <button
                    type="button"
                    onClick={() => setFulfillmentType("pickup")}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors ${
                      fulfillmentType === "pickup"
                        ? "border-[var(--accent-cyan)] bg-teal-500/10 text-[var(--accent-cyan)]"
                        : "border-[var(--border)] bg-[var(--bg-input)] text-[var(--text-secondary)]"
                    }`}
                  >
                    Pickup at pharmacy
                  </button>
                </div>
              </div>

              {fulfillmentType === "delivery" ? (
                <div>
                  <label className="mb-2 block text-sm font-medium text-[var(--text-secondary)]">Delivery address</label>
                  <textarea
                    className="w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--bg-input)] px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-cyan)] focus:outline-none"
                    rows={2}
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Enter your delivery address"
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-input)] p-3 text-sm text-[var(--text-secondary)]">
                  You will collect your medicines directly at the pharmacy. No delivery address needed.
                </div>
              )}

              <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-input)] p-3">
                <label className="flex cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={payWithWallet}
                    onChange={(e) => setPayWithWallet(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--border)] text-[var(--accent-cyan)]"
                    disabled={walletBalance < total}
                  />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-[var(--text-primary)]">Pay from wallet</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Balance: ₦{walletBalance.toLocaleString()}
                      {walletBalance < total
                        ? ` (insufficient — need ₦${total.toLocaleString()})`
                        : payWithWallet
                        ? " — will be debited instantly"
                        : ""}
                    </p>
                  </div>
                </label>
              </div>

              <Button className="w-full" onClick={checkout} disabled={checkoutLoading}>
                {checkoutLoading ? "Starting payment..." : payWithWallet ? "Pay from wallet" : "Checkout with Paystack"}
              </Button>
            </div>
          )}
        </Card>
      </div>

      <QrVerifyModal
        open={verifyTarget.open}
        onClose={() => setVerifyTarget({ open: false })}
        initialCode={verifyTarget.code}
        initialMedicineId={verifyTarget.medicineId}
        medicineName={verifyTarget.name}
      />
    </div>
  );
}
