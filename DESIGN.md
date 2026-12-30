# IMSA V3 design system

Figma: https://www.figma.com/design/JzgYGVnLV7HhGJupm7tL9f
Frames: 01 Design system · 02 Universe (landing) · 03 Memories ·
04 AI Assistant · 05 Dashboard (secondary) · 06 Universe (mobile).
Figma variables: collection "IMSA V3 tokens" (colours, spacing, radius).

## Principles
- The Universe is the app. Landing = full-screen spatial memory field.
- One accent (`#8AB4FF`). Flat panels, 1px hairlines, no gradients,
  no glassmorphism, no glow, no competing accent colours.
- Progressive disclosure: detail appears contextually (selection panel,
  sub-navigation inside Memories), never as permanent chrome.
- Labels minimal until a node is selected/hovered.
- Subtle motion only (panel rise/fade), disabled with reduced motion.

## Tokens
| Token | Value |
|---|---|
| void | #05070F |
| panel | #090E1C |
| line | #212B45 (white 8% hairlines in CSS) |
| text | #E8EEFC |
| dim | #93A4C4 |
| faint | #5D6F92 |
| accent | #8AB4FF (only accent) |
| spacing | 4 / 8 / 16 / 24 / 32 |
| radius | 12–16 panel, pill controls |
| type | Space Grotesk display, Inter body, Instrument Serif sparing italic |

Record-type node colours remain data encoding in the 3D scene only;
UI chrome uses the single accent.

## Navigation
64px icon rail (bottom bar on mobile): Universe · Search · Memories ·
Connections · Assistant · Dashboard (quiet) · Settings (quiet).
V2 features fold in: Vault/Projects/Tracker/Imports/Lab are sub-views of
Memories; Intelligence lives inside Assistant as the offline engine;
trash/backup stay in Settings.

---

# IMSA V4 design system

Figma: https://www.figma.com/design/JzgYGVnLV7HhGJupm7tL9f — page **V4**
(page id `2:28`); the V3 frames stay untouched on Page 1.
Figma variables: collection "IMSA V4 tokens" (22 variables: colours,
node colours, spacing, radius).

## V4 frames
| Frame | Node id | Size |
|---|---|---|
| V4-01 · Design system | `2:52` | 1280×900 |
| V4-02 · Empty universe — first launch | `2:125` | 1280×800 |
| V4-03 · TXT import flow | `2:160` | 1280×800 |
| V4-04 · Project cluster universe | `2:222` | 1280×800 |
| V4-05 · Projects | `2:314` | 1280×800 |
| V4-06 · AI Assistant | `2:364` | 1280×800 |
| V4-07 · Settings | `2:406` | 1280×800 |
| V4-08 · Mobile — empty universe | `2:461` | 390×844 |

## V4 principles
- Minimalist: flat panels, 1px hairlines, one accent. No excessive
  cards, no glassmorphism, no gradients, no glow.
- First launch is an empty universe, not a dashboard: "Your universe
  begins here." + "Import your projects, ideas and knowledge. IMSA will
  transform them into an interconnected universe." Primary **Import
  Project**, secondary **Explore how IMSA works**.
- Consent is part of the design: the TXT import flow states plainly
  what Gemini receives vs. offline-only extraction, shows progress
  stages (reading → extracting → duplicates → building), and surfaces
  duplicate / pending-approval states before anything is permanent.
- The Assistant cites evidence from the workspace and says so when the
  evidence is not there; Gemini vs. Offline is an explicit mode toggle.
- Settings carries the workspace switcher and honest AI usage stats
  (requests, tokens, estimated cost, free-tier allowance).

## V4 tokens
| Token | Value |
|---|---|
| bg / void | #07090F |
| bg / panel | #0B0F1A |
| line (hairline) | #1E2740 |
| text | #E8EEFC |
| dim | #93A4C4 |
| faint | #5D6F92 |
| accent (only accent) | #8AB4FF |
| spacing | 4 / 8 / 16 / 24 / 32 / 48 |
| radius | 16 panel · 12 control · pill buttons |
| type | Space Grotesk display (Bold/Medium), Inter body |
| type scale | Display 40 · Title 24–28 · Heading 16 semibold · Body 14 · Caption 12 · Micro 10–11 uppercase tracked |

Node colours are data encoding in the universe only; UI chrome uses the
single accent: Project #8AB4FF · Idea #F2C879 · Knowledge #7ED3B2 ·
Task #C4A6FF · Memory #FF9E9E · Decision #8FD0FF.

## V4 components & states
- Buttons: primary = accent fill, dark label, pill; hover = lighter
  accent (#9DC2FF); secondary = hairline outline; disabled = panel fill,
  faint label. Focus: 2px accent outline, 2px offset.
- Panel: flat #0B0F1A, hairline border, 16 radius, no shadow stack;
  contextual panels appear on selection only.
- Navigation: minimal 64px left icon rail — Universe · Projects ·
  Search · Memories · Assistant · Settings; active item gets a quiet
  #131C33 pill and accent dot. Mobile: same empty universe with a
  bottom nav (Universe · Projects · Search · Assistant · Settings).
- Motion: subtle rise/fade only, disabled with reduced motion.
