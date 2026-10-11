import React, { useState } from "react";
import {
  View,
  StyleSheet,
  Alert,
  ScrollView,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from "react-native";
import { Text } from "@ui-kitten/components";
import { useTranslation } from "react-i18next";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { TextSearchScreenNavigationProp } from "../types/navigation";
import { logger } from "../utils/logger";

const QUICK_SUGGESTIONS = [
  { name: "Apple", icon: "nutrition" },
  { name: "Dal", icon: "cafe-outline" },
  { name: "Roti", icon: "pizza-outline" },
  { name: "Rice", icon: "restaurant" },
  { name: "Yogurt", icon: "water-outline" },
  { name: "Paneer", icon: "cube-outline" },
];

export default function TextSearchScreen() {
  const navigation = useNavigation<TextSearchScreenNavigationProp>();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [searchText, setSearchText] = useState("");
  const [weight, setWeight] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);

  const handleWeightChange = (text: string) => {
    // Only allow numbers and one decimal point
    const numericText = text.replace(/[^0-9.]/g, "");
    const decimalCount = (numericText.match(/\./g) || []).length;

    if (decimalCount <= 1) {
      setWeight(numericText);
    }
  };

  const handleQuickAdd = (suggestion: string) => {
    setSearchText((prev) => {
      if (prev.trim()) {
        return `${prev}, ${suggestion}`;
      }
      return suggestion;
    });
  };

  const analyzeFood = async () => {
    if (!searchText.trim()) {
      Alert.alert(t("textSearch.missingInformation"), t("textSearch.enterFoodDescription"));
      return;
    }

    const weightValue = parseFloat(weight) || 100; // Default to 100g if no weight provided

    if (weightValue <= 0 || weightValue > 5000) {
      Alert.alert(t("textSearch.invalidWeight"), t("textSearch.weightRange"));
      return;
    }

    setIsProcessing(true);

    try {
      navigation.navigate("Results", {
        imageUri: "", // No image for text search
        weight: weightValue,
        calories: 0, // Will be calculated in ResultsScreen
        confidence: 0, // Will be calculated in ResultsScreen
        searchText: searchText.trim(), // Pass the search text
        summary: {
          macros: {
            protein: 0,
            carbs: 0,
            fat: 0,
            fiber: 0,
            sugar: 0,
          },
          vitamins: [],
          minerals: [],
          warnings: [],
          tips: [],
        },
        nutritionData: null, // Will be calculated in ResultsScreen
      });
    } catch (error) {
      logger.error("Error proceeding to analysis:", error);
      Alert.alert(t("textSearch.error"), t("textSearch.analysisError"));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGoBack = () => {
    navigation.goBack();
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={handleGoBack}>
            <Ionicons name="chevron-back" size={24} color="#111811" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t("textSearch.title")}</Text>
          <View style={styles.headerSpacer} />
        </View>

        <ScrollView style={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {/* Meal Description Section */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>{t("textSearch.describeYourMeal")}</Text>
            <View style={styles.textAreaContainer}>
              <TextInput
                style={styles.textArea}
                placeholder={t("textSearch.mealPlaceholder")}
                placeholderTextColor="#9CA3AF"
                multiline
                value={searchText}
                onChangeText={setSearchText}
                textAlignVertical="top"
              />
            </View>
          </View>

          {/* Quick Suggestions */}
          <View style={styles.section}>
            <View style={styles.suggestionHeader}>
              <Text style={styles.suggestionLabel}>{t("textSearch.quickSuggestions")}</Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.suggestionsScroll}
            >
              {QUICK_SUGGESTIONS.map((suggestion) => (
                <TouchableOpacity
                  key={suggestion.name}
                  style={styles.suggestionChip}
                  onPress={() => handleQuickAdd(suggestion.name)}
                  activeOpacity={0.7}
                >
                  <Ionicons name={suggestion.icon as any} size={18} color="#166534" />
                  <Text style={styles.suggestionText}>{suggestion.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* Weight Input */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>{t("textSearch.estimatedWeight")}</Text>
            <View style={styles.weightInputContainer}>
              <TextInput
                style={styles.weightInput}
                placeholder={t("textSearch.weightPlaceholder")}
                placeholderTextColor="#9CA3AF"
                keyboardType="numeric"
                value={weight}
                onChangeText={handleWeightChange}
                maxLength={6}
              />
              <Text style={styles.gramsLabel}>{t("textSearch.grams")}</Text>
            </View>
          </View>

          {/* Bottom Padding */}
          <View style={{ height: 20 }} />
        </ScrollView>

        {/* Floating Analyze Button */}
        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
          <TouchableOpacity
            style={[styles.analyzeButton, (!searchText.trim() || isProcessing) && styles.analyzeButtonDisabled]}
            onPress={analyzeFood}
            disabled={!searchText.trim() || isProcessing}
            activeOpacity={0.9}
          >
            {isProcessing ? (
              <ActivityIndicator size="small" color="#0e1b0e" />
            ) : (
              <Ionicons name="analytics" size={22} color="#0e1b0e" />
            )}
            <Text style={styles.analyzeButtonText}>
              {isProcessing ? t("textSearch.analyzing") : t("textSearch.analyzeMeal")}
            </Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F6F8F6",
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: "#F6F8F6",
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#111811",
  },
  headerSpacer: {
    width: 40,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  section: {
    marginBottom: 24,
  },
  sectionLabel: {
    fontSize: 16,
    fontWeight: "600",
    color: "#111811",
    marginBottom: 12,
  },
  textAreaContainer: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D0E7D1",
    overflow: "hidden",
  },
  textArea: {
    minHeight: 180,
    padding: 16,
    fontSize: 16,
    color: "#111811",
    lineHeight: 24,
  },
  suggestionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  suggestionLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#374151",
  },
  viewAllText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#166534",
  },
  suggestionsScroll: {
    gap: 12,
  },
  suggestionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(48, 232, 55, 0.1)",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(48, 232, 55, 0.2)",
  },
  suggestionText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#166534",
  },
  weightInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D0E7D1",
    height: 56,
    paddingHorizontal: 16,
  },
  weightInput: {
    flex: 1,
    fontSize: 18,
    color: "#111811",
  },
  gramsLabel: {
    fontSize: 16,
    color: "#9CA3AF",
    fontWeight: "500",
  },
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 16,
    backgroundColor: "transparent",
  },
  analyzeButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#30E837",
    borderRadius: 12,
    height: 56,
    shadowColor: "#22C55E",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  analyzeButtonDisabled: {
    backgroundColor: "#86EFAC",
    shadowOpacity: 0,
    elevation: 0,
  },
  analyzeButtonText: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#0e1b0e",
  },
});
