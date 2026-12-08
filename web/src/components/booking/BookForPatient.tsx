import { useEffect, useState } from "react";
import { CalendarCheck, MapPin, Package, Receipt, ShieldCheck } from "lucide-react";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import {
  addressLine,
  inputClass,
  NewAddressForm,
  SlotPicker,
  TestPicker,
  todayIst,
  type PickedTest,
} from "@/components/admin/booking/BookingFormParts";
import { collectionCentresApi, type NearbyCentre } from "@/lib/api";
import type {
  PartnerBookingInput,
  PartnerBookingQuote,
  PartnerPatientAddress,
  PartnerVerifiedPatient,
} from "@/lib/partner-api";
import { cn } from "@/lib/utils";
import { ReferrerPicker, type Referrer } from "@/components/booking/ReferrerPicker";

/**
 * "Book for a patient" — used by the partner portal and the lab portal. The patient's mobile is verified with an OTP
 * they read out, then where / tests / slot, priced live, paid at collection. Only the API calls and a few words differ.
 */
export type BookForPatientApi = {
  sendOtp: (phone: string) => Promise<{ message: string; devCode?: string }>;
  verify: (phone: string, otp: string, name?: string) => Promise<PartnerVerifiedPatient>;
  addAddress: (
    patientToken: string,
    address: Record<string, string>,
  ) => Promise<{ address: PartnerPatientAddress; addresses: PartnerPatientAddress[] }>;
  quote: (input: PartnerBookingInput) => Promise<PartnerBookingQuote>;
  create: (
    input: PartnerBookingInput & {
      slotId: string;
      scheduledDate: string;
      patientConsent: true;
      printedReportTermsAccepted?: boolean;
      note?: string;
      referredByPartnerId?: string;
    },
  ) => Promise<{ orderNumber: string; total: number }>;
};

type Props = {
  api: BookForPatientApi;
  errorText: (err: unknown, fallback: string) => string;
  /** The tick-box the booker confirms, e.g. "The patient asked me to book these tests for them." */
  consentLabel: string;
  /** Limits the test search (keys "ITEMTYPE:id"), e.g. to what this lab offers. */
  allowedItems?: Set<string> | undefined;
  /** Label for a centre visit, e.g. "Centre visit". */
  centreLabel?: string;
  /**
   * The centres a centre visit can be booked at. Default: partner labs' centres (MD Path Lab Collection Centre) that do
   * every test picked, nearest to the patient's pincode first — so the booking goes to that lab. The lab portal passes
   * its own centre only.
   */
  loadCentres?: (q: { pincode?: string; items: { itemType: string; itemId: string }[] }) => Promise<NearbyCentre[]>;
  /** Shows the optional "Referred by" doctor / clinic picker (lab portal). */
  loadReferrers?: (() => Promise<Referrer[]>) | undefined;
  onCancel: () => void;
  onBooked: (r: { orderNumber: string; total: number }) => void;
};

