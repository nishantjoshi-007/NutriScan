import React, { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import type { ScreenProps, PortionParams } from "../types/navigation";
import type { DishCandidate } from "../types/analysis";
import recognitionService from "../services/recognitionService";
import nutritionLookupService from "../services/nutritionLookupService";
import { aiErrorMessageKey, isAiError } from "../services/ai/errors";
import { useIsOnline } from "../network/NetworkProvider";
import { localNames, sourceTagOf } from "../utils/dishAnalysis";
import { logger } from "../utils/logger";
import { makeStyles } from "../theme/ThemeProvider";
import {
  AppText,
  Button,
  Card,
  ErrorState,
  EmptyState,
  FOOTER_SPACE,
  FooterBar,
  ListRow,
  Notice,
  Screen,
  ScreenHeader,
  Skeleton,
  SourceLine,
  SourceTag,
  Thumb,
  useAppLanguage,
} from "../components/ui";

type Phase<T> = { kind: "pending" } | { kind: "done"; value: T } | { kind: "error"; error: unknown };
type Navigation = ScreenProps<"Confirm">["navigation"];

const useStyles = makeStyles((t) => ({
  ask: { flexDirection: "row", alignItems: "center", gap: t.spacing.md, marginTop: 6, marginBottom: t.spacing.lg },
  askText: { flex: 1, gap: 4 },
  label: { marginTop: t.spacing.xl, marginBottom: t.spacing.sm, marginHorizontal: 2 },
  none: { marginTop: t.spacing.lg },
  quiet: { marginTop: t.spacing.lg, marginHorizontal: 2 },
  notice: { marginBottom: t.spacing.lg },
  sk: { gap: t.spacing.md },
}));

/**
 * One AI call that needs a connection (D-036): it starts while pending and online; offline it waits
 * and starts by itself when the connection returns. A call in flight is left to finish when the
 * connection flickers: its answer is used, and it is not started a second time (a web lookup is
 * billed per search). `key` lists what `call` reads (compared by value); `failure` is logged with the
 * error kind.
 */
function useAiCall<T>(call: () => Promise<T>, key: string, failure: string) {
  const online = useIsOnline();
  const [phase, setPhase] = useState<Phase<T>>({ kind: "pending" });

  // The latest props, read only inside the effect below and its callbacks.
  const latest = useRef({ call, failure, online });
  useEffect(() => {
    latest.current = { call, failure, online };
  });
  // The `key` of the run in flight, or null. Its answer counts only while it is still the one.
  const running = useRef<string | null>(null);
  useEffect(
    () => () => {
      running.current = null;
    },
    []
  );

  useEffect(() => {
    if (phase.kind !== "pending" || !online) return;
    if (running.current === key) return;
    running.current = key;
    // True for the run still in flight, which is over either way; false for one that was replaced.
    const settle = () => {
      if (running.current !== key) return false;
      running.current = null;
      return true;
    };
    latest.current.call().then(
      (value) => {
        if (settle()) setPhase({ kind: "done", value });
      },
      (error: unknown) => {
        logger.warn(latest.current.failure, isAiError(error) ? error.kind : "unexpected");
        if (!settle()) return;
        // The connection dropped under the call: stay pending, and the reconnect starts it again.
        const dropped = isAiError(error) && error.kind === "network" && !latest.current.online;
        if (!dropped) setPhase({ kind: "error", error });
      }
    );
  }, [phase.kind, online, key]);

  const retry = () => setPhase({ kind: "pending" });
  return { phase, online, retry };
}

/** The screen's heading: the photo (when there is one), the title and a line under it. */
function Heading({ title, photoUri, children }: { title: string; photoUri?: string; children?: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.ask}>
      {photoUri ? <Thumb uri={photoUri} testID="photo-thumb" /> : null}
      <View style={styles.askText}>
        <AppText variant="screenTitle" accessibilityRole="header">
          {title}
        </AppText>
        {children}
      </View>
    </View>
  );
}

/** The line under the heading while the call runs, announced as progress. */
function Progress({ text }: { text: string }) {
  return (
    <AppText variant="bodySmall" color="inkMuted" accessibilityRole="progressbar" accessibilityLiveRegion="polite">
      {text}
    </AppText>
  );
}

/** Offline: the input stays, a notice says why nothing happens yet, the action is disabled (D-036). */
function OfflineWait(props: { onBack: () => void; heading: React.ReactNode; message: string; action: string }) {
  const styles = useStyles();
  return (
    <View style={{ flex: 1 }}>
      <Screen header={<ScreenHeader onBack={props.onBack} />} bottomSpace={FOOTER_SPACE} testID="confirm-offline">
        {props.heading}
        <Notice tone="warning" message={props.message} style={styles.notice} testID="confirm-offline-notice" />
      </Screen>
      <FooterBar variant="attached">
        <Button label={props.action} disabled fullWidth />
      </FooterBar>
    </View>
  );
}

