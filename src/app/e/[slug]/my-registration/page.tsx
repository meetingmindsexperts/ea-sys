"use client";

import { showsField, type FormFieldVisibility } from "@/lib/registration-form-fields";
import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import Image from "next/image";
import { EventBannerBand } from "@/components/public/event-banner";
import { format } from "date-fns";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { signOut, useSession } from "next-auth/react";
import { PORTAL_SIGN_IN } from "@/lib/sign-out-target";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TitleSelect } from "@/components/ui/title-select";
import { RoleSelect } from "@/components/ui/role-select";
import { CountrySelect } from "@/components/ui/country-select";
import { SpecialtySelect } from "@/components/ui/specialty-select";
import { usePersonFieldRules, usePersonFieldLabel } from "@/hooks/use-person-fields";
import { sanitizeHtml } from "@/lib/sanitize";
import { InvoiceDownloadButtons } from "@/components/invoices/invoice-download-buttons";
import {
  Calendar,
  MapPin,
  CreditCard,
  CheckCircle,
  Pencil,
  Save,
  X,
  Barcode,
  ExternalLink,
  Download,
  Loader2,
  AlertCircle,
  Mail,
  LogOut,
  RefreshCw,
  LayoutList,
} from "lucide-react";
import { toast } from "sonner";
import { AUTHOR_PAYMENT_HOLD_NOTE } from "@/lib/author-payment-hold";
import { ConfirmEmailNotice } from "@/components/registrant/confirm-email-notice";
import { cn, formatCurrency, formatPersonName } from "@/lib/utils";
import { computeRegistrationFinancials, readRegistrationBasePrice } from "@/lib/registration-financials";
import { formatSerialId } from "@/lib/registration-serial";
import { CertificateList, type CertificateListItem } from "@/components/registrant/certificate-list";
import { ApiError } from "@/lib/api-fetch";

interface Event {
  id: string;
  name: string;
  slug: string;
  startDate: string;
  venue: string | null;
  city: string | null;
  country: string | null;
  bannerImage: string | null;
  bannerImageMobile?: string | null;
  footerHtml: string | null;
  organization: { name: string };
  /** Optional attendee fields the organiser left on the form; absent = all shown. */
  formFields?: Partial<FormFieldVisibility>;
}

interface Registration {
  id: string;
  serialId: number | null;
  status: string;
  paymentStatus: string;
  qrCode: string | null;
  /** A speaker's Faculty registration: the name follows the speaker record, so it is not edited here. */
  nameLocked?: boolean;
  /** An abstract author's fee, held until the organisers open paying (author-payment-hold.ts): the amount, no Pay Now. */
  paymentOnHold?: boolean;
  /** Group-registration membership: the company payer covers the fee. */
  groupId?: string | null;
  group?: { billingAccount: { name: string } } | null;
  createdAt: string;
  event: {
    id: string;
    name: string;
    slug: string;
    startDate: string;
    endDate: string;
    venue: string | null;
    city: string | null;
    country: string | null;
    taxRate?: string | null;
    taxLabel?: string | null;
  };
  attendee: {
    title: string | null;
    role: string | null;
    firstName: string;
    lastName: string;
    email: string;
    additionalEmail: string | null;
    organization: string | null;
    jobTitle: string | null;
    phone: string | null;
    city: string | null;
    country: string | null;
    specialty: string | null;
    dietaryReqs: string | null;
    associationName: string | null;
    memberId: string | null;
    studentId: string | null;
    studentIdExpiry: string | null;
    registrationType: string | null;
  };
  ticketType: { id: string; name: string; price?: string; currency?: string } | null;
  pricingTier: { id: string; name: string; price: string; currency: string } | null;
  originalPrice?: string | null;
  discountAmount?: string | null;
  promoCode?: { code: string } | null;
  payments: { id: string; amount: string; currency: string; status: string; receiptUrl: string | null; createdAt: string }[];
}

const statusColors: Record<string, string> = {
  PENDING: "bg-yellow-100 text-yellow-800",
  CONFIRMED: "bg-green-100 text-green-800",
  CANCELLED: "bg-red-100 text-red-800",
  WAITLISTED: "bg-blue-100 text-blue-800",
  CHECKED_IN: "bg-purple-100 text-purple-800",
};

function confirmedPaymentMessage(s: {
  isGroupCovered: boolean;
  isPaid: boolean;
  isSponsored: boolean;
  isRefunded: boolean;
  isComplimentary: boolean;
  group: { billingAccount: { name: string } } | null | undefined;
}): string {
  if (s.isGroupCovered && !s.isPaid) {
    return `Part of a group registration: the fee is billed to ${s.group?.billingAccount.name ?? "your company"}. No payment is due from you.`;
  }
  if (s.isSponsored) return "Sponsored registration. No payment required.";
  if (s.isRefunded) return "This registration's payment was refunded. Contact the organizer if you have questions.";
  if (s.isComplimentary) return "Complimentary registration. No payment required.";
  return "Payment received. You're all set!";
}

