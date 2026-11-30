// Class name helper used by the shadcn/ui primitives: joins conditionals, then lets the
// last Tailwind utility win when two conflict (px-2 + px-4 -> px-4).

import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
