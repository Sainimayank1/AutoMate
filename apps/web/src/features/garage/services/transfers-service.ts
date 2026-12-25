import type { CreateTransferValues, TransferDirection, VehicleTransfer } from "@automate/shared";

import { request, requestPage } from "@/lib/api-client";

/** Moving a vehicle to another account (`/vehicle-transfers`). */
export const transfersService = {
  list: (direction: TransferDirection, vehicleId?: string) =>
    requestPage<VehicleTransfer>({
      url: "/vehicle-transfers",
      params: { direction, vehicleId, page: 1, pageSize: 20 },
    }),
  offer: (values: CreateTransferValues) =>
    request<VehicleTransfer>({ method: "POST", url: "/vehicle-transfers", data: values }),
  /** Accept and decline need the code the sender was given; cancel doesn't. */
  act: (id: string, action: "accept" | "decline" | "cancel", code?: string) =>
    request<VehicleTransfer>({
      method: "POST",
      url: `/vehicle-transfers/${id}/${action}`,
      data: code ? { code } : undefined,
    }),
};
