variable "adopt_existing" {
  type        = bool
  default     = true
  description = "Whether a plan takes over each repo of the list that GitHub holds and the state does not know. Only the tests switch it off, because OpenTofu's stand-in providers cannot import"
}
