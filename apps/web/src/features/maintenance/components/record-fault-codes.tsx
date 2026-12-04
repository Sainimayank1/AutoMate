import { SERVICE_RECORD_CODES_MAX } from "@automate/shared";
import { X } from "lucide-react";
import { useFormContext, useWatch } from "react-hook-form";

import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCodeDescription } from "@/features/diagnostics/hooks/use-dtc-library";
import { FormSection } from "@/features/maintenance/components/form-section";

import type { RecordFormValues } from "./record-form-model";

/**
 * Stitch "Add Service Record — From fault code", section "Fault codes": the codes this work was
 * for, chosen from the codes this car's saved scans reported (`choices`). Linking one never marks
 * it repaired: the next scans say whether it's still reported.
 */
export function RecordFaultCodes({ step, choices }: { step: number; choices: string[] }) {
  const form = useFormContext<RecordFormValues>();
  const linked = useWatch({ control: form.control, name: "faultCodes" });
  const open = choices.filter((code) => !linked.includes(code));
  const full = linked.length >= SERVICE_RECORD_CODES_MAX;
  const set = (codes: string[]) =>
    form.setValue("faultCodes", codes, { shouldDirty: true, shouldValidate: true });

  return (
    <FormSection step={step} title="Fault codes">
      {linked.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Linked codes">
          {linked.map((code) => (
            <li
              key={code}
              className="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 py-1 pr-1 pl-2.5 text-sm"
            >
              <span className="font-mono tabular-nums">{code}</span>
              <CodeTitle code={code} />
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove ${code}`}
                onClick={() => set(linked.filter((item) => item !== code))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <FormField
        control={form.control}
        name="faultCodes"
        label="Add a code"
        optional
        description="Link the codes this work was for. After the repair, scan again to see whether they're still reported. AutoMate never marks a code repaired on its own."
        render={(field) => (
          <Select
            value=""
            onValueChange={(code) => set([...linked, code])}
            disabled={open.length === 0 || full}
          >
            <SelectTrigger
              ref={field.ref}
              id={field.id}
              aria-invalid={field["aria-invalid"]}
              className="w-full"
            >
              <SelectValue
                placeholder={
                  full
                    ? `Up to ${SERVICE_RECORD_CODES_MAX} codes`
                    : open.length
                      ? "Select a code from saved scans…"
                      : "No other codes in this car's saved scans"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {open.map((code) => (
                <SelectItem key={code} value={code}>
                  <span className="font-mono tabular-nums">{code}</span>
                  <CodeTitle code={code} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
    </FormSection>
  );
}

function CodeTitle({ code }: { code: string }) {
  const { description, title } = useCodeDescription(code);
  return (
    <span className={description?.known ? undefined : "text-muted-foreground"}>· {title}</span>
  );
}
