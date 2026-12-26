# Profiles and cards

## Profiles

- `/profile` shows a member's status, strikes, task totals, crew roles and notable works. It is for the crew.
- The website shows the same profile. Each member chooses whether theirs is public with `/visibility` or on the
  website. Profiles start private.
- When reads are gated (`READ_ACCESS=gated`), a private profile is visible only to its member and to staff. See
  [Access](../security/access.md).
- The reasons given for a hiatus, an extension or a strike are shown only to the member and to staff, also on a public
  profile.
- Deboarded members keep their profile and history, marked deboarded with their farewell message.

## ID cards

`/card` and `GET /api/v1/users/{discordId}/card.png` draw the same card: name, avatar, flair, status, strikes, Miku's
quote, server roles, the top three work roles, tasks done and the join date.

- Cards are kept by a hash of what they show (up to 200) and avatars for 10 minutes, so a repeat costs nothing. The
  API sends an `ETag` and answers `304` when nothing changed.
- Avatars come only from Discord's CDN, with a 3 second limit. A failed one is not tried again for a minute; the card
  then shows the member's initials.
- Each process draws at most 2 cards at once with up to 32 waiting. Past that the API answers `503` with
  `Retry-After: 1` and a placeholder picture.
- A private profile's card and share link show a plain "private profile" picture and page, so link previews never
  leak details. Inside Discord, privacy does not apply to `/card`.

## Share links

`GET /api/v1/users/{discordId}/share` is a link-preview page with the card that sends people on to the website
profile.
