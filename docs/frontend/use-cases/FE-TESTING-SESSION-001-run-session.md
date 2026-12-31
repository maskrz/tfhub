# FE-TESTING-SESSION-001 – Create and run a testing session

**Status:** Implemented

The rules are in [Testing Sessions with Contact Mat](../../backend/testing-sessions-design.md). This document describes the screens.

## Pages

| Page | Who | Content |
| --- | --- | --- |
| `/testing-sessions` | ADMIN, COACH | List with search, filters and sorting. **Dodaj sesję** only for COACH. |
| `/testing-sessions/new` | COACH | Date, test, groups, people. `?from=<id>` starts with the people of another session and names those who can no longer be added. |
| `/testing-sessions/:id` | ADMIN, COACH | Running a session, or its results. |

## List

The list works like the trainings list (FE-TRAINING-001, section 6.2): 25 sessions with **Pokaż więcej**, `Pokazano X z Y`, searching, filters and sorting on the server, and returning from a session to the same place.

## Creating

- The groups come first: only their athletes can be chosen, and **Zaznacz całą grupę** selects all of them. A coach of one group has it chosen already.
- **Rozpocznij** saves and starts the session. **Zapisz na później** leaves it in preparation.
- If starting fails after saving, the saved session opens and can be started there.
- Leaving with unsaved changes asks for confirmation.

## Running

1. The heading shows the test, date and status. Next to it are the mat status and **Zakończ sesję**, or **Rozpocznij sesję** in preparation.
2. The large card shows the current person, **Próby: n**, the best result so far and one main button: **Połącz matę**, then **Gotowy?**.
3. After a measurement, the coach chooses **Akceptuj** or **Odrzuć**. The person's attempts are listed below, where a decision can be changed.
4. **Następny zawodnik** finishes the person and selects the next one. Without an accepted attempt the button is **Pomiń zawodnika**.
5. The queue below selects anyone. Its menu contains **Przesuń wyżej**, **Przesuń niżej**, **Pomiń** or **Przywróć do kolejki**, and **Usuń z sesji** for people without attempts.
6. **Zakończ sesję** shows what will be saved before the coach confirms.

Another trainer of the same groups can continue the session. After a conflict, and when the page becomes visible again, its current state is loaded.

Administrators have **Zmień prowadzącego**, which gives the session to another active trainer.

An ended session shows only the results table and **Nowa sesja z tymi zawodnikami**. People who cannot manage the session see the queue and the results without actions.

## Acceptance criteria

- [ ] An attempt that is still open blocks the next attempt, changing the person's status and ending the session.
- [ ] No planned number of attempts is shown or required.
- [ ] The page works on a phone without horizontal scrolling.
