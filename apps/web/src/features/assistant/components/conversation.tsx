import {
  assistantQuestionSchema,
  type AssistantQuestionValues,
  type AssistantSource,
  type Vehicle,
  type VehicleManual,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, Info } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { FormField } from "@/components/common/form-field";
import { ErrorState } from "@/components/feedback/error-state";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { vehicleName } from "@/features/garage/constants";
import { normalizeApiError } from "@/lib/api-error";
import { formatDate } from "@/utils/format";

import {
  useAskAssistant,
  useAssistantHistory,
  useClearAssistantHistory,
} from "../hooks/use-assistant";
import type { AnswerSoFar } from "../services/assistant-service";

const SUGGESTIONS = [
  "How big is the fuel tank?",
  "Which engine oil should I use?",
  "Where is the tyre pressure label?",
  "What does the engine warning light mean?",
];

/** The web shows a generic message for every 5xx; a 503 here means the manual service. */
const UNAVAILABLE = "Couldn't reach the manual assistant. Try again in a minute.";

/** The question being answered now, until the saved exchange is in the history. */
type Pending = AnswerSoFar & { question: string; savedId?: string; error?: unknown };

/** What one answer shows, saved or still being written. */
type Shown = AnswerSoFar & { answered?: boolean; createdAt?: string };

/**
 * The vehicle's questions and answers: the saved history (oldest at the top, earlier pages on
 * request), then the answer being written, as it arrives. Answers are AI-written, so they're
 * labelled as such and show the manual pages they came from.
 */
export function Conversation({ vehicle, manual }: { vehicle: Vehicle; manual: VehicleManual }) {
  const history = useAssistantHistory(vehicle.id);
  const ask = useAskAssistant(vehicle.id);
  const clear = useClearAssistantHistory(vehicle.id);
  const [pending, setPending] = useState<Pending | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const form = useForm<AssistantQuestionValues>({
    resolver: zodResolver(assistantQuestionSchema),
    defaultValues: { question: "" },
  });

  const saved = (history.data?.pages.flatMap((page) => page.items) ?? []).toReversed();
  const showPending = pending && !saved.some((item) => item.id === pending.savedId);
  const busy = ask.isPending || clear.isPending;

  const send = (question: string) => {
    setPending({ question, answer: "", sources: [] });
    form.reset({ question: "" });
    ask.mutate(
      {
        question,
        onProgress: (soFar) => setPending((current) => current && { ...current, ...soFar }),
      },
      {
        onSuccess: (exchange) =>
          setPending((current) => current && { ...current, savedId: exchange.id }),
        onError: (error) => setPending((current) => current && { ...current, error }),
      },
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            {manual.title}
          </CardTitle>
          <CardDescription>
            Answers are written by AI from this manual, with the pages they used. Check anything
            about safety with an authorised workshop.
          </CardDescription>
          {saved.length > 0 && (
            <CardAction>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmClear(true)}
              >
                Clear history
              </Button>
            </CardAction>
          )}
        </CardHeader>
        {saved.length === 0 && !history.isPending && !showPending && (
          <CardContent className="flex flex-wrap items-center gap-2">
            {SUGGESTIONS.map((question) => (
              <Button
                key={question}
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => send(question)}
              >
                {question}
              </Button>
            ))}
          </CardContent>
        )}
      </Card>

      {history.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading questions">
          <Skeleton className="h-9 w-2/3 self-end rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      ) : history.isError && !history.data ? (
        <ErrorState
          title="Couldn't load your questions"
          error={history.error}
          onRetry={() => void history.refetch()}
        />
      ) : (
        (saved.length > 0 || showPending) && (
          <section className="flex flex-col gap-4" aria-label="Questions and answers">
            {history.hasNextPage && (
              <Button
                variant="ghost"
                size="sm"
                className="self-center"
                disabled={history.isFetchingNextPage}
                onClick={() => void history.fetchNextPage()}
              >
                {history.isFetchingNextPage && <Spinner />}
                Show earlier questions
              </Button>
            )}
            <ol className="flex flex-col gap-4">
              {saved.map((item) => (
                <Exchange key={item.id} question={item.question} shown={item} />
              ))}
              {showPending && (
                <Exchange
                  question={pending.question}
                  shown={pending}
                  writing={!pending.error && !pending.savedId}
                  error={pending.error}
                  onRetry={() => send(pending.question)}
                />
              )}
            </ol>
          </section>
        )
      )}

      <Card>
        <CardContent>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => void form.handleSubmit((values) => send(values.question))(event)}
          >
            <FormField
              control={form.control}
              name="question"
              label={`Ask about your ${vehicleName(vehicle)}`}
              render={(field) => (
                <Textarea
                  {...field}
                  rows={2}
                  placeholder="e.g. How often should the engine oil be changed?"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
              )}
            />
            <Button type="submit" className="self-end" disabled={busy}>
              {ask.isPending && <Spinner />}
              Ask
            </Button>
          </form>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Clear this car's questions?"
        description={`Every question and answer about your ${vehicleName(vehicle)} is deleted. The manual stays.`}
        confirmLabel="Clear history"
        destructive
        onConfirm={() =>
          clear.mutateAsync().then(
            () => {
              setPending(null);
              toast.success("History cleared");
            },
            (error: unknown) => {
              toast.error(normalizeApiError(error).message);
            },
          )
        }
      />
    </div>
  );
}

