# Checklist: testing sessions with the real mat

**Resolved:** accepted by the owner on 31.12.2026. Repeat it after changes to the mat's firmware or its connection.

Use a phone with Chrome over HTTPS, a CMJ test, two people and a separate session that can be deleted afterwards.

## Normal use

- [ ] **Połącz matę** opens the browser's list and connects. The status is "Mata połączona", without "(symulacja)".
- [ ] **Gotowy?** changes to "Można skakać" and the green LED turns on.
- [ ] After a jump, the result appears by itself. **Akceptuj** adds it to the attempts.
- [ ] **Odrzuć** and then **Przywróć** on an attempt changes the best result.
- [ ] **Następny zawodnik** selects the next person and the mat is ready for them.
- [ ] The phone's screen stays on for longer than its normal timeout.
- [ ] Drop Jump and Pogo (10 jumps) also give a result.

## Problems

- [ ] **Anuluj pomiar** while the mat waits: the attempt is shown as "anulowana" and the next one can start.
- [ ] Walk out of range while the mat waits, come back, **Połącz ponownie**, then jump: the result arrives.
- [ ] Jump while disconnected, then **Połącz ponownie**: the result arrives.
- [ ] Reload the page after a jump and before the decision: the result is still there. The mat must be chosen from the list again.
- [ ] Turn the mat off while it waits: **Anuluj próbę** closes the attempt.
- [ ] A second trainer of the same group opens the session and sees the saved attempts.

## End

- [ ] The dialog of **Zakończ sesję** lists the right results, and they appear in **Wyniki**.
- [ ] **Nowa sesja z tymi zawodnikami** opens with the same people and the mat is still connected.
- [ ] Delete the trial sessions. This also deletes their results.
