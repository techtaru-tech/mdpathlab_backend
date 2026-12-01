import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  Check,
  Clock,
  CreditCard,
  Leaf,
  Loader2,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  Printer,
  ShieldCheck,
  Truck,
  User,
  Wallet,
} from "lucide-react";
import {
  ApiError,
  cartApi,
  collectionCentresApi,
  labsApi,
  ordersApi,
  patientsApi,
  pincodeNotifyApi,
  slotsApi,
  walletApi,
  type Address,
  type CartItem,
  type NearbyCentre,
  type FamilyMember,
  type NewAddressInput,
  type OrderQuote,
  type ServiceabilityResult,
  type Slot,
} from "@/lib/api";
import { getCurrentPosition } from "@/lib/geolocation";
import { payAndBook } from "@/lib/payment";
import { clearActivePrescriptionId, getActivePrescriptionId } from "@/lib/prescriptionBooking";
import { todayIstDateString } from "@/lib/ist-time";
import { useSiteSettings } from "@/lib/site-settings";
import { useSelectedCity } from "@/lib/selectedCity";
import { useAuthed } from "@/lib/useAuthed";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import { LocationPickerDialog, reverseGeocodeAddress, type PickedLocation } from "@/components/LocationPickerDialog";
import { mergePickedAddress, type AutoFilled } from "@/lib/pickedAddress";
import { cn } from "@/lib/utils";

const title = "Checkout — MD Path Lab";

export const Route = createFileRoute("/checkout")({
  validateSearch: z.object({ redirect: z.string().optional() }),
  head: () => ({ meta: [{ title }, { name: "robots", content: "noindex" }] }),
  component: CheckoutPage,
});

const ALL_PAYMENT_METHODS = [
  { id: "ONLINE" as const, icon: CreditCard, label: "Pay online", text: "UPI, card or net banking" },
  { id: "COD" as const, icon: Wallet, label: "Pay after collection", text: "Cash or UPI to phlebotomist" },
];

