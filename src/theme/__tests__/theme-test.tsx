import React from "react";
import { Text } from "react-native";
import { render } from "@testing-library/react-native";
import { ThemeProvider, makeStyles, useAppTheme } from "../ThemeProvider";
import { darkTheme, lightTheme } from "../theme";
import { palette, typography } from "../tokens";

const useStyles = makeStyles((t) => ({
  label: { color: t.colors.ink, fontSize: t.typography.body.fontSize },
}));

function Probe() {
  const theme = useAppTheme();
  const styles = useStyles();
  return (
    <Text style={styles.label} testID="probe">
      {theme.scheme}
    </Text>
  );
}

describe("theme", () => {
  test("light and dark themes expose the same semantic keys", () => {
    expect(Object.keys(darkTheme.colors).sort()).toEqual(Object.keys(lightTheme.colors).sort());
  });

  test("the accent is the historical primary green and ink is not pure black", () => {
    expect(lightTheme.colors.accent).toBe("#4CAF50");
    expect(lightTheme.colors.ink).toBe(palette.ink);
    expect(lightTheme.colors.ink).not.toBe("#000000");
  });

  test("no type size below the 12 pt floor", () => {
    for (const style of Object.values(typography)) expect(style.fontSize).toBeGreaterThanOrEqual(12);
  });

  test("useAppTheme defaults to light and makeStyles resolves tokens", async () => {
    const screen = await render(<Probe />);
    const node = screen.getByTestId("probe");
    expect(node.props.children).toBe("light");
    const flat = Object.assign({}, ...[node.props.style].flat());
    expect(flat.color).toBe(palette.ink);
    expect(flat.fontSize).toBe(16);
  });

  test("ThemeProvider switches the scheme for the subtree", async () => {
    const screen = await render(
      <ThemeProvider theme={darkTheme}>
        <Probe />
      </ThemeProvider>
    );
    expect(screen.getByTestId("probe").props.children).toBe("dark");
  });
});
