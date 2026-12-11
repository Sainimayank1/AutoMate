import { type Vehicle, VEHICLE_PHOTO_TYPES } from "@automate/shared";
import { Camera, ImageUp, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { vehicleName } from "@/features/garage/constants";
import { useVehiclePhoto } from "@/features/garage/hooks/use-vehicles";

/**
 * The photo control on the vehicle details hero (Stitch "Vehicle Details": the photo panel). "Add
 * photo" without one; "Edit photo" (change or remove) with one. Each photo goes straight to
 * private storage (scaled down first when big) and replaces the last.
 *
 * To design: Stitch's hero shows a photo but no control to add one; this follows the panel's
 * overlay placement (bottom right, clear of the badge and the plate).
 */
export function VehiclePhotoControl({ vehicle }: { vehicle: Vehicle }) {
  const input = useRef<HTMLInputElement>(null);
  const { upload, remove } = useVehiclePhoto(vehicle.id);
  const [removing, setRemoving] = useState(false);
  const busy = upload.isPending || remove.isPending;
  const choose = () => input.current?.click();

  const picked = (files: FileList | null) => {
    const file = files?.[0];
    // Cleared, so choosing the same file again still uploads it.
    if (input.current) input.current.value = "";
    if (!file) return;
    if (!(VEHICLE_PHOTO_TYPES as readonly string[]).includes(file.type)) {
      toast.error("Use a JPEG, PNG or WebP photo.");
      return;
    }
    upload.mutate(file);
  };

  const icon = busy ? (
    // The button's text says what's happening.
    <Spinner data-icon="inline-start" aria-hidden />
  ) : (
    <Camera data-icon="inline-start" />
  );
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={VEHICLE_PHOTO_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-label={`Upload a photo of ${vehicleName(vehicle)}`}
        onChange={(event) => picked(event.target.files)}
      />
      {vehicle.photo ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="secondary" className="max-md:h-10" disabled={busy}>
              {icon}
              {upload.isPending ? "Uploading…" : "Edit photo"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={choose}>
              <ImageUp />
              Change photo
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(true)}>
              <Trash2 />
              Remove photo
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          className="max-md:h-10"
          disabled={busy}
          onClick={choose}
        >
          {icon}
          {upload.isPending ? "Uploading…" : "Add photo"}
        </Button>
      )}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove the photo?"
        description="The vehicle shows the outline of a car again. You can add another photo any time."
        confirmLabel="Remove photo"
        destructive
        onConfirm={async () => void (await remove.mutateAsync(vehicle.photo!.id))}
      />
    </>
  );
}
