import {
  for_each = var.adopt_existing ? toset(["cv"]) : toset([])
  to       = github_repository.repo[each.key]
  id       = each.key
}
