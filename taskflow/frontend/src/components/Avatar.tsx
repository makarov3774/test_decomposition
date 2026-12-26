import type { CSSProperties } from "react";

export interface AvatarProps {
  name?: string;
  src?: string | null;
  size?: number;
  className?: string;
  color?: string;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function colorFromName(name: string): string {
  const palette = ["#6366f1", "#8b5cf6", "#0ea5e9", "#14b8a6", "#f59e0b", "#ec4899"];
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}

export function Avatar({ name = "", src, size = 36, className = "", color }: AvatarProps) {
  const style: CSSProperties = {
    width: size,
    height: size,
    fontSize: Math.max(10, Math.round(size * 0.38)),
    backgroundColor: color || colorFromName(name || "?"),
  };
  return (
    <span
      className={`avatar ${className}`.trim()}
      style={style}
      title={name || undefined}
      aria-label={name || "Аватар"}
    >
      {src ? <img src={src} alt={name || "Аватар"} /> : initials(name)}
    </span>
  );
}
