import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { AppProvider } from "@/lib/store";
import { SITE_NAME, siteUrl } from "@/lib/site";
import { CarsProvider } from "@/lib/cars-store";
import { CatalogProvider } from "@/lib/catalog-store";
import { CarDrawerProvider } from "@/components/car-details-drawer";
import { AuthProvider } from "@/lib/auth-store";
import { AuthGate } from "@/components/auth-gate";
import { UpdateNotice } from "@/components/update-notice";
import { Toaster } from "@/components/ui/sonner";
import { RevealOnScroll } from "@/components/reveal-on-scroll";
import { ModalGlassGuard } from "@/components/modal-glass-guard";
import { DatePickerOnTap } from "@/components/date-picker-on-tap";
import { BootSplash } from "@/components/brand-mark";
import { MarketCatalogueBridge } from "@/market/use-market";
import { installMotion } from "@/components/motion";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function isModuleLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return (
    msg.includes("Importing a module script failed") ||
    msg.includes("Failed to fetch dynamically imported module") ||
    msg.includes("error loading dynamically imported module") ||
    msg.includes("Loading chunk") ||
    msg.includes("Loading CSS chunk") ||
    msg.includes("Load chunk") ||
    msg.includes("Failed to load module script")
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  const isModuleError = isModuleLoadError(error);

  useEffect(() => {
    if (isModuleError) {
      console.warn("Module script loading error caught by boundary:", error);
      return;
    }
    console.error(error);
  }, [error, isModuleError]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {isModuleError ? "App update available" : "This page didn't load"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {isModuleError
            ? "A newer version of the application components is available. Please reload the page."
            : "Something went wrong on our end. You can try refreshing or head back home."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              if (isModuleError && typeof window !== "undefined") {
                const url = new URL(window.location.href);
                url.searchParams.set("_r", String(Date.now()));
                window.location.href = url.toString();
              } else {
                router.invalidate();
                reset();
              }
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {isModuleError ? "Reload page" : "Try again"}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md glass-btn px-4 py-2 text-sm font-medium text-foreground transition-colors"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      // viewport-fit=cover is what makes iOS report the home indicator's space
      // through env(safe-area-inset-bottom). maximum-scale=1, user-scalable=no prevents mobile frame zoom-out.
      {
        name: "viewport",
        content:
          "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover",
      },
      { title: "VIIV — Collection Dashboard" },
      {
        name: "description",
        content:
          "A personal dashboard for tracking a diecast car collection: brands, types, spend, and inventory status.",
      },
      { property: "og:title", content: "VIIV — Collection Dashboard" },
      {
        property: "og:description",
        content:
          "A personal dashboard for tracking a diecast car collection: brands, types, spend, and inventory status.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: siteUrl("/") },
      { property: "og:site_name", content: SITE_NAME },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "VIIV — Collection Dashboard" },
      {
        name: "twitter:description",
        content:
          "A personal dashboard for tracking a diecast car collection: brands, types, spend, and inventory status.",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap",
      },
      // One icon, not one per theme. The earlier marks were lettering with
      // nothing behind them, so each needed the other to survive the opposite
      // tab strip; this one brings its own tile, and a tile does not care what
      // colour the browser is.
      {
        rel: "icon",
        href: "/viiv_home_icon.png",
        type: "image/png",
        sizes: "360x360",
      },
      // iPhone home screen. Safari takes a PNG and nothing else, and reads it
      // once, when the app is added.
      //
      // Opaque, and that is the whole point of this file. iOS does not honour
      // transparency in a home screen icon -- it fills it with black -- and
      // the mark it was given was 79% transparent, so the black half of the V
      // vanished into the tile and what was left looked like an orange slash
      // on a black square. The white here is painted into the picture.
      {
        rel: "apple-touch-icon",
        href: "/viiv_app_icon_white.png",
        sizes: "360x360",
      },
      { rel: "manifest", href: "/site.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// Runs before first paint, so the stored appearance is on the element by the
// time anything is drawn. "system" is resolved here too — reading the media
// query in React instead would show the shell in the wrong theme until hydration.
const THEME_INIT = `
try {
  if (/ViivApp/.test(navigator.userAgent)) document.documentElement.classList.add('in-app');
  var t = JSON.parse(localStorage.getItem('dg.theme') || '"dark"');
  if (t === 'system') {
    t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  if (t === 'oled') { t = 'dark'; if (window.innerWidth < 768) document.documentElement.dataset.oled = 'on'; }
  document.documentElement.classList.toggle('dark', t === 'dark');
  var a = JSON.parse(localStorage.getItem('dg.accentColor') || '"viiv"');
  if (['viiv','crimson','blue','emerald','violet','amber'].indexOf(a) !== -1) document.documentElement.dataset.accent = a;
  if (JSON.parse(localStorage.getItem('dg.showGlow') || 'true') === false) document.documentElement.dataset.glow = 'off';
  var f = JSON.parse(localStorage.getItem('dg.fontSize') || '"0"');
  if (['-2','-1','0','+1','+2'].indexOf(f) !== -1) document.documentElement.dataset.fontSize = f;
  else document.documentElement.dataset.fontSize = '0';
} catch (e) { document.documentElement.classList.add('dark'); document.documentElement.dataset.fontSize = '0'; }

(function () {
  function isModuleError(msg) {
    return (
      msg.indexOf('Importing a module script failed') !== -1 ||
      msg.indexOf('Failed to fetch dynamically imported module') !== -1 ||
      msg.indexOf('error loading dynamically imported module') !== -1 ||
      msg.indexOf('Loading chunk') !== -1 ||
      msg.indexOf('Loading CSS chunk') !== -1 ||
      msg.indexOf('Load chunk') !== -1 ||
      msg.indexOf('Failed to load module script') !== -1
    );
  }

  window.addEventListener('vite:preloadError', function (e) {
    if (e && e.preventDefault) e.preventDefault();
    console.warn('Vite dynamic import preload failed (suppressed automatic reload)');
  }, true);

  window.addEventListener('unhandledrejection', function (e) {
    var reason = e && (e.reason || e);
    var msg = (reason && (reason.message || String(reason))) || '';
    if (isModuleError(msg)) {
      if (e && e.preventDefault) e.preventDefault();
      if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
      console.warn('Unhandled module load rejection suppressed:', msg);
    }
  }, true);

  window.addEventListener('error', function (e) {
    var msg = (e && (e.message || (e.error && e.error.message))) || '';
    if (isModuleError(msg)) {
      if (e && e.preventDefault) e.preventDefault();
      if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
      console.warn('Module load error suppressed:', msg);
    }
  }, true);
})();
`;

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" data-accent="viiv" data-font-size="0" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body>
        <BootSplash />
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  // Presses, leans and the light on cards, for the whole page at once.
  useEffect(installMotion, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {/*
          Providers stay above the outlet at every auth state. Router pathname
          updates land a render before the matched route swaps, so a gate that
          mounted providers conditionally would briefly render the outgoing page
          without its context.
        */}
        <AppProvider>
          <CarsProvider>
            <CatalogProvider>
              <MarketCatalogueBridge />
              <CarDrawerProvider>
                <AuthGate>
                  <Outlet />
                </AuthGate>
                {/* Nothing was mounting this, so every toast in the app was
                    written to a surface that did not exist — including the one
                    explaining that a photo upload had failed because the storage
                    bucket was missing. The upload looked like it silently did
                    nothing, which is exactly what it looked like. */}
                <Toaster position="bottom-right" richColors closeButton />
                <RevealOnScroll />
                <ModalGlassGuard />
                <DatePickerOnTap />
                {/* Above the gate, so a tab left open on the login screen hears
                    about a deploy too. */}
                <UpdateNotice />
              </CarDrawerProvider>
            </CatalogProvider>
          </CarsProvider>
        </AppProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
