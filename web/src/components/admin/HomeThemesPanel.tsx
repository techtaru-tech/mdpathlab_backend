import { useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  AdminApiError,
  adminCitiesApi,
  adminHomeThemesApi,
  adminImageSrc,
  type AdminCity,
  type AdminHomeTheme,
  type HomeThemeInput,
} from "@/lib/admin-api";

const day = (iso: string) => iso.slice(0, 10);
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const HEX = /^#[0-9a-fA-F]{6}$/;
const APP_TEAL = ["#E8F4F6", "#B8DCE4", "#6FA8B8"];

function todayState(t: AdminHomeTheme): { label: string; cls: string } {
  if (!t.isActive) return { label: "Hidden", cls: "text-muted-foreground" };
  const d = indiaToday();
  if (d < day(t.startDate)) return { label: "Scheduled", cls: "text-warning" };
  if (d > day(t.endDate)) return { label: "Expired", cls: "text-muted-foreground" };
  return { label: "Live today", cls: "text-success" };
}

const emptyForm = (): HomeThemeInput => {
  const t = indiaToday();
  return { name: "", gradient: ["", "", ""], textColor: "", startDate: t, endDate: t, cityIds: [], isActive: true };
};

const inputCls = "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary";
const labelCls = "mb-1 block text-xs font-bold text-foreground/80";

