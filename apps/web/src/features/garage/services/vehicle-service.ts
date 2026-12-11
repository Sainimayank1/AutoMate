import {
  type CreateVehicleValues,
  updateVehicleSchema,
  type UpdateVehicleValues,
  type Vehicle,
} from "@automate/shared";

import { request, requestAllPages } from "@/lib/api-client";
import { editable, saveAction, saveCreate, saveDelete, saveEdit, seenIn } from "@/lib/offline/save";

type Names = { make?: string; model?: string; registrationNumber?: string };
/** How a queued vehicle change is listed in "Waiting to sync". */
const vehicle = ({ make, model, registrationNumber }: Names, url = "/vehicles") => ({
  entity: "vehicle",
  url,
  label:
    [[make, model].filter(Boolean).join(" "), registrationNumber].filter(Boolean).join(" · ") ||
    "Vehicle",
});

/** Garage endpoints (`/vehicles`). Every call is scoped to the signed-in user by the API. */
export const vehicleService = {
  /** Every vehicle (all pages): the switcher, garage chips and counts need the whole set. */
  list: ({ archived = false }: { archived?: boolean } = {}) =>
    requestAllPages<Vehicle>({ url: "/vehicles", params: archived ? { archived: true } : {} }),
  get: (id: string) => request<Vehicle>({ url: `/vehicles/${id}` }),
  /** Create, edit and archive wait on the device when the API doesn't answer (offline.md §7). */
  create: (values: CreateVehicleValues) => saveCreate<Vehicle>(vehicle(values), values),
  /** `seen`: the vehicle as the page loaded it. */
  update: (id: string, values: UpdateVehicleValues, seen?: Vehicle) =>
    saveEdit<Vehicle>({ ...vehicle({ ...seen, ...values }, `/vehicles/${id}`), id }, values, seen),
  archive: (seen: Vehicle) =>
    saveAction<Vehicle>({ ...vehicle(seen, `/vehicles/${seen.id}/archive`), id: seen.id }),
  restore: (id: string) =>
    saveAction<Vehicle>({
      ...vehicle(seenIn<Vehicle>(["vehicles"], id) ?? {}, `/vehicles/${id}/restore`),
      id,
      verb: "Restored",
    }),
  /** Replayed, it's refused if the vehicle was edited elsewhere since `seen` (412). */
  remove: (seen: Vehicle) =>
    saveDelete(
      { ...vehicle(seen, `/vehicles/${seen.id}`), id: seen.id },
      seen,
      editable(updateVehicleSchema),
    ),
};
