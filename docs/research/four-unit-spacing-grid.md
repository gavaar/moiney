# Four-unit spacing grid for new UI components

A four-unit spacing grid gives component padding, gaps, and margins a shared
scale based on increments of four logical layout units.

## Design-system guidance

- **Use a small, shared scale.** Shopify's archived Polaris guidance uses a
  4 px base for spacing tokens. Atlassian uses an 8 px base with fractional
  steps, including 4 px. Both document using named spacing values across
  components. [Shopify Polaris layout tokens](https://github.com/Shopify/polaris-react-archive/blob/main/polaris.shopify.com/content/design/layout/layout-tokens.mdx) · [Atlassian spacing](https://atlassian.design/foundations/spacing/)
- **Show relationships with distance.** Use smaller gaps within a group of
  related elements and larger gaps between groups. Extra space around an
  important element can draw attention to it. [Carbon spacing and hierarchy](https://www.carbondesignsystem.com/building-blocks/foundations/spacing/overview#designing-with-space)
- **Keep repeated layouts predictable.** Use consistent gaps for equivalent
  rows and align corresponding content to shared edges. Both cues help users
  see which information goes together. [Atlassian layout guidelines](https://atlassian.design/foundations/spacing/#layout-guidelines) · [Apple UI design tips](https://developer.apple.com/design/tips/)

## Two-unit spacing for compact details

Use four-unit steps for ordinary layout spacing and keep a shared two-unit
option for compact details where four would add too much space. Both Atlassian
and Carbon include a 2 px spacing token for fine adjustments.
[Atlassian spacing](https://atlassian.design/foundations/spacing/) · [Carbon spacing scale](https://www.carbondesignsystem.com/building-blocks/foundations/spacing/overview#spacing-scale)

- **Bordered icon.** A 16 px icon in a 20 px square leaves 2 px on each side.
  With a 1 px border on the square, that allowance is 1 px of border plus 1 px
  of padding per side. With 2 px of padding and a 1 px border, the square is
  22 px. If the stroke is already drawn inside the 16 px icon, 2 px of padding
  brings it to 20 px.
- **Compact badge.** Try 2 units of vertical padding and 4 or 8 horizontally.
- **Tiny status marker.** Try a 2-unit gap between a decorative dot and its
  label when they should read as one item.
- **Segmented control.** Inset the selected background by 2 units inside its
  track while preserving the segment's full interactive area.

## Accessibility constraints

- **Size the interactive area separately from the visible content.** Apple
  lists a 44 × 44 pt default control size for iOS and iPadOS. Android recommends
  at least 48 × 48 dp for touch targets and shows how padding can enlarge the
  interactive area around a smaller icon. For web, WCAG 2.2 criterion 2.5.8
  (Level AA) specifies 24 × 24 CSS px for pointer targets, with exceptions
  including sufficient separation for undersized targets.
  [Apple accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility#Mobility) · [Android accessibility](https://developer.android.com/guide/topics/ui/accessibility/views/apps-views#large-controls) · [WCAG target size](https://www.w3.org/TR/WCAG22/#target-size-minimum)
- **Allow components to grow with content.** Apple recommends letting rows
  grow or adjacent views stack when larger text needs more room. On web, WCAG
  2.2 criterion 1.4.4 (Level AA) requires text resizing up to 200% without loss
  of content or functionality, with exceptions for captions and images of text.
  [Apple layout](https://developer.apple.com/design/human-interface-guidelines/layout) · [WCAG resize text](https://www.w3.org/TR/WCAG22/#resize-text)

## Illustrative Moiney component

In a new transaction summary card, try 4 units between a label and its value,
8 between an icon and its label, 16 for card padding, and 24 between distinct
groups. Repeat the same gaps across equivalent cards and let the card grow
when text wraps. Treat these values as starting points for the example.
