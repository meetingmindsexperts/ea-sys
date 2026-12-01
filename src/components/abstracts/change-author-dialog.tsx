"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, UserRoundPen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useCan } from "@/hooks/use-can";
import { queryKeys, useSpeakers } from "@/hooks/use-api";
import { authorChangeRefusal } from "@/lib/abstract-author-change";

interface SpeakerOption {
  id: string;
  firstName: string;
  lastName: string;
  email?: string | null;
}

interface Props {
  eventId: string;
  abstractId: string;
  /** "A-012": how the abstract is named in the dialog. */
  abstractLabel: string;
  author: { id: string; firstName: string; lastName: string };
  status: string;
  onProgramme: boolean;
}

/**
 * "Change author" on the abstract's page (Dec 1, 2026): gives the abstract to
 * another speaker record on the event. Offered to someone who may edit
 * abstracts (`abstracts.update`, the route's key), and only where the rule
 * allows a move (abstract-author-change.ts); the service asks both again.
 */
export function ChangeAuthorButton(props: Props) {
  const allowed = useCan("abstracts.update", props.eventId) === "allowed";
  const [open, setOpen] = useState(false);
  if (!allowed) return null;
  if (authorChangeRefusal({ status: props.status, onProgramme: props.onProgramme }) !== null) return null;
  return (
    <>
      <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setOpen(true)}>
        <UserRoundPen className="mr-1.5 h-4 w-4" /> Change author
      </Button>
      {/* Mounted only while open: the people list is read when it is needed. */}
      {open && <ChangeAuthorDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function ChangeAuthorDialog({ eventId, abstractId, abstractLabel, author, onClose }: Props & { onClose: () => void }) {
  const queryClient = useQueryClient();
  const { data: speakers = [], isLoading, isError } = useSpeakers(eventId) as { data: SpeakerOption[] | undefined; isLoading: boolean; isError: boolean };
  const [speakerId, setSpeakerId] = useState("");
  const [saving, setSaving] = useState(false);

  const authorName = `${author.firstName} ${author.lastName}`.trim();
  // The address tells two records of one name apart.
  const options = speakers
    .filter((s) => s.id !== author.id)
    .map((s) => ({ value: s.id, label: `${s.firstName} ${s.lastName}`.trim() + (s.email ? ` (${s.email})` : "") }));
  const chosen = options.find((o) => o.value === speakerId);

  const save = async () => {
    if (!speakerId || saving) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/events/${eventId}/abstracts/${abstractId}/author`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ speakerId }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(result.error || "The author could not be changed");
        return;
      }
      toast.success(`${abstractLabel} now belongs to ${chosen?.label ?? "the new author"}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["abstract", abstractId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.abstracts(eventId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.speakers(eventId) }),
      ]);
      onClose();
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change author</DialogTitle>
          <DialogDescription>
            Abstract {abstractLabel} moves from {authorName} to the person you choose. Its reviews, reviewers, number and
            status stay as they are. {authorName} will no longer see it, and the new author will. Nobody is emailed.
            {" "}Each person&apos;s own registration for the event stays with them: {authorName} keeps theirs, and the new
            author is not registered by this.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="new-author">New author</Label>
          <SearchableSelect
            id="new-author"
            value={speakerId}
            displayLabel={chosen?.label}
            onChange={setSpeakerId}
            options={options}
            disabled={isLoading || saving}
            placeholder={isLoading ? "Loading people..." : "Choose a speaker on this event"}
            searchPlaceholder="Search by name or email"
            emptyText="No one on this event matches"
          />
          {isError ? (
            <p className="text-xs text-red-600">
              The list of people could not be loaded. You may not have access to this event&apos;s Speakers page.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Only people already on this event&apos;s Speakers page are listed. Add the person there first if they are missing.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={save} disabled={!speakerId || saving}>
            {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Changing...</> : "Change author"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
