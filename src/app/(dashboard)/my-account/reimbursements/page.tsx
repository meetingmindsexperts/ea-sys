"use client";

import { PageHeader } from "@/components/ui/typography";
import { MyReimbursements } from "@/components/registrant/my-reimbursements";

/**
 * My reimbursements (/my-account/reimbursements, Dec 1, 2026): a speaker's
 * claims and the payment details kept for the next one. Linked from the
 * sidebar and the account menu only for a person with a claim or details on
 * file (the portal summary's `hasReimbursements`); the page itself says so
 * plainly when there is nothing. docs/SPEAKER_REIMBURSEMENT.md §9.
 */
export default function MyReimbursementsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 sm:py-2">
      <PageHeader title="My reimbursements" description="Your speaker fee and expense claims, and the payment details we pay them to." />
      <MyReimbursements />
    </div>
  );
}
