// "Suggest a correction" / "Add our program" — opened from an outreach email's
// link (/rebates-incentives?state=XX&correct=1&c=<contact id>). Lands in CMS
// Submissions as formType "listing-correction"; api/lead.ts marks the outreach
// contact "corrected" when the email matches theirs.

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FloatingInput, FloatingTextarea } from "@/components/forms/FloatingField";
import { submitLead } from "@/lib/submitLead";

interface Props {
  state: string;
  contactId?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "add" when opened from an email's "Add your program" link (?kind=add). */
  initialKind?: "correction" | "add";
}

type Kind = "correction" | "add";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const ListingCorrectionDialog = ({ state, contactId, open, onOpenChange, initialKind = "correction" }: Props) => {
  const [kind, setKind] = useState<Kind>(initialKind);
  const [f, setF] = useState({ program: "", details: "", name: "", email: "", org: "" });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof f, string>>>({});
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!f.program.trim()) next.program = "Enter the program's name.";
    if (!f.details.trim()) next.details = "Tell us what should change.";
    if (!EMAIL.test(f.email.trim())) next.email = "Enter a valid email so we can follow up.";
    setErrors(next);
    if (Object.keys(next).length) {
      document.getElementById(`lc-${Object.keys(next)[0]}`)?.focus();
      return;
    }
    setStatus("sending");
    const [firstName, ...rest] = f.name.trim().split(/\s+/);
    const ok = await submitLead("listing-correction", {
      kind, state, program: f.program.trim(), details: f.details.trim(),
      email: f.email.trim(), firstName: firstName ?? "", lastName: rest.join(" "), company: f.org.trim(),
      message: `${kind === "add" ? "Add program" : "Correction"} (${state}): ${f.program.trim()} — ${f.details.trim()}`,
      ...(contactId ? { outreachContact: contactId } : {}),
    });
    setStatus(ok ? "sent" : "failed");
  };

  const err = (k: keyof typeof f) =>
    errors[k] ? <p id={`lc-${k}-err`} role="alert" className="mt-1 text-sm text-destructive">{errors[k]}</p> : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{kind === "add" ? "Add your program" : "Suggest a correction"}</DialogTitle>
          <DialogDescription>Tell us what our listing should say. An editor reviews every note before anything changes.</DialogDescription>
        </DialogHeader>

        {status === "sent" ? (
          <div role="status" className="py-4">
            <p className="font-semibold text-foreground">Thanks — we've got it.</p>
            <p className="mt-1 text-muted-foreground">An editor will check it and update the listing. We'll email you if we have questions.</p>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            <fieldset>
              <legend className="text-sm font-semibold text-foreground mb-2">What would you like to do?</legend>
              <div className="flex flex-wrap gap-4">
                {([["correction", "Something is wrong"], ["add", "Add our program"]] as const).map(([v, label]) => (
                  <label key={v} className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer">
                    <input type="radio" name="lc-kind" value={v} checked={kind === v} onChange={() => setKind(v)} className="h-4 w-4 accent-primary" />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <FloatingInput id="lc-program" label="Program name" required value={f.program} onChange={set("program")}
                aria-invalid={!!errors.program || undefined} aria-describedby={errors.program ? "lc-program-err" : undefined} />
              {err("program")}
            </div>
            <div>
              <FloatingTextarea id="lc-details" label="What should change?" required rows={4} value={f.details} onChange={set("details")}
                aria-invalid={!!errors.details || undefined} aria-describedby={errors.details ? "lc-details-err" : undefined} />
              {err("details")}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <FloatingInput id="lc-name" label="Your name" autoComplete="name" value={f.name} onChange={set("name")} />
              <FloatingInput id="lc-org" label="Organization" autoComplete="organization" value={f.org} onChange={set("org")} />
            </div>
            <div>
              <FloatingInput id="lc-email" label="Your email" type="email" autoComplete="email" required value={f.email} onChange={set("email")}
                aria-invalid={!!errors.email || undefined} aria-describedby={errors.email ? "lc-email-err" : undefined} />
              {err("email")}
            </div>

            {status === "failed" && <p role="alert" className="text-sm text-destructive">That didn't send. Please try again in a moment.</p>}
            <Button type="submit" className="w-full" disabled={status === "sending"}>
              {status === "sending" ? "Sending…" : "Send to our editors"}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ListingCorrectionDialog;
