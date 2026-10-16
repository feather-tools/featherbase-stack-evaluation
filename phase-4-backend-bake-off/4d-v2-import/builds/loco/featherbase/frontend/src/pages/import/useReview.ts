import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { post } from "@/api/client";
import type { ImportChoices } from "@/bindings/ImportChoices";
import type { Review } from "@/bindings/Review";
import { browserSettings } from "@/lib/browser";

/**
 * The review for an upload and my choices so far. Keyed on the full choices,
 * so a late answer can never overwrite a newer one; the previous review stays
 * on screen (as placeholder) while the next loads, and `settled` says whether
 * what is shown matches the current choices.
 */
export function useReview(uploadId: string | undefined, choices: ImportChoices) {
  const query = useQuery({
    queryKey: ["review", uploadId, choices],
    queryFn: () =>
      post<Review>(`/api/imports/review/${uploadId}`, { choices, browser: browserSettings() }),
    enabled: !!uploadId,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  return { ...query, settled: !query.isPlaceholderData && !query.isFetching };
}
