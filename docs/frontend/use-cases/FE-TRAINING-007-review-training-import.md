# FE-TRAINING-007 – Review Training Import

## 1. Purpose

Allow an authorized user to inspect and correct the current OCR draft before the separate explicit acceptance or rejection in FE-TRAINING-008.

## 2. Actors and Preconditions

- **ADMIN** – may view imports for any group or athlete; the form is disabled when `canManage` is false.
- **COACH** – may review imports only while assigned to the selected group's or selected athlete's current group.
- The user is authenticated and backend UC-508 is available.
- The import is in `REVIEW_REQUIRED` state and has a current draft.

## 3. Main Flow

1. The user selects a review-required import from the training list and the frontend retrieves `GET /api/training-imports/{importId}/draft`.
2. The frontend retrieves the optimized JPEG from `GET /api/training-imports/{importId}/source-image`.
3. The user compares the image with recognized data and corrects the type-specific draft. TEMPO review resolves athlete rows; FREE_TEXT review edits ordered section titles and content without athlete matching.
4. For TEMPO, the frontend retrieves athlete candidates from `GET /api/training-imports/{importId}/athlete-candidates?query=...`.
5. The user saves all corrections with `PUT /api/training-imports/{importId}/draft`.
6. The frontend displays backend validation results and remains in review until the user explicitly accepts or rejects through FE-TRAINING-008.

## 4. Review Data

Display the training name and date and immutable group or individual athlete. For TEMPO, also display ordered definitions and segments, athlete rows and matching state, per-segment execution status/result/spike usage, recognized text and uncertainty indicators.

The user may:

- Correct the name and date.
- Add, rename, reorder and remove definitions.
- Add, edit, reorder and remove segments, including distance and rest.
- Add an existing eligible athlete to a definition, match an unresolved or incorrectly matched row, or explicitly skip it.
- Review approximate surname suggestions, if any, and explicitly select one; suggestions are never preselected.
- Correct each execution status, measured result and spike usage independently.

The target selected at upload is read-only. TEMPO athlete candidate results and assignments must be restricted to the selected group for both ADMIN and COACH users. The user cannot create athletes or change their group assignments.

For FREE_TEXT imports, show editable section titles/content in order, allow section add/remove/reorder, and preserve partial or uncertain OCR for correction. A one-section fallback or uncertain grouping is reviewable; only outstanding required data/review issues should block readiness, not successful draft retrieval.

Provide a separate optional multiline `Sprzęt` field. Show uncertain source text to staff and require explicit confirmation before acceptance.

## 5. Validation and Saving

- Keep all athlete rows matched or explicitly skipped before acceptance; show unresolved rows clearly.
- Validate the form for usability, while treating backend validation as authoritative.
- Use the backend's draft validation result to show whether the draft is ready for acceptance and which issues remain.
- Preserve user edits when saving fails and display field-level or general errors using existing TFHUB patterns.
- Allow saving a partly reviewed draft. A newly added row must have an athlete selected before saving.
- Save the current draft atomically. Do not present or create per-edit history or draft versions.
- Permit an empty date and show preserved uncertain date text. Explain that matched non-PENDING TEMPO executions require a date before acceptance.
- The optimized JPEG remains available for comparison and is not changed by review.

## 6. UI, Loading, and Error Handling

- Follow existing TFHUB forms, tables/cards, selectors, buttons, notifications and responsive patterns.
- Use the training-details layout: a training summary, segment table and athlete-by-segment results table with editable data. Highlight fields needing input or verification with the warning background and descriptive text.
- Use the searchable athlete selector and the training-completion time and spike controls. Reset buttons restore values loaded when the review page was opened, including after saving while the page remains open.
- Display rest in minutes and remaining seconds. Accept minutes (for example `4` or `1,5`), seconds (`45 s`) or mixed values (`4 min 10 s`); send seconds to the existing API and reject invalid input before saving.
- All user-facing text must be in Polish.
- Show loading, empty, validation and API error states.
- Disable repeated save submissions while saving.
- If processing is still pending or failed, show the current status and retry path on the training list from FE-TRAINING-006 instead of an editable draft.
- Do not display raw model responses or internal storage paths.
- Keep the image and editing workflow usable on mobile without requiring horizontal scrolling for the whole page.

## 7. Out of Scope

- Uploading a photo or retrying OCR except for linking to FE-TRAINING-006.
- Accepting or rejecting an import (FE-TRAINING-008).
- Changing the import's training group.
- Creating athletes or changing group assignments.
- Persisting training sessions, participations or executions.
- Draft revision history or an audit trail of edits.
- Any backend changes.

## 8. Acceptance Criteria

1. Authorized users can retrieve the current draft and optimized JPEG.
2. The upload-selected group or individual athlete is displayed read-only.
3. Athlete candidate search and matching are restricted to the import's group, including for ADMIN users.
4. Users can correct recognized training information, definitions, segments, athlete matches/skips and executions.
5. Recognition text and uncertainty are visible, and uncertain fields can be manually corrected.
6. Every athlete row must be matched or explicitly skipped before acceptance.
7. Saving sends the current draft to UC-508 and reports backend validation results.
8. Failed saves preserve user edits; successful saves do not automatically accept or reject the import.
9. Draft changes do not create or alter persisted training data.
10. The UI uses existing TFHUB patterns, Polish text and responsive behavior.
11. FREE_TEXT review permits section corrections and does not request athlete matching or display tempo execution controls.