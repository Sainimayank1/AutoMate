import {
  type AssistantAnswer,
  assistantQuestionSchema,
  type AssistantQuestionValues,
  type Vehicle,
  type VehicleManual,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, Info } from "lucide-react";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";

import { FormField } from "@/components/common/form-field";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { vehicleName } from "@/features/garage/constants";
import { normalizeApiError } from "@/lib/api-error";

import { useAskAssistant } from "../hooks/use-assistant";

const SUGGESTIONS = [
  "How big is the fuel tank?",
  "Which engine oil should I use?",
  "Where is the tyre pressure label?",
  "What does the engine warning light mean?",
];

/** The web shows a generic message for every 5xx; a 503 here means the manual service. */
const UNAVAILABLE = "Couldn't reach the manual assistant. Try again in a minute.";

type Exchange = { id: number; question: string; answer?: AssistantAnswer; error?: unknown };

/**
 * Questions and answers for one vehicle, kept for this visit only (nothing is saved). Answers are
 * AI-written, so they're labelled as such and show the manual pages they came from.
 */
export function Conversation({ vehicle, manual }: { vehicle: Vehicle; manual: VehicleManual }) {
  const ask = useAskAssistant(vehicle.id);
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const nextId = useRef(0);
  const form = useForm<AssistantQuestionValues>({
    resolver: zodResolver(assistantQuestionSchema),
    defaultValues: { question: "" },
  });

  const send = (question: string) => {
    const id = ++nextId.current;
    const settle = (result: Partial<Exchange>) =>
      setExchanges((list) => list.map((item) => (item.id === id ? { ...item, ...result } : item)));
    setExchanges((list) => [...list, { id, question }]);
    form.reset({ question: "" });
    ask.mutate(
      { question },
      { onSuccess: (answer) => settle({ answer }), onError: (error) => settle({ error }) },
    );
  };
  const retry = (exchange: Exchange) => {
    setExchanges((list) => list.filter((item) => item.id !== exchange.id));
    send(exchange.question);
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
        </CardHeader>
        {exchanges.length === 0 && (
          <CardContent className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((question) => (
              <Button
                key={question}
                variant="outline"
                size="sm"
                disabled={ask.isPending}
                onClick={() => send(question)}
              >
                {question}
              </Button>
            ))}
          </CardContent>
        )}
      </Card>

      {exchanges.length > 0 && (
        <ol className="flex flex-col gap-4" aria-label="Questions and answers">
          {exchanges.map((exchange) => (
            <li key={exchange.id} className="flex flex-col gap-2">
              <p className="self-end rounded-xl border bg-card px-3 py-2 text-sm">
                {exchange.question}
              </p>
              <Answer exchange={exchange} onRetry={() => retry(exchange)} />
            </li>
          ))}
        </ol>
      )}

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
        <Button type="submit" className="self-end" disabled={ask.isPending}>
          {ask.isPending && <Spinner />}
          Ask
        </Button>
      </form>
    </div>
  );
}

function Answer({ exchange, onRetry }: { exchange: Exchange; onRetry: () => void }) {
  if (exchange.error) {
    const error = normalizeApiError(exchange.error);
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
          {error.status === 503 ? UNAVAILABLE : error.message}
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (!exchange.answer) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Spinner />
        Reading the manual. This can take a minute.
      </p>
    );
  }
  const { answer, answered, sources } = exchange.answer;
  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <Badge variant="outline">AI answer</Badge>
        {answered ? (
          <p className="text-sm whitespace-pre-line">{answer}</p>
        ) : (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
            The manual doesn't seem to cover this. Try asking another way
            {sources.length > 0 ? ", or read the closest pages below." : "."}
          </p>
        )}
        {sources.length > 0 && (
          <Accordion type="multiple" aria-label="Manual pages used">
            {sources.map((source) => (
              <AccordionItem key={source.citation} value={String(source.citation)}>
                <AccordionTrigger className="text-sm">
                  <span className="tabular-nums">
                    [{source.citation}] {source.page ? `Page ${source.page}` : "Page unknown"}
                    {source.section ? ` · ${source.section}` : ""}
                  </span>
                </AccordionTrigger>
                <AccordionContent className="text-sm whitespace-pre-line text-muted-foreground">
                  {source.excerpt}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}
      </CardContent>
    </Card>
  );
}
