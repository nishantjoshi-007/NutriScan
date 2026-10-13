import React, { useEffect } from "react";
import { AppState } from "react-native";
import * as Notifications from "expo-notifications";
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ThemeProvider, useAppTheme, useReduceMotion } from "./src/theme/ThemeProvider";
import { NetworkProvider } from "./src/network/NetworkProvider";
import reminderService from "./src/services/reminderService";

// Initialize i18n
import "./src/i18n/i18n";

import HomeScreen from "./src/screens/HomeScreen";
import CameraScreen from "./src/screens/CameraScreen";
import WeightInputScreen from "./src/screens/WeightInputScreen";
import ResultsScreen from "./src/screens/ResultsScreen";
import TextSearchScreen from "./src/screens/TextSearchScreen";
import RecipeSearchScreen from "./src/screens/RecipeSearchScreen";
import RecipeDetailsScreen from "./src/screens/RecipeDetailsScreen";
import FoodLogScreen from "./src/screens/FoodLogScreen";
import RemindersScreen from "./src/screens/RemindersScreen";
import { RootStackParamList } from "./src/types/navigation";

const Stack = createNativeStackNavigator<RootStackParamList>();

// Development-only component gallery: required lazily so release bundles never include it.
// Start Metro with EXPO_PUBLIC_START_SCREEN=KitGallery to open it first.
const KitGalleryScreen: React.ComponentType<any> | null = __DEV__
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- dev-only, kept out of release bundles
    require("./src/screens/KitGalleryScreen").default
  : null;
const INITIAL_ROUTE: keyof RootStackParamList =
  KitGalleryScreen && process.env.EXPO_PUBLIC_START_SCREEN === "KitGallery" ? "KitGallery" : "Home";

/** Lives inside ThemeProvider so the native stack header can read theme colours and i18n. */
function RootNavigator() {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const reduceMotion = useReduceMotion();
  return (
    <Stack.Navigator
      initialRouteName={INITIAL_ROUTE}
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.canvas },
        animation: reduceMotion ? "fade" : "default",
        headerStyle: { backgroundColor: theme.colors.accent },
        headerTintColor: theme.colors.onAccent,
        headerTitleStyle: { fontWeight: "bold" },
        headerTitleAlign: "center",
      }}
    >
      <Stack.Screen name="Home" component={HomeScreen} />
      <Stack.Screen name="Camera" component={CameraScreen} />
      <Stack.Screen
        name="WeightInput"
        component={WeightInputScreen}
        options={{ headerShown: true, title: t("weightInput.title"), headerBackTitle: "" }}
      />
      <Stack.Screen name="TextSearch" component={TextSearchScreen} />
      <Stack.Screen name="RecipeSearch" component={RecipeSearchScreen} />
      <Stack.Screen name="RecipeDetails" component={RecipeDetailsScreen} />
      <Stack.Screen name="FoodLog" component={FoodLogScreen} />
      <Stack.Screen name="Reminders" component={RemindersScreen} />
      <Stack.Screen name="Results" component={ResultsScreen} />
      {KitGalleryScreen ? <Stack.Screen name="KitGallery" component={KitGalleryScreen} /> : null}
    </Stack.Navigator>
  );
}

/** Navigation container on the app theme, so stack cards and transitions use the canvas colour. */
function ThemedNavigation() {
  const theme = useAppTheme();
  const base = theme.scheme === "dark" ? DarkTheme : DefaultTheme;
  const navTheme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: theme.colors.accent,
      background: theme.colors.canvas,
      card: theme.colors.surface,
      text: theme.colors.ink,
      border: theme.colors.border,
      notification: theme.colors.danger,
    },
  };
  return (
    <NavigationContainer theme={navTheme}>
      <StatusBar style="auto" />
      <RootNavigator />
    </NavigationContainer>
  );
}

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
      <ThemeProvider>
        <NetworkProvider>
          <ThemedNavigation />
        </NetworkProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
