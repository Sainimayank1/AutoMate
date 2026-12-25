import { FUEL_CATEGORY_KEY } from "@automate/shared";
import { Car } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";

import { LinkNotice } from "@/components/common/link-notice";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { LoadingState } from "@/components/feedback/loading-state";
import { Button } from "@/components/ui/button";
import { ExpenseForm } from "@/features/expenses/components/expense-form";
import { emptyExpenseForm, toExpenseForm } from "@/features/expenses/components/expense-form-model";
import {
  useCreateExpense,
  useExpense,
  useExpenseCategories,
} from "@/features/expenses/hooks/use-expenses";
import { linkCategoryChoice, linkCategoryKey } from "@/features/expenses/link-category";
import { useRequestedVehicle } from "@/hooks/use-requested-vehicle";

/**
 * `/expenses/new[?vehicle=<id>&category=<key>]`: add an expense, for the active vehicle unless
 * another is named, with a system category picked (`parking`, `DAILY_USAGE.TOLL`…; fuel goes to the
 * fill-up form). `?from=<id>` duplicates an expense (dated today) for review before saving; a copy
 * keeps its own vehicle and category, so `vehicle` and `category` are then ignored.
 */
export function Component() {
  const { vehicles, vehicle, note, isPending, isError, error, refetch } =
    useRequestedVehicle("expense.create");
  const [params] = useSearchParams();
  const fromId = params.get("from") ?? undefined;
  const category = fromId ? null : params.get("category");
  const from = useExpense(fromId);
  const categories = useExpenseCategories(from.data?.vehicleId ?? vehicle?.id);
  const create = useCreateExpense();
  // One id per form, kept across retries: a save that timed out but went through isn't repeated.
  const [clientId] = useState(() => crypto.randomUUID());

  if (category && linkCategoryKey(category) === FUEL_CATEGORY_KEY) {
    // Fuel expenses come from fill-ups only.
    const vehicleId = params.get("vehicle");
    return (
      <Navigate
        replace
        to={{
          pathname: "/fuel/new",
          search: vehicleId ? `?vehicle=${encodeURIComponent(vehicleId)}` : "",
        }}
      />
    );
  }
  if (isPending || categories.isPending || (fromId && from.isPending)) {
    return <LoadingState fullScreen label="Loading…" />;
  }
  if (isError || categories.isError) {
    return (
      <ErrorState
        className="min-h-svh"
        title="Couldn't load the form"
        error={error ?? categories.error}
        onRetry={() => void Promise.all([refetch(), categories.refetch()])}
      />
    );
  }
  if (!vehicle) {
    return (
      <EmptyState
        className="min-h-svh"
        icon={Car}
        title="Add a vehicle first"
        description="Expenses are recorded against a vehicle in your garage."
        action={
          <Button asChild>
            <Link to="/garage/new">Add vehicle</Link>
          </Button>
        }
      />
    );
  }
  const choice = category && linkCategoryChoice(categories.data ?? [], linkCategoryKey(category));
  const notes = from.data
    ? []
    : [
        note,
        category &&
          !choice &&
          `The “${category.slice(0, 40)}” category in this link isn't available, so pick one below.`,
      ].filter(Boolean);
  return (
    <ExpenseForm
      mode="create"
      vehicles={vehicles}
      defaultValues={
        from.data
          ? toExpenseForm(from.data, { duplicate: true })
          : { ...emptyExpenseForm(vehicle.id), ...choice }
      }
      onSave={(values) => create.mutateAsync({ ...values, id: clientId })}
      notice={notes.length > 0 && <LinkNotice>{notes.join(" ")}</LinkNotice>}
    />
  );
}