function Exchange({
  question,
  shown,
  writing = false,
  error,
  onRetry,
}: {
  question: string;
  shown: Shown;
  writing?: boolean;
  error?: unknown;
  onRetry?: () => void;
}) {
  return (
    <li className="flex flex-col gap-2">
      <p className="max-w-[80%] self-end rounded-xl border bg-card px-3 py-2 text-sm">{question}</p>
      {error ? (
        <Failed error={error} onRetry={onRetry} />
      ) : writing && !shown.answer ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Spinner />
          Reading the manual. This can take a minute.
        </p>
      ) : (
        <Answer shown={shown} writing={writing} />
      )}
    </li>
  );
}

function Failed({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const apiError = normalizeApiError(error);
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        {apiError.status === 503 ? UNAVAILABLE : apiError.message}
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}

function Answer({ shown, writing }: { shown: Shown; writing: boolean }) {
  const { answer, answered = true, sources, createdAt } = shown;
  // The pages the answer cites; all the pages searched when it cites none.
  const cited = sources.filter((source) => answer.includes(`[${source.citation}]`));
  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <Badge variant="outline">AI answer</Badge>
          {writing ? (
            <span className="flex items-center gap-1.5" role="status">
              <Spinner className="size-3" />
              Writing
            </span>
          ) : (
            createdAt && <span className="font-mono tabular-nums">{formatDate(createdAt)}</span>
          )}
        </div>
        {answered ? (
          <p className="text-sm whitespace-pre-line">{answer}</p>
        ) : (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
            The manual doesn't seem to cover this. Try asking another way
            {sources.length > 0 ? ", or read the closest pages below." : "."}
          </p>
        )}
        {!writing && sources.length > 0 && <Sources sources={cited.length > 0 ? cited : sources} />}
      </CardContent>
    </Card>
  );
}

function Sources({ sources }: { sources: AssistantSource[] }) {
  return (
    <Accordion type="multiple" className="border-t" aria-label="Manual pages used">
      {sources.map((source) => (
        <AccordionItem key={source.citation} value={String(source.citation)}>
          <AccordionTrigger className="text-sm">
            <span className="tabular-nums">
              [{source.citation}] {source.page ? `Page ${source.page}` : "Page unknown"}
              {source.section ? ` · ${source.section}` : ""}
            </span>
          </AccordionTrigger>
          {/* Normal white-space: the PDF's column line breaks become one flowing passage. */}
          <AccordionContent className="ml-1 border-l-2 pl-3 text-sm text-muted-foreground">
            {source.excerpt}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
