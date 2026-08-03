"use client";

import { useEffect, useMemo, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import {
  collection, onSnapshot, query, orderBy, where,
  deleteDoc, doc, Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";
import { matchShop, normalizePayMethod } from "@/lib/constants";
import { downloadCsv } from "@/lib/csv";
import { buildReportPdf } from "@/lib/pdf";
import { confirmDialog } from "@/lib/confirmDialog";

const RANGE_OPTIONS = [
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["week", "This week"],
  ["month", "This month"],
  ["custom", "Custom range"],
];
const PAGE_SIZES = [20, 50];

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function dateRangeFor(mode, customFrom, customTo) {
  const now = new Date();
  if (mode === "yesterday") {
    const end = startOfDay(now);
    const start = new Date(end);
    start.setDate(start.getDate() - 1);
    return [start, end];
  }
  if (mode === "week") {
    const day = now.getDay(); // 0 Sun .. 6 Sat
    const diffToMonday = day === 0 ? 6 : day - 1;
    const start = startOfDay(now);
    start.setDate(start.getDate() - diffToMonday);
    const end = startOfDay(now);
    end.setDate(end.getDate() + 1);
    return [start, end];
  }
  if (mode === "month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return [start, end];
  }
  if (mode === "custom") {
    const start = customFrom ? new Date(customFrom + "T00:00:00") : startOfDay(now);
    const endBase = customTo ? new Date(customTo + "T00:00:00") : start;
    const end = new Date(endBase);
    end.setDate(end.getDate() + 1);
    return [start, end];
  }
  // today
  const start = startOfDay(now);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return [start, end];
}

export default function SalesHistoryPanel({ role, shopId, defaultShopId, shops = [], settings = {}, onEdit }) {
  const canSeeTotals = role === "owner" || settings.shopkeeperSeesTotals === true;
  const shopName = shops.find((s) => s.id === shopId)?.name || "All shops";

  const [rangeMode, setRangeMode] = useState("today");
  const [customFrom, setCustomFrom] = useState(todayStr());
  const [customTo, setCustomTo] = useState(todayStr());
  const [payFilter, setPayFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);
  const [sales, setSales] = useState([]);

  useEffect(() => {
    const [start, end] = dateRangeFor(rangeMode, customFrom, customTo);
    // Firestore has no offset+limit combo that plays well with client-side
    // filtering, so we pull the whole date range and paginate in the browser.
    const q = query(
      collection(db, "sales"),
      where("createdAt", ">=", Timestamp.fromDate(start)),
      where("createdAt", "<", Timestamp.fromDate(end)),
      orderBy("createdAt", "desc")
    );
    return onSnapshot(q, (snap) =>
      setSales(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, [rangeMode, customFrom, customTo]);

  // Reset to page 1 whenever a filter changes.
  useEffect(() => {
    setPage(1);
  }, [rangeMode, customFrom, customTo, payFilter, search, pageSize]);

  const mine = sales.filter((s) => matchShop(s.shopId, shopId, defaultShopId));

  const term = search.trim().toLowerCase();
  const filtered = mine.filter((s) => {
    if (payFilter !== "all" && normalizePayMethod(s.paymentMethod) !== payFilter) return false;
    if (term) {
      const text = (s.items || [])
        .map((it) => it.name + " " + (it.variant || "") + " " + (it.category || ""))
        .join(" ")
        .toLowerCase();
      if (!text.includes(term)) return false;
    }
    return true;
  });

  const stats = useMemo(() => {
    let totalSales = 0, cash = 0, upi = 0, card = 0;
    for (const s of filtered) {
      const t = s.total || 0;
      totalSales += t;
      const pm = normalizePayMethod(s.paymentMethod);
      if (pm === "UPI") upi += t;
      else if (pm === "Card") card += t;
      else cash += t;
    }
    return { totalSales, cash, upi, card, orders: filtered.length };
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  async function removeSale(sale) {
    if (await confirmDialog(`Delete this sale of ${inr(sale.total)}?`, { title: "Delete sale?", confirmText: "Delete", danger: true })) {
      await deleteDoc(doc(db, "sales", sale.id));
    }
  }

  function exportCsv() {
    const rows = filtered.map((s) => {
      const d = tsToDate(s.createdAt);
      return [
        d ? d.toLocaleDateString("en-IN") : "",
        d ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "",
        (s.items || []).map((it) => it.name + (it.variant ? " " + it.variant : "") + " x" + it.qty).join("; "),
        normalizePayMethod(s.paymentMethod),
        s.total || 0,
      ];
    });
    downloadCsv(
      "sales-history-" + rangeMode + "-" + todayStr() + ".csv",
      ["Date", "Time", "Items", "Payment", "Total"],
      rows
    );
  }

  function exportPdf() {
    const rows = filtered.map((s) => {
      const d = tsToDate(s.createdAt);
      return [
        d ? d.toLocaleDateString("en-IN") : "",
        d ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "",
        (s.items || []).map((it) => it.name + (it.variant ? " " + it.variant : "") + " x" + it.qty).join(", "),
        normalizePayMethod(s.paymentMethod),
        inr(s.total || 0),
      ];
    });
    buildReportPdf({
      shopName,
      title: "Sales Report",
      periodLabel: RANGE_OPTIONS.find(([id]) => id === rangeMode)?.[1] || rangeMode,
      totalsLines: [
        "Total Sales: " + inr(stats.totalSales) + "   ·   " + stats.orders + " order" + (stats.orders === 1 ? "" : "s"),
        "Cash: " + inr(stats.cash) + "   UPI: " + inr(stats.upi) + "   Card: " + inr(stats.card),
      ],
      columns: ["Date", "Time", "Items", "Payment", "Total"],
      rows,
      filename: "sales-report-" + rangeMode + "-" + todayStr() + ".pdf",
    });
  }

  return (
    <div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="filter-bar">
          <div className="f">
            <label className="label">Date range</label>
            <SearchableSelect
              value={rangeMode}
              options={RANGE_OPTIONS.map(([id, label]) => ({ value: id, label }))}
              onChange={setRangeMode}
            />
          </div>
          {rangeMode === "custom" && (
            <>
              <div className="f">
                <label className="label">From</label>
                <input className="input" type="date" value={customFrom} max={todayStr()} onChange={(e) => setCustomFrom(e.target.value)} />
              </div>
              <div className="f">
                <label className="label">To</label>
                <input className="input" type="date" value={customTo} max={todayStr()} onChange={(e) => setCustomTo(e.target.value)} />
              </div>
            </>
          )}
          <div className="f">
            <label className="label">Payment</label>
            <SearchableSelect
              value={payFilter}
              options={[
                { value: "all", label: "All payments" },
                { value: "Cash", label: "💵 Cash only" },
                { value: "UPI", label: "📱 UPI only" },
                { value: "Card", label: "💳 Card only" },
              ]}
              onChange={setPayFilter}
            />
          </div>
          <div className="f" style={{ maxWidth: 260 }}>
            <label className="label">Search item</label>
            <input
              className="input"
              placeholder="🔍 Item name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="f" style={{ maxWidth: 130 }}>
            <label className="label">Rows / page</label>
            <SearchableSelect
              value={pageSize}
              options={PAGE_SIZES.map((n) => ({ value: n, label: `${n} / page` }))}
              onChange={setPageSize}
            />
          </div>
          {canSeeTotals && (
            <div className="f row-actions" style={{ alignSelf: "flex-end", flex: "0 0 auto" }}>
              <button className="btn-small" style={{ padding: "10px 14px" }} onClick={exportCsv} disabled={filtered.length === 0}>
                ⬇ CSV
              </button>
              <button className="btn-small" style={{ padding: "10px 14px" }} onClick={exportPdf} disabled={filtered.length === 0}>
                🖨️ PDF
              </button>
            </div>
          )}
        </div>
      </div>

      {canSeeTotals && (
        <div className="stat-grid" style={{ marginBottom: 16 }}>
          <div className="card stat">
            <div className="k">Total sales</div>
            <div className="v green">{inr(stats.totalSales)}</div>
            <div className="muted">{stats.orders} orders</div>
          </div>
          <div className="card stat">
            <div className="k">💵 Cash</div>
            <div className="v">{inr(stats.cash)}</div>
          </div>
          <div className="card stat">
            <div className="k">📱 UPI</div>
            <div className="v">{inr(stats.upi)}</div>
          </div>
          <div className="card stat">
            <div className="k">💳 Card</div>
            <div className="v">{inr(stats.card)}</div>
          </div>
        </div>
      )}

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table table-cards">
          <thead>
            <tr><th>Date</th><th>Time</th><th>Items</th><th>Payment</th><th>Total</th><th></th></tr>
          </thead>
          <tbody>
            {pageRows.map((s) => {
              const d = tsToDate(s.createdAt);
              const pm = normalizePayMethod(s.paymentMethod);
              const cls = pm === "Cash" ? "cash" : pm === "Card" ? "card" : "upi";
              return (
                <tr key={s.id}>
                  <td className="muted" data-label="Date">{d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—"}</td>
                  <td className="muted" data-label="Time">
                    {d ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—"}
                  </td>
                  <td data-label="" className="tc-title" style={{ fontWeight: 600 }}>
                    {(s.items || [])
                      .map((it) => it.name + (it.variant ? " " + it.variant : "") + " ×" + it.qty)
                      .join(", ")}
                  </td>
                  <td data-label="Payment"><span className={"pay-badge " + cls}>{pm}</span></td>
                  <td style={{ fontWeight: 700 }} data-label="Total">{inr(s.total)}</td>
                  <td style={{ whiteSpace: "nowrap" }} className="tc-actions" data-label="">
                    <div className="row-actions">
                      <button className="btn-small" onClick={() => onEdit && onEdit(s)}>Edit</button>
                      <button className="btn-ghost" onClick={() => removeSale(s)}>Delete</button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {pageRows.length === 0 && (
              <tr><td colSpan={6} className="muted">No sales match.</td></tr>
            )}
          </tbody>
        </table>

        <div className="pagination">
          <span className="muted">{filtered.length} order{filtered.length === 1 ? "" : "s"} total</span>
          <button className="btn-small" disabled={safePage <= 1} onClick={() => setPage((p) => p - 1)}>← Prev</button>
          <span className="muted">Page {safePage} of {totalPages}</span>
          <button className="btn-small" disabled={safePage >= totalPages} onClick={() => setPage((p) => p + 1)}>Next →</button>
        </div>
      </div>
    </div>
  );
}
