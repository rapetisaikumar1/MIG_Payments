"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  CalendarCheck,
  ChevronsUpDown,
  ClipboardCheck,
  Coins,
  FileBarChart,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  UserCog,
  Users,
  Wallet,
} from "lucide-react";
import { Avatar, AvatarFallback, initialsOf } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { can, type Action } from "@/lib/permissions";
import { cn } from "cn";
import migMark from "@/assets/mig-mark.png";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  action: Action;
  exact?: boolean;
  badge?: number;
};

type NavGroup = { label?: string; items: NavItem[] };

type ShellUser = { name: string; email: string; roleName: string; permissions: Action[] };

function buildNav(pendingVerification: number): NavGroup[] {
  return [
    {
      items: [
        { href: "/", label: "Overview", icon: LayoutDashboard, action: "dashboard:view", exact: true },
        { href: "/dashboard", label: "This month", icon: CalendarCheck, action: "dashboard:view" },
      ],
    },
    {
      label: "Payments",
      items: [
        { href: "/consultants", label: "Consultants", icon: Users, action: "consultant:view" },
        {
          href: "/verification",
          label: "Verification",
          icon: ClipboardCheck,
          action: "payment:verify",
          badge: pendingVerification,
        },
      ],
    },
    {
      label: "Insights",
      items: [
        { href: "/reports", label: "Reports", icon: FileBarChart, action: "report:view" },
        { href: "/audit", label: "Audit log", icon: ScrollText, action: "audit:view" },
      ],
    },
    {
      label: "Administration",
      items: [
        { href: "/users", label: "Users", icon: UserCog, action: "user:view" },
        { href: "/roles", label: "Roles", icon: ShieldCheck, action: "role:view" },
        { href: "/payment-methods", label: "Payment methods", icon: Wallet, action: "payment_method:manage" },
        { href: "/currencies", label: "Currencies", icon: Coins, action: "currency:manage" },
        { href: "/sync", label: "Google Sync", icon: RefreshCw, action: "sync:run" },
      ],
    },
  ];
}

function isActive(pathname: string, item: NavItem) {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function LogoMark({ className }: { className?: string }) {
  return <Image src={migMark} alt="" aria-hidden priority className={cn("h-5 w-auto shrink-0", className)} />;
}

function Wordmark({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href="/"
      onClick={onNavigate}
      className="-mx-1.5 flex h-8 items-center gap-2 rounded-md px-1.5 outline-none hover:bg-sidebar-accent/70 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <LogoMark />
      {/* The logo reads "MiG"; keep the full product name for screen readers. */}
      <span className="text-[13px] text-muted-foreground">
        <span className="sr-only">MiG </span>Payments
      </span>
    </Link>
  );
}

export function AppShell({
  user,
  syncLabel,
  pendingVerification = 0,
  children,
}: {
  user: ShellUser;
  syncLabel: string;
  pendingVerification?: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const groups = buildNav(pendingVerification)
    .map((group) => ({ ...group, items: group.items.filter((item) => can(user, item.action)) }))
    .filter((group) => group.items.length > 0);
  const showSync = can(user, "sync:run");

  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      // 401: the session had already ended (expired or invalid cookie), so the person is
      // signed out either way; send them to the login page instead of showing an error.
      if (!response.ok && response.status !== 401) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Could not sign out. Try again.");
      }
      // A full page load clears every page this browser tab has cached for the
      // signed-out user, and costs one request instead of a push plus a refresh.
      window.location.replace("/login");
    } catch (error) {
      setSigningOut(false);
      toast.error(error instanceof Error ? error.message : "Could not sign out. Try again.");
    }
  }

  const close = () => setOpen(false);

  const nav = (
    <div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-12 shrink-0 items-center px-4">
        <Wordmark onNavigate={close} />
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-2.5 pt-1 pb-4">
        {groups.map((group, index) => (
          <div key={group.label ?? `group-${index}`} className={cn(index > 0 && "mt-4")}>
            {group.label ? (
              <p className="mb-0.5 flex h-6 items-center px-2 text-xs font-medium text-muted-foreground">
                {group.label}
              </p>
            ) : null}
            <ul className="grid gap-px">
              {group.items.map((item) => {
                const active = isActive(pathname, item);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={close}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group/nav relative flex h-8 items-center gap-2 rounded-md px-2 text-[13px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-7",
                        active
                          ? "bg-sidebar-accent text-sidebar-accent-foreground"
                          : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                      )}
                    >
                      <Icon
                        className={cn(
                          "size-4 shrink-0",
                          active ? "text-foreground" : "text-muted-foreground group-hover/nav:text-foreground",
                        )}
                      />
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.badge ? (
                        <span
                          className={cn(
                            "tabular min-w-[18px] rounded-full px-1.5 text-center text-[11px] leading-[18px] font-semibold",
                            active ? "bg-card text-foreground ring-1 ring-border ring-inset" : "bg-primary text-primary-foreground",
                          )}
                          aria-label={`${item.badge} awaiting verification`}
                        >
                          {item.badge > 99 ? "99+" : item.badge}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="shrink-0 border-t border-sidebar-border px-2.5 py-2">
        {showSync ? (
          <p className="flex h-7 items-center gap-2 px-2 text-xs text-muted-foreground">
            <RefreshCw className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{syncLabel}</span>
          </p>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger
            className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left transition-colors outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-sidebar-accent"
            aria-label="Account menu"
          >
            <Avatar size="sm">
              <AvatarFallback>{initialsOf(user.name)}</AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 leading-4">
              <span className="block truncate text-[13px] font-medium text-foreground">{user.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{user.roleName}</span>
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-(--anchor-width)">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="font-normal">
                <span className="block truncate text-[13px] font-medium text-foreground">{user.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuLinkItem render={<Link href="/account/password" onClick={close} />}>
              <KeyRound />
              Change password
            </DropdownMenuLinkItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={signOut} disabled={signingOut}>
              {signingOut ? <Loader2 className="animate-spin" /> : <LogOut />}
              {signingOut ? "Signing out…" : "Sign out"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
      <div className="hidden border-r border-sidebar-border bg-sidebar lg:block">
        <aside className="sticky top-0 h-screen">{nav}</aside>
      </div>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-border bg-card px-3 lg:hidden">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger render={<Button variant="ghost" size="icon" aria-label="Open menu" />}>
              <Menu />
            </SheetTrigger>
            <SheetContent side="left" className="w-[264px] max-w-[85vw] gap-0 border-sidebar-border p-0 sm:max-w-[264px]">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              {nav}
            </SheetContent>
          </Sheet>
          <Wordmark />
        </header>
        <main className="mx-auto w-full max-w-[1360px] px-4 pt-4 pb-10 sm:px-6 sm:pt-6">{children}</main>
      </div>
      {signingOut ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-background/70 animate-in fade-in-0 duration-150"
        >
          <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-[13px] font-medium shadow-md">
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
            Signing out…
          </div>
        </div>
      ) : null}
    </div>
  );
}
