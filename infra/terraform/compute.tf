resource "aws_ecr_repository" "app" {
  name                 = var.name
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  encryption_configuration {
    encryption_type = "KMS"
    kms_key         = aws_kms_key.phi.arn
  }
}

resource "aws_ecs_cluster" "this" {
  name = "${var.name}-${var.environment}"

  setting {
    name  = "containerInsights"
    value = "enhanced"
  }
}

locals {
  secret_arn = aws_secretsmanager_secret.app_keys.arn
  db_secret  = aws_db_instance.this.master_user_secret[0].secret_arn
}

resource "aws_ecs_task_definition" "app" {
  family                   = "${var.name}-${var.environment}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode([
    {
      name                   = "api"
      image                  = var.container_image
      essential              = true
      readonlyRootFilesystem = true
      user                   = "node"
      portMappings           = [{ containerPort = 3000, protocol = "tcp" }]
      linuxParameters        = { capabilities = { drop = ["ALL"] } }

      environment = [
        { name = "PORT", value = "3000" },
        { name = "TRUST_PROXY", value = "true" },
        { name = "PGHOST", value = aws_db_instance.this.address },
        { name = "PGDATABASE", value = aws_db_instance.this.db_name },
        { name = "DATABASE_SSL", value = "true" },
        { name = "JWT_ISSUER", value = var.jwt_issuer },
        { name = "JWT_AUDIENCE", value = var.jwt_audience },
        { name = "JWT_JWKS_URL", value = var.jwt_jwks_url },
      ]

      # Injected by ECS at start-up; never stored in the task definition or the image.
      secrets = [
        { name = "PGUSER", valueFrom = "${local.db_secret}:username::" },
        { name = "PGPASSWORD", valueFrom = "${local.db_secret}:password::" },
        { name = "PHI_ENCRYPTION_KEYS", valueFrom = "${local.secret_arn}:PHI_ENCRYPTION_KEYS::" },
        { name = "PHI_ACTIVE_KEY_VERSION", valueFrom = "${local.secret_arn}:PHI_ACTIVE_KEY_VERSION::" },
        { name = "BLIND_INDEX_KEY", valueFrom = "${local.secret_arn}:BLIND_INDEX_KEY::" },
        { name = "HMAC_CLIENTS", valueFrom = "${local.secret_arn}:HMAC_CLIENTS::" },
      ]

      healthCheck = {
        command  = ["CMD-SHELL", "wget -qO- http://127.0.0.1:3000/health || exit 1"]
        interval = 15
        retries  = 3
        timeout  = 5
      }

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.app.name
          awslogs-region        = var.region
          awslogs-stream-prefix = "api"
        }
      }
    }
  ])
}

resource "aws_ecs_service" "app" {
  name            = "api"
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = var.desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.app.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.app.arn
    container_name   = "api"
    container_port   = 3000
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  depends_on = [aws_lb_listener.https]
}

resource "aws_appautoscaling_target" "app" {
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.this.name}/${aws_ecs_service.app.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.desired_count
  max_capacity       = var.desired_count * 4
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "cpu-target"
  service_namespace  = aws_appautoscaling_target.app.service_namespace
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  policy_type        = "TargetTrackingScaling"

  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
