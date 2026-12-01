"use client";

/**
 * Email-editor dialog used by the certificate Issue flow (2026-06-02
 * evening). Opens when the operator clicks "Issue N certificates" on
 * the Issue tab — pre-filled by the caller with the wording that would be
 * sent: the event's certificate Email Template for the category, or the
 * bundle one for several (Communications → Email Templates). The subject +
 * body confirmed here become the run's stored snapshot (frozen for the
 * duration of the run). The per-template cover editor that also used this
 * dialog was removed on Sep 18, 2026.
 *
 * "Start from" (Dec 1, 2026): the organiser's own saved email templates can be
 * copied into the subject and body, so a thank-you email written for faculty
 * goes out WITH the certificates from here. A copy, as in the send dialog's
 * Cover email picker (src/lib/certificates/cover-sources.ts): what is sent is
 * what the fields hold on confirm.
 *
 * The Tiptap editor is lazy-loaded so pdf-lib + tiptap don't load on
 * tabs that don't need them. Matches the lazy pattern used by the
 * existing bulk-email dialog + event content editors.
 */

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Send } from "lucide-react";
import { COVER_EMAIL_TOKENS } from "@/lib/certificates/email-tokens";
import { coverFromSavedTemplate, type SavedCoverTemplate } from "@/lib/certificates/cover-sources";
import type { CertificateType } from "@prisma/client";

const TiptapEditor = dynamic(
  () => import("@/components/ui/tiptap-editor").then((m) => m.TiptapEditor),
  {
    ssr: false,
    loading: () => (
      <div className="h-64 rounded border bg-muted/30 animate-pulse flex items-center justify-center text-sm text-muted-foreground">
        Loading editor…
      </div>
    ),
  },
);

export interface CertEmailEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Drives the token-reference dropdown filter (hides abstractTitle on
   *  ATTENDANCE templates). */
  category: CertificateType;
  /** Pre-fill values, read when the dialog opens. The caller resolves which
   *  wording applies (pickSingleCoverEmail) before passing them in. */
  initialSubject: string;
  initialBody: string;
  /** Action button label + intent. */
  submitLabel: string;
  /** How many recipients will receive this. Shown in the dialog
   *  confirmation footer + button. 0 hides the count. */
  recipientCount?: number;
  /** Optional helper text shown above the editor — used by the Issue
   *  flow to describe what happens on confirm. */
  helperText?: string;
  /** Pending state — disables Confirm + shows spinner. */
  submitting?: boolean;
  /** Called with the operator-confirmed subject + body. The dialog
   *  trims subject + body before calling. */
  onSubmit: (vars: { emailSubject: string; emailBody: string }) => void;
  /** The organiser's own saved email templates, offered under "Start from".
   *  None: the picker is not shown. */
  savedTemplates?: SavedCoverTemplate[];
}

/** The picker's value for the wording the dialog opened with. */
const CERTIFICATE_WORDING = "default";

