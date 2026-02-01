import React from "react";
import { View, StyleSheet, TouchableOpacity } from "react-native";
import { Text } from "@ui-kitten/components";
import { useTranslation } from "react-i18next";
import { LanguageSwitcherProps } from "../types/components";

const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({ style }) => {
  const { i18n } = useTranslation();

  const setLanguage = (language: string) => {
    if (i18n.language !== language) {
      i18n.changeLanguage(language);
    }
  };

  const isEnglish = i18n.language === "en";

  return (
    <View style={[styles.container, style]}>
      <TouchableOpacity
        style={[styles.languageButton, isEnglish && styles.activeButton]}
        onPress={() => setLanguage("en")}
        activeOpacity={0.8}
      >
        <Text style={[styles.languageText, isEnglish && styles.activeText]}>EN</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.languageButton, !isEnglish && styles.activeButton]}
        onPress={() => setLanguage("gu")}
        activeOpacity={0.8}
      >
        <Text style={[styles.languageText, !isEnglish && styles.activeText]}>GJ</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 3,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  languageButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  activeButton: {
    backgroundColor: "#4CAF50",
    shadowColor: "#4CAF50",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  languageText: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#9CA3AF",
  },
  activeText: {
    color: "#FFFFFF",
  },
});

export default LanguageSwitcher;
