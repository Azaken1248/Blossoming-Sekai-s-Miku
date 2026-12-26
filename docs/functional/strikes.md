# Strikes

A strike marks a missed deadline. A member has 0 to 3.

| How                         | Who                                           | Effect                    | Audit row         |
| --------------------------- | --------------------------------------------- | ------------------------- | ----------------- |
| A task misses its deadline  | The scheduler                                 | +1, once per task         | `strike.added`    |
| `/strike add` or the API    | Managers, owners, programs with a `write` key | +1, with a reason         | `strike.added`    |
| `/strike remove` or the API | Managers, owners, programs with a `write` key | −1                        | `strike.removed`  |
| A submission is approved    | An owner                                      | −1, if the member has any | `strike.forgiven` |

- A strike that cannot move (adding at 3, removing at 0) changes nothing and writes no audit row. The reply says so, and
  the log channel gets no line. A deadline missed at 3 strikes is still announced, as "No strike added".
- At 3 strikes the member's crew roles are removed from them in Discord (every work role except Bot Dev), they get a
  direct message and the log channel is told. The removal is written as `member.demoted`, with the roles removed.
- When Discord refuses to remove the roles, the log channel is told once, without a ping. After a missed deadline the
  scheduler tries again every hour, unless the member is back below 3 strikes by then. After `/strike add` nothing is
  tried by itself: the reply says so, and running `/strike add` again tries again without adding a strike.
- Removing strikes later does not give roles back; an owner does that by hand.
- Someone who was never onboarded cannot get a strike; a deboarded member still can.
- `/strike list` shows every member with strikes, most first.
