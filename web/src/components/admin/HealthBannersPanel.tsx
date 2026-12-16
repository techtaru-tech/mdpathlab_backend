import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import {
  AdminApiError,
  adminCategoriesApi,
  adminCitiesApi,
  adminHealthBannersApi,
  adminPackagesApi,
  type AdminCategory,
  type AdminCity,
  type AdminHealthBanner,
  type AdminPackage,
  type HealthBannerInput,
  type HealthBannerLinkType,
} from "@/lib/admin-api";
import { apiFileUrl } from "@/lib/api";

const LINK_TYPES: { value: HealthBannerLinkType; label: string }[] = [
  { value: "PACKAGE", label: "A package" },
  { value: "TEST", label: "A test (by slug)" },
  { value: "CATEGORY", label: "A category" },
  { value: "PACKAGES", label: "All packages list" },
  { value: "URL", label: "A web link (https)" },
  { value: "NONE", label: "Nothing (not tappable)" },
];

const day = (iso: string) => iso.slice(0, 10);
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

function todayState(b: AdminHealthBanner): { label: string; cls: string } {
  if (!b.isActive) return { label: "Hidden", cls: "text-muted-foreground" };
  const t = indiaToday();
  if (t < day(b.startDate)) return { label: "Scheduled", cls: "text-warning" };
  if (t > day(b.endDate)) return { label: "Expired", cls: "text-muted-foreground" };
  return { label: "Live today", cls: "text-success" };
}

const emptyForm = (): HealthBannerInput => {
  const t = indiaToday();
  return { title: "", linkType: "PACKAGES", linkValue: "", startDate: t, endDate: t, cityIds: [], isActive: true };
};

const inputCls = "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary";
const labelCls = "mb-1 block text-xs font-bold text-foreground/80";

/** Admin → Settings → Health Banners: the seasonal slider on the customer app's Home screen (above the quick-action
 * cards). Each banner shows only between its season dates, in the chosen cities, and opens what its link says. */
