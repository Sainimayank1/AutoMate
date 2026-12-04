import { todayIn } from "@automate/shared";

import { useRegionalStore } from "@/stores/regional-store";

/** The account's IANA time zone (India until changed), whatever the browser's. */
export const accountTimeZone = () => useRegionalStore.getState().regional.timeZone;

/** Today in the account's time zone, "YYYY-MM-DD". */
export const accountToday = () => todayIn(accountTimeZone());
