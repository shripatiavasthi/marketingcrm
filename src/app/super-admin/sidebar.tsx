'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CalendarDays,
  LayoutDashboard,
  Package,
  Users,
  LogOut,
  Menu,
  ShieldCheck,
} from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { signOut } from './actions';

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col overflow-y-auto bg-slate-950 px-4 text-white">
      <div className="flex items-center gap-3 border-b border-white/10 px-2 py-6">
        <div className="rounded-lg bg-teal-400/15 p-2 text-teal-300">
          <ShieldCheck className="size-5" />
        </div>
        <div>
          <div className="font-semibold tracking-tight">WACRM</div>
          <div className="text-xs text-slate-400">Super admin</div>
        </div>
      </div>
      <nav aria-label="Super admin" className="flex-1 py-5">
        {[
          { href: '/super-admin', label: 'Dashboard', Icon: LayoutDashboard },
          { href: '/super-admin/users', label: 'Users', Icon: Users },
          { href: '/super-admin/packages', label: 'Packages', Icon: Package },
          {
            href: '/super-admin/subscriptions',
            label: 'Subscriptions',
            Icon: CalendarDays,
          },
        ].map(({ href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={pathname === href ? 'page' : undefined}
            onClick={onNavigate}
            className="mb-1 flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium text-slate-300 hover:bg-white/10 aria-[current=page]:bg-teal-400/15 aria-[current=page]:text-teal-200"
          >
            <Icon className="size-4" />
            {label}
          </Link>
        ))}
      </nav>
      <form action={signOut} className="border-t border-white/10 py-4">
        <button className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white">
          <LogOut className="size-4" /> Sign out
        </button>
      </form>
    </div>
  );
}

export function SuperAdminSidebar() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 lg:block">
        <SidebarContent />
      </aside>
      <header className="flex items-center gap-3 bg-slate-950 px-4 py-3 text-white lg:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            aria-label="Open navigation"
            className="rounded-lg p-2 hover:bg-white/10"
          >
            <Menu className="size-5" />
          </SheetTrigger>
          <SheetContent
            side="left"
            className="max-w-72 gap-0 bg-slate-950 text-white"
          >
            <SheetTitle className="sr-only">Super admin navigation</SheetTitle>
            <SidebarContent onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <span className="font-semibold">WACRM</span>
        <span className="text-sm text-slate-300">Super admin</span>
      </header>
    </>
  );
}
