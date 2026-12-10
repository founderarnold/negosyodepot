import "server-only";

const allowedExtensions: Record<string, Set<string>> = {
  "application/pdf": new Set(["pdf"]),
  "image/jpeg": new Set(["jpg", "jpeg"]),
  "image/png": new Set(["png"]),
  "image/webp": new Set(["webp"]),
};

const startsWith = (bytes: Buffer, signature: number[]) => signature.every((value, index) => bytes[index] === value);

function validPdf(bytes: Buffer) {
  if (bytes.length < 4 || bytes.subarray(0, 4).toString("ascii") !== "%PDF") return false;
  const text = bytes.toString("latin1");
  return !/(\/JavaScript\b|\/JS\b|\/Launch\b|\/EmbeddedFile\b|\/OpenAction\b|\/AA\b|<script\b)/i.test(text);
}
const validJpeg = (bytes: Buffer) => bytes.length >= 4 && startsWith(bytes, [0xff, 0xd8, 0xff]) && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;
const validPng = (bytes: Buffer) => bytes.length >= 33 && startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) && bytes.subarray(12, 16).toString("ascii") === "IHDR" && bytes.includes(Buffer.from("IEND"));
const validWebp = (bytes: Buffer) => bytes.length >= 16 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP" && bytes.readUInt32LE(4) + 8 === bytes.length;

export function validateEvidenceContent(file: File, bytes: Buffer): { ok: true } | { ok: false; error: string } {
  const extensions = allowedExtensions[file.type];
  if (!extensions) return { ok: false, error: "unsupported_content_type" };
  const extension = file.name.toLowerCase().split(".").pop() ?? "";
  if (!extensions.has(extension)) return { ok: false, error: "file_extension_mismatch" };
  const valid = file.type === "application/pdf" ? validPdf(bytes) : file.type === "image/jpeg" ? validJpeg(bytes) : file.type === "image/png" ? validPng(bytes) : validWebp(bytes);
  return valid ? { ok: true } : { ok: false, error: "content_signature_mismatch" };
}

export const evidenceTypes = new Set(Object.keys(allowedExtensions));
