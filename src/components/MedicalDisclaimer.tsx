import React from "react";
import { StyleSheet, Text, View, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";

interface Props {
  style?: ViewStyle;
  /** "banner" is the full card with title; "compact" is a single muted line for list screens. */
  variant?: "banner" | "compact";
}

/** Shown wherever AI-derived nutrition or safety information is displayed. */
export default function MedicalDisclaimer({ style, variant = "banner" }: Props) {
  const { t } = useTranslation();

  if (variant === "compact") {
    return (
      <View style={[styles.compact, style]} accessibilityRole="text">
        <Ionicons name="information-circle-outline" size={14} color="#6B7280" />
        <Text style={styles.compactText}>{t("safety.disclaimerTitle")}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.banner, style]} accessibilityRole="text">
      <View style={styles.bannerHeader}>
        <Ionicons name="medical-outline" size={18} color="#92400E" />
        <Text style={styles.bannerTitle}>{t("safety.disclaimerTitle")}</Text>
      </View>
      <Text style={styles.bannerBody}>{t("safety.disclaimerBody")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 6,
  },
  bannerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  bannerTitle: {
    color: "#92400E",
    fontWeight: "700",
    fontSize: 14,
  },
  bannerBody: {
    color: "#78350F",
    fontSize: 13,
    lineHeight: 19,
  },
  compact: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
  },
  compactText: {
    color: "#6B7280",
    fontSize: 12,
  },
});