/** The call failed: what happened, Try again and Back (D-038). */
function Failed(props: { onBack: () => void; onRetry: () => void; title: string; error: unknown }) {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader onBack={props.onBack} />} scroll={false} testID="confirm-error">
      <ErrorState
        title={props.title}
        message={t(aiErrorMessageKey(props.error))}
        onRetry={props.onRetry}
        onBack={props.onBack}
      />
    </Screen>
  );
}

/** Nothing to go on with: one sentence, a way to type the name (`typeLabel`) and Back. */
function NothingFound(props: { onBack: () => void; onType: () => void; title: string; typeLabel: string }) {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader onBack={props.onBack} />} scroll={false} testID="confirm-empty">
      <EmptyState
        symbol="bowl"
        title={props.title}
        action={{ label: props.typeLabel, onPress: props.onType }}
        secondaryAction={{ label: t("common.back"), onPress: props.onBack }}
      />
    </Screen>
  );
}

/**
 * The step after a photo or after "Ask AI" on typed text. Both need a connection; offline they wait
 * and retry by themselves when the connection returns (D-036).
 * - A photo (`photoUri`): dish confirmation (confirm.html), see `PhotoConfirm`.
 * - Typed text (`query`): an online lookup that goes straight on to "How much?", see `TypedLookup`.
 */
export default function ConfirmScreen({ navigation, route }: ScreenProps<"Confirm">) {
  const { photoUri, barcode } = route.params ?? {};
  const query = route.params?.query?.trim() ?? "";
  // Nothing to work on: a barcode belongs to the scanner, an empty query to "Type a dish".
  const redirect = !photoUri && !query ? (barcode ? "Barcode" : "TextSearch") : null;

  useEffect(() => {
    if (redirect) navigation.replace(redirect);
  }, [redirect, navigation]);

  if (redirect) return <Screen header={<ScreenHeader onBack={() => navigation.goBack()} />}>{null}</Screen>;
  return photoUri ? (
    <PhotoConfirm navigation={navigation} photoUri={photoUri} />
  ) : (
    <TypedLookup navigation={navigation} query={query} />
  );
}

/**
 * Typed "Ask AI" (D-061): the user searched the food table, found nothing and asked the AI, so no
 * table rows are offered again. The lookup runs online and its answer replaces this screen with
 * "How much?" (Back from there returns to typing). The user chooses nothing here: this is a lookup in
 * progress, a failure with Try again, or "nothing found".
 */
function TypedLookup({ navigation, query }: { navigation: Navigation; query: string }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const language = useAppLanguage();
  const { phase, online, retry } = useAiCall(
    () => nutritionLookupService.lookupNutrition({ text: query, language }),
    `${language}|${query}`,
    "Nutrition lookup failed"
  );
  const lookup = phase.kind === "done" ? phase.value : null;

  useEffect(() => {
    if (!lookup || lookup.estimates.length === 0) return;
    navigation.replace("Portion", {
      foodId: null,
      dishName: lookup.dishNameEn,
      source: "text",
      aiLookup: { ...lookup, query },
    });
  }, [lookup, navigation, query]);

  const goBack = () => navigation.goBack();

  if (phase.kind === "error") {
    return <Failed onBack={goBack} onRetry={retry} title={t("confirm.errorText")} error={phase.error} />;
  }
  if (lookup && lookup.estimates.length === 0) {
    return (
      <NothingFound
        onBack={goBack}
        onType={() => navigation.popTo("TextSearch")}
        title={t("confirm.emptyText", { query })}
        typeLabel={t("confirm.changeText")}
      />
    );
  }
  if (phase.kind === "pending" && !online) {
    return (
      <OfflineWait
        onBack={goBack}
        heading={
          <Heading title={t("confirm.askingAi")}>
            <AppText variant="bodySmall" color="inkMuted">
              {t("confirm.youTyped", { query })}
            </AppText>
          </Heading>
        }
        message={t("confirm.offlineText")}
        action={t("confirm.checkText")}
      />
    );
  }
  // Looking up, or the answer is in and "How much?" is about to take this screen's place.
  return (
    <Screen header={<ScreenHeader onBack={goBack} />} testID="confirm-loading">
      <Heading title={t("confirm.askingAi")}>
        <Progress text={t("confirm.searchingWeb", { query })} />
      </Heading>
      <View style={styles.sk} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Skeleton width="46%" height={16} />
        <Skeleton height={96} radius={22} />
      </View>
    </Screen>
  );
}

/**
 * Dish confirmation for a photo (confirm.html): the model names the dish, the food table offers
 * candidates, the user picks one. "None of these, use AI estimate" takes the model's own reading,
 * which stays flagged as an unverified estimate on every screen after this one.
 */
