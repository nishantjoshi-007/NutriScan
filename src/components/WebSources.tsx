import { StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { makeStyles } from "../theme/ThemeProvider";
import { AppText, SearchSuggestion } from "./ui";

export interface WebSourcesProps {
  /** The sites the web lookup drew on, by name. Text, not links. */
  sources?: readonly string[];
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
  const titles = sources ?? [];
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
