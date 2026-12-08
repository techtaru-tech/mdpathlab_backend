import { useEffect, useState, type ReactNode } from "react";
import { useStoredAccount } from "@/lib/useStoredAccount";
import { Link, useNavigate } from "@tanstack/react-router";
import { Beaker, Briefcase, Building2, CalendarCheck, Home, Clock, FileText, FlaskConical, LayoutDashboard, LogOut, Mail, MapPin, Menu, MessageSquare, Newspaper, Package, Percent, PhoneCall, Scan, Settings, Share2, Star, Stethoscope, Tag, Wallet, Tags, TestTube, Truck, Users, X } from "lucide-react";
import { adminNotificationsApi, adminSession } from "@/lib/admin-api";
import { adminPartnersApi } from "@/lib/admin-partners-api";
import { listenForForegroundPush, requestPushToken } from "@/lib/firebase";
import { AdminTopbar } from "@/components/admin/AdminTopbar";
import { cn } from "@/lib/utils";

// Grouped by concern rather than one flat list — bookings/scheduling, people (patients &
// phlebotomists), locations, catalogue, marketing/content, and support/inbound each get their
// own labeled group so related pages sit together instead of interleaved by build order.
// Each group's items live in their own const (rather than inline in navGroups) so TypeScript
// infers each `to` as its own route literal instead of widening the whole navGroups array to one
// shared shape.
const overviewNavItems = [{ to: "/admin" as const, label: "Overview", icon: LayoutDashboard }];

const bookingsNavItems = [
  { to: "/admin/bookings" as const, label: "Bookings", icon: CalendarCheck },
  { to: "/admin/home-visits" as const, label: "Home Visits", icon: Home },
  { to: "/admin/prescriptions" as const, label: "Prescriptions", icon: FileText },
  { to: "/admin/slots" as const, label: "Slot Availability", icon: Clock },
];

const peopleNavItems = [
  { to: "/admin/patients" as const, label: "Patients", icon: Users },
  { to: "/admin/phlebotomists" as const, label: "Phlebotomists", icon: Truck },
];

// Doctor/clinic applications (reviewed in "Doctors & Clinics") and patient referral tracking.
const partnersNavItems = [
  { to: "/admin/partners" as const, label: "Doctors & Clinics", icon: Stethoscope },
  { to: "/admin/referrals" as const, label: "Referrals", icon: Share2 },
  { to: "/admin/payouts" as const, label: "Payouts", icon: Wallet },
  { to: "/admin/phlebo-commission" as const, label: "Phlebo Commission", icon: Percent },
  { to: "/admin/lab-settlements" as const, label: "Lab Settlements", icon: Building2 },
];

const locationsNavItems = [
  { to: "/admin/collection-centers" as const, label: "Collection Centers", icon: MapPin },
  { to: "/admin/cities" as const, label: "Cities", icon: Building2 },
];

const labsNavItems = [
  { to: "/admin/labs" as const, label: "Labs", icon: FlaskConical },
  { to: "/admin/pincode-notify" as const, label: "Service-Area Requests", icon: MapPin },
];

const catalogueNavItems = [
  { to: "/admin/catalogue/categories" as const, label: "Categories", icon: Tags },
  { to: "/admin/catalogue/parameters" as const, label: "Parameters", icon: Beaker },
  { to: "/admin/catalogue/tests" as const, label: "Tests", icon: TestTube },
  { to: "/admin/catalogue/packages" as const, label: "Packages", icon: Package },
  { to: "/admin/catalogue/radiology" as const, label: "Radiology", icon: Scan },
];

const marketingNavItems = [
  { to: "/admin/offers" as const, label: "Offers", icon: Percent },
  { to: "/admin/coupons" as const, label: "Coupons", icon: Tag },
  { to: "/admin/reviews" as const, label: "Reviews", icon: Star },
  { to: "/admin/blog" as const, label: "Blog", icon: Newspaper },
];

const supportNavItems = [
  { to: "/admin/contact-queries" as const, label: "Contact Queries", icon: MessageSquare },
  { to: "/admin/callback-requests" as const, label: "Callback Requests", icon: PhoneCall },
  { to: "/admin/franchise-inquiries" as const, label: "Franchise Inquiries", icon: Building2 },
  { to: "/admin/careers" as const, label: "Careers", icon: Briefcase },
];

const settingsNavItems = [
  { to: "/admin/settings" as const, label: "Settings", icon: Settings },
  { to: "/admin/email-logs" as const, label: "Email Logs", icon: Mail },
];

