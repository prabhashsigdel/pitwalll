import { CtaLink } from "../components/CtaLink";
import { PageTitle } from "../components/ui/page-title";

export function ComingSoon({ label, title, text }: { label: string; title: string; text: string }) {
  return (
    <section>
      <PageTitle kicker={label} title={title} />
      <div className="hud mx-auto max-w-xl px-6 py-14 text-center">
        <p className="font-display text-3xl font-bold uppercase leading-none">
          Coming <span className="text-accent">soon</span>
        </p>
        <p className="mx-auto mt-3 max-w-md text-muted">{text}</p>
        <CtaLink to="/race" className="mt-7">Go to the latest race</CtaLink>
      </div>
    </section>
  );
}

export function NotFound() {
  return (
    <ComingSoon label="404" title="Page not found" text="That page doesn't exist. The race pages are a good place to start." />
  );
}
