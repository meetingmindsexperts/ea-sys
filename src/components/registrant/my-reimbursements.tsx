"use client";

/**
 * My reimbursements (/my-account/reimbursements, Dec 1, 2026;
 * docs/SPEAKER_REIMBURSEMENT.md §9). Until the same day this was a section at
 * the foot of My details, where nobody would look for it.
 *
 * A speaker's reimbursement claims with the link to each form, and their own
 * passport and bank transfer details, kept from the last claim so the next one
 * only needs a signature. The details are shown only once the account has
 * proven it owns its address: they are kept under the address, not the
 * account. Someone who is not a speaker (`/api/registrant/payee-profile`
 * answers `available: false`) is told there is nothing here; the sidebar and
 * the account menu link to this page only for a person it applies to.
 *
 * A save applies to the NEXT claim. A claim already submitted keeps what was
 * signed.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Banknote, Check, ExternalLink, Eye, FileText, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CountrySelect } from "@/components/ui/country-select";
import { ConfirmEmailNotice } from "@/components/registrant/confirm-email-notice";
import { payeeProfileInputSchema, type BankDetails, type PayeeProfileInput } from "@/lib/reimbursement/constants";

interface Claim {
  id: string;
  eventName: string;
  eventStartDate: string;
  status: "PENDING" | "SUBMITTED";
  submittedAt: string | null;
  honorarium: string | null;
  formPath: string;
}

interface OwnProfile {
  fullName: string;
  nationality: string;
  passportNumber: string;
  country: string;
  bankDetails: Record<keyof BankDetails, string>;
  passport: { filename: string; updatedAt: string | null } | null;
  updatedAt: string;
}

type View =
  | { available: false }
  | { available: true; confirmed: false }
  | { available: true; confirmed: true; profile: OwnProfile | null; claims: Claim[]; detailsUnavailable?: boolean };

const QUERY_KEY = ["payee-profile"];

const EMPTY: PayeeProfileInput = {
  fullName: "",
  nationality: "",
  passportNumber: "",
  country: "",
  bankDetails: {
    beneficiaryName: "",
    beneficiaryAddress: "",
    bankName: "",
    bankAddress: "",
    bankCountry: "",
    accountNumber: "",
    iban: "",
    swift: "",
    routingNumber: "",
    sortCode: "",
    intermediaryBank: "",
  },
};

/** The bank fields that are plain text inputs, in the claim form's order and words. */
const BANK_TEXT_FIELDS: { name: keyof BankDetails; label: string; required?: boolean }[] = [
  { name: "beneficiaryName", label: "Beneficiary name (full legal name of account holder)", required: true },
  { name: "beneficiaryAddress", label: "Beneficiary address" },
  { name: "bankName", label: "Bank name", required: true },
  { name: "bankAddress", label: "Bank address" },
  { name: "accountNumber", label: "Account number (or provide IBAN)" },
  { name: "iban", label: "IBAN (if applicable)" },
  { name: "swift", label: "SWIFT / BIC code", required: true },
  { name: "routingNumber", label: "Routing number (US / USD accounts)" },
  { name: "sortCode", label: "SORT code (UK accounts)" },
  { name: "intermediaryBank", label: "Intermediary bank (if any)" },
];

