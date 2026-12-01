"use client";

import { useCan } from "@/hooks/use-can";
/**
 * Deals — the sponsorship pipeline board.
 *
 * The event filter is first-class here: the whole point of building this rather
 * than buying Freshsales is that a deal is tied to an event ("show me everything
 * we're selling against BRIDGES 2026"), and no off-the-shelf CRM can do that join.
 *
 * All filters live in the URL (see use-crm-filters), so a filtered board is
 * shareable, bookmarkable and survives a refresh — consistent with the tabs being
 * links, not state.
 *
 * MEMBER gets the board read-only, with money stripped server-side, and no value
 * filter (the server also ignores value params from a non-finance caller, so a
 * redacted number can't be binary-searched through a filter).
 */
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, CheckSquare, ChevronDown, Columns3, Handshake, Mail, Plus, Settings2, Tag, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EventCombobox } from "@/crm/components/event-combobox";
import { ProjectCombobox } from "@/crm/components/project-combobox";
import { DealBoard } from "@/crm/components/deal-board";
import { ListTruncationBanner } from "@/crm/components/list-truncation-banner";
import { CreateDealDialog } from "@/crm/components/create-deal-dialog";
import { CrmEmailDialog } from "@/crm/components/crm-email-dialog";
import { CrmEmptyState } from "@/crm/components/crm-empty-state";
import { CrmBoardSkeleton } from "@/crm/components/crm-skeletons";
import { OwnerFilter } from "@/crm/components/filters/owner-filter";
import { DateRangeFilter } from "@/crm/components/filters/date-range-filter";
import { ValueRangeFilter } from "@/crm/components/filters/value-range-filter";
import {
  useCrmDeals,
  useCrmProjects,
  useCrmDealsMeta,
  useCrmDealTypes,
  useCrmStages,
  useMoveDealStage,
} from "@/crm/hooks/use-crm-api";
import { ManageStagesDialog } from "@/crm/components/manage-stages-dialog";
import { ManageDealTypesDialog } from "@/crm/components/manage-deal-types-dialog";
import { EmptyArchiveButton } from "@/crm/components/empty-archive-button";
import { FreshsalesImportDialog } from "@/crm/components/freshsales-import-dialog";
import { CrmLoadError } from "@/crm/components/crm-load-error";
import { useCrmFilters } from "@/crm/lib/use-crm-filters";
import { CRM_CTA, CRM_DEAL_PIPELINES, CRM_DEAL_PIPELINE_LABELS, sumStageValue } from "@/crm/lib/crm-types";
import { cn } from "@/lib/utils";

const ALL_STATUS = "__all__";
const ALL_PIPELINE = "__all__";

const DATE_FIELDS = [
  { value: "expectedClose", label: "Expected close" },
  { value: "createdAt", label: "Created" },
  { value: "closed", label: "Closed (won/lost)" },
];

// The query keys this page owns — for the "Clear" affordance and the server query.
const ALL_DEAL_TYPE = "__all__";
const FILTER_KEYS = ["event", "project", "owner", "status", "pipeline", "dealType", "dateField", "from", "to", "min", "max", "archived"];

