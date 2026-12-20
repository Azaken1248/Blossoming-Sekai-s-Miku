# Changelog entries

Every pull request adds one file here, named after the change, such as `request-decided-once.md`. The next release
gathers them into [CHANGELOG.md](../CHANGELOG.md) and deletes them.

```markdown
bump: patch

### Fixed

- Approving the same request twice no longer adds a second extension.
```

- `bump` is the smallest version step the change needs:

  | Bump    | When                                                         |
  | ------- | ------------------------------------------------------------ |
  | `major` | Members, API callers or the server must change what they do  |
  | `minor` | Something new that works alongside what was there            |
  | `patch` | A fix, or an improvement that changes nothing for anyone     |
  | `none`  | Nothing to tell, such as tests. Write why on the lines below |

- Sections: `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`.
- Write what is different for somebody who uses or runs Miku, in a full sentence. The reason belongs in the commit.

Check it with `npm run changelog:check`.
