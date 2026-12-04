import { DEFAULT_REGIONAL, type RegionalPreferences } from "@automate/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CurrencyIcon } from "@/components/common/currency-icon";
import { MoneyInput } from "@/components/common/money-input";
import { DistanceInput, FuelPriceInput, VolumeInput } from "@/components/common/unit-input";
import { useRegionalStore } from "@/stores/regional-store";
import { asTyped, efficiencyConversion, priceConversion } from "@/utils/unit-conversion";

const US: RegionalPreferences = {
  locale: "en-US",
  currency: "USD",
  distanceUnit: "MI",
  volumeUnit: "US_GAL",
  efficiencyUnit: "MPG_US",
  dateFormat: "MDY",
  timeZone: "America/New_York",
};

/** A form field: keeps the stored value and reports each change. */
function Field({
  initial,
  onStored,
  input,
}: {
  initial: string;
  onStored: (value: string) => void;
  input: "distance" | "volume" | "price";
}) {
  const [value, setValue] = useState(initial);
  const props = {
    "aria-label": "value",
    value,
    onChange: (next: string) => {
      setValue(next);
      onStored(next);
    },
  };
  if (input === "volume") return <VolumeInput {...props} fuelUnit="L" />;
  if (input === "price") return <FuelPriceInput {...props} fuelUnit="L" />;
  return <DistanceInput {...props} />;
}

describe("unit inputs", () => {
  afterEach(() => useRegionalStore.setState({ regional: DEFAULT_REGIONAL }));

  it("India types km and litres as they're stored", async () => {
    const stored = vi.fn();
    render(<Field initial="8450" onStored={stored} input="distance" />);
    expect(screen.getByRole("textbox")).toHaveValue("8,450");
    expect(screen.getByText("km")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox"), "0");
    expect(stored).toHaveBeenLastCalledWith("84500");
  });

  it("shows miles, stores km, and leaves an untouched value as it was", async () => {
    useRegionalStore.setState({ regional: US });
    const stored = vi.fn();
    render(<Field initial="8450" onStored={stored} input="distance" />);
    const input = screen.getByRole("textbox");
    expect(input).toHaveValue("5,251");
    expect(screen.getByText("mi")).toBeInTheDocument();
    await userEvent.click(input);
    await userEvent.tab();
    expect(stored).not.toHaveBeenCalled();
    await userEvent.clear(input);
    await userEvent.type(input, "100");
    expect(stored).toHaveBeenLastCalledWith("161");
    expect(input).toHaveValue("100");
  });

  it("takes gallons and a price per gallon, stored per litre", async () => {
    useRegionalStore.setState({ regional: US });
    const quantity = vi.fn();
    const price = vi.fn();
    render(
      <>
        <Field initial="" onStored={quantity} input="volume" />
        <Field initial="" onStored={price} input="price" />
      </>,
    );
    const [volumeField, priceField] = screen.getAllByRole("textbox");
    await userEvent.type(volumeField!, "10");
    expect(quantity).toHaveBeenLastCalledWith("37.854");
    await userEvent.type(priceField!, "3.459");
    expect(price).toHaveBeenLastCalledWith("0.913771");
  });

  it("pre-fills a stored figure as the field shows it", () => {
    expect(asTyped("101.4286", priceConversion(DEFAULT_REGIONAL, "L", 2, 6), 2)).toBe("101.43");
    expect(asTyped("16.84", efficiencyConversion(DEFAULT_REGIONAL, "L", 2, 4), 2)).toBe("16.84");
    // $3.46 a gallon, kept per litre so the plan shows exactly $3.46.
    expect(asTyped("0.9138", priceConversion(US, "L", 2, 6), 2)).toBe("0.914035");
    expect(asTyped("12.1", efficiencyConversion(US, "L", 2, 4), 2)).toBe("12.0996");
  });

  it("money shows the account's currency: ₹ before in India, € after in Germany", () => {
    const { unmount } = render(<MoneyInput aria-label="amount" value="1500" onChange={() => {}} />);
    expect(screen.getByText("₹")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("1,500");
    unmount();
    useRegionalStore.setState({
      regional: { ...DEFAULT_REGIONAL, locale: "de-DE", currency: "EUR" },
    });
    const { container } = render(
      <>
        <MoneyInput aria-label="amount" value="1500.5" onChange={() => {}} />
        <CurrencyIcon />
      </>,
    );
    expect(screen.getByRole("textbox")).toHaveValue("1.500,5");
    // After the number.
    expect(
      screen.getByRole("textbox").compareDocumentPosition(screen.getByText("€")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(container.querySelector(".lucide-euro")).not.toBeNull();
  });
});
