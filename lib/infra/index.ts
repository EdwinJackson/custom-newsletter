// infrastructure/index.ts
// Newsletter pipeline: EventBridge cron → Orchestrator Lambda → Worker Lambdas (fan-out)

import * as pulumi from "@pulumi/pulumi";
import * as aws from "@pulumi/aws";

// ── Config ────────────────────────────────────────────────────────────────────
const config = new pulumi.Config();
const githubToken      = config.requireSecret("githubToken");
const githubOrg        = config.require("githubOrg");
const githubRepo       = config.require("githubRepo");
const githubBranch     = config.get("githubBranch") ?? "main";
const anthropicApiKey  = config.requireSecret("anthropicApiKey");
const perplexityApiKey = config.requireSecret("perplexityApiKey");

// ── Locals ────────────────────────────────────────────────────────────────────
const namePrefix   = "eng-newsletter";
const cronSchedule = "cron(0 9 ? * MON *)"; // Every Monday at 09:00 UTC

// ── IAM ───────────────────────────────────────────────────────────────────────
const lambdaAssumeRolePolicy = JSON.stringify({
  Version: "2012-10-17",
  Statement: [{
    Effect:    "Allow",
    Action:    "sts:AssumeRole",
    Principal: { Service: "lambda.amazonaws.com" },
  }],
});

const orchestratorRole = new aws.iam.Role("orchestrator", {
  name:             `${namePrefix}-orchestrator-role`,
  assumeRolePolicy: lambdaAssumeRolePolicy,
});

const workerRole = new aws.iam.Role("worker", {
  name:             `${namePrefix}-worker-role`,
  assumeRolePolicy: lambdaAssumeRolePolicy,
});

// ── Lambda: Worker (declared first — orchestrator references its ARN) ─────────
const workerLambda = new aws.lambda.Function("worker", {
  functionName: `${namePrefix}-worker`,
  role:         workerRole.arn,
  runtime:      aws.lambda.Runtime.NodeJS20dX,
  handler:      "lambda.workerHandler",
  code:         new pulumi.asset.FileArchive("../../dist/lambda.zip"),
  timeout:      300, // 5 min — Perplexity + Claude + GitHub can be slow
  memorySize:   512,
  environment: {
    variables: {
      ANTHROPIC_API_KEY:  anthropicApiKey,
      PERPLEXITY_API_KEY: perplexityApiKey,
      GITHUB_ORG:         githubOrg,
      GITHUB_REPO:        githubRepo,
      GITHUB_BRANCH:      githubBranch,
      GITHUB_TOKEN:       githubToken,
    },
  },
});

// ── Lambda: Orchestrator ──────────────────────────────────────────────────────
const orchestratorLambda = new aws.lambda.Function("orchestrator", {
  functionName: `${namePrefix}-orchestrator`,
  role:         orchestratorRole.arn,
  runtime:      aws.lambda.Runtime.NodeJS20dX,
  handler:      "lambda.orchestratorHandler",
  code:         new pulumi.asset.FileArchive("../../dist/lambda.zip"),
  timeout:      60, // Just needs to dispatch fan-out, no heavy work
  memorySize:   256,
  environment: {
    variables: {
      WORKER_LAMBDA_ARN: workerLambda.arn,
    },
  },
});

// ── IAM Policies ──────────────────────────────────────────────────────────────

// Orchestrator needs to invoke the worker Lambda
new aws.iam.RolePolicy("orchestratorInvokeWorker", {
  role:   orchestratorRole.id,
  policy: workerLambda.arn.apply(arn => JSON.stringify({
    Version: "2012-10-17",
    Statement: [{
      Effect:   "Allow",
      Action:   ["lambda:InvokeFunction"],
      Resource: arn,
    }],
  })),
});

new aws.iam.RolePolicyAttachment("orchestratorLogs", {
  role:      orchestratorRole.name,
  policyArn: "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole",
});

new aws.iam.RolePolicyAttachment("workerLogs", {
  role:      workerRole.name,
  policyArn: "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole",
});

// ── EventBridge Cron ──────────────────────────────────────────────────────────
const weeklyTrigger = new aws.cloudwatch.EventRule("weeklyTrigger", {
  name:               `${namePrefix}-weekly`,
  description:        "Triggers newsletter generation every Monday at 09:00 UTC",
  scheduleExpression: cronSchedule,
});

new aws.cloudwatch.EventTarget("orchestratorTarget", {
  rule:     weeklyTrigger.name,
  targetId: "OrchestratorLambda",
  arn:      orchestratorLambda.arn,
});

new aws.lambda.Permission("allowEventBridge", {
  statementId: "AllowEventBridgeInvoke",
  action:      "lambda:InvokeFunction",
  function:    orchestratorLambda.functionName,
  principal:   "events.amazonaws.com",
  sourceArn:   weeklyTrigger.arn,
});

// ── Outputs ───────────────────────────────────────────────────────────────────
export const orchestratorArn = orchestratorLambda.arn;
export const workerArn       = workerLambda.arn;
