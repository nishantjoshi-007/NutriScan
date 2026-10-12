import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Import translation files
import en from "./locales/en.json";
import gu from "./locales/gu.json";
import { logger } from "../utils/logger";

const LANGUAGE_DETECTOR = {
  type: "languageDetector" as const,
  async: true,
  detect: async (callback: (lang: string) => void) => {
    try {
      const savedLanguage = await AsyncStorage.getItem("user-language");
      if (savedLanguage) {
        callback(savedLanguage);
      } else {
        callback("en"); // Default to English
      }
    } catch (error) {
      logger.error("Error detecting language:", error);
      callback("en");
    }
  },
  init: () => {},
  cacheUserLanguage: async (language: string) => {
    try {
      await AsyncStorage.setItem("user-language", language);
    } catch (error) {
      logger.error("Error caching language:", error);
    }
  },
};

// eslint-disable-next-line import/no-named-as-default-member -- i18next's instance API is `i18n.use`
i18n
  .use(LANGUAGE_DETECTOR)
  .use(initReactI18next)
  .init({
    resources: {
      en: {
        translation: en,
      },
      gu: {
        translation: gu,
      },
    },
    fallbackLng: "en",
    debug: __DEV__ && typeof jest === "undefined",
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
  });

export default i18n;
