data "grafana_oncall_user" "owner" {
  username = local.alerts.owner
}

resource "grafana_oncall_escalation_chain" "alerts" {
  for_each = local.alerts.levels

  name = each.value.name
}

resource "grafana_oncall_escalation" "owner" {
  for_each = local.alerts.levels

  escalation_chain_id = grafana_oncall_escalation_chain.alerts[each.key].id
  position            = 0
  type                = "notify_persons"
  persons_to_notify   = [data.grafana_oncall_user.owner.id]
  important           = each.value.important
}

resource "grafana_oncall_integration" "alerts" {
  for_each = local.alerts.levels

  name = each.value.name
  type = "grafana_alerting"

  default_route {
    escalation_chain_id = grafana_oncall_escalation_chain.alerts[each.key].id
  }
}

resource "grafana_contact_point" "alerts" {
  for_each = local.alerts.levels

  name = each.key

  oncall {
    url = sensitive(grafana_oncall_integration.alerts[each.key].link)
  }

  email {
    addresses = [data.aws_ssm_parameter.secret["ALERT_EMAIL"].value]
  }
}

resource "grafana_contact_point" "email" {
  name = "email"

  email {
    addresses = [data.aws_ssm_parameter.secret["ALERT_EMAIL"].value]
  }
}

resource "grafana_notification_policy" "main" {
  contact_point   = grafana_contact_point.alerts["quiet"].name
  group_by        = local.alerts.group_by
  repeat_interval = local.alerts.repeat_interval

  policy {
    contact_point = grafana_contact_point.alerts["wake"].name
    group_by      = local.alerts.group_by

    matcher {
      label = "severity"
      match = "="
      value = local.alerts.levels.wake.severity
    }
  }
}