function CheckoutPage() {
  const isAuthed = useAuthed();
  const { city } = useSelectedCity();
  const settings = useSiteSettings();
  const paymentMethods = ALL_PAYMENT_METHODS.filter((m) =>
    m.id === "ONLINE" ? (settings?.onlinePaymentEnabled ?? true) : (settings?.codEnabled ?? true),
  );

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  // Centre visit: partner labs shown as "MD Path Lab Collection Centre" that do every test in the cart, nearest to
  // the pincode first.
  const [centres, setCentres] = useState<NearbyCentre[]>([]);
  const [centrePincode, setCentrePincode] = useState("");
  const [centresLoading, setCentresLoading] = useState(false);
  const [slots, setSlots] = useState<Slot[]>([]);

  const [collectionType, setCollectionType] = useState<"HOME" | "CENTER">("HOME");
  const [addressId, setAddressId] = useState("");
  const [collectionCenterId, setCollectionCenterId] = useState("");
  const [slotId, setSlotId] = useState("");
  const [scheduledDate, setScheduledDate] = useState(todayIstDateString());
  const [paymentMethod, setPaymentMethod] = useState<"ONLINE" | "COD">("ONLINE");

  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [useWallet, setUseWallet] = useState(false);
  // Go Green by default: digital reports. Printed reports add the printing charge.
  const [printedReport, setPrintedReport] = useState(false);
  // Printed reports: the patient must agree to pay the courier / postage charges.
  const [printedTermsAccepted, setPrintedTermsAccepted] = useState(false);
  const [walletBalance, setWalletBalance] = useState(0);

  const [showAddFamily, setShowAddFamily] = useState(false);
  const [newFamily, setNewFamily] = useState({ name: "", relation: "Self", gender: "", age: "" });
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [newAddress, setNewAddress] = useState({ label: "Home", line1: "", city: "", pincode: "", phone: "" });
  const [newAddressCoords, setNewAddressCoords] = useState<{ lat: number; lng: number } | null>(null);
  // What the map/GPS last filled into the address form — lets a new pick replace it, while
  // leaving anything typed by hand alone (see mergePickedAddress).
  const autoFilledRef = useRef<AutoFilled>({});
  const [locating, setLocating] = useState(false);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [quickFixAddressId, setQuickFixAddressId] = useState<string | null>(null);
  const [quickFixError, setQuickFixError] = useState("");

  const [quote, setQuote] = useState<OrderQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState("");

  const [serviceability, setServiceability] = useState<ServiceabilityResult | null>(null);
  const [serviceabilityChecking, setServiceabilityChecking] = useState(false);
  const [notifyPhone, setNotifyPhone] = useState("");
  const [notifySubmitted, setNotifySubmitted] = useState(false);
  const [notifyError, setNotifyError] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [paymentNotice, setPaymentNotice] = useState("");

  // Set by "Proceed to Booking" on a reviewed prescription's page — when present, this booking
  // is forced onto that prescription's already-assigned lab server-side (see
  // OrdersService.priceOrder), so the usual pincode-serviceability gate below doesn't apply.
  const [prescriptionId] = useState(() => getActivePrescriptionId());

  function loadAll() {
    setLoading(true);
    Promise.all([cartApi.list(), patientsApi.listFamilyMembers(), patientsApi.listAddresses()])
      .then(([cart, fam, addr]) => {
        setCartItems(cart.items);
        setFamilyMembers(fam);
        setAddresses(addr);
        const defaultAddress = addr.find((a) => a.isDefault) ?? addr[0];
        if (defaultAddress) setAddressId(defaultAddress.id);
        else if (addr.length === 0) setShowAddAddress(true);
        // Centre visit starts from where the patient lives; they can type another pincode.
        if (defaultAddress?.pincode) setCentrePincode((p) => p || defaultAddress.pincode);
      })
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : "Couldn't load your checkout"))
      .finally(() => setLoading(false));

    // Best-effort — a failed wallet fetch just means the wallet toggle stays hidden, never a
    // reason to block the rest of checkout from loading.
    walletApi
      .get()
      .then((w) => setWalletBalance(w.balance))
      .catch(() => {});
  }

  useEffect(() => {
    if (isAuthed === null) return; // still resolving — wait rather than flash "please log in"
    if (isAuthed === false) {
      setLoading(false);
      return;
    }
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthed]);

  // If the currently-selected method gets disabled (or the settings load in after mount and
  // ONLINE turns out to be off), fall back to whichever method is actually still enabled.
  useEffect(() => {
    if (paymentMethods.some((m) => m.id === paymentMethod)) return;
    if (paymentMethods[0]) setPaymentMethod(paymentMethods[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentMethods]);

  // Slot availability is date- and scope-aware on the backend, so it's refetched whenever any of
  // those inputs change — never computed or cached client-side. `available`/`remainingCapacity`
  // come straight from the API response and are rendered as-is.
  useEffect(() => {
    if (!isAuthed) return;
    if (collectionType === "CENTER" && !collectionCenterId) {
      setSlots([]);
      return;
    }
    let cancelled = false;
    slotsApi
      .list({ date: scheduledDate, collectionType, ...(collectionType === "CENTER" ? { collectionCenterId } : {}) })
      .then((list) => {
        if (cancelled) return;
        setSlots(list);
        setSlotId((prev) => {
          if (prev && list.some((s) => s.id === prev && s.available)) return prev;
          return list.find((s) => s.available)?.id ?? "";
        });
      })
      .catch(() => {
        if (!cancelled) setSlots([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthed, scheduledDate, collectionType, collectionCenterId]);

  const itemsForQuote = useMemo(
    () => cartItems.map((i) => ({ itemType: i.itemType, itemId: i.itemId, ...(i.familyMemberId ? { familyMemberId: i.familyMemberId } : {}) })),
    [cartItems],
  );

  // Radiology (X-Ray/CT/MRI/etc.) is never home-collected and never mixed with other items in
  // one order (see OrdersService.priceOrder) — this cart is either entirely radiology or entirely
  // not. When it is, the UI still walks through the same address-based "HOME" flow below (reusing
  // its pincode-matching serviceability check verbatim), but the actual request sent to the
  // server always says `collectionType: "CENTER"` for it — see effectiveCollectionType below.
  const isRadiologyOnly = cartItems.length > 0 && cartItems.every((i) => i.itemType === "RADIOLOGY");
  const effectiveCollectionType = isRadiologyOnly ? "CENTER" : collectionType;

  // A cart that was CENTER (or empty) before a radiology item got added should still land on the
  // address-based flow, not get stuck showing the (now-hidden) collection-centre picker.
  useEffect(() => {
    if (isRadiologyOnly && collectionType !== "HOME") setCollectionType("HOME");
  }, [isRadiologyOnly, collectionType]);

  // Centre visit: the centres near the pincode that do every test in the cart — refetched when either changes, and the
  // nearest one is selected.
  const centreItemsKey = cartItems.map((i) => `${i.itemType}:${i.itemId}`).join(",");
  useEffect(() => {
    if (!isAuthed || collectionType !== "CENTER" || !centreItemsKey) return;
    const pincode = /^[1-9]\d{5}$/.test(centrePincode) ? centrePincode : undefined;
    if (centrePincode && !pincode) return; // still typing
    const pinned = addresses.find((a) => a.pincode === pincode && a.lat != null && a.lng != null);
    let cancelled = false;
    setCentresLoading(true);
    const t = setTimeout(() => {
      collectionCentresApi
        .nearby({
          items: centreItemsKey.split(",").map((k) => {
            const [itemType, itemId] = k.split(":");
            return { itemType: itemType!, itemId: itemId! };
          }),
          ...(pincode ? { pincode } : {}),
          ...(pinned ? { lat: pinned.lat, lng: pinned.lng } : {}),
        })
        .then((list) => {
          if (cancelled) return;
          setCentres(list);
          // A new pincode (or cart) picks the nearest centre; the patient can still choose another below.
          setCollectionCenterId(list[0]?.id ?? "");
        })
        .catch(() => {
          if (!cancelled) setCentres([]);
        })
        .finally(() => {
          if (!cancelled) setCentresLoading(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [isAuthed, collectionType, centreItemsKey, centrePincode, addresses]);

  // Re-price whenever anything that affects the total changes — this is the ONLY place price
  // math happens on the frontend; everything else reads `quote`, so the summary and the amount
  // actually charged at checkout can never drift apart.
  useEffect(() => {
    if (!isAuthed || cartItems.length === 0) return;
    if (collectionType === "HOME" && !addressId) return;
    if (collectionType === "CENTER" && !collectionCenterId) return;

    setQuoteLoading(true);
    setQuoteError("");
    const timer = setTimeout(() => {
      ordersApi
        .quote({
          collectionType: effectiveCollectionType,
          ...(collectionType === "HOME" ? { addressId } : { collectionCenterId }),
          ...(city ? { cityId: city.id } : {}),
          ...(appliedCoupon ? { couponCode: appliedCoupon } : {}),
          ...(prescriptionId ? { prescriptionId } : {}),
          useWallet,
          printedReport,
          items: itemsForQuote,
        })
        .then(setQuote)
        .catch((err) => {
          setQuote(null);
          setQuoteError(err instanceof ApiError ? err.message : "Couldn't calculate your total");
        })
        .finally(() => setQuoteLoading(false));
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthed, cartItems.length, collectionType, addressId, collectionCenterId, city?.id, appliedCoupon, useWallet, printedReport, itemsForQuote]);

  // Checks whether any partner lab covers this address's pincode + every item in the cart —
  // gates checkout entirely when it doesn't (see orders.service.ts's priceOrder(), which enforces
  // the same rule server-side; this is the user-facing version of that same check, run earlier so
  // a customer finds out before filling in slot/payment details, not after submitting).
  useEffect(() => {
    if (collectionType !== "HOME" || !addressId || cartItems.length === 0 || prescriptionId) {
      setServiceability(null);
      return;
    }
    const address = addresses.find((a) => a.id === addressId);
    if (!address) return;

    let cancelled = false;
    setServiceabilityChecking(true);
    setNotifySubmitted(false);
    setNotifyError("");
    labsApi
      .checkServiceability(
        address.pincode,
        itemsForQuote.map((i) => ({ itemType: i.itemType, itemId: i.itemId })),
      )
      .then((res) => {
        if (!cancelled) setServiceability(res);
      })
      .catch(() => {
        if (!cancelled) setServiceability(null);
      })
      .finally(() => {
        if (!cancelled) setServiceabilityChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [collectionType, addressId, addresses, itemsForQuote, cartItems.length]);

  async function handleNotifyMe() {
    const address = addresses.find((a) => a.id === addressId);
    if (!address || !/^[6-9]\d{9}$/.test(notifyPhone)) {
      setNotifyError("Enter a valid 10-digit mobile number");
      return;
    }
    setNotifyError("");
    try {
      await pincodeNotifyApi.submit(notifyPhone, address.pincode);
      setNotifySubmitted(true);
    } catch (err) {
      setNotifyError(err instanceof ApiError ? err.message : "Couldn't submit — please try again");
    }
  }

  function applyPickedAddress(picked: PickedLocation["address"]) {
    // Read the ref once, outside the updater: React may run the updater twice (StrictMode), and
    // reading the ref it just wrote would make the second run treat map text as hand-typed.
    const lastAutoFilled = autoFilledRef.current;
    setNewAddress((a) => {
      const { next, autoFilled } = mergePickedAddress(a, picked, lastAutoFilled);
      autoFilledRef.current = autoFilled;
      return next;
    });
  }

  async function handleUseMyLocation() {
    setLocating(true);
    const pos = await getCurrentPosition();
    setNewAddressCoords(pos);
    // Fill street/city/pincode for the GPS point too, not just the map picker.
    if (pos) applyPickedAddress(await reverseGeocodeAddress(pos.lat, pos.lng));
    setLocating(false);
  }

  function handleMapLocationConfirm(result: PickedLocation) {
    setNewAddressCoords({ lat: result.lat, lng: result.lng });
    applyPickedAddress(result.address);
  }

  async function handleQuickFixLocationConfirm(address: Address, result: PickedLocation) {
    const dto: NewAddressInput = { line1: address.line1, city: address.city, pincode: address.pincode, lat: result.lat, lng: result.lng };
    if (address.label) dto.label = address.label;
    if (address.state) dto.state = address.state;
    if (address.phone) dto.phone = address.phone;
    try {
      const updated = await patientsApi.updateAddress(address.id, dto);
      setAddresses((prev) => prev.map((a) => (a.id === address.id ? updated : a)));
      setQuickFixError("");
    } catch (err) {
      setQuickFixError(err instanceof ApiError ? err.message : "Couldn't save this location");
    }
  }

  async function handleAddFamilyMember() {
    if (!newFamily.name.trim() || !newFamily.relation.trim()) {
      setSubmitError("Enter the patient's name to continue");
      return;
    }
    const age = newFamily.age.trim() ? Number(newFamily.age) : undefined;
    if (age !== undefined && (!Number.isInteger(age) || age < 0 || age > 120)) {
      setSubmitError("Enter a valid age");
      return;
    }
    try {
      const created = await patientsApi.addFamilyMember({
        name: newFamily.name,
        relation: newFamily.relation,
        ...(newFamily.gender ? { gender: newFamily.gender } : {}),
        ...(age !== undefined ? { age } : {}),
      });
      setFamilyMembers((prev) => [...prev, created]);
      setShowAddFamily(false);
      setSubmitError("");
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "Couldn't add patient profile");
    }
  }

  function resetAddressForm() {
    setNewAddress({ label: "Home", line1: "", city: "", pincode: "", phone: "" });
    setNewAddressCoords(null);
    autoFilledRef.current = {};
    setEditingAddressId(null);
  }

  function handleStartEditAddress(address: Address) {
    // Treat the saved text like a previous pick: choosing a new location on the map (or GPS)
    // replaces it, but anything typed during this edit is still never overwritten.
    autoFilledRef.current = { line1: address.line1, city: address.city, pincode: address.pincode };
    setNewAddress({
      label: address.label ?? "",
      line1: address.line1,
      city: address.city,
      pincode: address.pincode,
      phone: address.phone ?? "",
    });
    setNewAddressCoords(address.lat && address.lng ? { lat: address.lat, lng: address.lng } : null);
    setEditingAddressId(address.id);
    setShowAddAddress(true);
  }

  async function handleSaveAddress() {
    if (!newAddress.line1.trim() || !newAddress.city.trim() || !/^\d{6}$/.test(newAddress.pincode)) {
      setSubmitError("Enter address line, city and a valid 6-digit pincode to continue");
      return;
    }
    const dto = {
      line1: newAddress.line1,
      city: newAddress.city,
      pincode: newAddress.pincode,
      ...(newAddress.label ? { label: newAddress.label } : {}),
      ...(newAddress.phone ? { phone: newAddress.phone } : {}),
      ...(newAddressCoords ? { lat: newAddressCoords.lat, lng: newAddressCoords.lng } : {}),
    };
    try {
      if (editingAddressId) {
        const updated = await patientsApi.updateAddress(editingAddressId, dto);
        setAddresses((prev) => prev.map((a) => (a.id === editingAddressId ? updated : a)));
      } else {
        const created = await patientsApi.addAddress({ ...dto, isDefault: addresses.length === 0 });
        setAddresses((prev) => [...prev, created]);
        setAddressId(created.id);
      }
      setShowAddAddress(false);
      resetAddressForm();
      setSubmitError("");
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "Couldn't save address");
    }
  }

  async function handleAssignPatient(item: CartItem, familyMemberId: string) {
    try {
      const updated = await cartApi.updatePatient(item.id, familyMemberId || null);
      setCartItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
    } catch {
      // non-fatal — the patient assignment can be retried; don't block the whole page on it
    }
  }

  function applyCoupon() {
    setAppliedCoupon(couponCode.trim().toUpperCase());
  }

  // Every cart item defaults to "Myself" (familyMemberId null) — a family member is an explicit,
  // optional override, never a requirement to check out. See dashboard's fix note: users were
  // previously force-blocked from booking for themselves once they'd added a family member.
  const canSubmit =
    cartItems.length > 0 &&
    (collectionType === "HOME" ? Boolean(addressId) : Boolean(collectionCenterId)) &&
    (collectionType !== "HOME" || Boolean(prescriptionId) || serviceability?.available === true) &&
    Boolean(slotId) &&
    Boolean(scheduledDate) &&
    !quoteLoading &&
    Boolean(quote) &&
    (!printedReport || printedTermsAccepted) &&
    paymentMethods.some((m) => m.id === paymentMethod);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setSubmitError("");

    const booking = {
      collectionType: effectiveCollectionType,
      ...(collectionType === "HOME" ? { addressId } : { collectionCenterId }),
      ...(city ? { cityId: city.id } : {}),
      slotId,
      scheduledDate,
      ...(appliedCoupon ? { couponCode: appliedCoupon } : {}),
      ...(prescriptionId ? { prescriptionId } : {}),
      useWallet,
      printedReport,
      ...(printedReport ? { printedReportTermsAccepted: printedTermsAccepted } : {}),
      items: itemsForQuote,
    };

    try {
      // Pay first, then book: with something to pay online, nothing is booked until the payment is verified.
      if (paymentMethod === "ONLINE" && quote && quote.total > 0) {
        setPaying(true);
        const outcome = await payAndBook(booking, cartItems.map((i) => i.catalogueItem?.name ?? "Test").join(", "));
        setPaying(false);
        if (outcome.status === "success") {
          clearActivePrescriptionId();
          window.location.href = `/booking/${outcome.order.id}?success=1`;
        } else if (outcome.status === "pending") {
          // Paid, but our confirmation call didn't get through — the server books it from Razorpay's webhook.
          clearActivePrescriptionId();
          setPaymentNotice(outcome.message);
          setTimeout(() => {
            window.location.href = "/dashboard?section=bookings";
          }, 4000);
        } else if (outcome.status === "cancelled") {
          setSubmitError("Payment cancelled. Nothing was booked — you can try again.");
        } else if (outcome.status === "failed") {
          setSubmitError(`Payment failed — ${outcome.message}. Nothing was booked — you can try again.`);
        } else {
          setSubmitError(outcome.message);
        }
        return;
      }

      // Pay at collection, or nothing left to pay (wallet / coupon cover it): booked at once.
      const created = await ordersApi.checkout({ ...booking, paymentMethod });
      clearActivePrescriptionId();
      window.location.href = `/booking/${created.id}?success=1`;
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "Something went wrong — please try again");
    } finally {
      setPaying(false);
      setSubmitting(false);
    }
  }

  if (isAuthed === false) {
    return (
      <section className="py-16">
        <div className="container-page mx-auto max-w-md">
          <div className="surface-card p-10 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-primary-soft text-primary">
              <User className="h-7 w-7" />
            </span>
            <h1 className="mt-5 text-xl font-extrabold">Log in to continue</h1>
            <Link to="/login" search={{ redirect: "/checkout" }} className="mt-6 block">
              <ActionButton variant="primary" size="lg" className="w-full">
                Log in
              </ActionButton>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  if (loading) {
    return (
      <section className="py-16">
        <div className="container-page mx-auto max-w-md text-center text-sm text-muted-foreground">Loading checkout…</div>
      </section>
    );
  }

  if (loadError) {
    return (
      <section className="py-16">
        <div className="container-page mx-auto max-w-md text-center text-sm font-semibold text-destructive">{loadError}</div>
      </section>
    );
  }

  if (cartItems.length === 0) {
    return (
      <section className="py-16">
        <div className="container-page mx-auto max-w-md text-center">
          <div className="surface-card p-10">
            <h1 className="text-xl font-extrabold">Your cart is empty</h1>
            <p className="mt-2 text-sm text-muted-foreground">Add a test or package before checking out.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link to="/tests">
                <ActionButton variant="outline" size="md">
                  Browse tests
                </ActionButton>
              </Link>
              <Link to="/packages">
                <ActionButton variant="primary" size="md">
                  Browse packages
                </ActionButton>
              </Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="relative py-12 lg:py-16">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-gradient-to-b from-primary via-primary/70 to-transparent lg:h-[360px]" />

      <div className="container-page relative mb-6">
        <h1 className="text-2xl font-extrabold text-primary-foreground sm:text-3xl">Checkout</h1>
        <p className="mt-2 max-w-xl text-sm text-primary-foreground/80">
          Confirm your patients, collection details and slot to complete your booking.
        </p>
      </div>

      <div className="container-page relative">
        <form onSubmit={handleSubmit} className="flex flex-col gap-8 lg:flex-row lg:items-start">
          <div className="flex-1 space-y-6">
            {/* Items + patient assignment */}
            <div className="surface-card p-7 shadow-[var(--shadow-lift)]">
              <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">
                Items ({cartItems.length})
              </h2>
              <div className="mt-4 space-y-3">
                {cartItems.map((item) => (
                  <div key={item.id} className="flex flex-col gap-3 rounded-xl bg-muted p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{item.catalogueItem?.name ?? "Unavailable item"}</p>
                      <p className="text-xs text-muted-foreground">₹{item.catalogueItem?.price ?? "—"}</p>
                    </div>
                    <select
                      value={item.familyMemberId ?? ""}
                      onChange={(e) => handleAssignPatient(item, e.target.value)}
                      className="h-10 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold focus:outline-none"
                    >
                      <option value="">Myself</option>
                      {familyMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.relation})
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <Link
                to="/tests"
                className="mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-primary/40 text-sm font-bold text-primary hover:bg-primary-soft"
              >
                <Plus className="h-4 w-4" /> Add more tests
              </Link>

              <div className="mt-4 flex items-center justify-between border-t border-dashed border-border pt-4">
                <h3 className="text-xs font-extrabold tracking-wide text-muted-foreground uppercase">Patients</h3>
                <button
                  type="button"
                  onClick={() => setShowAddFamily((v) => !v)}
                  className="flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Add patient
                </button>
              </div>
              {showAddFamily ? (
                <div className="mt-3 grid gap-3 rounded-xl bg-muted p-4 sm:grid-cols-2">
                  <input
                    value={newFamily.name}
                    onChange={(e) => setNewFamily((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Full name"
                    className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-medium focus:outline-none"
                  />
                  <select
                    value={newFamily.relation}
                    onChange={(e) => setNewFamily((f) => ({ ...f, relation: e.target.value }))}
                    className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-semibold focus:outline-none"
                  >
                    {["Self", "Spouse", "Child", "Parent", "Other"].map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                  <select
                    value={newFamily.gender}
                    onChange={(e) => setNewFamily((f) => ({ ...f, gender: e.target.value }))}
                    className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-semibold focus:outline-none"
                  >
                    <option value="">Gender (optional)</option>
                    <option value="FEMALE">Female</option>
                    <option value="MALE">Male</option>
                    <option value="OTHER">Other</option>
                  </select>
                  <input
                    value={newFamily.age}
                    onChange={(e) => setNewFamily((f) => ({ ...f, age: e.target.value.replace(/\D/g, "").slice(0, 3) }))}
                    placeholder="Age"
                    inputMode="numeric"
                    className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-medium focus:outline-none"
                  />
                  <ActionButton type="button" onClick={handleAddFamilyMember} variant="primary" size="sm" className="sm:col-span-2">
                    Save patient
                  </ActionButton>
                </div>
              ) : null}
            </div>

            {/* Collection method — radiology has no real choice: imaging equipment stays at the
                lab, so every radiology order is a centre visit, matched by address pincode the
                same way a HOME order is (see OrdersService.priceOrder). The toggle below is
                hidden rather than showing a "Home Collection" option that would never work. */}
            {isRadiologyOnly ? (
              <div className="surface-card flex items-start gap-3 p-7">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                  <MapPin className="h-4.5 w-4.5" />
                </span>
                <span>
                  <span className="block text-sm font-bold">Lab visit required</span>
                  <span className="block text-xs text-muted-foreground">
                    Radiology scans can't be done at home. Add your address below and we'll match you to a nearby
                    partner lab that offers this scan — you'll visit them in person.
                  </span>
                </span>
              </div>
            ) : (
              <div className="surface-card p-7">
                <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Collection method</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setCollectionType("HOME")}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-4 text-left transition-colors",
                      collectionType === "HOME" ? "border-primary bg-primary-soft" : "border-border hover:border-primary/30",
                    )}
                  >
                    <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg", collectionType === "HOME" ? "bg-primary text-primary-foreground" : "bg-muted text-primary")}>
                      <Truck className="h-4.5 w-4.5" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold">Home Collection</span>
                      <span className="block text-xs text-muted-foreground">Phlebotomist visits your address</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollectionType("CENTER")}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-4 text-left transition-colors",
                      collectionType === "CENTER" ? "border-primary bg-primary-soft" : "border-border hover:border-primary/30",
                    )}
                  >
                    <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg", collectionType === "CENTER" ? "bg-primary text-primary-foreground" : "bg-muted text-primary")}>
                      <Building2 className="h-4.5 w-4.5" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold">Visit Collection Centre</span>
                      <span className="block text-xs text-muted-foreground">Walk in to a nearby centre</span>
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* Address or Centre */}
            {collectionType === "HOME" ? (
              <div className="surface-card p-7">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">
                    {isRadiologyOnly ? "Your address" : "Collection address"}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      resetAddressForm();
                      setShowAddAddress((v) => !v);
                    }}
                    className="flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add address
                  </button>
                </div>

                {addresses.length > 0 ? (
                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    {addresses.map((a) => (
                      <div
                        key={a.id}
                        className={cn(
                          "relative rounded-xl border px-4 py-3 text-left text-xs font-semibold transition-colors",
                          addressId === a.id ? "border-primary bg-primary-soft text-primary" : "border-border text-muted-foreground hover:border-primary/30",
                        )}
                      >
                        <button type="button" onClick={() => setAddressId(a.id)} className="block w-full pr-6 text-left">
                          <span className="block text-sm font-bold text-foreground">{a.label ?? "Address"}</span>
                          {a.line1}, {a.city} {a.pincode}
                          {a.lat && a.lng ? (
                            <span className="mt-1 flex items-center gap-1 text-[10px] font-bold text-success">
                              <Check className="h-3 w-3" /> Location confirmed
                            </span>
                          ) : (
                            <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-warning">
                              Location not confirmed
                              <span
                                role="button"
                                tabIndex={0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setQuickFixError("");
                                  setQuickFixAddressId(a.id);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.stopPropagation();
                                    setQuickFixError("");
                                    setQuickFixAddressId(a.id);
                                  }
                                }}
                                className="cursor-pointer underline hover:text-primary"
                              >
                                [Choose Location]
                              </span>
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleStartEditAddress(a);
                          }}
                          aria-label="Edit address"
                          className="absolute top-2 right-2 rounded-md p-1.5 text-muted-foreground hover:bg-card hover:text-primary"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">Add a collection address to continue.</p>
                )}
                {quickFixError ? <p className="mt-2 text-xs font-semibold text-danger">{quickFixError}</p> : null}

                {addressId && serviceabilityChecking ? (
                  <p className="mt-4 text-xs font-semibold text-muted-foreground">Checking availability at this address…</p>
                ) : null}

                {addressId && !serviceabilityChecking && serviceability?.available === false ? (
                  <div className="mt-4 rounded-xl border border-warning/30 bg-warning/10 p-4">
                    <p className="text-sm font-bold text-foreground">We're not yet available at this address</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      We don't have a partner lab serving this pincode yet — leave your number and we'll let you know the moment we do.
                    </p>
                    {notifySubmitted ? (
                      <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-success">
                        <Check className="h-3.5 w-3.5" /> Got it — we'll notify you as soon as we're available here.
                      </p>
                    ) : (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input
                          value={notifyPhone}
                          onChange={(e) => setNotifyPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                          inputMode="tel"
                          placeholder="Mobile number"
                          className="h-10 w-44 rounded-lg border border-border bg-card px-3 text-sm font-medium focus:outline-none"
                        />
                        <ActionButton type="button" variant="outline" size="sm" onClick={handleNotifyMe}>
                          Notify me
                        </ActionButton>
                      </div>
                    )}
                    {notifyError ? <p className="mt-2 text-xs font-semibold text-destructive">{notifyError}</p> : null}
                  </div>
                ) : null}

                {showAddAddress ? (
                  <div className="mt-4 grid gap-3 rounded-xl bg-muted p-4 sm:grid-cols-2">
                    <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase sm:col-span-2">
                      {editingAddressId ? "Edit address" : "New address"}
                    </p>
                    <input
                      value={newAddress.label}
                      onChange={(e) => setNewAddress((a) => ({ ...a, label: e.target.value }))}
                      placeholder="Label (e.g. Home)"
                      className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-medium focus:outline-none sm:col-span-2"
                    />
                    <input
                      required
                      value={newAddress.line1}
                      onChange={(e) => setNewAddress((a) => ({ ...a, line1: e.target.value }))}
                      placeholder="House / street / landmark"
                      className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-medium focus:outline-none sm:col-span-2"
                    />
                    <input
                      required
                      value={newAddress.city}
                      onChange={(e) => setNewAddress((a) => ({ ...a, city: e.target.value }))}
                      placeholder="City"
                      className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-medium focus:outline-none"
                    />
                    <input
                      required
                      inputMode="numeric"
                      value={newAddress.pincode}
                      onChange={(e) => setNewAddress((a) => ({ ...a, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
                      placeholder="Pincode"
                      className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-medium focus:outline-none"
                    />
                    <input
                      inputMode="tel"
                      value={newAddress.phone}
                      onChange={(e) => setNewAddress((a) => ({ ...a, phone: e.target.value.replace(/\D/g, "").slice(0, 10) }))}
                      placeholder="Contact number (optional)"
                      className="h-11 rounded-lg border border-border bg-card px-3 text-sm font-medium focus:outline-none sm:col-span-2"
                    />
                    <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={handleUseMyLocation}
                        disabled={locating}
                        className={cn(
                          "flex h-11 items-center justify-center gap-2 rounded-lg border text-sm font-bold",
                          newAddressCoords ? "border-success/40 bg-success-soft text-success" : "border-dashed border-border text-primary hover:bg-primary-soft",
                        )}
                      >
                        <Navigation className="h-4 w-4" />
                        {locating ? "Locating…" : newAddressCoords ? "Location captured" : "Use my current location"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMapPickerOpen(true)}
                        className={cn(
                          "flex h-11 items-center justify-center gap-2 rounded-lg border text-sm font-bold",
                          newAddressCoords ? "border-success/40 bg-success-soft text-success" : "border-dashed border-border text-primary hover:bg-primary-soft",
                        )}
                      >
                        <MapPin className="h-4 w-4" />
                        {newAddressCoords ? "Adjust pin on map" : "Choose location on map"}
                      </button>
                    </div>
                    <p className="text-[11px] text-muted-foreground sm:col-span-2">
                      Pinpointing your location gives an accurate home-collection fee.
                    </p>
                    <div className="flex gap-2 sm:col-span-2">
                      <ActionButton type="button" onClick={handleSaveAddress} variant="primary" size="sm" className="flex-1">
                        {editingAddressId ? "Update address" : "Save address"}
                      </ActionButton>
                      <ActionButton
                        type="button"
                        onClick={() => {
                          resetAddressForm();
                          setShowAddAddress(false);
                        }}
                        variant="outline"
                        size="sm"
                      >
                        Cancel
                      </ActionButton>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="surface-card p-7">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Choose a collection centre</h2>
                    <p className="mt-1 text-xs text-muted-foreground">MD Path Lab centres that do all the tests in your cart, nearest first.</p>
                  </div>
                  <label className="text-xs font-bold text-muted-foreground">
                    Your area pincode
                    <input
                      value={centrePincode}
                      onChange={(e) => setCentrePincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      inputMode="numeric"
                      placeholder="e.g. 208012"
                      className="mt-1 block h-10 w-36 rounded-lg border border-border bg-muted px-3 text-sm font-semibold focus:outline-none"
                    />
                  </label>
                </div>
                {centresLoading && centres.length === 0 ? (
                  <p className="mt-4 text-sm text-muted-foreground">Finding centres near you…</p>
                ) : centres.length === 0 ? (
                  <p className="mt-4 rounded-xl bg-warning/10 px-4 py-3 text-sm font-semibold text-warning">
                    No MD Path Lab collection centre does all the tests in your cart{centrePincode ? ` near ${centrePincode}` : ""} yet — please choose home
                    collection, or remove a test from the cart.
                  </p>
                ) : (
                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    {centres.map((c, i) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCollectionCenterId(c.id)}
                        className={cn(
                          "rounded-xl border px-4 py-3 text-left text-xs font-semibold transition-colors",
                          collectionCenterId === c.id ? "border-primary bg-primary-soft text-primary" : "border-border text-muted-foreground hover:border-primary/30",
                        )}
                      >
                        <span className="flex items-start justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-sm font-bold text-foreground">
                            <Building2 className="h-3.5 w-3.5 shrink-0" /> {c.name}
                          </span>
                          {c.inYourArea || c.distanceKm != null || i === 0 ? (
                            <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success">
                              {c.distanceKm != null ? `${c.distanceKm} km` : c.inYourArea ? "In your area" : "Nearest"}
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-1 flex items-start gap-1.5">
                          <MapPin className="mt-0.5 h-3 w-3 shrink-0" /> {c.address}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Date + slot */}
            <div className="surface-card p-7">
              <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Pick a date & time slot</h2>
              <input
                type="date"
                required
                min={todayIstDateString()}
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="mt-4 h-12 w-full rounded-xl border border-border bg-muted px-4 text-sm font-semibold focus:outline-none sm:w-56"
              />
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {slots.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!s.available}
                    onClick={() => setSlotId(s.id)}
                    className={cn(
                      "flex flex-col items-start gap-1 rounded-xl border px-4 py-3 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                      slotId === s.id ? "border-primary bg-primary-soft text-primary" : "border-border hover:border-primary/30",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <Clock className="h-4 w-4" /> {s.label}
                    </span>
                    {!s.available ? (
                      <span className="text-[11px] font-semibold text-muted-foreground">{s.isPast ? "Time passed" : "Fully booked"}</span>
                    ) : s.remainingCapacity !== null ? (
                      <span className="text-[11px] font-semibold text-muted-foreground">{s.remainingCapacity} left</span>
                    ) : null}
                  </button>
                ))}
              </div>
              {slots.length === 0 ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  {collectionType === "CENTER" && !collectionCenterId ? "Choose a collection centre to see available slots." : "Loading slots…"}
                </p>
              ) : null}
              <p className="mt-3 text-xs text-muted-foreground">Home collection is available from 7:00 AM to 10:00 PM.</p>
            </div>

            {/* Coupon */}
            <div className="surface-card p-7">
              <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Have a coupon?</h2>
              <div className="mt-4 flex gap-2">
                <input
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="Enter coupon code"
                  className="h-12 flex-1 rounded-xl border border-border bg-muted px-4 text-sm font-semibold uppercase focus:outline-none"
                />
                <ActionButton type="button" variant="outline" size="md" onClick={applyCoupon} disabled={!couponCode}>
                  Apply
                </ActionButton>
              </div>
              {appliedCoupon && quote && quote.discount > 0 ? (
                <p className="mt-2 text-xs font-bold text-success">Coupon {appliedCoupon} applied — ₹{quote.discount} off</p>
              ) : appliedCoupon && quoteError ? (
                <p className="mt-2 text-xs font-semibold text-destructive">{quoteError}</p>
              ) : null}
            </div>

            {/* Go Green — digital reports by default; printed reports: patient agrees to pay courier / postage */}
            <div className="surface-card p-7">
              <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Reports</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setPrintedReport(false)}
                  aria-pressed={!printedReport}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border-2 p-4 text-left transition-colors",
                    !printedReport ? "border-success bg-success/10" : "border-border hover:border-success/40",
                  )}
                >
                  <Leaf className="mt-0.5 h-5 w-5 shrink-0 text-success" />
                  <span>
                    <span className="block text-sm font-bold">Go Green — digital reports</span>
                    <span className="block text-xs text-muted-foreground">On the app, website and email. FREE.</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintedReport(true)}
                  aria-pressed={printedReport}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border-2 p-4 text-left transition-colors",
                    printedReport ? "border-primary bg-primary/5" : "border-border hover:border-primary/40",
                  )}
                >
                  <Printer className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                  <span>
                    <span className="block text-sm font-bold">I also want printed reports</span>
                    <span className="block text-xs text-muted-foreground">Sent by courier / post — courier charges payable by you.</span>
                  </span>
                </button>
              </div>
              {printedReport ? (
                <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-4">
                  <p className="text-xs text-foreground/80">{quote?.printedReportTerms ?? "Printed reports are sent by courier or post. The courier / postage charges, as applicable, will be paid by you. The lab will call you to confirm the delivery address and charges."}</p>
                  <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm font-bold">
                    <input
                      type="checkbox"
                      checked={printedTermsAccepted}
                      onChange={(e) => setPrintedTermsAccepted(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                    />
                    I agree to pay the courier / postage charges for my printed reports.
                  </label>
                  {!printedTermsAccepted ? (
                    <p className="mt-2 text-xs font-semibold text-warning">Please tick to agree, or choose Go Green, to confirm your booking.</p>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Wallet */}
            {walletBalance > 0 ? (
              <div className="surface-card p-7">
                <button
                  type="button"
                  onClick={() => setUseWallet((v) => !v)}
                  className="flex w-full items-center justify-between gap-3 text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg", useWallet ? "bg-primary text-primary-foreground" : "bg-muted text-primary")}>
                      <Wallet className="h-4.5 w-4.5" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold">Use wallet balance</span>
                      <span className="block text-xs text-muted-foreground">Available: ₹{walletBalance}</span>
                    </span>
                  </span>
                  <span
                    className={cn(
                      "flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors",
                      useWallet ? "bg-primary" : "bg-muted",
                    )}
                  >
                    <span className={cn("h-5 w-5 rounded-full bg-card shadow-sm transition-transform", useWallet ? "translate-x-5" : "translate-x-0")} />
                  </span>
                </button>
                {useWallet && quote && quote.walletUsed > 0 ? (
                  <p className="mt-2 text-xs font-bold text-success">₹{quote.walletUsed} will be deducted from your wallet</p>
                ) : null}
              </div>
            ) : null}

            {/* Payment method */}
            <div className="surface-card p-7">
              <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Payment method</h2>
              {paymentMethods.length === 0 ? (
                <p className="mt-4 rounded-xl bg-destructive/10 p-4 text-sm font-semibold text-destructive">
                  No payment method is currently available — please check back shortly.
                </p>
              ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {paymentMethods.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMethod(m.id)}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-4 text-left transition-colors",
                      paymentMethod === m.id ? "border-primary bg-primary-soft" : "border-border hover:border-primary/30",
                    )}
                  >
                    <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg", paymentMethod === m.id ? "bg-primary text-primary-foreground" : "bg-muted text-primary")}>
                      <m.icon className="h-4.5 w-4.5" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold">{m.label}</span>
                      <span className="block text-xs text-muted-foreground">{m.text}</span>
                    </span>
                  </button>
                ))}
              </div>
              )}
            </div>

            {paymentNotice ? (
              <p role="status" className="rounded-xl border border-success/30 bg-success/10 p-4 text-sm font-semibold text-success">
                {paymentNotice}
              </p>
            ) : null}
            {submitError ? (
              <p className="rounded-xl bg-destructive/10 p-4 text-sm font-semibold text-destructive">{submitError}</p>
            ) : null}

            <ActionButton variant="primary" size="lg" className="w-full" type="submit" disabled={!canSubmit || submitting || paying}>
              {paying ? "Waiting for payment…" : submitting ? "Confirming…" : quote ? `Confirm booking · ₹${quote.total}` : "Confirm booking"}
            </ActionButton>
          </div>

          {/* Summary */}
          <aside className="w-full space-y-5 lg:sticky lg:top-24 lg:w-[380px] lg:shrink-0">
            <div className="rounded-[var(--radius-lg)] border border-warning/25 bg-warning/10 p-7 shadow-[var(--shadow-lift)]">
              <span className="rounded-full bg-warning/25 px-3 py-1 text-[11px] font-bold text-foreground uppercase">Booking summary</span>

              <div className="mt-4 space-y-2 border-t border-dashed border-warning/25 pt-4 text-xs">
                {cartItems.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-3">
                    <span className="min-w-0 truncate text-foreground/85">
                      {item.catalogueItem?.name}
                      <span className="text-muted-foreground">
                        {" "}
                        · {item.familyMemberId ? familyMembers.find((m) => m.id === item.familyMemberId)?.name : "Myself"}
                      </span>
                    </span>
                    <span className="shrink-0 font-bold">₹{item.catalogueItem?.price ?? "—"}</span>
                  </div>
                ))}
              </div>

              <div className="mt-3 space-y-2 border-t border-dashed border-warning/25 pt-3 text-xs">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span className="font-bold">{quote ? `₹${quote.subtotal}` : "—"}</span>
                </div>
                {collectionType === "HOME" && quote?.feeCalculable && quote.distanceKm !== null ? (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Distance from lab</span>
                    <span className="font-bold text-foreground">{quote.distanceKm} km</span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>{quote?.collectionFee ? `Additional collection charge${quote.distanceKm !== null ? ` (${quote.distanceKm} km from lab)` : ""}` : "Collection fee"}</span>
                  {quoteLoading ? (
                    <span className="flex items-center gap-1 font-bold">
                      <Loader2 className="h-3 w-3 animate-spin" /> Calculating…
                    </span>
                  ) : !quote ? (
                    <span className="font-bold">—</span>
                  ) : collectionType === "CENTER" ? (
                    <span className="font-bold text-success">FREE</span>
                  ) : !quote.feeCalculable ? (
                    <span className="font-bold text-warning">To be confirmed</span>
                  ) : !quote.withinRange ? (
                    <span className="font-bold text-warning">₹{quote.collectionFee} (outside standard range)</span>
                  ) : quote.collectionFee === 0 ? (
                    <span className="font-bold text-success">FREE</span>
                  ) : (
                    <span className="font-bold">₹{quote.collectionFee}</span>
                  )}
                </div>
                {collectionType === "HOME" && quote?.feeCalculable && quote.nearestCentreName ? (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Nearest collection centre</span>
                    <span className="font-bold text-foreground">{quote.nearestCentreName}</span>
                  </div>
                ) : null}
                {quote && quote.printingCharge ? (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Printing charge (printed reports)</span>
                    <span className="font-bold">₹{quote.printingCharge}</span>
                  </div>
                ) : null}
                {quote && quote.discount > 0 ? (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Coupon discount</span>
                    <span className="font-bold text-success">-₹{quote.discount}</span>
                  </div>
                ) : null}
                {quote && quote.walletUsed > 0 ? (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Wallet applied</span>
                    <span className="font-bold text-success">-₹{quote.walletUsed}</span>
                  </div>
                ) : null}
                {quote && !quote.feeCalculable && collectionType === "HOME" ? (
                  <p className="flex items-start gap-1.5 rounded-lg bg-card/70 p-2.5 text-[11px] text-muted-foreground">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-warning" />
                    We couldn't determine your exact distance yet — showing ₹0 for now. Add your location above for an
                    accurate fee, or our team will confirm it before collection.
                  </p>
                ) : null}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-warning/25 pt-4">
                <span className="text-sm font-extrabold">Amount payable</span>
                <span className="text-2xl font-extrabold text-primary">{quote ? `₹${quote.total}` : "—"}</span>
              </div>

              <div className="mt-4 flex items-center gap-2 rounded-xl bg-card/70 px-4 py-2.5">
                {collectionType === "HOME" ? <MapPin className="h-4 w-4 shrink-0 text-primary" /> : <Building2 className="h-4 w-4 shrink-0 text-primary" />}
                <p className="text-xs font-semibold text-foreground/80">
                  {collectionType === "HOME"
                    ? addresses.find((a) => a.id === addressId)?.city ?? "Select an address"
                    : centres.find((c) => c.id === collectionCenterId)?.name ?? "Select a centre"}
                </p>
              </div>
              <div className="mt-2 flex items-center gap-2 rounded-xl bg-card/70 px-4 py-2.5">
                <Clock className="h-4 w-4 shrink-0 text-primary" />
                <p className="text-xs font-semibold text-foreground/80">{slots.find((s) => s.id === slotId)?.label ?? "Select a slot"}</p>
              </div>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-success/20 bg-success-soft p-6">
              <p className="flex items-center gap-2 text-sm font-bold">
                <ShieldCheck className="h-4 w-4 text-success" /> Free cancellation up to 2 hrs before your slot
              </p>
              <p className="mt-2 flex items-center gap-2 text-sm font-bold">
                <BadgeCheck className="h-4 w-4 text-success" /> NABL & CAP certified labs
              </p>
              <p className="mt-2 flex items-center gap-2 text-sm font-bold">
                <Check className="h-4 w-4 text-success" /> Certified phlebotomists
              </p>
            </div>
          </aside>
        </form>
      </div>

      <LocationPickerDialog
        open={mapPickerOpen}
        onOpenChange={setMapPickerOpen}
        initial={newAddressCoords}
        onConfirm={handleMapLocationConfirm}
      />
      <LocationPickerDialog
        open={quickFixAddressId !== null}
        onOpenChange={(open) => {
          if (!open) setQuickFixAddressId(null);
        }}
        initial={null}
        onConfirm={(result) => {
          const address = addresses.find((a) => a.id === quickFixAddressId);
          setQuickFixAddressId(null);
          if (address) void handleQuickFixLocationConfirm(address, result);
        }}
      />
    </section>
  );
}
