import React from "react";
import { Text } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { sheetScreenOptions } from "../navigation/sheets";
import { lightTheme } from "../theme/theme";

type Params = { A: undefined; B: { id: string }; Sheet: undefined };
const Stack = createNativeStackNavigator<Params>();

function A({ navigation }: { navigation: { navigate: (n: "B", p: { id: string }) => void } }) {
  return <Text onPress={() => navigation.navigate("B", { id: "7" })}>go to B</Text>;
}
function B({ route }: { route: { params: { id: string } } }) {
  return <Text>B {route.params.id}</Text>;
}
function SheetScreen() {
  return <Text>sheet</Text>;
}

describe("native stack", () => {
  it("navigates between routes with typed params, including a sheet route", async () => {
    await render(
      <NavigationContainer>
        <Stack.Navigator
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: lightTheme.colors.canvas },
            animation: "fade",
          }}
        >
          <Stack.Screen name="A" component={A as never} />
          <Stack.Screen name="B" component={B as never} />
          <Stack.Screen name="Sheet" component={SheetScreen} options={sheetScreenOptions(lightTheme)} />
        </Stack.Navigator>
      </NavigationContainer>
    );
    expect(screen.getByText("go to B")).toBeTruthy();
    await fireEvent.press(screen.getByText("go to B"));
    expect(screen.getByText("B 7")).toBeTruthy();
  });
});
