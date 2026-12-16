import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  AdminApiError,
  adminCitiesApi,
  adminImageSrc,
  adminPackagesApi,
  adminSeasonalApi,
  type AdminCity,
  type AdminPackage,
  type AdminSeasonalSection,
  type SeasonalSectionInput,
} from "@/lib/admin-api";

const TITLE_MAX = 30;
const CARD_TITLE_MAX = 12;
const MAX_ITEMS = 10;

const day = (iso: string) => iso.slice(0, 10);
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

function todayState(s: AdminSeasonalSection): { label: string; cls: string } {
  if (!s.isActive) return { label: "Hidden", cls: "text-muted-foreground" };
  const t = indiaToday();
  if (t < day(s.startDate)) return { label: "Scheduled", cls: "text-warning" };
  if (t > day(s.endDate)) return { label: "Expired", cls: "text-muted-foreground" };
  return { label: "Live today", cls: "text-success" };
}

const emptyForm = (): SeasonalSectionInput => {
  const t = indiaToday();
  return { title: "", startDate: t, endDate: t, cityIds: [], isActive: true, items: [] };
};

const inputCls = "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary";
const labelCls = "mb-1 block text-xs font-bold text-foreground/80";

/** Admin → Settings → Seasonal Packages: the titled package row at the top of the app's Home ("Winter Health Offers").
 * The first live section (in this list's order) for the user's city is shown. */
