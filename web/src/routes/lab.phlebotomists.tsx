import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { FileSpreadsheet, Pencil, Plus, Trash2, Truck } from "lucide-react";
import { LabLayout } from "@/components/lab/LabLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { TableEmptyState, TableLoadingState, TableShell, Td, Th } from "@/components/admin/AdminTable";
import { PhlebotomistRatingsDialog, RatingCell } from "@/components/admin/PhlebotomistRatings";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import { LabApiError, labPhlebotomistsApi, type LabPhlebotomist } from "@/lib/lab-api";

/** Same three states admin uses: On leave = not given new bookings for now; Inactive = also logged out of the app. */
const STATUS_STYLE: Record<"ACTIVE" | "ON_LEAVE" | "INACTIVE", string> = {
  ACTIVE: "border-success/40 bg-success/10 text-success",
  ON_LEAVE: "border-warning/40 bg-warning/10 text-warning",
  INACTIVE: "border-destructive/40 bg-destructive/10 text-destructive",
};

export const Route = createFileRoute("/lab/phlebotomists")({
  head: () => ({ meta: [{ title: "Phlebotomists — Lab Dashboard" }, { name: "robots", content: "noindex" }] }),
  component: LabPhlebotomistsPage,
});

const emptyForm = { phone: "", name: "", vehicleType: "", vehicleNumber: "" };

