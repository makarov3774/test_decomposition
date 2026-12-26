import type { CSSProperties } from "react";

export interface SpinnerProps {
  size?: number;
  label?: string;
  className?: string;
}

export function Spinner({ size = 24, label = "Загрузка…", className = "" }: SpinnerProps) {
  const style: CSSProperties = { width: size, height: size };
  return (
    <span className={`spinner-wrap ${className}`.trim()} role="status" aria-live="polite">
      <span className="spinner" style={style} aria-hidden="true" />
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}
