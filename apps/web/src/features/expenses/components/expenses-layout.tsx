import { Lock, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { Can } from "@/components/common/can";
import { PageContainer } from "@/components/common/page-container";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ALL_VEHICLES } from "@/features/expenses/hooks/use-expense-filters";
import { useCan } from "@/hooks/use-can";

/** The module's tabs, each a route. */
const TABS = [
  { value: "overview", label: "Overview", path: "/expenses" },
  { value: "transactions", label: "Transactions", path: "/expenses/transactions" },
  { value: "recurring", finance: true, label: "Recurring", path: "/expenses/recurring" },
  { value: "budgets", finance: true, label: "Budgets", path: "/expenses/budgets" },
  { value: "ownership", finance: true, label: "Ownership", path: "/expenses/ownership" },
  { value: "insights", label: "Insights", path: "/expenses/insights" },
  { value: "categories", label: "Categories", path: "/expenses/categories" },
] as const;

/**
 * Stitch "Expenses" screens: one header and the module's tabs above every tab page.
 * Tabs are links (each tab is a route), styled with the shared Tabs primitive.
 */
export function ExpensesLayout({
  tab,
  actions,
  children,
}: {
  tab: (typeof TABS)[number]["value"];
  /** Extra header actions, before "Add expense". */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { search } = useLocation();
  const scope = new URLSearchParams(search).get("vehicle");
  // "All vehicles" are your own. Loans, budgets and ownership cost aren't for drivers and viewers.
  const mayRead = useCan()("finance.read", scope) || scope === ALL_VEHICLES;
  const hidden = !mayRead && TABS.some((item) => item.value === tab && "finance" in item);
  return (
    <PageContainer>
      <PageHeader
        title="Expenses"
        description="Every rupee spent on your vehicles"
        actions={
          <>
            {actions}
            <Can to="expense.create">
              <Button asChild>
                <Link to="/expenses/new">
                  <Plus data-icon="inline-start" />
                  Add expense
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <Tabs value={tab}>
        <TabsList aria-label="Expense sections">
          {TABS.filter((item) => mayRead || !("finance" in item)).map((item) => (
            <TabsTrigger key={item.value} value={item.value} asChild>
              {/* Keep the vehicle scope and filters when switching tabs. */}
              <Link to={{ pathname: item.path, search }}>{item.label}</Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {hidden ? (
        <EmptyState
          icon={Lock}
          title="Not part of your role"
          description="Loans, budgets and ownership cost are for the owner, co-owners and admins of this vehicle."
        />
      ) : (
        children
      )}
    </PageContainer>
  );
}
