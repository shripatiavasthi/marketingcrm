import { SuperAdminSidebar } from './sidebar';

export default function SuperAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="bg-muted/30 min-h-dvh lg:flex">
      <SuperAdminSidebar />
      <main className="mx-auto max-w-7xl min-w-0 flex-1 space-y-6 px-4 py-8 sm:px-8">
        {children}
      </main>
    </div>
  );
}
