"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Menu, RefreshCw } from "lucide-react";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const token = typeof window !== "undefined" ? localStorage.getItem("admin_token") : null;
    if (!token) {
      router.replace("/");
      return;
    }
    setAuthorized(true);
  }, [router]);

  if (!authorized) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#0e0e10] text-zinc-400">
        <RefreshCw className="w-6 h-6 animate-spin text-[#6bfe9c]" />
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div className="flex min-h-screen bg-[#0e0e10] text-[#fefbfe] relative">
        <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

        <main className="flex-1 overflow-x-hidden relative">
          <header className="md:hidden flex items-center justify-between p-6 bg-[#131315]/80 backdrop-blur-md sticky top-0 z-30 border-b border-[#48474a]/50">
            <h2 className="text-lg font-bold text-[#6bfe9c]">Wealthy</h2>
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="p-2 rounded-lg bg-zinc-800 text-zinc-400 active:scale-95 transition-all"
            >
              <Menu className="w-5 h-5" />
            </button>
          </header>

          <div className="p-4 md:p-6 relative">
            <div className="absolute top-0 left-0 w-96 h-96 bg-[#6bfe9c]/5 rounded-full blur-[120px] pointer-events-none -z-10" />
            {children}
          </div>
        </main>
      </div>
    </ErrorBoundary>
  );
}