const navGroups = [
  { label: null, items: overviewNavItems },
  { label: "Bookings", items: bookingsNavItems },
  { label: "People", items: peopleNavItems },
  { label: "Doctors & Referrals", items: partnersNavItems },
  { label: "Locations", items: locationsNavItems },
  { label: "Labs", items: labsNavItems },
  { label: "Catalogue", items: catalogueNavItems },
  { label: "Marketing", items: marketingNavItems },
  { label: "Support", items: supportNavItems },
  { label: null, items: settingsNavItems },
] as const;

export const navItems = [
  ...overviewNavItems,
  ...bookingsNavItems,
  ...peopleNavItems,
  ...partnersNavItems,
  ...locationsNavItems,
  ...labsNavItems,
  ...catalogueNavItems,
  ...marketingNavItems,
  ...supportNavItems,
  ...settingsNavItems,
];

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/logo.png" alt="MD Path Lab" className="h-9 w-9 shrink-0 rounded-full object-contain" />
      <div className="min-w-0">
        <p className="truncate text-sm font-extrabold text-primary">MD Path Lab</p>
        <p className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">Admin Panel</p>
      </div>
    </div>
  );
}

function NavLink({
  item,
  activePath,
  onNavigate,
  badge,
}: {
  item: (typeof navItems)[number];
  activePath: string;
  onNavigate?: (() => void) | undefined;
  badge?: number | undefined;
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
      {badge ? (
        <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-secondary px-1.5 text-[10px] font-bold text-secondary-foreground">
          {badge > 99 ? "99+" : badge}
        </span>
      ) : null}
    </Link>
  );
}

// Applications waiting for review, shown as a badge on "Doctors & Clinics". Silent if this admin can't see them.
function usePendingApplications(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    adminPartnersApi
      .summary()
      .then((s) => setCount(s.filter((r) => r.status === "PENDING").reduce((n, r) => n + r.count, 0)))
      .catch(() => {});
  }, []);
  return count;
}

function NavList({
  activePath,
  onNavigate,
  pendingApplications,
}: {
  activePath: string;
  onNavigate?: () => void;
  pendingApplications: number;
}) {
  return (
    <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto">
      {navGroups.map((group, i) => (
        <div key={group.label ?? `group-${i}`}>
          {group.label ? (
            <p className="px-3.5 pt-5 pb-1 text-[10px] font-bold tracking-wide text-muted-foreground uppercase">{group.label}</p>
          ) : null}
          {group.items.map((item) => (
            <NavLink
              key={item.to}
              item={item}
              activePath={activePath}
              onNavigate={onNavigate}
              badge={item.to === "/admin/partners" ? pendingApplications : undefined}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

function AccountFooter({ onLogout }: { onLogout: () => void }) {
  const admin = useStoredAccount(() => adminSession.getAdmin());
  return (
    <div className="border-t border-border pt-3">
      <Link to="/admin/profile" className="block rounded-xl px-3.5 py-1.5 hover:bg-muted" title="My profile — details, email and password">
        <p className="truncate text-xs font-bold">{admin?.name}</p>
        <p className="truncate text-[11px] text-muted-foreground">{admin?.email}</p>
        <p className="mt-0.5 text-[11px] font-bold text-primary">My profile →</p>
      </Link>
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

export function AdminLayout({ children, activePath }: { children: ReactNode; activePath: string }) {
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pendingApplications = usePendingApplications();

  useEffect(() => {
    if (!adminSession.getToken()) {
      navigate({ to: "/admin/login" });
      return;
    }
    // Best-effort — every admin page mounts this layout, so registering here (rather than only
    // on the login page) also re-registers on a page refresh, which a stale/expired token
    // wouldn't survive otherwise.
    requestPushToken()
      .then((token) => (token ? adminNotificationsApi.registerDeviceToken(token) : null))
      .catch(() => {});
    listenForForegroundPush();
  }, [navigate]);

  function handleLogout() {
    adminSession.clear();
    navigate({ to: "/admin/login" });
  }

  const activeLabel = navItems.find((n) => n.to === activePath)?.label ?? "Admin";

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
        <NavList activePath={activePath} onNavigate={() => setDrawerOpen(false)} pendingApplications={pendingApplications} />
        <AccountFooter onLogout={handleLogout} />
      </aside>

      <div className="flex">
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-border bg-card p-4 shadow-sm lg:flex">
          <div className="px-2 pb-6">
            <Brand />
          </div>
          <NavList activePath={activePath} pendingApplications={pendingApplications} />
          <AccountFooter onLogout={handleLogout} />
        </aside>

        <main className="min-w-0 flex-1">
          <AdminTopbar activeLabel={activeLabel} />
          <div className="p-4 sm:p-6 lg:p-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
