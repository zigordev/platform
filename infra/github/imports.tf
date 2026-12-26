import {
  for_each = var.adopt_existing ? toset(keys(local.repos)) : toset([])
  to       = github_repository.repo[each.key]
  id       = each.key
}
