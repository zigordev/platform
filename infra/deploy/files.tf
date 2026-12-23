locals {
  files_statements = [
    for statement in [
      {
        Sid      = "ListTheFilesOfEachProductThatHasThem"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = local.files_arn
        Condition = {
          StringLike = {
            "s3:prefix" = [for name in local.files_targets : "${name}/*"]
          }
        }
      },
      {
        Sid      = "ReadTheFilesOfEachProductThatHasThem"
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = [for name in local.files_targets : "${local.files_arn}/${name}/*"]
      },
    ] : statement if length(local.files_targets) > 0
  ]
}

resource "aws_s3_bucket" "files" {
  bucket        = local.files_bucket
  force_destroy = false
}

resource "aws_s3_bucket_ownership_controls" "files" {
  bucket = aws_s3_bucket.files.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "files" {
  bucket                  = aws_s3_bucket.files.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "files" {
  bucket = aws_s3_bucket.files.id

  versioning_configuration {
    status = "Disabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "files" {
  bucket = aws_s3_bucket.files.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "files" {
  bucket = aws_s3_bucket.files.id

  rule {
    id     = "abort-incomplete-uploads"
    status = "Enabled"

    filter {}

    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}

resource "aws_s3_bucket_policy" "files" {
  bucket = aws_s3_bucket.files.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "DenyWithoutTls"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [local.files_arn, "${local.files_arn}/*"]
        Condition = {
          Bool = {
            "aws:SecureTransport" = "false"
          }
        }
      },
    ]
  })

  depends_on = [aws_s3_bucket_public_access_block.files]
}