/** Admin → Settings → App Home Header: the background behind the app Home's top area, per season and city. */
export function HomeThemesPanel() {
  const [themes, setThemes] = useState<AdminHomeTheme[]>([]);
  const [cities, setCities] = useState<AdminCity[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<HomeThemeInput>(emptyForm);
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([adminHomeThemesApi.list(), adminCitiesApi.list()])
      .then(([t, c]) => {
        setThemes(t);
        setCities(c);
      })
      .catch(() => setError("Couldn't load the home header themes"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!image) return;
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const cityName = useMemo(() => new Map(cities.map((c) => [c.id, c.name])), [cities]);

  function openNew() {
    setEditing("new");
    setForm(emptyForm());
    setImage(null);
    setPreview(null);
    setError("");
  }

  function openEdit(t: AdminHomeTheme) {
    setEditing(t.id);
    setForm({
      name: t.name,
      gradient: [0, 1, 2].map((i) => t.gradient[i] ?? ""),
      textColor: t.textColor ?? "",
      startDate: day(t.startDate),
      endDate: day(t.endDate),
      cityIds: t.cityIds,
      isActive: t.isActive,
    });
    setImage(null);
    setPreview(adminImageSrc(t.backgroundImageUrl));
    setError("");
  }

  async function save() {
    setError("");
    const gradient = form.gradient.map((c) => c.trim()).filter(Boolean);
    if (!form.name.trim()) return setError("Enter a name");
    if (gradient.some((c) => !HEX.test(c))) return setError("Gradient colours must look like #RRGGBB");
    if (form.textColor.trim() && !HEX.test(form.textColor.trim())) return setError("Text colour must look like #RRGGBB");
    if (form.endDate < form.startDate) return setError("End date cannot be before the start date");
    setBusy(true);
    try {
      const dto = { ...form, gradient, textColor: form.textColor.trim() };
      if (editing === "new") {
        const created = await adminHomeThemesApi.create(dto, image);
        setThemes((prev) => [...prev, created]);
      } else if (editing) {
        const updated = await adminHomeThemesApi.update(editing, dto, image);
        setThemes((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      }
      setEditing(null);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }

  async function removeImage() {
    if (!editing || editing === "new") {
      setImage(null);
      setPreview(null);
      return;
    }
    setBusy(true);
    try {
      const updated = await adminHomeThemesApi.update(editing, { removeImage: true });
      setThemes((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setImage(null);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(t: AdminHomeTheme) {
    setBusy(true);
    try {
      const updated = await adminHomeThemesApi.update(t.id, { isActive: !t.isActive });
      setThemes((prev) => prev.map((x) => (x.id === t.id ? updated : x)));
    } finally {
      setBusy(false);
    }
  }

  async function remove(t: AdminHomeTheme) {
    if (!window.confirm(`Delete "${t.name}"?`)) return;
    setBusy(true);
    try {
      await adminHomeThemesApi.remove(t.id);
      setThemes((prev) => prev.filter((x) => x.id !== t.id));
      if (editing === t.id) setEditing(null);
    } finally {
      setBusy(false);
    }
  }

  const previewGradient = form.gradient.map((c) => c.trim()).filter((c) => HEX.test(c));
  const bg = previewGradient.length ? previewGradient : APP_TEAL;
  const text = HEX.test(form.textColor.trim()) ? form.textColor.trim() : "#265464";

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-extrabold">App Home header background</h2>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
            The picture behind the top of the mobile app&apos;s Home (greeting, city, search and the seasonal cards) — change it with the season.
            Use about 1080×900 px; it is cropped to fill the phone from the top, and the search bar and cards sit on top, so keep important
            things out of the middle. The colours show while the image loads (or with no image). Nothing live = the app&apos;s own teal.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          disabled={busy}
          className="flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60"
        >
          <Plus className="h-4 w-4" /> Add header
        </button>
      </div>

      {error ? <p className="mt-3 text-xs font-semibold text-destructive">{error}</p> : null}

      {editing ? (
        <div className="mt-5 rounded-xl border border-primary/30 bg-primary-soft/30 p-4">
          <h3 className="text-sm font-extrabold">{editing === "new" ? "New header" : "Edit header"}</h3>
          <div className="mt-4 grid gap-4 md:grid-cols-[1fr_220px]">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block md:col-span-2">
                <span className={labelCls}>Name * (for admin)</span>
                <input className={inputCls} value={form.name} maxLength={60} placeholder="e.g. Winter 2026" onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <div className="md:col-span-2">
                <span className={labelCls}>Background image (about 1080×900, JPEG / PNG / WebP, max 5 MB)</span>
                <div className="flex flex-wrap items-center gap-3">
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="text-xs" onChange={(e) => setImage(e.target.files?.[0] ?? null)} />
                  {preview ? (
                    <button type="button" onClick={removeImage} disabled={busy} className="text-xs font-bold text-destructive hover:underline disabled:opacity-50">
                      Remove image
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="md:col-span-2">
                <span className={labelCls}>Gradient colours (top → bottom, optional)</span>
                <div className="flex flex-wrap gap-2">
                  {[0, 1, 2].map((i) => (
                    <label key={i} className="flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label={`Colour ${i + 1} picker`}
                        value={HEX.test(form.gradient[i] ?? "") ? form.gradient[i] : APP_TEAL[i]}
                        onChange={(e) => setForm({ ...form, gradient: form.gradient.map((c, n) => (n === i ? e.target.value.toUpperCase() : c)) })}
                        className="h-9 w-9 cursor-pointer rounded border border-border"
                      />
                      <input
                        aria-label={`Colour ${i + 1}`}
                        className="h-9 w-24 rounded-md border border-border bg-background px-2 text-xs outline-none focus:border-primary"
                        placeholder={APP_TEAL[i]}
                        value={form.gradient[i] ?? ""}
                        onChange={(e) => setForm({ ...form, gradient: form.gradient.map((c, n) => (n === i ? e.target.value : c)) })}
                      />
                    </label>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className={labelCls}>Text &amp; icon colour (optional)</span>
                <input
                  className={inputCls}
                  placeholder="#265464 — use #FFFFFF on a dark image"
                  value={form.textColor}
                  onChange={(e) => setForm({ ...form, textColor: e.target.value })}
                />
              </label>
              <div />
              <label className="block">
                <span className={labelCls}>Start date *</span>
                <input type="date" className={inputCls} value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
              </label>
              <label className="block">
                <span className={labelCls}>End date *</span>
                <input type="date" className={inputCls} value={form.endDate} min={form.startDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
              </label>
              <div className="md:col-span-2">
                <span className={labelCls}>Cities</span>
                <p className="mb-2 text-[11px] text-muted-foreground">Tick none to use it in every city.</p>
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
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                Use in the app
              </label>
            </div>

            <div>
              <span className={labelCls}>Rough preview</span>
              <div
                className="relative aspect-[1080/900] w-full overflow-hidden rounded-xl border border-border"
                style={{ background: `linear-gradient(to bottom, ${bg.join(", ")})` }}
              >
                {preview ? <img src={preview} alt="" className="absolute inset-0 h-full w-full object-cover object-top" /> : null}
                <div className="relative p-3 text-xs font-bold" style={{ color: text }}>
                  Hi, Yash
                  <div className="text-[10px] font-semibold opacity-80">Jaipur</div>
                </div>
                <div className="relative mx-3 h-7 rounded-full bg-white/90" />
              </div>
            </div>
          </div>

          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={save}
              disabled={busy}
              className="h-10 rounded-lg bg-primary px-5 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60"
            >
              {busy ? "Saving…" : "Save header"}
            </button>
            <button type="button" onClick={() => setEditing(null)} disabled={busy} className="h-10 rounded-lg border border-border px-5 text-xs font-bold hover:bg-muted disabled:opacity-60">
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <p className="mt-6 text-sm text-muted-foreground">Loading…</p>
      ) : themes.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No header set — the app uses its own teal background.</p>
      ) : (
        <div className="mt-5 space-y-3">
          {themes.map((t) => {
            const st = todayState(t);
            const g = t.gradient.length ? t.gradient : APP_TEAL;
            return (
              <div key={t.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-border p-3">
                <div className="relative h-20 w-24 overflow-hidden rounded-lg border border-border" style={{ background: `linear-gradient(to bottom, ${g.join(", ")})` }}>
                  {t.backgroundImageUrl ? <img src={adminImageSrc(t.backgroundImageUrl) ?? undefined} alt="" className="absolute inset-0 h-full w-full object-cover object-top" /> : null}
                </div>
                <div className="min-w-0 flex-1 text-xs">
                  <p className="text-sm font-bold">{t.name}</p>
                  <p className="mt-1 text-muted-foreground">
                    {day(t.startDate)} → {day(t.endDate)} · {t.cityIds.length === 0 ? "All cities" : t.cityIds.map((id) => cityName.get(id) ?? "Unknown city").join(", ")}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    {t.backgroundImageUrl ? "Image" : "No image"} · colours {t.gradient.length ? t.gradient.join(" → ") : "app default"} · text {t.textColor ?? "app default"}
                  </p>
                  <p className={`mt-1 font-bold ${st.cls}`}>{st.label}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => toggle(t)}
                    className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold hover:border-primary/40 hover:text-primary disabled:opacity-60"
                  >
                    {t.isActive ? "Hide" : "Show"}
                  </button>
                  <button
                    type="button"
                    aria-label="Edit header"
                    title="Edit header"
                    disabled={busy}
                    onClick={() => openEdit(t)}
                    className="grid h-8 w-8 place-items-center rounded-lg border border-border text-foreground/70 hover:border-primary/40 hover:text-primary disabled:opacity-40"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete header"
                    title="Delete header"
                    disabled={busy}
                    onClick={() => remove(t)}
                    className="grid h-8 w-8 place-items-center rounded-lg border border-border text-foreground/70 hover:border-destructive/40 hover:text-destructive disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
