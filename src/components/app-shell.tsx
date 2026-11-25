"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  CalendarCheck,
  ClipboardCheck,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Sheet,
  Shield,
  Users,
} from "lucide-react";
import type { Role } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Sheet as SideSheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { can, ROLE_LABELS } from "@/lib/permissions";
import { send } from "@/lib/client-api";
import { cn } from "cn";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  badge?: number;
};

export function AppShell({
  user,
  syncLabel,
  pendingVerification = 0,
  children,
}: {
  user: { name: string; email: string; role: Role };
  syncLabel: string;
  pendingVerification?: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const items: NavItem[] = [
    { href: "/", label: "Overview", icon: LayoutDashboard, exact: true },
    { href: "/dashboard", label: "This month", icon: CalendarCheck },
    { href: "/consultants", label: "Consultants", icon: Users },
    { href: "/reports", label: "Reports", icon: FileSpreadsheet },
  ];
  if (can(user.role, "payment:verify")) {
    items.splice(2, 0, {
      href: "/verification",
      label: "Verify",
      icon: ClipboardCheck,
      badge: pendingVerification,
    });
  }
  if (can(user.role, "audit:view")) items.push({ href: "/audit", label: "Audit log", icon: ScrollText });
  if (can(user.role, "user:manage")) items.push({ href: "/users", label: "Team", icon: Shield });
  if (can(user.role, "sync:run")) items.push({ href: "/sync", label: "Google sync", icon: Sheet });

  async function signOut() {
    await send("/api/auth/logout", "POST");
    router.push("/login");
    router.refresh();
  }

  const nav = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="px-5 pt-6 pb-5">
        <Link href="/" className="block" onClick={() => setOpen(false)}>
          <span className="font-display text-3xl leading-none tracking-tight text-sidebar-primary">MiG</span>
          <span className="mt-1 block text-xs tracking-[0.18em] text-sidebar-foreground/70 uppercase">Payments</span>
        </Link>
      </div>
      <nav className="flex flex-1 flex-col gap-1 px-3">
        {items.map((item) => {
          const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors",
                active
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-sidebar-foreground/80 hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground",
              )}
            >
              <Icon className="size-4" />
              <span className="flex-1">{item.label}</span>
              {item.badge ? (
                <span className="rounded-full bg-sidebar-primary px-1.5 text-[11px] font-semibold text-sidebar-primary-foreground">
                  {item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-sidebar-border px-4 py-4">
        <p className="truncate text-sm font-medium">{user.name}</p>
        <p className="truncate text-xs text-sidebar-foreground/65">{ROLE_LABELS[user.role]}</p>
        {can(user.role, "sync:run") ? (
          <p className="mt-2 text-xs text-sidebar-foreground/60">{syncLabel}</p>
        ) : null}
        <Button
          variant="ghost"
          className="mt-3 h-8 w-full justify-start px-2 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          onClick={signOut}
        >
          <LogOut />
          Sign out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="sticky top-0 hidden h-screen lg:block">{nav}</aside>
      <div className="min-w-0">
        <header className="flex items-center justify-between border-b border-border bg-card/80 px-4 py-3 lg:hidden">
          <Link href="/" className="font-display text-2xl text-primary">
            MiG
          </Link>
          <SideSheet open={open} onOpenChange={setOpen}>
            <SheetTrigger
              render={<Button variant="outline" size="icon" aria-label="Open menu" />}
            >
              <Menu />
            </SheetTrigger>
            <SheetContent side="left" className="w-72 border-sidebar-border bg-sidebar p-0 sm:max-w-xs">
              {nav}
            </SheetContent>
          </SideSheet>
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
