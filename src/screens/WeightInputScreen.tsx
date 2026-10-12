import React, { useState, useEffect, useRef, useCallback } from "react";
import { Image, Switch, View } from "react-native";
import type { ImageStyle } from "react-native";
import { useTranslation } from "react-i18next";
import geminiService from "../services/geminiService";
import { aiErrorMessageKey } from "../services/ai/errors";
import { useIsOnline } from "../network/NetworkProvider";
import type { ScreenProps } from "../types/navigation";
import { WeightEstimate } from "../types/services";
import { QUICK_WEIGHTS, sanitizeNumericInput, validateWeightInput } from "../utils/weight";
import { confidencePercent } from "../utils/safety";
import { logger } from "../utils/logger";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import {
  AppText,
  Button,
  Card,
  Chip,
  FOOTER_SPACE,
  FooterBar,
  Input,
  LoadingState,
  Notice,
  Screen,
  SectionHeader,
  useFormatAmount,
} from "../components/ui";

const useStyles = makeStyles((t) => ({
  root: { flex: 1 },
  stack: { gap: t.spacing.lg, paddingTop: t.spacing.lg },
  photo: { width: "100%", aspectRatio: 4 / 3, backgroundColor: t.colors.surfaceAlt },
  row: { flexDirection: "row", alignItems: "center", gap: t.spacing.md },
  rowText: { flex: 1, gap: t.spacing.xxs },
  estimateRows: { gap: t.spacing.xs },
  reasoning: { marginTop: t.spacing.sm, gap: t.spacing.xxs },
  inputSection: { gap: t.spacing.md },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: t.spacing.sm },
}));

