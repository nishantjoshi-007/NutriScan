import React, { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { ScreenProps, PortionParams } from "../types/navigation";
import type { DishCandidate } from "../types/analysis";
import recognitionService, { type Recognition } from "../services/recognitionService";
import { aiErrorMessageKey, isAiError } from "../services/ai/errors";
import { useIsOnline } from "../network/NetworkProvider";
import { useActivePerson } from "../hooks/useActivePerson";
import { appLanguage } from "../utils/dishAnalysis";
import { logger } from "../utils/logger";
import { makeStyles } from "../theme/ThemeProvider";
import {
  AppText,
  Button,
  ErrorState,
  EmptyState,
  FOOTER_SPACE,
  FooterBar,
  Notice,
  PersonChip,
  Screen,
  ScreenHeader,
  Skeleton,
  SourceLine,
} from "../components/ui";
import { ListCard, ListRow, SourceTag, Thumb } from "../components/CheckRows";

type Phase = { kind: "pending" } | { kind: "done"; recognition: Recognition } | { kind: "error"; error: unknown };

const useStyles = makeStyles((t) => ({
  ask: { flexDirection: "row", alignItems: "center", gap: t.spacing.md, marginTop: 6, marginBottom: t.spacing.lg },
  askText: { flex: 1, gap: 4 },
  label: { marginTop: t.spacing.xl, marginBottom: t.spacing.sm, marginHorizontal: 2 },
  none: { marginTop: t.spacing.lg },
  quiet: { marginTop: t.spacing.lg, marginHorizontal: 2 },
  notice: { marginBottom: t.spacing.lg },
  sk: { gap: t.spacing.md },
}));

/** "Verified table" / "Household recipe" / "Estimate · INDB" / "AI reading, unverified" for one candidate. */
function candidateSource(c: DishCandidate): { kind: "verified" | "estimate"; key: string } {
  switch (c.quality) {
    case "reference":
      return { kind: "verified", key: "confirm.tagTable" };
    case "household":
      return { kind: "verified", key: "confirm.tagHouse" };
    case "uncurated":
      return { kind: "estimate", key: "confirm.tagUncurated" };
    default:
      return { kind: "estimate", key: "confirm.tagAi" };
  }
}

/**
 * Dish confirmation (confirm.html): the model names the dish, the food table offers candidates, the
 * user picks one. "None of these" takes the model's own reading, which stays flagged as an unverified
 * estimate on every screen after this one. Needs a connection; offline it waits and retries by itself
 * when the connection returns (D-036).
 */
export default function ConfirmScreen({ navigation, route }: ScreenProps<"Confirm">) {
  const { t, i18n } = useTranslation();
  const styles = useStyles();
  const online = useIsOnline();
  const { state: personState } = useActivePerson();
  const { photoUri, barcode } = route.params ?? {};
  const query = route.params?.query?.trim() ?? "";
  const language = appLanguage(i18n.resolvedLanguage ?? i18n.language);
  // Nothing to recognise: a barcode belongs to the scanner, an empty query to "Type a dish".
  const redirect = !photoUri && !query ? (barcode ? "Barcode" : "TextSearch") : null;

  const [phase, setPhase] = useState<Phase>({ kind: "pending" });
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(0);

  // Read only inside the async recognition callback, to tell a dropped connection from a failed call.
  const onlineRef = useRef(online);
  useEffect(() => {
    onlineRef.current = online;
  }, [online]);

  useEffect(() => {
    if (redirect) navigation.replace(redirect);
  }, [redirect, navigation]);

  // Runs while pending and online; offline it waits (the effect re-runs when `online` flips back).
  useEffect(() => {
    if (redirect || phase.kind !== "pending" || !online) return;
    let cancelled = false;
    const run = async () => {
      try {
        const recognition = await recognitionService.recognizeDish({
          photoUri: photoUri || undefined,
          text: query || undefined,
          language,
        });
        if (!cancelled) setPhase({ kind: "done", recognition });
      } catch (error) {
        logger.warn("Recognition failed", isAiError(error) ? error.kind : "unexpected");
        if (cancelled) return;
        // Offline by now: back to waiting, so the reconnect retries once by itself. Online: a real failure.
        const dropped = isAiError(error) && error.kind === "network" && !onlineRef.current;
        setPhase(dropped ? { kind: "pending" } : { kind: "error", error });
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
    // `attempt` re-runs after Try again.
  }, [redirect, phase.kind, online, attempt, photoUri, query, language]);

  const goBack = () => navigation.goBack();
  const retry = () => {
    setPhase({ kind: "pending" });
    setAttempt((n) => n + 1);
  };
  const typeInstead = () => navigation.navigate("TextSearch");
  const source = photoUri ? "camera" : "text";

  const person = personState.status === "ready" ? personState.person : null;
  const header = (
    <ScreenHeader
      onBack={goBack}
      action={
        person ? (
          <PersonChip name={person.name} onPress={() => navigation.navigate("PersonSwitcher")} testID="person-chip" />
        ) : undefined
      }
    />
  );

  const ask = (sub?: React.ReactNode) => (
    <View style={styles.ask}>
      {photoUri ? <Thumb uri={photoUri} /> : null}
      <View style={styles.askText}>
        <AppText variant="screenTitle" accessibilityRole="header">
          {t("confirm.ask")}
        </AppText>
        {sub}
      </View>
    </View>
  );
  const typedLine = query ? (
    <AppText variant="bodySmall" color="inkMuted">
      {t("confirm.youTyped", { query })}
    </AppText>
  ) : null;

  if (redirect) return <Screen header={header}>{null}</Screen>;

  // ---- Waiting: offline, or recognising ----
  if (phase.kind === "pending") {
    if (!online) {
      return (
        <View style={{ flex: 1 }}>
          <Screen header={header} bottomSpace={FOOTER_SPACE} testID="confirm-offline">
            {ask(typedLine)}
            <Notice
              tone="warning"
              message={t(photoUri ? "confirm.offlinePhoto" : "confirm.offlineText")}
              style={styles.notice}
              testID="confirm-offline-notice"
            />
          </Screen>
          <FooterBar variant="attached">
            <Button label={t(photoUri ? "confirm.checkPhoto" : "confirm.checkText")} disabled fullWidth />
          </FooterBar>
        </View>
      );
    }
    return (
      <View style={{ flex: 1 }}>
        <Screen header={header} bottomSpace={FOOTER_SPACE} testID="confirm-loading">
          {ask(
            <AppText
              variant="bodySmall"
              color="inkMuted"
              accessibilityRole="progressbar"
              accessibilityLiveRegion="polite"
            >
              {t(photoUri ? "confirm.lookingPhoto" : "confirm.lookingText")}
            </AppText>
          )}
          <View style={styles.sk} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Skeleton height={96} radius={22} />
            <Skeleton width="46%" height={16} />
            <Skeleton height={72} radius={22} />
            <Skeleton height={72} radius={22} />
          </View>
        </Screen>
        <FooterBar variant="attached">
          <Button label={t("confirm.yes")} disabled fullWidth />
        </FooterBar>
      </View>
    );
  }

  // ---- Failed ----
  if (phase.kind === "error") {
    return (
      <Screen header={header} scroll={false} testID="confirm-error">
        <ErrorState
          message={t(photoUri ? "confirm.errorPhoto" : "confirm.errorText")}
          title={t(aiErrorMessageKey(phase.error))}
          onRetry={retry}
          onBack={goBack}
        />
      </Screen>
    );
  }

  // ---- Candidates ----
  const { recognition } = phase;
  const tableCandidates = recognition.candidates.filter((c) => c.foodId !== null);
  const modelCandidate = recognition.candidates.find((c) => c.foodId === null) ?? null;
  const estimate = recognition.modelEstimate;
  const suggestedGrams = recognition.portionGrams ?? estimate?.portionGrams ?? undefined;

  // Only the model's reading, with numbers: it becomes the one candidate, flagged as an estimate.
  const aiOnly = tableCandidates.length === 0;
  const choices: DishCandidate[] = aiOnly ? (modelCandidate && estimate ? [modelCandidate] : []) : tableCandidates;

  if (choices.length === 0) {
    return (
      <Screen header={header} scroll={false} testID="confirm-empty">
        <EmptyState
          symbol="bowl"
          title={t(photoUri ? "confirm.emptyPhoto" : "confirm.emptyText")}
          action={{ label: t("confirm.typeInstead"), onPress: typeInstead }}
          secondaryAction={{ label: t("common.back"), onPress: goBack }}
        />
      </Screen>
    );
  }

  const nameOf = (c: DishCandidate) => (language === "gu" && c.nameGu ? c.nameGu : c.nameEn);
  const otherNameOf = (c: DishCandidate) => (language === "gu" ? (c.nameGu ? c.nameEn : null) : c.nameGu);
  const current = choices[Math.min(selected, choices.length - 1)];

  const portionFor = (c: DishCandidate): PortionParams =>
    c.foodId === null
      ? {
          foodId: null,
          dishName: estimate?.dishName ?? c.nameEn,
          photoUri,
          suggestedGrams,
          modelEstimate: estimate ?? undefined,
          source,
        }
      : { foodId: c.foodId, dishName: c.nameEn, photoUri, suggestedGrams, source };

  const proceed = () => navigation.navigate("Portion", portionFor(current));
  // "None of these": the model's own reading when it gave numbers, else type the name.
  const noneOfThese = () => {
    if (modelCandidate && estimate) navigation.navigate("Portion", portionFor(modelCandidate));
    else typeInstead();
  };

  const [main, ...alternatives] = choices;
  const mainSource = candidateSource(main);
  const mainChecked = current === main;

  return (
    <View style={{ flex: 1 }}>
      <Screen header={header} bottomSpace={FOOTER_SPACE + 16} testID="confirm-candidates">
        {ask(typedLine)}
        {aiOnly ? (
          <SourceLine
            kind="estimate"
            text={t("confirm.estWill")}
            note={t(photoUri ? "confirm.estWillNotePhoto" : "confirm.estWillNoteText")}
            style={styles.notice}
            testID="confirm-ai-only"
          />
        ) : null}
        <View accessibilityRole="radiogroup" accessibilityLabel={t("confirm.dish")}>
          <ListCard>
            <ListRow
              first
              title={nameOf(main)}
              subtitle={otherNameOf(main)}
              radio={{ checked: mainChecked }}
              onPress={() => setSelected(0)}
              side={<SourceTag kind={mainSource.kind} label={t(mainSource.key)} />}
              accessibilityLabel={[nameOf(main), otherNameOf(main), t(mainSource.key)].filter(Boolean).join(", ")}
              testID="candidate-0"
            />
          </ListCard>
          {alternatives.length > 0 ? (
            <>
              <AppText variant="label" color="inkSecondary" style={styles.label}>
                {t("confirm.orOne")}
              </AppText>
              <ListCard>
                {alternatives.map((c, i) => {
                  const src = candidateSource(c);
                  return (
                    <ListRow
                      key={`${c.foodId}-${i}`}
                      first={i === 0}
                      title={nameOf(c)}
                      subtitle={otherNameOf(c)}
                      radio={{ checked: current === c }}
                      onPress={() => setSelected(i + 1)}
                      side={<SourceTag kind={src.kind} label={t(src.key)} />}
                      accessibilityLabel={[nameOf(c), otherNameOf(c), t(src.key)].filter(Boolean).join(", ")}
                      testID={`candidate-${i + 1}`}
                    />
                  );
                })}
              </ListCard>
            </>
          ) : null}
        </View>
        {!aiOnly ? (
          <Button
            label={t("confirm.none")}
            variant="secondary"
            onPress={noneOfThese}
            style={styles.none}
            testID="confirm-none"
          />
        ) : (
          <Button label={t("confirm.typeInstead")} variant="secondary" onPress={typeInstead} style={styles.none} />
        )}
        <AppText variant="caption" color="inkMuted" style={styles.quiet}>
          {t(aiOnly ? "confirm.quietAi" : photoUri ? "confirm.quietPhoto" : "confirm.quietTyped")}
        </AppText>
      </Screen>
      <FooterBar variant="attached">
        <Button
          label={current === main ? t("confirm.yes") : t("confirm.continueWith", { dish: nameOf(current) })}
          onPress={proceed}
          fullWidth
          testID="confirm-continue"
        />
      </FooterBar>
    </View>
  );
}
