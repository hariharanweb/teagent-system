import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { HttpLambdaAuthorizer, HttpLambdaResponseType } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import type { Construct } from 'constructs';
import type { EnvConfig } from '../config/env.js';
import { backendHandlerEntry } from '../config/paths.js';
import { LambdaNodeFn } from '../constructs/lambda-node-fn.js';

export interface ApiStackProps extends StackProps {
  envConfig: EnvConfig;
  profilesTable: dynamodb.TableV2;
  /**
   * CloudFront's domain isn't known until FrontendStack deploys, which itself needs the API
   * URL baked into the frontend build first — a circular dependency. Auth here is a bearer JWT
   * attached by JS (not a cookie), so it isn't CSRF-exploitable via cross-origin form/script
   * submission the way cookie auth would be; allowing any origin avoids the ordering problem
   * without a meaningful security cost for this app. Tighten to the real origin once a custom
   * domain is set (see plan's "Custom Domain" decision).
   */
  frontendOrigin: string;
}

export class ApiStack extends Stack {
  public readonly httpApi: apigwv2.HttpApi;
  public readonly uploadsBucket: s3.Bucket;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const { envConfig, profilesTable, frontendOrigin } = props;

    // --- Transient uploads bucket: staging only, 1-day lifecycle expiry (plan: local-file-only
    // persistence means nothing chapter-related lives here beyond the extraction round trip). ---
    this.uploadsBucket = new s3.Bucket(this, 'UploadsBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      lifecycleRules: [{ expiration: Duration.days(envConfig.uploadsLifecycleDays) }],
      cors: [
        {
          allowedMethods: [s3.HttpMethods.PUT],
          allowedOrigins: [frontendOrigin, 'http://localhost:5173'],
          allowedHeaders: ['*'],
        },
      ],
    });

    const ssmParamArn = (name: string) =>
      `arn:aws:ssm:${this.region}:${this.account}:parameter/teagent/${envConfig.envName}/${name}`;

    const commonEnv = { APP_ENV: envConfig.envName, FRONTEND_ORIGIN: frontendOrigin };

    // --- Lambda authorizer: shared JWT verification for all protected routes. ---
    const authorizerFn = new LambdaNodeFn(this, 'AuthorizerFn', {
      entry: backendHandlerEntry('handlers/authorizer.ts'),
      environment: commonEnv,
      memoryMb: 256,
      timeoutSeconds: 5,
    });
    authorizerFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [ssmParamArn('jwt-signing-secret')],
      }),
    );

    const authorizer = new HttpLambdaAuthorizer('JwtAuthorizer', authorizerFn, {
      responseTypes: [HttpLambdaResponseType.SIMPLE],
      resultsCacheTtl: Duration.seconds(0), // JWT exp already bounds session length; no extra caching complexity
    });

    // --- Handlers ---
    const healthFn = new LambdaNodeFn(this, 'HealthFn', {
      entry: backendHandlerEntry('handlers/health.ts'),
      environment: commonEnv,
    });

    const loginFn = new LambdaNodeFn(this, 'LoginFn', {
      entry: backendHandlerEntry('handlers/auth/login.ts'),
      environment: { ...commonEnv, PROFILES_TABLE_NAME: profilesTable.tableName },
      memoryMb: 256,
      timeoutSeconds: 10,
    });
    profilesTable.grantReadWriteData(loginFn); // read (find by username) + write (touchLastLogin)
    loginFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [ssmParamArn('jwt-signing-secret')],
      }),
    );

    const familyProfilesFn = new LambdaNodeFn(this, 'FamilyProfilesFn', {
      entry: backendHandlerEntry('handlers/auth/familyProfiles.ts'),
      environment: { ...commonEnv, PROFILES_TABLE_NAME: profilesTable.tableName },
      memoryMb: 256,
      timeoutSeconds: 10,
    });
    profilesTable.grantReadData(familyProfilesFn);

    const presignFn = new LambdaNodeFn(this, 'PresignFn', {
      entry: backendHandlerEntry('handlers/uploads/presign.ts'),
      environment: { ...commonEnv, UPLOADS_BUCKET_NAME: this.uploadsBucket.bucketName },
      memoryMb: 256,
      timeoutSeconds: 10,
    });
    this.uploadsBucket.grantPut(presignFn);

    const extractFn = new LambdaNodeFn(this, 'ExtractFn', {
      entry: backendHandlerEntry('handlers/chapters/extract.ts'),
      environment: {
        ...commonEnv,
        UPLOADS_BUCKET_NAME: this.uploadsBucket.bucketName,
        PROFILES_TABLE_NAME: profilesTable.tableName,
        DAILY_EXTRACT_CAP: String(envConfig.dailyExtractCap),
      },
      memoryMb: 1024,
      timeoutSeconds: 120, // dense pages take ~35s; served via Function URL, so no 30s API Gateway cap
    });
    this.uploadsBucket.grantRead(extractFn);
    profilesTable.grantReadWriteData(extractFn); // usage counter
    extractFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [ssmParamArn('openai-api-key')],
      }),
    );

    const chatAskFn = new LambdaNodeFn(this, 'ChatAskFn', {
      entry: backendHandlerEntry('handlers/chat/ask.ts'),
      environment: {
        ...commonEnv,
        PROFILES_TABLE_NAME: profilesTable.tableName,
        DAILY_CHAT_CAP: String(envConfig.dailyChatCap),
      },
      memoryMb: 512,
      timeoutSeconds: 20,
    });
    profilesTable.grantReadWriteData(chatAskFn); // usage counter only — no lesson content stored
    chatAskFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [ssmParamArn('openai-api-key')],
      }),
    );

    const lessonPlanFn = new LambdaNodeFn(this, 'LessonPlanFn', {
      entry: backendHandlerEntry('handlers/chapters/lessonPlan.ts'),
      environment: {
        ...commonEnv,
        PROFILES_TABLE_NAME: profilesTable.tableName,
        DAILY_LESSON_PLAN_CAP: String(envConfig.dailyLessonPlanCap),
      },
      memoryMb: 512,
      timeoutSeconds: 20,
    });
    profilesTable.grantReadWriteData(lessonPlanFn); // usage counter only — no lesson content stored
    lessonPlanFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [ssmParamArn('openai-api-key')],
      }),
    );

    const translateFn = new LambdaNodeFn(this, 'TranslateFn', {
      entry: backendHandlerEntry('handlers/chapters/translate.ts'),
      environment: {
        ...commonEnv,
        PROFILES_TABLE_NAME: profilesTable.tableName,
        // One translate per extracted page, so it shares the extract cap.
        DAILY_TRANSLATE_CAP: String(envConfig.dailyExtractCap),
      },
      memoryMb: 512,
      timeoutSeconds: 90, // Function URL; room for a slow reasoning model plus the repair retry
    });
    profilesTable.grantReadWriteData(translateFn); // usage counter only
    translateFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [ssmParamArn('openai-api-key')],
      }),
    );

    const narrateFn = new LambdaNodeFn(this, 'NarrateFn', {
      entry: backendHandlerEntry('handlers/chapters/narrate.ts'),
      environment: {
        ...commonEnv,
        PROFILES_TABLE_NAME: profilesTable.tableName,
        DAILY_NARRATION_CAP: String(envConfig.dailyNarrationCap),
      },
      memoryMb: 512,
      timeoutSeconds: 90, // one page of per-line TTS calls; Function URL, so no 30s cap
    });
    profilesTable.grantReadWriteData(narrateFn); // usage counter only — audio is never stored
    narrateFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [ssmParamArn('openai-api-key')],
      }),
    );

    // Glossary is generated on demand (Glossary tab), one request per page; a few seconds with the
    // cheap text model, so it stays behind API Gateway.
    const glossaryFn = new LambdaNodeFn(this, 'GlossaryFn', {
      entry: backendHandlerEntry('handlers/chapters/glossary.ts'),
      environment: {
        ...commonEnv,
        PROFILES_TABLE_NAME: profilesTable.tableName,
        // One glossary per extracted page, so it shares the extract cap.
        DAILY_GLOSSARY_CAP: String(envConfig.dailyExtractCap),
      },
      memoryMb: 512,
      timeoutSeconds: 28,
    });
    profilesTable.grantReadWriteData(glossaryFn); // usage counter only
    glossaryFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [ssmParamArn('openai-api-key')],
      }),
    );

    // --- HTTP API + routes ---
    this.httpApi = new apigwv2.HttpApi(this, 'HttpApi', {
      corsPreflight: {
        allowOrigins: [frontendOrigin, 'http://localhost:5173'],
        allowMethods: [apigwv2.CorsHttpMethod.GET, apigwv2.CorsHttpMethod.POST],
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    });

    this.httpApi.addRoutes({
      path: '/health',
      methods: [apigwv2.HttpMethod.GET],
      integration: new HttpLambdaIntegration('HealthIntegration', healthFn),
    });
    this.httpApi.addRoutes({
      path: '/auth/login',
      methods: [apigwv2.HttpMethod.POST],
      integration: new HttpLambdaIntegration('LoginIntegration', loginFn),
    });
    this.httpApi.addRoutes({
      path: '/auth/family-profiles',
      methods: [apigwv2.HttpMethod.GET],
      integration: new HttpLambdaIntegration('FamilyProfilesIntegration', familyProfilesFn),
      authorizer,
    });
    this.httpApi.addRoutes({
      path: '/uploads/presign',
      methods: [apigwv2.HttpMethod.POST],
      integration: new HttpLambdaIntegration('PresignIntegration', presignFn),
      authorizer,
    });
    this.httpApi.addRoutes({
      path: '/chapters/extract',
      methods: [apigwv2.HttpMethod.POST],
      integration: new HttpLambdaIntegration('ExtractIntegration', extractFn),
      authorizer,
    });
    this.httpApi.addRoutes({
      path: '/chapters/translate',
      methods: [apigwv2.HttpMethod.POST],
      integration: new HttpLambdaIntegration('TranslateIntegration', translateFn),
      authorizer,
    });
    this.httpApi.addRoutes({
      path: '/chat/ask',
      methods: [apigwv2.HttpMethod.POST],
      integration: new HttpLambdaIntegration('ChatAskIntegration', chatAskFn),
      authorizer,
    });
    this.httpApi.addRoutes({
      path: '/chapters/lesson-plan',
      methods: [apigwv2.HttpMethod.POST],
      integration: new HttpLambdaIntegration('LessonPlanIntegration', lessonPlanFn),
      authorizer,
    });
    this.httpApi.addRoutes({
      path: '/chapters/glossary',
      methods: [apigwv2.HttpMethod.POST],
      integration: new HttpLambdaIntegration('GlossaryIntegration', glossaryFn),
      authorizer,
    });
    this.httpApi.addRoutes({
      path: '/chapters/narrate',
      methods: [apigwv2.HttpMethod.POST],
      integration: new HttpLambdaIntegration('NarrateIntegration', narrateFn),
      authorizer,
    });

    // --- Function URLs for the slow endpoints: API Gateway HTTP APIs cut integrations at 30s,
    // which dense pages exceed. No authorizer here — each handler verifies the JWT itself
    // (withFunctionUrlAuth); the daily usage caps still bound OpenAI spend. The matching HTTP
    // API routes above stay for one release so already-open browser tabs keep working. ---
    const functionUrlCors: lambda.FunctionUrlCorsOptions = {
      // Lambda rejects '*' combined with any other origin (API Gateway and S3 allow it).
      allowedOrigins: frontendOrigin === '*' ? ['*'] : [frontendOrigin, 'http://localhost:5173'],
      allowedMethods: [lambda.HttpMethod.POST],
      allowedHeaders: ['Content-Type', 'Authorization'],
    };
    const slowFns = { Extract: extractFn, Translate: translateFn, Narrate: narrateFn };
    for (const [name, fn] of Object.entries(slowFns)) {
      fn.addToRolePolicy(
        new iam.PolicyStatement({
          actions: ['ssm:GetParameter'],
          resources: [ssmParamArn('jwt-signing-secret')],
        }),
      );
      const url = fn.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.NONE, cors: functionUrlCors });
      new CfnOutput(this, `${name}Url`, { value: url.url });
    }

    new CfnOutput(this, 'ApiUrl', { value: this.httpApi.apiEndpoint });
  }
}
