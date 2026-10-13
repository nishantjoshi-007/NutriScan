import React from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ScreenProps } from "../types/navigation";
import searchHistoryService from "../services/searchHistoryService";
import { useLoad } from "../hooks/useLoad";
import { useActivePerson } from "../hooks/useActivePerson";
import { bandOfStored } from "../utils/dishAnalysis";
import { checkGrams, checkNames, checkSource, time24 } from "../utils/checkHistory";
import { makeStyles } from "../theme/ThemeProvider";
import { CheckMeta, useCheckMetaWords, useHistoryDates } from "../components/HistoryParts";
import {
  AppText,
  BandTag,
  Button,
  Card,
  ErrorState,
  ListRow,
  LoadingState,
  Notice,
  useIsGujarati,
} from "../components/ui";

const useStyles = makeStyles((t) => ({
  // A form sheet sized to its content: no flex: 1 anywhere (src/navigation/sheets.ts, Android notes).
  sheet: { paddingTop: t.spacing.lg, paddingHorizontal: t.spacing.lg, backgroundColor: t.colors.canvas },
  title: { marginTop: 6, marginBottom: t.spacing.md, marginHorizontal: 2 },
  text: { marginTop: 14, marginHorizontal: 2 },
  actions: { flexDirection: "row", gap: 10, marginTop: 18 },
  action: { flex: 1, paddingHorizontal: t.spacing.md },
}));

/**
 * Confirm sheet for removing one check (history-b.html "Removing a check"): the item, one sentence,
 * Keep / Remove. It removes nothing itself: Remove returns `removeId` to History, which removes the
 * item and offers Undo where the user is looking.
 */
export default function HistoryRemoveScreen({ navigation, route }: ScreenProps<"HistoryRemove">) {
  const { t } = useTranslation();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const gu = useIsGujarati();
  const metaWords = useCheckMetaWords();
  const { id } = route.params;
  const { person } = useActivePerson();
  const { state, reload } = useLoad(
    async () => ({
      item: (await searchHistoryService.getSearchHistory()).find((i) => i.id === id) ?? null,
      now: new Date(),
    }),
    [id],
    { failure: "Could not read the check to remove" }
  );
  const dates = useHistoryDates(state.status === "ready" ? state.data.now : new Date(0));

  const keep = () => navigation.goBack();
  const remove = () => navigation.popTo("History", { removeId: id }, { merge: true });

  let body: React.ReactNode;
  let canRemove = false;
  if (state.status === "loading") {
    body = <LoadingState skeleton="rows" rows={1} title={t("common.loading")} />;
  } else if (state.status === "error") {
    body = <ErrorState inline message={t("history.remove.loadFailed")} onRetry={reload} />;
  } else if (!state.data.item) {
    body = <Notice tone="neutral" message={t("history.remove.missing")} testID="history-remove-missing" />;
  } else {
    const item = state.data.item;
    const names = checkNames(item, gu);
    const when = `${dates.when(item.timestamp)} ${time24(item.timestamp)}`;
    canRemove = true;
    body = (
      <Card variant="flat" padding="none" testID="history-remove-item">
        <ListRow
          title={names.primary}
          titleAlt={names.secondary}
          subtitle={<CheckMeta source={checkSource(item)} grams={checkGrams(item)} />}
          side={
            <>
              <BandTag band={bandOfStored(item)} />
              <AppText variant="caption" color="inkMuted">
                {when}
              </AppText>
            </>
          }
          accessibilityLabel={[
            names.primary,
            names.secondary,
            ...metaWords(checkSource(item), checkGrams(item)),
            t(`kit.verdict.word.${bandOfStored(item)}`),
            when,
          ]
            .filter(Boolean)
            .join(", ")}
        />
      </Card>
    );
  }

  return (
    <View style={[styles.sheet, { paddingBottom: insets.bottom + 28 }]} testID="history-remove">
      <AppText variant="section" accessibilityRole="header" style={styles.title}>
        {t("history.remove.title")}
      </AppText>
      {body}
      {canRemove ? (
        <AppText variant="bodyLarge" style={styles.text}>
          {person ? t("history.remove.body", { person: person.name }) : t("history.remove.bodyNoPerson")}
        </AppText>
      ) : null}
      <View style={styles.actions}>
        <Button
          label={t("history.remove.keep")}
          variant="secondary"
          onPress={keep}
          style={styles.action}
          testID="history-remove-keep"
        />
        {canRemove ? (
          <Button
            label={t("history.remove.confirm")}
            variant="danger"
            symbol="trash"
            onPress={remove}
            style={styles.action}
            testID="history-remove-confirm"
          />
        ) : null}
      </View>
    </View>
  );
}
