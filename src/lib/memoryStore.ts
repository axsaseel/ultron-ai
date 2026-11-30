import type { ChatMessage, MemoryCategory, MemoryItem } from "@/types/ultron";

const MEMORIES_KEY = "ultron_memories_v1";
const WATCHLIST_KEY = "ultron_watchlist_v1";
const CHAT_KEY = "ultron_chat_history_v1";

export const DEFAULT_WATCHLIST = ["NVDA", "AAPL", "RELIANCE.NS", "TCS.NS"];

function safeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mem_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function loadMemories(): MemoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(MEMORIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MemoryItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMemories(items: MemoryItem[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(MEMORIES_KEY, JSON.stringify(items));
}

export function addManualMemory(
  category: MemoryCategory,
  content: string,
  importance = 4,
  source: "auto" | "manual" | "meeting" = "manual"
): MemoryItem[] {
  const trimmed = content.trim();
  if (!trimmed) return loadMemories();
  const current = loadMemories();
  const now = new Date().toISOString();
  const item: MemoryItem = {
    id: safeId(),
    category,
    content: trimmed,
    source,
    importance,
    createdAt: now,
    updatedAt: now,
  };
  const next = [item, ...current];
  saveMemories(next);
  return next;
}

export function updateMemoryItem(
  id: string,
  patch: Partial<Pick<MemoryItem, "category" | "content" | "importance">>
): MemoryItem[] {
  const current = loadMemories();
  const now = new Date().toISOString();
  const next = current.map((item) =>
    item.id === id
      ? {
          ...item,
          ...patch,
          content: patch.content !== undefined ? patch.content.trim() : item.content,
          updatedAt: now,
        }
      : item
  );
  saveMemories(next);
  return next;
}

export function deleteMemoryItem(id: string): MemoryItem[] {
  const next = loadMemories().filter((item) => item.id !== id);
  saveMemories(next);
  return next;
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function upsertExtractedMemories(
  extracted: Array<{ category: MemoryCategory; content: string; importance?: number }>,
  source: "auto" | "meeting" = "auto"
): { all: MemoryItem[]; added: Array<{ category: MemoryCategory; content: string }> } {
  const current = loadMemories();
  if (!extracted || extracted.length === 0) {
    return { all: current, added: [] };
  }

  const now = new Date().toISOString();
  const next = [...current];
  const added: Array<{ category: MemoryCategory; content: string }> = [];

  for (const candidate of extracted) {
    const clean = candidate.content?.trim();
    if (!clean) continue;
    const norm = normalizeText(clean);
    if (!norm) continue;

    const duplicate = next.some((existing) => {
      const existingNorm = normalizeText(existing.content);
      return (
        existingNorm === norm ||
        (existing.category === candidate.category &&
          (existingNorm.includes(norm) || norm.includes(existingNorm)))
      );
    });

    if (duplicate) continue;

    const item: MemoryItem = {
      id: safeId(),
      category: candidate.category,
      content: clean,
      source,
      importance: Math.min(5, Math.max(1, candidate.importance || 3)),
      createdAt: now,
      updatedAt: now,
    };
    next.unshift(item);
    added.push({ category: item.category, content: item.content });

    // Keep watchlist synced if extracted as watchlist
    if (candidate.category === "watchlist") {
      const symbolMatch = clean.toUpperCase().match(/\b[A-Z]{1,10}(?:\.[A-Z]{1,4})?\b/);
      if (symbolMatch) {
        const wl = loadWatchlist();
        if (!wl.includes(symbolMatch[0])) {
          saveWatchlist([...wl, symbolMatch[0]]);
        }
      }
    }
  }

  saveMemories(next);
  return { all: next, added };
}

export function selectRelevantMemories(
  query: string,
  allMemories: MemoryItem[],
  limit = 14
): MemoryItem[] {
  if (allMemories.length <= limit) return allMemories;

  const queryTokens = new Set(
    normalizeText(query)
      .split(" ")
      .filter((t) => t.length > 2)
  );

  const scored = allMemories.map((mem) => {
    let score = mem.importance * 2;
    if (mem.category === "name") score += 12;
    if (mem.category === "preferences") score += 5;

    const memTokens = normalizeText(mem.content).split(" ");
    for (const token of memTokens) {
      if (queryTokens.has(token)) {
        score += 4;
      }
    }

    const ageDays = Math.max(
      0,
      (Date.now() - new Date(mem.updatedAt).getTime()) / (1000 * 60 * 60 * 24)
    );
    score += Math.max(0, 3 - ageDays * 0.15);

    return { mem, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.mem);
}

export function loadWatchlist(): string[] {
  if (typeof window === "undefined") return DEFAULT_WATCHLIST;
  try {
    const raw = window.localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return DEFAULT_WATCHLIST;
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_WATCHLIST;
  } catch {
    return DEFAULT_WATCHLIST;
  }
}

export function saveWatchlist(symbols: string[]): void {
  if (typeof window === "undefined") return;
  const cleaned = Array.from(
    new Set(
      symbols
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    )
  );
  window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(cleaned));
}

export function loadChatHistory(): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CHAT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatMessage[];
    return Array.isArray(parsed) ? parsed.slice(-50) : [];
  } catch {
    return [];
  }
}

export function saveChatHistory(messages: ChatMessage[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-50)));
}

export function clearChatHistory(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(CHAT_KEY);
}
