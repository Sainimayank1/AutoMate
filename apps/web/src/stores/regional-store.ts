import {
  DEFAULT_REGIONAL,
  type RegionalPreferences,
  regionalPreferencesSchema,
} from "@automate/shared";
import { create } from "zustand";
import { persist } from "zustand/middleware";

type RegionalState = {
  /** The account's regional preferences; remembered so the next start formats right away. */
  regional: RegionalPreferences;
  setRegional: (regional: RegionalPreferences) => void;
};

const sameAs = (a: RegionalPreferences, b: RegionalPreferences) =>
  JSON.stringify(a) === JSON.stringify(b);

export const useRegionalStore = create<RegionalState>()(
  persist(
    (set, get) => ({
      regional: DEFAULT_REGIONAL,
      setRegional: (regional) => {
        if (!sameAs(get().regional, regional)) set({ regional });
      },
    }),
    {
      name: "automate.regional",
      partialize: ({ regional }) => ({ regional }),
      // Storage can hold anything (an older shape, a hand edit): India unless it's valid.
      merge: (persisted, current) => ({
        ...current,
        regional:
          regionalPreferencesSchema.safeParse((persisted as Partial<RegionalState>)?.regional)
            .data ?? current.regional,
      }),
    },
  ),
);