function LabPhlebotomistsPage() {
  const [list, setList] = useState<LabPhlebotomist[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [ratingsFor, setRatingsFor] = useState<LabPhlebotomist | null>(null);

  function load() {
    setLoading(true);
    labPhlebotomistsApi.list().then(setList).finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  function startEdit(p: LabPhlebotomist) {
    setEditingId(p.id);
    setForm({ phone: p.user.phone, name: p.user.name ?? "", vehicleType: p.vehicleType ?? "", vehicleNumber: p.vehicleNumber ?? "" });
    setError("");
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditingId(null);
    setForm(emptyForm);
    setError("");
  }

  async function handleSave() {
    setError("");
    if (!editingId) return handleCreate();
    try {
      const updated = await labPhlebotomistsApi.update(editingId, {
        name: form.name.trim(),
        phone: form.phone,
        vehicleType: form.vehicleType,
        vehicleNumber: form.vehicleNumber,
      });
      setList((prev) => prev.map((x) => (x.id === editingId ? { ...x, ...updated, rating: x.rating ?? null, ratingCount: x.ratingCount ?? 0 } : x)));
      closeForm();
    } catch (err) {
      setError(err instanceof LabApiError ? err.message : "Couldn't update this phlebotomist");
    }
  }

  async function handleCreate() {
    setError("");
    try {
      const created = await labPhlebotomistsApi.create({
        phone: form.phone,
        name: form.name,
        ...(form.vehicleType ? { vehicleType: form.vehicleType } : {}),
        ...(form.vehicleNumber ? { vehicleNumber: form.vehicleNumber } : {}),
      });
      setList((prev) => [created, ...prev]);
      setForm(emptyForm);
      setShowForm(false);
    } catch (err) {
      setError(err instanceof LabApiError ? err.message : "Couldn't add this phlebotomist");
    }
  }

  async function handleDelete(p: LabPhlebotomist) {
    const who = p.user.name ?? p.user.phone;
    if (!window.confirm(`Delete phlebotomist ${who}?\n\nThey will be logged out of the phlebotomist app and removed from this list. Their past bookings stay as they are. Adding the same number again brings the profile back.`)) return;
    setSavingId(p.id);
    try {
      await labPhlebotomistsApi.remove(p.id);
      setList((prev) => prev.filter((x) => x.id !== p.id));
    } catch (err) {
      window.alert(err instanceof LabApiError ? err.message : "Couldn't delete this phlebotomist — please try again");
    } finally {
      setSavingId(null);
    }
  }

  async function changeStatus(p: LabPhlebotomist, status: LabPhlebotomist["status"]) {
    setSavingId(p.id);
    try {
      const updated = await labPhlebotomistsApi.update(p.id, { status });
      setList((prev) => prev.map((x) => (x.id === p.id ? { ...x, status: updated.status } : x)));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Couldn't change the status — please try again");
    } finally {
      setSavingId(null);
    }
  }

  async function handleExport() {
    setExporting(true);
    setExportError("");
    try {
      await labPhlebotomistsApi.exportExcel();
    } catch (err) {
      setExportError(err instanceof LabApiError ? err.message : "Couldn't download the Excel file — please try again");
    } finally {
      setExporting(false);
    }
  }

  return (
    <LabLayout activePath="/lab/phlebotomists">
      <AdminPageHeader
        title="Phlebotomists"
        description={`${list.length} phlebotomist${list.length === 1 ? "" : "s"} on your team`}
        actions={
          <>
            <ActionButton type="button" onClick={handleExport} variant="outline" size="sm" disabled={exporting || list.length === 0}>
              <FileSpreadsheet className="h-4 w-4" /> {exporting ? "Preparing…" : "Export to Excel"}
            </ActionButton>
            <ActionButton type="button" onClick={() => (showForm ? closeForm() : setShowForm(true))} variant={showForm ? "outline" : "primary"} size="sm">
              <Plus className="h-4 w-4" /> Add phlebotomist
            </ActionButton>
          </>
        }
      />
      {exportError ? <p className="mt-3 text-sm font-semibold text-destructive">{exportError}</p> : null}

      {showForm ? (
        <div className="mt-4 grid gap-3 rounded-2xl border border-border bg-card p-5 shadow-sm sm:grid-cols-2">
          <p className="text-sm font-bold sm:col-span-2">{editingId ? "Edit phlebotomist" : "Add phlebotomist"}</p>
          <input
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Full name"
            className="h-11 rounded-lg border border-border bg-muted px-3 text-sm focus:outline-none"
          />
          <input
            value={form.phone}
            onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, "").slice(0, 10) }))}
            inputMode="numeric"
            maxLength={10}
            placeholder="Phone (10-digit mobile)"
            className="h-11 rounded-lg border border-border bg-muted px-3 text-sm focus:outline-none"
          />
          <input
            value={form.vehicleType}
            onChange={(e) => setForm((f) => ({ ...f, vehicleType: e.target.value }))}
            placeholder="Vehicle type (optional)"
            className="h-11 rounded-lg border border-border bg-muted px-3 text-sm focus:outline-none"
          />
          <input
            value={form.vehicleNumber}
            onChange={(e) => setForm((f) => ({ ...f, vehicleNumber: e.target.value }))}
            placeholder="Vehicle number (optional)"
            className="h-11 rounded-lg border border-border bg-muted px-3 text-sm focus:outline-none"
          />
          {error ? <p className="text-xs font-semibold text-destructive sm:col-span-2">{error}</p> : null}
          <div className="flex gap-2 sm:col-span-2">
            <ActionButton type="button" onClick={handleSave} variant="primary" size="sm">
              Save
            </ActionButton>
            <ActionButton type="button" onClick={closeForm} variant="outline" size="sm">
              Cancel
            </ActionButton>
          </div>
        </div>
      ) : null}

      <div className="mt-6">
        <TableShell>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Phone</Th>
              <Th>Employee code</Th>
              <Th>Vehicle</Th>
              <Th>Rating</Th>
              <Th>Status</Th>
              <Th>Action</Th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableLoadingState colSpan={7} />
            ) : list.length === 0 ? (
              <TableEmptyState icon={Truck} message="No phlebotomists yet." colSpan={7} />
            ) : (
              list.map((p) => (
                <tr key={p.id} className="transition-colors hover:bg-muted/40">
                  <Td className="font-semibold">{p.user.name ?? "—"}</Td>
                  <Td className="whitespace-nowrap text-muted-foreground">{p.user.phone}</Td>
                  <Td className="whitespace-nowrap">{p.employeeCode}</Td>
                  <Td className="whitespace-nowrap text-muted-foreground">{[p.vehicleType, p.vehicleNumber].filter(Boolean).join(" · ") || "—"}</Td>
                  <Td>
                    <RatingCell rating={p.rating} ratingCount={p.ratingCount} onOpen={() => setRatingsFor(p)} />
                  </Td>
                  <Td>
                    <select
                      value={p.status}
                      disabled={savingId === p.id}
                      onChange={(e) => changeStatus(p, e.target.value as LabPhlebotomist["status"])}
                      className={`h-9 rounded-lg border px-2.5 text-xs font-semibold focus:outline-none disabled:opacity-60 ${STATUS_STYLE[p.status]}`}
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="ON_LEAVE">On leave</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>
                  </Td>
                  <Td>
                    <button onClick={() => startEdit(p)} className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      onClick={() => handleDelete(p)}
                      disabled={savingId === p.id}
                      className="ml-3 inline-flex items-center gap-1 text-xs font-bold text-destructive hover:underline disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </TableShell>
      </div>
      {ratingsFor ? (
        <PhlebotomistRatingsDialog
          name={ratingsFor.user.name ?? ratingsFor.user.phone}
          load={() => labPhlebotomistsApi.ratings(ratingsFor.id)}
          onClose={() => setRatingsFor(null)}
        />
      ) : null}
    </LabLayout>
  );
}
