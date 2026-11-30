"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  CalendarCheck,
  ChevronsUpDown,
  ClipboardCheck,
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
import { send } from "@/lib/client-api";
import { cn } from "cn";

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
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-[13px] font-bold tracking-tight text-primary-foreground shadow-xs",
        className,
      )}
    >
      M
    </span>
  );
}

function Wordmark({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href="/"
      onClick={onNavigate}
      className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
    >
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
        MiG <span className="font-medium text-muted-foreground">Payments</span>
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
      await send("/api/auth/logout", "POST");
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
      <div className="flex h-14 shrink-0 items-center px-4">
        <Wordmark onNavigate={close} />
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pt-2 pb-4">
        {groups.map((group, index) => (
          <div key={group.label ?? `group-${index}`} className={cn(index > 0 && "mt-5")}>
            {group.label ? (
              <p className="mb-1 px-2.5 text-[11px] font-semibold tracking-[0.06em] text-subtle-foreground uppercase">
                {group.label}
              </p>
            ) : null}
            <ul className="grid gap-0.5">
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
                        "group/nav relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/25",
                        active
                          ? "bg-primary-soft font-medium text-primary"
                          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                      )}
                    >
                      {active ? (
                        <span aria-hidden className="absolute top-1.5 bottom-1.5 -left-3 w-[3px] rounded-r-full bg-primary" />
                      ) : null}
                      <Icon
                        className={cn(
                          "size-4 shrink-0",
                          active ? "text-primary" : "text-subtle-foreground group-hover/nav:text-muted-foreground",
                        )}
                      />
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.badge ? (
                        <span
                          className={cn(
                            "tabular min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-semibold",
                            active ? "bg-primary text-primary-foreground" : "bg-violet-soft text-violet ring-1 ring-violet/20 ring-inset",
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
      <div className="shrink-0 border-t border-sidebar-border p-3">
        {showSync ? (
          <p className="mb-2 flex items-center gap-1.5 px-2 text-xs text-muted-foreground">
            <RefreshCw className="size-3 text-subtle-foreground" aria-hidden />
            {syncLabel}
          </p>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-md p-1.5 text-left transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/25 data-popup-open:bg-sidebar-accent"
            aria-label="Account menu"
          >
            <Avatar>
              <AvatarFallback>{initialsOf(user.name)}</AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-foreground">{user.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{user.roleName}</span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-(--anchor-width) min-w-56">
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
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <div className="hidden border-r border-sidebar-border bg-sidebar lg:block">
        <aside className="sticky top-0 h-screen">{nav}</aside>
      </div>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/85 lg:hidden">
          <Wordmark />
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger render={<Button variant="outline" size="icon" aria-label="Open menu" />}>
              <Menu />
            </SheetTrigger>
            <SheetContent side="left" className="w-[264px] max-w-[85vw] gap-0 border-sidebar-border p-0 sm:max-w-[264px]">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              {nav}
            </SheetContent>
          </Sheet>
        </header>
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
      {signingOut ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-background/70 backdrop-blur-[2px] animate-in fade-in-0 duration-150"
        >
          <div className="flex items-center gap-2.5 rounded-lg border border-border bg-card px-4 py-3 text-sm font-medium shadow-md">
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
            Signing out…
          </div>
        </div>
      ) : null}
    </div>
  );
}
