"use client";

import { useEffect, useMemo, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { collection, onSnapshot, query, orderBy, where, Timestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate, rangeOf } from "@/lib/format";
import { matchShop, EXPENSE_CATEGORIES, CAPEX_CATEGORIES, mergeCats } from "@/lib/constants";
import { downloadCsv } from "@/lib/csv";
import { buildReportPdf } from "@/lib/pdf";

const PERIODS = [
  ["today", "Today"],
  ["week", "This week"],
  ["lastWeek", "Last week"],
  ["last3w", "Last 3 weeks"],
  ["month", "This month"],
  ["2m", "Last 2 months"],
  ["3m", "Last 3 months"],
  ["6m", "Last 6 months"],
  ["thisYear", "This year"],
  ["lastYear", "Last year"],
  ["all", "All time"],
  ["custom", "Custom range…"],
];

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default function AllExpensesPanel({ shopId, defaultShopId, shops = [], settings = {} }) {
  const shopName = shops.find((s) => s.id === shopId)?.name || "All shops";
  const allCats = mergeCats([...EXPENSE_CATEGORIES, ...CAPEX_CATEGORIES], [
    ...(settings.expenseCategories || []),
    ...(settings.capexCategories || []),
  ]);

  const [opex, setOpex] = useState([]);
  const [capex, setCapex] = useState([]);

  const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [typeFilter, setTypeFilter] = useState("all"); // all | opex | capex
  const [catFilter, setCatFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [rangeStart, rangeEnd] = useMemo(() => {
    if (period === "custom") {
      const start = from ? new Date(from + "T00:00:00") : new Date(0);
      const end = to ? (() => { const d = new Date(to + "T00:00:00"); d.setDate(d.getDate() + 1); return d; })() : null;
      return [start, end];
    }
    return rangeOf(period);
  }, [period, from, to]);

  useEffect(() => {
    const clauses = [where("date", ">=", Timestamp.fromDate(rangeStart))];
    if (rangeEnd) clauses.push(where("date", "<", Timestamp.fromDate(rangeEnd)));
    const q = query(collection(db, "expenses"), ...clauses, orderBy("date", "desc"));
    return onSnapshot(q, (snap) => setOpex(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
  }, [rangeStart, rangeEnd]);

  useEffect(() => {
    return onSnapshot(collection(db, "capexAssets"), (snap) => setCapex(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
  }, []);

  const term = search.trim().toLowerCase();

  const opexRows = opex
    .filter((x) => !x.qty && matchShop(x.shopId, shopId, defaultShopId))
    .map((x) => ({
      id: "opex-" + x.id, kind: "opex", date: tsToDate(x.date),
      category: x.category || "Other", desc: x.description || "", amount: x.amount || 0,
    }));

  const capexRows = capex
    .filter((a) => matchShop(a.shopId, shopId, defaultShopId))
    .map((a) => ({
      id: "capex-" + a.id, kind: "capex", date: tsToDate(a.purchaseDate),
      category: a.category || "Other", desc: a.name || "", amount: a.cost || 0,
    }))
    .filter((r) => r.date && r.date >= rangeStart && (!rangeEnd || r.date < rangeEnd));

  const combined = [...opexRows, ...capexRows]
    .filter(
      (r) =>
        (typeFilter === "all" || r.kind === typeFilter) &&
        (catFilter === "all" || r.category === catFilter) &&
        (!term || r.desc.toLowerCase().includes(term))
    )
    .sort((a, b) => (b.date || 0) - (a.date || 0));

  const totalOpex = combined.filter((r) => r.kind === "opex").reduce((s, r) => s + r.amount, 0);
  const totalCapex = combined.filter((r) => r.kind === "capex").reduce((s, r) => s + r.amount, 0);
  const grandTotal = totalOpex + totalCapex;

  function exportCsv() {
    const rows = combined.map((r) => [
      r.date ? r.date.toLocaleDateString("en-IN") : "",
      r.kind === "opex" ? "OpEx" : "CapEx",
      r.category, r.desc, r.amount,
    ]);
    downloadCsv("all-expenses-" + period + "-" + todayStr() + ".csv", ["Date", "Type", "Category", "Description", "Amount"], rows);
  }

  function exportPdf() {
    const rows = combined.map((r) => [
      r.date ? r.date.toLocaleDateString("en-IN") : "",
      r.kind === "opex" ? "OpEx" : "CapEx",
      r.category, r.desc, inr(r.amount),
    ]);
    buildReportPdf({
      shopName,
      title: "All Expenses (OpEx + CapEx) Report",
      periodLabel: PERIODS.find(([id]) => id === period)?.[1] || period,
      totalsLines: [
        "Combined Total: " + inr(grandTotal) + "   ·   " + combined.length + " entries",
        "OpEx: " + inr(totalOpex) + "   CapEx: " + inr(totalCapex),
      ],
      columns: ["Date", "Type", "Category", "Description", "Amount"],
      rows,
      filename: "all-expenses-" + period + "-" + todayStr() + ".pdf",
    });
  }

  return (
    <div>
      <div className="summary-grid" style={{ marginBottom: 16 }}>
        <div className="card stat stat2" style={{ "--accent": "#16a34a", "--accent-bg": "#f0fdf4" }}>
          <span className="stat-icon">💳</span>
          <div className="k">OpEx</div>
          <div className="v">{inr(totalOpex)}</div>
        </div>
        <div className="card stat stat2" style={{ "--accent": "#dc2626", "--accent-bg": "#fef2f2" }}>
          <span className="stat-icon">🏗️</span>
          <div className="k">CapEx</div>
          <div className="v">{inr(totalCapex)}</div>
        </div>
        <div className="card stat stat2" style={{ "--accent": "#0f172a", "--accent-bg": "#f1f5f9" }}>
          <span className="stat-icon">Σ</span>
          <div className="k">Combined Total</div>
          <div className="v">{inr(grandTotal)}</div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="filter-bar">
          <div className="f">
            <label className="label">Period</label>
            <SearchableSelect
              value={period}
              options={PERIODS.map(([id, label]) => ({ value: id, label }))}
              onChange={setPeriod}
            />
          </div>
          {period === "custom" && (
            <>
              <div className="f">
                <label className="label">From</label>
                <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div className="f">
                <label className="label">To</label>
                <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            </>
          )}
          <div className="f">
            <label className="label">Type</label>
            <SearchableSelect
              value={typeFilter}
              options={[
                { value: "all", label: "All types" },
                { value: "opex", label: "💳 OpEx only" },
                { value: "capex", label: "🏗️ CapEx only" },
              ]}
              onChange={setTypeFilter}
            />
          </div>
          <div className="f">
            <label className="label">Category</label>
            <SearchableSelect
              value={catFilter}
              options={[{ value: "all", label: "All categories" }, ...allCats.map((c) => ({ value: c, label: c }))]}
              onChange={setCatFilter}
            />
          </div>
          <div className="f" style={{ maxWidth: 240 }}>
            <label className="label">Search</label>
            <input className="input" placeholder="🔍 Description…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="f row-actions" style={{ alignSelf: "flex-end", flex: "0 0 auto" }}>
            <button className="btn-small" style={{ padding: "10px 14px" }} onClick={exportCsv} disabled={combined.length === 0}>⬇ CSV</button>
            <button className="btn-small" style={{ padding: "10px 14px" }} onClick={exportPdf} disabled={combined.length === 0}>🖨️ PDF</button>
          </div>
        </div>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr><th>Date</th><th>Type</th><th>Category</th><th>Description</th><th>Amount</th></tr>
          </thead>
          <tbody>
            {combined.map((r) => (
              <tr key={r.id}>
                <td className="muted">{r.date ? r.date.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—"}</td>
                <td>
                  <span className={"pay-badge " + (r.kind === "opex" ? "cash" : "card")}>
                    {r.kind === "opex" ? "💳 OpEx" : "🏗️ CapEx"}
                  </span>
                </td>
                <td className="muted">{r.category}</td>
                <td style={{ fontWeight: 600 }}>{r.desc}</td>
                <td style={{ fontWeight: 700, color: r.kind === "opex" ? "var(--green)" : "var(--red)" }}>{inr(r.amount)}</td>
              </tr>
            ))}
            {combined.length === 0 && (
              <tr><td colSpan={5} className="muted">No expenses match your filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
