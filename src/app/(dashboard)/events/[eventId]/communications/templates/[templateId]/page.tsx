"use client";

import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useCan } from "@/hooks/use-can";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertTriangle,
  ArrowLeft,
  Save,
  Eye,
  Send,
  RotateCcw,
  Copy,
  Mail,
  Pencil,
  Trash2,
} from "lucide-react";
import { ReloadingSpinner } from "@/components/ui/reloading-spinner";
import { useDelayedLoading } from "@/hooks/use-delayed-loading";
import {
  useEmailTemplate,
  useUpdateEmailTemplate,
  useResetEmailTemplate,
  usePreviewEmailTemplate,
  useDeleteEmailTemplate,
} from "@/hooks/use-api";
import { EmailPreviewDialog } from "@/components/email-preview-dialog";
import { openEmailPreviewWindow } from "@/lib/email-preview-window";
import { isCustomTemplateSlug, slugifyTemplateName } from "@/lib/email-template-slugs";
import { normalizeTemplateTokens, unknownTemplateTokens } from "@/lib/template-tokens";
import { toast } from "sonner";
import { stripDocumentWrapper } from "@/lib/email-utils";

// Lazy-load Tiptap editor to avoid bloating other pages
const TiptapEditor = dynamic(
  () => import("@/components/ui/tiptap-editor").then((m) => ({ default: m.TiptapEditor })),
  { ssr: false, loading: () => <div className="h-[350px] border rounded-md animate-pulse bg-muted/50" /> }
);

