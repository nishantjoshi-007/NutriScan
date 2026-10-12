import "react-native-gesture-handler";
import React, { useEffect } from "react";
import { AppState } from "react-native";
import * as Notifications from "expo-notifications";
import { NavigationContainer } from "@react-navigation/native";
import { createStackNavigator } from "@react-navigation/stack";
import { StatusBar } from "expo-status-bar";
import * as eva from "@ui-kitten/eva";
import { ApplicationProvider } from "@ui-kitten/components";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { greenTheme } from "./src/theme/greenTheme";
import reminderService from "./src/services/reminderService";

// Initialize i18n
import "./src/i18n/i18n";

// Import screens
import HomeScreen from "./src/screens/HomeScreen";
import CameraScreen from "./src/screens/CameraScreen";
import WeightInputScreen from "./src/screens/WeightInputScreen";
import ResultsScreen from "./src/screens/ResultsScreen";
import TextSearchScreen from "./src/screens/TextSearchScreen";
import RecipeSearchScreen from "./src/screens/RecipeSearchScreen";
import RecipeDetailsScreen from "./src/screens/RecipeDetailsScreen";
import FoodLogScreen from "./src/screens/FoodLogScreen";
import RemindersScreen from "./src/screens/RemindersScreen";

// Import navigation types
import { RootStackParamList } from "./src/types/navigation";

const Stack = createStackNavigator<RootStackParamList>();

export default function App() {
  // Repeats without a native trigger are one-shots; re-arm them at start, on foreground and when one fires.
  useEffect(() => {
    const rearm = () => {
      void reminderService.rescheduleRepeatingReminders();
    };
    rearm();
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") rearm();
    });
    const received = Notifications.addNotificationReceivedListener(rearm);
    return () => {
      appState.remove();
      received.remove();
    };
  }, []);

  return (
    <SafeAreaProvider>
      <ApplicationProvider {...eva} theme={greenTheme}>
        <NavigationContainer>
          <StatusBar style="auto" />
          <Stack.Navigator
            initialRouteName="Home"
            screenOptions={{
              headerStyle: {
                backgroundColor: "#4CAF50",
              },
              headerTintColor: "#fff",
              headerTitleStyle: {
                fontWeight: "bold",
              },
              headerTitleAlign: "center",
            }}
          >
            <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Camera" component={CameraScreen} options={{ headerShown: false }} />
            <Stack.Screen
              name="WeightInput"
              component={WeightInputScreen}
              options={{ title: "Verify Weight", headerBackTitle: "" }}
            />
            <Stack.Screen name="TextSearch" component={TextSearchScreen} options={{ headerShown: false }} />
            <Stack.Screen name="RecipeSearch" component={RecipeSearchScreen} options={{ headerShown: false }} />
            <Stack.Screen name="RecipeDetails" component={RecipeDetailsScreen} options={{ headerShown: false }} />
            <Stack.Screen name="FoodLog" component={FoodLogScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Reminders" component={RemindersScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Results" component={ResultsScreen} options={{ headerShown: false }} />
          </Stack.Navigator>
        </NavigationContainer>
      </ApplicationProvider>
    </SafeAreaProvider>
  );
}
