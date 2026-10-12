import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { useTranslation } from "react-i18next";
import { useIsOnline } from "../network/NetworkProvider";
import type { ScreenProps } from "../types/navigation";
import { QUICK_WEIGHTS, sanitizeNumericInput, validateWeightInput } from "../utils/weight";
import { makeStyles } from "../theme/ThemeProvider";
import {
  AppText,
  Button,
  Card,
  Chip,
  FOOTER_SPACE,
  FooterBar,
  Input,
  Notice,
  Screen,
  ScreenHeader,
  SectionHeader,
} from "../components/ui";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

/** Used when the optional weight field is left empty (see `textSearch.weightSubtitle`). */
const DEFAULT_WEIGHT_G = 100;

/**
 * Quick suggestions. `name` is the English value appended to the description and sent to the
 * model; the visible chip label comes from `textSearch.quick.<slug>`.
 */
export const QUICK_SUGGESTIONS: readonly { slug: string; name: string; icon: IoniconName }[] = [
  { slug: "apple", name: "Apple", icon: "nutrition" },
  { slug: "dal", name: "Dal", icon: "cafe-outline" },
  { slug: "roti", name: "Roti", icon: "pizza-outline" },
  { slug: "rice", name: "Rice", icon: "restaurant" },
  { slug: "yogurt", name: "Yogurt", icon: "water-outline" },
  { slug: "paneer", name: "Paneer", icon: "cube-outline" },
];

const useStyles = makeStyles((t) => ({
  flex: { flex: 1 },
  section: { marginTop: t.spacing.xl, gap: t.spacing.md },
  suggestionRow: { gap: t.spacing.sm, paddingVertical: t.spacing.xxs },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: t.spacing.sm },
  tips: { gap: t.spacing.xs },
}));

export default function TextSearchScreen({ navigation }: ScreenProps<"TextSearch">) {
  const { t } = useTranslation();
  const styles = useStyles();
  const online = useIsOnline();
  const [searchText, setSearchText] = useState("");
  const [weight, setWeight] = useState("");
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [weightError, setWeightError] = useState<string | null>(null);

  const handleDescriptionChange = (text: string) => {
    setSearchText(text);
    if (descriptionError) setDescriptionError(null);
  };

  const handleWeightChange = (text: string) => {
    setWeight(sanitizeNumericInput(text));
    if (weightError) setWeightError(null);
  };

  const handleQuickAdd = (suggestion: string) => {
    setSearchText((prev) => (prev.trim() ? `${prev}, ${suggestion}` : suggestion));
    if (descriptionError) setDescriptionError(null);
  };

  const analyzeFood = () => {
    const description = searchText.trim();
    if (!description) {
      setDescriptionError(t("textSearch.enterFoodDescription"));
      return;
    }

    // Weight is optional: empty means the default portion. Anything typed must validate;
    // invalid input shows the error instead of silently becoming the default.
    let weightValue = DEFAULT_WEIGHT_G;
    if (weight.trim() !== "") {
      const validation = validateWeightInput(weight);
      if (!validation.ok) {
        setWeightError(t(validation.errorKey));
        return;
      }
      weightValue = validation.grams;
    }

    // Results runs the analysis; it only needs what to analyse.
    navigation.navigate("Results", { source: "text", weight: weightValue, searchText: description });
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <Screen bottomSpace={FOOTER_SPACE}>
        <ScreenHeader
          title={t("textSearch.title")}
          onBack={() => navigation.goBack()}
          style={{ paddingHorizontal: 0 }}
        />

        <View style={styles.section}>
          <Input
            label={t("textSearch.describeYourMeal")}
            placeholder={t("textSearch.mealPlaceholder")}
            value={searchText}
            onChangeText={handleDescriptionChange}
            error={descriptionError}
            multiline
            testID="food-description-input"
          />
          {/* Inputs stay editable offline; only the analysis (a model call) is blocked. */}
          {!online ? <Notice tone="warning" message={t("common.offlineAction")} testID="text-search-offline" /> : null}
        </View>

        <View style={styles.section}>
          <AppText variant="label" color="inkSecondary">
            {t("textSearch.quickSuggestions")}
          </AppText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.suggestionRow}>
            {QUICK_SUGGESTIONS.map((suggestion) => (
              <Chip
                key={suggestion.slug}
                label={t(`textSearch.quick.${suggestion.slug}`)}
                icon={suggestion.icon}
                onPress={() => handleQuickAdd(suggestion.name)}
                testID={`quick-${suggestion.slug}`}
              />
            ))}
          </ScrollView>
        </View>

        <View style={styles.section}>
          <Input
            label={t("textSearch.estimatedWeight")}
            placeholder={t("textSearch.weightPlaceholder")}
            hint={t("textSearch.weightSubtitle")}
            value={weight}
            onChangeText={handleWeightChange}
            error={weightError}
            keyboardType="numeric"
            maxLength={6}
            size="lg"
            right={
              <AppText variant="bodyStrong" color="inkSecondary">
                {t("common.units.g")}
              </AppText>
            }
            testID="weight-input"
          />
          <AppText variant="label" color="inkSecondary">
            {t("textSearch.quickSelect")}
          </AppText>
          <View style={styles.chipWrap}>
            {QUICK_WEIGHTS.map((option) => (
              <Chip
                key={option.grams}
                label={t(option.labelKey)}
                selected={weight === String(option.grams)}
                onPress={() => handleWeightChange(String(option.grams))}
              />
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Card tone="info">
            <View style={styles.tips}>
              <SectionHeader title={t("textSearch.tipsTitle")} style={{ marginBottom: 0 }} />
              {(["tip1", "tip2", "tip3", "tip4"] as const).map((key) => (
                <AppText key={key} variant="caption" color="inkSecondary">
                  {t(`textSearch.${key}`)}
                </AppText>
              ))}
            </View>
          </Card>
        </View>
      </Screen>

      <FooterBar>
        <Button
          size="lg"
          icon="analytics"
          label={t("textSearch.analyzeMeal")}
          onPress={analyzeFood}
          disabled={!searchText.trim() || !online}
          testID="analyze-button"
        />
      </FooterBar>
    </KeyboardAvoidingView>
  );
}