export default function EventMyRegistrationPage() {
  // What this organisation's forms do with Title, Role and Specialty (Settings, Form fields).
  const roleField = usePersonFieldLabel("role");
  const specialtyField = usePersonFieldLabel("specialty");
  const fieldRules = usePersonFieldRules();
  const params = useParams();
  const slug = params.slug as string;
  const queryClient = useQueryClient();
  const { data: session } = useSession();

  const [event, setEvent] = useState<Event | null>(null);
  const [eventLoading, setEventLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editData, setEditData] = useState<Record<string, string | null>>({});
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [promoInput, setPromoInput] = useState<Record<string, string>>({});
  const [promoBusy, setPromoBusy] = useState<string | null>(null);

  useEffect(() => {
    async function fetchEvent() {
      try {
        const res = await fetch(`/api/public/events/${slug}`);
        if (res.ok) setEvent(await res.json());
      } catch (err) {
        console.error("[my-registration] Failed to load event:", err);
      } finally {
        setEventLoading(false);
      }
    }
    if (slug) fetchEvent();
  }, [slug]);

  const {
    data: allRegistrations = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<Registration[]>({
    queryKey: ["registrant", "registrations"],
    queryFn: async () => {
      const res = await fetch("/api/registrant/registrations");
      if (!res.ok) throw new Error(`Failed to load registrations (${res.status})`);
      return res.json();
    },
  });

  // Surface load failures instead of silently rendering the "not registered"
  // empty state — a paying registrant whose fetch fails would otherwise think
  // their registration vanished. Logged to the browser console (+ Sentry
  // breadcrumb) so a support report is debuggable.
  useEffect(() => {
    if (isError) {
      console.error("registrant-portal: failed to load registrations", error);
    }
  }, [isError, error]);

  // This event's certificates, the ones the all-events list shows. A failure
  // leaves the section out rather than the whole page.
  const { data: certificates = [], isError: certificatesFailed, error: certificatesError } = useQuery<CertificateListItem[]>({
    queryKey: ["registrant", "certificates", slug],
    queryFn: async () => {
      const res = await fetch(`/api/registrant/certificates?event=${encodeURIComponent(slug)}`);
      // ApiError carries the status, so a 401 reaches the session-expiry
      // handling instead of being retried as a plain failure.
      if (!res.ok) throw new ApiError(`Failed to load certificates (${res.status})`, res.status);
      return ((await res.json()) as { certificates: CertificateListItem[] }).certificates;
    },
    // Only for someone signed in: a visitor has no certificates to ask about.
    enabled: !!slug && !!session?.user,
  });
  useEffect(() => {
    if (certificatesFailed) console.error("registrant-portal: failed to load certificates", certificatesError);
  }, [certificatesFailed, certificatesError]);

  // Filter to this event only
  const registrations = allRegistrations.filter((r) => r.event.slug === slug);
  // The person's other events, one entry each, for the "not registered here"
  // screen: arriving on the wrong event's page should not be a dead end.
  const otherEvents = [
    ...new Map(
      allRegistrations
        .filter((r) => r.event.slug !== slug && r.status !== "CANCELLED")
        .map((r) => [r.event.slug, r.event] as const),
    ).values(),
  ];

  const updateMutation = useMutation({
    mutationFn: async ({ registrationId, attendee }: { registrationId: string; attendee: Record<string, string | null | undefined> }) => {
      const res = await fetch("/api/registrant/registrations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registrationId, attendee }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to update");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["registrant", "registrations"] });
      setEditingId(null);
      toast.success("Details updated");
    },
    onError: (err: Error) => {
      console.error("[MyRegistration] Update failed:", err.message);
      toast.error(err.message);
    },
  });

  const resendConfirmation = useMutation({
    mutationFn: async (registrationId: string) => {
      const res = await fetch(
        `/api/registrant/registrations/${registrationId}/resend-confirmation`,
        { method: "POST" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to send email");
      }
      return data;
    },
    onSuccess: (data) => {
      toast.success(data.message || "Confirmation email sent");
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  async function handleApplyPromo(registrationId: string) {
    const code = (promoInput[registrationId] ?? "").trim();
    if (!code) return;
    setPromoBusy(registrationId);
    try {
      const res = await fetch(`/api/registrant/registrations/${registrationId}/promo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || "Couldn't apply that promo code");
        return;
      }
      toast.success(
        data.discountAmount > 0
          ? `Promo applied: you save ${formatCurrency(Number(data.discountAmount), data.currency)}`
          : "Promo code applied",
      );
      setPromoInput((p) => ({ ...p, [registrationId]: "" }));
      await queryClient.invalidateQueries({ queryKey: ["registrant", "registrations"] });
    } catch (err) {
      console.error("[MyRegistration] Promo apply failed:", err);
      toast.error("Something went wrong. Please try again.");
    } finally {
      setPromoBusy(null);
    }
  }

  async function handleRemovePromo(registrationId: string) {
    setPromoBusy(registrationId);
    try {
      const res = await fetch(`/api/registrant/registrations/${registrationId}/promo`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || "Couldn't remove the promo code");
        return;
      }
      toast.success("Promo code removed");
      await queryClient.invalidateQueries({ queryKey: ["registrant", "registrations"] });
    } catch (err) {
      console.error("[MyRegistration] Promo remove failed:", err);
      toast.error("Something went wrong. Please try again.");
    } finally {
      setPromoBusy(null);
    }
  }

  const startEdit = (reg: Registration) => {
    setEditingId(reg.id);
    setEditData({
      title: reg.attendee.title || "",
      role: reg.attendee.role || "",
      firstName: reg.attendee.firstName,
      lastName: reg.attendee.lastName,
      additionalEmail: reg.attendee.additionalEmail || "",
      organization: reg.attendee.organization || "",
      jobTitle: reg.attendee.jobTitle || "",
      phone: reg.attendee.phone || "",
      city: reg.attendee.city || "",
      country: reg.attendee.country || "",
      specialty: reg.attendee.specialty || "",
      dietaryReqs: reg.attendee.dietaryReqs || "",
      associationName: reg.attendee.associationName || "",
      memberId: reg.attendee.memberId || "",
      studentId: reg.attendee.studentId || "",
      studentIdExpiry: reg.attendee.studentIdExpiry ? new Date(reg.attendee.studentIdExpiry).toISOString().split("T")[0] : "",
    });
  };

  const saveEdit = (registrationId: string) => {
    updateMutation.mutate({
      registrationId,
      attendee: {
        title: editData.title || undefined,
        role: editData.role || undefined,
        firstName: editData.firstName || undefined,
        lastName: editData.lastName || undefined,
        additionalEmail: editData.additionalEmail?.trim() || null,
        organization: editData.organization || undefined,
        jobTitle: editData.jobTitle || undefined,
        phone: editData.phone || undefined,
        city: editData.city || undefined,
        country: editData.country || undefined,
        specialty: editData.specialty || undefined,
        dietaryReqs: editData.dietaryReqs || undefined,
        associationName: editData.associationName || null,
        memberId: editData.memberId || null,
        studentId: editData.studentId || null,
        studentIdExpiry: editData.studentIdExpiry || null,
      },
    });
  };

  if (isLoading || eventLoading) {
    return (
      <div className="min-h-screen bg-[#f8f9fb] flex items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
      </div>
    );
  }

  const locationParts = [event?.venue, event?.city, event?.country].filter(Boolean);

  // First when there are any: they are issued after the event, by which time
  // they are what a person comes back for. Shown on the not-registered panel
  // too: faculty an organiser added hold an appreciation certificate for an
  // event they never registered for.
  const certificatesCard = certificates.length > 0 && (
    <Card className="gap-0 py-0">
      <CardContent className="space-y-3 p-4 sm:p-6">
        <h3 className="font-semibold text-slate-800">Your certificates</h3>
        <CertificateList certificates={certificates} />
      </CardContent>
    </Card>
  );

  const renderContent = () => {
    if (isError) {
      return (
        <div className="bg-white rounded-xl border border-red-200 p-8 text-center space-y-4">
          <AlertCircle className="h-10 w-10 text-red-400 mx-auto" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900 mb-2">Couldn&apos;t load your registration</h2>
            <p className="text-slate-500 text-sm">
              Something went wrong loading your registration details. Your registration is
              safe. Please try again in a moment.
            </p>
          </div>
          <div className="flex items-center justify-center pt-2">
            <Button onClick={() => refetch()}>
              <RefreshCw className="mr-2 h-4 w-4" /> Try again
            </Button>
          </div>
        </div>
      );
    }
    if (registrations.length === 0) {
      return (
        <div className="space-y-6">
        {certificatesCard}
        {/* A registration made earlier under this address shows only once the
            address is confirmed (src/lib/registrant-access.ts). */}
        <ConfirmEmailNotice />
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-4">
          <AlertCircle className="h-10 w-10 text-slate-300 mx-auto" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900 mb-2">Not registered yet</h2>
            <p className="text-slate-500 text-sm">
              You haven&apos;t registered for{event?.name ? <> <strong>{event.name}</strong></> : " this event"} yet.
            </p>
          </div>
          <div className="flex items-center justify-center pt-2">
            <Button asChild>
              <a href={`/e/${slug}/register`}>Register for this event</a>
            </Button>
          </div>
          {otherEvents.length > 0 && (
            <div className="border-t border-slate-100 pt-4 text-left">
              <p className="text-sm font-medium text-slate-700 mb-2">Your other registrations</p>
              <ul className="space-y-1">
                {otherEvents.map((e) => (
                  <li key={e.slug}>
                    <a href={`/e/${e.slug}/my-registration`} className="text-sm text-primary hover:underline">
                      {e.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        </div>
      );
    }
    return (
      <div className="space-y-6">
        {certificatesCard}
        {registrations.map((reg) => {
          const isEditing = editingId === reg.id;
          const price = readRegistrationBasePrice(reg);
          const currency = reg.pricingTier?.currency ?? reg.ticketType?.currency ?? "USD";
          // Review L2: the SAME shared money math the server uses
          // (computeRegistrationFinancials — pure + client-safe), instead
          // of a hand-rolled copy that could drift from what Stripe
          // actually charges.
          const regFin = computeRegistrationFinancials({
            subtotal: price,
            discount: Number(reg.discountAmount ?? 0),
            taxRate: reg.event.taxRate != null ? Number(reg.event.taxRate) : null,
            taxLabel: reg.event.taxLabel ?? null,
            currency,
            totalPaid: 0,
          });
          const netPrice = regFin.taxableBase;
          const regDiscount = regFin.subtotal - regFin.taxableBase; // display cap: never exceeds the price
          const isPaid = reg.paymentStatus === "PAID";
          const isComplimentary = reg.paymentStatus === "COMPLIMENTARY" || netPrice === 0;
          // INCLUSIVE = sponsor paid offline; REFUNDED = re-payment needs the
          // organizer. Neither may show a live Pay Now (mirrors the server-side
          // NO_PAYMENT_DUE_STATUSES gate on the checkout route).
          const isSponsored = reg.paymentStatus === "INCLUSIVE";
          const isRefunded = reg.paymentStatus === "REFUNDED";
          const isConfirmed = reg.status === "CONFIRMED";
          // Group member: the company pays via the consolidated invoice —
          // never show Pay Now (mirrors the checkout COVERED_BY_GROUP gate).
          const isGroupCovered = !!reg.groupId;
          const showPayment =
            !isPaid && !isComplimentary && !isSponsored && !isRefunded && !isGroupCovered && reg.status !== "CANCELLED";
          // A registration still OUTSTANDING under a code that takes the
          // whole fee (one from before Nov 16, 2026, when such a code began
          // to settle the registration) keeps the Remove control, so a
          // mistaken code can be undone (July-1 review MED).
          // COMPLIMENTARY / PAID / sponsored / refunded regs never show it.
          const promoRemovableWhileFree =
            !!reg.promoCode &&
            !showPayment &&
            netPrice === 0 &&
            reg.paymentStatus !== "COMPLIMENTARY" &&
            !isPaid && !isSponsored && !isRefunded &&
            reg.status !== "CANCELLED";
          const regTaxRate = regFin.taxRate;
          const regTaxAmount = regFin.taxAmount;
          const regTotal = regFin.total;
          const regHasTax = regFin.taxRate > 0;
          const regTaxLabel = regFin.taxLabel;

          return (
            // No card padding: the status bar is the card's top edge (the
            // default py-6 left an empty strip above it).
            <Card key={reg.id} className="gap-0 overflow-hidden py-0">
              {/* Status bar */}
              <div className="px-4 sm:px-6 py-4 border-b bg-slate-50/50">
                <div className="flex flex-wrap gap-2">
                  <Badge className={statusColors[reg.status]} variant="outline">{reg.status}</Badge>
                  <Badge variant="outline">{reg.ticketType?.name ?? "Not set"}</Badge>
                  {reg.pricingTier && <Badge variant="secondary">{reg.pricingTier.name}</Badge>}
                </div>
              </div>

              <CardContent className="p-4 sm:p-6 space-y-6">
                {/* Confirmation / Payment */}
                {(isConfirmed || isPaid || isSponsored || isRefunded || isGroupCovered) && !showPayment && (
                  <div className="bg-green-50 border border-green-200 rounded-lg p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <CheckCircle className="h-6 w-6 text-green-600 shrink-0" />
                      <div>
                        <p className="font-semibold text-green-800">Registration Confirmed</p>
                        <p className="text-sm text-green-700">
                          {confirmedPaymentMessage({ isGroupCovered, isPaid, isSponsored, isRefunded, isComplimentary, group: reg.group })}
                        </p>
                      </div>
                    </div>
                    {isPaid && price > 0 && (
                      <InvoiceDownloadButtons
                        registrationId={reg.id}
                        eventSlug={slug}
                        stretch
                      />
                    )}
                    {promoRemovableWhileFree && (
                      <div className="text-sm sm:text-right shrink-0">
                        <p className="font-medium text-emerald-700">
                          Promo code {reg.promoCode!.code} applied
                        </p>
                        <button
                          type="button"
                          className="text-green-700 underline underline-offset-2 hover:text-green-900 disabled:opacity-50"
                          disabled={promoBusy === reg.id}
                          onClick={() => handleRemovePromo(reg.id)}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {showPayment && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-4">
                    {/* Mobile first: the amounts, then a full-width Pay Now. */}
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-3">
                        <CreditCard className="mt-0.5 h-6 w-6 text-amber-600 shrink-0" />
                        <div>
                          <p className="font-semibold text-amber-800">{reg.paymentOnHold ? "Registration fee" : "Payment Required"}</p>
                          <div className="text-sm text-amber-700 space-y-0.5">
                            <p>Subtotal: {formatCurrency(price, currency)}</p>
                            {regDiscount > 0 && (
                              <p className="text-emerald-700">
                                Promo{reg.promoCode?.code ? ` ${reg.promoCode.code}` : ""}: −{formatCurrency(regDiscount, currency)}
                              </p>
                            )}
                            {regHasTax && (
                              <p>{regTaxLabel} ({regTaxRate}%): {formatCurrency(regTaxAmount, currency)}</p>
                            )}
                            <p className="font-semibold">{reg.paymentOnHold ? "Total" : "Total Due"}: {formatCurrency(regTotal, currency)}</p>
                          </div>
                        </div>
                      </div>
                      {/* `event` is null when the public API refused the slug (the event
                          is over or not published): its checkout refuses too, and Pay
                          Now ended in "Registration not found". */}
                      {/* A closed event says closed, held or not: nothing is being reviewed any more. */}
                      {!eventLoading && !event && (
                        <p className="text-sm text-amber-900">Online payment for this event is closed. Please contact the organiser.</p>
                      )}
                      {reg.paymentOnHold && (eventLoading || event) && (
                        <p className="text-sm text-amber-900 sm:max-w-xs">{AUTHOR_PAYMENT_HOLD_NOTE}</p>
                      )}
                      <Button className={cn("btn-gradient h-11 w-full sm:h-9 sm:w-auto", (reg.paymentOnHold || (!eventLoading && !event)) && "hidden")} disabled={checkoutLoading === reg.id} onClick={async () => {
                        setCheckoutLoading(reg.id);
                        try {
                          const res = await fetch(`/api/public/events/${reg.event.slug}/checkout`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ registrationId: reg.id }),
                          });
                          const data = await res.json();
                          if (!res.ok) { toast.error(data.error || "Failed"); setCheckoutLoading(null); return; }
                          window.location.href = data.checkoutUrl;
                        } catch (err) {
                          console.error("[MyRegistration] Checkout failed:", err);
                          toast.error("Something went wrong.");
                          setCheckoutLoading(null);
                        }
                      }}>
                        {checkoutLoading === reg.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CreditCard className="mr-2 h-4 w-4" />} Pay Now
                      </Button>
                    </div>

                    {/* Promo code — apply/remove before paying */}
                    <div className="border-t border-amber-200 pt-3">
                      {reg.promoCode ? (
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-medium text-emerald-700">Promo code {reg.promoCode.code} applied</span>
                          <button
                            type="button"
                            className="text-amber-700 underline underline-offset-2 hover:text-amber-900 disabled:opacity-50"
                            disabled={promoBusy === reg.id}
                            onClick={() => handleRemovePromo(reg.id)}
                          >
                            Remove
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Input
                            placeholder="Have a promo code?"
                            value={promoInput[reg.id] ?? ""}
                            onChange={(e) => setPromoInput((p) => ({ ...p, [reg.id]: e.target.value }))}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleApplyPromo(reg.id); } }}
                            disabled={promoBusy === reg.id}
                            className="h-9 max-w-[220px] bg-white uppercase placeholder:normal-case"
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-9"
                            disabled={promoBusy === reg.id || !(promoInput[reg.id] ?? "").trim()}
                            onClick={() => handleApplyPromo(reg.id)}
                          >
                            {promoBusy === reg.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Apply"}
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Payments */}
                {isPaid && reg.payments.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-slate-700">Payment History</h3>
                    {reg.payments.map((p) => (
                      <div key={p.id} className="flex items-center justify-between text-sm bg-slate-50 rounded-lg p-3">
                        <div>
                          <span className="font-medium">{formatCurrency(Number(p.amount), p.currency)}</span>
                          <span className="text-muted-foreground ml-2">{format(new Date(p.createdAt), "MMM d, yyyy")}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge className="bg-green-100 text-green-800" variant="outline">{p.status}</Badge>
                          {p.receiptUrl && (
                            <a href={p.receiptUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline flex items-center gap-1 text-xs">
                              <ExternalLink className="h-3 w-3" /> Receipt
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Registration ID + Barcode + Quote */}
                {/* Stacks on a phone: in one row the buttons ran off the right
                    edge (owner screenshot, Oct 26, 2026). */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between bg-slate-50 rounded-lg p-3 gap-4">
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-3 min-w-0">
                    {reg.serialId != null && (
                      <div>
                        <p className="text-xs text-muted-foreground">Registration ID</p>
                        <p className="font-mono text-sm font-semibold tracking-wider">
                          {formatSerialId(reg.serialId)}
                        </p>
                      </div>
                    )}
                    {reg.qrCode && (
                      <div className="flex items-start gap-3 min-w-0">
                        <Barcode className="hidden sm:block h-5 w-5 text-slate-500 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-xs text-muted-foreground mb-1">Entry Barcode</p>
                          {/* Scannable Code 128 image (matches the printed
                              badge). The endpoint 404s when no barcode
                              exists, but we gate on the value so it's only
                              requested when present. `unoptimized` — the
                              PNG is already small and must NOT pass through
                              Next's optimizer, which would re-encode it and
                              risk blurring the bars enough to break scanning. */}
                          <Image
                            src={`/api/registrant/registrations/${reg.id}/barcode`}
                            alt="Entry barcode"
                            width={260}
                            height={64}
                            unoptimized
                            className="h-auto w-full max-w-[260px] rounded bg-white p-2 border border-slate-200"
                          />
                          <p className="mt-1 text-xs text-muted-foreground">
                            Show this at the registration desk for check-in.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 [&>*]:w-full sm:[&>*]:w-auto">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={resendConfirmation.isPending}
                      onClick={() => resendConfirmation.mutate(reg.id)}
                    >
                      {resendConfirmation.isPending && resendConfirmation.variables === reg.id ? (
                        <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Sending…</>
                      ) : (
                        <><Mail className="mr-2 h-3.5 w-3.5" /> Email me confirmation</>
                      )}
                    </Button>
                    {price > 0 && (
                      <Button variant="outline" size="sm" asChild>
                        {/*
                          Public unauth-tolerant route — when the user's
                          JWT session lapses on a stale tab, the
                          previous auth-required route returned JSON 401
                          and the browser saved it as `quote.json`.
                          `/document` serves the latest finalized
                          document (PAID Invoice if it exists, else
                          Quote PDF) with the correct attachment headers
                          regardless of session state. Registration
                          CUIDs are unguessable + slug+id must match
                          + 30 req/hr/IP rate-limited.
                        */}
                        <a
                          href={`/api/public/events/${slug}/registrations/${reg.id}/document`}
                          download
                        >
                          <Download className="mr-2 h-3.5 w-3.5" /> Quote
                        </a>
                      </Button>
                    )}
                  </div>
                </div>

                {/* Personal Details */}
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-700">Personal Details</h3>
                    {!isEditing ? (
                      <Button variant="outline" size="sm" onClick={() => startEdit(reg)}>
                        <Pencil className="mr-2 h-3.5 w-3.5" /> Edit
                      </Button>
                    ) : (
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => saveEdit(reg.id)} disabled={updateMutation.isPending} className="bg-green-600 hover:bg-green-700">
                          <Save className="mr-2 h-3.5 w-3.5" /> {updateMutation.isPending ? "Saving..." : "Save"}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setEditingId(null)} disabled={updateMutation.isPending}>
                          <X className="mr-2 h-3.5 w-3.5" /> Cancel
                        </Button>
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="grid gap-4">
                      <div className={fieldRules.title.shown ? "grid grid-cols-1 sm:grid-cols-[100px_1fr_1fr] gap-3" : "grid grid-cols-1 sm:grid-cols-2 gap-3"}>
                        {fieldRules.title.shown && <div className="space-y-1"><Label className="text-xs">Title</Label><TitleSelect value={editData.title || ""} onChange={(v) => setEditData({ ...editData, title: v })} /></div>}
                        <div className="space-y-1"><Label className="text-xs">First Name</Label><Input value={editData.firstName || ""} disabled={reg.nameLocked} className={reg.nameLocked ? "bg-muted" : undefined} onChange={(e) => setEditData({ ...editData, firstName: e.target.value })} /></div>
                        <div className="space-y-1"><Label className="text-xs">Last Name</Label><Input value={editData.lastName || ""} disabled={reg.nameLocked} className={reg.nameLocked ? "bg-muted" : undefined} onChange={(e) => setEditData({ ...editData, lastName: e.target.value })} /></div>
                      </div>
                      {reg.nameLocked && (
                        <p className="text-[11px] text-muted-foreground">Your name here follows your speaker record. To change it, contact the event organiser.</p>
                      )}
                      <div className="space-y-1"><Label className="text-xs">Email</Label><Input value={reg.attendee.email} disabled className="bg-muted" /></div>
                      <div className="space-y-1">
                        <Label className="text-xs">Additional Email</Label>
                        <Input
                          type="email"
                          placeholder="alternate@example.com"
                          value={editData.additionalEmail || ""}
                          onChange={(e) => setEditData({ ...editData, additionalEmail: e.target.value })}
                        />
                        <p className="text-[11px] text-muted-foreground">Optional. We&apos;ll also send registration emails here.</p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1"><Label className="text-xs">Organization</Label><Input value={editData.organization || ""} onChange={(e) => setEditData({ ...editData, organization: e.target.value })} /></div>
                        <div className="space-y-1"><Label className="text-xs">Position</Label><Input value={editData.jobTitle || ""} onChange={(e) => setEditData({ ...editData, jobTitle: e.target.value })} /></div>
                      </div>
                      <div className="space-y-1"><Label className="text-xs">Phone</Label><Input value={editData.phone || ""} onChange={(e) => setEditData({ ...editData, phone: e.target.value })} /></div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1"><Label className="text-xs">Country</Label><CountrySelect value={editData.country || ""} onChange={(v) => setEditData({ ...editData, country: v })} /></div>
                        <div className="space-y-1"><Label className="text-xs">City</Label><Input value={editData.city || ""} onChange={(e) => setEditData({ ...editData, city: e.target.value })} /></div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {fieldRules.specialty.shown && <div className="space-y-1"><Label className="text-xs">{specialtyField.caption}</Label><SpecialtySelect value={editData.specialty || ""} onChange={(v) => setEditData({ ...editData, specialty: v })} /></div>}
                        {fieldRules.role.shown && <div className="space-y-1"><Label className="text-xs">{roleField.caption}</Label><RoleSelect value={editData.role || ""} held={reg.attendee.role} onChange={(v) => setEditData({ ...editData, role: v })} /></div>}
                      </div>
                      {showsField(event?.formFields, "dietaryReqs") && (
                        <div className="space-y-1"><Label className="text-xs">Dietary Requirements</Label><Input value={editData.dietaryReqs || ""} onChange={(e) => setEditData({ ...editData, dietaryReqs: e.target.value })} /></div>
                      )}
                      {(editData.associationName || editData.memberId) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1"><Label className="text-xs">Association Name</Label><Input value={editData.associationName || ""} onChange={(e) => setEditData({ ...editData, associationName: e.target.value })} placeholder="e.g. AMA" /></div>
                          <div className="space-y-1"><Label className="text-xs">Member ID</Label><Input value={editData.memberId || ""} onChange={(e) => setEditData({ ...editData, memberId: e.target.value })} placeholder="e.g. MEM-12345" /></div>
                        </div>
                      )}
                      {/* Show it when the person HAS one, rather than
                          re-deriving the policy here. The old name match
                          meant a "Resident" registrant whose organizer
                          collected a student ID could never see or edit
                          it on their own portal — the value existed and
                          the row simply never rendered. */}
                      {(editData.studentId || editData.studentIdExpiry) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1"><Label className="text-xs">Student ID</Label><Input value={editData.studentId || ""} onChange={(e) => setEditData({ ...editData, studentId: e.target.value })} placeholder="e.g. STU-2024-001" /></div>
                          <div className="space-y-1"><Label className="text-xs">Student ID Expiry</Label><Input type="date" value={editData.studentIdExpiry || ""} onChange={(e) => setEditData({ ...editData, studentIdExpiry: e.target.value })} /></div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm [&_p]:break-words">
                      <div><span className="text-muted-foreground">Name</span><p className="font-medium">{formatPersonName(reg.attendee.title, reg.attendee.firstName, reg.attendee.lastName)}</p></div>
                      <div><span className="text-muted-foreground">Email</span><p className="font-medium">{reg.attendee.email}</p></div>
                      {reg.attendee.organization && <div><span className="text-muted-foreground">Organization</span><p className="font-medium">{reg.attendee.organization}</p></div>}
                      {reg.attendee.jobTitle && <div><span className="text-muted-foreground">Position</span><p className="font-medium">{reg.attendee.jobTitle}</p></div>}
                      {reg.attendee.phone && <div><span className="text-muted-foreground">Phone</span><p className="font-medium">{reg.attendee.phone}</p></div>}
                      {reg.attendee.country && <div><span className="text-muted-foreground">Location</span><p className="font-medium">{[reg.attendee.city, reg.attendee.country].filter(Boolean).join(", ")}</p></div>}
                      {reg.attendee.specialty && <div><span className="text-muted-foreground">{specialtyField.caption}</span><p className="font-medium">{reg.attendee.specialty}</p></div>}
                      {reg.attendee.dietaryReqs && <div><span className="text-muted-foreground">Dietary Requirements</span><p className="font-medium">{reg.attendee.dietaryReqs}</p></div>}
                      {(reg.attendee.associationName || reg.attendee.memberId) && (
                        <>
                          <div><span className="text-muted-foreground">Association</span><p className="font-medium">{reg.attendee.associationName || "Not provided"}</p></div>
                          <div><span className="text-muted-foreground">Member ID</span><p className="font-medium">{reg.attendee.memberId || "Not provided"}</p></div>
                        </>
                      )}
                      {(reg.attendee.studentId || reg.attendee.studentIdExpiry) && (
                        <>
                          <div><span className="text-muted-foreground">Student ID</span><p className="font-medium">{reg.attendee.studentId || "Not provided"}</p></div>
                          <div><span className="text-muted-foreground">Student ID Expiry</span><p className="font-medium">{reg.attendee.studentIdExpiry ? new Date(reg.attendee.studentIdExpiry).toLocaleDateString() : "Not provided"}</p></div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    );
  };

  const renderFooter = () => {
    if (event?.footerHtml) {
      return (
        <div className="w-full border-t border-slate-200/60 bg-white text-center py-6">
          {/* Footer content constrained to the BODY's width (max-w-5xl). */}
          <div className="prose prose-slate max-w-5xl mx-auto px-4 sm:px-6 [&>*]:mb-4 [&>*:last-child]:mb-0 [&_a]:text-primary [&_a]:underline"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(event.footerHtml) }} />
        </div>
      );
    }
    if (event) {
      return (
        <div className="w-full border-t border-slate-200/60 bg-white text-center px-4 py-6 text-sm text-slate-500">
          © {new Date().getFullYear()} {event.organization.name} · {event.name}
        </div>
      );
    }
    return null;
  };

  return (
    <div className="public-form min-h-screen flex flex-col bg-[#f8f9fb]">
      {/* Top bar — account context + sign out. Kept slim so it doesn't
          compete with the event banner below. */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-12 flex items-center justify-between">
          <div className="text-sm font-medium text-slate-600">My Registration</div>
          {session?.user?.email && (
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline text-sm text-slate-500 truncate max-w-[240px]">
                {session.user.email}
              </span>
              {/* Every event and the certificates sent, on one page. A button
                  in the brand colour, not a ghost link: as plain text beside
                  the email it read as part of the account line (owner). */}
              <Button
                asChild
                variant="outline"
                size="sm"
                className="border-primary/40 bg-primary/5 font-medium text-primary hover:bg-primary/10 hover:text-primary"
              >
                <a href="/my-account">
                  <LayoutList className="h-4 w-4 sm:mr-1.5" />
                  <span className="hidden sm:inline">All my events</span>
                  <span className="sm:hidden">My events</span>
                </a>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                // `event` is null when the public API refused the slug (over, or not
                // published): that event has no sign-in page to land on, so the
                // one sign-in door with My account as the way back.
                onClick={() => signOut({ callbackUrl: event ? `/e/${slug}/login?redirect=registration` : PORTAL_SIGN_IN })}
              >
                <LogOut className="h-4 w-4 sm:mr-1.5" />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Banner */}
      {event?.bannerImage || event?.bannerImageMobile ? (
        <EventBannerBand banner={event.bannerImage} bannerMobile={event.bannerImageMobile} name={event.name} />
      ) : (
        <div className="bg-white border-b border-slate-100">
          <div className="h-1 bg-gradient-primary" />
        </div>
      )}

      {/* Event Info Strip */}
      {event && (
        <div className="bg-white border-b border-slate-200/60 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3">
              <h2 className="text-base font-semibold text-slate-800 mr-auto">{event.name}</h2>
              <div className="flex items-center gap-1.5 text-sm text-slate-500">
                <Calendar className="h-3.5 w-3.5 text-primary/70" />
                <span>{format(new Date(event.startDate), "MMM d, yyyy")}</span>
              </div>
              {locationParts.length > 0 && (
                <div className="flex items-center gap-1.5 text-sm text-slate-500">
                  <MapPin className="h-3.5 w-3.5 text-primary/70" />
                  <span>{locationParts.join(", ")}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 py-8">
        {renderContent()}
      </div>

      {/* Footer — use configured event footer when set, otherwise a minimal
          org-attribution bar so the page always has a bottom edge. */}
      {renderFooter()}
    </div>
  );
}
