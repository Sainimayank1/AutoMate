import { MCP_SCOPES, type McpScope } from "@automate/shared";
import { useId } from "react";

import { Checkbox } from "@/components/ui/checkbox";

/** Permissions to tick, reading apart from changing, so a change is never agreed to in passing. */
export function ScopeChecklist({
  offered,
  chosen,
  onChange,
}: {
  offered: readonly McpScope[];
  chosen: readonly McpScope[];
  onChange: (scopes: McpScope[]) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-4">
      {[
        { title: "See", write: false },
        { title: "Change", write: true },
      ].map(({ title, write }) => {
        const scopes = offered.filter((scope) => MCP_SCOPES[scope].write === write);
        return (
          scopes.length > 0 && (
            <fieldset key={title} className="flex flex-col">
              <legend className="pb-1 text-xs text-muted-foreground">{title}</legend>
              {scopes.map((scope) => (
                <label
                  key={scope}
                  htmlFor={`${id}${scope}`}
                  className="flex min-h-10 items-center gap-3 text-sm"
                >
                  <Checkbox
                    id={`${id}${scope}`}
                    checked={chosen.includes(scope)}
                    onCheckedChange={(on) =>
                      onChange(
                        on === true
                          ? [...chosen, scope]
                          : chosen.filter((existing) => existing !== scope),
                      )
                    }
                  />
                  {MCP_SCOPES[scope].label}
                </label>
              ))}
            </fieldset>
          )
        );
      })}
    </div>
  );
}
