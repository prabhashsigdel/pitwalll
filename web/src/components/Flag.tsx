// Country flag, bundled as SVG (country-flag-icons), so it works offline and in previews
// that block external images. Only the calendar's and teams' countries are imported, to keep the
// bundle small. Decorative: the country name is always shown next to it.

import type { FlagComponent } from "country-flag-icons/react/3x2";
import { AE, AT, AU, AZ, BE, BH, BR, CA, CN, DE, ES, FR, GB, HU, IT, JP, MC, MX, MY, NL, QA, SA, SG, US } from "country-flag-icons/react/3x2";

const FLAGS: Record<string, FlagComponent> = {
  ae: AE, at: AT, au: AU, az: AZ, be: BE, bh: BH, br: BR, ca: CA, cn: CN, de: DE, es: ES, fr: FR, gb: GB, hu: HU,
  it: IT, jp: JP, mc: MC, mx: MX, my: MY, nl: NL, qa: QA, sa: SA, sg: SG, us: US,
};

export function Flag({ code, className = "h-3.5 w-5" }: { code: string | null; className?: string }) {
  const Svg = code ? FLAGS[code] : undefined;
  if (!Svg) return <span aria-hidden className={`inline-block shrink-0 rounded-[2px] bg-line ${className}`} />;
  return <Svg aria-hidden className={`inline-block shrink-0 rounded-[2px] ring-1 ring-black/20 ${className}`} />;
}
