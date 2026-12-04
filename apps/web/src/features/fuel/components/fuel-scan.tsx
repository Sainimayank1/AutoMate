import { distanceFromKm, distanceToKm } from "@automate/shared";
import { Camera as CameraIcon, Fuel, Gauge, ImageUp, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useRegionalStore } from "@/stores/regional-store";
import { formatCurrency, formatDistance, formatVolume } from "@/utils/format";

import { type PumpReading, readOdometer, readPump, scanPhoto } from "../scan";

type Photo = "pump" | "odometer";

const SHOTS = {
  pump: {
    label: "Pump display",
    icon: <Fuel data-icon="inline-start" />,
    title: "Photograph the pump display",
    hint: "Fit the amount, volume and rate in the frame, straight on and without glare.",
  },
  odometer: {
    label: "Odometer",
    icon: <Gauge data-icon="inline-start" />,
    title: "Photograph the odometer",
    hint: "Fit the odometer in the frame. The trip meter and clock can be in it too.",
  },
};

type FuelScanProps = {
  /** The vehicle's odometer: the dashboard number closest above it is the new reading. */
  lastKm: number;
  /** "L", "kg" or "kWh", for the message. */
  unit: string;
  onPump: (reading: PumpReading) => void;
  onOdometer: (km: string) => void;
};

/**
 * Add fuel: photos of the pump display and the odometer fill in the numbers, read on this device.
 * Not in Stitch yet (to design): two outline buttons above the fields, a camera dialog, a status line.
 */
export function FuelScan({ lastKm, unit, onPump, onOdometer }: FuelScanProps) {
  const { currency, distanceUnit, volumeUnit } = useRegionalStore((state) => state.regional);
  // The pump reader knows Indian rupee rates per litre (kg, kWh); elsewhere only the odometer.
  const readsPump = currency === "INR" && (unit !== "L" || volumeUnit === "L");
  const photos: Photo[] = readsPump ? ["pump", "odometer"] : ["odometer"];
  const [reading, setReading] = useState<Photo | null>(null);
  const [result, setResult] = useState<{ text: string; failed: boolean } | null>(null);
  const [shooting, setShooting] = useState<Photo>("pump");
  const [cameraOpen, setCameraOpen] = useState(false);

  const read = async (photo: Photo, file: HTMLCanvasElement | File) => {
    setReading(photo);
    setResult(null);
    try {
      if (photo === "pump") {
        const pump = await scanPhoto(file, (text) => readPump(text, unit));
        if (pump) onPump(pump);
        setResult(
          pump
            ? {
                text: `Pump: ${formatCurrency(pump.totalAmount)} for ${formatVolume(pump.quantity, unit)} at ${formatCurrency(pump.pricePerUnit)}/${unit}. Check them before saving.`,
                failed: false,
              }
            : {
                text: "Couldn't find the amount, volume and rate. Try a closer, straight-on photo, or type them in.",
                failed: true,
              },
        );
      } else {
        // The dashboard shows the account's unit (miles or km); the form takes km.
        const lastShown = Math.floor(Number(distanceFromKm(lastKm, distanceUnit, 1)));
        const shown = await scanPhoto(file, (text) => readOdometer(text, lastShown));
        const km = shown && distanceToKm(shown, distanceUnit, 0);
        if (km) onOdometer(km);
        setResult(
          km
            ? {
                // A big jump is more often a misread than a long gap between fill-ups.
                text:
                  Number(km) - lastKm > 20_000
                    ? `Odometer: ${formatDistance(km)}, ${formatDistance(Number(km) - lastKm)} past the last reading. Check it before saving.`
                    : `Odometer: ${formatDistance(km)}. Check it before saving.`,
                failed: false,
              }
            : {
                text: `Couldn't find a reading above ${formatDistance(lastKm)}. Try a closer photo, or type it in.`,
                failed: true,
              },
        );
      }
    } catch {
      // The reader downloads on first use, so this is most often a dropped connection.
      setResult({
        text: "Couldn't read the photo. Check your connection and try again, or type the numbers in.",
        failed: true,
      });
    } finally {
      setReading(null);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4">
      <div>
        <p className="text-sm font-medium">Scan instead of typing</p>
        <p className="text-sm text-muted-foreground">
          {readsPump
            ? "Photograph the pump display and the odometer. The photos stay on this device;"
            : "Photograph the odometer. The photo stays on this device;"}{" "}
          the first scan downloads the reader (about 17 MB) once.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {photos.map((photo) => (
          <Button
            key={photo}
            type="button"
            variant="outline"
            disabled={reading !== null}
            onClick={() => {
              setShooting(photo);
              setCameraOpen(true);
            }}
          >
            {reading === photo ? <Spinner data-icon="inline-start" /> : SHOTS[photo].icon}
            {SHOTS[photo].label}
          </Button>
        ))}
      </div>
      <p
        role="status"
        className={
          result?.failed
            ? "flex items-start gap-1.5 text-sm text-warning"
            : "text-sm text-muted-foreground"
        }
      >
        {result?.failed && <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
        {reading ? "Reading the photo…" : result?.text}
      </p>
      <Dialog open={cameraOpen} onOpenChange={setCameraOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{SHOTS[shooting].title}</DialogTitle>
            <DialogDescription>{SHOTS[shooting].hint}</DialogDescription>
          </DialogHeader>
          {cameraOpen && (
            <Camera
              onPhoto={(photo) => {
                setCameraOpen(false);
                void read(shooting, photo);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * The rear camera's live picture and a shutter. Where there's no camera (or no permission, or
 * plain http), a photo from the device instead. The stream stops when this unmounts.
 */
function Camera({ onPhoto }: { onPhoto: (photo: HTMLCanvasElement | File) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(() => !navigator.mediaDevices?.getUserMedia);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    let stream: MediaStream | undefined;
    let closed = false;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((media) => {
        stream = media;
        if (closed) media.getTracks().forEach((track) => track.stop());
        else if (video.current) video.current.srcObject = media;
      })
      .catch(() => setFailed(true));
    return () => {
      closed = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const take = () => {
    const frame = video.current!;
    const canvas = document.createElement("canvas");
    canvas.width = frame.videoWidth;
    canvas.height = frame.videoHeight;
    canvas.getContext("2d")!.drawImage(frame, 0, 0);
    onPhoto(canvas);
  };

  return (
    <>
      {failed ? (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          The camera isn&apos;t available: no camera, or access is blocked for this site. Choose a
          photo instead.
        </p>
      ) : (
        <video
          ref={video}
          autoPlay
          playsInline
          muted
          aria-label="Camera"
          onLoadedData={() => setReady(true)}
          className="aspect-[3/4] w-full rounded-lg bg-muted object-contain sm:aspect-video"
        />
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => input.current?.click()}>
          <ImageUp data-icon="inline-start" />
          Choose a photo
        </Button>
        {!failed && (
          <Button type="button" disabled={!ready} onClick={take}>
            <CameraIcon data-icon="inline-start" />
            Take photo
          </Button>
        )}
      </DialogFooter>
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Photo from this device"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onPhoto(file);
          event.target.value = "";
        }}
      />
    </>
  );
}
