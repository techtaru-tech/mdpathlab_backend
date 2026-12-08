import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { LabLayout } from "@/components/lab/LabLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { LabSettlementPanel } from "@/components/admin/LabSettlementPanel";
import { labSettlementApi, type LabSettlementDetail } from "@/lib/lab-settlements-api";

export const Route = createFileRoute("/lab/settlement")({
  head: () => ({ meta: [{ title: "Settlement with MD Path Lab — Lab Dashboard" }, { name: "robots", content: "noindex" }] }),
  component: LabSettlementPage,
});

function LabSettlementPage() {
  const [detail, setDetail] = useState<LabSettlementDetail | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    labSettlementApi
      .get()
      .then(setDetail)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load your statement"));
  }, []);
  return (
    <LabLayout activePath="/lab/settlement">
      <AdminPageHeader
        title="Settlement with MD Path Lab"
        description="MD Path Lab's fee on the tests you do, what you earned on each booking and what either side owes. MD Path Lab sets the fee and records payments."
      />
      <div className="mt-6">
        {detail ? <LabSettlementPanel detail={detail} viewer="lab" /> : error ? <p className="text-sm font-semibold text-destructive">{error}</p> : <div className="h-48 animate-pulse rounded-2xl bg-muted" />}
      </div>
    </LabLayout>
  );
}
