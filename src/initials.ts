// Initials for the account button, from an email: "real-owner@x" → "RO",
// "sam@x" → "SA".
export function initials(email: string): string {
  const local = email.split("@")[0] ?? "";
  const parts = local.split(/[^\p{L}]+/u).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  const only = parts[0] ?? local;
  return [...only].slice(0, 2).join("").toUpperCase() || "?";
}
