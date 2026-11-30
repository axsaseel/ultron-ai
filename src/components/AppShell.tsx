"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Brain, Cpu, Globe, ShieldCheck } from "lucide-react";
import { PwaRegistrar } from "@/components/PwaRegistrar";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  const navItems = [
    { href: "/", label: "Core", icon: Cpu },
    { href: "/memory", label: "Memory", icon: Brain },
    { href: "/google", label: "Google Hub", icon: Globe },
  ];

  return (
    <div className="hud-grid relative min-h-dvh bg-[#030406] text-slate-100 flex flex-col">
      {/* Top HUD Bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#040509]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5 group">
            <span className="relative flex h-8 w-8 items-center justify-center rounded-full border border-[#ff3046]/60 bg-[#ff3046]/15 shadow-[0_0_16px_rgba(255,48,70,0.4)]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#ff3046] shadow-[0_0_10px_#ff3046]" />
            </span>
            <div className="leading-tight">
              <div className="font-mono text-sm font-bold tracking-[0.28em] text-white group-hover:text-cyan-300 transition">
                ULTRON
              </div>
              <div className="text-[10px] font-mono tracking-[0.18em] text-cyan-400/80">
                PERSONAL AI CORE
              </div>
            </div>
          </Link>

          <nav className="flex items-center gap-1.5 sm:gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "border border-[#ff3046]/60 bg-[#ff3046]/15 text-white shadow-[0_0_18px_rgba(255,48,70,0.28)]"
                      : "border border-white/10 bg-white/[0.03] text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
            <PwaRegistrar />
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-3 sm:px-6 py-4 sm:py-6 flex flex-col">
        {children}
      </main>

      <footer className="border-t border-white/5 py-2.5 px-4 text-center text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-cyan-400/70" />
          <span>ULTRON Core · Server-side keys · Read-only OAuth first</span>
        </span>
      </footer>
    </div>
  );
}