function DealsPageInner() {
  const canWrite = useCan("crm.write") === "allowed";
  const canSeeValues = useCan("crm.dealValues.view") === "allowed";

  const { get, set, clear, anyActive } = useCrmFilters();
  const router = useRouter();

  const [createOpen, setCreateOpen] = useState(false);
  const [sponsorEmailOpen, setSponsorEmailOpen] = useState(false);
  const [manageStagesOpen, setManageStagesOpen] = useState(false);
  const [manageDealTypesOpen, setManageDealTypesOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const eventId = get("event");
  const archivedView = !!get("archived");
  const projectId = get("project");
  const filters = {
    eventId: eventId || undefined,
    projectId: projectId || undefined,
    ownerId: get("owner") || undefined,
    status: get("status") || undefined,
    pipeline: get("pipeline") || undefined,
    dealTypeId: get("dealType") || undefined,
    dateField: get("dateField") || undefined,
    from: get("from") || undefined,
    to: get("to") || undefined,
    // Sent only when the caller may see values; the server enforces this too, so
    // this is just to keep the URL honest for a MEMBER.
    min: canSeeValues ? get("min") || undefined : undefined,
    max: canSeeValues ? get("max") || undefined : undefined,
    archived: archivedView ? "1" : undefined,
  };

  const { data: stages = [], isLoading: stagesLoading, isError: stagesError, refetch: refetchStages } = useCrmStages();
  const { data: dealTypes = [] } = useCrmDealTypes();
  const { data: deals = [], isLoading: dealsLoading, isError: dealsError, refetch: refetchDeals } = useCrmDeals(filters);
  // A board filtered to one corporate project starts a new deal on that project.
  const { data: projectList } = useCrmProjects();
  const filteredProject = projectId ? projectList?.projects.find((p) => p.id === projectId) : undefined;
  const boardProject = filteredProject ? { id: filteredProject.id, name: filteredProject.name } : null;
  // Same cache entry as the list above — no second fetch.
  const { data: dealsMeta } = useCrmDealsMeta(filters);
  const move = useMoveDealStage(filters);

  const isLoading = stagesLoading || dealsLoading;
  const filtersActive = anyActive(FILTER_KEYS);

  const view = boardView(isLoading, !!(stagesError || dealsError), stages.length === 0, deals.length === 0);

  return (
    <div className="space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {canWrite ? "Drag a card to move it through the pipeline." : "Read-only."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {/* Tasks has no tab of its own (owner, Dec 1, 2026): it is reached from here and from Home. */}
          <Button asChild variant="outline">
            <Link href="/crm/tasks">
              <CheckSquare className="mr-2 h-4 w-4" />
              Tasks
            </Link>
          </Button>
          {canWrite && (
            <>
              <Button
                variant="outline"
                className={cn(!!eventId && CRM_CTA.email)}
                disabled={!eventId}
                title={eventId ? "Email this event's sponsors" : "Pick an event to email its sponsors"}
                onClick={() => setSponsorEmailOpen(true)}
              >
                <Mail className="mr-2 h-4 w-4" />
                Email sponsors
              </Button>
              {/* Setting up the board is occasional work: one menu, so the row leads with what is done daily. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline">
                    <Settings2 className="mr-2 h-4 w-4" />
                    Board setup
                    <ChevronDown className="ml-1.5 h-3.5 w-3.5 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onSelect={() => setManageStagesOpen(true)}>
                    <Columns3 className="mr-2 h-4 w-4" />
                    Manage stages
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setManageDealTypesOpen(true)}>
                    <Tag className="mr-2 h-4 w-4" />
                    Deal types
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                    <Upload className="mr-2 h-4 w-4" />
                    Import CSV
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button className="btn-gradient text-white shadow-sm" onClick={() => setCreateOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                New deal
              </Button>
            </>
          )}
        </div>
      </div>

      {/* ── Filter bar ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2 shadow-xs">
        <EventCombobox
          value={eventId || null}
          onChange={(v) => set({ event: v })}
          clearLabel="All events"
          className="w-[14rem]"
        />
        <ProjectCombobox
          value={projectId || null}
          onChange={(v) => set({ project: v })}
          clearLabel="All projects"
          className="w-[14rem]"
        />

        <OwnerFilter value={get("owner")} onChange={(v) => set({ owner: v })} />

        <Select value={get("status") || ALL_STATUS} onValueChange={(v) => set({ status: v === ALL_STATUS ? null : v })}>
          <SelectTrigger className="w-[9rem]">
            <SelectValue placeholder="Any status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_STATUS}>Any status</SelectItem>
            <SelectItem value="OPEN">Open</SelectItem>
            <SelectItem value="WON">Won</SelectItem>
            <SelectItem value="LOST">Lost</SelectItem>
          </SelectContent>
        </Select>

        <Select value={get("pipeline") || ALL_PIPELINE} onValueChange={(v) => set({ pipeline: v === ALL_PIPELINE ? null : v })}>
          <SelectTrigger className="w-[10rem]">
            <SelectValue placeholder="Any pipeline" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_PIPELINE}>Any pipeline</SelectItem>
            {CRM_DEAL_PIPELINES.map((p) => (
              <SelectItem key={p} value={p}>
                {CRM_DEAL_PIPELINE_LABELS[p]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {dealTypes.length > 0 && (
          <Select value={get("dealType") || ALL_DEAL_TYPE} onValueChange={(v) => set({ dealType: v === ALL_DEAL_TYPE ? null : v })}>
            <SelectTrigger className="w-[11rem]">
              <SelectValue placeholder="Any deal type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_DEAL_TYPE}>Any deal type</SelectItem>
              {dealTypes.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <DateRangeFilter
          fields={DATE_FIELDS}
          fieldValue={get("dateField") || "expectedClose"}
          onFieldChange={(v) => set({ dateField: v === "expectedClose" ? null : v })}
          from={get("from")}
          to={get("to")}
          onApply={({ from, to }) => set({ from, to })}
        />

        {/* Value filter is staff-only — the server independently drops it for MEMBER. */}
        {canSeeValues && (
          <ValueRangeFilter
            min={get("min")}
            max={get("max")}
            onApply={({ min, max }) => set({ min, max })}
          />
        )}

        <Button
          variant={archivedView ? "default" : "outline"}
          size="sm"
          onClick={() => set({ archived: archivedView ? null : "1" })}
        >
          <Archive className="mr-2 h-3.5 w-3.5" />
          {archivedView ? "Showing archived" : "Show archived"}
        </Button>
        <EmptyArchiveButton entity="deals" visible={archivedView} />

        {filtersActive && (
          <Button variant="ghost" size="sm" onClick={() => clear(FILTER_KEYS)}>
            <X className="mr-1 h-3.5 w-3.5" />
            Clear
          </Button>
        )}
      </div>

      {view === "loading" && (
        <CrmBoardSkeleton columns={stages.length || 5} />
      )}
      {view === "error" && (
        // A failed board fetch must never render as an empty pipeline — M6.
        <CrmLoadError
          what="the deals board"
          onRetry={() => {
            void refetchStages();
            void refetchDeals();
          }}
        />
      )}
      {view === "noStages" && (
        <CrmEmptyState
          icon={Handshake}
          title="No pipeline stages yet"
          description="The pipeline seeds a default set of stages on first use — reload in a moment if this persists."
        />
      )}
      {view === "empty" && (
        <CrmEmptyState
          icon={Handshake}
          title={emptyDealsCopy(archivedView, filtersActive).title}
          description={emptyDealsCopy(archivedView, filtersActive).description}
          action={
            canWrite && !archivedView && !filtersActive ? (
              <Button className="btn-gradient text-white shadow-sm" onClick={() => setCreateOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                New deal
              </Button>
            ) : undefined
          }
        />
      )}
      {view === "board" && (
        <>
          <ListTruncationBanner meta={dealsMeta} shown={deals.length} noun="deals" />
          <p className="text-sm text-muted-foreground tabular-nums">
            <span className="font-semibold text-foreground">{deals.length}</span> deal{deals.length === 1 ? "" : "s"}
            {filtersActive && " match these filters"}
            {canSeeValues && sumStageValue(deals) && (
              <> · <span className="font-semibold text-foreground">{sumStageValue(deals)}</span> total</>
            )}
          </p>
          <DealBoard
            stages={stages}
            deals={deals}
            onMove={(args) => move.mutate(args)}
            onOpenDeal={(deal) => router.push(`/crm/deals/${deal.id}`)}
            // Archived deals are a read-only listing — you restore them from the
            // deal page, you don't drag them around the pipeline.
            readOnly={!canWrite || archivedView}
          />
        </>
      )}

      <CreateDealDialog
        // Remounted when what the board is filtered to changes: the form takes its defaults once.
        key={`${eventId ?? ""}|${boardProject?.id ?? ""}`}
        open={createOpen}
        onOpenChange={setCreateOpen}
        stages={stages}
        defaultEventId={eventId || null}
        defaultProject={boardProject}
      />

      <ManageStagesDialog stages={stages} open={manageStagesOpen} onOpenChange={setManageStagesOpen} />
      <ManageDealTypesDialog open={manageDealTypesOpen} onOpenChange={setManageDealTypesOpen} />
      {importOpen && <FreshsalesImportDialog type="deals" open={importOpen} onOpenChange={setImportOpen} />}

      <CrmEmailDialog
        open={sponsorEmailOpen}
        onOpenChange={setSponsorEmailOpen}
        target={eventId ? { kind: "event", id: eventId } : null}
      />
    </div>
  );
}

function emptyDealsCopy(archived: boolean, filtered: boolean): { title: string; description: string } {
  if (archived) return { title: "No archived deals", description: "Deals you archive will show up here, ready to restore." };
  if (filtered) return { title: "No deals match these filters", description: "Try clearing a filter to widen the view." };
  return { title: "No deals yet", description: "Track a sponsorship or exhibitor opportunity against an event." };
}

type BoardView = "loading" | "error" | "noStages" | "empty" | "board";

function boardView(isLoading: boolean, failed: boolean, noStages: boolean, noDeals: boolean): BoardView {
  if (isLoading) return "loading";
  if (failed) return "error";
  if (noStages) return "noStages";
  if (noDeals) return "empty";
  return "board";
}

export default function CrmDealsPage() {
  // useSearchParams (inside useCrmFilters) needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <DealsPageInner />
    </Suspense>
  );
}
