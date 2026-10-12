import React, { useState } from "react";
import {
  View,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Text } from "@ui-kitten/components";
import { useTranslation } from "react-i18next";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { QUICK_WEIGHTS, sanitizeNumericInput, validateWeightInput } from "../utils/weight";

interface AddFoodModalProps {
  visible: boolean;
  onClose: () => void;
  /** `amount` is in `unit` (grams only when unit === "g"); the model converts other units. */
  onSubmit: (foodDescription: string, amount: number, unit: string) => void;
  loading?: boolean;
}

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const QUICK_SUGGESTIONS: { name: string; icon: IoniconName }[] = [
  { name: "Apple", icon: "nutrition" },
  { name: "Rice", icon: "restaurant" },
  { name: "Paneer", icon: "cube-outline" },
  { name: "Egg", icon: "egg" },
  { name: "Roti", icon: "pizza-outline" },
  { name: "Dal", icon: "cafe-outline" },
];

/** Unit values are what the AI prompt receives; labels come from `addFoodModal.units.*`. */
const PORTION_UNITS = [
  { value: "g", labelKey: "addFoodModal.units.grams" },
  { value: "ml", labelKey: "addFoodModal.units.milliliters" },
  { value: "kg", labelKey: "addFoodModal.units.kilograms" },
  { value: "L", labelKey: "addFoodModal.units.liters" },
  { value: "oz", labelKey: "addFoodModal.units.ounces" },
  { value: "cup", labelKey: "addFoodModal.units.cups" },
  { value: "tbsp", labelKey: "addFoodModal.units.tablespoons" },
  { value: "tsp", labelKey: "addFoodModal.units.teaspoons" },
  { value: "piece", labelKey: "addFoodModal.units.pieces" },
] as const;

type PortionUnit = (typeof PORTION_UNITS)[number];

const DEFAULT_AMOUNT = "100";

/**
 * The form lives in its own component rendered inside <Modal>, which unmounts its children
 * whenever `visible` is false. Closing (from the screen or the back button) and a successful
 * save (the screen hides the modal) therefore always reopen an empty form.
 */
const AddFoodModal: React.FC<AddFoodModalProps> = ({ visible, onClose, onSubmit, loading = false }) => (
  <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    <AddFoodForm onClose={onClose} onSubmit={onSubmit} loading={loading} />
  </Modal>
);

