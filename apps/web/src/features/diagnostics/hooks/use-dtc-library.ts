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

/** A code's description and the title to show: OBDex's, or why there's none (never a guess). */
export function useCodeDescription(code: string) {
  const library = useDtcLibrary();
  const description = library.data?.describe(code);
  const title = description
    ? description.known
      ? description.title
      : description.manufacturer
        ? "Manufacturer-specific code. Its meaning depends on the car maker."
        : "Unknown code. No generic description."
    : library.isError
      ? "Description unavailable"
      : "Loading description…";
  return { description, title };
}
