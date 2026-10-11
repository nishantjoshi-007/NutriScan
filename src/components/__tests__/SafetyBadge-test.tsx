import React from "react";
import { render } from "@testing-library/react-native";
import "../../i18n/i18n";
import SafetyBadge from "../SafetyBadge";
import MedicalDisclaimer from "../MedicalDisclaimer";

describe("<SafetyBadge />", () => {
  test("unknown status renders a visible 'Not assessed' label, not 'Safe'", async () => {
    const { getByText, queryByText } = await render(<SafetyBadge status="unknown" />);
    getByText("Not assessed");
    expect(queryByText("Safe")).toBeNull();
  });

  test("every status carries its label in the accessibility label (never colour-only)", async () => {
    for (const [status, label] of [
      ["safe", "Safe"],
      ["caution", "Use with caution"],
      ["avoid", "Avoid"],
      ["unknown", "Not assessed"],
    ] as const) {
      const { getByLabelText, unmount } = await render(<SafetyBadge status={status} variant="dot" />);
      getByLabelText(label);
      await unmount();
    }
  });

  test("level badges", async () => {
    const { getByText } = await render(<SafetyBadge kind="level" status="moderate" />);
    getByText("Moderate");
  });
});

describe("<MedicalDisclaimer />", () => {
  test("banner shows the title and body", async () => {
    const { getByText } = await render(<MedicalDisclaimer />);
    getByText("Not medical advice");
    getByText(/nephrologist/);
  });
});
