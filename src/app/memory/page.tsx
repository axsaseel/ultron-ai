"use client";

import { useEffect, useState } from "react";
import { Brain, Check, Download, Pencil, Plus, Search, Trash2, TrendingUp, X } from "lucide-react";
import {
  addManualMemory,
  deleteMemoryItem,
  loadMemories,
  loadWatchlist,
  saveWatchlist,
  updateMemoryItem,
} from "@/lib/memoryStore";
import type { MemoryCategory, MemoryItem } from "@/types/ultron";

const CATEGORIES: Array<{ id: MemoryCategory | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "name", label: "Identity / Name" },
  { id: "goals", label: "Goals" },
  { id: "preferences", label: "Preferences" },
  { id: "people", label: "People" },
  { id: "tasks", label: "Tasks" },
  { id: "meetings", label: "Meetings" },
  { id: "watchlist", label: "Watchlist" },
  { id: "other", label: "Other" },
];

export default function MemoryPage() {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [filter, setFilter] = useState<MemoryCategory | "all">("all");
  const [search, setSearch] = useState("");

  // Add new memory state
  const [newCategory, setNewCategory] = useState<MemoryCategory>("goals");
  const [newContent, setNewContent] = useState("");
  const [newImportance, setNewImportance] = useState(4);

  // Edit memory state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState<MemoryCategory>("other");
  const [editContent, setEditContent] = useState("");
  const [editImportance, setEditImportance] = useState(3);

  // Watchlist add input
  const [tickerInput, setTickerInput] = useState("");

  useEffect(() => {
    setMemories(loadMemories());
    setWatchlist(loadWatchlist());
  }, []);

  const filtered = memories.filter((item) => {
    if (filter !== "all" && item.category !== filter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return item.content.toLowerCase().includes(q) || item.category.toLowerCase().includes(q);
    }
    return true;
  });

  const handleAddMemory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    setMemories(addManualMemory(newCategory, newContent, newImportance, "manual"));
    setNewContent("");
  };

  const startEdit = (item: MemoryItem) => {
    setEditingId(item.id);
    setEditCategory(item.category);
    setEditContent(item.content);
    setEditImportance(item.importance);
  };

  const saveEdit = () => {
    if (!editingId || !editContent.trim()) return;
    setMemories(
      updateMemoryItem(editingId, {
        category: editCategory,
        content: editContent,
        importance: editImportance,
      })
    );
    setEditingId(null);
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify({ memories, watchlist }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ultron-memory-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="glass-panel rounded-3xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-[#ff3046]" />
            <h1 className="font-mono text-base font-bold tracking-[0.2em] text-white uppercase">
              Ultron Memory Vault
            </h1>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Facts saved automatically from chats &amp; Meeting Mode. Relevant memories are injected into every Gemini request.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-400/10 px-3.5 py-1.5 text-xs text-cyan-200 hover:bg-cyan-400/20"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export JSON</span>
        </button>
      </div>

      {/* Watchlist Manager for Morning Brief */}
      <section className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-cyan-300" />
          <h2 className="font-mono text-xs font-semibold tracking-[0.18em] text-cyan-200 uppercase">
            Morning Brief Stock Watchlist
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {watchlist.map((sym) => (
            <span
              key={sym}
              className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/35 bg-cyan-400/10 px-3 py-1 text-xs font-mono text-cyan-100"
            >
              <span>{sym}</span>
              <button
                type="button"
                aria-label={`Remove ${sym}`}
                onClick={() => {
                  const next = watchlist.filter((s) => s !== sym);
                  saveWatchlist(next);
                  setWatchlist(next);
                }}
                className="text-cyan-300 hover:text-[#ff4d63]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const sym = tickerInput.trim().toUpperCase();
            if (!sym) return;
            const next = Array.from(new Set([...watchlist, sym]));
            saveWatchlist(next);
            setWatchlist(next);
            setTickerInput("");
          }}
          className="flex items-center gap-2 max-w-md"
        >
          <input
            type="text"
            value={tickerInput}
            onChange={(e) => setTickerInput(e.target.value)}
            placeholder="Add symbol (e.g. TSLA, INFY.NS, BTC-USD)"
            className="flex-1 rounded-full border border-white/15 bg-black/50 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-400/15 px-3.5 py-2 text-xs text-cyan-200 hover:bg-cyan-400/25"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </form>
      </section>

      {/* Add Manual Memory */}
      <form onSubmit={handleAddMemory} className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="font-mono text-xs font-semibold tracking-[0.18em] text-slate-200 uppercase">
          Add Memory Manually
        </div>
        <div className="grid gap-2.5 sm:grid-cols-[160px_1fr_110px_auto]">
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
            className="rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            {CATEGORIES.filter((c) => c.id !== "all").map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="e.g. Call me Boss. My goal is launching my AI SaaS this quarter."
            className="rounded-xl border border-white/15 bg-black/60 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />

          <select
            value={newImportance}
            onChange={(e) => setNewImportance(Number(e.target.value))}
            className="rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value={5}>Priority 5</option>
            <option value={4}>Priority 4</option>
            <option value={3}>Priority 3</option>
            <option value={2}>Priority 2</option>
            <option value={1}>Priority 1</option>
          </select>

          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#ff3046] px-4 py-2 text-xs font-semibold text-white hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>
        </div>
      </form>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilter(cat.id)}
              className={`rounded-full px-3 py-1 text-xs transition ${
                filter === cat.id
                  ? "bg-[#ff3046]/25 border border-[#ff3046]/60 text-white"
                  : "bg-white/[0.04] border border-white/10 text-slate-300 hover:border-cyan-400/40"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search memories..."
            className="w-full rounded-full border border-white/15 bg-black/50 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
        </div>
      </div>

      {/* Memories List */}
      <div className="space-y-2.5">
        {filtered.length === 0 ? (
          <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">
            No memories matched. Talk to Ultron or add one above.
          </div>
        ) : (
          filtered.map((item) => {
            const isEditing = editingId === item.id;
            return (
              <div
                key={item.id}
                className="glass-panel rounded-2xl p-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                {isEditing ? (
                  <div className="flex-1 grid gap-2 sm:grid-cols-[150px_1fr_110px]">
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                      className="rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                    >
                      {CATEGORIES.filter((c) => c.id !== "all").map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="rounded-lg border border-cyan-400/40 bg-black/60 px-3 py-1.5 text-xs text-white focus:outline-none"
                    />
                    <select
                      value={editImportance}
                      onChange={(e) => setEditImportance(Number(e.target.value))}
                      className="rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                    >
                      {[5, 4, 3, 2, 1].map((p) => (
                        <option key={p} value={p}>
                          Priority {p}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-cyan-400/35 bg-cyan-400/10 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-cyan-200">
                        {item.category}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        P{item.importance} · {item.source || "auto"}
                      </span>
                    </div>
                    <p className="text-sm text-slate-100">{item.content}</p>
                  </div>
                )}

                <div className="flex items-center gap-1.5 shrink-0">
                  {isEditing ? (
                    <>
                      <button
                        type="button"
                        onClick={saveEdit}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-3 py-1 text-xs text-emerald-200"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-full border border-white/15 px-3 py-1 text-xs text-slate-300"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        aria-label="Edit memory"
                        className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMemories(deleteMemoryItem(item.id))}
                        aria-label="Delete memory"
                        className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300 hover:border-[#ff3046]/50 hover:text-[#ff4d63]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
