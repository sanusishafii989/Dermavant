"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { Menu, X, ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/theme/ThemeToggle";

export interface SidebarLink {
  href: string;
  label: string;
  mobileLabel?: string;
  icon?: ReactNode;
}

export interface SidebarProps {
  links: SidebarLink[];
  title?: string;
  footer?: ReactNode;
  mobileHeaderActions?: ReactNode;
  className?: string;
}

export function Sidebar({ links, title = "Aetheris Health", footer, mobileHeaderActions, className }: SidebarProps) {
  const rawPathname = usePathname();
  const pathname = rawPathname ?? "";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const check = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
      if (mobile) setCollapsed(false);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  const sidebarWidth = collapsed ? "w-16" : "w-64";

  const isActive = (href: string) => {
    if (href === "/patient/dashboard" || href === "/doctor/dashboard" || href === "/pharmacy/dashboard" || href === "/admin/dashboard") {
      return pathname === href;
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const navLinks = links.map((link) => {
    const active = isActive(link.href);
    return (
      <Link
        key={link.href}
        href={link.href}
        title={collapsed ? link.label : undefined}
        className={cn(
          "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
          collapsed && "justify-center px-0",
          active
            ? "bg-teal-500/15 text-accent-cyan font-semibold"
            : "text-secondary hover:bg-surface-elevated hover:text-primary"
        )}
      >
        {link.icon ? (
          <span className="flex h-5 w-5 shrink-0 items-center justify-center">{link.icon}</span>
        ) : null}
        {!collapsed && <span className="truncate">{link.label}</span>}
      </Link>
    );
  });

  const logoSection = (
    <div className={cn("mb-8 px-2 flex items-center justify-between", collapsed && "justify-center px-0")}>
      {!collapsed ? (
        <>
          <Image
            src="/logo.svg"
            alt="Aetheris Health"
            width={130}
            height={26}
            priority
            className="h-6 w-auto dark:block hidden"
          />
          <Image
            src="/logo-light.svg"
            alt="Aetheris Health"
            width={130}
            height={26}
            priority
            className="h-6 w-auto dark:hidden block"
          />
        </>
      ) : (
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/15 text-accent-cyan">
          <svg viewBox="0 0 48 48" className="h-6 w-6">
            <polygon points="24,4 42,14 42,34 24,44 6,34 6,14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            <rect x="17" y="14" width="14" height="20" rx="2" fill="currentColor" />
            <rect x="10" y="21" width="28" height="6" rx="2" fill="currentColor" />
          </svg>
        </div>
      )}
    </div>
  );

  const footerSection = footer ? (
    <div className="mt-auto space-y-3 border-t border-border pt-4">
      <div className={cn("flex items-center gap-2", collapsed && "flex-col")}>{footer}</div>
      <div className={cn("flex items-center gap-2", collapsed ? "flex-col" : "justify-end")}>
        <ThemeToggle />
      </div>
    </div>
  ) : (
    <div className="mt-auto border-t border-border pt-4">
      <ThemeToggle />
    </div>
  );

  const primaryMobileLinks = links.slice(0, 4);

  if (isMobile) {
    return (
      <>
        {/* Mobile frosted-glass app bar */}
        <header className="glass-bar fixed left-0 right-0 top-0 z-40 flex h-[calc(3.65rem+env(safe-area-inset-top))] items-center justify-between gap-2 border-b border-border px-3.5 pt-[env(safe-area-inset-top)] shadow-sm md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-secondary transition-transform active:scale-95"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1 px-1.5">
            <p className="truncate text-sm font-semibold leading-tight text-primary">{title}</p>
            <p className="text-[11px] font-medium leading-tight text-accent-cyan">Aetheris Health</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {mobileHeaderActions}
          </div>
        </header>

        {/* Mobile frosted drawer */}
        {mobileOpen ? (
          <div className="fixed inset-0 z-50 md:hidden">
            <div
              className="absolute inset-0 bg-slate-950/60 backdrop-blur-md"
              onClick={() => setMobileOpen(false)}
            />
            <aside className="glass-drawer absolute left-0 top-0 flex h-full w-[min(19rem,86vw)] flex-col border-r border-border p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl">
              <div className="mb-6 flex items-center justify-between">
                <Image
                  src="/logo.svg"
                  alt="Aetheris Health"
                  width={130}
                  height={26}
                  priority
                  className="h-6 w-auto dark:block hidden"
                />
                <Image
                  src="/logo-light.svg"
                  alt="Aetheris Health"
                  width={130}
                  height={26}
                  priority
                  className="h-6 w-auto dark:hidden block"
                />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-border text-secondary hover:bg-surface-elevated"
                  aria-label="Close menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex flex-1 flex-col gap-1 overflow-y-auto">
                {navLinks}
              </nav>
              {footerSection}
            </aside>
          </div>
        ) : null}

        {/* Mobile frosted bottom tab dock */}
        <nav
          aria-label="Primary navigation"
          className="glass-dock fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 gap-0.5 border-t border-border px-1.5 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5 shadow-lg md:hidden"
        >
          {primaryMobileLinks.map((link) => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-medium transition-colors",
                  active
                    ? "bg-teal-500/15 text-accent-cyan font-semibold"
                    : "text-muted active:bg-surface-elevated"
                )}
              >
                <span className="flex h-5 w-5 items-center justify-center">{link.icon}</span>
                <span className="max-w-full truncate">{link.mobileLabel || link.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-medium text-muted active:bg-surface-elevated"
            aria-label="Open more navigation options"
          >
            <Menu className="h-5 w-5" />
            <span>More</span>
          </button>
        </nav>
      </>
    );
  }

  return (
    <aside
      className={cn(
        "sticky top-0 flex h-screen shrink-0 flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar-bg)] p-4 transition-all duration-200",
        sidebarWidth,
        className
      )}
    >
      {logoSection}

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden">
        {navLinks}
      </nav>

      <button
        type="button"
        onClick={() => setCollapsed(!collapsed)}
        className="mb-2 flex items-center justify-center rounded-lg border border-border py-2 text-secondary transition-colors hover:bg-surface-elevated hover:text-accent-cyan"
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      >
        <ChevronLeft className={cn("h-4 w-4 transition-transform", collapsed && "rotate-180")} />
      </button>

      {footerSection}
    </aside>
  );
}
