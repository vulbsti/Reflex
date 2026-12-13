# Reflex

Game with real time stuff.

## Workflow

`main` is the synced branch. All changes land through pull requests:

```bash
git fetch origin
git worktree add .worktrees/<name> -b <branch> origin/main
# commit in the worktree, push the branch, open a PR against main
```
