import { UserRound } from "lucide-react";
import { initials } from "@/lib/avatar";

/** A round profile photo, or the initials on a quiet surface when there is none. */
export function Avatar({ name, url, size = 32, alt }: { name: string; url: string | null | undefined; size?: number; alt?: string }) {
  const style = { "--avatar-size": `${size}px` } as React.CSSProperties;
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element -- a small same-origin photo from the API, cached by URL
    return <img className="avatar" src={url} alt={alt ?? ""} width={size} height={size} style={style} decoding="async" />;
  }
  return (
    <span className="avatar avatar-initials" style={style} role={alt ? "img" : undefined} aria-label={alt} aria-hidden={alt ? undefined : true}>
      {initials(name)}
    </span>
  );
}

/** A player's photo next to the board: theirs, their initials, or a plain figure for a guest. */
export function PlayerPhoto({ name, url, label, size = 32 }: { name?: string | null; url?: string | null; label: string; size?: number }) {
  if (name) return <Avatar name={name} url={url} size={size} />;
  const style = { "--avatar-size": `${size}px` } as React.CSSProperties;
  return (
    <span className="avatar avatar-initials" style={style} aria-hidden="true" title={label}>
      <UserRound size={size * 0.55} strokeWidth={1.75} />
    </span>
  );
}
