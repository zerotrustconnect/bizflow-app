import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function superEmails() {
  return (process.env.SUPER_ADMIN_EMAIL || "")
    .split(",")
    .map((e) => e.toLowerCase().trim())
    .filter(Boolean);
}

async function requireCaller(req) {
  const authz = req.headers.get("authorization") || "";
  const token = authz.startsWith("Bearer ") ? authz.slice(7) : null;
  if (!token) throw { status: 401, message: "Not signed in" };
  const decoded = await adminAuth().verifyIdToken(token);
  const email = (decoded.email || "").toLowerCase();
  const supers = superEmails();
  const isSuper = supers.includes(email);
  const snap = await adminDb().doc("settings/app").get();
  const owners = ((snap.exists && snap.data().ownerEmails) || [])
    .map((e) => String(e).toLowerCase().trim())
    .filter(Boolean);
  const isOwner = owners.length === 0 ? true : owners.includes(email);
  if (!isSuper && !isOwner) throw { status: 403, message: "Owner access required" };
  return { email, isSuper, owners, supers };
}

export async function GET(req) {
  try {
    const c = await requireCaller(req);
    const res = await adminAuth().listUsers(1000);
    const users = res.users
      // super admin accounts are invisible to everyone except the super admin
      .filter((u) => c.isSuper || !c.supers.includes((u.email || "").toLowerCase()))
      .map((u) => ({
        uid: u.uid,
        email: u.email || "",
        disabled: u.disabled,
        isOwner: c.owners.includes((u.email || "").toLowerCase()),
        lastSignIn: u.metadata.lastSignInTime || null,
        created: u.metadata.creationTime || null,
      }));
    return NextResponse.json({ users, isSuper: c.isSuper });
  } catch (e) {
    return NextResponse.json({ error: e.message || "Failed" }, { status: e.status || 500 });
  }
}

export async function POST(req) {
  try {
    const c = await requireCaller(req);
    const { action, uid, email, password } = await req.json();
    const auth = adminAuth();

    if (action === "create") {
      if (!email || !password) throw { status: 400, message: "Email and password required" };
      if (password.length < 6) throw { status: 400, message: "Password must be at least 6 characters" };
      if (!c.isSuper && c.supers.includes(email.toLowerCase().trim())) {
        throw { status: 403, message: "This email is not available" };
      }
      const u = await auth.createUser({ email, password });
      return NextResponse.json({ ok: true, uid: u.uid });
    }

    if (!uid) throw { status: 400, message: "User id required" };
    const target = await auth.getUser(uid);
    const tEmail = (target.email || "").toLowerCase();
    const isSelf = tEmail === c.email;

    // Only the super admin may manage super admin or owner accounts
    if (!c.isSuper) {
      if (c.supers.includes(tEmail)) throw { status: 403, message: "User not found" };
      if (c.owners.includes(tEmail) && !isSelf) {
        throw { status: 403, message: "Owners can only manage shopkeeper accounts" };
      }
    }

    if (action === "reset") {
      if (!password || password.length < 6) throw { status: 400, message: "New password must be at least 6 characters" };
      await auth.updateUser(uid, { password });
    } else if (action === "disable") {
      if (isSelf) throw { status: 400, message: "You cannot disable your own account" };
      await auth.updateUser(uid, { disabled: true });
    } else if (action === "enable") {
      await auth.updateUser(uid, { disabled: false });
    } else if (action === "delete") {
      if (isSelf) throw { status: 400, message: "You cannot delete your own account" };
      await auth.deleteUser(uid);
    } else {
      throw { status: 400, message: "Unknown action" };
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e.message || "Failed" }, { status: e.status || 500 });
  }
}
