import { loadDtcLibrary } from "@automate/shared";
import { useQuery } from "@tanstack/react-query";

/** The code titles and causes: a lazily loaded chunk of the app, never fetched from the API. */
export const useDtcLibrary = () =>
  useQuery({
    queryKey: ["diagnostics", "dtc-library"],
    queryFn: loadDtcLibrary,
    staleTime: Infinity,
    gcTime: Infinity,
  });