export function HealthBannersPanel() {
  const [banners, setBanners] = useState<AdminHealthBanner[]>([]);
  const [cities, setCities] = useState<AdminCity[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [packages, setPackages] = useState<AdminPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // null = form closed; "new" = adding; otherwise the id being edited.
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<HealthBannerInput>(emptyForm);
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([adminHealthBannersApi.list(), adminCitiesApi.list(), adminCategoriesApi.list(), adminPackagesApi.list()])
      .then(([b, c, cat, p]) => {
        setBanners(b);
        setCities(c);
        setCategories(cat);
        setPackages(p);
      })
      .catch(() => setError("Couldn't load health banners"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!image) return;
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const cityName = useMemo(() => new Map(cities.map((c) => [c.id, c.name])), [cities]);
  const categoryName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  function openNew() {
    setEditing("new");
    setForm(emptyForm());
    setImage(null);
    setPreview(null);
    setError("");
  }

  function openEdit(b: AdminHealthBanner) {
    setEditing(b.id);
    setForm({
      title: b.title,
      linkType: b.linkType,
      linkValue: b.linkValue ?? "",
      startDate: day(b.startDate),
      endDate: day(b.endDate),
      cityIds: b.cityIds,
      isActive: b.isActive,
    });
    setImage(null);
    setPreview(apiFileUrl(b.imageUrl));
    setError("");
  }

  async function save() {
    setError("");
    if (editing === "new" && !image) return setError("Choose a banner image");
    if (!form.title.trim()) return setError("Enter a title");
    if (form.endDate < form.startDate) return setError("End date cannot be before the start date");
    setBusy(true);
    try {
      const dto = { ...form, linkValue: form.linkType === "PACKAGES" || form.linkType === "NONE" ? "" : form.linkValue };
      if (editing === "new") {
        const created = await adminHealthBannersApi.create(dto, image as File);
        setBanners((prev) => [...prev, created]);
      } else if (editing) {
        const updated = await adminHealthBannersApi.update(editing, dto, image);
        setBanners((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      }
      setEditing(null);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Couldn't save the banner");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(b: AdminHealthBanner) {
    setBusy(true);
    try {
      const updated = await adminHealthBannersApi.update(b.id, { isActive: !b.isActive });
      setBanners((prev) => prev.map((x) => (x.id === b.id ? updated : x)));
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Couldn't update the banner");
    } finally {
      setBusy(false);
    }
  }

  async function move(index: number, dir: -1 | 1) {
    const next = [...banners];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j]!, next[index]!];
    setBanners(next);
    setBusy(true);
    try {
      setBanners(await adminHealthBannersApi.reorder(next.map((b) => b.id)));
    } catch {
      setError("Couldn't save the order");
    } finally {
      setBusy(false);
    }
  }

  async function remove(b: AdminHealthBanner) {
    if (!window.confirm(`Delete the banner "${b.title}"?`)) return;
    setBusy(true);
    try {
      await adminHealthBannersApi.remove(b.id);
      setBanners((prev) => prev.filter((x) => x.id !== b.id));
      if (editing === b.id) setEditing(null);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Couldn't delete the banner");
    } finally {
      setBusy(false);
    }
  }

  function linkText(b: AdminHealthBanner) {
    switch (b.linkType) {
      case "PACKAGE":
        return `Package: ${packages.find((p) => p.slug === b.linkValue)?.name ?? b.linkValue}`;
      case "TEST":
        return `Test: ${b.linkValue}`;
      case "CATEGORY":
        return `Category: ${categoryName.get(b.linkValue ?? "") ?? b.linkValue}`;
      case "PACKAGES":
        return "All packages";
      case "URL":
        return `Link: ${b.linkValue}`;
      default:
        return "Not tappable";
    }
  }

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-extrabold">Health banners (app Home slider)</h2>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
            Seasonal banners on the mobile app&apos;s Home screen, above the Tests / Packages cards — e.g. a fever panel in
            monsoon, Vitamin D in winter. Each shows only between its season dates and in the chosen cities, in this order.
            Upload a finished 2:1 image (1200×600 recommended; JPEG, PNG or WebP, max 5 MB) with the text inside it.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          disabled={busy}
          className="flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60"
        >
          <Plus className="h-4 w-4" /> Add health banner
        </button>
      </div>

      {error ? <p className="mt-3 text-xs font-semibold text-destructive">{error}</p> : null}

      {editing ? (
        <div className="mt-5 rounded-xl border border-primary/30 bg-primary-soft/30 p-4">
          <h3 className="text-sm font-extrabold">{editing === "new" ? "New health banner" : "Edit health banner"}</h3>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <span className={labelCls}>Banner image (2:1, e.g. 1200×600){editing === "new" ? " *" : ""}</span>
              <div className="flex flex-wrap items-center gap-4">
                {preview ? <img src={preview} alt="Banner preview" className="aspect-[2/1] w-64 rounded-lg border border-border object-cover" /> : null}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setImage(e.target.files?.[0] ?? null)}
                  className="text-xs"
                />
              </div>
            </div>

            <label className="block">
              <span className={labelCls}>Title *</span>
              <input
                className={inputCls}
                value={form.title}
                maxLength={120}
                placeholder="e.g. Monsoon Fever Panel"
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
              <span className="mt-1 block text-[11px] text-muted-foreground">Not shown on the image — read out by screen readers.</span>
            </label>

            <label className="block">
              <span className={labelCls}>On tap, open</span>
              <select
                className={inputCls}
                value={form.linkType}
                onChange={(e) => setForm({ ...form, linkType: e.target.value as HealthBannerLinkType, linkValue: "" })}
              >
                {LINK_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            {form.linkType === "PACKAGE" ? (
              <label className="block">
                <span className={labelCls}>Package *</span>
                <select className={inputCls} value={form.linkValue} onChange={(e) => setForm({ ...form, linkValue: e.target.value })}>
                  <option value="">Choose a package</option>
                  {packages.map((p) => (
                    <option key={p.id} value={p.slug}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : form.linkType === "CATEGORY" ? (
              <label className="block">
                <span className={labelCls}>Category *</span>
                <select className={inputCls} value={form.linkValue} onChange={(e) => setForm({ ...form, linkValue: e.target.value })}>
                  <option value="">Choose a category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : form.linkType === "TEST" ? (
              <label className="block">
                <span className={labelCls}>Test slug *</span>
                <input
                  className={inputCls}
                  value={form.linkValue}
                  placeholder="e.g. complete-blood-count-cbc"
                  onChange={(e) => setForm({ ...form, linkValue: e.target.value })}
                />
                <span className="mt-1 block text-[11px] text-muted-foreground">The last part of the test&apos;s page URL on the website.</span>
              </label>
            ) : form.linkType === "URL" ? (
              <label className="block">
                <span className={labelCls}>Web link *</span>
                <input
                  className={inputCls}
                  value={form.linkValue}
                  placeholder="https://…"
                  onChange={(e) => setForm({ ...form, linkValue: e.target.value })}
                />
              </label>
            ) : (
              <div />
            )}

            <label className="block">
              <span className={labelCls}>Season start date *</span>
              <input type="date" className={inputCls} value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            </label>
            <label className="block">
              <span className={labelCls}>Season end date *</span>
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
                        onChange={() =>
                          setForm({ ...form, cityIds: on ? form.cityIds.filter((x) => x !== c.id) : [...form.cityIds, c.id] })
                        }
                      />
                      {c.name}
                    </label>
                  );
                })}
              </div>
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
              {busy ? "Saving…" : "Save banner"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              disabled={busy}
              className="h-10 rounded-lg border border-border px-5 text-xs font-bold hover:bg-muted disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <p className="mt-6 text-sm text-muted-foreground">Loading…</p>
      ) : banners.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No health banners yet — add one above.</p>
      ) : (
        <div className="mt-5 space-y-3">
          {banners.map((b, i) => {
            const st = todayState(b);
            return (
              <div key={b.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-border p-3">
                <img
                  src={apiFileUrl(b.imageUrl)}
                  alt={b.title}
                  className={`aspect-[2/1] w-40 rounded-lg bg-muted object-cover ${b.isActive ? "" : "opacity-40"}`}
                />
                <div className="min-w-0 flex-1 text-xs">
                  <p className="text-sm font-bold">{b.title}</p>
                  <p className="mt-1 text-muted-foreground">
                    {day(b.startDate)} → {day(b.endDate)} ·{" "}
                    {b.cityIds.length === 0 ? "All cities" : b.cityIds.map((id) => cityName.get(id) ?? "Unknown city").join(", ")}
                  </p>
                  <p className="mt-0.5 truncate text-muted-foreground">{linkText(b)}</p>
                  <p className={`mt-1 font-bold ${st.cls}`}>{st.label}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <IconBtn label="Move up" disabled={busy || i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp className="h-4 w-4" />
                  </IconBtn>
                  <IconBtn label="Move down" disabled={busy || i === banners.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown className="h-4 w-4" />
                  </IconBtn>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => toggle(b)}
                    className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold hover:border-primary/40 hover:text-primary disabled:opacity-60"
                  >
                    {b.isActive ? "Hide" : "Show"}
                  </button>
                  <IconBtn label="Edit banner" disabled={busy} onClick={() => openEdit(b)}>
                    <Pencil className="h-4 w-4" />
                  </IconBtn>
                  <IconBtn label="Delete banner" disabled={busy} onClick={() => remove(b)} danger>
                    <Trash2 className="h-4 w-4" />
                  </IconBtn>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function IconBtn({
  label,
  disabled,
  onClick,
  danger,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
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
