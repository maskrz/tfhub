Implement **FE-RESULT-001 – View Results** for the TFHUB frontend.

## 1. Start by inspecting the project

Before making changes, read and understand:

- `.github/copilot-instructions.md`
- Frontend architecture, requirements and UI guidelines.
- Existing frontend use cases for Athletes and Tests.
- Existing Results backend implementation and documentation, especially:
    - Backend UC-204 – Get Results.
    - Result entity and response DTOs.
    - Result controller, service and repository.
    - Existing API endpoint and supported query parameters.

Follow the existing project conventions. Reuse existing components, services, styles and patterns wherever appropriate.

**Important:**
- Do not invent API endpoints, request parameters or response fields.
- Do not modify the backend.
- Do not implement Add, Edit or Delete functionality in this task.
- Do not introduce unnecessary abstractions or dependencies.
- If the backend API does not provide enough information to implement the view, stop and report the limitation before making backend changes.

## 2. Results view

Create a Results view consistent with the existing Athletes and Tests views.

Page heading:
- Title: `Wyniki`
- Subtitle: `Przeglądaj i analizuj wyniki sportowe`

The main element should be a table displaying results.

### Grouping and columns

Results are grouped by date and test. Each group has a heading with the date, the test name and the number of results, and rows with:

1. **Zawodnik** – athlete's first and last name.
2. **Wynik** – numeric value followed by its unit.
3. **Rodzaj** – result type.
4. **Akcje** – Edit and Delete actions; the column is left out when the user cannot edit any visible result.

Inside a group the best result is first. Whether higher is better comes from the test definition. Equal results are ordered by athlete name.

Display numeric values consistently, respecting the precision returned by the backend. Use Polish locale formatting where appropriate.

Translate result types:
- `TRAINING` → `Trening`
- `COMPETITION` → `Zawody`

The default order is by date, newest first, and tests of one day by name. **Od najnowszych / Od najstarszych** above the list reverses the dates. There is no sorting by athlete across all results.

Historical results must remain visible even if the associated athlete or test is currently inactive. Do not filter them out based on current active status.

### Filters

Place filters above the table:

- A text search field searching across athlete's name and test name.
- Athlete dropdown.
- Test dropdown.
- Date range filter (from / to).
- Result type dropdown:
    - Wszystkie
    - Trening
    - Zawody

All filters should work together.

The default state should show all available results, without a date restriction or type restriction.

### Actions column

Display two actions for each row:
- `Edytuj`
- `Usuń`

Use the existing button styles and UI guidelines. Edit and Delete functionality will be implemented in separate use cases, so do not implement their actual workflows yet. Do not make the buttons appear functional if they are not wired to anything; use an appropriate temporary approach consistent with the project.

## 3. Data loading and performance

The list is loaded in parts and the server searches, filters and sorts it ([UC-204](../../backend/use-cases/UC-204-get-results.md)):

- One part has 20 groups of one date and test. **Pokaż więcej** below the list adds the next part; it is hidden when everything is shown.
- `Pokazano X z Y` above the list counts single results.
- A change of a filter or of the order loads the list again from its beginning. Typing in the search or a date waits 300 ms. The previous list stays visible, dimmed, until the new one arrives.
- When **Od** is later than **Do**, nothing matches and no request is sent. A date that is still being typed is ignored.
- After adding, editing or deleting results, the same number of groups is loaded again, so the user stays in place. A result outside the filters or the loaded part is not shown.
- When the next part cannot be loaded, the loaded results stay and the button allows another try.
- After opening an athlete, the browser's back button restores the filters, the number of loaded groups and the scroll position. Opening the list from the menu starts from its beginning.
- Athletes, tests, tests with results and groups are loaded once.

## 4. UI and responsiveness

Follow the existing TFHUB visual design:
- Dark charcoal shared header.
- Light workspace.
- White table/content surface.
- Green primary accent.
- Subtle borders and restrained shadows.
- Consistent typography, spacing, button styles and rounded corners.
- Polish interface labels.
- Mobile-first responsive layout.

Reuse the existing application shell. Do not duplicate the header or footer.

Keep the view clean and practical. Do not add summary cards, charts or statistics.

## 5. UI states

Handle the standard states consistently with the existing views:

- Loading.
- Results available.
- No results in the database.
- No results matching the current filters.
- API error.
- Unauthorized response, if applicable.

Make sure clearing filters restores the complete result list.

## 6. Tests

Add or update frontend tests covering at least:

- Initial results loading.
- Default sorting by date descending.
- Text search across athlete and test names.
- Filtering by athlete.
- Filtering by test.
- Filtering by date range.
- Filtering by result type.
- Combining multiple filters.
- Clearing filters.
- Historical results linked to inactive athletes or tests remain visible.
- Loading further parts, and returning to the same place of the list.
- Empty, loading and error states.

Follow the testing conventions already used in the project.

## 7. Documentation

Create a detailed use case document for **FE-RESULT-001 – View Results**.

First inspect the existing frontend use case documentation structure and follow its naming and formatting conventions.

Document:
- Purpose and scope.
- User interaction and table columns.
- Filtering and sorting behavior.
- Data loading strategy.
- API integration based on the actual backend implementation.
- UI states.
- Validation and error handling.
- Explicitly excluded functionality (Add, Edit and Delete workflows).

Update any existing frontend documentation or UC catalog if the project uses one.

## 8. Final report

After implementation, report:

1. What was implemented.
2. Files created or modified.
3. Which backend endpoint and response DTO were used.
4. How filtering and sorting work.
5. Tests executed and their results.
6. Any limitations or deviations from this specification.

Do not commit changes.

Keep the scope strictly limited to FE-RESULT-001.

## Implementation notes

**Status:** Implemented

The Results view is available at `/results`, as the first tab of **Testy** in the main navigation. It uses:

- `GET /api/results` for one part of the list;
- `GET /api/results/tests` for tests that coaches receive only through their results;
- `POST /api/athletes/search`, `POST /api/tests/search` and the accessible groups for the filters and forms.

The result response contains the test name and unit. Athlete names are joined by ID in the frontend. Results are not removed when the athlete or test is inactive.

The search and the group filter are always visible on a computer; the other filters are behind "Filtry (n)". A phone shows only the search. The table displays a heading with the date and test of each group, and the athlete, numeric value with the test unit, translated result type, and actions in its rows. Date-only values are formatted in the Polish locale; numeric values use Polish formatting with up to three fraction digits. On small screens, each group is one card.

The actions column has a visually blank header, matching the Tests and Athletes tables; its header retains an accessible name.

Edit and Delete are shown as disabled secondary buttons with accessible labels and explanatory tooltips because those workflows belong to later use cases. Loading, empty, no-match, retryable API error, unauthorized, and forbidden states are handled in the view.