export default function EmailTemplateEditorPage() {
  const params = useParams();
  const router = useRouter();
  const eventId = params.eventId as string;
  const templateId = params.templateId as string;

  const { data, isLoading } = useEmailTemplate(eventId, templateId);
  const updateMutation = useUpdateEmailTemplate(eventId);
  const resetMutation = useResetEmailTemplate(eventId);
  const previewMutation = usePreviewEmailTemplate(eventId);
  const deleteMutation = useDeleteEmailTemplate(eventId);
  // Save, reset, delete, preview and test send all need templates.manage.
  const canManage = useCan("templates.manage", eventId) === "allowed";

  // Track the server data version to know when to re-initialize form
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [htmlContent, setHtmlContent] = useState("");
  const [textContent, setTextContent] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  // The subject as the send fills it, for the fallback dialog (the editor's own text still reads {{eventName}}).
  const [previewSubject, setPreviewSubject] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  // What the last save sent (see the sync below).
  const [lastSent, setLastSent] = useState<{ subject: string; htmlContent: string; textContent: string; isActive: boolean } | null>(null);
  // Key to force re-mount TiptapEditor when server data reloads
  const [editorKey, setEditorKey] = useState(0);
  // Rename (a custom template only): the name typed in the dialog.
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  // Re-initialize form when server data changes
  const serverUpdatedAt = data?.template?.updatedAt ?? null;
  if (serverUpdatedAt && serverUpdatedAt !== syncedAt && data?.template) {
    setSyncedAt(serverUpdatedAt);
    // Strip document wrapper for backwards compat with old full-document templates
    const bodyContent = stripDocumentWrapper(data.template.htmlContent);
    // The echo of our own save (Save, Preview and Send test all save first,
    // through saveNow): the editor already holds it, so it is not remounted
    // (review of ae8a3d5e: a remount dropped Source mode, and the next Source
    // view showed the editor's re-parse, without table widths, <center>,
    // <font> or comments, which the next save stored). An echo is the stored
    // row equal to what was SENT, each field as the server stores it (it
    // normalises {{ token }} spacing), not to what is on screen now: anything
    // typed while the save was in flight stays, and stays unsaved (reviews of
    // d42604e7 and 8a167e1e). Anything else, a Reset to Default or another
    // person's save, re-seeds the page.
    const stored = {
      subject: data.template.subject,
      htmlContent: bodyContent,
      textContent: data.template.textContent || "",
      isActive: data.template.isActive,
    };
    const echoOfOurSave =
      syncedAt !== null &&
      lastSent !== null &&
      stored.htmlContent === stripDocumentWrapper(normalizeTemplateTokens(lastSent.htmlContent)) &&
      stored.subject === normalizeTemplateTokens(lastSent.subject) &&
      stored.textContent === normalizeTemplateTokens(lastSent.textContent) &&
      stored.isActive === lastSent.isActive;
    // Forgotten after any sync: after an echo it is done with, and after a
    // re-seed the screen no longer comes from our send, so our echo, if it
    // comes later, must re-seed to what is stored (review of ecb63937). Saves
    // do not overlap: the save stays pending until its refetch is in.
    setLastSent(null);
    if (echoOfOurSave) {
      setDirty(
        htmlContent !== lastSent.htmlContent ||
          subject !== lastSent.subject ||
          textContent !== lastSent.textContent ||
          isActive !== lastSent.isActive,
      );
    } else {
      setSubject(stored.subject);
      setHtmlContent(stored.htmlContent);
      setTextContent(stored.textContent);
      setIsActive(stored.isActive);
      setEditorKey((k) => k + 1);
      setDirty(false);
    }
  }

  const allowedTokens: string[] = data?.allowedTokens ?? [];

  // Every save goes through here, so the sync can tell its own echo apart.
  const saveNow = useCallback(() => {
    const sent = { subject, htmlContent, textContent, isActive };
    setLastSent(sent);
    return updateMutation.mutateAsync({ templateId, data: sent });
  }, [updateMutation, templateId, subject, htmlContent, textContent, isActive]);

  // A rename changes the name and, with it, the slug (the server writes both
  // and moves scheduled sends). Offered only with nothing unsaved, so the
  // screen IS the stored row: told to the sync as our own echo, and the
  // editor is not remounted when the renamed row comes back.
  const handleRename = useCallback(async () => {
    setLastSent({ subject, htmlContent, textContent, isActive });
    try {
      await updateMutation.mutateAsync({ templateId, data: { name: renameValue.trim() } });
      toast.success("Template renamed");
      setRenameOpen(false);
    } catch (err) {
      setLastSent(null);
      toast.error(err instanceof Error ? err.message : "Failed to rename template");
    }
  }, [updateMutation, templateId, renameValue, subject, htmlContent, textContent, isActive]);

  const handleSave = useCallback(async () => {
    try {
      const saved = await saveNow();
      // The server recomputes this after normalizing, so the toast reports what
      // the stored template will actually do rather than what was on screen.
      const unfillable: string[] = saved?.unfillableTokens ?? [];
      if (unfillable.length > 0) {
        toast.warning(
          `Saved, but ${unfillable.map((t) => `{{${t}}}`).join(", ")} ${unfillable.length === 1 ? "is" : "are"} not filled for this template. Sends using it will be refused.`,
        );
      } else {
        toast.success("Template saved");
      }
    } catch (err) {
      console.error("[email-template] operation failed", err);
      toast.error("Failed to save template");
    }
  }, [saveNow]);

  const handleReset = useCallback(async () => {
    try {
      await resetMutation.mutateAsync(templateId);
      toast.success("Template reset to default");
    } catch (err) {
      console.error("[email-template] operation failed", err);
      toast.error("Failed to reset template");
    }
  }, [resetMutation, templateId]);

  const handleDelete = useCallback(async () => {
    try {
      await deleteMutation.mutateAsync(templateId);
      toast.success("Template deleted");
      router.push(`/events/${eventId}/communications/templates`);
    } catch (err) {
      console.error("[email-template] operation failed", err);
      toast.error("Failed to delete template");
    }
  }, [deleteMutation, templateId, router, eventId]);

  const handlePreview = useCallback(async () => {
    // Opened before the save and the request: a browser allows a window only
    // while answering the click (email-preview-window.ts).
    const previewWindow = openEmailPreviewWindow();
    try {
      // Save first if dirty
      if (dirty) {
        await saveNow();
      }
      const result = await previewMutation.mutateAsync({
        templateId,
        action: "preview",
      });
      if (!result.htmlContent) {
        previewWindow?.fail("This template has no content to preview yet.");
        return;
      }
      // The route's subject has its tokens filled as the send fills them; the
      // editor's own text still reads {{eventName}}.
      const shown = { subject: result.subject || subject, htmlContent: result.htmlContent };
      if (!previewWindow?.show(shown)) {
        setPreviewHtml(shown.htmlContent);
        setPreviewSubject(shown.subject);
        setPreviewOpen(true);
      }
    } catch (err) {
      console.error("[email-template] operation failed", err);
      previewWindow?.fail("Failed to generate the preview. Go back to the editor and press Preview again.");
      toast.error("Failed to generate preview");
    }
  }, [dirty, saveNow, previewMutation, templateId, subject]);

  const handleTestEmail = useCallback(async () => {
    try {
      if (dirty) {
        await saveNow();
      }
      const result = await previewMutation.mutateAsync({
        templateId,
        action: "test",
      });
      if (result.success) {
        toast.success(result.message || "Test email sent");
      } else {
        toast.error(result.message || "Failed to send test email");
      }
    } catch (err) {
      console.error("[email-template] operation failed", err);
      toast.error("Failed to send test email");
    }
  }, [dirty, saveNow, previewMutation, templateId]);

  const insertVariable = useCallback(
    (varKey: string) => {
      setHtmlContent((prev) => prev + `{{${varKey}}}`);
      setDirty(true);
      setEditorKey((k) => k + 1);
    },
    []
  );

  const showDelayedLoader = useDelayedLoading(isLoading, 1000);

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        {showDelayedLoader ? <ReloadingSpinner /> : null}
      </div>
    );
  }

  if (!data?.template) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">Template not found</p>
      </div>
    );
  }

  const template = data.template;
  const variables = data.variables || [];
  // A custom template gets the tokens grouped by audience (the flat list is
  // only the event block for it); a built-in keeps its own flat list.
  const variableGroups: { label: string; hint: string; variables: { key: string; description: string }[] }[] =
    data.variableGroups ?? [{ label: "", hint: "", variables }];

  // Tokens the organiser has typed that this template's senders cannot fill.
  // Computed from what is on screen, not from what was saved, so it appears as
  // it is typed rather than after a send has already been refused. The same
  // normalization the save does runs first, so a token the editor wrapped in
  // markup is judged by its name.
  const unfillableTokens =
    allowedTokens.length === 0
      ? []
      : unknownTemplateTokens(
          allowedTokens,
          normalizeTemplateTokens(subject),
          normalizeTemplateTokens(htmlContent),
          normalizeTemplateTokens(textContent),
        );
  // Same shared classifier as the list + send dialogs — Reset for system
  // defaults, Delete for organizer-created custom templates.
  const isSystemTemplate = !isCustomTemplateSlug(template.slug);
  // The slug the typed name will get, by the rule the server applies.
  const renameSlug = slugifyTemplateName(renameValue);
  const renameReady = renameSlug !== "" && renameValue.trim() !== template.name;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Link
              href={`/events/${eventId}/communications/templates`}
              className="text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2.5">
              <Mail className="h-6 w-6 shrink-0 text-primary" />
              {template.name}
            </h1>
            {canManage && !isSystemTemplate && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label="Rename template"
                title={dirty ? "Save your changes first" : "Rename template"}
                disabled={dirty}
                onClick={() => {
                  setRenameValue(template.name);
                  setRenameOpen(true);
                }}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            )}
            {!isActive && <Badge variant="secondary">Disabled</Badge>}
          </div>
          <p className="text-muted-foreground text-sm">
            Slug: <code className="bg-muted px-1 rounded">{template.slug}</code>
          </p>
        </div>
        {canManage && (
        <div className="flex items-center gap-2">
          {isSystemTemplate ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Reset to Default
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Reset template?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will overwrite your customizations with the default template. This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleReset}>Reset</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm" className="text-destructive hover:text-destructive">
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete template?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will permanently delete this custom template. This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handlePreview}
            disabled={previewMutation.isPending || updateMutation.isPending}
          >
            <Eye className="mr-2 h-4 w-4" />
            Preview
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleTestEmail}
            disabled={previewMutation.isPending || updateMutation.isPending}
          >
            <Send className="mr-2 h-4 w-4" />
            Send Test
          </Button>
          <Button
            onClick={handleSave}
            disabled={updateMutation.isPending || !dirty}
            size="sm"
          >
            <Save className="mr-2 h-4 w-4" />
            {updateMutation.isPending ? "Saving..." : "Save"}
          </Button>
        </div>
        )}
      </div>

      {unfillableTokens.length > 0 && (
        /* Sep 18, 2026: a certificate token typed into a Survey Thank You was
           refused on every send for 100 minutes on a live event, and Preview
           showed it rendering correctly because preview fills tokens from a
           sample pool whatever the template. This panel is the only place that
           knows what the SENDER fills. */
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <div className="space-y-1">
            <p>
              <span className="font-semibold">
                {unfillableTokens.length === 1 ? "This token is not filled" : "These tokens are not filled"}
              </span>{" "}
              for this template:{" "}
              {unfillableTokens.map((t, i) => (
                <span key={t}>
                  <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-xs">{`{{${t}}}`}</code>
                  {i < unfillableTokens.length - 1 ? ", " : ""}
                </span>
              ))}
            </p>
            <p className="text-amber-800">
              Sending is refused outright rather than delivering visible braces, so every email using
              this template will fail until the token is removed or replaced with one from Variables.
              Preview will not show this: it fills any token from sample data.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        {/* Editor */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Template Settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label>Active</Label>
                  <p className="text-sm text-muted-foreground">Enable or disable this template</p>
                </div>
                <Switch
                  checked={isActive}
                  disabled={!canManage}
                  onCheckedChange={(checked) => {
                    setIsActive(checked);
                    setDirty(true);
                  }}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="subject">Subject Line</Label>
                <Input
                  id="subject"
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="Email subject with {{variables}}"
                  className="font-mono text-sm"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Email Content</CardTitle>
              <CardDescription>
                Edit the email body visually or switch to source mode for raw HTML. Use {"{{variableName}}"} for personalization.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <TiptapEditor
                cleanPastedStyles
                fontControls
                key={editorKey}
                content={htmlContent}
                onChange={(html) => {
                  setHtmlContent(html);
                  setDirty(true);
                }}
                placeholder="Start writing your email content..."
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Plain Text Fallback</CardTitle>
              <CardDescription>
                Shown to email clients that don&apos;t support HTML.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Textarea
                value={textContent}
                onChange={(e) => {
                  setTextContent(e.target.value);
                  setDirty(true);
                }}
                rows={10}
                className="font-mono text-xs"
                placeholder="Plain text version of the email..."
              />
            </CardContent>
          </Card>
        </div>

        {/* Sidebar: Variables */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Variables</CardTitle>
              <CardDescription>
                Click to insert into email content
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {variableGroups.map((g) => (
                  <div key={g.label || "all"} className="space-y-2">
                    {g.label && (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-foreground">{g.label}</p>
                        <p className="text-xs text-muted-foreground">{g.hint}</p>
                      </div>
                    )}
                    {g.variables.map((v) => (
                  <button
                    key={v.key}
                    onClick={() => insertVariable(v.key)}
                    className="w-full text-left p-2 rounded-md hover:bg-muted transition-colors group"
                  >
                    <div className="flex items-center justify-between">
                      <code className="text-xs font-mono text-primary">
                        {`{{${v.key}}}`}
                      </code>
                      <Copy className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {v.description}
                    </p>
                  </button>
                    ))}
                  </div>
                ))}
                {variables.length === 0 && !data.variableGroups && (
                  <p className="text-sm text-muted-foreground">
                    No predefined variables for this template.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Preview Dialog */}
      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename template</DialogTitle>
            <DialogDescription>
              The slug follows the name. Scheduled emails that use this template keep working; emails already sent stay in
              the history as they were.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="template-name">Name</Label>
            <Input
              id="template-name"
              value={renameValue}
              maxLength={200}
              autoFocus
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && renameReady && !updateMutation.isPending) void handleRename();
              }}
            />
            <p className="text-xs text-muted-foreground">
              {renameSlug ? (
                <>
                  Slug: <code className="rounded bg-muted px-1">{renameSlug}</code>
                  {renameSlug === template.slug && " (unchanged)"}
                </>
              ) : (
                "The name needs at least one English letter or digit: the slug is made from them."
              )}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameOpen(false)} disabled={updateMutation.isPending}>
              Cancel
            </Button>
            <Button onClick={() => void handleRename()} disabled={!renameReady || updateMutation.isPending}>
              {updateMutation.isPending ? "Renaming..." : "Rename"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <EmailPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        subject={previewSubject ?? subject}
        htmlContent={previewHtml || ""}
      />
    </div>
  );
}
