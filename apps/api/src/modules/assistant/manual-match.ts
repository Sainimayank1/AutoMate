/** Lower-case words of a model name: "Victoris ZXi+" → "victoris zxi". */
export function modelWords(model: string): string {
  return model
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join(" ");
}

type ManualCandidate = {
  model: string;
  yearFrom: number | null;
  yearTo: number | null;
};

/**
 * The manual for a vehicle, from its make's manuals: the model's words must start with the
 * manual's ("victoris" covers "Victoris ZXi+"), and the year must be in range. The most specific
 * model wins, then the newest range.
 */
export function pickManual<T extends ManualCandidate>(
  manuals: T[],
  vehicle: { model: string; manufacturingYear: number },
): T | null {
  const words = modelWords(vehicle.model);
  const year = vehicle.manufacturingYear;
  const fits = manuals.filter(
    (manual) =>
      (words === manual.model || words.startsWith(`${manual.model} `)) &&
      (manual.yearFrom === null || year >= manual.yearFrom) &&
      (manual.yearTo === null || year <= manual.yearTo),
  );
  fits.sort(
    (a, b) =>
      b.model.length - a.model.length ||
      (b.yearFrom ?? 0) - (a.yearFrom ?? 0) ||
      (b.yearTo ?? 9999) - (a.yearTo ?? 9999),
  );
  return fits[0] ?? null;
}
