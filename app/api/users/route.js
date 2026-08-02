import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireOwner(req) {
  const authz = req.headers.get("authorization") || "";
  const token = authz.startsWith("Bearer ") ? authz.slice(7) : null;
  if (!token) throw { status: 401, message: "Not signed in" };
  const decoded = await adminAuth().verifyIdToken(token);
  const snap = await adminDb().doc("settings/app").get();
  const owners = ((snap.exists && snap.data().ownerEmails) || [])
    .map((e) => String(e).toLowerCase().trim())
    .filter(Boolean);
  const email = (decoded.email || "").toLowerCase();
  if (owners.length > 0 && !owners.includes(email)) {
    throw { status: 403, message: "Owner access required" };
  }
  return email;
}

export async function GET(req) {
  try {
    await requireOwner(req);
    const res = await adminAuth().listUsers(1000);
    return NextResponse.json({
      users: res.users.map((u) => ({
        uid: u.uid,
        email: u.email || "",
        disabled: u.disabled,
        lastSignIn: u.metadata.lastSignInTime || null,
        created: u.metadata.creationTime || null,
      })),
    });
  } catch (e) {
    return NextResponse.json({ error: e.message || "Failed" }, { status: e.status || 500 });
  }
}

export async function POST(req) {
  try {
    const me = await requireOwner(req);
    const { action, uid, email, password } = await req.json();
    const auth = adminAuth();

    if (action === "create") {
      if (!email || !password) throw { status: 400, message: "Email and password required" };
      if (password.length < 6) throw { status: 400, message: "Password must be at least 6 characters" };
      const u = await auth.createUser({ email, password });
      return NextResponse.json({ ok: true, uid: u.uid });
    }

    if (!uid) throw { status: 400, message: "User id required" };
    const target = await auth.getUser(uid);
    const isSelf = (target.email || "").toLowerCase() === me;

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
