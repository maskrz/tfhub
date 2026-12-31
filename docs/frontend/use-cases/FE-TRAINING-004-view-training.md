# FE-TRAINING-004 – View Training

## 1. Purpose

Display complete training details, including type, immutable training group and type-specific content. TEMPO details include athlete assignments and execution data; FREE_TEXT details show ordered sections and do not expose athlete participation.

## 2. Actors and Preconditions

- **ADMIN** – can view any existing training, read-only.
- **COACH** – can view a training only while currently assigned to its group.
- **ATHLETE** – can view only a FREE_TEXT training assigned to their current group or directly to them.
- The user is authenticated and backend UC-504 is available.

## 3. Main Flow

1. The user opens a training from the list.
2. The frontend retrieves complete details using UC-504.
3. The view displays training name, date, type, status and assignment, then either ordered TEMPO definitions/segments and executions or ordered FREE_TEXT sections. ATHLETES-mode FREE_TEXT has no group.
   An undated plan displays `Bez daty`; staff must add a date before completing it.
4. TEMPO users may select **Edytuj trening** (FE-TRAINING-003) or **Uzupełnij trening** (FE-TRAINING-009), which is labelled **Popraw wyniki** and shown as a secondary action once the training is completed. FREE_TEXT users may edit sections and mark a planned training completed through `PATCH /api/trainings/{trainingId}/complete`.
5. Planned and completed trainings remain editable by authorized users. Deletion is available through the training's **⋯** menu on the list (FE-TRAINING-005).

## 4. Display and Navigation Requirements

- Display historical participants and all execution statuses regardless of athletes' current group assignments.
- Link each displayed TEMPO participant and each staff-visible individual FREE_TEXT assignee to their athlete profile by ID. Profile access remains subject to existing authorization, including for historical participants who have changed groups.
- Preserve definition and segment ordering and associate executions with the correct athlete and segment.
- Display rest in minutes and remaining seconds (for example `4 min 10 s`); show a dash when no rest was specified.
- Empty collections must render normally.
- The group is read-only.
- Display the FREE_TEXT assignment mode and target summary. Do not expose other selected athletes' identities to an ATHLETE account.
- FREE_TEXT sections are displayed in their saved order and no athlete-participation controls are shown.
- Authorized staff see a separate `Sprzęt` section when the FREE_TEXT equipment note is present, preserving line breaks. Athletes never see the note.
- Provide separate actions for plan editing and assigning/recording athlete participation. Do not combine them into one edit action.
- Do not offer deletion on the details page; use the **⋯** menu on the list (FE-TRAINING-005).
- Backend authorization remains authoritative.
- ATHLETE users see only visible FREE_TEXT details and no edit, completion or delete actions; TEMPO details remain staff-only.
- ADMIN and authorized COACH users can copy a FREE_TEXT training using the icon on the right of the summary or copy an individual TEMPO subgroup using the icon on the right of its heading, regardless of training status. Copying is available for empty section and segment collections.
- Copied plain text contains the training name, date when present, and either all ordered FREE_TEXT section titles and contents or the selected subgroup name and ordered TEMPO distances and rest periods. Unspecified rest is shown as a dash. Section text is preserved as entered.
- Copying excludes equipment, assignments, participants, execution results, spikes, internal identifiers and OCR information. It does not change training visibility or persisted data.

## 5. UI and Error Handling

Follow existing TFHub view, loading, empty, error, and responsive patterns. All user-facing text is in Polish. Do not expose details for trainings that the user is not authorized to view.
Clipboard success is reported in a small, temporary message beside the copy icon; failures are reported there with accessible Polish feedback. An unavailable or denied clipboard is an error.

## 6. Out of Scope

- Editing the plan (FE-TRAINING-003).
- Assigning athletes or recording results (FE-TRAINING-009).
- Deletion (FE-TRAINING-005) and imports.

## 7. Acceptance Criteria

1. Authorized users see complete details, including historical participants and executions.
2. Definition and segment order is preserved.
3. Trainings expose separate actions for editing the plan and for recording results: **Edytuj trening** and **Uzupełnij trening** (planned) or **Popraw wyniki** (completed).
4. Planned and completed trainings can be deleted from the list after confirmation.
5. The view handles empty, loading and error states and remains usable on mobile.
6. FREE_TEXT details display ordered sections without TEMPO athlete participation; an ATHLETE sees only their visible session and no other selected athlete identities.
7. Authorized staff can copy only the relevant training definition, receive success or failure feedback, and never copy private equipment or participant data.