function Step({
  n,
  title,
  icon: Icon,
  children,
}: {
  n: number;
  title: string;
  icon: typeof Package;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center gap-2 text-sm font-extrabold">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-primary-soft text-xs text-primary">
          {n}
        </span>
        <Icon className="h-4 w-4 text-primary" />
        {title}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function PatientStep({
  api,
  errorText,
  onVerified,
}: Pick<Props, "api" | "errorText"> & { onVerified: (p: PartnerVerifiedPatient) => void }) {
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send() {
    if (!/^[6-9]\d{9}$/.test(phone)) return setError("Enter the patient's 10-digit mobile number");
    setBusy(true);
    setError("");
    try {
      const r = await api.sendOtp(phone);
      setSent(r.message + (r.devCode ? ` (test code ${r.devCode})` : ""));
    } catch (err) {
      setError(errorText(err, "Couldn't send the OTP"));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (!/^\d{6}$/.test(otp)) return setError("Enter the 6-digit OTP");
    setBusy(true);
    setError("");
    try {
      onVerified(await api.verify(phone, otp, name.trim() || undefined));
    } catch (err) {
      setError(errorText(err, "Couldn't verify the OTP"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-bold text-muted-foreground">
          Patient's mobile number *
          <input
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value.replace(/\D/g, "").slice(0, 10));
              setSent(null);
              setOtp("");
            }}
            inputMode="numeric"
            placeholder="10-digit mobile"
            className={cn(inputClass, "mt-1")}
          />
        </label>
        <label className="text-xs font-bold text-muted-foreground">
          Patient's name (for a new patient)
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full name"
            className={cn(inputClass, "mt-1")}
          />
        </label>
      </div>
      {!sent ? (
        <ActionButton size="sm" onClick={send} disabled={busy}>
          {busy ? "Sending…" : "Send OTP to patient"}
        </ActionButton>
      ) : (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-success">{sent}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              placeholder="6-digit OTP"
              className={cn(inputClass, "w-40")}
            />
            <ActionButton size="sm" variant="navy" onClick={verify} disabled={busy}>
              {busy ? "Checking…" : "Verify"}
            </ActionButton>
            <button
              type="button"
              onClick={send}
              disabled={busy}
              className="text-xs font-bold text-primary hover:underline"
            >
              Resend
            </button>
          </div>
        </div>
      )}
      {error ? <p className="text-xs font-semibold text-destructive">{error}</p> : null}
    </div>
  );
}

export function BookForPatient({
  api,
  errorText,
  consentLabel,
  allowedItems,
  centreLabel = "Centre visit",
  loadCentres = (q) => collectionCentresApi.nearby(q),
  loadReferrers,
  onCancel,
  onBooked,
}: Props) {
  const [patient, setPatient] = useState<PartnerVerifiedPatient | null>(null);
  const [addresses, setAddresses] = useState<PartnerPatientAddress[]>([]);
  const [collectionType, setCollectionType] = useState<"HOME" | "CENTER">("HOME");
  const [addressId, setAddressId] = useState("");
  const [addingAddress, setAddingAddress] = useState(false);
  const [centres, setCentres] = useState<NearbyCentre[] | null>(null);
  const [centreId, setCentreId] = useState("");
  // The patient's area, for the nearest centres (filled from their saved address).
  const [centrePincode, setCentrePincode] = useState("");
  const [tests, setTests] = useState<PickedTest[]>([]);
  const [date, setDate] = useState(todayIst());
  const [slotId, setSlotId] = useState("");
  const [printed, setPrinted] = useState(false);
  const [printedAgreed, setPrintedAgreed] = useState(false);
  const [consent, setConsent] = useState(false);
  const [note, setNote] = useState("");
  const [referrerId, setReferrerId] = useState("");
  const [quote, setQuote] = useState<PartnerBookingQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  // Centres for a centre visit: refetched when the pincode or the tests change; the nearest is selected.
  const centreItemsKey = tests.map((t) => `${t.itemType}:${t.itemId}`).join(",");
  useEffect(() => {
    if (collectionType !== "CENTER") return;
    const pincode = /^[1-9]\d{5}$/.test(centrePincode) ? centrePincode : undefined;
    if (centrePincode && !pincode) return; // still typing
    let cancelled = false;
    setCentres(null);
    const t = setTimeout(() => {
      loadCentres({
        ...(pincode ? { pincode } : {}),
        items: centreItemsKey
          ? centreItemsKey.split(",").map((k) => {
              const [itemType, itemId] = k.split(":");
              return { itemType: itemType!, itemId: itemId! };
            })
          : [],
      })
        .then((list) => {
          if (cancelled) return;
          setCentres(list);
          setCentreId(list[0]?.id ?? "");
          setSlotId("");
        })
        .catch(() => {
          if (!cancelled) setCentres([]);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // loadCentres is a stable prop/default; refetch only follows the inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionType, centrePincode, centreItemsKey]);

  const token = patient?.patientToken ?? "";
  const ready = token && tests.length > 0 && (collectionType === "HOME" ? addressId : centreId);
  const input: PartnerBookingInput | null = ready
    ? {
        patientToken: token,
        collectionType,
        ...(collectionType === "HOME" ? { addressId } : { collectionCenterId: centreId }),
        items: tests.map((t) => ({ itemType: t.itemType, itemId: t.itemId })),
        ...(printed ? { printedReport: true } : {}),
      }
    : null;
  const inputKey = input ? JSON.stringify(input) : "";

  useEffect(() => {
    setQuote(null);
    setQuoteError("");
    if (!inputKey) return;
    let current = true;
    const t = setTimeout(() => {
      api
        .quote(JSON.parse(inputKey))
        .then((q) => current && setQuote(q))
        .catch((err) => current && setQuoteError(errorText(err, "Couldn't price this booking")));
    }, 300);
    return () => {
      current = false;
      clearTimeout(t);
    };
    // api/errorText are stable module-level objects; re-pricing only follows the inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey]);

  async function create() {
    if (!input || !slotId || !consent) return;
    setCreating(true);
    setCreateError("");
    try {
      const r = await api.create({
        ...input,
        slotId,
        scheduledDate: date,
        patientConsent: true,
        ...(printed ? { printedReportTermsAccepted: printedAgreed } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(referrerId ? { referredByPartnerId: referrerId } : {}),
      });
      onBooked({ orderNumber: r.orderNumber, total: r.total });
    } catch (err) {
      setCreateError(errorText(err, "Couldn't create the booking"));
      setCreating(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div className="space-y-5">
        <Step n={1} title="Patient" icon={ShieldCheck}>
          {patient ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-success/10 px-4 py-3 text-sm">
              <p className="font-bold text-success">
                ✓ {patient.patient.name ?? "Patient"} · {patient.patient.phone} verified
                {patient.patient.newAccount ? " (new patient)" : ""}
              </p>
              <button
                type="button"
                onClick={() => setPatient(null)}
                className="text-xs font-bold text-primary hover:underline"
              >
                Change patient
              </button>
            </div>
          ) : (
            <PatientStep
              api={api}
              errorText={errorText}
              onVerified={(p) => {
                setPatient(p);
                setAddresses(p.addresses);
                setCentrePincode((p.addresses.find((a) => a.isDefault) ?? p.addresses[0])?.pincode ?? "");
                setAddressId((p.addresses.find((a) => a.isDefault) ?? p.addresses[0])?.id ?? "");
              }}
            />
          )}
        </Step>

        {patient ? (
          <>
            <Step n={2} title="Where" icon={MapPin}>
              <div className="flex rounded-xl bg-muted p-1 sm:w-fit">
                {(["HOME", "CENTER"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setCollectionType(t);
                      setSlotId("");
                    }}
                    className={cn(
                      "flex-1 rounded-lg px-4 py-1.5 text-sm font-bold",
                      collectionType === t ? "bg-card shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    {t === "HOME" ? "Home collection" : centreLabel}
                  </button>
                ))}
              </div>
              {collectionType === "HOME" ? (
                <div className="mt-4 space-y-2">
                  {addresses.length === 0 && !addingAddress ? (
                    <p className="text-xs text-muted-foreground">
                      No saved address — add the patient's address.
                    </p>
                  ) : null}
                  {addresses.map((a) => (
                    <label
                      key={a.id}
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm",
                        addressId === a.id ? "border-primary bg-primary-soft" : "border-border",
                      )}
                    >
                      <input
                        type="radio"
                        name="address"
                        checked={addressId === a.id}
                        onChange={() => setAddressId(a.id)}
                        className="mt-1"
                      />
                      <span>
                        {a.label ? <span className="font-bold">{a.label} · </span> : null}
                        {addressLine(a)}
                      </span>
                    </label>
                  ))}
                  {addingAddress ? (
                    <NewAddressForm<PartnerPatientAddress>
                      save={async (a) => {
                        const r = await api.addAddress(token, a as Record<string, string>);
                        setAddresses(r.addresses);
                        return r.address;
                      }}
                      onCancel={() => setAddingAddress(false)}
                      onSaved={(a) => {
                        setAddressId(a.id);
                        setAddingAddress(false);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAddingAddress(true)}
                      className="text-xs font-bold text-primary hover:underline"
                    >
                      + Add a new address
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  <label className="block text-xs font-bold text-muted-foreground">
                    Patient&apos;s area pincode
                    <input
                      value={centrePincode}
                      onChange={(e) => setCentrePincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      inputMode="numeric"
                      placeholder="e.g. 208012"
                      className={cn(inputClass, "mt-1 w-40")}
                    />
                  </label>
                  {centres === null ? (
                    <p className="text-xs text-muted-foreground">Finding centres…</p>
                  ) : centres.length === 0 ? (
                    <p className="rounded-xl bg-warning/10 px-3 py-2 text-xs font-semibold text-warning">
                      No MD Path Lab centre does {tests.length ? "all these tests" : "tests"}
                      {centrePincode ? ` near ${centrePincode}` : ""} yet — choose home collection.
                    </p>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {centres.map((c, i) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setCentreId(c.id);
                            setSlotId("");
                          }}
                          className={cn(
                            "rounded-xl border px-3 py-2.5 text-left text-xs transition-colors",
                            centreId === c.id ? "border-primary bg-primary-soft" : "border-border hover:border-primary/30",
                          )}
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-sm font-bold">{c.labName ?? c.name}</span>
                            {c.inYourArea || c.distanceKm != null || i === 0 ? (
                              <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success">
                                {c.distanceKm != null ? `${c.distanceKm} km` : c.inYourArea ? "In the area" : "Nearest"}
                              </span>
                            ) : null}
                          </span>
                          <span className="mt-1 block text-muted-foreground">{c.address}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {!tests.length ? <p className="text-[11px] text-muted-foreground">Add the tests below — the list then shows only centres that do all of them.</p> : null}
                </div>
              )}
            </Step>

            <Step n={3} title="Tests" icon={Package}>
              <TestPicker value={tests} onChange={setTests} allowed={allowedItems} />
              <label className="mt-4 flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={printed}
                  onChange={(e) => setPrinted(e.target.checked)}
                  className="mt-1"
                />
                <span>
                  <span className="font-bold">Printed reports</span>{" "}
                  <span className="text-muted-foreground">
                    (otherwise Go Green — digital reports)
                  </span>
                </span>
              </label>
              {printed ? (
                <div className="mt-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
                  <p>
                    {quote?.printedReportTerms ??
                      "Courier / postage charges for printed reports are paid by the patient; the lab calls them to confirm."}
                  </p>
                  <label className="mt-2 flex items-start gap-2 font-bold">
                    <input
                      type="checkbox"
                      checked={printedAgreed}
                      onChange={(e) => setPrintedAgreed(e.target.checked)}
                      className="mt-0.5"
                    />
                    The patient agrees to pay the courier / postage charges.
                  </label>
                </div>
              ) : null}
            </Step>

            <Step n={4} title="Date & slot" icon={CalendarCheck}>
              <SlotPicker
                date={date}
                slotId={slotId}
                collectionType={collectionType}
                collectionCenterId={collectionType === "CENTER" ? centreId || undefined : undefined}
                onChange={(d, s) => {
                  setDate(d);
                  setSlotId(s);
                }}
              />
            </Step>
          </>
        ) : null}
      </div>

      <div className="lg:sticky lg:top-6 lg:self-start">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-extrabold">
            <Receipt className="h-4 w-4 text-primary" /> Summary
          </div>
          <div className="mt-4 space-y-1.5 text-sm">
            {!input ? (
              <p className="text-xs text-muted-foreground">
                Verify the patient, choose where and add tests to see the price.
              </p>
            ) : quoteError ? (
              <p className="text-xs font-semibold text-destructive">{quoteError}</p>
            ) : !quote ? (
              <p className="text-xs text-muted-foreground">Working out the price…</p>
            ) : (
              <>
                <div className="flex justify-between">
                  <span>Tests ({quote.items.length})</span>
                  <span className="font-semibold">₹{quote.subtotal}</span>
                </div>
                {quote.discount ? (
                  <div className="flex justify-between text-success">
                    <span>Discount</span>
                    <span className="font-semibold">-₹{quote.discount}</span>
                  </div>
                ) : null}
                <div className="flex justify-between">
                  <span>Collection charge</span>
                  <span className="font-semibold">₹{quote.collectionFee}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-base font-extrabold">
                  <span>Patient pays at collection</span>
                  <span className="text-primary">₹{quote.total}</span>
                </div>
                {quote.labName ? (
                  <p className="text-xs text-muted-foreground">Lab: {quote.labName}</p>
                ) : null}
                {!quote.withinRange ? (
                  <p className="text-xs font-semibold text-warning">
                    This address is outside the normal home-collection range.
                  </p>
                ) : null}
              </>
            )}
          </div>
          {loadReferrers ? <ReferrerPicker load={loadReferrers} value={referrerId} onChange={setReferrerId} className="mt-4" /> : null}
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional), e.g. clinical details"
            rows={2}
            maxLength={300}
            className="mt-4 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none"
          />
          <label className="mt-3 flex items-start gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5"
            />
            {consentLabel}
          </label>
          {createError ? (
            <p className="mt-3 text-xs font-semibold text-destructive">{createError}</p>
          ) : null}
          <button
            type="button"
            disabled={
              !input || !slotId || !quote || !consent || (printed && !printedAgreed) || creating
            }
            onClick={create}
            className="mt-4 w-full rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            {creating ? "Booking…" : input && !slotId ? "Choose a slot" : "Confirm booking"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="mt-2 w-full text-xs font-bold text-muted-foreground hover:underline"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
