import React, { useState } from "react";
import { View, Modal, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useTranslation } from "react-i18next";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { QUICK_WEIGHTS, sanitizeNumericInput, validateWeightInput } from "../utils/weight";
import { useIsOnline } from "../network/NetworkProvider";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { toneColors } from "../theme/tones";
import {
  AppText,
  Button,
  Card,
  Chip,
  FooterBar,
  FOOTER_SPACE,
  IconButton,
  Input,
  Notice,
  Screen,
  ScreenHeader,
} from "./ui";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

/**
 * Quick-add suggestions. These names are appended to the description that is sent to the
 * model verbatim, so they stay in English on purpose and are not translated.
 */
export const QUICK_SUGGESTIONS: { name: string; icon: IoniconName }[] = [
  { name: "Apple", icon: "nutrition" },
  { name: "Rice", icon: "restaurant" },
  { name: "Paneer", icon: "cube-outline" },
  { name: "Egg", icon: "egg" },
  { name: "Roti", icon: "pizza-outline" },
  { name: "Dal", icon: "cafe-outline" },
];

/** Unit values are what the AI prompt receives; labels come from `addFoodModal.units.*`. */
export const PORTION_UNITS = [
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

interface AddFoodModalProps {
  visible: boolean;
  onClose: () => void;
  /** `amount` is in `unit` (grams only when unit === "g"); the model converts other units. */
  onSubmit: (foodDescription: string, amount: number, unit: string) => void;
  loading?: boolean;
  /** Translated failure from the last submit (AI or storage); shown inside the sheet, which stays open. */
  error?: string | null;
}

const useStyles = makeStyles((t) => ({
  root: { flex: 1 },
  content: { gap: t.spacing.xxl, paddingTop: t.spacing.sm },
  headline: { gap: t.spacing.sm },
  section: { gap: t.spacing.md },
  chipRow: { gap: t.spacing.sm, paddingRight: t.spacing.lg },
  tipRow: { flexDirection: "row", gap: t.spacing.md, alignItems: "flex-start" },
  tipBody: { flex: 1, gap: t.spacing.xs },
}));

/**
 * The form lives in its own component rendered inside <Modal>, which unmounts its children
 * whenever `visible` is false. Closing (from the screen or the back button) and a successful
 * save (the screen hides the modal) therefore always reopen an empty form.
 */
const AddFoodModal: React.FC<AddFoodModalProps> = ({ visible, onClose, onSubmit, loading = false, error = null }) => (
  <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    <AddFoodForm onClose={onClose} onSubmit={onSubmit} loading={loading} error={error} />
  </Modal>
);

const AddFoodForm: React.FC<Omit<AddFoodModalProps, "visible">> = ({
  onClose,
  onSubmit,
  loading = false,
  error = null,
}) => {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const online = useIsOnline();
  const infoTone = toneColors(theme, "info");
  const [foodDescription, setFoodDescription] = useState("");
  const [portionAmount, setPortionAmount] = useState(DEFAULT_AMOUNT);
  const [portionUnit, setPortionUnit] = useState<PortionUnit>(PORTION_UNITS[0]);
  const [amountErrorKey, setAmountErrorKey] = useState<string | null>(null);

  const handleQuickAdd = (suggestion: string) => {
    setFoodDescription((prev) => (prev.trim() ? `${prev}, ${suggestion}` : suggestion));
  };

  const handleAmountChange = (text: string) => {
    setPortionAmount(sanitizeNumericInput(text));
    setAmountErrorKey(null);
  };

  const handleUnitSelect = (unit: PortionUnit) => {
    setPortionUnit(unit);
    setAmountErrorKey(null);
  };

  const handleQuickWeight = (grams: number) => {
    setPortionAmount(String(grams));
    setPortionUnit(PORTION_UNITS[0]);
    setAmountErrorKey(null);
  };

  const handleSubmit = () => {
    const description = foodDescription.trim();
    if (!description || loading || !online) return;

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

  // The analysis is an AI call: offline, the form stays editable but cannot be sent.
  const canSubmit = foodDescription.trim().length > 0 && !loading && online;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      {/* The sheet already sits below the status bar; the footer handles the bottom inset. */}
      <Screen safeTop={false} bottomSpace={FOOTER_SPACE} contentStyle={styles.content}>
        <ScreenHeader
          title={t("addFoodModal.logMeal")}
          style={{ paddingHorizontal: 0 }}
          action={
            <IconButton icon="close" accessibilityLabel={t("common.close")} onPress={onClose} testID="add-food-close" />
          }
        />

        <View style={styles.headline}>
          <AppText variant="title">{t("addFoodModal.whatDidYouEat")}</AppText>
          <AppText variant="body" color="inkSecondary">
            {t("addFoodModal.describeMealForAI")}
          </AppText>
        </View>

        <Input
          multiline
          placeholder={t("addFoodModal.mealDescriptionPlaceholder")}
          value={foodDescription}
          onChangeText={setFoodDescription}
          testID="add-food-description"
        />

        <View style={styles.section}>
          <AppText variant="label" color="inkSecondary">
            {t("addFoodModal.quickAddSuggestions")}
          </AppText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {QUICK_SUGGESTIONS.map((suggestion) => (
              <Chip
                key={suggestion.name}
                label={suggestion.name}
                icon={suggestion.icon}
                onPress={() => handleQuickAdd(suggestion.name)}
                testID={`add-food-suggestion-${suggestion.name}`}
              />
            ))}
          </ScrollView>
        </View>

        <View style={styles.section}>
          <Input
            label={t("addFoodModal.portionSize")}
            keyboardType="decimal-pad"
            placeholder={DEFAULT_AMOUNT}
            value={portionAmount}
            onChangeText={handleAmountChange}
            error={amountErrorKey ? t(amountErrorKey) : null}
            right={
              <AppText variant="label" color="inkSecondary">
                {t(portionUnit.labelKey)}
              </AppText>
            }
            testID="add-food-amount"
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {PORTION_UNITS.map((unit) => (
              <Chip
                key={unit.value}
                size="sm"
                label={t(unit.labelKey)}
                selected={portionUnit.value === unit.value}
                onPress={() => handleUnitSelect(unit)}
                testID={`add-food-unit-${unit.value}`}
              />
            ))}
          </ScrollView>
          {/* Quick weights: tapping one switches the unit back to grams */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {QUICK_WEIGHTS.map(({ grams, labelKey }) => (
              <Chip
                key={grams}
                label={t(labelKey)}
                selected={portionUnit.value === "g" && portionAmount === String(grams)}
                onPress={() => handleQuickWeight(grams)}
                testID={`add-food-quick-${grams}`}
              />
            ))}
          </ScrollView>
        </View>

        <Card tone="info">
          <View style={styles.tipRow}>
            <Ionicons name="bulb-outline" size={20} color={infoTone.fg} />
            <View style={styles.tipBody}>
              <AppText variant="label" colorValue={infoTone.ink}>
                {t("addFoodModal.ckdTrackingTip")}
              </AppText>
              <AppText variant="caption" colorValue={infoTone.ink}>
                {t("addFoodModal.ckdTipText")}
              </AppText>
            </View>
          </View>
        </Card>

        {!online ? <Notice tone="warning" message={t("common.offlineAction")} testID="add-food-offline" /> : null}
        {error ? <Notice tone="danger" message={error} testID="add-food-error" /> : null}
      </Screen>

      <FooterBar variant="attached">
        <Button
          size="lg"
          icon="sparkles"
          label={t("addFoodModal.analyzeFood")}
          loading={loading}
          disabled={!canSubmit}
          onPress={handleSubmit}
          testID="add-food-submit"
        />
      </FooterBar>
    </KeyboardAvoidingView>
  );
};

export default AddFoodModal;
