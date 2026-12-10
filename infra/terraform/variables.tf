variable "name" {
  description = "Prefix for every resource."
  type        = string
  default     = "secure-healthcare-api"
}

variable "environment" {
  description = "Environment name (staging, production)."
  type        = string
}

variable "region" {
  description = "AWS region. sa-east-1 keeps health data in Brazil (LGPD)."
  type        = string
  default     = "sa-east-1"
}

variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "availability_zones" {
  description = "Two or more AZs for high availability."
  type        = list(string)
  default     = ["sa-east-1a", "sa-east-1b"]

  validation {
    condition     = length(var.availability_zones) >= 2
    error_message = "Use at least two availability zones."
  }
}

variable "single_nat_gateway" {
  description = "One NAT for all AZs (cheaper) instead of one per AZ (resilient)."
  type        = bool
  default     = true
}

variable "certificate_arn" {
  description = "ACM certificate for the public HTTPS listener."
  type        = string
}

variable "container_image" {
  description = "Image to deploy, pinned by digest, e.g. <account>.dkr.ecr.sa-east-1.amazonaws.com/secure-healthcare-api@sha256:..."
  type        = string
}

variable "desired_count" {
  type    = number
  default = 2
}

variable "jwt_issuer" {
  type = string
}

variable "jwt_audience" {
  type    = string
  default = "secure-healthcare-api"
}

variable "jwt_jwks_url" {
  type = string
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "db_multi_az" {
  type    = bool
  default = true
}

variable "deletion_protection" {
  description = "Protects the database from accidental destroy. Keep true outside sandboxes."
  type        = bool
  default     = true
}

variable "waf_rate_limit_per_5min" {
  description = "Requests allowed per client IP in a 5-minute window before WAF blocks."
  type        = number
  default     = 2000
}

variable "alarm_email" {
  description = "Optional e-mail for CloudWatch alarm notifications."
  type        = string
  default     = ""
}
