import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles, useAppTheme } from "../theme/ThemeProvider";
import { AppText, Icon, formatNumber, type IconName } from "./ui";
import { daysAgo, type CheckSource, type WeekBucket } from "../utils/checkHistory";

const SOURCE_SYMBOL: Readonly<Record<CheckSource, IconName>> = {
  photo: "camera",
  typed: "type",
  barcode: "barcode",
  recipe: "bowl",
};

const useStyles = makeStyles((t) => ({
  meta: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 6, rowGap: 2, marginTop: 3 },
}));

/** Words for a check's source and grams, for spoken labels. */
export function useCheckMetaWords(): (source: CheckSource | null, grams: number | null) => string[] {
  const { t } = useTranslation();
  return (source, grams) =>
    [
      source ? t(`history.source.${source}`) : null,
      grams !== null ? `${formatNumber(grams)} ${t("common.units.g")}` : null,
    ].filter((w): w is string => !!w);
}

/** The muted line under a history row (`.h-meta`): source icon and word, then grams. Null when both are unknown. */
export function CheckMeta({ source, grams }: { source: CheckSource | null; grams: number | null }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const styles = useStyles();
  if (!source && grams === null) return null;
  return (
    <View style={styles.meta} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {source ? (
        <>
          <Icon name={SOURCE_SYMBOL[source]} size={18} strokeWidth={1.9} color={theme.colors.inkMuted} />
          <AppText variant="bodySmall" color="inkMuted">
            {t(`history.source.${source}`)}
          </AppText>
        </>
      ) : null}
      {source && grams !== null ? (
        <AppText variant="bodySmall" color="inkMuted">
          ·
        </AppText>
      ) : null}
      {grams !== null ? (
        <AppText variant="bodySmall" color="inkMuted">
          {`${formatNumber(grams)} ${t("common.units.g")}`}
        </AppText>
      ) : null}
    </View>
  );
}

export interface HistoryDates {
  /** "Tue 13 Oct" (year added when it is not this year). */
  dayShort: (timestamp: number) => string;
  /** "Today" / "Yesterday" / "Tue 6 Oct". */
  when: (timestamp: number) => string;
  /** The same in running text: "today" / "yesterday" / "Tue 6 Oct". */
  whenLower: (timestamp: number) => string;
  /** Sticky day heading: ["Today", "· Tue 13 Oct"] or ["Sunday", "11 Oct"]. */
  dayHeading: (timestamp: number) => [string, string];
  /** "This week", "Last week", or the month ("September", "December 2025"). */
  bucketLabel: (bucket: WeekBucket) => string;
}

/** Date words for the History screen, in the app language, relative to `now` (the read time). */
export function useHistoryDates(now: Date): HistoryDates {
  const { t } = useTranslation();
  const list = (key: string) => t(key, { returnObjects: true }) as unknown as string[];
  const weekdays = list("history.weekdays");
  const weekdaysShort = list("history.weekdaysShort");
  const months = list("history.months");
  const monthsShort = list("history.monthsShort");
  const thisYear = now.getFullYear();

  const dayMonth = (d: Date) =>
    `${d.getDate()} ${monthsShort[d.getMonth()]}${d.getFullYear() !== thisYear ? ` ${d.getFullYear()}` : ""}`;
  const dayShort = (ts: number) => {
    const d = new Date(ts);
    return `${weekdaysShort[d.getDay()]} ${dayMonth(d)}`;
  };
  const relative = (ts: number, lower: boolean) => {
    const ago = daysAgo(ts, now);
    if (ago === 0) return t(lower ? "history.todayLower" : "history.today");
    if (ago === 1) return t(lower ? "history.yesterdayLower" : "history.yesterday");
    return dayShort(ts);
  };
  return {
    dayShort,
    when: (ts) => relative(ts, false),
    whenLower: (ts) => relative(ts, true),
    dayHeading: (ts) => {
      const ago = daysAgo(ts, now);
      if (ago === 0) return [t("history.today"), `· ${dayShort(ts)}`];
      if (ago === 1) return [t("history.yesterday"), `· ${dayShort(ts)}`];
      const d = new Date(ts);
      return [weekdays[d.getDay()], dayMonth(d)];
    },
    bucketLabel: (bucket) => {
      if (bucket.kind === "thisWeek") return t("history.thisWeek");
      if (bucket.kind === "lastWeek") return t("history.lastWeek");
      return `${months[bucket.month]}${bucket.year !== thisYear ? ` ${bucket.year}` : ""}`;
    },
  };
}
