// Dark / light switch for the top bar (state lives in lib/theme.ts). Dark stays the default.

import { Moon, Sun } from "lucide-react";
import { setTheme, useTheme } from "../lib/theme";

export function ThemeToggle() {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  const Icon = theme === "dark" ? Sun : Moon;
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className="grid size-8 place-items-center rounded-full text-muted transition-[color,transform] duration-150 ease-out hover:text-text active:scale-[0.92]"
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}
