import { Info } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";

/** Why a new-record form didn't take everything its link asked for (vehicle or category). */
export function LinkNotice({ children }: { children: string }) {
  return (
    <Alert role="status" className="col-span-full">
      <Info />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
