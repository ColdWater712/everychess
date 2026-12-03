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