function PhotoConfirm({ navigation, photoUri }: { navigation: Navigation; photoUri: string }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const language = useAppLanguage();
  const { phase, online, retry } = useAiCall(
    () => recognitionService.recognizeDish({ photoUri, language }),
    `${language}|${photoUri}`,
    "Recognition failed"
  );
  const [selected, setSelected] = useState(0);

  const goBack = () => navigation.goBack();
  const typeInstead = () => navigation.navigate("TextSearch");
  const header = <ScreenHeader onBack={goBack} />;
  const ask = (sub?: React.ReactNode) => (
    <Heading title={t("confirm.ask")} photoUri={photoUri}>
      {sub}
    </Heading>
  );

  // ---- Waiting: offline, or recognising ----
  if (phase.kind === "pending") {
    if (!online) {
      return (
        <OfflineWait
          onBack={goBack}
          heading={ask()}
          message={t("confirm.offlinePhoto")}
          action={t("confirm.checkPhoto")}
        />
      );
    }
    return (
      <View style={{ flex: 1 }}>
        <Screen header={header} bottomSpace={FOOTER_SPACE} testID="confirm-loading">
          {ask(<Progress text={t("confirm.lookingPhoto")} />)}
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
    return <Failed onBack={goBack} onRetry={retry} title={t("confirm.errorPhoto")} error={phase.error} />;
  }

  // ---- Candidates ----
  const recognition = phase.value;
  const tableCandidates = recognition.candidates.filter((c) => c.foodId !== null);
  const modelCandidate = recognition.candidates.find((c) => c.foodId === null) ?? null;
  const estimate = recognition.modelEstimate;
  const suggestedGrams = recognition.portionGrams ?? estimate?.portionGrams ?? undefined;

  // Only the model's reading, with numbers: it becomes the one candidate, flagged as an estimate.
  const aiOnly = tableCandidates.length === 0;
  const choices: DishCandidate[] = aiOnly ? (modelCandidate && estimate ? [modelCandidate] : []) : tableCandidates;

  if (choices.length === 0) {
    return (
      <NothingFound
        onBack={goBack}
        onType={typeInstead}
        title={t("confirm.emptyPhoto")}
        typeLabel={t("confirm.typeInstead")}
      />
    );
  }

  const nameOf = (c: DishCandidate) => localNames(c, language).name;
  const otherNameOf = (c: DishCandidate) => localNames(c, language).other;
  const current = choices[Math.min(selected, choices.length - 1)];

  const portionFor = (c: DishCandidate): PortionParams =>
    c.foodId === null
      ? {
          foodId: null,
          dishName: estimate?.dishName ?? c.nameEn,
          photoUri,
          suggestedGrams,
          modelEstimate: estimate ?? undefined,
          source: "camera",
        }
      : { foodId: c.foodId, dishName: c.nameEn, photoUri, suggestedGrams, source: "camera" };

  const proceed = () => navigation.navigate("Portion", portionFor(current));
  // "None of these": the model's own reading when it gave numbers (the button says so), else type the name.
  const aiCandidate = modelCandidate && estimate ? modelCandidate : null;
  const noneOfThese = () => {
    if (aiCandidate) navigation.navigate("Portion", portionFor(aiCandidate));
    else typeInstead();
  };

  const [main, ...alternatives] = choices;
  const mainSource = sourceTagOf(main.quality);
  const mainChecked = current === main;

  return (
    <View style={{ flex: 1 }}>
      <Screen header={header} bottomSpace={FOOTER_SPACE + 16} testID="confirm-candidates">
        {ask()}
        {aiOnly ? (
          <SourceLine
            kind="estimate"
            text={t("confirm.estWill")}
            note={t("confirm.estWillNotePhoto")}
            style={styles.notice}
            testID="confirm-ai-only"
          />
        ) : null}
        <View accessibilityRole="radiogroup" accessibilityLabel={t("confirm.dish")}>
          <Card padding="none">
            <ListRow
              title={nameOf(main)}
              subtitle={otherNameOf(main)}
              radio={{ checked: mainChecked }}
              onPress={() => setSelected(0)}
              side={<SourceTag kind={mainSource.kind} label={t(mainSource.key)} />}
              accessibilityLabel={[nameOf(main), otherNameOf(main), t(mainSource.key)].filter(Boolean).join(", ")}
              testID="candidate-0"
            />
          </Card>
          {alternatives.length > 0 ? (
            <>
              <AppText variant="label" color="inkSecondary" style={styles.label}>
                {t("confirm.orOne")}
              </AppText>
              <Card padding="none">
                {alternatives.map((c, i) => {
                  const src = sourceTagOf(c.quality);
                  return (
                    <ListRow
                      key={`${c.foodId}-${i}`}
                      divided={i > 0}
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
              </Card>
            </>
          ) : null}
        </View>
        {!aiOnly ? (
          <Button
            label={t(aiCandidate ? "confirm.noneUseAi" : "confirm.none")}
            variant="secondary"
            onPress={noneOfThese}
            style={styles.none}
            testID="confirm-none"
          />
        ) : (
          <Button label={t("confirm.typeInstead")} variant="secondary" onPress={typeInstead} style={styles.none} />
        )}
        <AppText variant="caption" color="inkMuted" style={styles.quiet}>
          {t(aiOnly ? "confirm.quietAi" : "confirm.quietPhoto")}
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
