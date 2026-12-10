data "aws_caller_identity" "current" {}

# One customer-managed key for this workload's data at rest: database, secrets, logs, images.
resource "aws_kms_key" "phi" {
  description             = "${var.name}-${var.environment} PHI at rest"
  enable_key_rotation     = true
  deletion_window_in_days = 30

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AccountAdministration"
        Effect    = "Allow"
        Principal = { AWS = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root" }
        Action    = "kms:*"
        Resource  = "*"
      },
      {
        Sid       = "CloudWatchLogs"
        Effect    = "Allow"
        Principal = { Service = "logs.${var.region}.amazonaws.com" }
        Action    = ["kms:Encrypt*", "kms:Decrypt*", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:Describe*"]
        Resource  = "*"
        Condition = {
          ArnLike = {
            "kms:EncryptionContext:aws:logs:arn" = "arn:aws:logs:${var.region}:${data.aws_caller_identity.current.account_id}:log-group:*"
          }
        }
      },
      {
        Sid       = "CloudWatchAlarmsToEncryptedSns"
        Effect    = "Allow"
        Principal = { Service = "cloudwatch.amazonaws.com" }
        Action    = ["kms:Decrypt", "kms:GenerateDataKey*"]
        Resource  = "*"
      },
    ]
  })
}

resource "aws_kms_alias" "phi" {
  name          = "alias/${var.name}-${var.environment}-phi"
  target_key_id = aws_kms_key.phi.key_id
}

# Application keys (PHI_ENCRYPTION_KEYS, BLIND_INDEX_KEY, HMAC_CLIENTS).
# The secret *value* is set out of band (CLI or console), so it never lands in the Terraform state:
#   aws secretsmanager put-secret-value --secret-id <arn> --secret-string file://app-keys.json
resource "aws_secretsmanager_secret" "app_keys" {
  name                    = "${var.name}/${var.environment}/app-keys"
  kms_key_id              = aws_kms_key.phi.arn
  recovery_window_in_days = 30
}
