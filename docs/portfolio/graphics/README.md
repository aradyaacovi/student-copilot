# Portfolio graphics

Dark visuals in one design language: Rubik and Space Grotesk fonts, the five course colours, the same logo and cards. Every file exists in English (`en/`) and Hebrew (`he/`). All screenshots use demo data.

| File | Size | Use |
| --- | --- | --- |
| `github-social-preview.png` | 1280x640 | GitHub: repo Settings, Social preview, Upload an image (under 1 MB) |
| `linkedin-cover.png` | 1200x627 | LinkedIn post image or profile featured link |
| `carousel.pdf` and `carousel/slide-1..9.png` | 1080x1350 | LinkedIn document post: upload the PDF |
| `architecture.png` | 1600x900 | README, case study, interviews |
| `prioritization.png` | 1600x900 | How the plan is built |
| `before-after.png` | 1600x900 | 8 tabs to 4 tabs |
| `screens.png` | 1600x900 | The four screens |
| `scorecard.png` | 1200x627 | What is measured and what is not |

## Posting notes (not posted by me)

- Put the first line of the caption as the hook, within about 140 characters: the mobile "see more" cut-off.
- Links inside a PDF are not clickable. Put the demo and repo URLs in the caption.
- A LinkedIn document cannot be edited after posting. Proofread every slide first.
- Add alt text to each image, one sentence each, for example: Today screen of the demo: one task and a plan for the free hours.
- Be honest about status: the app is not in daily use yet. The scorecard says so.
- Demo link: `https://aradyaacovi.github.io/student-copilot/?demo=1&today=2026-11-17&now=09:40`

## Regenerate

```
node tools/shots.js      # screenshots, needs the local server
node tools/graphics.js   # all graphics, needs Edge or Chrome
```

## Brand book

The design language and elements (logo, colours, type, components, strip, divider, pattern) are in [docs/brand](../../brand/): `brand-book.pdf`, `pages/`, `elements/`, `tokens.css`. Regenerate with `node tools/brand.js`.
