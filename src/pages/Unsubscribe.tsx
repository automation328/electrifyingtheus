// /unsubscribe?t=<token> — the link in every outreach email.
// Unsubscribes on a button click, not on page load: mail security scanners open
// every link in an email, and would otherwise unsubscribe people who never asked.
// (The List-Unsubscribe-Post header covers true one-click unsubscribes in mail apps.)

import { useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";

const Unsubscribe = () => {
  const [params] = useSearchParams();
  const token = params.get("t") ?? "";
  const valid = /^[0-9a-f]{36}$/.test(token);
  const [state, setState] = useState<"idle" | "sending" | "done" | "failed">("idle");

  const unsubscribe = async () => {
    setState("sending");
    try {
      const r = await fetch("/api/lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ formType: "outreach-unsubscribe", token }),
      });
      setState(r.ok ? "done" : "failed");
    } catch {
      setState("failed");
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Navbar />
      <main id="main" tabIndex={-1} className="flex-1 flex items-center justify-center pt-28 pb-20">
        <div className="container px-4 max-w-xl text-center">
          <h1 className="text-3xl md:text-4xl font-bold font-display text-foreground mb-4">Email preferences</h1>
          <div role="status">
            {!valid ? (
              <p className="text-muted-foreground">This unsubscribe link isn't complete. Reply to the email you received and we'll take you off the list.</p>
            ) : state === "done" ? (
              <p className="text-foreground text-lg">You're unsubscribed. We won't email you again.</p>
            ) : (
              <>
                <p className="text-muted-foreground mb-6">Stop receiving emails from Electrifying the US about our incentive listings.</p>
                <Button onClick={unsubscribe} disabled={state === "sending"}>
                  {state === "sending" ? "Unsubscribing…" : "Unsubscribe"}
                </Button>
                {state === "failed" && <p role="alert" className="mt-4 text-destructive">That didn't go through. Please try again.</p>}
              </>
            )}
          </div>
          <p className="mt-10 text-sm"><Link to="/" className="text-primary underline">Back to Electrifying the US</Link></p>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default Unsubscribe;
