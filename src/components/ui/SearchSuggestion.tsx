import { useState } from "react";
import { Linking, StyleProp, View, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { WebView, type WebViewNavigation, type WebViewProps } from "react-native-webview";
import { makeStyles } from "../../theme/ThemeProvider";
import { logger } from "../../utils/logger";

export interface SearchSuggestionProps {
  /** Google's Search Suggestions chip as the API returns it (`searchEntryPoint.renderedContent`): HTML + CSS. */
  html: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

type LoadRequest = Parameters<NonNullable<WebViewProps["onShouldStartLoadWithRequest"]>>[0];

/** The chip is one row: 20 px text, 10 px chip padding, 2 px border, 16 px container padding. */
const HEIGHT = 56;

/** What an `html` source loads as, on both platforms. The only document this view may show. */
const CHIP_DOCUMENT_URL = "about:blank";

/**
 * Nothing loads from the network but Google's own images; no script, frame, font, form or connection.
 * The chip's own `<style>` block is inline.
 */
const CONTENT_SECURITY_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data: https://*.gstatic.com https://*.google.com; form-action 'none'; base-uri 'none'";

/** The chip in a page of its own: device-width layout, no margin, see-through. The chip itself is not changed. */
function chipDocument(html: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}"><style>html,body{margin:0;padding:0;background:transparent}</style></head><body>${html}</body></html>`;
}

/**
 * The hosts a chip links to: Google Search itself and the grounding redirect. Not every sub-domain of
 * google.com: some (sites, docs, translate) serve pages anyone can write.
 */
const CHIP_LINK_HOSTS: ReadonlySet<string> = new Set([
  "www.google.com",
  "google.com",
  "vertexaisearch.cloud.google.com",
]);

/** Markup a chip (links, text, an inline image and a style block) never has; with any of it, nothing is drawn. */
const NOT_A_CHIP = /<\s*(?:meta|base|form|iframe|frame|script|object|embed|link)\b/i;

/** True when the HTML can be drawn as a chip (`NOT_A_CHIP`). Exported for tests. */
export function isPlainChip(html: string): boolean {
  return html.trim() !== "" && !NOT_A_CHIP.test(html);
}

/**
 * The link to open outside the app for a tap on the chip, or null when the link is not one a chip has.
 * Only `https:` and only a host in `CHIP_LINK_HOSTS`, read from the parsed URL (never a substring of
 * the text): `google.com.evil.example`, `notgoogle.com` and `google.com@evil.example` are not Google.
 * The returned link is the parsed URL written out again, so what was checked is what is opened, and
 * it must start with the checked host (no user info, no other port).
 */
export function googleLinkOf(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  if (!CHIP_LINK_HOSTS.has(host)) return null;
  const link = parsed.href;
  return link.startsWith(`https://${host}/`) ? link : null;
}

const useStyles = makeStyles(() => ({
  box: { height: HEIGHT, overflow: "hidden" },
  web: { flex: 1, backgroundColor: "transparent" },
}));

/**
 * Google's "Search Suggestions" chip, which its terms require next to an answer produced with Google
 * Search grounding (https://ai.google.dev/gemini-api/docs/google-search). The API returns it as HTML
 * and CSS, so it is drawn in a web view: one row, scrolls sideways.
 *
 * The HTML is untrusted input. HTML with markup a chip never has is not drawn at all (`isPlainChip`:
 * a `<meta>` could refresh to another page or loosen the policy). Scripts, storage, cookies, cache and
 * new windows are off; a content security policy stops every network load but Google's images. Only
 * the chip's own document loads:
 * every navigation is refused, and a tapped link opens outside the app only when `googleLinkOf`
 * accepts it. Anything else is ignored.
 *
 * `originWhitelist` is `["*"]` on purpose. In react-native-webview a URL outside the whitelist is
 * handed to the system by the library itself (`Linking.openURL`, any scheme) without asking
 * `onShouldStartLoadWithRequest`; a narrow list would open more, not less. With `*` every URL comes
 * to the filter below, which refuses all of them.
 */
export default function SearchSuggestion({ html, style, testID }: SearchSuggestionProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  // A new key draws the chip again in a new web view (see `onNavigationStateChange`).
  const [generation, setGeneration] = useState(0);

  const onShouldStartLoadWithRequest = (request: LoadRequest): boolean => {
    // The chip's own document (iOS asks about it; Android does not).
    if (request.url === CHIP_DOCUMENT_URL) return true;
    // A frame inside the document is never a tap on the chip (iOS reports it; the policy blocks it anyway).
    if (request.isTopFrame === false) return false;
    const link = googleLinkOf(request.url);
    if (link) {
      // The link carries the search text: log only that it failed.
      Linking.openURL(link).catch(() => logger.warn("The search suggestion did not open"));
    }
    return false;
  };

  // Android lets a navigation through when the answer above takes longer than 250 ms to arrive
  // (RNCWebViewClient.shouldOverrideUrlLoading). A web page is never shown here: start again from the chip.
  const onNavigationStateChange = (navigation: WebViewNavigation) => {
    if (/^https?:/i.test(navigation.url)) setGeneration((n) => n + 1);
  };

  if (!isPlainChip(html)) return null;
  return (
    <View style={[styles.box, style]} testID={testID}>
      <WebView
        key={generation}
        source={{ html: chipDocument(html) }}
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
        onNavigationStateChange={onNavigationStateChange}
        javaScriptEnabled={false}
        javaScriptCanOpenWindowsAutomatically={false}
        domStorageEnabled={false}
        setSupportMultipleWindows={false}
        incognito
        cacheEnabled={false}
        sharedCookiesEnabled={false}
        thirdPartyCookiesEnabled={false}
        allowFileAccess={false}
        allowsLinkPreview={false}
        // An array, never the bare string: the native spec declares an array, and on Android the
        // library passes a string through as it is, which crashes the app when the view is created.
        dataDetectorTypes={["none"]}
        setBuiltInZoomControls={false}
        textZoom={100}
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        accessibilityLabel={t("kit.searchSuggestion.label")}
        style={styles.web}
        testID={testID ? `${testID}-web` : undefined}
      />
    </View>
  );
}
