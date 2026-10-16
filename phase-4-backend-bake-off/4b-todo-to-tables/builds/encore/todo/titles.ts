import { APIError } from "encore.dev/api";

export const MAX_TITLE = 200;

export type TitleRule = "blank" | "too-long" | "line-break";

const MESSAGES: Record<TitleRule, string> = {
  "blank": "Titles can't be blank.",
  "too-long": `Titles can be at most ${MAX_TITLE} characters.`,
  "line-break": "Titles can't contain line breaks.",
};

// Line breaks: LF, CR, vertical tab, form feed, NEL, line and paragraph separators.
const LINE_BREAK = /[\n\r\v\f\u0085\u2028\u2029]/;

// Which rule a title breaks, if any. Characters are Unicode code points (an
// emoji is one), counted after trimming, as Postgres's char_length counts.
export function titleProblem(title: string): TitleRule | undefined {
  const trimmed = title.trim();
  if (trimmed === "") return "blank";
  if (LINE_BREAK.test(trimmed)) return "line-break";
  if ([...trimmed].length > MAX_TITLE) return "too-long";
  return undefined;
}

// The title to save, trimmed, or invalid_argument saying which rule it breaks.
export function cleanTitle(title: string): string {
  const rule = titleProblem(title);
  if (rule) throw APIError.invalidArgument(MESSAGES[rule]).withDetails({ rule });
  return title.trim();
}
