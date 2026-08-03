"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";
import { matchShop, normalizePayMethod } from "@/lib/constants";
import SearchableSelect from "@/components/SearchableSelect";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const RANGES = [
  ["7", "Last 7 days"],
  ["14", "Last 14 days"],
  ["30", "Last 30 days"],
  ["60", "Last 60 days"],
  ["90", "Last 90 days"],
  ["6m", "Last 6 months"],
  ["12m", "Last 12 months"],
  ["all", "All time"],
];

// Rich SVG line chart: gradient area, grid lines, ₹ axis, dots with tooltips
function LineChart({ labels, tips, series, height = 210 }) {
  const W = 640, H = height;
  const P = { l: 48, r: 12, t: 14, b: 24 };
  const max = Math.max(...series.flatMap((s) => s.values), 1);
  const n = labels.length;
  if (n === 0) return <p className="muted">No data.</p>;
  const x = (i) => P.l + (n === 1 ? (W - P.l - P.r) / 2 : (i * (W - P.l - P.r)) / (n - 1));
  const y = (v) => H - P.b - (v / max) * (H - P.t - P.b);
  const step = Math.max(1, Math.ceil(n / 12));
  const fmtAxis = (v) => (v >= 1000 ? Math.round(v / 100) / 10 + "k" : Math.round(v));
  return (
    <svg viewBox={"0 0 " + W + " " + H} style={{ width: "100%", height: "auto", display: "block" }}>
      <defs>
        {series.map((s, si) => (
          <linearGradient key={si} id={"lg-" + s.name + si} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={s.color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={s.color} stopOpacity="0.03" />
          </linearGradient>
        ))}
      </defs>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line x1={P.l} x2={W - P.r} y1={y(max * f)} y2={y(max * f)} stroke="#e5e7eb" strokeDasharray={f === 0 ? "" : "4 4"} />
          <text x={P.l - 6} y={y(max * f) + 4} textAnchor="end" fontSize="10" fill="#6b7280">
            ₹{fmtAxis(max * f)}
          </text>
        </g>
      ))}
      {series.map((s, si) => {
        const pts = s.values.map((v, i) => [x(i), y(v)]);
        const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
        const area = line + " L " + pts[pts.length - 1][0].toFixed(1) + " " + y(0) + " L " + pts[0][0].toFixed(1) + " " + y(0) + " Z";
        return (
          <g key={si}>
            <path d={area} fill={"url(#lg-" + s.name + si + ")"} />
            <path d={line} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            {pts.map((p, i) => (
              <circle key={i} cx={p[0]} cy={p[1]} r={n > 40 ? 2.2 : 3.4} fill="#fff" stroke={s.color} strokeWidth="2">
                <title>{tips[i] + " — " + s.name + ": " + inr(s.values[i])}</title>
              </circle>
            ))}
          </g>
        );
      })}
      {labels.map((l, i) =>
        i % step === 0 ? (
          <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="#6b7280">{l}</text>
        ) : null
      )}
    </svg>
  );
}