function formValues(profile: OwnProfile | null): PayeeProfileInput {
  if (!profile) return EMPTY;
  return {
    fullName: profile.fullName,
    nationality: profile.nationality,
    passportNumber: profile.passportNumber,
    country: profile.country,
    bankDetails: { ...EMPTY.bankDetails, ...profile.bankDetails },
  };
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function MyReimbursements() {
  const { data: view, isError } = useQuery<View>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/registrant/payee-profile");
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return res.json();
    },
    // Bank details: always asked for again, never shown from an old answer.
    staleTime: 0,
    gcTime: 0,
  });

  if (isError) return <Notice>We could not load your reimbursements. Please refresh the page.</Notice>;
  if (!view) {
    return (
      <div className="flex justify-center py-20" role="status" aria-label="Loading">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!view.available) {
    return <Notice>You have no reimbursement claims. When an event invites you to claim a fee or expenses, it shows here.</Notice>;
  }

  return (
    <section className="space-y-3" aria-labelledby="payment-details-title">
      {view.confirmed ? (
        <>
          <ClaimsList claims={view.claims} />
          <div className="pt-3">
            <h2 id="payment-details-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Banknote className="h-5 w-5 text-primary" aria-hidden /> Payment details
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              We keep these from your last claim, so the next form only needs your signature.
            </p>
          </div>
          {view.detailsUnavailable ? (
            <Card className="gap-0 py-0">
              <CardContent className="p-4 text-sm sm:p-6">
                Your saved payment details cannot be shown right now. They have not been changed. Please try again later, or
                contact the organising team.
              </CardContent>
            </Card>
          ) : (
            <DetailsForm profile={view.profile} />
          )}
        </>
      ) : (
        <Card className="gap-0 py-0">
          <CardContent className="space-y-3 p-4 text-sm sm:p-6">
            <p id="payment-details-title">Confirm your email address to see your claims and your payment details.</p>
            <ConfirmEmailNotice />
          </CardContent>
        </Card>
      )}
    </section>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="py-10 text-center text-sm text-muted-foreground">{children}</CardContent>
    </Card>
  );
}

