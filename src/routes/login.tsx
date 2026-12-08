import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import { ArrowLeft, Check, Loader2, Mail, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  useAuth,
  demoUnlocked,
  handleError,
  takeOAuthError,
  type OAuthProvider,
} from "@/lib/auth-store";
import { useOAuthProviders } from "@/lib/deployment-settings";
import { rememberSession, setRememberSession } from "@/integrations/supabase/session-storage";
import { HomeScreenMark, SplashMark } from "@/components/brand-mark";
import { LoginCarWall, LoginShowcase } from "@/components/login-showcase";
import { PhoneField } from "@/components/phone-field";
import { Face, ProfilePicker } from "@/components/profile-picker";
import { forgetProfile, knownProfiles, type KnownProfile } from "@/lib/known-profiles";

export const Route = createFileRoute("/login")({
  component: LoginPage,
});

/**
 * Sign-up is deliberately two steps: the first screen asks only what an
 * account strictly needs, and everything that describes the person is gathered
 * afterwards, once they have committed to signing up.
 */
type View = "signin" | "signup-details" | "reset";

/** Brand marks are inlined: lucide has no trademarked provider logos. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-4" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden="true">
      <path d="M16.365 1.43c0 1.14-.42 2.2-1.25 3.02-.99.99-2.13 1.56-3.36 1.46-.03-1.2.44-2.32 1.24-3.14.85-.87 2.19-1.5 3.37-1.34zM20.7 17.02c-.6 1.38-.89 1.99-1.66 3.2-1.08 1.7-2.6 3.81-4.48 3.83-1.67.02-2.1-1.09-4.37-1.08-2.27.01-2.74 1.1-4.41 1.08-1.88-.02-3.32-1.93-4.4-3.62C-1.66 16.7-1.98 10.2 1.02 6.9c1.42-1.58 3.16-2.5 4.8-2.5 1.68 0 2.73 1.1 4.12 1.1 1.35 0 2.17-1.1 4.11-1.1 1.46 0 3.01.79 4.11 2.16-3.61 1.98-3.02 7.13.54 8.46z" />
    </svg>
  );
}

const PROVIDERS: { id: OAuthProvider; label: string; mark: () => ReactElement }[] = [
  { id: "apple", label: "Continue with Apple", mark: AppleMark },
  { id: "google", label: "Continue with Google", mark: GoogleMark },
];

function LoginPage() {
  const {
    status,
    signIn,
    signUp,
    checkHandle,
    signInWithProvider,
    requestPasswordReset,
    enterGuest,
  } = useAuth();
  const navigate = useNavigate();
  const { providers } = useOAuthProviders();
  const enabledProviders = PROVIDERS.filter((p) => providers[p.id]);

  const [view, setView] = useState<View>("signin");
  // Reflects what the last sign-in on this device chose, so the box shows the
  // state it is actually in rather than a default it may not match.
  const [remember, setRemember] = useState(true);
  useEffect(() => {
    setRemember(rememberSession());
  }, []);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [userId, setUserId] = useState("");
  const [phone, setPhone] = useState("");
  const [dob, setDob] = useState("");
  const [resetEmail, setResetEmail] = useState("");

  const [handleState, setHandleState] = useState<"idle" | "checking" | "free" | "taken">("idle");
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // The faces that have signed in here before. Read in an effect: there is no
  // localStorage during the server render, and a list that appeared after
  // hydration would fail it.
  const [faces, setFaces] = useState<KnownProfile[]>([]);
  const [chosen, setChosen] = useState<KnownProfile | null>(null);
  // Set by "Someone else", and by arriving at a page with nobody on it.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    setFaces(knownProfiles());
  }, []);

  // Faces first: with somebody to pick, a stranger asking for an email address
  // is the wrong question. The form is what happens after the question is
  // answered.
  const showFaces = view === "signin" && faces.length > 0 && !chosen && !typing;
  // The email form stays shut behind "Continue with email" while there is a
  // provider to offer beside it; with none, or a face picked, it is the only way in.
  const [emailOpen, setEmailOpen] = useState(false);
  const formOpen = emailOpen || Boolean(chosen) || enabledProviders.length === 0;

  // Mr Tesoro is not on this page for anybody but whoever is building the app.
  // He opens every admin screen, so he exists only on a development build
  // served from this machine — never on the deployed site, whatever is in the
  // address bar. Read in an effect because the server render cannot know.
  const [fullDemo, setFullDemo] = useState(false);
  useEffect(() => {
    setFullDemo(demoUnlocked());
  }, []);

  // A provider sign-in that was cancelled or refused comes back here by way of
  // the guard; say why, in the same box as any other failure.
  useEffect(() => {
    const reason = takeOAuthError();
    if (reason) setError(reason);
  }, []);

  // A signed-in visitor has no reason to sit on the login page; the shell
  // decides whether they land on the dashboard or the pending screen.
  useEffect(() => {
    if (status === "ready" || status === "pending") {
      void navigate({ to: "/" });
    }
  }, [status, navigate]);

  // Availability is checked as they type, debounced so each keystroke isn't a
  // round trip. The trigger still de-duplicates server-side, so this is a
  // courtesy rather than the guarantee.
  useEffect(() => {
    if (view !== "signup-details") return;
    const trimmed = userId.trim().toLowerCase();
    if (!trimmed || handleError(trimmed)) {
      setHandleState("idle");
      return;
    }
    setHandleState("checking");
    let cancelled = false;
    const id = setTimeout(() => {
      void checkHandle(trimmed).then((available) => {
        if (cancelled) return;
        // null means the check couldn't run; don't accuse a valid handle.
        setHandleState(available === null ? "idle" : available ? "free" : "taken");
      });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [userId, view, checkHandle]);

  function go(next: View) {
    setView(next);
    setError(null);
    setNotice(null);
  }

  async function onProvider(provider: OAuthProvider) {
    setError(null);
    setNotice(null);
    setOauthBusy(provider);
    // The provider round-trip comes back as a fresh page load, so the choice
    // has to be on disk before the browser leaves.
    setRememberSession(remember);
    const res = await signInWithProvider(provider);
    // On success the browser is already navigating away; only a refusal lands here.
    if (!res.ok) {
      setError(res.error ?? "Could not start that sign-in. Try again.");
      setOauthBusy(null);
    }
  }

  async function onCredentials(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !password) {
      setError("Enter your email or user ID, and your password.");
      return;
    }

    setBusy(true);
    // Recorded before the call, not after: signing in writes the session
    // immediately, and the storage adapter reads this flag to decide where it
    // goes. Setting it afterwards would put the session in the wrong place and
    // only take effect at the next sign-in.
    setRememberSession(remember);
    const res = await signIn(email, password);
    setBusy(false);
    if (!res.ok) setError(res.error ?? "Something went wrong. Try again.");
  }

  /** Create account: the same email and password, on to the details step. Nothing is created yet. */
  function onCreate() {
    setError(null);
    setNotice(null);
    if (!email.includes("@")) {
      setError("Enter your email address to create an account.");
      return;
    }
    if (password.length < 8) {
      setError("Choose a password of at least 8 characters.");
      return;
    }
    go("signup-details");
  }

  async function onDetails(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!firstName.trim() || !lastName.trim()) {
      setError("First and last name are both required.");
      return;
    }
    const badHandle = handleError(userId);
    if (badHandle) {
      setError(badHandle);
      return;
    }
    if (handleState === "taken") {
      setError("That user ID is already taken. Pick another.");
      return;
    }

    setBusy(true);
    const res = await signUp(email, password, { firstName, lastName, userId, phone, dob });
    setBusy(false);

    if (!res.ok) {
      setError(res.error ?? "Something went wrong. Try again.");
      return;
    }
    setNotice(
      "Account created. An administrator needs to approve it before your collection unlocks.",
    );
    setPassword("");
  }

  async function onReset(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!resetEmail.trim()) {
      setError("Enter the email address on your account.");
      return;
    }

    setBusy(true);
    const res = await requestPasswordReset(resetEmail);
    setBusy(false);

    if (!res.ok) {
      setError(res.error ?? "Could not send the reset link. Try again.");
      return;
    }
    // Deliberately unconditional: never reveal whether an address is registered.
    setNotice(
      `If an account exists for ${resetEmail.trim()}, a reset link is on its way. Check your inbox and spam folder.`,
    );
  }

  const errorBox = error ? (
    <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {error}
    </p>
  ) : null;

  const noticeBox = notice ? (
    <p className="rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-foreground">
      {notice}
    </p>
  ) : null;

  return (
    // 100dvh, not 100vh. On a phone 100vh is the viewport with the browser's
    // chrome *retracted*, which is taller than what you are looking at — so the
    // page centred itself against a box bigger than the screen, pushing the
    // middle of it down and putting the small print, which hangs off the bottom,
    // below the fold. Nothing on this page needs scrolling; it only looked as
    // though it did.
    // Not overflow-hidden: on a short phone with both provider buttons showing,
    // clipping would take the Sign in button off the screen instead of the
    // scrollbar. Scrolling stays possible and stops being necessary.
    // On a wide screen the page splits: a shelf of cars on the left, the form on the right.
    <div className="relative flex min-h-[100dvh] bg-background lg:gap-4 lg:p-4">
      <LoginShowcase className="hidden lg:flex lg:w-[55%] lg:shrink-0" />
      <LoginCarWall className="lg:hidden" />
      <div className="relative flex flex-1 items-start justify-center px-4 pb-10 pt-[38dvh] lg:items-center lg:py-10 lg:pb-14">
        <div className="w-full max-w-sm">
          <div className="mb-4 flex flex-col items-center text-center sm:mb-8 lg:mb-10">
            {/* The splash mark, whole: diamond and lettering drawn together and
              spaced by whoever drew them. A signed-out visit renders the splash
              and then redirects here, so this page now shows the same thing the
              page before it did rather than a rebuilt copy of it — an icon
              stacked over a wordmark, with the gap between them guessed at. */}
            {/* Drawn on the car wall above on a phone and on the shelf on a wide screen; kept
                here, unseen, as the page's name for a screen reader. */}
            <h1 className="sr-only lg:hidden">
              <SplashMark />
            </h1>
            {/* On a wide screen the mark and its line sit over the heading, where they read. */}
            <HomeScreenMark className="hidden w-64 lg:block" />
            <p className="mb-16 mt-3 hidden text-sm font-bold uppercase tracking-[0.2em] text-muted-foreground lg:block">
              Your collection, <span className="text-primary">on the shelf.</span>
            </p>
            <h1 className="hidden text-5xl font-extrabold uppercase tracking-tight lg:block">
              {view === "reset" ? "Reset" : view === "signup-details" ? "Sign up" : "Sign in"}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {view === "reset"
                ? "We'll email you a link to set a new one."
                : view === "signup-details"
                  ? "Almost there — tell us who you are."
                  : "Sign in to reach your collection."}
            </p>
          </div>

          {view === "reset" ? (
            <form onSubmit={onReset} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="resetEmail">Email</Label>
                <Input
                  id="resetEmail"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  required
                />
              </div>

              {errorBox}
              {noticeBox}

              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Send reset link
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => go("signin")}>
                <ArrowLeft className="size-4" />
                Back to sign in
              </Button>
            </form>
          ) : view === "signup-details" ? (
            <form onSubmit={onDetails} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="firstName">First name</Label>
                  <Input
                    id="firstName"
                    autoComplete="given-name"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName">Last name</Label>
                  <Input
                    id="lastName"
                    autoComplete="family-name"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="userId">User ID</Label>
                <div className="relative">
                  <Input
                    id="userId"
                    autoComplete="username"
                    placeholder="Pick a user ID"
                    className="pr-9"
                    value={userId}
                    // Mirrors unique_tesoro_handle() in the database, so what the
                    // field shows is what the account will actually get.
                    onChange={(e) =>
                      setUserId(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9_]/g, "")
                          .slice(0, 20),
                      )
                    }
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                    {handleState === "checking" ? (
                      <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    ) : handleState === "free" ? (
                      <Check className="size-4 text-emerald-500" />
                    ) : handleState === "taken" ? (
                      <X className="size-4 text-destructive" />
                    ) : null}
                  </span>
                </div>
                <p
                  className={`text-xs ${
                    handleState === "taken" ? "text-destructive" : "text-muted-foreground"
                  }`}
                >
                  {handleState === "taken"
                    ? "Already taken — pick another."
                    : handleState === "free"
                      ? "Available."
                      : "3–20 characters: lowercase letters, numbers and underscores."}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="dob">
                  Date of birth <span className="text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="dob"
                  type="date"
                  autoComplete="bday"
                  max={new Date().toISOString().slice(0, 10)}
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="phone">
                  Phone number <span className="text-muted-foreground">(optional)</span>
                </Label>
                <PhoneField id="phone" value={phone} onChange={setPhone} />
                <p className="text-xs text-muted-foreground">
                  Stored for later — sign-in by one-time code isn&apos;t switched on yet.
                </p>
              </div>

              {errorBox}
              {noticeBox}

              <Button type="submit" className="w-full" disabled={busy || Boolean(notice)}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Create account
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => go("signin")}>
                <ArrowLeft className="size-4" />
                Back
              </Button>
            </form>
          ) : showFaces ? (
            <ProfilePicker
              faces={faces}
              picked={email}
              onPick={(p) => {
                setChosen(p);
                setEmail(p.handle);
                setError(null);
                // Straight to the only thing still being asked for.
                window.setTimeout(() => document.getElementById("password")?.focus(), 0);
              }}
              onAnother={() => {
                setTyping(true);
                setEmail("");
                setPassword("");
                window.setTimeout(() => document.getElementById("email")?.focus(), 0);
              }}
              onForget={(handle) => {
                forgetProfile(handle);
                setFaces((list) => list.filter((f) => f.handle !== handle));
              }}
            />
          ) : (
            <>
              {chosen && (
                <div className="mb-6 flex flex-col items-center gap-2">
                  <Face face={chosen} selected />
                  <p className="text-sm font-medium text-foreground">{chosen.name}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setChosen(null);
                      setEmail("");
                      setPassword("");
                      setError(null);
                    }}
                    className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    Not you?
                  </button>
                </div>
              )}

              {/* One button per way in: Apple and Google (only the ones this deployment has
                configured — a provider never set up in the Supabase dashboard hands the
                person an error page and no way back), then email, which opens the form.
                With a provider, signing in and signing up are the same action. */}
              {!formOpen && (
                <div className="grid gap-2 sm:gap-3">
                  {enabledProviders.map(({ id, label, mark: Mark }) => (
                    <Button
                      key={id}
                      type="button"
                      variant="outline"
                      className="w-full gap-2"
                      disabled={oauthBusy !== null || busy}
                      onClick={() => void onProvider(id)}
                    >
                      {oauthBusy === id ? <Loader2 className="size-4 animate-spin" /> : <Mark />}
                      {label}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full gap-2"
                    disabled={oauthBusy !== null || busy}
                    onClick={() => {
                      setEmailOpen(true);
                      window.setTimeout(() => document.getElementById("email")?.focus(), 0);
                    }}
                  >
                    <Mail className="size-4" />
                    Continue with email
                  </Button>
                  {errorBox}
                </div>
              )}

              {formOpen && (
                <form onSubmit={onCredentials} className="space-y-3 sm:space-y-4 lg:space-y-6">
                  <div className={chosen ? "hidden" : "space-y-2"}>
                    <Label htmlFor="email">Email or user ID</Label>
                    <Input
                      id="email"
                      // Signing in accepts a user ID too, so it can't be type="email".
                      type="text"
                      autoComplete="username"
                      placeholder="Email or user ID"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="password">Password</Label>
                    <Input
                      id="password"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                  </div>

                  {/* Unticked, the session is kept in sessionStorage instead of
                    localStorage, so closing the browser ends it. Ticked — the
                    default — it survives, which is what it has always done. */}
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={remember}
                      onCheckedChange={(v) => setRemember(Boolean(v))}
                      aria-label="Stay signed in on this device"
                    />
                    <span>Remember me</span>
                    <span className="text-xs text-muted-foreground">
                      — stay signed in on this device
                    </span>
                  </label>

                  {errorBox}
                  {noticeBox}

                  {/* Continue signs in with what is typed; Create account takes the same
                    email and password on to the details step. Someone picked from the
                    faces already has an account, so they only get Continue. */}
                  <div className="flex gap-2 sm:gap-3">
                    {!chosen && (
                      <Button
                        type="button"
                        variant="outline"
                        className="flex-1"
                        disabled={busy || oauthBusy !== null}
                        onClick={onCreate}
                      >
                        Create account
                      </Button>
                    )}
                    <Button type="submit" className="flex-1" disabled={busy || oauthBusy !== null}>
                      {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                      Continue
                    </Button>
                  </div>

                  {/* The second way to the same screen. The link by the Password
                    label is where it belongs while you are filling the form in,
                    and is also four words of small grey type beside a label —
                    easy to miss entirely if the reason you are here is that the
                    password is the part you have lost. */}
                  <p className="text-center text-xs text-muted-foreground">
                    Forgotten your password?{" "}
                    <button
                      type="button"
                      className="font-medium text-primary underline underline-offset-2 hover:opacity-80"
                      onClick={() => {
                        setResetEmail(email.includes("@") ? email : "");
                        go("reset");
                      }}
                    >
                      Email me a reset link
                    </button>
                  </p>

                  {/* Back to Apple and Google — only when they are there to go back to. */}
                  {!chosen && enabledProviders.length > 0 && (
                    <button
                      type="button"
                      className="mx-auto flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                      onClick={() => {
                        setEmailOpen(false);
                        setError(null);
                        setNotice(null);
                      }}
                    >
                      <ArrowLeft className="size-3.5" />
                      Other ways to sign in
                    </button>
                  )}
                </form>
              )}
              <Button
                type="button"
                variant="outline"
                className="mt-3 w-full sm:mt-4 lg:mt-6"
                onClick={() => enterGuest("guest")}
              >
                Try the demo
              </Button>
            </>
          )}
        </div>

        {/* The small print, deliberately faint so it never competes with the form
          above; Try the demo is the way in for anyone who wants to look around. Both documents are readable without
          an account, which is the point of asking somebody to accept them. */}
        <div className="absolute inset-x-0 bottom-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 text-xs text-muted-foreground/75">
          <Link to="/privacy" className="underline underline-offset-2 hover:text-muted-foreground">
            Privacy Policy
          </Link>
          <span aria-hidden>·</span>
          <Link to="/terms" className="underline underline-offset-2 hover:text-muted-foreground">
            Terms &amp; Conditions
          </Link>
          {fullDemo && (
            <>
              <span aria-hidden>·</span>
              <button
                type="button"
                onClick={() => enterGuest("full")}
                className="underline underline-offset-2 transition-colors hover:text-muted-foreground"
              >
                Mr VIIV
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
