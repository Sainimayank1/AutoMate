import { calendarFeedPath } from "@automate/shared";
import { formatDistanceToNowStrict } from "date-fns";
import { Copy, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  useCreateCalendarFeed,
  useDisableCalendarFeed,
  usePreferences,
} from "@/features/settings/hooks/use-settings";
import { env } from "@/lib/env";
import { formatDate } from "@/utils/format";

/** The feed's full address; the API base may be a path on this site (`/api/v1`). */
const feedUrl = (token: string) =>
  new URL(`${env.VITE_API_BASE_URL.replace(/\/$/, "")}${calendarFeedPath(token)}`, location.origin)
    .href;

/**
 * The private calendar feed (Stitch "Settings — Calendar & Email"). The server keeps only the
 * link's hash, so the link is shown right after it's made and gone once the page is left.
 * Deviations: one card showing the current state instead of the design's three stacked examples
 * (the new link shows above the "on" row, so it can be replaced or turned off at once).
 */
export function CalendarFeedCard() {
  const { calendarFeed } = usePreferences().data!;
  const create = useCreateCalendarFeed();
  const disable = useDisableCalendarFeed();
  const [link, setLink] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"new" | "off" | null>(null);

  const makeLink = async () => setLink(feedUrl((await create.mutateAsync()).token));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link!);
      toast.success("Link copied.");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it instead.");
    }
  };

  return (
    <Card id="calendar-feed">
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Calendar feed
        </CardTitle>
        <CardDescription>
          Document expiries, service due dates, EMIs, your reminders and planned trips in Google
          Calendar or Apple Calendar
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!calendarFeed.enabled && !link && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-muted-foreground">
              Off. Make a private link to subscribe to from your calendar app.
            </p>
            <Button disabled={create.isPending} onClick={() => void makeLink().catch(() => {})}>
              Create private link
            </Button>
          </div>
        )}

        {link && (
          <div className="flex flex-col gap-3 rounded-lg border bg-elevated p-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                readOnly
                value={link}
                aria-label="Private calendar link"
                className="h-10 font-mono text-xs"
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button variant="outline" className="h-10" onClick={() => void copy()}>
                <Copy data-icon="inline-start" />
                Copy link
              </Button>
            </div>
            <Alert className="border-warning/40 bg-warning/10 text-warning">
              <TriangleAlert />
              <AlertDescription className="text-warning">
                Anyone with this link can see these dates. It&apos;s shown only now: copy it before
                you leave this page.
              </AlertDescription>
            </Alert>
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-xs text-muted-foreground">
              <li>
                <span className="font-medium text-foreground">Google Calendar</span> (on a
                computer): Other calendars, +, From URL, then paste the link.
              </li>
              <li>
                <span className="font-medium text-foreground">iPhone or iPad:</span> Settings,
                Calendar, Accounts, Add Account, Other, Add Subscribed Calendar.
              </li>
              <li>
                <span className="font-medium text-foreground">Mac:</span> Calendar, File, New
                Calendar Subscription.
              </li>
            </ol>
            <p className="border-t pt-3 text-xs text-muted-foreground">
              Calendar apps refresh on their own schedule, so changes can take hours to show (Google
              can take a day). Use it for planning; AutoMate still sends the reminders.
            </p>
          </div>
        )}

        {calendarFeed.enabled && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm tabular-nums">
              On since {formatDate(calendarFeed.createdAt)}
              <span className="text-muted-foreground">
                {" · "}
                {calendarFeed.lastAccessedAt
                  ? `last fetched ${formatDistanceToNowStrict(calendarFeed.lastAccessedAt, { addSuffix: true })}`
                  : "not fetched yet"}
              </span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setConfirm("new")}>
                Get a new link
              </Button>
              <Button variant="outline" onClick={() => setConfirm("off")}>
                Turn off
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      <ConfirmDialog
        open={confirm === "new"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Get a new link?"
        description="The current link stops working at once. Calendars using it stop updating until you add the new one."
        confirmLabel="Get new link"
        onConfirm={makeLink}
      />
      <ConfirmDialog
        open={confirm === "off"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Turn off the calendar feed?"
        description="The link stops working and calendars subscribed to it stop updating."
        confirmLabel="Turn off"
        destructive
        onConfirm={async () => {
          await disable.mutateAsync();
          setLink(null);
        }}
      />
    </Card>
  );
}
