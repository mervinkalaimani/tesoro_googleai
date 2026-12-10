import { brandKey, logoMap, useMakeLogos } from "@/lib/brand-logos";
import { useApp } from "@/lib/store";
import { splitMakeTitle } from "@/lib/make-title";
import { Logo } from "@/components/logo";

/**
 * A car's title with the make's logo in place of its name, and the year moved
 * to the end. As written when the make has no logo or the title does not start
 * with it. The logo sits on a light chip: most are black, and the page is dark.
 */
export function MakeTitle({ title, make }: { title: string; make?: string }) {
  const rows = useMakeLogos();
  const logo = useApp().showLogos ? logoMap(rows).get(brandKey(make ?? "")) : undefined;
  const parts = logo ? splitMakeTitle(title, make ?? "") : null;
  if (!parts || !logo) return <>{title}</>;
  return (
    <>
      <span className="mr-[0.3em] inline-flex h-[1.15em] items-center rounded-[0.2em] bg-white/90 px-[0.15em] align-[-0.2em]">
        <Logo src={logo} alt={make ?? ""} h="0.9em" maxW="5em" className="block" />
      </span>
      {[parts.text, parts.year].filter(Boolean).join(" ")}
    </>
  );
}