export default function AnalyticsPanel({ shops = [], defaultShopId }) {
  const [sales, setSales] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [shopFilter, setShopFilter] = useState("all");
  const [range, setRange] = useState("30");

  useEffect(() => {
    const u1 = onSnapshot(collection(db, "sales"), (snap) =>
      setSales(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(collection(db, "expenses"), (snap) =>
      setExpenses(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => { u1(); u2(); };
  }, []);

  const rangeLabel = RANGES.find(([id]) => id === range)?.[1] || "";

  const a = useMemo(() => {
    const eff = shopFilter === "all" ? null : shopFilter;
    const now = new Date();
    const isAll = range === "all";
    const isMonths = isAll || range.endsWith("m");
    const daysN = isMonths ? 0 : parseInt(range);
    const cutoff = isAll
      ? new Date(0)
      : isMonths
      ? new Date(now.getFullYear(), now.getMonth() - (parseInt(range) - 1), 1)
      : new Date(now.getFullYear(), now.getMonth(), now.getDate() - (daysN - 1));

    const days = [];
    const dayMap = {};
    if (!isMonths) {
      for (let i = daysN - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const rec = {
          key: d.toDateString(),
          label: d.getDate(),
          full: d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }),
          total: 0,
          orders: 0,
        };
        days.push(rec);
        dayMap[rec.key] = rec;
      }
    }

    const wd = Array(7).fill(0);
    const hours = Array(24).fill(0);
    let ordersR = 0, revR = 0, cashAll = 0, upiAll = 0, cardAll = 0, revAll = 0;
    const itemMap = {};
    const months = {};

    for (const s of sales) {
      if (!matchShop(s.shopId, eff, defaultShopId)) continue;
      const d = tsToDate(s.createdAt);
      if (!d) continue;
      const t = s.total || 0;
      revAll += t;
      const pm = normalizePayMethod(s.paymentMethod);
      if (pm === "UPI") upiAll += t;
      else if (pm === "Card") cardAll += t;
      else cashAll += t;

      const mk = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      if (!months[mk]) months[mk] = { sales: 0, expenses: 0 };
      months[mk].sales += t;

      if (d >= cutoff) {
        ordersR++;
        revR += t;
        hours[d.getHours()] += t;
        wd[d.getDay()] += t;
        if (!isMonths) {
          const rec = dayMap[d.toDateString()];
          if (rec) { rec.total += t; rec.orders++; }
        }
        for (const it of s.items || []) {
          const key = it.name + (it.variant ? " " + it.variant : "");
          if (!itemMap[key]) itemMap[key] = { qty: 0, revenue: 0 };
          itemMap[key].qty += it.qty;
          itemMap[key].revenue += it.price * it.qty;
        }
      }
    }

    for (const x of expenses) {
      if (!matchShop(x.shopId, eff, defaultShopId)) continue;
      const d = tsToDate(x.date || x.createdAt);
      if (!d) continue;
      const mk = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      if (!months[mk]) months[mk] = { sales: 0, expenses: 0 };
      months[mk].expenses += x.amount || 0;
    }

    // how many months to show
    let monthsN;
    if (isAll) {
      const keys = Object.keys(months).sort();
      if (keys.length === 0) monthsN = 6;
      else {
        const [fy, fm] = keys[0].split("-").map(Number);
        monthsN = Math.min(36, (now.getFullYear() - fy) * 12 + (now.getMonth() + 1 - fm) + 1);
      }
    } else {
      monthsN = isMonths ? parseInt(range) : 6;
    }

    const monthList = [];
    for (let i = monthsN - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mk = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      monthList.push({
        label: d.toLocaleDateString("en-IN", { month: "short", year: monthsN > 6 ? "2-digit" : undefined }),
        sales: months[mk] ? months[mk].sales : 0,
        expenses: months[mk] ? months[mk].expenses : 0,
      });
    }

    const bestDay = days.length ? [...days].sort((x, y) => y.total - x.total)[0] : null;
    const bestMonth = [...monthList].sort((x, y) => y.sales - x.sales)[0];
    const top = Object.entries(itemMap).sort((x, y) => y[1].revenue - x[1].revenue).slice(0, 10);
    let peakHour = 0;
    for (let h = 0; h < 24; h++) if (hours[h] > hours[peakHour]) peakHour = h;

    return { isMonths, days, wd, hours, monthList, ordersR, revR, cashAll, upiAll, cardAll, revAll, bestDay, bestMonth, top, peakHour };
  }, [sales, expenses, shopFilter, range, defaultShopId]);

  const maxWd = Math.max(...a.wd, 1);
  const hourRange = a.hours.map((v, h) => ({ h, v })).slice(6, 24);
  const maxHour = Math.max(...hourRange.map((x) => x.v), 1);
  const maxMonth = Math.max(...a.monthList.map((m) => Math.max(m.sales, m.expenses)), 1);
  const paySum = a.cashAll + a.upiAll + a.cardAll || 1;
  const fmtHour = (h) => (h === 0 ? "12 am" : h < 12 ? h + " am" : h === 12 ? "12 pm" : (h - 12) + " pm");

  return (
    <div>
      <div className="row" style={{ marginBottom: 16 }}>
        {shops.length > 0 && (
          <SearchableSelect
            className="analytics-select"
            value={shopFilter}
            options={[{ value: "all", label: "All shops" }, ...shops.map((sh) => ({ value: sh.id, label: sh.name }))]}
            onChange={setShopFilter}
          />
        )}
        <SearchableSelect
          className="analytics-select"
          value={range}
          options={RANGES.map(([id, label]) => ({ value: id, label }))}
          onChange={setRange}
        />
      </div>

      <div className="stat-grid">
        <div className="card stat">
          <div className="k">{rangeLabel}</div>
          <div className="v green">{inr(a.revR)}</div>
          <div className="muted">{a.ordersR} orders</div>
        </div>
        <div className="card stat">
          <div className="k">Avg order value</div>
          <div className="v">{inr(a.ordersR ? a.revR / a.ordersR : 0)}</div>
        </div>
        <div className="card stat">
          <div className="k">{a.isMonths ? "Best month" : "Best day"}</div>
          <div className="v">{inr(a.isMonths ? a.bestMonth?.sales || 0 : a.bestDay?.total || 0)}</div>
          <div className="muted">{a.isMonths ? a.bestMonth?.label : a.bestDay?.full}</div>
        </div>
        <div className="card stat">
          <div className="k">Peak hour</div>
          <div className="v">{fmtHour(a.peakHour)}</div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <p className="section-title" style={{ marginTop: 0 }}>
          {a.isMonths ? "Monthly trend — sales vs expenses" : "Daily sales trend — " + rangeLabel.toLowerCase()}
        </p>
        {a.isMonths ? (
          <>
            <LineChart
              labels={a.monthList.map((m) => m.label)}
              tips={a.monthList.map((m) => m.label)}
              series={[
                { name: "Sales", color: "#0f766e", values: a.monthList.map((m) => m.sales) },
                { name: "Expenses", color: "#ef4444", values: a.monthList.map((m) => m.expenses) },
              ]}
            />
            <p className="muted" style={{ marginTop: 6 }}>
              <span style={{ color: "#0f766e", fontWeight: 700 }}>●</span> Sales&nbsp;&nbsp;
              <span style={{ color: "#ef4444", fontWeight: 700 }}>●</span> Expenses — hover any point for values
            </p>
          </>
        ) : (
          <>
            <LineChart
              labels={a.days.map((d) => d.label)}
              tips={a.days.map((d) => d.full)}
              series={[{ name: "Sales", color: "#0f766e", values: a.days.map((d) => d.total) }]}
            />
            <p className="muted" style={{ marginTop: 6 }}>Hover any point for that day&apos;s total.</p>
          </>
        )}
      </div>

      <div className="pos-layout" style={{ marginBottom: 16 }}>
        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>Sales by weekday ({rangeLabel.toLowerCase()})</p>
          <div className="chart-row" style={{ height: 110 }}>
            {a.wd.map((v, i) => (
              <div key={i} className="cbar" title={WD[i] + ": " + inr(v)} style={{ height: Math.max(2, (v / maxWd) * 100) + "%" }} />
            ))}
          </div>
          <div className="chart-x">{WD.map((w) => <span key={w}>{w}</span>)}</div>
        </div>

        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>Payment split (all time)</p>
          <div className="split-bar">
            <div className="split-cash" style={{ width: Math.max(8, (a.cashAll / paySum) * 100) + "%" }}>
              💵 {Math.round((a.cashAll / paySum) * 100)}%
            </div>
            <div className="split-upi" style={{ width: Math.max(8, (a.upiAll / paySum) * 100) + "%" }}>
              📱 {Math.round((a.upiAll / paySum) * 100)}%
            </div>
            <div className="split-card" style={{ width: Math.max(8, (a.cardAll / paySum) * 100) + "%" }}>
              💳 {Math.round((a.cardAll / paySum) * 100)}%
            </div>
          </div>
          <p className="muted" style={{ marginTop: 10 }}>
            Cash {inr(a.cashAll)} · UPI {inr(a.upiAll)} · Card {inr(a.cardAll)} · Lifetime sales {inr(a.revAll)}
          </p>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <p className="section-title" style={{ marginTop: 0 }}>Busy hours — revenue by time of day ({rangeLabel.toLowerCase()})</p>
        <div className="chart-row" style={{ height: 100 }}>
          {hourRange.map(({ h, v }) => (
            <div key={h} className="cbar" title={fmtHour(h) + ": " + inr(v)} style={{ height: Math.max(2, (v / maxHour) * 100) + "%" }} />
          ))}
        </div>
        <div className="chart-x">
          {hourRange.map(({ h }) => <span key={h}>{h % 3 === 0 ? fmtHour(h).replace(" ", "") : ""}</span>)}
        </div>
      </div>

      <div className="pos-layout">
        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>Monthly — sales vs expenses (green = sales, red = expenses)</p>
          {a.monthList.map((m) => (
            <div className="mrow" key={m.label}>
              <span className="muted" style={{ fontWeight: 700 }}>{m.label}</span>
              <div>
                <div className="mbar sales" style={{ width: Math.max(2, (m.sales / maxMonth) * 100) + "%" }} title={"Sales " + inr(m.sales)} />
                <div className="mbar exp" style={{ width: Math.max(2, (m.expenses / maxMonth) * 100) + "%" }} title={"Expenses " + inr(m.expenses)} />
              </div>
              <span style={{ fontWeight: 700, color: m.sales - m.expenses >= 0 ? "var(--green)" : "var(--red)" }}>
                {inr(m.sales - m.expenses)}
              </span>
            </div>
          ))}
        </div>

        <div className="card" style={{ overflowX: "auto" }}>
          <p className="section-title" style={{ marginTop: 0 }}>Top 10 items ({rangeLabel.toLowerCase()})</p>
          <table className="table">
            <thead><tr><th>Item</th><th>Qty</th><th>Revenue</th></tr></thead>
            <tbody>
              {a.top.map(([name, v], i) => (
                <tr key={name}>
                  <td style={{ fontWeight: 600 }}><span className="rank">{i + 1}.</span>{name}</td>
                  <td>{v.qty}</td>
                  <td>{inr(v.revenue)}</td>
                </tr>
              ))}
              {a.top.length === 0 && <tr><td colSpan={3} className="muted">No sales in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
