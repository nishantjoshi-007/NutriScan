import { StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import type { WebSource } from "../types/analysis";
import { makeStyles } from "../theme/ThemeProvider";
import { AppText, SearchSuggestion } from "./ui";

export interface WebSourcesProps {
  /** Pages the web lookup drew on. Named by title, as text: they are not links. */
  sources?: readonly WebSource[];
  /** Google's Search Suggestions chip for the same answer. */
  searchSuggestionHtml?: string | null;
  /** Prefix for `<prefix>-web-sources` and `<prefix>-search-suggestion`. */
  testIDPrefix: string;
  style?: StyleProp<ViewStyle>;
}

const useStyles = makeStyles((t) => ({
  box: { gap: t.spacing.sm },
  sources: { marginHorizontal: 2 },
}));

/**
 * What a fresh typed "Ask AI" answer came from (Portion and Results, D-061): the "Sources: a, b, c"
 * line and Google's search chip. Both live in navigation params only and are never stored, so a saved
 * check opened later shows neither. Nothing when there is neither.
 */
export default function WebSources({ sources, searchSuggestionHtml, testIDPrefix, style }: WebSourcesProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const titles = (sources ?? []).map((source) => source.title.trim()).filter(Boolean);
  if (titles.length === 0 && !searchSuggestionHtml) return null;
  return (
    <View style={[styles.box, style]}>
      {titles.length > 0 ? (
        <AppText variant="bodySmall" color="inkMuted" style={styles.sources} testID={`${testIDPrefix}-web-sources`}>
          {t("results.sources", { list: titles.join(", ") })}
        </AppText>
      ) : null}
      {searchSuggestionHtml ? (
        <SearchSuggestion html={searchSuggestionHtml} testID={`${testIDPrefix}-search-suggestion`} />
      ) : null}
    </View>
  );
}
