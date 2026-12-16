import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { getClerk } from "@/lib/clerk";

export const Route = createFileRoute("/sso-callback")({ component: SsoCallback });

/** Where Google sends the browser back to: Clerk finishes the sign-in (or sign-up) and moves on. */
function SsoCallback() {
  useEffect(() => {
    void getClerk().then((clerk) =>
      clerk.handleRedirectCallback({
        signInFallbackRedirectUrl: "/",
        signUpFallbackRedirectUrl: "/",
        signInUrl: "/login",
        signUpUrl: "/login",
      }),
    );
  }, []);
  return (
    <div className="grid min-h-screen place-items-center">
      <Loader2 className="size-6 animate-spin text-muted-foreground" />
    </div>
  );
}
