/**
 * Google's search chip is HTML from a model response: untrusted. These tests pin what the web view may
 * do with it: load the chip's own document and nothing else, and open a tapped link outside the app
 * only when it is an https link to google.com or one of its sub-domains.
 */
import React from "react";
import { Linking } from "react-native";
import { act, render } from "@testing-library/react-native";
import i18n from "../../../i18n/i18n";
import { SearchSuggestion, googleLinkOf } from "../index";
import { isPlainChip } from "../SearchSuggestion";

const mockMounted = jest.fn();
// Like the mock in jest.setup.js, and it also counts mounts (a new web view is a new mount).
jest.mock("react-native-webview", () => {
  const ReactModule = jest.requireActual<typeof import("react")>("react");
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  const WebView = (props: Record<string, unknown>) => {
    ReactModule.useEffect(() => {
      mockMounted();
    }, []);
    return ReactModule.createElement(View, props);
  };
  return { __esModule: true, WebView, default: WebView };
});

const CHIP =
  '<style>.chip{border-radius:16px}</style><a class="chip" href="https://www.google.com/search?q=dal">dal</a>';

const GOOGLE_LINKS: [string, string][] = [
  ["https://google.com/search?q=mung+beans", "https://google.com/search?q=mung+beans"],
  ["https://www.google.com/search?q=mung+beans", "https://www.google.com/search?q=mung+beans"],
  [
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AbC123",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AbC123",
  ],
  // The default port is the same site; the link is written out without it.
  ["https://www.google.com:443/search?q=a", "https://www.google.com/search?q=a"],
];

const REFUSED_LINKS: string[] = [
  // Not https.
  "http://www.google.com/search?q=a",
  "http://google.com/",
  "intent://www.google.com/#Intent;scheme=https;end",
  "googlechrome://www.google.com/",
  "javascript:alert(1)",
  "data:text/html,<a href='https://www.google.com'>x</a>",
  "file:///data/data/app/files/user.db",
  "tel:+911234567890",
  "about:srcdoc",
  // Other hosts, and Google hosts a chip never links to (some serve pages anyone can write).
  "https://sites.google.com/view/anything",
  "https://docs.google.com/document/d/1",
  "https://translate.google.com/translate?u=https://evil.example/",
  "https://accounts.google.com/",
  "https://x.vertexaisearch.cloud.google.com/",
  "https://example.com/",
  "https://evil.example/search?q=https://www.google.com/",
  "https://evil.example/#https://www.google.com/",
  // Look-alikes: google.com is somewhere in the text, but it is not the host.
  "https://google.com.evil.example/",
  "https://www.google.com.evil.example/search",
  "https://notgoogle.com/",
  "https://evilgoogle.com/search",
  "https://google.com.au.evil.example/",
  "https://google.co/",
  "https://googleXcom/",
  "https://evil.example/@www.google.com/",
  "https://evil.example\\@www.google.com/",
  "https://www.google.com@evil.example/",
  "https://www.google.com:pw@evil.example/",
  // Google's host with something attached: user info, another port.
  "https://user@www.google.com/",
  "https://www.google.com:8443/",
  // Not a URL.
  "",
  "www.google.com",
  "//www.google.com/search",
  "/search?q=a",
];

let openURL: jest.SpyInstance;