export function SeasonalPackagesPanel() {
  const [sections, setSections] = useState<AdminSeasonalSection[]>([]);
  const [cities, setCities] = useState<AdminCity[]>([]);
  const [packages, setPackages] = useState<AdminPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<SeasonalSectionInput>(emptyForm);
  const [pick, setPick] = useState("");

  useEffect(() => {
    Promise.all([adminSeasonalApi.list(), adminCitiesApi.list(), adminPackagesApi.list()])
      .then(([s, c, p]) => {
        setSections(s);
        setCities(c);
        setPackages(p);
      })
      .catch(() => setError("Couldn't load seasonal packages"))
      .finally(() => setLoading(false));
  }, []);

  const pkgById = useMemo(() => new Map(packages.map((p) => [p.id, p])), [packages]);
  const cityName = useMemo(() => new Map(cities.map((c) => [c.id, c.name])), [cities]);
  const current = editing && editing !== "new" ? sections.find((s) => s.id === editing) : undefined;

  function openNew() {
    setEditing("new");
    setForm(emptyForm());
    setPick("");
    setError("");
  }

  function openEdit(s: AdminSeasonalSection) {
    setEditing(s.id);
    setForm({
      title: s.title,
      startDate: day(s.startDate),
      endDate: day(s.endDate),
      cityIds: s.cityIds,
      isActive: s.isActive,
      items: s.items.map((i) => ({ packageId: i.packageId, cardTitle: i.cardTitle, cardSubtitle: i.cardSubtitle })),
    });
    setPick("");
    setError("");
  }

  function addPackage() {
    if (!pick || form.items.some((i) => i.packageId === pick) || form.items.length >= MAX_ITEMS) return;
    setForm({ ...form, items: [...form.items, { packageId: pick, cardTitle: null, cardSubtitle: null }] });
    setPick("");
  }

  function moveItem(index: number, dir: -1 | 1) {
    const items = [...form.items];
    const j = index + dir;
    if (j < 0 || j >= items.length) return;
    [items[index], items[j]] = [items[j]!, items[index]!];
    setForm({ ...form, items });
  }

  async function save() {
    setError("");
    if (!form.title.trim()) return setError("Enter the section title");
    if (form.items.length === 0) return setError("Add at least one package");
    if (form.endDate < form.startDate) return setError("End date cannot be before the start date");
    setBusy(true);
    try {
      const dto = { ...form, items: form.items.map((i) => ({ packageId: i.packageId, cardTitle: i.cardTitle?.trim() || null, cardSubtitle: i.cardSubtitle?.trim() || null })) };
      if (editing === "new") {
        const created = await adminSeasonalApi.create(dto);
        setSections((prev) => [...prev, created]);
        setEditing(created.id); // stay open so card images can be added
      } else if (editing) {
        const updated = await adminSeasonalApi.update(editing, dto);
        setSections((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        setEditing(null);
      }
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Couldn't save the section");
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setSections(await adminSeasonalApi.list());
  }

  async function uploadImage(packageId: string, file: File | null) {
    if (!file || !current) return;
    setBusy(true);
    setError("");
    try {
      await adminSeasonalApi.setImage(current.id, packageId, file);
      await refresh();
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Couldn't upload the image");
    } finally {
      setBusy(false);
    }
  }

  async function clearImage(packageId: string) {
    if (!current) return;
    setBusy(true);
    try {
      await adminSeasonalApi.clearImage(current.id, packageId);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function toggle(s: AdminSeasonalSection) {
    setBusy(true);
    try {
      const updated = await adminSeasonalApi.update(s.id, { isActive: !s.isActive });
      setSections((prev) => prev.map((x) => (x.id === s.id ? updated : x)));
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Couldn't update the section");
    } finally {
      setBusy(false);
    }
  }

  async function remove(s: AdminSeasonalSection) {
    if (!window.confirm(`Delete the section "${s.title}"?`)) return;
    setBusy(true);
    try {
      await adminSeasonalApi.remove(s.id);
      setSections((prev) => prev.filter((x) => x.id !== s.id));
      if (editing === s.id) setEditing(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-extrabold">Seasonal packages (app Home, top section)</h2>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
            A titled row of package cards at the top of the mobile app&apos;s Home — e.g. &quot;Winter Health Offers&quot;. It shows between its
            dates in the chosen cities; if several are live, the first in this list is shown. Add 4–10 packages; a package not on sale in the
            user&apos;s city is skipped there. The discount badge is worked out from each package&apos;s price and MRP.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          disabled={busy}
          className="flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60"
        >
          <Plus className="h-4 w-4" /> Add section
        </button>
      </div>

      {error ? <p className="mt-3 text-xs font-semibold text-destructive">{error}</p> : null}

      {editing ? (
        <div className="mt-5 rounded-xl border border-primary/30 bg-primary-soft/30 p-4">
          <h3 className="text-sm font-extrabold">{editing === "new" ? "New seasonal section" : "Edit seasonal section"}</h3>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="block md:col-span-2">
              <span className={labelCls}>Section name * (max {TITLE_MAX} characters — for admin; the app doesn't show it)</span>
              <input
                className={inputCls}
                value={form.title}
                maxLength={TITLE_MAX}
                placeholder="e.g. Winter Health Offers"
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </label>
            <label className="block">
              <span className={labelCls}>Start date *</span>
              <input type="date" className={inputCls} value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            </label>
            <label className="block">
              <span className={labelCls}>End date *</span>
              <input type="date" className={inputCls} value={form.endDate} min={form.startDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
              <span className="mt-1 block text-[11px] text-muted-foreground">Shows on both the start and end day (India time).</span>
            </label>

            <div className="md:col-span-2">
              <span className={labelCls}>Cities</span>
              <p className="mb-2 text-[11px] text-muted-foreground">Tick none to show it in every city.</p>
              <div className="flex flex-wrap gap-2">
                {cities.map((c) => {
                  const on = form.cityIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold ${on ? "border-primary bg-primary-soft text-primary" : "border-border"}`}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => setForm({ ...form, cityIds: on ? form.cityIds.filter((x) => x !== c.id) : [...form.cityIds, c.id] })}
                      />
                      {c.name}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="md:col-span-2">
              <span className={labelCls}>
                Packages * ({form.items.length}/{MAX_ITEMS}, 4 or more recommended)
              </span>
              <div className="flex flex-wrap gap-2">
                <select className={`${inputCls} max-w-md`} value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Package to add">
                  <option value="">Choose a package to add</option>
                  {packages
                    .filter((p) => !form.items.some((i) => i.packageId === p.id))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.status === "INACTIVE" ? " (inactive)" : ""}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={addPackage}
                  disabled={!pick || form.items.length >= MAX_ITEMS}
                  className="h-10 rounded-lg border border-border px-4 text-xs font-bold hover:border-primary/40 hover:text-primary disabled:opacity-50"
                >
                  Add
                </button>
              </div>

              {form.items.length ? (
                <div className="mt-3 space-y-2">
                  {form.items.map((item, i) => {
                    const p = pkgById.get(item.packageId);
                    const saved = current?.items.find((x) => x.packageId === item.packageId);
                    const image = saved?.imageUrl ?? saved?.package.imageUrl ?? null;
                    return (
                      <div key={item.packageId} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-2">
                        <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted">
                          {image ? <img src={adminImageSrc(image) ?? undefined} alt="" className="h-full w-full object-contain" /> : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold">{p?.name ?? "Unknown package"}</p>
                          <div className="mt-1 flex flex-wrap gap-2">
                            <label className="block">
                              <span className="block text-[10px] font-bold text-foreground/70">Card line 1 (bold)</span>
                              <input
                                className="h-8 w-36 rounded-md border border-border bg-background px-2 text-xs outline-none focus:border-primary"
                                maxLength={CARD_TITLE_MAX}
                                value={item.cardTitle ?? ""}
                                placeholder={`e.g. Heart (max ${CARD_TITLE_MAX})`}
                                onChange={(e) =>
                                  setForm({ ...form, items: form.items.map((x, n) => (n === i ? { ...x, cardTitle: e.target.value } : x)) })
                                }
                              />
                            </label>
                            <label className="block">
                              <span className="block text-[10px] font-bold text-foreground/70">Card line 2 (optional)</span>
                              <input
                                className="h-8 w-36 rounded-md border border-border bg-background px-2 text-xs outline-none focus:border-primary"
                                maxLength={CARD_TITLE_MAX}
                                value={item.cardSubtitle ?? ""}
                                placeholder="e.g. Health — else test count"
                                onChange={(e) =>
                                  setForm({ ...form, items: form.items.map((x, n) => (n === i ? { ...x, cardSubtitle: e.target.value } : x)) })
                                }
                              />
                            </label>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {saved ? (
                            <>
                              <label
                                title="Card image (transparent PNG, ~200×200)"
                                className={`flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border px-2 text-[11px] font-bold hover:border-primary/40 hover:text-primary ${busy ? "pointer-events-none opacity-50" : ""}`}
                              >
                                <ImagePlus className="h-3.5 w-3.5" /> {saved.imageUrl ? "Change image" : "Card image"}
                                <input
                                  type="file"
                                  accept="image/png,image/webp,image/jpeg"
                                  className="sr-only"
                                  onChange={(e) => {
                                    void uploadImage(item.packageId, e.target.files?.[0] ?? null);
                                    e.target.value = "";
                                  }}
                                />
                              </label>
                              {saved.imageUrl ? (
                                <SmallBtn label="Use the package's own image" onClick={() => clearImage(item.packageId)} disabled={busy}>
                                  <X className="h-3.5 w-3.5" />
                                </SmallBtn>
                              ) : null}
                            </>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">Save to add a card image</span>
                          )}
                          <SmallBtn label="Move up" onClick={() => moveItem(i, -1)} disabled={i === 0}>
                            <ArrowUp className="h-3.5 w-3.5" />
                          </SmallBtn>
                          <SmallBtn label="Move down" onClick={() => moveItem(i, 1)} disabled={i === form.items.length - 1}>
                            <ArrowDown className="h-3.5 w-3.5" />
                          </SmallBtn>
                          <SmallBtn label="Remove from section" onClick={() => setForm({ ...form, items: form.items.filter((_, n) => n !== i) })} danger>
                            <Trash2 className="h-3.5 w-3.5" />
                          </SmallBtn>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">No packages added yet.</p>
              )}
              <p className="mt-2 text-[11px] text-muted-foreground">
                Card image: a transparent PNG about 200×200, like the category icons. Without one, the package&apos;s own image is used.
              </p>
            </div>

            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              Visible in the app
            </label>
          </div>

          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={save}
              disabled={busy}
              className="h-10 rounded-lg bg-primary px-5 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60"
            >
              {busy ? "Saving…" : "Save section"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              disabled={busy}
              className="h-10 rounded-lg border border-border px-5 text-xs font-bold hover:bg-muted disabled:opacity-60"
            >
              Close
            </button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <p className="mt-6 text-sm text-muted-foreground">Loading…</p>
      ) : sections.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No seasonal sections yet — add one above.</p>
      ) : (
        <div className="mt-5 space-y-3">
          {sections.map((s) => {
            const st = todayState(s);
            return (
              <div key={s.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-border p-3">
                <div className="min-w-0 flex-1 text-xs">
                  <p className="text-sm font-bold">{s.title}</p>
                  <p className="mt-1 text-muted-foreground">
                    {day(s.startDate)} → {day(s.endDate)} ·{" "}
                    {s.cityIds.length === 0 ? "All cities" : s.cityIds.map((id) => cityName.get(id) ?? "Unknown city").join(", ")} · {s.items.length}{" "}
                    package{s.items.length === 1 ? "" : "s"}
                  </p>
                  <p className="mt-0.5 truncate text-muted-foreground">{s.items.map((i) => [i.cardTitle || i.package.name, i.cardSubtitle].filter(Boolean).join(" ")).join(", ")}</p>
                  <p className={`mt-1 font-bold ${st.cls}`}>{st.label}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => toggle(s)}
                    className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold hover:border-primary/40 hover:text-primary disabled:opacity-60"
                  >
                    {s.isActive ? "Hide" : "Show"}
                  </button>
                  <SmallBtn label="Edit section" onClick={() => openEdit(s)} disabled={busy}>
                    <Pencil className="h-4 w-4" />
                  </SmallBtn>
                  <SmallBtn label="Delete section" onClick={() => remove(s)} disabled={busy} danger>
                    <Trash2 className="h-4 w-4" />
                  </SmallBtn>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SmallBtn({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`grid h-8 w-8 place-items-center rounded-lg border border-border text-foreground/70 disabled:opacity-40 ${danger ? "hover:border-destructive/40 hover:text-destructive" : "hover:border-primary/40 hover:text-primary"}`}
    >
      {children}
    </button>
  );
}