export default function WeightInputScreen({ navigation, route }: ScreenProps<"WeightInput">) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  const formatAmount = useFormatAmount();
  const { imageUri } = route.params;
  const online = useIsOnline();
  // Two separate inputs: what the AI suggested (fine-tunable) and what the user typed by hand.
  // Switching the toggle swaps between them; neither overwrites the other.
  const [autoWeight, setAutoWeight] = useState("");
  const [manualWeight, setManualWeight] = useState("");
  // Offline at mount: the estimate cannot arrive, so the screen opens in manual input.
  const [useAutoWeight, setUseAutoWeight] = useState(online);
  const [estimate, setEstimate] = useState<WeightEstimate | null>(null);
  const [isEstimating, setIsEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const [weightError, setWeightError] = useState<string | null>(null);
  // Mirrors `useAutoWeight` so an in-flight request can read the toggle at resolution time.
  const autoEnabledRef = useRef(online);
  // Monotonic id so a slower earlier response (or one from before "Try again") is dropped.
  const requestIdRef = useRef(0);
  // Offline at mount forfeits the mount request; the reconnect effect below asks instead.
  const requestedOnMountRef = useRef(!online);
  // Set while offline, consumed on the first online render: the reconnect effect fires once per outage.
  const wasOfflineRef = useRef(false);

  // Named function expression so "Try again" can re-enter without referencing the const before
  // it is declared (React Compiler `react-hooks/immutability`).
  const estimateWeight = useCallback(
    async function runEstimate(): Promise<void> {
      const requestId = ++requestIdRef.current;
      setEstimateError(null);
      setIsEstimating(true);
      try {
        const result = await geminiService.estimateWeightFromImage(imageUri);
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
        setEstimateError(t(aiErrorMessageKey(error)));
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

  // Reconnect: when the device comes back online with auto on, nothing cached and nothing in flight,
  // request once. The ref is consumed on the first online run so later state changes never re-request.
  useEffect(() => {
    if (!online) wasOfflineRef.current = true;
    const reconnected = online && wasOfflineRef.current;
    if (reconnected) wasOfflineRef.current = false;
    if (!reconnected || !useAutoWeight || estimate || isEstimating) return;
    void estimateWeight();
  }, [online, useAutoWeight, estimate, isEstimating, estimateWeight]);

  const handleToggleAuto = (checked: boolean) => {
    autoEnabledRef.current = checked;
    setUseAutoWeight(checked);
    setWeightError(null);
    setEstimateError(null);
    if (!checked) return;
    if (estimate) {
      setAutoWeight(String(estimate.weight));
      return;
    }
    // Offline: keep the toggle on (the offline notice explains) and request when the connection is back.
    if (!online) return;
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
    if (weightError) setWeightError(null);
  };

  const handleContinue = () => {
    const validation = validateWeightInput(weight);
    if (!validation.ok) {
      setWeightError(t(validation.errorKey));
      return;
    }
    // Results runs the analysis; it only needs the photo and the grams.
    navigation.navigate("Results", { source: "camera", weight: validation.grams, imageUri });
  };

  const percent = estimate ? confidencePercent(estimate.confidence) : null;
  const waitingForEstimate = useAutoWeight && isEstimating;
  // Offline with nothing cached: whichever way the toggle sits, the weight has to be typed.
  const showOfflineNotice = !online && !estimate;
  // The failure notice is for an online failure; offline is explained by the offline notice instead.
  const showEstimateError = useAutoWeight && !isEstimating && online && estimateError !== null;

  return (
    <View style={styles.root}>
      {/* The native stack header supplies the title and top inset, so no ScreenHeader / safeTop here. */}
      <Screen safeTop={false} bottomSpace={FOOTER_SPACE} contentStyle={styles.stack}>
        <Card padding="none">
          <Image
            source={{ uri: imageUri }}
            style={styles.photo as ImageStyle}
            resizeMode="cover"
            accessibilityLabel={t("weightInput.photoLabel")}
          />
        </Card>

        <Card>
          <View style={styles.row}>
            <View style={styles.rowText}>
              <AppText variant="bodyStrong">{t("weightInput.estimateWeight")}</AppText>
              <AppText variant="caption" color="inkSecondary">
                {t("weightInput.aiEstimate")}
              </AppText>
            </View>
            <Switch
              testID="auto-weight-toggle"
              value={useAutoWeight}
              onValueChange={handleToggleAuto}
              accessibilityRole="switch"
              accessibilityLabel={t("weightInput.estimateWeight")}
              trackColor={{ true: theme.colors.accent, false: theme.colors.border }}
              thumbColor={theme.colors.surface}
            />
          </View>
        </Card>

        {waitingForEstimate ? (
          <Card>
            <LoadingState inline title={t("weightInput.estimating")} testID="estimate-loading" />
          </Card>
        ) : null}

        {showEstimateError ? (
          <Notice
            tone="danger"
            title={t("weightInput.estimationFailed")}
            message={estimateError}
            testID="estimate-error"
            actions={[
              { label: t("results.tryAgain"), onPress: () => void estimateWeight() },
              { label: t("weightInput.manualInput"), onPress: () => handleToggleAuto(false) },
            ]}
          />
        ) : null}

        {useAutoWeight && estimate ? (
          <Card testID="estimate-card">
            <SectionHeader title={t("weightInput.aiSmartEstimate")} icon="sparkles-outline" />
            <View style={styles.estimateRows}>
              {estimate.detectedFood ? (
                <AppText variant="body">{`${t("weightInput.detected")}: ${estimate.detectedFood}`}</AppText>
              ) : null}
              <AppText variant="body">{`${t("weightInput.estimatedWeight")}: ${formatAmount(estimate.weight, "g")}`}</AppText>
              <AppText variant="caption" color="inkSecondary">
                {`${t("weightInput.confidence")}: ${percent === null ? t("safety.notAvailable") : t("safety.confidence", { percent })}`}
              </AppText>
              {estimate.volume != null ? (
                <AppText variant="caption" color="inkSecondary">
                  {`${t("weightInput.volume")}: ${formatAmount(estimate.volume, "cm3", 0)}`}
                </AppText>
              ) : null}
            </View>
            {estimate.reasoning ? (
              <View style={styles.reasoning}>
                <AppText variant="label" color="inkSecondary">
                  {t("weightInput.aiReasoning")}
                </AppText>
                <AppText variant="caption" color="inkSecondary">
                  {estimate.reasoning}
                </AppText>
              </View>
            ) : null}
          </Card>
        ) : null}

        {showOfflineNotice ? (
          <Notice tone="warning" message={t("weightInput.offlineEstimate")} testID="estimate-offline" />
        ) : null}

        <View style={styles.inputSection}>
          <View>
            <AppText variant="subheading">
              {useAutoWeight ? t("weightInput.adjustWeight") : t("weightInput.enterWeightManually")}
            </AppText>
            <AppText variant="caption" color="inkSecondary">
              {useAutoWeight ? t("weightInput.aiEstimateHelp") : t("weightInput.helpText")}
            </AppText>
          </View>

          <Input
            testID="weight-input"
            size="lg"
            value={weight}
            onChangeText={handleWeightChange}
            placeholder={t("weightInput.enterWeight")}
            keyboardType="numeric"
            maxLength={6}
            editable={!waitingForEstimate}
            error={weightError}
            right={
              <AppText variant="bodyStrong" color="inkSecondary">
                {t("common.units.g")}
              </AppText>
            }
          />

          {!useAutoWeight ? (
            <>
              <AppText variant="label" color="inkSecondary">
                {t("weightInput.quickSelect")}
              </AppText>
              <View style={styles.chipWrap}>
                {QUICK_WEIGHTS.map((option) => (
                  <Chip
                    key={option.grams}
                    label={t(option.labelKey)}
                    selected={manualWeight === String(option.grams)}
                    onPress={() => handleWeightChange(String(option.grams))}
                  />
                ))}
              </View>
            </>
          ) : null}

          <AppText variant="caption" color="inkMuted">
            {t("weightInput.helpTip")}
          </AppText>
        </View>
      </Screen>

      <FooterBar>
        <Button
          size="lg"
          label={t("weightInput.continue")}
          onPress={handleContinue}
          disabled={!weight || waitingForEstimate}
          testID="continue-button"
        />
      </FooterBar>
    </View>
  );
}
