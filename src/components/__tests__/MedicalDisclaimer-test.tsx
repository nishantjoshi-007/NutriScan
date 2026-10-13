import React from "react";
import { render } from "@testing-library/react-native";
import "../../i18n/i18n";
import MedicalDisclaimer from "../MedicalDisclaimer";

describe("<MedicalDisclaimer />", () => {
  test("banner shows the title and body", async () => {
    const { getByText } = await render(<MedicalDisclaimer />);
    getByText("Not medical advice");
    getByText(/nephrologist/);
  });
});
