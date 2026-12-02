/**
 * The component kit. Screens compose these; they do not define headers, footers, cards, chips,
 * loading/empty states or nutrient rows of their own (plan.md Phase 6, D-032).
 */
export { default as AppText, appLanguage, useAppLanguage, useIsGujarati } from "./AppText";
export type { AppTextProps, TextVariant, TextColor } from "./AppText";
export { default as Button } from "./Button";
export type { ButtonProps } from "./Button";
export { default as IconButton } from "./IconButton";
export type { IconButtonProps } from "./IconButton";
export { default as Screen } from "./Screen";
export { default as ScreenHeader, BackButton } from "./ScreenHeader";
export type { ScreenHeaderProps } from "./ScreenHeader";
export { default as Card } from "./Card";
export type { CardProps } from "./Card";
export { default as Chip } from "./Chip";
export type { ChipProps } from "./Chip";
export { default as Input } from "./Input";
export type { InputProps } from "./Input";
export { Spinner, Skeleton, LoadingState, EmptyState, ErrorState } from "./States";
export type { SkeletonProps, LoadingStateProps, EmptyStateProps, ErrorStateProps } from "./States";
export { default as Notice } from "./Notice";
export type { NoticeProps } from "./Notice";
export { default as OfflineBanner } from "./OfflineBanner";
export { FooterBar, FOOTER_SPACE } from "./Layout";
export { Icon, ICON_NAMES } from "./Icon";
export type { IconName, IconProps } from "./Icon";
export { BrandMark } from "./BrandMark";
export type { BrandMarkProps } from "./BrandMark";
// Phase 11 kit (theme v2)
export { default as Segmented } from "./Segmented";
export type { SegmentedProps, SegmentOption } from "./Segmented";
export { default as Gauge, GaugeLegend } from "./Gauge";
export type { GaugeProps, GaugeLegendProps, GaugeUnit } from "./Gauge";
export { default as SourceLine } from "./SourceLine";
export type { SourceLineProps } from "./SourceLine";
export { default as SearchSuggestion, googleLinkOf } from "./SearchSuggestion";
export type { SearchSuggestionProps } from "./SearchSuggestion";
export { BandTag, SourceTag } from "./Tag";
export type { BandTagProps, SourceTagProps, SourceKind } from "./Tag";
export { default as ListRow } from "./ListRow";
export type { ListRowProps } from "./ListRow";
export { default as Tile } from "./Tile";
export type { TileProps } from "./Tile";
export { default as Thumb } from "./Thumb";
export type { ThumbProps } from "./Thumb";
export { default as NutrientCard } from "./NutrientCard";
export type { NutrientCardProps } from "./NutrientCard";
export { default as VerdictBlock } from "./VerdictBlock";
export type { DayOverNutrient, VerdictBlockProps } from "./VerdictBlock";
export { default as ThemeToggle, ThemeModePicker } from "./ThemeToggle";
export type { ThemeToggleProps, ThemeModePickerProps } from "./ThemeToggle";
export { default as LanguageToggle } from "./LanguageToggle";
export type { LanguageToggleProps } from "./LanguageToggle";
export { default as Toggle } from "./Toggle";
export type { ToggleProps } from "./Toggle";
export { default as Dock, DOCK_SPACE, DOCK_SPACE_WITH_NOTE } from "./Dock";
export type { DockProps, DockAction } from "./Dock";
export { formatNumber, APPROX } from "./format";
