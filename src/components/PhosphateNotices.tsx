import type { StyleProp, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import type { AdditiveFlag } from "../utils/verdict";
import { Notice } from "./ui";

export interface PhosphateNoticesProps {
  /** `phosphateAdditiveFlag()` of the package label's ingredient list. */
  additive: AdditiveFlag;
  /** The phosphorus value is an estimate (OFF or AI, D-060), not printed on the label. */
  phosphorusEstimated: boolean;
  /** Prefix for `<prefix>-additive-present` and `<prefix>-phosphorus-higher`. */
  testIDPrefix: string;
  /** Applied to each notice. */
  style?: StyleProp<ViewStyle>;
}

/**
 * The phosphate-additive warnings for a packaged food (Portion and Results): the additive notice when
 * the label lists one, and, when phosphorus is an estimate, that the estimate may leave out what the
 * additives add. Nothing when no additive is listed.
 */
export default function PhosphateNotices({
  additive,
  phosphorusEstimated,
  testIDPrefix,
  style,
}: PhosphateNoticesProps) {
  const { t } = useTranslation();
  if (additive !== "present") return null;
  return (
    <>
      <Notice
        tone="warning"
        title={t("verdict.additive.present")}
        message={t("results.additiveWhy")}
        style={style}
        testID={`${testIDPrefix}-additive-present`}
      />
      {phosphorusEstimated ? (
        <Notice
          tone="warning"
          message={t("barcode.phosphorusHigher")}
          style={style}
          testID={`${testIDPrefix}-phosphorus-higher`}
        />
      ) : null}
    </>
  );
}
