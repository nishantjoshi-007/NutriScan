import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "../../i18n/i18n";
import PersonSwitcherScreen from "../PersonSwitcherScreen";
import type { Person } from "../../services/peopleService";

const mockPeople: Record<string, jest.Mock> = {};

jest.mock("../../services/peopleService", () => {
  const names = ["listPeople", "getActivePerson", "setActivePerson", "createPerson", "renamePerson", "deletePerson"];
  const service: Record<string, unknown> = {};
  for (const n of names) service[n] = (...args: unknown[]) => mockPeople[n](...args);
  return { __esModule: true, PERSON_NAME_MAX_LENGTH: 60, default: service };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("expo-haptics", () => ({
  __esModule: true,
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light" },
}));

const mummy: Person = { id: "p1", name: "Mummy", createdAt: "2026-10-01T00:00:00.000Z" };
const kaka: Person = { id: "p2", name: "Kaka", createdAt: "2026-10-02T00:00:00.000Z" };

function setUp(people: Person[] = [mummy, kaka], active: Person | null = mummy) {
  mockPeople.listPeople = jest.fn(() => Promise.resolve(people));
  mockPeople.getActivePerson = jest.fn(() => Promise.resolve(active));
  mockPeople.setActivePerson = jest.fn(() => Promise.resolve());
  mockPeople.createPerson = jest.fn((name: string) => Promise.resolve({ id: "p3", name, createdAt: "" }));
  mockPeople.renamePerson = jest.fn((id: string, name: string) => Promise.resolve({ id, name, createdAt: "" }));
  mockPeople.deletePerson = jest.fn(() => Promise.resolve());
}

function makeNavigation() {
  return { navigate: jest.fn(), goBack: jest.fn() } as any;
}
const route = { key: "s", name: "PersonSwitcher", params: undefined } as any;

beforeEach(async () => {
  setUp();
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("<PersonSwitcherScreen />", () => {
  test("lists people with the active one marked and a close button", async () => {
    const navigation = makeNavigation();
    const screen = await render(<PersonSwitcherScreen navigation={navigation} route={route} />);
    expect(await screen.findByText("Whose usual day?")).toBeTruthy();
    const active = screen.getByTestId("person-p1");
    expect(active.props.accessibilityLabel).toBe("Mummy, Now showing");
    expect(active.props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId("person-p2").props.accessibilityState).toEqual({ selected: false });
    expect(screen.getByLabelText("Change Kaka")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Close"));
    expect(navigation.goBack).toHaveBeenCalled();
  });

  test("tapping a person makes them active and goes back", async () => {
    const navigation = makeNavigation();
    const screen = await render(<PersonSwitcherScreen navigation={navigation} route={route} />);
    await fireEvent.press(await screen.findByTestId("person-p2"));
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(mockPeople.setActivePerson).toHaveBeenCalledWith("p2");
  });

  test("tapping the active person just closes", async () => {
    const navigation = makeNavigation();
    const screen = await render(<PersonSwitcherScreen navigation={navigation} route={route} />);
    await fireEvent.press(await screen.findByTestId("person-p1"));
    expect(navigation.goBack).toHaveBeenCalled();
    expect(mockPeople.setActivePerson).not.toHaveBeenCalled();
  });

  test("a failed switch stays open with a notice", async () => {
    mockPeople.setActivePerson = jest.fn(() => Promise.reject(new Error("disk")));
    const navigation = makeNavigation();
    const screen = await render(<PersonSwitcherScreen navigation={navigation} route={route} />);
    await fireEvent.press(await screen.findByTestId("person-p2"));
    expect(await screen.findByText("Couldn’t switch to Kaka. Try again.")).toBeTruthy();
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  test("adds a person after checking the name", async () => {
    const screen = await render(<PersonSwitcherScreen navigation={makeNavigation()} route={route} />);
    await fireEvent.press(await screen.findByText("Add person"));
    await fireEvent.changeText(screen.getByLabelText("Name"), "   ");
    await fireEvent.press(screen.getByText("Add"));
    expect(screen.getByText("Write a name.")).toBeTruthy();
    expect(mockPeople.createPerson).not.toHaveBeenCalled();

    mockPeople.listPeople = jest.fn(() => Promise.resolve([mummy, kaka, { id: "p3", name: "Papa", createdAt: "" }]));
    await fireEvent.changeText(screen.getByLabelText("Name"), "  Papa ");
    await fireEvent.press(screen.getByText("Add"));
    await waitFor(() => expect(mockPeople.createPerson).toHaveBeenCalledWith("Papa"));
    expect(await screen.findByTestId("person-p3")).toBeTruthy();
    expect(screen.queryByTestId("person-add-form")).toBeNull();
  });

  test("with nobody yet the add form is open", async () => {
    setUp([], null);
    const screen = await render(<PersonSwitcherScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText("No people yet. Add the person whose food you check.")).toBeTruthy();
    expect(screen.getByTestId("person-add-form")).toBeTruthy();
  });

  test("renames a person", async () => {
    const screen = await render(<PersonSwitcherScreen navigation={makeNavigation()} route={route} />);
    await fireEvent.press(await screen.findByLabelText("Change Kaka"));
    const field = screen.getByTestId("person-p2-form-name");
    expect(field.props.value).toBe("Kaka");
    mockPeople.listPeople = jest.fn(() => Promise.resolve([mummy, { ...kaka, name: "Kaka ji" }]));
    await fireEvent.changeText(field, "Kaka ji");
    await fireEvent.press(screen.getByText("Save name"));
    await waitFor(() => expect(mockPeople.renamePerson).toHaveBeenCalledWith("p2", "Kaka ji"));
    expect(await screen.findByText("Kaka ji")).toBeTruthy();
  });

  test("deletes a person only after the confirmation", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const screen = await render(<PersonSwitcherScreen navigation={makeNavigation()} route={route} />);
    await fireEvent.press(await screen.findByLabelText("Change Kaka"));
    await fireEvent.press(screen.getByText("Delete"));
    expect(alert).toHaveBeenCalledWith(
      "Delete Kaka?",
      "Their usual day and daily limits are deleted too. This can’t be undone.",
      expect.any(Array)
    );
    expect(mockPeople.deletePerson).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0][2] as { style?: string; onPress?: () => Promise<void> }[];
    mockPeople.listPeople = jest.fn(() => Promise.resolve([mummy]));
    await act(async () => {
      await buttons.find((b) => b.style === "destructive")!.onPress?.();
    });
    expect(mockPeople.deletePerson).toHaveBeenCalledWith("p2");
    await waitFor(() => expect(screen.queryByTestId("person-p2")).toBeNull());
  });

  test("a load failure offers Try again and a way out", async () => {
    mockPeople.listPeople = jest.fn(() => Promise.reject(new Error("disk")));
    const navigation = makeNavigation();
    const screen = await render(<PersonSwitcherScreen navigation={navigation} route={route} />);
    expect(await screen.findByText("Couldn’t load the people on this phone.")).toBeTruthy();
    mockPeople.listPeople = jest.fn(() => Promise.resolve([mummy]));
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByTestId("person-p1")).toBeTruthy();
  });

  test("Gujarati", async () => {
    await i18n.changeLanguage("gu");
    const screen = await render(<PersonSwitcherScreen navigation={makeNavigation()} route={route} />);
    expect(await screen.findByText("કોનો સામાન્ય દિવસ?")).toBeTruthy();
    expect(screen.getByText("વ્યક્તિ ઉમેરો")).toBeTruthy();
    expect(screen.getByLabelText("બંધ કરો")).toBeTruthy();
  });
});
