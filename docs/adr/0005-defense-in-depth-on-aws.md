# ADR 0005: Defense in depth on AWS

- Status: accepted
- Date: 2026-12

## Decision (infra/terraform)

| Layer     | Control                                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Edge      | AWS WAF (IP reputation, common, known bad inputs, SQLi) + per-IP rate rule; TLS 1.2/1.3 only; HTTP → HTTPS; invalid headers dropped                                                        |
| Network   | Three subnet tiers; tasks without public IPs; database subnets without internet route; security groups chained ALB → app → DB; VPC endpoints for AWS APIs; rejected flows logged           |
| Compute   | Fargate, read-only root filesystem, non-root user, all Linux capabilities dropped, image by digest from an immutable, scanned ECR repository                                               |
| Secrets   | Secrets Manager injected by ECS at start; values set out of band so they never reach the Terraform state; RDS master password managed and rotated by RDS                                   |
| Data      | RDS encrypted with a customer-managed KMS key (rotation on), TLS enforced (`rds.force_ssl`), Multi-AZ, 14-day backups, deletion protection; application-level encryption on top (ADR 0002) |
| Identity  | Execution role limited to two secrets and one key; task role with no permissions                                                                                                           |
| Detection | Encrypted log groups (1-year retention), alarms for 5xx, unhealthy targets and WAF blocks                                                                                                  |
| Region    | `sa-east-1` by default, keeping data in Brazil                                                                                                                                             |

## Consequences

- The application also rate-limits and validates input: if one layer is misconfigured, the
  next one still holds.
- Cost-sensitive defaults (single NAT gateway) are variables, documented in the module.
