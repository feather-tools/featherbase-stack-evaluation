import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchClient } from "@/api/client";
import type { Choices, Review } from "./types";

/**
 * The review for the current choices. The server keeps no state between
 * steps; each change of choice asks again. Earlier answers stay shown while
 * the next one loads (keepPreviousData), and an answer for superseded
 * choices is never shown, because the query is keyed by the choices.
 */
export function useReview(uploadId: string | undefined, choices: Choices, initial: Review | null) {
  return useQuery({
    queryKey: ["review", uploadId, choices],
    enabled: !!uploadId,
    placeholderData: keepPreviousData,
    initialData: () => (initial && JSON.stringify(choices) === "{}" ? initial : undefined),
    queryFn: async ({ signal }) => {
      const { data, error } = await fetchClient.POST("/api/uploads/{upload_id}/review", {
        params: { path: { upload_id: uploadId! } },
        body: choices,
        signal,
      });
      if (error) throw error;
      return data as Review;
    },
  });
}
