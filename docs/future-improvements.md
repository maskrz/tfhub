# Future improvements

Ideas that were left for later during the project review and the UI work (December 2026). Nothing here is approved: an item is discussed and its use case updated before work starts. Remove an item when it is done.

**Size:** S = small change, M = several files or a new endpoint, L = its own project.

## Suggested first

1. Testing sessions redesign, together with the small query for running sessions (2.1, 1.2).
2. Pagination (1.1), before the lists of results and trainings grow large.
3. Automatic backup of training photos (4.1), because a failed SD card would lose them.

## 1. Speed as data grows

| # | Improvement | Why | Size |
| --- | --- | --- | --- |
| 1.1 | **Pagination** of results, trainings, athletes and testing sessions | Every list is downloaded whole and filtered in the browser. See below. | L |
| 1.2 | **Small query for running testing sessions** | The main panel downloads every session with all participants and attempts only to find the one that is running. Return only the user's active sessions, without attempts. | S |
| 1.3 | **Lighter testing session list** | The list loads participants and attempts with separate queries for each session, so it will slow down first. The list needs only a summary. | M |
| 1.4 | **Small query for main panel trainings** | The panel downloads all planned trainings to show today's and overdue ones. Needed at the latest together with 1.1. | S |

### 1.1 Pagination

Adding a page number to a request is not enough, because the browser now does work that needs the full list:

- searching, filtering, sorting and the numbers beside them must move to the server;
- results are grouped by date and test, so a group must not be cut in half between two pages;
- selecting trainings for bulk actions now means "all visible trainings"; decide whether it should mean the page or the whole filtered list;
- forms use the full athlete list for choosing people, so they need a separate short list of names;
- the training calendar already loads one month at a time and can stay as it is.

Suggested order: results, trainings, testing sessions, athletes. Decide first: numbered pages or "Pokaż więcej", and how many rows per page.

## 2. Testing sessions

| # | Improvement | Why | Size |
| --- | --- | --- | --- |
| 2.1 | **Redesign of testing sessions** | Agreed as a separate topic. It should cover the rest of this table. | L |
| 2.2 | Sessions of a deactivated creator or one who is no longer a trainer | Nobody else can finish or delete them. | M |
| 2.3 | Change the order of participants and skip one | The server supports it, the page does not. | M |
| 2.4 | Start and end buttons in the page heading | "Zakończ sesję" is in the middle, under the table. | S |
| 2.5 | Clearer text: test and date as the heading, "Połącz matę" while the mat is not connected, "Próby: 0 z 3" on the athlete's card | The page now says "Gotowy?" without a mat. | S |

## 3. Screens

| # | Improvement | Why | Size |
| --- | --- | --- | --- |
| 3.1 | Completing a training on a phone: one athlete per card | Only one segment is visible at a time, and nothing suggests scrolling. | M |
| 3.2 | "Kolce" in the heading instead of "K" at each field | The meaning of "K" is explained only above the table. | S |
| 3.3 | Best results in the athlete's profile heading | The profile use case now excludes personal bests, so decide first what counts: tests, competitions, or both. | M |
| 3.4 | Number of athletes in the groups list, and deleting disabled when it is not possible | Now the user learns this only after trying. Needs new server data. | S |
| 3.5 | Weekly spreadsheet export on the backup page | It exists on the server, but the page neither shows nor starts it. | M |
| 3.6 | Only a way back when access is denied | "Spróbuj ponownie" cannot help there. | S |
| 3.7 | Touch targets of about 44 px for sorting links and switches | Some are only 17–32 px high. Measure again before the change. | S |

## 4. Data safety

| # | Improvement | Why | Size |
| --- | --- | --- | --- |
| 4.1 | **Automatic backup of training photos** | Only the database is copied automatically. Declined in December 2026; worth another look as photos accumulate. | M |
| 4.2 | Record which PZLA ID each result came from | If a wrong ID is cleared and the right one is added later, the other person's results stay. Needs one database column. Declined in December 2026. | M |
| 4.3 | A rule for a trainer removing all of their own athletes from an individual training | The trainer then loses access to that training. | S |

## 5. Public access

| # | Improvement | Why | Size |
| --- | --- | --- | --- |
| 5.1 | Cloudflare Tunnel for access from outside | The application is reachable only on the Raspberry Pi itself. Nginx must then pass on the visitor's real address; otherwise 20 failed logins could block everyone (`docs/deployment/architecture.md`). | M |

## 6. Code

These change nothing for users, so do them when working in the same place.

| # | Improvement | Size |
| --- | --- | --- |
| 6.1 | Use services instead of other modules' repositories, as `docs/backend/architecture.md` requires. Known places: `AthleteService`, `FreeTextTrainingService`, `TrainingCompletionService`, `TrainingCreationService`, `TrainingImportDraftService`, `TrainingImportProcessingStateService`, `ActiveSessionFilter`, `SecurityConfiguration` | L |
| 6.2 | Move the SQL out of `AuthController` | S |
| 6.3 | One error style: tests and testing sessions still use `ResponseStatusException` | M |
| 6.4 | A lint command for the frontend; none is configured | S |

## 7. Version management

| # | Improvement | Why | Size |
| --- | --- | --- | --- |
| 7.1 | **Start at 1.0.0 and update the version automatically with each deployment** | "v0.1.0" in the footer is typed into the code and never changes. The backend says `0.0.1-SNAPSHOT` and the frontend package `0.0.0`, so nothing shows which version is running. | M |

One possible design: Git tags such as `v1.0.0` are the only place that holds the version. `deploy.sh` finds the tag, passes it to both image builds, and the footer shows it with the short commit number. Decide first:

- who raises the number: `deploy.sh` raises the last part on every deployment and the owner chooses the larger steps, or the owner always names the version;
- whether the Raspberry Pi may push tags to GitHub, or tags are created on GitHub before the deployment;
- when 1.0.0 starts, for example after the testing sessions redesign;
- whether a list of changes for each version is wanted.
