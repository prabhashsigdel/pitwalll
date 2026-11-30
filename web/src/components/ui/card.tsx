import type { ReactNode } from "react";

/** Telemetry panel surface with a small mono label. */
export function Card({ label, children, className = "" }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <div className={`panel p-5 ${className}`}>
      {label && <p className="label">{label}</p>}
      {children}
    </div>
  );
}