const AddFoodForm: React.FC<Omit<AddFoodModalProps, "visible">> = ({ onClose, onSubmit, loading = false }) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [foodDescription, setFoodDescription] = useState("");
  const [portionAmount, setPortionAmount] = useState(DEFAULT_AMOUNT);
  const [portionUnit, setPortionUnit] = useState<PortionUnit>(PORTION_UNITS[0]);
  const [showUnitPicker, setShowUnitPicker] = useState(false);
  const [amountErrorKey, setAmountErrorKey] = useState<string | null>(null);

  const handleQuickAdd = (suggestion: string) => {
    setFoodDescription((prev) => {
      if (prev.trim()) {
        return `${prev}, ${suggestion}`;
      }
      return suggestion;
    });
  };

  const handleAmountChange = (text: string) => {
    setPortionAmount(sanitizeNumericInput(text));
    setAmountErrorKey(null);
  };

  const handleQuickWeight = (grams: number) => {
    setPortionAmount(String(grams));
    setPortionUnit(PORTION_UNITS[0]);
    setShowUnitPicker(false);
    setAmountErrorKey(null);
  };

  const handleSubmit = () => {
    const description = foodDescription.trim();
    if (!description || loading) return;

    if (portionUnit.value === "g") {
      const result = validateWeightInput(portionAmount);
      if (!result.ok) {
        setAmountErrorKey(result.errorKey);
        return;
      }
      onSubmit(description, result.grams, "g");
      return;
    }

    // Other units are converted to grams by the model; only check for a positive number here.
    const amount = parseFloat(portionAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setAmountErrorKey("addFoodModal.errors.invalidAmount");
      return;
    }
    onSubmit(description, amount, portionUnit.value);
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={onClose} testID="add-food-close">
          <Ionicons name="chevron-back" size={24} color="#111811" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t("addFoodModal.logMeal")}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* Headline */}
        <View style={styles.headlineSection}>
          <Text style={styles.headline}>{t("addFoodModal.whatDidYouEat")}</Text>
          <Text style={styles.subheadline}>{t("addFoodModal.describeMealForAI")}</Text>
        </View>

        {/* Main Text Input */}
        <View style={styles.inputSection}>
          <View style={styles.textInputContainer}>
            <TextInput
              style={styles.textInput}
              placeholder={t("addFoodModal.mealDescriptionPlaceholder")}
              placeholderTextColor="#608562"
              multiline
              value={foodDescription}
              onChangeText={setFoodDescription}
              textAlignVertical="top"
              testID="add-food-description"
            />
            <View style={styles.textInputIcon}>
              <MaterialCommunityIcons name="text-box-outline" size={20} color="#4CAF50" style={{ opacity: 0.4 }} />
            </View>
          </View>
        </View>

        {/* Quick Add Suggestions */}
        <View style={styles.suggestionsSection}>
          <Text style={styles.sectionLabel}>{t("addFoodModal.quickAddSuggestions")}</Text>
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
                <Ionicons name={suggestion.icon} size={18} color="#4CAF50" />
                <Text style={styles.suggestionText}>{suggestion.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Portion Size */}
        <View style={styles.portionSection}>
          <Text style={styles.portionLabel}>{t("addFoodModal.portionSize")}</Text>
          <View style={styles.portionRow}>
            <View style={styles.portionAmountContainer}>
              <TextInput
                style={[styles.portionInput, amountErrorKey !== null && styles.portionInputError]}
                placeholder={DEFAULT_AMOUNT}
                placeholderTextColor="#9CA3AF"
                keyboardType="decimal-pad"
                value={portionAmount}
                onChangeText={handleAmountChange}
                testID="add-food-amount"
              />
            </View>
            <TouchableOpacity
              style={styles.portionUnitContainer}
              onPress={() => setShowUnitPicker(!showUnitPicker)}
              testID="add-food-unit"
            >
              <Text style={styles.portionUnitText}>{t(portionUnit.labelKey)}</Text>
              <Ionicons name="chevron-down" size={20} color="#607D62" />
            </TouchableOpacity>
          </View>
          {amountErrorKey !== null && (
            <Text style={styles.amountError} accessibilityRole="alert">
              {t(amountErrorKey)}
            </Text>
          )}
          {showUnitPicker && (
            <View style={styles.unitPicker}>
              {PORTION_UNITS.map((unit) => (
                <TouchableOpacity
                  key={unit.value}
                  style={[styles.unitOption, portionUnit.value === unit.value && styles.unitOptionActive]}
                  onPress={() => {
                    setPortionUnit(unit);
                    setShowUnitPicker(false);
                    setAmountErrorKey(null);
                  }}
                >
                  <Text
                    style={[styles.unitOptionText, portionUnit.value === unit.value && styles.unitOptionTextActive]}
                  >
                    {t(unit.labelKey)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          {/* Quick weights: tapping one switches the unit back to grams */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickWeightsRow}>
            {QUICK_WEIGHTS.map(({ grams, labelKey }) => {
              const active = portionUnit.value === "g" && portionAmount === String(grams);
              return (
                <TouchableOpacity
                  key={grams}
                  style={[styles.quickWeightChip, active && styles.quickWeightChipActive]}
                  onPress={() => handleQuickWeight(grams)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.quickWeightText, active && styles.quickWeightTextActive]}>{t(labelKey)}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* CKD Tracking Tip */}
        <View style={styles.tipCard}>
          <View style={styles.tipIconContainer}>
            <Ionicons name="bulb-outline" size={20} color="#3B82F6" />
          </View>
          <View style={styles.tipContent}>
            <Text style={styles.tipTitle}>{t("addFoodModal.ckdTrackingTip")}</Text>
            <Text style={styles.tipText}>{t("addFoodModal.ckdTipText")}</Text>
          </View>
        </View>

        <View style={styles.bottomPadding} />
      </ScrollView>

      {/* Submit Button */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.submitButton, (!foodDescription.trim() || loading) && styles.submitButtonDisabled]}
          onPress={handleSubmit}
          disabled={!foodDescription.trim() || loading}
          activeOpacity={0.9}
          testID="add-food-submit"
        >
          <Ionicons name="sparkles" size={20} color="#FFFFFF" />
          <Text style={styles.submitButtonText}>
            {loading ? t("textSearch.analyzing") : t("addFoodModal.analyzeFood")}
          </Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F6F7F6",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: "#F6F7F6",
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
    paddingHorizontal: 20,
  },
  headlineSection: {
    marginTop: 8,
    marginBottom: 16,
  },
  headline: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 8,
  },
  subheadline: {
    fontSize: 14,
    color: "#607D62",
  },
  inputSection: {
    marginBottom: 24,
  },
  textInputContainer: {
    position: "relative",
  },
  textInput: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D6E1D6",
    padding: 16,
    minHeight: 160,
    fontSize: 16,
    color: "#111811",
    lineHeight: 24,
  },
  textInputIcon: {
    position: "absolute",
    bottom: 12,
    right: 12,
  },
  suggestionsSection: {
    marginBottom: 24,
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: "500",
    color: "#608562",
    marginBottom: 12,
  },
  suggestionsScroll: {
    gap: 10,
  },
  suggestionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(76, 175, 80, 0.1)",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(76, 175, 80, 0.1)",
  },
  suggestionText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#111811",
  },
  portionSection: {
    marginBottom: 24,
  },
  portionLabel: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#111811",
    marginBottom: 12,
  },
  optionalText: {
    fontWeight: "400",
    color: "#9CA3AF",
  },
  portionRow: {
    flexDirection: "row",
    gap: 12,
  },
  portionAmountContainer: {
    flex: 1,
  },
  portionInput: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D6E1D6",
    paddingHorizontal: 16,
    height: 48,
    fontSize: 16,
    color: "#111811",
  },
  portionInputError: {
    borderColor: "#EF4444",
  },
  amountError: {
    marginTop: 8,
    fontSize: 13,
    color: "#B91C1C",
  },
  quickWeightsRow: {
    gap: 8,
    marginTop: 12,
  },
  quickWeightChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D6E1D6",
  },
  quickWeightChipActive: {
    backgroundColor: "rgba(76, 175, 80, 0.1)",
    borderColor: "#4CAF50",
  },
  quickWeightText: {
    fontSize: 13,
    color: "#111811",
  },
  quickWeightTextActive: {
    color: "#4CAF50",
    fontWeight: "600",
  },
  portionUnitContainer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D6E1D6",
    paddingHorizontal: 16,
    height: 48,
  },
  portionUnitText: {
    fontSize: 16,
    color: "#111811",
  },
  unitPicker: {
    marginTop: 8,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D6E1D6",
    overflow: "hidden",
  },
  unitOption: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  unitOptionActive: {
    backgroundColor: "rgba(76, 175, 80, 0.1)",
  },
  unitOptionText: {
    fontSize: 16,
    color: "#111811",
  },
  unitOptionTextActive: {
    color: "#4CAF50",
    fontWeight: "600",
  },
  tipCard: {
    flexDirection: "row",
    backgroundColor: "#EFF6FF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#DBEAFE",
    padding: 16,
    gap: 12,
  },
  tipIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
  },
  tipContent: {
    flex: 1,
  },
  tipTitle: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#1E293B",
    marginBottom: 4,
  },
  tipText: {
    fontSize: 12,
    color: "#475569",
    lineHeight: 18,
  },
  bottomPadding: {
    height: 120,
  },
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: 16,
    paddingBottom: 16,
    backgroundColor: "#F6F7F6",
  },
  submitButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#4CAF50",
    borderRadius: 12,
    height: 56,
    shadowColor: "#4CAF50",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  submitButtonDisabled: {
    backgroundColor: "#A5D6A7",
    shadowOpacity: 0,
    elevation: 0,
  },
  submitButtonText: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#FFFFFF",
  },
});

export default AddFoodModal;
