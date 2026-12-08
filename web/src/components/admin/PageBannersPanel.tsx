import { useEffect, useState } from "react";
import { ExternalLink, RotateCcw, Upload } from "lucide-react";
import { AdminApiError, adminPageBannersApi } from "@/lib/admin-api";
import { apiFileUrl } from "@/lib/api";
import { PAGE_BANNERS, type PageBannerKey } from "@/lib/page-banners";

/** Admin → Settings → Website Banners: the picture at the top of each website page. */
export function PageBannersPanel() {
  const [custom, setCustom] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState<PageBannerKey | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    adminPageBannersApi
      .list()
      .then(setCustom)
      .catch(() => setMessage({ ok: false, text: "Couldn't load banners" }));
  }, []);

  async function run(key: PageBannerKey, label: string, action: () => Promise<Record<string, string>>, done: string) {
    setBusy(key);
    setMessage(null);
    try {
      setCustom(await action());
      setMessage({ ok: true, text: `${label}: ${done}` });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof AdminApiError ? err.message : "Something went wrong" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card p-5 shadow-sm">
      <p className="text-sm font-extrabold">Website banners</p>
      <p className="mt-1 text-xs text-muted-foreground">
        The picture at the top of each page. Best size 2048 × 768 (JPG, under 1 MB), with the person or subject on the right — the left side sits
        under the heading. Changes show on the website straight away.
      </p>
      {message ? <p className={`mt-3 text-xs font-semibold ${message.ok ? "text-success" : "text-destructive"}`}>{message.text}</p> : null}
      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {PAGE_BANNERS.map((b) => {
          const url = custom?.[b.key];
          return (
            <div key={b.key} className="overflow-hidden rounded-xl border border-border">
              <div className="relative aspect-[8/3] bg-muted">
                <img src={url ? apiFileUrl(url) : b.image} alt={b.label} className="h-full w-full object-cover" />
                <span className="absolute top-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-bold text-white">{url ? "Custom" : "Default"}</span>
              </div>
              <div className="flex items-center justify-between gap-2 p-3">
                <a href={b.path} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm font-bold hover:text-primary">
                  {b.label} <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <div className="flex items-center gap-2">
                  {url ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => run(b.key, b.label, () => adminPageBannersApi.reset(b.key), "back to the default picture")}
                      className="flex items-center gap-1 text-xs font-bold text-muted-foreground hover:text-foreground disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Default
                    </button>
                  ) : null}
                  <label className={`flex cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-bold text-primary-foreground ${busy ? "pointer-events-none opacity-60" : ""}`}>
                    <Upload className="h-3.5 w-3.5" /> {busy === b.key ? "Uploading…" : "Change"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) run(b.key, b.label, () => adminPageBannersApi.set(b.key, file), "banner changed");
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
