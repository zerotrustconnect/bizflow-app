import { storage, storageBucketConfigured } from "@/lib/firebase";
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from "firebase/storage";

// Bill/receipt attachments for CapEx assets — stored in Firebase Storage
// (Firestore documents can't hold multi-MB files), with just the resulting
// download URL + metadata saved on the asset doc.
export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024; // 50 MB

const ALLOWED_MIME = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif",
];
const ALLOWED_EXT = ["pdf", "doc", "docx", "jpg", "jpeg", "png", "webp", "gif", "heic", "heif"];

export function validateAttachmentFile(file) {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return `"${file.name}" is over 50 MB.`;
  }
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const okType = ALLOWED_MIME.includes(file.type) || ALLOWED_EXT.includes(ext);
  if (!okType) {
    return `"${file.name}" isn't a supported file — use PDF, Word, or an image.`;
  }
  return null;
}

export function attachmentIcon(name, contentType) {
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (ext === "pdf" || contentType === "application/pdf") return "📕";
  if (["doc", "docx"].includes(ext)) return "📝";
  return "🖼️";
}

export function fmtBytes(n) {
  if (!n) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return Math.round(n / 1024) + " KB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}

// Firebase Storage calls can hang indefinitely (no reject, no resolve) if
// the bucket was never provisioned in the console — race against a timeout
// so the UI always ends up with a clear error instead of a stuck spinner.
function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Turns a raw Storage error into something a shop owner can act on.
export function describeStorageError(err) {
  const code = err?.code || "";
  const msg = String(err?.message || "");
  if (!storageBucketConfigured) {
    return "File storage isn't configured for this deployment — NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is missing. Add it in Vercel → Settings → Environment Variables (same value as in .env.local), then redeploy.";
  }
  if (code === "storage/unauthorized" || code === "storage/unauthenticated") {
    return "Upload blocked by Storage security rules. In the Firebase console open Storage → Rules and publish the rules from storage.rules in this repo.";
  }
  if (code === "storage/retry-limit-exceeded" || /timed out/i.test(msg)) {
    return "Upload couldn't reach Firebase Storage. Most often this means Storage was never enabled for the project — open the Firebase console → Storage → Get started, then publish storage.rules.";
  }
  if (code === "storage/unknown" || code === "storage/bucket-not-found" || code === "storage/project-not-found") {
    return "Firebase Storage isn't available for this project yet. Open the Firebase console → Storage → Get started to create the bucket, then publish storage.rules.";
  }
  if (code === "storage/quota-exceeded") return "Firebase Storage quota exceeded for this project.";
  if (code === "storage/canceled") return "Upload was cancelled.";
  return "Couldn't upload the attachment" + (code ? ` (${code})` : "") + (msg ? `: ${msg}` : ".");
}

// Uploads one file under `${pathPrefix}/<timestamp>_<safeName>` and returns
// the metadata to store on the parent Firestore doc.
//
// Uses uploadBytesResumable rather than uploadBytes: it emits real progress
// and, crucially, a proper error callback. uploadBytes only settles at the
// very end, so a stalled request looked like a frozen "Uploading…" button
// with nothing reported.
export async function uploadAttachment(file, pathPrefix, onProgress) {
  if (!storageBucketConfigured) {
    const e = new Error("storage-bucket-missing");
    e.code = "storage/no-bucket";
    throw e;
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${pathPrefix}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, path);
  try {
    await withTimeout(
      new Promise((resolve, reject) => {
        const task = uploadBytesResumable(storageRef, file, {
          contentType: file.type || undefined,
        });
        task.on(
          "state_changed",
          (snap) => {
            if (onProgress && snap.totalBytes) {
              onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
            }
          },
          reject,
          resolve
        );
      }),
      45000,
      "Upload timed out"
    );
    const url = await withTimeout(getDownloadURL(storageRef), 20000, "Timed out getting the file's download link.");
    return {
      name: file.name,
      url,
      path,
      size: file.size,
      contentType: file.type || "",
      icon: attachmentIcon(file.name, file.type),
      uploadedAt: Date.now(),
    };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("Attachment upload failed:", err?.code, err?.message, err);
    throw err;
  }
}

// Best-effort cleanup — never blocks the UI on a delete failure (already
// gone, or Storage rules not deployed yet).
export async function deleteAttachment(path) {
  if (!path) return;
  try {
    await deleteObject(ref(storage, path));
  } catch {
    // ignore
  }
}