function ClaimsList({ claims }: { claims: Claim[] }) {
  if (claims.length === 0) return null;
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-4 sm:p-6">
        <h2 className="mb-3 border-b pb-2 text-sm font-semibold">Your claims</h2>
        <ul className="divide-y">
          {claims.map((claim) => {
            const submitted = claim.status === "SUBMITTED";
            return (
              <li key={claim.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{claim.eventName}</p>
                  <p className="text-xs text-muted-foreground">
                    {shortDate(claim.eventStartDate)}
                    {claim.honorarium ? ` · Honorarium ${claim.honorarium}` : ""}
                    {submitted && claim.submittedAt ? ` · Submitted ${shortDate(claim.submittedAt)}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      submitted ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {submitted ? "Submitted" : "Waiting for you"}
                  </span>
                  <Button asChild size="sm" variant={submitted ? "outline" : "default"}>
                    <Link href={claim.formPath} target="_blank" rel="noopener noreferrer">
                      {submitted ? "Open" : "Sign and submit"}
                      <ExternalLink className="ml-1.5 h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function DetailsForm({ profile }: { profile: OwnProfile | null }) {
  const queryClient = useQueryClient();
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<PayeeProfileInput>({ resolver: zodResolver(payeeProfileInputSchema), defaultValues: formValues(profile) });

  // The details as last loaded or saved become the form's starting point.
  useEffect(() => {
    reset(formValues(profile));
  }, [profile, reset]);

  const onSubmit = async (values: PayeeProfileInput) => {
    try {
      const res = await fetch("/api/registrant/payee-profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        console.error("payment-details:save-failed", res.status, json?.code);
        toast.error(json?.error || "Could not save your payment details.");
        return;
      }
      toast.success("Payment details saved", {
        description: json?.passportCopyRemoved
          ? "Your passport number changed, so please upload a copy of the new passport."
          : "They will be offered on your next claim form.",
      });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    } catch (err) {
      console.error("payment-details:save-error", err);
      toast.error("Could not save your payment details. Please try again.");
    }
  };

  const bankErrors = errors.bankDetails;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
      <Card className="gap-0 py-0">
        <CardContent className="space-y-5 p-4 sm:p-6">
          <h3 className="border-b pb-2 text-sm font-semibold">Passport</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Full name (as on passport)" required error={errors.fullName && "Enter your name as on your passport."} {...register("fullName")} />
            <TextField label="Passport number" required error={errors.passportNumber && "Enter your passport number."} {...register("passportNumber")} />
            <div className="space-y-1.5">
              <Label>
                Nationality <span className="text-destructive">*</span>
              </Label>
              <Controller
                control={control}
                name="nationality"
                render={({ field }) => <CountrySelect value={field.value} onChange={field.onChange} placeholder="Select nationality" />}
              />
              {errors.nationality && <FieldError>Choose your nationality.</FieldError>}
            </div>
            <div className="space-y-1.5">
              <Label>Country of residence</Label>
              <Controller
                control={control}
                name="country"
                render={({ field }) => <CountrySelect value={field.value ?? ""} onChange={field.onChange} />}
              />
            </div>
          </div>
          <PassportCopy passport={profile?.passport ?? null} />

          <h3 className="border-b pb-2 text-sm font-semibold">Bank transfer</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {BANK_TEXT_FIELDS.map((f) => (
              <TextField
                key={f.name}
                label={f.label}
                required={f.required}
                error={bankErrors?.[f.name] && (f.name === "accountNumber" ? "Give an account number or an IBAN." : "This field is required.")}
                {...register(`bankDetails.${f.name}`)}
              />
            ))}
            <div className="space-y-1.5">
              <Label>Bank country</Label>
              <Controller
                control={control}
                name="bankDetails.bankCountry"
                render={({ field }) => <CountrySelect value={field.value ?? ""} onChange={field.onChange} placeholder="Select bank country" />}
              />
            </div>
          </div>
        </CardContent>
      </Card>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          Used on your next claim. A claim you already submitted keeps the details you signed.
        </p>
        <Button type="submit" disabled={isSubmitting || !isDirty} className="h-11 w-full sm:h-9 sm:w-auto">
          {isSubmitting && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />}
          Save payment details
        </Button>
      </div>
    </form>
  );
}

/** The passport copy on file: its name, a link to view it and a button to replace it. */
function PassportCopy({ passport }: { passport: { filename: string; updatedAt: string | null } | null }) {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/registrant/payee-profile/passport", { method: "POST", body });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        console.error("payment-details:passport-upload-failed", res.status, json?.code);
        toast.error(json?.error || "Could not upload the passport copy.");
        return;
      }
      toast.success("Passport copy saved");
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    } catch (err) {
      console.error("payment-details:passport-upload-error", err);
      toast.error("Could not upload the passport copy. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg px-3.5 py-3 ${
        passport ? "border border-emerald-300 bg-emerald-50/50" : "border-[1.5px] border-dashed"
      }`}
    >
      <div className="min-w-0 text-sm">
        <p className="flex items-center gap-2 font-medium">
          {passport && (
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white">
              <Check className="h-3 w-3" aria-hidden />
            </span>
          )}
          Passport copy (photo page)
        </p>
        <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
          {passport ? (
            <>
              <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate">{passport.filename}</span>
              {passport.updatedAt && <span className="shrink-0">· saved {shortDate(passport.updatedAt)}</span>}
            </>
          ) : (
            "None on file yet. PDF, JPG or PNG, up to 10MB."
          )}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {passport && (
          <Button asChild size="sm" variant="ghost">
            {/* Opens the person's own copy in a new tab. A plain link: the route streams the file. */}
            <a href="/api/registrant/payee-profile/passport" target="_blank" rel="noopener noreferrer">
              <Eye className="mr-1.5 h-4 w-4" aria-hidden />
              View
            </a>
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => input.current?.click()}>
          {uploading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : <Upload className="mr-1.5 h-4 w-4" aria-hidden />}
          {passport ? "Replace" : "Upload"}
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
        className="hidden"
        aria-label="Passport copy"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function FieldError({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs text-destructive" role="alert">
      {children}
    </p>
  );
}

type TextFieldProps = React.ComponentProps<typeof Input> & { label: string; required?: boolean; error?: React.ReactNode };

function TextField({ label, required, error, name, ...props }: TextFieldProps) {
  const inputId = `payee-${name}`;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={inputId}>
        {label} {required && <span className="text-destructive">*</span>}
      </Label>
      <Input id={inputId} name={name} aria-invalid={!!error} {...props} />
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}
