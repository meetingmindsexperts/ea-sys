/**
 * Which files a reimbursement document may be, in one place (Dec 1, 2026):
 * the claim form's uploads and the passport copy a person keeps on their
 * payee profile take the same types, checked the same way. Server-side: it
 * reads the bytes.
 */

export const REIMBURSEMENT_DOC_MAX_SIZE = 10 * 1024 * 1024;

/** The accepted types, each with its extension and the bytes a real file of it starts with. */
export const REIMBURSEMENT_DOC_TYPES: Record<string, { ext: string; magic: number[][] }> = {
  "application/pdf": { ext: "pdf", magic: [[0x25, 0x50, 0x44, 0x46, 0x2d]] }, // %PDF-
  "image/jpeg": { ext: "jpg", magic: [[0xff, 0xd8, 0xff]] },
  "image/png": { ext: "png", magic: [[0x89, 0x50, 0x4e, 0x47]] },
};

/** Whether the bytes start as a file of one of these signatures does. */
export function magicMatches(buf: Buffer, magics: number[][]): boolean {
  return magics.some((magic) => buf.length >= magic.length && magic.every((b, i) => buf[i] === b));
}

/** The extension a stored copy of this type gets, or null for a type that is not accepted. */
export function reimbursementDocExtension(mimeType: string): string | null {
  return REIMBURSEMENT_DOC_TYPES[mimeType]?.ext ?? null;
}
