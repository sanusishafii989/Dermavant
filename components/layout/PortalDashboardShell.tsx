import type { ReactNode } from "react";
import { UserButton } from "@clerk/nextjs";
import { NotificationBell } from "@/components/ui/NotificationBell";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Sidebar, type SidebarLink } from "@/components/ui/Sidebar";
import { IncomingCallWatcher } from "@/components/calls/IncomingCallWatcher";

export interface PortalDashboardShellProps {
  title: string;
  links: SidebarLink[];
  children: ReactNode;
  primaryAction?: ReactNode;
}

export function PortalDashboardShell({
  title,
  links,
  children,
}: PortalDashboardShellProps) {
  return (
    <div className="flex min-h-screen overflow-x-clip bg-primary">
      <IncomingCallWatcher />
      <Sidebar
        title={title}
        links={links}
        mobileHeaderActions={
          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <NotificationBell className="h-9 w-9" />
            <UserButton />
          </div>
        }
        footer={
          <div className="flex items-center gap-2">
            <NotificationBell />
            <UserButton />
          </div>
        }
      />
      <main className="portal-main relative min-w-0 flex-1 px-4 pt-[calc(4.75rem+env(safe-area-inset-top))] pb-[calc(5.75rem+env(safe-area-inset-bottom))] md:p-6 md:pt-6 lg:p-8">
        {children}
      </main>
    </div>
  );
}
