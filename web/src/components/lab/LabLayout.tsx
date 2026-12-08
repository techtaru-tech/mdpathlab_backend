import { useEffect, useState, type ReactNode } from "react";
import { useStoredAccount } from "@/lib/useStoredAccount";
import { Link, useNavigate } from "@tanstack/react-router";
import { Briefcase, CalendarCheck, FileText, FlaskConical, Home, LayoutDashboard, LogOut, MapPin, Menu, Stethoscope, Truck, Wallet, X } from "lucide-react";
import { labSession } from "@/lib/lab-api";
import { LabTopbar } from "@/components/lab/LabTopbar";
import { cn } from "@/lib/utils";

export const navItems = [
  { to: "/lab" as const, label: "Overview", icon: LayoutDashboard },
  { to: "/lab/bookings" as const, label: "Bookings", icon: CalendarCheck },
  { to: "/lab/home-visits" as const, label: "Home Visits", icon: Home },
  { to: "/lab/prescriptions" as const, label: "Prescriptions", icon: FileText },
  { to: "/lab/phlebotomists" as const, label: "Phlebotomists", icon: Truck },
  { to: "/lab/partners" as const, label: "Doctors & Clinics", icon: Stethoscope },
  { to: "/lab/partner-payouts" as const, label: "Doctor Payouts", icon: Wallet },
  { to: "/lab/phlebo-commission" as const, label: "Phlebo Commission", icon: Truck },
  { to: "/lab/settlement" as const, label: "Settlement", icon: Wallet },
  { to: "/lab/catalogue" as const, label: "Tests, Packages & Radiology", icon: FlaskConical },
  { to: "/lab/service-areas" as const, label: "Service Areas", icon: MapPin },
  { to: "/lab/careers" as const, label: "Careers", icon: Briefcase },
];

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/logo.png" alt="MD Path Lab" className="h-9 w-9 shrink-0 rounded-full object-contain" />
      <div className="min-w-0">
        <p className="truncate text-sm font-extrabold text-primary">MD Path Lab</p>
        <p className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">Partner Lab Dashboard</p>
      </div>
    </div>
  );
}

function NavLink({
  item,
  activePath,
  onNavigate,
}: {
  item: (typeof navItems)[number];
  activePath: string;
  onNavigate?: (() => void) | undefined;
}) {
  const isActive = activePath === item.to;
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      className={cn(
        "flex items-center gap-3 rounded-xl border-l-[3px] px-3.5 py-2.5 text-sm font-semibold transition-colors",
        isActive
          ? "border-primary bg-primary-soft text-primary"
          : "border-transparent text-foreground/75 hover:bg-muted hover:text-foreground",
      )}
    >
      <item.icon className="h-4 w-4 shrink-0" />
      {item.label}
    </Link>
  );
}

function NavList({ activePath, onNavigate }: { activePath: string; onNavigate?: () => void }) {
  return (
    <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto">
      {navItems.map((item) => (
        <NavLink key={item.to} item={item} activePath={activePath} onNavigate={onNavigate} />
      ))}
    </nav>
  );
}

function AccountFooter({ onLogout }: { onLogout: () => void }) {
  const lab = useStoredAccount(() => labSession.getLab());
  return (
    <div className="border-t border-border pt-3">
      <p className="truncate px-3.5 text-xs font-bold">{lab?.name}</p>
      <p className="truncate px-3.5 text-[11px] text-muted-foreground">{lab?.email}</p>
      <button
        onClick={onLogout}
        className="mt-2 flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-destructive/85 hover:bg-destructive/10"
      >
        <LogOut className="h-4 w-4 shrink-0" />
        Log out
      </button>
    </div>
  );
}

export function LabLayout({ children, activePath }: { children: ReactNode; activePath: string }) {
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!labSession.getToken()) {
      navigate({ to: "/lab/login" });
    }
  }, [navigate]);

  function handleLogout() {
    labSession.clear();
    navigate({ to: "/lab/login" });
  }

  const activeLabel = navItems.find((n) => n.to === activePath)?.label ?? "Lab";

  return (
    <div className="min-h-screen bg-muted/40">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3 lg:hidden">
        <Brand />
        <button
          type="button"
          aria-label="Open menu"
          onClick={() => setDrawerOpen(true)}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border text-foreground"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile drawer */}
      <div
        className={cn(
          "fixed inset-0 z-50 bg-black/40 transition-opacity lg:hidden",
          drawerOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={() => setDrawerOpen(false)}
      />
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-border bg-card p-4 transition-transform duration-300 ease-out lg:hidden",
          drawerOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between gap-2 pb-6">
          <Brand />
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>
        <NavList activePath={activePath} onNavigate={() => setDrawerOpen(false)} />
        <AccountFooter onLogout={handleLogout} />
      </aside>

      <div className="flex">
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-border bg-card p-4 shadow-sm lg:flex">
          <div className="px-2 pb-6">
            <Brand />
          </div>
          <NavList activePath={activePath} />
          <AccountFooter onLogout={handleLogout} />
        </aside>

        <main className="min-w-0 flex-1">
          <LabTopbar activeLabel={activeLabel} />
          <div className="p-4 sm:p-6 lg:p-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
