import { storage } from "@/lib/firebase";
import { ref, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";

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

// Uploads one file under `${pathPrefix}/<timestamp>_<safeName>` and returns
// the metadata to store on the parent Firestore doc.
export async function uploadAttachment(file, pathPrefix) {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${pathPrefix}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file, { contentType: file.type || undefined });
  const url = await getDownloadURL(storageRef);
  return {
    name: file.name,
    url,
    path,
    size: file.size,
    contentType: file.type || "",
    icon: attachmentIcon(file.name, file.type),
    uploadedAt: Date.now(),
  };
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