export function CertEmailEditorDialog({
  open,
  onOpenChange,
  category,
  initialSubject,
  initialBody,
  submitLabel,
  recipientCount,
  helperText,
  submitting,
  onSubmit,
  savedTemplates = [],
}: CertEmailEditorDialogProps) {
  // Local state — only persisted out on Confirm. Cancel preserves the
  // operator's pre-existing draft on the next open (parent owns
  // initialSubject/initialBody and decides what to re-seed with).
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  // The editor reads `content` only when it mounts, so an inserted token
  // remounts it (Nov 18, 2026: the token never showed, and the next
  // keystroke dropped it).
  const [editorKey, setEditorKey] = useState(0);
  // Which wording the fields were last filled from. A later edit simply
  // differs from it: the fields are what is sent.
  const [source, setSource] = useState(CERTIFICATE_WORDING);

  // Seed from the initials only when the dialog OPENS (React 19 "store info
  // from previous renders"). Re-seeding whenever the initials change would
  // replace a half-typed draft the moment a background refetch of the email
  // templates lands (review M2, Sep 17 2026).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setSubject(initialSubject);
      setBody(initialBody);
      setSource(CERTIFICATE_WORDING);
    }
  }

  /** Copy a wording into the fields: the certificate one the dialog opened with, or a saved template. */
  function startFrom(value: string) {
    const saved = savedTemplates.find((t) => `tpl:${t.slug}` === value);
    if (value !== CERTIFICATE_WORDING && !saved) return;
    const cover = saved ? coverFromSavedTemplate(saved) : { subject: initialSubject, body: initialBody };
    setSource(value);
    setSubject(cover.subject);
    setBody(cover.body);
    // The editor reads its content only when it mounts.
    setEditorKey((k) => k + 1);
  }

  const tokensForCategory = useMemo(
    () => COVER_EMAIL_TOKENS.filter((t) => t.categories.includes(category)),
    [category],
  );

  function appendToken(token: string, target: "subject" | "body") {
    if (target === "subject") {
      setSubject((cur) => `${cur}${cur.endsWith(" ") || cur === "" ? "" : " "}${token}`);
    } else {
      // For the body, append a paragraph containing the token. The
      // operator can re-position via Tiptap; this keeps the click-to-
      // insert behavior predictable rather than trying to track the
      // current cursor inside Tiptap.
      setBody((cur) => `${cur}<p>${token}</p>`);
      setEditorKey((k) => k + 1);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const subjectTrimmed = subject.trim();
    const bodyTrimmed = body.trim();
    if (subjectTrimmed.length === 0 || bodyTrimmed.length === 0) return;
    onSubmit({ emailSubject: subjectTrimmed, emailBody: bodyTrimmed });
  }

  const disabled = submitting || subject.trim().length === 0 || body.trim().length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Cover email</DialogTitle>
          <DialogDescription>
            {helperText ??
              "The cert PDF is attached automatically. Edit the cover-email subject and body below."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {savedTemplates.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="cert-email-source">Start from</Label>
              <Select value={source} onValueChange={startFrom} disabled={submitting}>
                <SelectTrigger id="cert-email-source" className="data-[size=default]:h-auto min-h-12 py-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={CERTIFICATE_WORDING}>
                    <div>
                      <div className="font-medium">Certificate email</div>
                      <div className="text-xs text-muted-foreground">The event&apos;s certificate email wording</div>
                    </div>
                  </SelectItem>
                  {savedTemplates.map((t) => (
                    <SelectItem key={t.slug} value={`tpl:${t.slug}`}>
                      <div>
                        <div className="font-medium">{t.name}</div>
                        <div className="text-xs text-muted-foreground">Saved email template (Communications → Email Templates)</div>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Picking one replaces the subject and body below with a copy of it. Edit freely before sending; a token
                this email cannot fill is left blank.
              </p>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="cert-email-subject">Subject</Label>
            <Input
              id="cert-email-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={200}
              required
            />
          </div>

          <div className="space-y-2">
            <Label>Body</Label>
            <TiptapEditor
              key={editorKey}
              cleanPastedStyles
              fontControls
              content={body}
              onChange={setBody}
              placeholder="Write the cover message..."
            />
          </div>

          <details className="rounded-md border p-3 text-sm">
            <summary className="cursor-pointer font-medium">
              Available tokens ({tokensForCategory.length})
            </summary>
            <p className="text-xs text-muted-foreground mt-2 mb-2">
              Click a token to append it to the subject or body. Tokens
              resolve per recipient when the email is sent.
            </p>
            <div className="space-y-1">
              {tokensForCategory.map((t) => (
                <div key={t.token} className="flex items-center justify-between gap-2 py-1">
                  <div className="min-w-0">
                    <code className="text-xs font-mono text-primary">{t.token}</code>
                    <span className="block text-xs text-muted-foreground truncate">
                      {t.description}
                    </span>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => appendToken(t.token, "subject")}
                    >
                      → Subject
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => appendToken(t.token, "body")}
                    >
                      → Body
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </details>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={disabled}>
              {submitting ? (
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
              ) : (
                <Send className="h-4 w-4 mr-1" />
              )}
              {submitLabel}
              {typeof recipientCount === "number" && recipientCount > 0 && (
                <span className="ml-1">({recipientCount})</span>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
