import { sheetScreenOptions } from "../sheets";
import { darkTheme, lightTheme } from "../../theme/theme";

describe("sheetScreenOptions", () => {
  it("returns native-stack form sheet options from the theme", () => {
    expect(sheetScreenOptions(lightTheme)).toEqual({
      presentation: "formSheet",
      sheetAllowedDetents: "fitToContents",
      sheetCornerRadius: lightTheme.radii.card,
      sheetGrabberVisible: true,
      contentStyle: { backgroundColor: lightTheme.colors.surface },
      headerShown: false,
    });
  });

  it("follows the dark theme background", () => {
    expect(sheetScreenOptions(darkTheme).contentStyle).toEqual({
      backgroundColor: darkTheme.colors.surface,
    });
  });
});
