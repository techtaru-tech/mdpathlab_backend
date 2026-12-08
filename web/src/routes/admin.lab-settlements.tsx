import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Building2 } from "lucide-react";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { TableEmptyState, TableLoadingState, TableShell, Td, Th } from "@/components/admin/AdminTable";
import { LabSettlementPanel } from "@/components/admin/LabSettlementPanel";
import { formatPaise } from "@/lib/partner-api";
import { adminLabSettlementsApi, feeLabel, type LabSettlementDetail, type LabSettlementOverview } from "@/lib/lab-settlements-api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/lab-settlements")({
  head: () => ({ meta: [{ title: "Lab Settlements — MD Path Lab Admin" }, { name: "robots", content: "noindex" }] }),
  component: AdminLabSettlementsPage,
});

function AdminLabSettlementsPage() {
  const [data, setData] = useState<LabSettlementOverview | null>(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<LabSettlementDetail | null>(null);

  const load = () =>
    adminLabSettlementsApi
      .overview()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load labs"));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    setDetail(null);
    if (!openId) return;
    adminLabSettlementsApi
      .lab(openId)
      .then(setDetail)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load the lab"));
  }, [openId]);

  return (
    <AdminLayout activePath="/admin/lab-settlements">
      <AdminPageHeader
        title="Lab Settlements"
        description="MD Path Lab's fee on each test a partner lab does (a % or a flat ₹, per lab and per test), and what each side owes once reports are ready."
      />
      {error ? <p className="mt-4 text-sm font-semibold text-destructive">{error}</p> : null}
      <div className="mt-6">
        <TableShell>
          <thead>
            <tr>
              <Th>Lab</Th>
              <Th>MD Path Lab fee</Th>
              <Th>Bookings</Th>
              <Th>Fee earned</Th>
              <Th>Balance</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <TableLoadingState colSpan={6} />
            ) : data.labs.length === 0 ? (
              <TableEmptyState icon={Building2} message="No labs yet." colSpan={6} />
            ) : (
              data.labs.map((l) => (
                <tr key={l.id} className={cn("transition-colors hover:bg-muted/40", openId === l.id && "bg-primary-soft/40")}>
                  <Td className="font-semibold whitespace-nowrap">
                    {l.name}
                    {l.status !== "ACTIVE" ? <span className="ml-1 text-xs font-normal text-muted-foreground">({l.status.toLowerCase()})</span> : null}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {feeLabel(l.fee)}
                    {l.itemFeeCount ? <span className="text-xs text-muted-foreground"> · {l.itemFeeCount} test-wise</span> : null}
                  </Td>
                  <Td>{l.totals.bookings}</Td>
                  <Td className="whitespace-nowrap">{formatPaise(l.totals.feePaise)}</Td>
                  <Td className={cn("font-bold whitespace-nowrap", l.totals.balancePaise > 0 ? "text-success" : l.totals.balancePaise < 0 ? "text-warning" : "text-muted-foreground")}>
                    {l.totals.balancePaise === 0 ? "Settled" : l.totals.balancePaise > 0 ? `We owe ${formatPaise(l.totals.balancePaise)}` : `Lab owes ${formatPaise(-l.totals.balancePaise)}`}
                  </Td>
                  <Td>
                    <button type="button" onClick={() => setOpenId(openId === l.id ? null : l.id)} className="text-xs font-bold text-primary hover:underline">
                      {openId === l.id ? "Close" : "Open"}
                    </button>
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </TableShell>
      </div>
      {openId ? (
        <div className="mt-6">
          {detail ? (
            <>
              <h2 className="mb-3 text-lg font-extrabold">{detail.lab.name}</h2>
              <LabSettlementPanel
                detail={detail}
                viewer="admin"
                onChange={(d) => {
                  setDetail(d);
                  load();
                }}
              />
            </>
          ) : (
            <div className="h-48 animate-pulse rounded-2xl bg-muted" />
          )}
        </div>
      ) : null}
    </AdminLayout>
  );
}
