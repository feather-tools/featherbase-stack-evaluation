import type { components } from "@/api/schema";

export type Review = components["schemas"]["Review"];
/** The server fills every choice left out with its default. */
export type Choices = components["schemas"]["Choices"];
export type Step = "file" | "sheet" | "header_row" | "destination" | "columns" | "preview" | "done";