beforeEach(async () => {
  mockMounted.mockClear();
  // React Native's Jest setup already mocks Linking; reset it so each test counts its own calls.
  openURL = jest.spyOn(Linking, "openURL").mockReset().mockResolvedValue(true);
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("googleLinkOf", () => {
  test.each(GOOGLE_LINKS)("accepts %s", (url, link) => {
    expect(googleLinkOf(url)).toBe(link);
  });

  test.each(REFUSED_LINKS)("refuses %s", (url) => {
    expect(googleLinkOf(url)).toBeNull();
  });

  test("the host is compared without regard to case", () => {
    expect(googleLinkOf("HTTPS://WWW.GOOGLE.COM/search?q=a")).toBe("https://www.google.com/search?q=a");
  });

  describe("with React Native's own lenient URL class as the global", () => {
    // Expo installs a WHATWG URL in the app. Should a build ever run with React Native's regex-based
    // one instead, which reads the host of "https://evil.example/@www.google.com/" as google's, the
    // check on the written-out link still refuses every look-alike.
    const original = global.URL;
    beforeEach(() => {
      const { URL: ReactNativeURL } = jest.requireActual("react-native/Libraries/Blob/URL");
      global.URL = ReactNativeURL;
    });
    afterEach(() => {
      global.URL = original;
    });

    test("the lenient parser is the one in use", () => {
      expect(new URL("https://evil.example/@www.google.com/").hostname).toBe("www.google.com");
    });

    test.each(REFUSED_LINKS)("refuses %s", (url) => {
      expect(googleLinkOf(url)).toBeNull();
    });

    test("still accepts Google's own links", () => {
      expect(googleLinkOf("https://www.google.com/search?q=mung+beans")).toBe(
        "https://www.google.com/search?q=mung+beans"
      );
    });
  });
});

describe("isPlainChip", () => {
  test("a chip is links, text, inline images and a style block", () => {
    expect(isPlainChip(CHIP)).toBe(true);
    expect(isPlainChip('<div class="container"><img src="data:image/png;base64,AA"><a href="#">x</a></div>')).toBe(
      true
    );
  });
  test.each([
    '<meta http-equiv="refresh" content="0;url=https://evil.example/">',
    '<META http-equiv="Content-Security-Policy" content="default-src *">',
    '<base href="https://evil.example/">',
    '<form action="https://evil.example/"><input name="q"></form>',
    '<iframe src="https://evil.example/"></iframe>',
    "<script>alert(1)</script>",
    '< script src="x">',
    '<object data="x"></object>',
    '<embed src="x">',
    '<link rel="stylesheet" href="https://evil.example/x.css">',
    "",
    "   ",
  ])("refuses %s", (html) => {
    expect(isPlainChip(`${html}${html.trim() ? CHIP : ""}`)).toBe(false);
  });
  test("HTML that is not a plain chip is not drawn at all", async () => {
    const screen = await render(
      <SearchSuggestion
        html={`<meta http-equiv="refresh" content="0;url=https://evil.example/">${CHIP}`}
        testID="chip"
      />
    );
    expect(screen.queryByTestId("chip")).toBeNull();
    expect(mockMounted).not.toHaveBeenCalled();
  });
});

describe("<SearchSuggestion />", () => {
  const renderChip = async () => {
    const screen = await render(<SearchSuggestion html={CHIP} testID="chip" />);
    return { screen, web: () => screen.getByTestId("chip-web").props };
  };
  const request = (url: string, extra: object = {}) => ({ url, navigationType: "click", ...extra });

  test("draws the chip unchanged in a locked-down web view of one row", async () => {
    const { screen, web } = await renderChip();
    const props = web();
    // The chip as Google sent it, inside a page that allows no script, frame, font or connection.
    expect(props.source.html).toContain(CHIP);
    expect(props.source.html).toContain("Content-Security-Policy");
    expect(props.source.html).toContain("default-src 'none'");
    expect(props.source.html).not.toContain("script-src");
    expect(props.source.uri).toBeUndefined();
    expect(props.javaScriptEnabled).toBe(false);
    expect(props.domStorageEnabled).toBe(false);
    expect(props.setSupportMultipleWindows).toBe(false);
    expect(props.javaScriptCanOpenWindowsAutomatically).toBe(false);
    expect(props.incognito).toBe(true);
    expect(props.cacheEnabled).toBe(false);
    expect(props.thirdPartyCookiesEnabled).toBe(false);
    expect(props.sharedCookiesEnabled).toBe(false);
    expect(props.allowFileAccess).toBe(false);
    // Every URL must reach the filter: outside the whitelist the library opens a URL by itself.
    expect(props.originWhitelist).toEqual(["*"]);
    expect(props.accessibilityLabel).toBe("Google Search suggestions");

    const box = Object.assign({}, ...[screen.getByTestId("chip").props.style].flat(Infinity).filter(Boolean));
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeLessThanOrEqual(60);
    expect(Object.assign({}, ...[props.style].flat(Infinity).filter(Boolean)).backgroundColor).toBe("transparent");
  });

  test("the label is translated", async () => {
    await i18n.changeLanguage("gu");
    const { web } = await renderChip();
    expect(web().accessibilityLabel).toBe("Google Search સૂચનો");
  });

  test("only the chip's own document loads", async () => {
    const { web } = await renderChip();
    expect(web().onShouldStartLoadWithRequest(request("about:blank", { navigationType: "other" }))).toBe(true);
    expect(openURL).not.toHaveBeenCalled();
  });

  test.each(GOOGLE_LINKS)("a tap on %s opens outside the app and never loads in the web view", async (url, link) => {
    const { web } = await renderChip();
    expect(web().onShouldStartLoadWithRequest(request(url))).toBe(false);
    expect(openURL).toHaveBeenCalledTimes(1);
    expect(openURL).toHaveBeenCalledWith(link);
  });

  test.each(REFUSED_LINKS)("%s is ignored: not loaded, not opened", async (url) => {
    const { web } = await renderChip();
    expect(web().onShouldStartLoadWithRequest(request(url))).toBe(false);
    expect(openURL).not.toHaveBeenCalled();
  });

  test("a frame is never a tap: even a Google address inside one is not opened", async () => {
    const { web } = await renderChip();
    expect(web().onShouldStartLoadWithRequest(request("https://www.google.com/", { isTopFrame: false }))).toBe(false);
    expect(openURL).not.toHaveBeenCalled();
  });

  test("a link that fails to open is logged without the link, and nothing else happens", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    openURL.mockRejectedValueOnce(new Error("no browser"));
    const { web } = await renderChip();
    await act(async () => {
      expect(web().onShouldStartLoadWithRequest(request("https://www.google.com/search?q=secret+dal"))).toBe(false);
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
  });

  test("a web page that starts loading anyway is dropped: the chip is drawn again in a new web view", async () => {
    const { web } = await renderChip();
    expect(mockMounted).toHaveBeenCalledTimes(1);
    // The chip's own document is not a web page.
    await act(async () => web().onNavigationStateChange({ url: "about:blank" }));
    expect(mockMounted).toHaveBeenCalledTimes(1);

    await act(async () => web().onNavigationStateChange({ url: "https://www.google.com/search?q=dal" }));
    expect(mockMounted).toHaveBeenCalledTimes(2);
    expect(web().source.html).toContain(CHIP);
  });
});
