output "alb_dns_name" {
  description = "Point your DNS record (CNAME/alias) here."
  value       = aws_lb.this.dns_name
}

output "ecr_repository_url" {
  value = aws_ecr_repository.app.repository_url
}

output "app_keys_secret_arn" {
  description = "Populate this secret with the application keys before the first deploy."
  value       = aws_secretsmanager_secret.app_keys.arn
}

output "database_endpoint" {
  value = aws_db_instance.this.address
}
