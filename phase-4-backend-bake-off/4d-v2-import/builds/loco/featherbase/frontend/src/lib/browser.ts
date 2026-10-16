import type { BrowserSettings } from "@/bindings/BrowserSettings";

/** My browser's time zone, date order and country, for when my profile has none. */
export function browserSettings(): BrowserSettings {
  const time_zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const parts = new Intl.DateTimeFormat(undefined, { day: "2-digit", month: "2-digit" }).formatToParts(
    new Date(2021, 1, 11),
  );
  const first = parts.find((p) => p.type === "day" || p.type === "month");
  const date_order = first?.type === "month" ? "month/day" : "day/month";
  const region = (navigator.language.split("-")[1] ?? "").toUpperCase();
  return { time_zone, date_order, country: region || null };
}

export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
