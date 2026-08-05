"use client";

// UI-only state for the Inventory panel — selection, sort, view, filters.
// The actual item data keeps living in Firestore (read via onSnapshot in
// InventoryPanel); this store only tracks how the person is currently
// looking at/interacting with that data, so it stays a plain client-side
// concern instead of something that needs its own backend.
import { create } from "zustand";
import { persist } from "zustand/middleware";

export const useInventoryStore = create(
  persist(
    (set, get) => ({
      // ---------- View (Grid/List) — persisted per spec §Interaction 1 ----------
      view: "grid", // "grid" | "list"
      setView: (view) => set({ view }),

      // ---------- Sort (List view column headers) — Feature 3 ----------
      // sortBy: null = default (status-priority) order, matching the spec's
      // "third click resets to default" behaviour — every header shows a
      // neutral ↕ until one is explicitly clicked.
      sortBy: null, // null | "name" | "stock" | "reorderPoint" | "status" | "expires"
      sortOrder: "asc", // "asc" | "desc"
      setSort: (column) =>
        set((s) => {
          if (s.sortBy !== column) return { sortBy: column, sortOrder: "asc" };
          if (s.sortOrder === "asc") return { sortOrder: "desc" };
          return { sortBy: null, sortOrder: "asc" };
        }),

      // ---------- Search & filters ----------
      search: "",
      setSearch: (search) => set({ search }),
      statusFilter: "all", // "all" | "critical" | "warning" | "expiring" | "healthy" | "starred"
      setStatusFilter: (statusFilter) => set({ statusFilter }),
      categoryFilter: "all",
      setCategoryFilter: (categoryFilter) => set({ categoryFilter }),

      // ---------- Bulk selection — Feature 1 ----------
      selectedIds: [],
      isSelected: (id) => get().selectedIds.includes(id),
      toggleSelect: (id) =>
        set((s) => ({
          selectedIds: s.selectedIds.includes(id)
            ? s.selectedIds.filter((x) => x !== id)
            : [...s.selectedIds, id],
        })),
      selectAll: (ids) => set({ selectedIds: ids }),
      clearSelection: () => set({ selectedIds: [] }),
    }),
    {
      name: "bizflow-inventory-ui",
      // Only the view preference is worth remembering between visits —
      // selection/search/sort resetting on reload is the least surprising
      // default.
      partialize: (s) => ({ view: s.view }),
    }
  )
);
