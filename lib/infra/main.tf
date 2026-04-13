# infrastructure/main.tf
# Newsletter pipeline: EventBridge cron → Orchestrator Lambda → Worker Lambdas (fan-out)

terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
}

variable "github_token"       { sensitive = true }
variable "github_org"         {}
variable "github_repo"        {}
variable "github_branch"      { default = "main" }
variable "anthropic_api_key"  { sensitive = true }
variable "perplexity_api_key" { sensitive = true }

locals {
  name_prefix = "eng-newsletter"
  # Runs every Monday at 09:00 UTC
  cron_schedule = "cron(0 9 ? * MON *)"
}

# ── IAM ──────────────────────────────────────────────────────────────────────

data "aws_iam_policy_document" "lambda_assume_role" {
  statement {
    actions = ["sts:AssumeRole"]
    principals { type = "Service"; identifiers = ["lambda.amazonaws.com"] }
  }
}

resource "aws_iam_role" "orchestrator" {
  name               = "${local.name_prefix}-orchestrator-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
}

resource "aws_iam_role" "worker" {
  name               = "${local.name_prefix}-worker-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json
}

# Orchestrator needs to invoke the worker Lambda
resource "aws_iam_role_policy" "orchestrator_invoke_worker" {
  role = aws_iam_role.orchestrator.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["lambda:InvokeFunction"]
      Resource = aws_lambda_function.worker.arn
    }]
  })
}

resource "aws_iam_role_policy_attachment" "orchestrator_logs" {
  role       = aws_iam_role.orchestrator.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy_attachment" "worker_logs" {
  role       = aws_iam_role.worker.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

# ── Lambda: Orchestrator ──────────────────────────────────────────────────────

resource "aws_lambda_function" "orchestrator" {
  function_name = "${local.name_prefix}-orchestrator"
  role          = aws_iam_role.orchestrator.arn
  runtime       = "nodejs20.x"
  handler       = "lambda.orchestratorHandler"
  filename      = "../../dist/lambda.zip"
  timeout       = 60   # Just needs to dispatch fan-out, no heavy work
  memory_size   = 256

  environment {
    variables = {
      WORKER_LAMBDA_ARN = aws_lambda_function.worker.arn
    }
  }
}

# ── Lambda: Worker ────────────────────────────────────────────────────────────

resource "aws_lambda_function" "worker" {
  function_name = "${local.name_prefix}-worker"
  role          = aws_iam_role.worker.arn
  runtime       = "nodejs20.x"
  handler       = "lambda.workerHandler"
  filename      = "../../dist/lambda.zip"
  timeout       = 300  # 5 min — Perplexity + Claude + GitHub can be slow
  memory_size   = 512

  environment {
    variables = {
      ANTHROPIC_API_KEY  = var.anthropic_api_key
      PERPLEXITY_API_KEY = var.perplexity_api_key
      GITHUB_ORG         = var.github_org
      GITHUB_REPO        = var.github_repo
      GITHUB_BRANCH      = var.github_branch
      GITHUB_TOKEN       = var.github_token
    }
  }
}

# ── EventBridge Cron ──────────────────────────────────────────────────────────

resource "aws_cloudwatch_event_rule" "weekly_trigger" {
  name                = "${local.name_prefix}-weekly"
  description         = "Triggers newsletter generation every Monday at 09:00 UTC"
  schedule_expression = local.cron_schedule
}

resource "aws_cloudwatch_event_target" "orchestrator_target" {
  rule      = aws_cloudwatch_event_rule.weekly_trigger.name
  target_id = "OrchestratorLambda"
  arn       = aws_lambda_function.orchestrator.arn
}

resource "aws_lambda_permission" "allow_eventbridge" {
  statement_id  = "AllowEventBridgeInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.orchestrator.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.weekly_trigger.arn
}

# ── Outputs ───────────────────────────────────────────────────────────────────

output "orchestrator_arn" { value = aws_lambda_function.orchestrator.arn }
output "worker_arn"       { value = aws_lambda_function.worker.arn }
