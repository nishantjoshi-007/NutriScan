import React, { useState, useEffect, useRef, useCallback } from "react";
import { StyleSheet, Alert, ScrollView } from "react-native";
import { Layout, Text, Input, Button, Card, Spinner, Toggle } from "@ui-kitten/components";
import { useTranslation } from "react-i18next";
import gemini from "../services/geminiService";
import { aiErrorMessageKey } from "../services/ai/errors";
import { WeightInputScreenProps } from "../types/navigation";
import { WeightEstimate } from "../types/services";
import { QUICK_WEIGHTS, sanitizeNumericInput, validateWeightInput } from "../utils/weight";
import { logger } from "../utils/logger";

export default function WeightInputScreen({ navigation, route }: WeightInputScreenProps) {
  const { t } = useTranslation();
  const { imageUri } = route.params;
  // Two separate inputs: what the AI suggested (fine-tunable) and what the user typed by hand.
  // Switching the toggle swaps between them; neither overwrites the other.
  const [autoWeight, setAutoWeight] = useState("");
  const [manualWeight, setManualWeight] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [useAutoWeight, setUseAutoWeight] = useState(true);
  const [estimate, setEstimate] = useState<WeightEstimate | null>(null);
  const [isEstimating, setIsEstimating] = useState(false);
  // Mirrors `useAutoWeight` so an in-flight request can read the toggle at resolution time.
  const autoEnabledRef = useRef(true);
  // Monotonic id so a slower earlier response (or one from before "Try again") is dropped.
  const requestIdRef = useRef(0);
  const requestedOnMountRef = useRef(false);

  // Named function expression so "Try again" can re-enter without referencing the const before
  // it is declared (React Compiler `react-hooks/immutability`).
  const estimateWeight = useCallback(
    async function runEstimate(): Promise<void> {
      const requestId = ++requestIdRef.current;
      setIsEstimating(true);
      try {
        const result = await gemini.estimateWeightFromImage(imageUri);
        if (requestId !== requestIdRef.current) return; // superseded by a newer request
        // Cache the estimate for this visit so toggling auto back on never re-calls the model.
        setEstimate(result);
        // Only touch the visible weight if the user still wants the automatic estimate.
        if (autoEnabledRef.current) setAutoWeight(String(result.weight));
      } catch (error) {
        if (requestId !== requestIdRef.current) return;
        logger.error("Weight estimation failed:", error);
        // The user already switched to manual input: do not interrupt them.
        if (!autoEnabledRef.current) return;
        Alert.alert(t("weightInput.estimationFailed"), t(aiErrorMessageKey(error)), [
          {
            text: t("weightInput.manualInput"),
            onPress: () => {
              autoEnabledRef.current = false;
              setUseAutoWeight(false);
            },
          },
          { text: t("results.tryAgain"), onPress: () => void runEstimate() },
        ]);
      } finally {
        if (requestId === requestIdRef.current) setIsEstimating(false);
      }
    },
    [imageUri, t]
  );

  // Estimate once when the screen opens (guarded so StrictMode / dependency changes never re-request).
  useEffect(() => {
    if (requestedOnMountRef.current) return;
    requestedOnMountRef.current = true;
    void estimateWeight();
  }, [estimateWeight]);

  const handleToggleAuto = (checked: boolean) => {
    autoEnabledRef.current = checked;
    setUseAutoWeight(checked);
    if (!checked) return;
    if (estimate) {
      setAutoWeight(String(estimate.weight));
      return;
    }
    // No cached estimate (the first attempt failed) and nothing in flight: ask once more.
    if (!isEstimating) void estimateWeight();
  };

  const weight = useAutoWeight ? autoWeight : manualWeight;

  const handleWeightChange = (text: string) => {
    const numericText = sanitizeNumericInput(text);
    if (useAutoWeight) {
      setAutoWeight(numericText);
    } else {
      setManualWeight(numericText);
    }
  };

  const analyzeFood = async () => {
    const validation = validateWeightInput(weight);
    if (!validation.ok) {
      Alert.alert(t("weightInput.invalidWeight"), t(validation.errorKey));
      return;
    }

    setIsProcessing(true);

    try {
      navigation.navigate("Results", {
        imageUri,
        weight: validation.grams,
        calories: 0, // Will be calculated in ResultsScreen
        confidence: 0, // Will be calculated in ResultsScreen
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
      Alert.alert(t("weightInput.analysisError"), t("weightInput.failedToAnalyze"), [{ text: t("common.ok") }]);
    } finally {
      setIsProcessing(false);
    }
  };

  const renderUnitAccessory = () => (
    <Text category="s1" appearance="hint">
      {t("weightInput.grams")}
    </Text>
  );

  const renderEstimateCard = () => {
    if (!estimate || !useAutoWeight) return null;

    return (
      <Card style={styles.estimateCard} status={estimate.confidence > 0.7 ? "success" : "warning"}>
        <Layout level="1">
          <Text category="h6" style={styles.estimateTitle}>
            {"🧠 " + t("weightInput.aiSmartEstimate")}
          </Text>
          <Layout style={styles.estimateDetails} level="1">
            {estimate.volume != null && (
              <Text category="s1">
                {t("weightInput.volume")}: ~{Math.round(estimate.volume)} cm³
              </Text>
            )}
            <Text category="s1">
              {t("weightInput.estimatedWeight")}: {estimate.weight}g
            </Text>
            {estimate.detectedFood && (
              <Text category="s1">
                {t("weightInput.detected")}: {estimate.detectedFood}
              </Text>
            )}
            <Text category="c1" appearance="hint">
              {t("weightInput.confidence")}: {Math.round(estimate.confidence * 100)}%
            </Text>
            <Text category="c1" appearance="hint">
              {t("weightInput.method")}: {t("weightInput.aiImageAnalysis")}
            </Text>
          </Layout>
          {estimate.reasoning && (
            <Layout style={styles.geminiAnalysis} level="1">
              <Text category="c1" appearance="hint" style={styles.analysisTitle}>
                💡 {t("weightInput.aiReasoning")}:
              </Text>
              <Text category="c1" appearance="hint" style={styles.analysisText}>
                {estimate.reasoning}
              </Text>
            </Layout>
          )}
        </Layout>
      </Card>
    );
  };

  return (
    <Layout style={styles.container} level="1">
      <ScrollView style={styles.scrollView} showsVerticalScrollIndicator={false}>
        <Layout style={styles.content} level="1">
          {/* Weight Method Toggle */}
          <Card style={styles.toggleCard}>
            <Layout style={styles.toggleContainer} level="1">
              <Layout style={styles.toggleRow} level="1">
                <Text category="s1" style={styles.toggleLabel}>
                  {t("weightInput.estimateWeight")}
                </Text>
                <Toggle
                  testID="auto-weight-toggle"
                  checked={useAutoWeight}
                  onChange={handleToggleAuto}
                  status="primary"
                />
              </Layout>
              <Text category="c1" appearance="hint">
                {t("weightInput.aiEstimate")}
              </Text>
            </Layout>
          </Card>

          {/* AI Estimate Display */}
          {renderEstimateCard()}

          {/* Loading State for Estimation */}
          {isEstimating && useAutoWeight && (
            <Card style={styles.loadingCard}>
              <Layout style={styles.loadingContainer} level="1">
                <Spinner size="large" status="primary" />
                <Text category="s1" style={styles.loadingText}>
                  {t("weightInput.estimating")}
                </Text>
              </Layout>
            </Card>
          )}

          {/* Manual Input Section */}
          <Layout style={styles.inputSection} level="1">
            <Text style={styles.title} category="h4" status="basic">
              {useAutoWeight ? t("weightInput.adjustWeight") : t("weightInput.enterWeightManually")}
            </Text>
            <Text style={styles.subtitle} category="s1" appearance="hint">
              {useAutoWeight ? t("weightInput.aiEstimateHelp") : t("weightInput.helpText")}
            </Text>

            {/* Manual Input */}
            <Input
              testID="weight-input"
              style={styles.weightInput}
              value={weight}
              onChangeText={handleWeightChange}
              placeholder={t("weightInput.enterWeight")}
              keyboardType="numeric"
              maxLength={6}
              accessoryRight={renderUnitAccessory}
              size="large"
              status="primary"
              disabled={useAutoWeight && isEstimating}
            />

            {!useAutoWeight && (
              <>
                {/* Quick Weight Buttons */}
                <Text style={styles.quickSelectLabel} category="s1" status="basic">
                  {t("weightInput.quickSelect")}
                </Text>
                <Layout style={styles.quickButtonsContainer} level="1">
                  {QUICK_WEIGHTS.map((option) => {
                    const selected = manualWeight === String(option.grams);
                    return (
                      <Button
                        key={option.grams}
                        style={styles.quickButton}
                        status={selected ? "primary" : "basic"}
                        appearance={selected ? "filled" : "outline"}
                        size="small"
                        onPress={() => setManualWeight(String(option.grams))}
                      >
                        {t(option.labelKey)}
                      </Button>
                    );
                  })}
                </Layout>
              </>
            )}

            {/* Analyze Button */}
            <Button
              style={styles.analyzeButton}
              status="primary"
              size="large"
              onPress={analyzeFood}
              disabled={!weight || isProcessing || (useAutoWeight && isEstimating)}
              accessoryLeft={isProcessing ? () => <Spinner size="small" status="control" /> : undefined}
            >
              {isProcessing ? t("weightInput.analyzing") : t("weightInput.analyzeNutrition")}
            </Button>

            {/* Help Text */}
            <Text style={styles.helpText} category="c1" appearance="hint">
              💡 {t("weightInput.helpTip")}
            </Text>
          </Layout>
        </Layout>
      </ScrollView>
    </Layout>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    padding: 20,
  },
  toggleCard: {
    marginBottom: 16,
  },
  toggleContainer: {
    padding: 4,
  },
  toggleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  toggleLabel: {
    fontWeight: "600",
  },
  estimateCard: {
    marginBottom: 16,
  },
  estimateTitle: {
    marginBottom: 8,
  },
  estimateDetails: {
    marginBottom: 8,
  },
  geminiAnalysis: {
    marginTop: 8,
    padding: 8,
    backgroundColor: "rgba(0,0,0,0.05)",
    borderRadius: 4,
  },
  analysisTitle: {
    fontWeight: "600",
    marginBottom: 4,
  },
  analysisText: {
    fontStyle: "italic",
    lineHeight: 16,
  },
  loadingCard: {
    marginBottom: 16,
  },
  loadingContainer: {
    alignItems: "center",
    padding: 16,
  },
  loadingText: {
    marginTop: 12,
    textAlign: "center",
  },
  inputSection: {
    flex: 1,
  },
  title: {
    textAlign: "center",
    marginBottom: 8,
  },
  subtitle: {
    textAlign: "center",
    marginBottom: 24,
  },
  weightInput: {
    marginBottom: 16,
  },
  quickSelectLabel: {
    marginBottom: 12,
    fontWeight: "600",
  },
  quickButtonsContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    marginBottom: 24,
  },
  quickButton: {
    width: "30%",
    marginBottom: 8,
  },
  analyzeButton: {
    marginBottom: 16,
  },
  helpText: {
    textAlign: "center",
    fontStyle: "italic",
  },
});
