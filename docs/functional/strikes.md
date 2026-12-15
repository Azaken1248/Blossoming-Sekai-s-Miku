# Strikes

A strike marks a missed deadline. A member has 0 to 3.

| How                         | Who                                           | Effect                    | Audit row         |
| --------------------------- | --------------------------------------------- | ------------------------- | ----------------- |
| A task misses its deadline  | The scheduler                                 | +1, once per task         | `strike.added`    |
| `/strike add` or the API    | Managers, owners, programs with a `write` key | +1, with a reason         | `strike.added`    |
| `/strike remove` or the API | Managers, owners, programs with a `write` key | −1                        | `strike.removed`  |
| A submission is approved    | An owner                                      | −1, if the member has any | `strike.forgiven` |

- A strike that cannot move (adding at 3, removing at 0) changes nothing and writes no audit row.
- At 3 strikes the member's crew roles are removed from them in Discord (every work role except Bot Dev), they get a
  direct message and the log channel is told. The removal is written as `member.demoted`, with the roles removed.
- Removing strikes later does not give roles back; an owner does that by hand.
- Someone who was never onboarded cannot get a strike; a deboarded member still can.
- `/strike list` shows every member with strikes, most first.
