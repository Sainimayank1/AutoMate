import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { DataTable, type DataTableColumn } from "@/components/common/data-table";

type Item = { name: string };

const items: Item[] = Array.from({ length: 25 }, (_, index) => ({
  name: `Item ${String(index + 1).padStart(2, "0")}`,
}));
const columns: DataTableColumn<Item>[] = [{ accessorKey: "name", header: "Name" }];

/** The body rows: the first row is the header. */
const bodyRows = () => screen.getAllByRole("row").slice(1);

describe("DataTable", () => {
  it("shows a server page whole and unsorted, without a pager of its own", () => {
    render(<DataTable columns={columns} data={items} paginate={false} />);

    expect(bodyRows()).toHaveLength(25);
    expect(screen.queryByRole("button", { name: /Name/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Pagination" })).not.toBeInTheDocument();
  });

  it("sorts and pages on the client", async () => {
    const user = userEvent.setup();
    render(<DataTable columns={columns} data={items} pageSize={10} />);

    expect(bodyRows()).toHaveLength(10);
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Name/ }));
    expect(screen.getByRole("columnheader", { name: /Name/ })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    expect(bodyRows()[0]).toHaveTextContent("Item 01");

    await user.click(screen.getByRole("button", { name: /Name/ }));
    expect(screen.getByRole("columnheader", { name: /Name/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    expect(bodyRows()[0]).toHaveTextContent("Item 25");

    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    expect(bodyRows()[0]).toHaveTextContent("Item 15");
  });
});
