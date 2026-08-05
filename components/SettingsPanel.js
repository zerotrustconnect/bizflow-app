"use client";

import { useEffect, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import {
  collection, addDoc, updateDoc, deleteDoc, doc, setDoc, serverTimestamp,
} from "firebase/firestore";
import { db, auth } from "@/lib/firebase";
import { fileToResizedDataUrl } from "@/lib/image";
import BackupPanel from "@/components/BackupPanel";
import { confirmDialog } from "@/lib/confirmDialog";
import { promptDialog } from "@/lib/promptDialog";
import MyShopPanel, { ShopDetailsModal } from "@/components/MyShopPanel";
import pkg from "@/package.json";

const TABS = [
  { id: "general", label: "General" },
  { id: "business", label: "Business" },
  { id: "payments", label: "Payments" },
  { id: "customer", label: "Customer" },
  { id: "users", label: "Users" },
  { id: "backup", label: "Backup" },
  { id: "shops", label: "Shops" },
];

export default function SettingsPanel({ settings, shops, shopId, defaultShopId, userEmail, isSuper = false }) {
  const [tab, setTab] = useState("general");
  const [shopName, setShopName] = useState("");
  const [editingShop, setEditingShop] = useState(null); // shop object being edited, or null
  const [owners, setOwners] = useState((settings.ownerEmails || [userEmail]).join(", "));
  const [savedMsg, setSavedMsg] = useState("");
  const [users, setUsers] = useState(null); // null = loading, [] = loaded
  const [usersError, setUsersError] = useState("");
  const [nuEmail, setNuEmail] = useState("");
  const [nuPassword, setNuPassword] = useState("");
  const [nuBusy, setNuBusy] = useState(false);
  const [nuRole, setNuRole] = useState("shopkeeper");

  async function api(method, body) {
    const token = await auth.currentUser.getIdToken();
    const res = await fetch("/api/users", {
      method,
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  async function loadUsers() {
    setUsersError("");
    try {
      const data = await api("GET");
      setUsers(data.users);
    } catch (e) {
      setUsers([]);
      setUsersError(e.message);
    }
  }

  useEffect(() => {
    loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createUser(e) {
    e.preventDefault();
    if (!nuEmail.trim() || !nuPassword) return;
    setNuBusy(true);
    try {
      await api("POST", { action: "create", email: nuEmail.trim(), password: nuPassword, role: nuRole });
      setNuEmail(""); setNuPassword(""); setNuRole("shopkeeper");
      await loadUsers();
    } catch (err) {
      alert(err.message);
    }
    setNuBusy(false);
  }

  async function setUserRole(u, role) {
    try {
      await api("POST", { action: "setRole", uid: u.uid, role });
      await loadUsers();
    } catch (err) {
      alert(err.message);
    }
  }

  async function userAction(u, action) {
    let password;
    if (action === "reset") {
      password = await promptDialog("New password for " + u.email + " (min 6 characters):", { title: "Reset password" });
      if (!password) return;
    }
    if (
      action === "delete" &&
      !(await confirmDialog("Delete login " + u.email + "? This cannot be undone.", { title: "Delete login?", confirmText: "Delete", danger: true }))
    ) return;
    if (
      action === "disable" &&
      !(await confirmDialog("Disable " + u.email + "? They will not be able to sign in.", { title: "Disable login?", confirmText: "Disable", danger: true }))
    ) return;
    try {
      await api("POST", { action, uid: u.uid, password });
      await loadUsers();
      if (action === "reset") alert("Password updated.");
    } catch (err) {
      alert(err.message);
    }
  }

  async function saveSetting(patch) {
    await setDoc(doc(db, "settings", "app"), patch, { merge: true });
    setSavedMsg("Saved!");
    setTimeout(() => setSavedMsg(""), 2000);
  }

  async function addShop(e) {
    e.preventDefault();
    if (!shopName.trim()) return;
    await addDoc(collection(db, "shops"), {
      name: shopName.trim(),
      createdAt: serverTimestamp(),
    });
    setShopName("");
  }

  async function onPickLogo(e, s) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const url = await fileToResizedDataUrl(file, 300, 0.8);
      await updateDoc(doc(db, "shops", s.id), { logo: url });
    } catch (err) {
      alert(err.message || "Could not process logo.");
    }
  }

  async function removeLogo(s) {
    await updateDoc(doc(db, "shops", s.id), { logo: "" });
  }

  async function renameShop(s) {
    const next = await promptDialog("New name for this shop:", { title: "Rename shop", defaultValue: s.name });
    if (!next || !next.trim()) return;
    await updateDoc(doc(db, "shops", s.id), { name: next.trim() });
  }

  async function removeShop(s) {
    if (
      await confirmDialog(
        `Delete shop "${s.name}"? Its items/sales stay in the database but will fall back to the first shop.`,
        { title: "Delete shop?", confirmText: "Delete", danger: true }
      )
    ) {
      await deleteDoc(doc(db, "shops", s.id));
    }
  }

  const currentShop = shops.find((s) => s.id === shopId) || null;

  return (
    <div>
      <div className="subtabs">
        {TABS.map((t) => (
          <button key={t.id} className={"subtab" + (tab === t.id ? " active" : "")} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "general" && (
        currentShop ? (
          <>
            <div className="card" style={{ marginBottom: 16 }}>
              <p className="section-title" style={{ marginTop: 0 }}>Shop information</p>
              <div className="shop-detail-row">
                <span className="shop-detail-label">Business Name</span>
                <span className="shop-detail-value">{currentShop.name || "—"}</span>
              </div>
              <div className="shop-detail-row">
                <span className="shop-detail-label">Owner</span>
                <span className="shop-detail-value">{currentShop.ownerName || "—"}</span>
              </div>
              <div className="shop-detail-row">
                <span className="shop-detail-label">Mobile</span>
                <span className="shop-detail-value">{currentShop.mobile || "—"}</span>
              </div>
              <div className="shop-detail-row">
                <span className="shop-detail-label">Business Type</span>
                <span className="shop-detail-value">{currentShop.businessType || "—"}</span>
              </div>
            </div>
            <div className="card">
              <p className="section-title" style={{ marginTop: 0 }}>Quick actions</p>
              <div className="row-actions">
                <button className="btn" onClick={() => setEditingShop(currentShop)}>✏️ Edit Shop Details</button>
                <label className="btn-small" style={{ cursor: "pointer" }}>
                  🖼️ Change Logo
                  <input type="file" accept="image/*" hidden onChange={(e) => onPickLogo(e, currentShop)} />
                </label>
              </div>
            </div>
            <p className="muted" style={{ textAlign: "center", marginTop: 24 }}>BizFlowApp v{pkg.version}</p>
          </>
        ) : (
          <MyShopPanel shopId={shopId} shops={shops} />
        )
      )}

      {tab === "business" && (
        <MyShopPanel shopId={shopId} shops={shops} />
      )}

      {tab === "payments" && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <p className="section-title" style={{ marginTop: 0 }}>Self-order payments</p>
            <p className="muted" style={{ marginTop: 0 }}>
              The Self Order page can offer up to three ways to pay: <b>💵 Pay at counter</b>,{" "}
              <b>📱 UPI QR</b> (your own QR, set below), and <b>⚡ Razorpay</b> (checkout with UPI, cards,
              netbanking, wallets). Customers pick whichever is shown.
            </p>

            <p className="label" style={{ marginBottom: 4 }}>📱 UPI QR</p>
            <div className="row">
              <div style={{ minWidth: 240 }}>
                <label className="label">UPI ID (e.g. yourshop@okhdfcbank)</label>
                <input
                  className="input"
                  defaultValue={settings.upiId || ""}
                  onBlur={(e) => saveSetting({ upiId: e.target.value.trim() })}
                  placeholder="yourname@upi"
                />
              </div>
              <div style={{ minWidth: 220 }}>
                <label className="label">Payee name shown in UPI apps</label>
                <input
                  className="input"
                  defaultValue={settings.upiName || ""}
                  onBlur={(e) => saveSetting({ upiName: e.target.value.trim() })}
                  placeholder="Juice & Chaat Junction"
                />
              </div>
            </div>
            <p className="muted" style={{ marginTop: 8 }}>
              When set, the &quot;UPI QR&quot; option shows a QR code for the exact order amount. Make sure
              this is a real, currently-registered UPI ID from your GPay/PhonePe/bank app — a wrong or
              inactive ID shows &quot;no payment account registered&quot; when scanned. Leave empty to hide
              this option. Changes save when you click outside the field.
            </p>

            <p className="label" style={{ marginBottom: 4, marginTop: 16 }}>⚡ Razorpay</p>
            <p className="muted" style={{ marginTop: 0 }}>
              This is configured with two server keys — not here in Settings, for security. Add them to your
              deployment&apos;s environment variables (same place as <code>FIREBASE_SERVICE_ACCOUNT</code>):
            </p>
            <ul className="muted" style={{ marginTop: 0, paddingLeft: 18 }}>
              <li><code>RAZORPAY_KEY_ID</code> — your Razorpay Key ID</li>
              <li><code>RAZORPAY_KEY_SECRET</code> — your Razorpay Key Secret</li>
            </ul>
            <p className="muted" style={{ marginBottom: 0 }}>
              Get these from the Razorpay Dashboard → Settings → API Keys. If they&apos;re missing, that
              option fails gracefully and the customer is told to pay at the counter instead.
            </p>
          </div>

          {isSuper && (
            <div className="card">
              <p className="section-title" style={{ marginTop: 0 }}>Plan</p>
              <label className="label">Feature tier for this app</label>
              <SearchableSelect
                className="settings-select-sm"
                value={settings.planTier === "basic" ? "basic" : "full"}
                options={[
                  { value: "full", label: "Full — includes CapEx/OpEx" },
                  { value: "basic", label: "Basic — Expenses only" },
                ]}
                onChange={(v) => saveSetting({ planTier: v })}
              />
              <p className="muted" style={{ marginTop: 8 }}>
                Basic hides the CapEx/OpEx split under Expenses; everything else stays the same. Switching is instant, no redeploy.
              </p>
            </div>
          )}
        </>
      )}

      {tab === "customer" && (
        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>Customer menu display</p>
          <div className="switch-row">
            <input
              id="qty-toggle"
              type="checkbox"
              checked={settings.showQuantityOnMenu === true}
              onChange={(e) => saveSetting({ showQuantityOnMenu: e.target.checked })}
            />
            <label htmlFor="qty-toggle">
              Show quantity column (250 ml, 1 L…) on the customer menu screen
            </label>
          </div>
          <p className="muted">When off, customers only see item name and price. Quantity is always visible to you in the admin.</p>
          <div className="switch-row" style={{ borderTop: "1px solid var(--line)", marginTop: 8, paddingTop: 14 }}>
            <input
              id="sk-totals-toggle"
              type="checkbox"
              checked={settings.shopkeeperSeesTotals === true}
              onChange={(e) => saveSetting({ shopkeeperSeesTotals: e.target.checked })}
            />
            <label htmlFor="sk-totals-toggle">
              Allow shopkeeper to see the day&apos;s sales list and totals (Cash / GPay / Total)
            </label>
          </div>
          <p className="muted">When off, the shopkeeper can only record sales — the day&apos;s totals and order list stay hidden from them. Owners always see everything.</p>
        </div>
      )}

      {tab === "users" && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <p className="section-title" style={{ marginTop: 0 }}>Login accounts</p>
            <form onSubmit={createUser} className="row" style={{ marginBottom: 12 }}>
              <input
                className="input"
                style={{ maxWidth: 260 }}
                type="email"
                placeholder="new-login@yourshop.com"
                value={nuEmail}
                onChange={(e) => setNuEmail(e.target.value)}
                required
              />
              <input
                className="input"
                style={{ maxWidth: 200 }}
                type="text"
                placeholder="Password (min 6 chars)"
                value={nuPassword}
                onChange={(e) => setNuPassword(e.target.value)}
                required
              />
              <SearchableSelect
                className="settings-select-sm"
                value={nuRole}
                options={[
                  { value: "shopkeeper", label: "Shopkeeper" },
                  { value: "owner", label: "Owner" },
                ]}
                onChange={setNuRole}
              />
              <button className="btn" disabled={nuBusy}>{nuBusy ? "Creating…" : "Create login"}</button>
            </form>
            {usersError && (
              <p className="error">
                {usersError}
                {usersError.includes("FIREBASE_SERVICE_ACCOUNT") || usersError.includes("Request failed")
                  ? " — check the FIREBASE_SERVICE_ACCOUNT setup (see README)."
                  : ""}
              </p>
            )}
            {users === null && !usersError && <p className="muted">Loading accounts…</p>}
            {users && users.length > 0 && (
              <div style={{ overflowX: "auto" }}>
              <table className="table table-cards">
                <thead>
                  <tr><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const isOwner = (settings.ownerEmails || [])
                      .map((e) => String(e).toLowerCase().trim())
                      .includes((u.email || "").toLowerCase());
                    return (
                      <tr key={u.uid}>
                        <td style={{ fontWeight: 600 }} data-label="" className="tc-title">{u.email}</td>
                        <td data-label="Role">
                          <span className={"role-chip" + (isOwner ? " owner" : "")} style={{ color: isOwner ? undefined : "#475569" }}>
                            {isOwner ? "Owner" : "Shopkeeper"}
                          </span>
                        </td>
                        <td data-label="Status">
                          <span className={"badge" + (u.disabled ? " off" : "")}>
                            {u.disabled ? "Disabled" : "Active"}
                          </span>
                        </td>
                        <td className="muted" data-label="Last sign-in">{u.lastSignIn ? new Date(u.lastSignIn).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Never"}</td>
                        <td style={{ whiteSpace: "nowrap" }} className="tc-actions" data-label="">
                          {isOwner && !isSuper && (u.email || "").toLowerCase() !== (userEmail || "").toLowerCase() ? (
                            <span className="muted">—</span>
                          ) : (
                            <div className="row-actions">
                              {isSuper && (
                                <button className="btn-small" onClick={() => setUserRole(u, isOwner ? "shopkeeper" : "owner")}>
                                  {isOwner ? "Make Shopkeeper" : "Make Owner"}
                                </button>
                              )}
                              <button className="btn-small" onClick={() => userAction(u, "reset")}>Reset password</button>
                              <button className="btn-small" onClick={() => userAction(u, u.disabled ? "enable" : "disable")}>
                                {u.disabled ? "Enable" : "Disable"}
                              </button>
                              <button className="btn-ghost" onClick={() => userAction(u, "delete")}>Delete</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            )}
            <p className="muted" style={{ marginTop: 8 }}>
              Create shopkeeper logins here and share the email + password with your staff.
              Add an email to the Owner list below to give it owner powers.
            </p>
          </div>

          {isSuper && (
            <div className="card">
              <p className="section-title" style={{ marginTop: 0 }}>Owner accounts</p>
              <label className="label">Owner email addresses (comma separated). Every other login is a Shopkeeper.</label>
              <div className="row">
                <input className="input" style={{ maxWidth: 480 }} value={owners} onChange={(e) => setOwners(e.target.value)} />
                <button
                  className="btn"
                  onClick={async () => {
                    const list = owners.split(",").map((s) => s.trim()).filter(Boolean);
                    const me = (userEmail || "").toLowerCase();
                    if (!list.map((e) => e.toLowerCase()).includes(me)) {
                      const ok = await confirmDialog(
                        "Warning: your own email (" + userEmail + ") is NOT in this list. You will lose owner access. Continue anyway?",
                        { title: "Remove yourself as owner?", confirmText: "Continue anyway", danger: true }
                      );
                      if (!ok) return;
                    }
                    saveSetting({ ownerEmails: list });
                  }}
                >
                  Save
                </button>
                {savedMsg && <span style={{ color: "var(--green)", fontWeight: 700 }}>{savedMsg}</span>}
              </div>
              <p className="muted" style={{ marginTop: 8 }}>
                Emails on this list get Owner powers (backdating, settings, shopkeeper accounts). Everyone else is a Shopkeeper.
              </p>
            </div>
          )}
        </>
      )}

      {tab === "backup" && <BackupPanel />}

      {tab === "shops" && (
        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>Shops</p>
          <form onSubmit={addShop} className="row" style={{ marginBottom: 12 }}>
            <input
              className="input"
              style={{ maxWidth: 300 }}
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="Shop name, e.g. Main Road Branch"
            />
            <button className="btn">Add shop</button>
          </form>
          <div style={{ overflowX: "auto" }}>
          <table className="table table-cards">
            <thead><tr><th>Shop</th><th></th></tr></thead>
            <tbody>
              {shops.map((s, i) => (
                <tr key={s.id}>
                  <td style={{ fontWeight: 600 }} data-label="" className="tc-title">
                    <div className="row" style={{ gap: 10 }}>
                      {s.logo && <img className="admin-thumb" src={s.logo} alt="logo" />}
                      <span>{s.name} {i === 0 && <span className="badge">default</span>}</span>
                    </div>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }} className="tc-actions" data-label="">
                    <div className="row-actions">
                      <label className="btn-small" style={{ cursor: "pointer" }}>
                        {s.logo ? "🖼️ Change logo" : "🖼️ Upload logo"}
                        <input type="file" accept="image/*" hidden onChange={(e) => onPickLogo(e, s)} />
                      </label>
                      {s.logo && <button className="btn-small" onClick={() => removeLogo(s)}>✕ Logo</button>}
                      <button className="btn-small" onClick={() => renameShop(s)}>Rename</button>
                      <button className="btn-small" onClick={() => setEditingShop(s)}>📇 Shop Details</button>
                      <button className="btn-ghost" onClick={() => removeShop(s)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
              {shops.length === 0 && (
                <tr><td colSpan={2} className="muted">No shops yet — the app works as a single shop. Add shops to manage separate menus per shop.</td></tr>
              )}
            </tbody>
          </table>
          </div>
          <p className="muted" style={{ marginTop: 8 }}>
            Existing items and sales created before shops were added are counted under the first (default) shop.
            The logo appears on that shop&apos;s menu screen. Each shop&apos;s menu screen: <b>/?shop=SHOP_ID</b> — use the &quot;View menu screen&quot; link in the top bar after selecting a shop.
            &quot;📇 Shop Details&quot; edits the full contact/business profile shown on the Contacts → My Shop tab — the same record, so changes appear in both places.
          </p>
        </div>
      )}

      {editingShop && (
        <ShopDetailsModal shop={editingShop} shopId={editingShop.id} onClose={() => setEditingShop(null)} />
      )}
    </div>
  );
}
