// Shared layout for a pinned story: section index + copy on the left, the visual in a
// plain panel on the right. The [data-pin] block is what stays on screen while scrubbing.

import type { ReactNode, Ref } from "react";

type Props = {
  ref?: Ref<HTMLElement>;
  index: string;
  kicker: string;
  title: ReactNode;
  copy: ReactNode;
  visual: ReactNode;
};

export function StoryFrame({ ref, index, kicker, title, copy, visual }: Props) {
  return (
    <section ref={ref} className="relative">
      <div data-pin className="flex min-h-svh items-center pt-12">
        <div className="mx-auto grid w-full max-w-[1920px] items-center gap-[clamp(2rem,5vw,6rem)] px-[clamp(1rem,4vw,4rem)] lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div data-copy>
            <p className="num text-[clamp(0.75rem,0.9vw,0.875rem)] text-muted">{index}</p>
            <p className="mt-3 text-[15px] text-muted">{kicker}</p>
            <h2 data-reveal-words className="mt-2 text-[32px] font-medium leading-[1.15] tracking-[-0.01em]">
              {title}
            </h2>
            <div data-reveal-fade className="mt-6 max-w-[46ch] text-[clamp(1rem,1.1vw,1.15rem)] text-muted">{copy}</div>
          </div>
          <div className="panel relative overflow-hidden p-6 sm:p-8">{visual}</div>
        </div>
      </div>
    </section>
  );
}
