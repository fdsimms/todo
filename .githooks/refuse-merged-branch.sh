# Refuse a push that adds commits to a branch whose pull request already
# merged. Those commits never reach the default branch: the PR is closed and
# nothing will merge them again, and they sit on a branch nobody looks at. It
# kept happening even with a written rule ("check whether it merged before
# pushing"), so this checks it instead.
#
# The test: the branch's tip on the remote is already contained in the default
# branch. PRs here merge with a merge commit, so that is true exactly when the
# branch's work has landed. A squash merge would not show up this way.
#
# Fails open: offline, a shallow clone missing the commit, or a brand new
# branch all skip the check rather than block the push.
#
# Pushing anyway is right when the commits are going into a NEW pull request
# (the branch restarted from the latest default branch, say):
#   PUSH_AFTER_MERGE=1 git push ...
# and then open that new PR.
refuse_merged_branch() {
  default_branch=$1
  zero=0000000000000000000000000000000000000000
  fetched=
  while read -r _local_ref local_sha remote_ref remote_sha; do
    branch=${remote_ref#refs/heads/}
    [ "$branch" = "$default_branch" ] && continue
    [ "$remote_sha" = "$zero" ] && continue   # a new branch on the remote
    [ "$local_sha" = "$zero" ] && continue    # deleting the branch
    [ "$local_sha" = "$remote_sha" ] && continue
    if [ -z "$fetched" ]; then
      git fetch --quiet origin "$default_branch" 2>/dev/null || return 0
      fetched=1
    fi
    git merge-base --is-ancestor "$remote_sha" "origin/$default_branch" 2>/dev/null || continue
    if [ -n "$PUSH_AFTER_MERGE" ]; then
      echo "pre-push: $branch already merged into $default_branch. Pushing anyway"
      echo "  (PUSH_AFTER_MERGE is set). Open a new pull request for these commits."
      continue
    fi
    echo
    echo "pre-push: the pull request for $branch already merged into $default_branch."
    echo "  Commits pushed to it now will never reach $default_branch."
    echo
    echo "  Put them on a branch cut from the latest $default_branch and open a new PR:"
    echo "    git fetch origin $default_branch && git rebase origin/$default_branch"
    echo "  then push with PUSH_AFTER_MERGE=1 set, and open the new PR."
    echo
    return 1
  done
  return 0
}
